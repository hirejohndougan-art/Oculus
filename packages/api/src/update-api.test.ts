// Software updates over HTTP (T-060, D-092), against a fresh migrated
// database and a throwaway updates folder (release scripts stubbed): only
// system managers reach any route; installing and rolling back need a
// fresh password-and-code entry; the session, CSRF and Origin rules hold;
// parts are strict base64 of the fixed size; and a whole update goes
// through: upload in parts, check, install, roll back. When updates aren't
// set up, the status says so and every change answers 503. Every person and
// address is invented (example.org, RFC 2606).
import { mkdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GitHeadSource } from "./update-git-now.js";
import { csrfTokenFor } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, serviceErrorLogger, staffApiRoutes, type ApiLogRecord } from "./staff-api.js";
import {
  fullSession,
  makeWorld,
  pendingSession,
  staleReauth,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";
import { decodePart } from "./update-api.js";
import { handoffPaths, receiveOwnerPassword } from "./update-owner-handoff.js";
import { lstatSync } from "node:fs";
import { UPLOAD_PART_BYTES, UpdateManager, type RunScript } from "./update-manager.js";
import { tempDir, testKey, testPackage, writeTemp, type TestKey } from "./update.fixtures.js";
import { Refusal } from "./errors.js";
import { randomBytes } from "node:crypto";
import { loadSecretKeyring, readAuditTrail, sql } from "@oculus/db";
import { openSavedOwner, forgetOwnerSignIn, savedOwnerPath } from "./update-owner-saved.js";

let w: World;
let app: FastifyInstance;
let off: FastifyInstance;
/** Not set up, but told where shared hosting's update script writes (D-229). */
let offGit: FastifyInstance;
let gitStatusFile = "";
let ownerNamed: FastifyInstance;
let ownerBad: FastifyInstance;
/** The same, with a stand-in courier (S-330) in a folder of its own. */
let offCourier: FastifyInstance;
let offGitNow: FastifyInstance;
/** With the option to save the owner's sign-in (S-598), in a folder of its own. */
let offSaved: FastifyInstance;
let savedStatusFile = "";
const SAVED_KEYRING = loadSecretKeyring({
  OCULUS_SECRET_KEY: randomBytes(32).toString("base64url"),
});
const SAVED_PASSWORD = "Invented saved owner p@ss #9";
const savedJobs: string[] = [];
let nowStatusFile = "";
const githubAsked: string[] = [];
let courierStatusFile = "";
const STARTED = "2026-12-07T22:00:00Z";
let courierAnswer: { state: string; reason: string | null; startedAt: string } | null = {
  state: "holding",
  reason: null,
  startedAt: STARTED,
};
const courierGot: { ticket: string; by: string; owner: string; password: string }[] = [];
let home: string;
let scratch: string;
let key: TestKey;
let manager: UpdateManager;
const logged: ApiLogRecord[] = [];
const tokens: Record<string, string> = {};
const sessionIds: Record<string, string> = {};
const runScript: RunScript = () => Promise.resolve({ code: 0, output: "" });

/** The update jobs "Update now" started at once (T-125b), by status file. */
const jobsStarted: string[] = [];

beforeAll(async () => {
  w = await makeWorld({ onError: serviceErrorLogger((r) => logged.push(r)) });
  home = await tempDir("update-api");
  scratch = await tempDir("update-api-scratch");
  key = testKey();
  // 0.1.0 installed and running from the updates folder.
  const first = new UpdateManager({
    home,
    keys: key.trusted,
    runScript,
    runningRoot: join(home, "current"),
  });
  await first.verifyInto(await writeTemp(scratch, "first.zip", testPackage(key, "0.1.0")));
  await first.install("0.1.0", "release-cli", undefined, {
    requireRunningFromCurrent: false,
    fallbackUrl: "postgresql://owner@db.example.org/invented",
    fallbackWriterRole: "oculus_writer",
  });
  manager = new UpdateManager({
    home,
    keys: key.trusted,
    runScript,
    runningRoot: join(home, "current"),
  });
  const routes = (updates: {
    manager: UpdateManager | undefined;
    runningRoot?: string;
    gitStatusFile?: string;
    ownerRole?: string;
    gitSource?: GitHeadSource;
    startCourier?: (
      file: string,
      message: { ticket: string; by: string; owner: string; password: string },
    ) => Promise<{ state: string; reason: string | null; startedAt: string } | null>;
    startJobNow?: (file: string) => Promise<boolean>;
    keyring?: typeof SAVED_KEYRING;
    writerUrl?: string;
    checkOwner?: (url: string) => Promise<"ok" | "wrong_password" | "not_owner" | "unreachable">;
  }) => staffApiRoutes({ db: w.db, service: w.service, log: (r) => logged.push(r), updates });
  app = await buildServer({ env: TEST_ENV, routes: routes({ manager }) });
  off = await buildServer({
    env: TEST_ENV,
    routes: routes({ manager: undefined, runningRoot: scratch }),
  });
  gitStatusFile = join(scratch, "oculus-update-status.json");
  // A copy run from the repository, as shared hosting's git pull leaves it.
  const checkout = join(scratch, "checkout");
  await mkdir(checkout);
  await writeFile(join(checkout, "package.json"), '{ "name": "oculus", "version": "0.1.0" }');
  offGit = await buildServer({
    env: TEST_ENV,
    routes: routes({ manager: undefined, runningRoot: checkout, gitStatusFile }),
  });
  ownerNamed = await buildServer({
    env: TEST_ENV,
    routes: routes({
      manager: undefined,
      runningRoot: checkout,
      gitStatusFile,
      ownerRole: " oculus_owner ",
    }),
  });
  ownerBad = await buildServer({
    env: TEST_ENV,
    routes: routes({
      manager: undefined,
      runningRoot: checkout,
      gitStatusFile,
      ownerRole: "bad name; drop",
    }),
  });
  await mkdir(join(scratch, "courier"));
  courierStatusFile = join(scratch, "courier", "oculus-update-status.json");
  offCourier = await buildServer({
    env: TEST_ENV,
    routes: routes({
      manager: undefined,
      runningRoot: checkout,
      gitStatusFile: courierStatusFile,
      startCourier: (_file, message) => {
        courierGot.push({ ...message });
        return Promise.resolve(courierAnswer);
      },
    }),
  });
  // "Check now" (T-125a): GitHub is a fake that names one newer commit.
  await mkdir(join(scratch, "now"));
  nowStatusFile = join(scratch, "now", "oculus-update-status.json");
  offGitNow = await buildServer({
    env: TEST_ENV,
    routes: routes({
      manager: undefined,
      runningRoot: checkout,
      gitStatusFile: nowStatusFile,
      // T-125b: the job started at once (a stand-in that only counts).
      startJobNow: (file) => {
        jobsStarted.push(file);
        return Promise.resolve(true);
      },
      gitSource: {
        owner: "hirejohndougan-art",
        repo: "Oculus",
        get: (url) => {
          githubAsked.push(url.toString());
          return Promise.resolve({
            status: 200,
            header: () => undefined,
            body: (async function* () {
              await Promise.resolve();
              yield Buffer.from("e".repeat(40));
            })(),
            close: () => undefined,
          });
        },
      },
    }),
  });
  await mkdir(join(scratch, "saved"));
  savedStatusFile = join(scratch, "saved", "oculus-update-status.json");
  offSaved = await buildServer({
    env: TEST_ENV,
    routes: routes({
      manager: undefined,
      runningRoot: checkout,
      gitStatusFile: savedStatusFile,
      keyring: SAVED_KEYRING,
      writerUrl: "postgresql://oculus_writer:w@localhost:5432/oculus",
      checkOwner: (url) => {
        const u = new URL(url);
        if (decodeURIComponent(u.username) !== "oculus_owner") return Promise.resolve("not_owner");
        return Promise.resolve(
          decodeURIComponent(u.password) === SAVED_PASSWORD ? "ok" : "wrong_password",
        );
      },
      startJobNow: (file) => {
        savedJobs.push(file);
        return Promise.resolve(true);
      },
    }),
  });
  const make = async (name: string, user: (typeof w)["root"]) => {
    const s = await fullSession(w.db, user, w.a);
    tokens[name] = s.token;
    sessionIds[name] = s.sessionId;
  };
  await make("root", w.root);
  await make("stale", w.root);
  await staleReauth(w.db, sessionIds.stale ?? "", 11 * 60);
  await make("manager", w.manager);
  await make("cataloger", w.cataloger);
  tokens.pending = (await pendingSession(w.db, w.root, w.a)).token;
}, 180_000);

afterAll(async () => {
  await app.close();
  await off.close();
  await offGit.close();
  await ownerNamed.close();
  await ownerBad.close();
  await offCourier.close();
  await offGitNow.close();
  await offSaved.close();
  await w.db.close();
  await w.testDb.drop();
  await rm(home, { recursive: true, force: true });
  await rm(scratch, { recursive: true, force: true });
});

interface Call {
  as?: string;
  body?: unknown;
  csrf?: boolean;
  origin?: string | null;
  server?: FastifyInstance;
}

async function call(method: string, url: string, c: Call = {}) {
  const token = c.as === undefined ? undefined : tokens[c.as];
  const headers: Record<string, string> = {};
  if (c.origin !== null) headers.origin = c.origin ?? SAME_ORIGIN.origin;
  if (token !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
  if ((c.csrf ?? method !== "GET") && token !== undefined)
    headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  let payload: string | undefined;
  if (c.body !== undefined) {
    payload = JSON.stringify(c.body);
    headers["content-type"] = "application/json";
  }
  const res = await (c.server ?? app).inject({
    method: method as "GET",
    url,
    headers,
    ...(payload === undefined ? {} : { payload }),
  });
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(res.body) as Record<string, unknown>;
  } catch {
    // Not JSON.
  }
  return { status: res.statusCode, json };
}

/** Sends a whole package over HTTP and waits for the check. */
async function send(bytes: Buffer, as = "root") {
  const started = await call("POST", "/api/system/update/uploads", {
    as,
    body: { size: bytes.length },
  });
  expect(started.status).toBe(201);
  const id = started.json.uploadId as string;
  for (let i = 0, part = 0; i < bytes.length; i += UPLOAD_PART_BYTES, part++) {
    const r = await call("PUT", `/api/system/update/uploads/${id}/parts/${String(part)}`, {
      as,
      body: { data: bytes.subarray(i, i + UPLOAD_PART_BYTES).toString("base64") },
    });
    expect(r.status).toBe(200);
  }
  const done = await call("POST", `/api/system/update/uploads/${id}/finish`, { as });
  expect(done.status).toBe(202);
  await manager.idle();
  return (await call("GET", "/api/system/update", { as })).json;
}

const ROUTES: [string, string, unknown?][] = [
  ["GET", "/api/system/update"],
  ["POST", "/api/system/update/uploads", { size: 100 }],
  ["PUT", `/api/system/update/uploads/${"a".repeat(32)}/parts/0`, { data: "AAAA" }],
  ["POST", `/api/system/update/uploads/${"a".repeat(32)}/finish`],
  ["DELETE", `/api/system/update/uploads/${"a".repeat(32)}`],
  ["DELETE", "/api/system/update/pending"],
  ["POST", "/api/system/update/install", { version: "9.9.9" }],
  ["POST", "/api/system/update/rollback", { version: "0.0.1" }],
];

describe("who may", () => {
  it.each(ROUTES)(
    "%s %s: 401 without a session or with a waiting one",
    async (method, url, body) => {
      expect((await call(method, url, { body })).status).toBe(401);
      expect((await call(method, url, { as: "pending", body })).status).toBe(401);
    },
  );

  it.each(ROUTES)("%s %s: 403 for a site manager and a cataloger", async (method, url, body) => {
    for (const as of ["manager", "cataloger"]) {
      const r = await call(method, url, { as, body });
      expect(r.status).toBe(403);
      expect(r.json.error).toBe("not_permitted");
    }
  });

  it.each(ROUTES.filter(([m]) => m !== "GET"))(
    "%s %s: 403 without CSRF or Origin",
    async (method, url, body) => {
      expect((await call(method, url, { as: "root", body, csrf: false })).json.error).toBe(
        "csrf_failed",
      );
      expect(
        (await call(method, url, { as: "root", body, origin: "https://evil.example.org" })).status,
      ).toBe(403);
    },
  );

  it("installing and rolling back need a fresh entry", async () => {
    for (const path of ["install", "rollback"]) {
      const r = await call("POST", `/api/system/update/${path}`, {
        as: "stale",
        body: { version: "0.2.0" },
      });
      expect(r.status).toBe(403);
      expect(r.json.error).toBe("reauthentication_required");
    }
    // Uploading doesn't: the package still has to be checked and installed.
    expect((await call("GET", "/api/system/update", { as: "stale" })).status).toBe(200);
  });
});

describe("the status", () => {
  it("shows the running version and the setup to system managers", async () => {
    const r = await call("GET", "/api/system/update", { as: "root" });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({
      configured: true,
      runningVersion: "0.1.0",
      runningFromCurrent: true,
      restart: "none",
      partBytes: UPLOAD_PART_BYTES,
    });
  });

  const dbUpdateOf = (json: unknown) => (json as { dbUpdate: { ownerRole: unknown } }).dbUpdate;
  it("gives the saved database owner's user name for the form, never anything else, and null when none or not a name (S-263)", async () => {
    const none = await call("GET", "/api/system/update", { as: "root", server: offGit });
    expect(dbUpdateOf(none.json).ownerRole).toBeNull();
    const named = await call("GET", "/api/system/update", { as: "root", server: ownerNamed });
    expect(dbUpdateOf(named.json).ownerRole).toBe("oculus_owner");
    expect(JSON.stringify(named.json)).not.toMatch(/password/i);
    const bad = await call("GET", "/api/system/update", { as: "root", server: ownerBad });
    expect(dbUpdateOf(bad.json).ownerRole).toBeNull();
    // System managers only, as the rest of the status.
    expect(
      (await call("GET", "/api/system/update", { as: "cataloger", server: ownerNamed })).status,
    ).toBe(403);
  });

  it("adds what shared hosting's update script did last, when told where it writes (D-229)", async () => {
    const plain = await call("GET", "/api/system/update", { as: "root", server: off });
    expect(plain.json.gitUpdates).toBeNull();
    const before = await call("GET", "/api/system/update", { as: "root", server: offGit });
    expect(before.json).toMatchObject({
      configured: false,
      // Its package.json version, not "a development build".
      runningVersion: "0.1.0",
      gitUpdates: { state: "never_run" },
    });
    const commit = "c".repeat(40);
    await writeFile(
      gitStatusFile,
      JSON.stringify({
        version: 1,
        checkedAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
        state: "up_to_date",
        branch: "main",
        running: commit,
        latest: commit,
        migrations: 0,
      }),
    );
    const after = await call("GET", "/api/system/update", { as: "root", server: offGit });
    expect(after.json.gitUpdates).toMatchObject({
      state: "up_to_date",
      stale: false,
      branch: "main",
      running: commit,
    });
    // System managers only, like the rest of the status.
    const other = await call("GET", "/api/system/update", { as: "cataloger", server: offGit });
    expect(other.status).toBe(403);
    // "Check for updates now" (T-129): a request the script takes next run.
    expect(after.json.gitCheckRequestedAt).toBeNull();
    const asked = await call("POST", "/api/system/update/git-check", {
      as: "root",
      server: offGit,
      body: {},
    });
    expect(asked.status).toBe(200);
    const waiting = await call("GET", "/api/system/update", { as: "root", server: offGit });
    expect(waiting.json.gitCheckRequestedAt).toBe(asked.json.gitCheckRequestedAt);
    // Only looking, and whether updates install by themselves (S-3130).
    expect(waiting.json).toMatchObject({ gitCheckOnly: false, gitAutomatic: true, gitHistory: [] });
    const look = await call("POST", "/api/system/update/git-check", {
      as: "root",
      server: offGit,
      body: { check: true },
    });
    expect(look.status).toBe(200);
    const choice = await call("PUT", "/api/system/update/git-automatic", {
      as: "root",
      server: offGit,
      body: { enabled: false },
    });
    expect(choice.json).toEqual({ gitAutomatic: false });
    const chosen = await call("GET", "/api/system/update", { as: "root", server: offGit });
    expect(chosen.json).toMatchObject({ gitCheckOnly: true, gitAutomatic: false });
    for (const [as, body, answer] of [
      ["cataloger", { enabled: true }, 403],
      ["root", { enabled: "yes" }, 400],
    ] as const) {
      const refused = await call("PUT", "/api/system/update/git-automatic", {
        as,
        server: offGit,
        body,
      });
      expect(refused.status).toBe(answer);
    }
    // Install's backup choice (S-365): a yes or no, nothing else.
    const backup = await call("POST", "/api/system/update/git-check", {
      as: "root",
      server: offGit,
      body: { backup: true },
    });
    expect(backup.status).toBe(200);
    const badBackup = await call("POST", "/api/system/update/git-check", {
      as: "root",
      server: offGit,
      body: { backup: "yes" },
    });
    expect(badBackup.status).toBe(400);
    const notAllowed = await call("POST", "/api/system/update/git-check", {
      as: "cataloger",
      server: offGit,
      body: {},
    });
    expect(notAllowed.status).toBe(403);
    const noScript = await call("POST", "/api/system/update/git-check", {
      as: "root",
      server: off,
      body: {},
    });
    expect(noScript.status).toBe(503);
  });

  it("starts the update job at once where it can, and says when a run stopped partway (T-125b)", async () => {
    const started = await call("POST", "/api/system/update/git-check", {
      as: "root",
      server: offGitNow,
      body: {},
    });
    expect(started.status).toBe(200);
    expect(started.json).toMatchObject({ startedNow: true });
    expect(jobsStarted).toEqual([nowStatusFile]);
    // Not set up to start it: the request waits for cron, as before.
    const waits = await call("POST", "/api/system/update/git-check", {
      as: "root",
      server: offGit,
      body: {},
    });
    expect(waits.json).toMatchObject({ startedNow: false });
    expect(jobsStarted).toHaveLength(1);
    // A run that keeps a heartbeat, silent for ten minutes: stopped partway.
    const progress = join(dirname(nowStatusFile), "oculus-update-db-progress.json");
    const tenAgo = new Date(Date.now() - 10 * 60 * 1000);
    const at = tenAgo.toISOString().replace(/\.\d{3}Z$/, "Z");
    await writeFile(
      progress,
      JSON.stringify({
        version: 1,
        at,
        state: "building",
        commit: "e".repeat(40),
        step: "building",
        backup: "",
        startedAt: at,
        kind: "code",
        steps: [{ step: "building", at }],
      }),
    );
    await utimes(progress, tenAgo, tenAgo);
    const stopped = await call("GET", "/api/system/update", { as: "root", server: offGitNow });
    expect((stopped.json.dbUpdate as { progress: unknown }).progress).toMatchObject({
      state: "building",
      quiet: true,
      stopped: true,
    });
    // Alive a moment ago: neither.
    await utimes(progress, new Date(), new Date());
    const alive = await call("GET", "/api/system/update", { as: "root", server: offGitNow });
    expect((alive.json.dbUpdate as { progress: unknown }).progress).toMatchObject({
      quiet: false,
      stopped: false,
    });
    await rm(progress, { force: true });
  });

  it("checks GitHub at once with Check now, once a minute for the server (T-125a)", async () => {
    const commit = "c".repeat(40);
    await writeFile(
      nowStatusFile,
      JSON.stringify({
        version: 1,
        checkedAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
        state: "up_to_date",
        branch: "main",
        running: commit,
        latest: commit,
        migrations: 0,
      }),
    );
    const before = await call("GET", "/api/system/update", { as: "root", server: offGitNow });
    expect(before.json.gitCheckNow).toBeNull();
    const asked = await call("POST", "/api/system/update/git-check-now", {
      as: "root",
      server: offGitNow,
      body: {},
    });
    expect(asked.status).toBe(200);
    expect(asked.json).toMatchObject({
      fresh: true,
      gitCheckNow: { branch: "main", running: commit, latest: "e".repeat(40), newer: true },
    });
    const again = await call("POST", "/api/system/update/git-check-now", {
      as: "manager",
      server: offGitNow,
      body: {},
    });
    // The site manager isn't a system manager: refused before GitHub is asked.
    expect(again.status).toBe(403);
    const kept = await call("POST", "/api/system/update/git-check-now", {
      as: "root",
      server: offGitNow,
      body: {},
    });
    expect(kept.json.fresh).toBe(false);
    expect(githubAsked).toEqual([
      "https://api.github.com/repos/hirejohndougan-art/Oculus/commits/main",
    ]);
    const status = await call("GET", "/api/system/update", { as: "root", server: offGitNow });
    expect(status.json.gitCheckNow).toEqual(asked.json.gitCheckNow);
    for (const [server, code] of [
      [offGit, 503],
      [off, 503],
    ] as const) {
      expect(
        (await call("POST", "/api/system/update/git-check-now", { as: "root", server, body: {} }))
          .status,
      ).toBe(code);
    }
    expect(
      (
        await call("POST", "/api/system/update/git-check-now", {
          as: "root",
          server: offGitNow,
          body: { force: true },
        })
      ).status,
      // An unknown field: the update routes' own 422, as for every body.
    ).toBe(422);
  });

  it("installs a held database update from the tab: fresh entry, a ticket, the password handed over and never kept (T-126)", async () => {
    const commit = "d".repeat(40);
    const held = (latest: string) =>
      writeFile(
        gitStatusFile,
        JSON.stringify({
          version: 1,
          checkedAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
          state: "held",
          branch: "main",
          running: "c".repeat(40),
          latest,
          migrations: 5,
        }),
      );
    await held(commit);
    const before = await call("GET", "/api/system/update", { as: "root", server: offGit });
    expect(before.json.dbUpdate).toEqual({
      request: null,
      progress: null,
      courier: null,
      ownerRole: null,
      saved: null,
      canSave: false,
    });
    const ask = (as: string, body: unknown) =>
      call("POST", "/api/system/update/git-database", { as, server: offGit, body });
    // System managers only, signed in again in the last 10 minutes.
    expect((await ask("cataloger", { commit, hostBackupConfirmed: false })).status).toBe(403);
    expect((await ask("manager", { commit, hostBackupConfirmed: false })).status).toBe(403);
    const stale = await ask("stale", { commit, hostBackupConfirmed: false });
    expect([stale.status, stale.json.error]).toEqual([403, "reauthentication_required"]);
    // Only the commit that waits.
    const other = await ask("root", { commit: "e".repeat(40), hostBackupConfirmed: false });
    expect([other.status, other.json.error]).toEqual([409, "no_database_update_waiting"]);
    expect((await ask("root", { commit, hostBackupConfirmed: "yes" })).status).toBe(400);
    expect((await ask("root", { commit, hostBackupConfirmed: false, extra: 1 })).status).toBe(422);
    // No backup first only with the host's own (S-365).
    const noBackup = await ask("root", { commit, hostBackupConfirmed: false, skipBackup: true });
    expect([noBackup.status, noBackup.json.error]).toEqual([400, "host_backup_needed"]);
    expect((await ask("root", { commit, hostBackupConfirmed: true, skipBackup: 1 })).status).toBe(
      400,
    );
    const asked = await ask("root", { commit, hostBackupConfirmed: false });
    expect(asked.status).toBe(200);
    const ticket = asked.json.ticket as string;
    expect(ticket).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // Written without `useSaved`, so an older copy still reads it (S-598's review).
    expect(await readFile(handoffPaths(gitStatusFile).request, "utf8")).not.toContain("useSaved");
    const waiting = await call("GET", "/api/system/update", { as: "root", server: offGit });
    expect(waiting.json.dbUpdate).toMatchObject({
      request: { commit, hostBackupConfirmed: false, mine: true },
      progress: null,
    });
    expect(JSON.stringify(waiting.json)).not.toContain(ticket);

    const PASSWORD = "Invented owner p@ss#1";
    const give = (as: string, body: unknown) =>
      call("POST", "/api/system/update/git-database/password", { as, server: offGit, body });
    // The job hasn't taken it yet: the browser asks again later.
    const early = await give("root", { ticket, owner: "oculus_owner", password: PASSWORD });
    expect([early.status, early.json.error]).toEqual([409, "update_job_not_waiting"]);
    // The attack: another signed-in person, or a guessed ticket.
    expect(
      (await give("cataloger", { ticket, owner: "oculus_owner", password: PASSWORD })).status,
    ).toBe(403);
    const guessed = await give("root", {
      ticket: "z".repeat(43),
      owner: "oculus_owner",
      password: PASSWORD,
    });
    expect([guessed.status, guessed.json.error]).toEqual([403, "update_ticket_invalid"]);
    expect((await give("root", { ticket, owner: "bad name", password: PASSWORD })).status).toBe(
      422,
    );
    expect((await give("root", { ticket, owner: "oculus_owner", password: "" })).status).toBe(422);

    // The update run starts listening (cron, in the real thing).
    const run = receiveOwnerPassword({
      statusFile: gitStatusFile,
      siteEnv: { OCULUS_DATABASE_URL: "postgresql://oculus_writer:w@localhost/oculus" },
      checkOwner: (url) =>
        Promise.resolve(
          decodeURIComponent(new URL(url).password) === PASSWORD ? "ok" : "wrong_password",
        ),
      log: () => undefined,
    });
    const { socket } = handoffPaths(gitStatusFile);
    for (let i = 0; i < 200 && !isSocket(socket); i++) await new Promise((r) => setTimeout(r, 20));
    const wrong = await give("root", { ticket, owner: "oculus_owner", password: "not it" });
    expect([wrong.status, wrong.json.error]).toEqual([422, "owner_password_wrong"]);
    const right = await give("root", { ticket, owner: "oculus_owner", password: PASSWORD });
    expect([right.status, right.json]).toEqual([200, { accepted: true }]);
    expect((await run).ok).toBe(true);
    // Used once.
    const again = await give("root", { ticket, owner: "oculus_owner", password: PASSWORD });
    expect([again.status, again.json.error]).toEqual([409, "no_database_update_request"]);
    // Never logged.
    expect(JSON.stringify(logged)).not.toContain(PASSWORD);

    // Withdrawing.
    await ask("root", { commit, hostBackupConfirmed: true });
    const withdrawn = await call("DELETE", "/api/system/update/git-database", {
      as: "root",
      server: offGit,
    });
    expect(withdrawn.status).toBe(200);
    const after = await call("GET", "/api/system/update", { as: "root", server: offGit });
    expect((after.json.dbUpdate as { request: unknown }).request).toBeNull();
    // After an install from the tab failed, it may be asked for again at once.
    await writeFile(
      gitStatusFile,
      JSON.stringify({
        version: 1,
        checkedAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
        state: "failed",
        branch: "main",
        running: "c".repeat(40),
        latest: commit,
        migrations: 5,
      }),
    );
    expect((await ask("root", { commit, hostBackupConfirmed: false })).status).toBe(200);
    // A run that said it was working three hours ago died: shown as stale.
    await writeFile(
      join(scratch, "oculus-update-db-progress.json"),
      JSON.stringify({
        version: 1,
        at: "2026-01-01T00:00:00Z",
        state: "migrating",
        commit,
        step: "",
        backup: "",
      }),
    );
    const died = await call("GET", "/api/system/update", { as: "root", server: offGit });
    expect((died.json.dbUpdate as { progress: unknown }).progress).toMatchObject({
      state: "migrating",
      stale: true,
    });
    // Not on a server that installs signed packages.
    expect(
      (
        await call("POST", "/api/system/update/git-database", {
          as: "root",
          body: { commit, hostBackupConfirmed: false },
        })
      ).status,
    ).toBe(503);
  });

  it("saves the owner's sign-in as an option, uses it for an install, and forgets it (S-598)", async () => {
    const commit = "9".repeat(40);
    const held = () =>
      writeFile(
        savedStatusFile,
        JSON.stringify({
          version: 1,
          checkedAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
          state: "held",
          branch: "main",
          running: "c".repeat(40),
          latest: commit,
          migrations: 3,
        }),
      );
    await held();
    const status = async () =>
      (await call("GET", "/api/system/update", { as: "root", server: offSaved })).json.dbUpdate as {
        saved: unknown;
        canSave: boolean;
      };
    expect(await status()).toMatchObject({ saved: null, canSave: true });
    const save = (as: string, body: unknown) =>
      call("PUT", "/api/system/update/owner-sign-in", { as, server: offSaved, body });
    const good = { owner: "oculus_owner", password: SAVED_PASSWORD };
    // System managers only, signed in again in the last 10 minutes.
    expect((await save("cataloger", good)).status).toBe(403);
    expect((await save("manager", good)).status).toBe(403);
    expect((await save("stale", good)).json.error).toBe("reauthentication_required");
    // Checked against the database first: never saved when wrong.
    const wrong = await save("root", { owner: "oculus_owner", password: "not it" });
    expect([wrong.status, wrong.json.error]).toEqual([422, "owner_password_wrong"]);
    const notOwner = await save("root", { owner: "oculus_writer", password: SAVED_PASSWORD });
    expect([notOwner.status, notOwner.json.error]).toEqual([422, "not_database_owner"]);
    expect((await save("root", { owner: "bad name", password: SAVED_PASSWORD })).status).toBe(422);
    expect((await save("root", { ...good, extra: 1 })).status).toBe(422);
    expect(await status()).toMatchObject({ saved: null });
    // A wrong owner's sign-in leaves no file.
    await expect(readFile(savedOwnerPath(savedStatusFile))).rejects.toThrow();

    const saved = await save("root", good);
    expect(saved.status).toBe(200);
    expect(saved.json.saved).toMatchObject({ owner: "oculus_owner", mine: true, opens: true });
    // Sealed, in a private folder, never in plain text, a log or an answer.
    const file = savedOwnerPath(savedStatusFile);
    expect(lstatSync(file).mode & 0o777).toBe(0o600);
    expect(lstatSync(dirname(file)).mode & 0o777).toBe(0o700);
    const text = await readFile(file, "utf8");
    expect(text).not.toContain(SAVED_PASSWORD);
    expect(text).not.toContain(Buffer.from(SAVED_PASSWORD).toString("base64"));
    expect(JSON.stringify(logged)).not.toContain(SAVED_PASSWORD);
    const shown = await call("GET", "/api/system/update", { as: "root", server: offSaved });
    expect(JSON.stringify(shown.json)).not.toContain(SAVED_PASSWORD);
    expect((shown.json.dbUpdate as { saved: unknown }).saved).toMatchObject({
      owner: "oculus_owner",
      mine: true,
      opens: true,
    });
    expect(logged.some((r) => r.operation === "owner_sign_in_saved")).toBe(true);
    // Another server's key can't open it.
    const otherKey = loadSecretKeyring({
      OCULUS_SECRET_KEY: randomBytes(32).toString("base64url"),
    });
    expect(await openSavedOwner(savedStatusFile, otherKey)).toBeNull();
    // Copied under another owner's name, it doesn't open either.
    const moved = JSON.parse(text) as Record<string, unknown>;
    await writeFile(file, JSON.stringify({ ...moved, owner: "someone_else" }));
    expect(await openSavedOwner(savedStatusFile, SAVED_KEYRING)).toBeNull();
    expect(await status()).toMatchObject({ saved: { owner: "someone_else", opens: false } });
    await writeFile(file, text);

    // Install with it: the tab sends nothing more, and the job starts now.
    const asked = await call("POST", "/api/system/update/git-database", {
      as: "root",
      server: offSaved,
      body: { commit, hostBackupConfirmed: false, useSaved: true },
    });
    expect(asked.status).toBe(200);
    expect(asked.json).toMatchObject({ useSaved: true, startedNow: true });
    expect(savedJobs).toContain(savedStatusFile);
    expect(logged.some((r) => r.operation === "owner_sign_in_used")).toBe(true);
    const request = JSON.parse(await readFile(handoffPaths(savedStatusFile).request, "utf8")) as {
      useSaved: boolean;
    };
    expect(request.useSaved).toBe(true);
    // The update job's run opens it with the key and answers the owner's settings.
    const lines: string[] = [];
    const run = await receiveOwnerPassword({
      statusFile: savedStatusFile,
      siteEnv: { OCULUS_DATABASE_URL: "postgresql://oculus_writer:w@localhost:5432/oculus" },
      checkOwner: (url) =>
        Promise.resolve(
          decodeURIComponent(new URL(url).password) === SAVED_PASSWORD ? "ok" : "wrong_password",
        ),
      log: (line) => lines.push(line),
      openSaved: () => openSavedOwner(savedStatusFile, SAVED_KEYRING),
      forgetSaved: () => forgetOwnerSignIn(savedStatusFile),
    });
    expect(run.ok).toBe(true);
    if (run.ok) {
      expect(run.ownerEnv).toContain("oculus_owner:");
      expect(run.ownerEnv).toContain(`OCULUS_UPDATE_COMMIT='${commit}'`);
    }
    expect(JSON.stringify(lines)).not.toContain(SAVED_PASSWORD);
    // Taken: the request is gone, the saved sign-in stays.
    expect((await status()).saved).not.toBeNull();
    expect(
      (await call("GET", "/api/system/update", { as: "root", server: offSaved })).json.dbUpdate,
    ).toMatchObject({ request: null });

    // A saved password the database now refuses is forgotten at once.
    await call("POST", "/api/system/update/git-database", {
      as: "root",
      server: offSaved,
      body: { commit, hostBackupConfirmed: false, useSaved: true },
    });
    const refused = await receiveOwnerPassword({
      statusFile: savedStatusFile,
      siteEnv: { OCULUS_DATABASE_URL: "postgresql://oculus_writer:w@localhost:5432/oculus" },
      checkOwner: () => Promise.resolve("wrong_password"),
      log: () => undefined,
      openSaved: () => openSavedOwner(savedStatusFile, SAVED_KEYRING),
      forgetSaved: () => forgetOwnerSignIn(savedStatusFile),
    });
    expect(refused).toEqual({ ok: false, reason: "saved_refused" });
    expect((await status()).saved).toBeNull();
    const progress = await call("GET", "/api/system/update", { as: "root", server: offSaved });
    // Its own state since S-622 (D-628).
    expect((progress.json.dbUpdate as { progress: { state: string } }).progress.state).toBe(
      "saved_refused",
    );

    // Saved again, then forgotten by a system manager (no fresh entry needed).
    expect((await save("root", good)).status).toBe(200);
    expect(
      (
        await call("DELETE", "/api/system/update/owner-sign-in", {
          as: "cataloger",
          server: offSaved,
        })
      ).status,
    ).toBe(403);
    const forgot = await call("DELETE", "/api/system/update/owner-sign-in", {
      as: "stale",
      server: offSaved,
    });
    expect([forgot.status, forgot.json]).toEqual([200, { forgotten: true }]);
    expect((await status()).saved).toBeNull();
    await expect(readFile(file)).rejects.toThrow();
    expect(logged.some((r) => r.operation === "owner_sign_in_forgotten")).toBe(true);
    // The change log says who did what, and never the user name or password (S-599).
    const events = await w.db.rows<{ kind: string; actor: string | null; whole: string }>(sql`
      SELECT kind, actor_id::text AS actor, e::text AS whole FROM public.system_events e
      WHERE kind LIKE 'owner_sign_in%' ORDER BY occurred_at, id`);
    expect(events.map((e) => [e.kind, e.actor])).toEqual([
      ["owner_sign_in_saved", w.root],
      ["owner_sign_in_used", w.root],
      ["owner_sign_in_used", w.root],
      ["owner_sign_in_saved", w.root],
      ["owner_sign_in_forgotten", events.at(-1)?.actor],
    ]);
    expect(events.at(-1)?.actor).not.toBeNull();
    const trail = await readAuditTrail(
      w.db,
      w.a,
      { records: "all", people: "all", system: true },
      {},
    );
    expect(JSON.stringify(trail)).toContain("owner_sign_in_forgotten");
    for (const text of [JSON.stringify(events), JSON.stringify(trail)]) {
      expect(text).not.toContain(SAVED_PASSWORD);
      expect(text).not.toContain("oculus_owner");
    }
    // Forgotten: an install can't ask to use it.
    const without = await call("POST", "/api/system/update/git-database", {
      as: "root",
      server: offSaved,
      body: { commit, hostBackupConfirmed: false, useSaved: true },
    });
    expect([without.status, without.json.error]).toEqual([409, "owner_sign_in_not_saved"]);
    // Forgetting when nothing is saved is fine.
    expect(
      (await call("DELETE", "/api/system/update/owner-sign-in", { as: "root", server: offSaved }))
        .status,
    ).toBe(200);
    // Not offered on a server without the key or the database setting.
    expect(
      (
        await call("PUT", "/api/system/update/owner-sign-in", {
          as: "root",
          server: offGit,
          body: good,
        })
      ).json.error,
    ).toBe("owner_sign_in_unavailable");
    // A long password of two-byte letters saves and opens (the review's case).
    const long = "é".repeat(1024);
    const longSave = await call("PUT", "/api/system/update/owner-sign-in", {
      as: "root",
      server: offSaved,
      body: { owner: "oculus_owner", password: long },
    });
    expect(longSave.status).toBe(422);
    const { saveOwnerSignIn } = await import("./update-owner-saved.js");
    await saveOwnerSignIn(savedStatusFile, SAVED_KEYRING, {
      owner: "oculus_owner",
      password: long,
      by: "11111111-2222-4333-8444-555555555555",
    });
    expect((await openSavedOwner(savedStatusFile, SAVED_KEYRING))?.password).toBe(long);
    await forgetOwnerSignIn(savedStatusFile);
    // The save is no way to guess the owner's password: 5 wrong, then a wait.
    for (let i = 0; i < 4; i++) {
      expect(
        (await save("root", { owner: "oculus_owner", password: `guess ${String(i)}` })).status,
      ).toBe(422);
    }
    const locked = await save("root", good);
    expect([locked.status, locked.json.error]).toEqual([429, "too_many_tries"]);
    expect(logged.some((r) => r.operation === "owner_sign_in_refused")).toBe(true);
    expect(JSON.stringify(logged)).not.toContain("guess 1");
  });

  it("hands the password to a courier when the job isn't listening, so the page may close (S-330)", async () => {
    const commit = "f".repeat(40);
    const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    await writeFile(
      courierStatusFile,
      JSON.stringify({
        version: 1,
        checkedAt: now(),
        state: "held",
        branch: "main",
        running: "c".repeat(40),
        latest: commit,
        migrations: 2,
      }),
    );
    const asked = await call("POST", "/api/system/update/git-database", {
      as: "root",
      server: offCourier,
      body: { commit, hostBackupConfirmed: false },
    });
    expect(asked.status).toBe(200);
    const ticket = asked.json.ticket as string;
    const PASSWORD = "Invented owner p@ss for the courier";
    const give = (as: string, body: unknown) =>
      call("POST", "/api/system/update/git-database/password", { as, server: offCourier, body });
    // Checked first, as before: another person or a guessed ticket never reach a courier.
    expect(
      (await give("cataloger", { ticket, owner: "oculus_owner", password: PASSWORD })).status,
    ).toBe(403);
    expect(
      (await give("root", { ticket: "z".repeat(43), owner: "oculus_owner", password: PASSWORD }))
        .status,
    ).toBe(403);
    expect(courierGot).toEqual([]);
    // The job isn't listening: a courier holds it, and the page is told it may close.
    courierAnswer = { state: "holding", reason: null, startedAt: STARTED };
    const held = await give("root", { ticket, owner: "oculus_owner", password: PASSWORD });
    expect([held.status, held.json]).toEqual([
      202,
      { accepted: false, held: true, courierStartedAt: STARTED },
    ]);
    expect(courierGot).toHaveLength(1);
    expect(courierGot[0]).toMatchObject({ ticket, owner: "oculus_owner", password: PASSWORD });
    // While that courier is alive, no second one.
    const at = now();
    const request = JSON.parse(
      await readFile(join(scratch, "courier", "oculus-update-db-request"), "utf8"),
    ) as { ticketHash: string };
    const key = request.ticketHash.slice(0, 16);
    await writeFile(
      join(scratch, "courier", "oculus-update-db-courier.json"),
      JSON.stringify({
        version: 1,
        at,
        startedAt: at,
        state: "holding",
        commit,
        reason: "",
        request: key,
      }),
    );
    const twice = await give("root", { ticket, owner: "oculus_owner", password: PASSWORD });
    expect([twice.status, twice.json.error]).toEqual([409, "update_password_held"]);
    expect(courierGot).toHaveLength(1);
    // The status says so, and never anything secret.
    const status = await call("GET", "/api/system/update", { as: "root", server: offCourier });
    expect((status.json.dbUpdate as { courier: unknown }).courier).toMatchObject({
      state: "holding",
      stale: false,
    });
    expect(JSON.stringify(status.json)).not.toContain(PASSWORD);
    expect(JSON.stringify(status.json)).not.toContain(ticket);
    // A courier that went quiet is replaced.
    const old = "2026-01-01T00:00:00Z";
    await writeFile(
      join(scratch, "courier", "oculus-update-db-courier.json"),
      JSON.stringify({
        version: 1,
        at: old,
        startedAt: old,
        state: "holding",
        commit,
        reason: "",
        request: key,
      }),
    );
    // The host refuses child processes: the browser keeps offering, as before.
    courierAnswer = null;
    const refused = await give("root", { ticket, owner: "oculus_owner", password: PASSWORD });
    expect([refused.status, refused.json.error]).toEqual([409, "update_job_not_waiting"]);
    // The job listened at once and refused the password.
    courierAnswer = { state: "refused", reason: "wrong_password", startedAt: STARTED };
    const wrong = await give("root", { ticket, owner: "oculus_owner", password: "not it" });
    expect([wrong.status, wrong.json.error]).toEqual([422, "owner_password_wrong"]);
    courierAnswer = { state: "delivered", reason: null, startedAt: STARTED };
    const took = await give("root", { ticket, owner: "oculus_owner", password: PASSWORD });
    expect([took.status, took.json]).toEqual([200, { accepted: true }]);
    // A courier that couldn't start for this request isn't tried again (the review).
    await writeFile(
      join(scratch, "courier", "oculus-update-db-courier.json"),
      JSON.stringify({
        version: 1,
        at,
        startedAt: at,
        state: "unavailable",
        commit,
        reason: "",
        request: key,
      }),
    );
    const calls = courierGot.length;
    const again = await give("root", { ticket, owner: "oculus_owner", password: PASSWORD });
    expect([again.status, again.json.error]).toEqual([409, "update_job_not_waiting"]);
    expect(courierGot).toHaveLength(calls);
    expect(JSON.stringify(logged)).not.toContain(PASSWORD);
  });

  it("shows readable versions, and a finished install as a notice until each system manager closes it (S-330)", async () => {
    const dir = join(scratch, "courier");
    const running = "c".repeat(40);
    const latest = "f".repeat(40);
    await writeFile(
      join(dir, "oculus-update-versions.json"),
      JSON.stringify({
        version: 1,
        at: "2026-12-07T22:00:00Z",
        running: { commit: running, version: "2026.12.07.1620", database: 351 },
        latest: { commit: latest, version: "2026.12.07.2200", database: 352 },
        databaseChanges: 1,
        changes: [{ id: "S-327", title: "Backups without any XML function" }],
        more: 0,
      }),
    );
    const status = await call("GET", "/api/system/update", { as: "root", server: offCourier });
    expect(status.json.gitVersions).toMatchObject({
      running: { version: "2026.12.07.1620", database: 351 },
      latest: { version: "2026.12.07.2200", database: 352 },
      databaseChanges: 1,
      changes: [{ id: "S-327", title: "Backups without any XML function" }],
    });
    const at = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    await writeFile(
      join(dir, "oculus-update-db-progress.json"),
      JSON.stringify({
        version: 1,
        at,
        state: "updated",
        commit: latest,
        step: "",
        backup: "",
        startedAt: at,
        kind: "database",
        steps: [{ step: "building", at }],
      }),
    );
    const notice = await call("GET", "/api/system/update/notice", {
      as: "root",
      server: offCourier,
    });
    expect(notice.json.install).toMatchObject({
      state: "updated",
      commit: latest,
      version: "2026.12.07.2200",
      at,
    });
    // Not for anyone else.
    expect(
      (await call("GET", "/api/system/update/notice", { as: "cataloger", server: offCourier }))
        .status,
    ).toBe(403);
    const seen = await call("POST", "/api/system/update/notice/install-seen", {
      as: "root",
      server: offCourier,
      body: { at },
    });
    expect(seen.status).toBe(200);
    const after = await call("GET", "/api/system/update/notice", {
      as: "root",
      server: offCourier,
    });
    expect(after.json.install).toBeUndefined();
    expect(
      (
        await call("POST", "/api/system/update/notice/install-seen", {
          as: "root",
          server: offCourier,
          body: { at: "yesterday" },
        })
      ).status,
    ).toBe(400);
  });

  it("says when updates aren't set up, and refuses every change", async () => {
    const r = await call("GET", "/api/system/update", { as: "root", server: off });
    expect(r.json).toMatchObject({ configured: false, runningVersion: null });
    expect(r.json.variables).toContain("OCULUS_UPDATE_DIR");
    const change = await call("POST", "/api/system/update/uploads", {
      as: "root",
      body: { size: 100 },
      server: off,
    });
    expect(change.status).toBe(503);
    expect(change.json.error).toBe("updates_not_configured");
  });
});

describe("bodies and parts", () => {
  it("refuses extra keys", async () => {
    const r = await call("POST", "/api/system/update/uploads", {
      as: "root",
      body: { size: 100, path: "/etc" },
    });
    expect(r.status).toBe(422);
  });

  it("refuses a bad part number as not found", async () => {
    const { json } = await call("POST", "/api/system/update/uploads", {
      as: "root",
      body: { size: 100 },
    });
    const id = json.uploadId as string;
    for (const n of ["-1", "01", "x", "1e3"]) {
      expect(
        (
          await call("PUT", `/api/system/update/uploads/${id}/parts/${n}`, {
            as: "root",
            body: { data: "AAAA" },
          })
        ).status,
      ).toBe(404);
    }
    expect((await call("DELETE", `/api/system/update/uploads/${id}`, { as: "root" })).status).toBe(
      200,
    );
  });

  it("decodes only strict, canonical base64 within the part size", () => {
    expect(decodePart("aGk=", 10).toString()).toBe("hi");
    for (const bad of ["aGk", "aG k=", "aGl=", "a===", 12, "####"]) {
      expect(() => decodePart(bad, 10)).toThrow(Refusal);
    }
    expect(() => decodePart(Buffer.alloc(11).toString("base64"), 10)).toThrow(Refusal);
  });
});

describe("a whole update", () => {
  it("uploads, checks, installs and rolls back", async () => {
    const status = await send(testPackage(key, "0.2.0", ["0001_start.sql"], "Invented fixes."));
    expect(status.job).toMatchObject({ kind: "verify", state: "done" });
    expect(status.pending).toMatchObject({
      version: "0.2.0",
      notes: "Invented fixes.",
      keyId: key.keyId,
    });

    const installed = await call("POST", "/api/system/update/install", {
      as: "root",
      body: { version: "0.2.0" },
    });
    expect(installed.status).toBe(202);
    await manager.idle();
    const after = (await call("GET", "/api/system/update", { as: "root" })).json;
    expect(after).toMatchObject({
      restartNeeded: true,
      pending: null,
      rollback: { version: "0.1.0", allowed: true },
    });
    expect((after.history as { by: string }[])[0]?.by).toBe(w.root);

    const back = await call("POST", "/api/system/update/rollback", {
      as: "root",
      body: { version: "0.1.0" },
    });
    expect(back.status).toBe(202);
    await manager.idle();
    expect((await call("GET", "/api/system/update", { as: "root" })).json.job).toMatchObject({
      kind: "rollback",
      state: "done",
    });
  });

  it("reports a refused package with its code", async () => {
    const status = await send(testPackage(testKey(), "0.3.0"));
    expect(status.job).toMatchObject({ state: "failed", error: "unknown_key" });
  });

  it("answers fixed codes for the manager's refusals", async () => {
    const r = await call("POST", "/api/system/update/install", {
      as: "root",
      body: { version: "not a version" },
    });
    expect(r.status).toBe(422);
    expect(r.json.error).toBe("invalid_version");
    const unknown = await call("POST", `/api/system/update/uploads/${"b".repeat(32)}/finish`, {
      as: "root",
    });
    expect(unknown.status).toBe(404);
    expect(unknown.json.error).toBe("unknown_upload");
  });
});

function isSocket(path: string): boolean {
  try {
    return lstatSync(path).isSocket();
  } catch {
    return false;
  }
}
