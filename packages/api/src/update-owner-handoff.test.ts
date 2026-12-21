// T-126 (D-308): the owner's password from the Updates tab to the update run
// waiting for it, in memory only. The request holds no password and only the
// ticket's hash; the run takes the password only with that request's ticket
// and from the person who asked, checks it as the owner (5 tries), and
// answers the owner's settings; nothing it leaves on disk holds the
// password; a lapsed, withdrawn or replaced request ends the wait. Every
// value is invented.
import {
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DB_REQUEST_FILE,
  cancelDbUpdateRequest,
  dbUpdateProgressFrom,
  dbUpdateRequestFrom,
  deliverOwnerPassword,
  handoffPaths,
  ownerEnvText,
  ownerUrlFrom,
  percentEncode,
  readDbUpdateProgress,
  readDbUpdateRequest,
  receiveOwnerPassword,
  runHandoffCli,
  ticketMatches,
  writeDbUpdateRequest,
  writerRoleFrom,
  type ReceiveOptions,
  type ReceiveResult,
} from "./update-owner-handoff.js";
import { parseEnvFile } from "./with-env.js";

const BY = "11111111-2222-4333-8444-555555555555";
const OTHER = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const COMMIT = "a".repeat(40);
const PASSWORD = "Owner p@ss:w/rd#%'!-invented";
const WRITER_URL =
  "postgresql://oculus_writer:writer-secret@localhost:5432/oculus_db?sslmode=disable";

let dir: string;
let statusFile: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "oculus-handoff-"));
  statusFile = join(dir, "oculus-update-status.json");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Every file under `root`, read whole (the socket skipped). */
function everyFileText(root: string): string {
  let text = "";
  for (const name of readdirSync(root)) {
    const path = join(root, name);
    const info = lstatSync(path);
    if (info.isDirectory()) text += everyFileText(path);
    else if (info.isFile()) text += readFileSync(path, "latin1");
  }
  return text;
}

async function socketReady(): Promise<void> {
  const { socket } = handoffPaths(statusFile);
  for (let i = 0; i < 200; i++) {
    try {
      if (lstatSync(socket).isSocket()) return;
    } catch {
      // not yet
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("the run never listened");
}

function receive(overrides: Partial<ReceiveOptions> = {}): Promise<ReceiveResult> {
  return receiveOwnerPassword({
    statusFile,
    siteEnv: { OCULUS_DATABASE_URL: WRITER_URL, OCULUS_ALLOW_HOST_WRITER_CREATE: "on" },
    checkOwner: (url) => {
      const u = new URL(url);
      if (decodeURIComponent(u.username) !== "oculus_owner") return Promise.resolve("not_owner");
      return Promise.resolve(decodeURIComponent(u.password) === PASSWORD ? "ok" : "wrong_password");
    },
    log: () => undefined,
    ...overrides,
  });
}

describe("the request", () => {
  it("holds who, which commit and the ticket's hash, never the ticket", async () => {
    const asked = await writeDbUpdateRequest(statusFile, {
      by: BY,
      commit: COMMIT,
      hostBackupConfirmed: false,
    });
    expect(asked.ticket).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const text = readFileSync(join(dir, DB_REQUEST_FILE), "utf8");
    expect(text).not.toContain(asked.ticket);
    expect(statSync(join(dir, DB_REQUEST_FILE)).mode & 0o777).toBe(0o600);
    const read = await readDbUpdateRequest(statusFile);
    expect(read).toMatchObject({ by: BY, commit: COMMIT, hostBackupConfirmed: false });
    expect(read !== null && ticketMatches(read, asked.ticket, BY)).toBe(true);
    // Another person, or a made-up ticket, doesn't match.
    expect(read !== null && ticketMatches(read, asked.ticket, OTHER)).toBe(false);
    expect(read !== null && ticketMatches(read, "x".repeat(43), BY)).toBe(false);
    expect(read !== null && ticketMatches(read, undefined, BY)).toBe(false);
  });

  it("lapses after 30 minutes, and anything malformed is no request", async () => {
    const now = Date.parse("2026-12-07T12:00:00Z");
    await writeDbUpdateRequest(
      statusFile,
      { by: BY, commit: COMMIT, hostBackupConfirmed: true },
      now,
    );
    expect(await readDbUpdateRequest(statusFile, now + 29 * 60_000)).not.toBeNull();
    expect(await readDbUpdateRequest(statusFile, now + 31 * 60_000)).toBeNull();
    writeFileSync(join(dir, DB_REQUEST_FILE), '{"version":1,"extra":true}');
    expect(await readDbUpdateRequest(statusFile)).toBeNull();
    writeFileSync(join(dir, DB_REQUEST_FILE), "not json");
    expect(await readDbUpdateRequest(statusFile)).toBeNull();
    await expect(
      writeDbUpdateRequest(statusFile, {
        by: "nobody",
        commit: COMMIT,
        hostBackupConfirmed: false,
      }),
    ).rejects.toThrow();
  });
});

describe("the owner's settings", () => {
  it("are the writer's address with only the user and password changed, safely encoded", () => {
    const url = ownerUrlFrom(WRITER_URL, "oculus_owner", PASSWORD);
    expect(url).toMatch(
      /^postgresql:\/\/oculus_owner:[A-Za-z0-9%._~-]+@localhost:5432\/oculus_db\?sslmode=disable$/,
    );
    expect(decodeURIComponent(new URL(url).password)).toBe(PASSWORD);
    expect(percentEncode("a'b\nc")).toBe("a%27b%0Ac");
    expect(() => ownerUrlFrom("mysql://x@y/z", "o", "p")).toThrow();
    expect(writerRoleFrom(WRITER_URL)).toBe("oculus_writer");
    expect(writerRoleFrom("not a url")).toBeNull();
  });

  it("read back the same through with-env's rule, and carry nothing unsafe", () => {
    const text = ownerEnvText({
      ownerUrl: ownerUrlFrom(WRITER_URL, "oculus_owner", PASSWORD),
      writerRole: "oculus_writer",
      siteEnv: {
        PG_BIN: "/usr/lib/postgresql/18/bin",
        OCULUS_HOST_MANAGED_SCHEMA: "o'n",
        OCULUS_SECRET_KEY: "k",
      },
      hostBackupConfirmed: true,
      commit: COMMIT,
    });
    const values = parseEnvFile(text);
    expect(decodeURIComponent(new URL(values.OCULUS_DATABASE_URL ?? "").password)).toBe(PASSWORD);
    expect(values).toMatchObject({
      OCULUS_WRITER_ROLE: "oculus_writer",
      PG_BIN: "/usr/lib/postgresql/18/bin",
      OCULUS_UPDATE_HOST_BACKUP_CONFIRMED: "yes",
      OCULUS_UPDATE_COMMIT: COMMIT,
    });
    // A value with a quote isn't carried; the site's secrets aren't either.
    expect(values.OCULUS_HOST_MANAGED_SCHEMA).toBeUndefined();
    expect(values.OCULUS_SECRET_KEY).toBeUndefined();
    expect(values.OCULUS_UPDATE_SKIP_BACKUP).toBeUndefined();
  });

  it("say no backup first only with the host's own confirmed (S-365)", async () => {
    const base = {
      ownerUrl: ownerUrlFrom(WRITER_URL, "oculus_owner", PASSWORD),
      writerRole: "oculus_writer",
      siteEnv: {},
      commit: COMMIT,
    };
    expect(
      parseEnvFile(ownerEnvText({ ...base, hostBackupConfirmed: true, skipBackup: true }))
        .OCULUS_UPDATE_SKIP_BACKUP,
    ).toBe("yes");
    expect(
      parseEnvFile(ownerEnvText({ ...base, hostBackupConfirmed: false, skipBackup: true }))
        .OCULUS_UPDATE_SKIP_BACKUP,
    ).toBeUndefined();
    const dir = mkdtempSync(join(tmpdir(), "oculus-skip-"));
    const statusFile = join(dir, "oculus-update-status.json");
    const by = "0b0e0c4a-1111-4222-8333-444455556666";
    await expect(
      writeDbUpdateRequest(statusFile, {
        by,
        commit: COMMIT,
        hostBackupConfirmed: false,
        skipBackup: true,
      }),
    ).rejects.toThrow();
    await writeDbUpdateRequest(statusFile, {
      by,
      commit: COMMIT,
      hostBackupConfirmed: true,
      skipBackup: true,
    });
    const written = JSON.parse(readFileSync(handoffPaths(statusFile).request, "utf8")) as Record<
      string,
      unknown
    >;
    expect(dbUpdateRequestFrom(written)).toMatchObject({ skipBackup: true });
    // A request from before S-365 (no skipBackup) still reads, as a backup first.
    const older = { ...written };
    delete older.skipBackup;
    expect(dbUpdateRequestFrom(older)).toMatchObject({ skipBackup: false });
    expect(dbUpdateRequestFrom({ ...written, hostBackupConfirmed: false })).toBeNull();
    expect(dbUpdateRequestFrom({ ...written, skipBackup: "yes" })).toBeNull();
    expect(dbUpdateRequestFrom({ ...written, other: 1 })).toBeNull();
  });
});

describe("the hand-over", () => {
  it("takes the password only with the ticket from the person who asked, then answers the settings", async () => {
    const { ticket } = await writeDbUpdateRequest(statusFile, {
      by: BY,
      commit: COMMIT,
      hostBackupConfirmed: false,
    });
    const run = receive();
    await socketReady();
    const { dir: folder, socket } = handoffPaths(statusFile);
    expect(statSync(folder).mode & 0o777).toBe(0o700);
    expect(statSync(socket).mode & 0o077).toBe(0);
    expect(await readDbUpdateProgress(statusFile)).toMatchObject({
      state: "waiting_for_password",
      commit: COMMIT,
      backup: null,
    });
    const send = (m: Partial<{ ticket: string; by: string; owner: string; password: string }>) =>
      deliverOwnerPassword(statusFile, {
        ticket,
        by: BY,
        owner: "oculus_owner",
        password: PASSWORD,
        ...m,
      });
    // The attack: someone else's session, or no ticket, with the right password.
    expect(await send({ by: OTHER })).toEqual({ ok: false, reason: "ticket" });
    expect(await send({ ticket: "y".repeat(43) })).toEqual({ ok: false, reason: "ticket" });
    expect(await send({ password: "wrong" })).toEqual({ ok: false, reason: "wrong_password" });
    expect(await send({ owner: "oculus_writer" })).toEqual({ ok: false, reason: "not_owner" });
    expect(await send({ owner: "bad name;" })).toEqual({ ok: false, reason: "bad_message" });
    expect(await send({})).toEqual({ ok: true });
    const result = await run;
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const values = parseEnvFile(result.ownerEnv);
    expect(decodeURIComponent(new URL(values.OCULUS_DATABASE_URL ?? "").password)).toBe(PASSWORD);
    expect(values.OCULUS_WRITER_ROLE).toBe("oculus_writer");
    // Taken: the request is gone, the socket too, and no file holds the password.
    expect(await readDbUpdateRequest(statusFile)).toBeNull();
    expect(() => lstatSync(socket)).toThrow();
    const onDisk = everyFileText(dir);
    expect(onDisk).not.toContain(PASSWORD);
    expect(onDisk).not.toContain(percentEncode(PASSWORD));
    expect(onDisk).not.toContain(ticket);
  });

  it("gives up after five wrong passwords and withdraws the request", async () => {
    const { ticket } = await writeDbUpdateRequest(statusFile, {
      by: BY,
      commit: COMMIT,
      hostBackupConfirmed: false,
    });
    const run = receive();
    await socketReady();
    const answers = [];
    for (let i = 0; i < 5; i++) {
      answers.push(
        await deliverOwnerPassword(statusFile, {
          ticket,
          by: BY,
          owner: "oculus_owner",
          password: `guess-${String(i)}`,
        }),
      );
    }
    expect(answers.slice(0, 4)).toEqual(Array(4).fill({ ok: false, reason: "wrong_password" }));
    expect(answers[4]).toEqual({ ok: false, reason: "too_many_tries" });
    expect(await run).toEqual({ ok: false, reason: "refused" });
    expect(await readDbUpdateRequest(statusFile)).toBeNull();
    expect(await readDbUpdateProgress(statusFile)).toMatchObject({ state: "refused" });
    // Nothing listens any more.
    expect(
      await deliverOwnerPassword(statusFile, {
        ticket,
        by: BY,
        owner: "oculus_owner",
        password: PASSWORD,
      }),
    ).toBe("not_waiting");
  });

  it("stops waiting when the time is up, or the request is withdrawn", async () => {
    await writeDbUpdateRequest(statusFile, { by: BY, commit: COMMIT, hostBackupConfirmed: false });
    expect(await receive({ waitMs: 50 })).toEqual({ ok: false, reason: "expired" });
    expect(await readDbUpdateRequest(statusFile)).toBeNull();
    expect(await readDbUpdateProgress(statusFile)).toMatchObject({ state: "expired" });

    await writeDbUpdateRequest(statusFile, { by: BY, commit: COMMIT, hostBackupConfirmed: false });
    const run = receive();
    await socketReady();
    await cancelDbUpdateRequest(statusFile);
    expect(await run).toEqual({ ok: false, reason: "cancelled" });
    expect(await readDbUpdateProgress(statusFile)).toMatchObject({ state: "cancelled" });
  });

  it("leaves a newer request alone when it replaces the one it waited for", async () => {
    await writeDbUpdateRequest(statusFile, { by: BY, commit: COMMIT, hostBackupConfirmed: false });
    const run = receive();
    await socketReady();
    await writeDbUpdateRequest(statusFile, {
      by: OTHER,
      commit: COMMIT,
      hostBackupConfirmed: true,
    });
    expect(await run).toEqual({ ok: false, reason: "cancelled" });
    expect(await readDbUpdateRequest(statusFile)).toMatchObject({ by: OTHER });
  });

  it("refuses a message over 4 KiB, and says when nothing listens", async () => {
    const { ticket } = await writeDbUpdateRequest(statusFile, {
      by: BY,
      commit: COMMIT,
      hostBackupConfirmed: false,
    });
    expect(
      await deliverOwnerPassword(statusFile, {
        ticket,
        by: BY,
        owner: "oculus_owner",
        password: PASSWORD,
      }),
    ).toBe("not_waiting");
    const run = receive({ waitMs: 3000 });
    await socketReady();
    expect(
      await deliverOwnerPassword(statusFile, {
        ticket,
        by: BY,
        owner: "oculus_owner",
        password: "x".repeat(5000),
      }),
    ).toEqual({ ok: false, reason: "bad_message" });
    expect(
      await deliverOwnerPassword(statusFile, {
        ticket,
        by: BY,
        owner: "oculus_owner",
        password: PASSWORD,
      }),
    ).toEqual({
      ok: true,
    });
    expect((await run).ok).toBe(true);
  });

  it("needs the site's database setting, and withdraws the request without one", async () => {
    await writeDbUpdateRequest(statusFile, { by: BY, commit: COMMIT, hostBackupConfirmed: false });
    expect(await receive({ siteEnv: {} })).toEqual({ ok: false, reason: "no_settings" });
    expect(await readDbUpdateRequest(statusFile)).toBeNull();
  });
});

describe("a run that fails inside", () => {
  it("answers and keeps listening when the owner check throws", async () => {
    const { ticket } = await writeDbUpdateRequest(statusFile, {
      by: BY,
      commit: COMMIT,
      hostBackupConfirmed: false,
    });
    let calls = 0;
    const run = receive({
      checkOwner: () => {
        calls += 1;
        return calls === 1 ? Promise.reject(new Error("invented")) : Promise.resolve("ok");
      },
    });
    await socketReady();
    const message = { ticket, by: BY, owner: "oculus_owner", password: PASSWORD };
    expect(await deliverOwnerPassword(statusFile, message)).toEqual({
      ok: false,
      reason: "unreachable",
    });
    expect(await deliverOwnerPassword(statusFile, message)).toEqual({ ok: true });
    expect((await run).ok).toBe(true);
  });
});

describe("the progress file", () => {
  it("is read strictly: a backup path of plain characters only", () => {
    const base = { version: 1, at: "2026-12-07T12:00:00Z", state: "failed", commit: COMMIT };
    expect(
      dbUpdateProgressFrom({
        ...base,
        step: "migrating",
        backup: "/home/u1/oculus-backups/before-aaaaaaaa-20261207T120000Z.oculus-backup",
      }),
    ).toMatchObject({ state: "failed", step: "migrating" });
    expect(dbUpdateProgressFrom({ ...base, step: "switching", backup: "" })).toMatchObject({
      step: "switching",
    });
    expect(dbUpdateProgressFrom({ ...base, step: "", backup: "" })).toMatchObject({
      step: null,
      backup: null,
    });
    expect(dbUpdateProgressFrom({ ...base, backup: "<script>" })).toBeNull();
    expect(dbUpdateProgressFrom({ ...base, backup: "../../etc/passwd" })).toBeNull();
    expect(dbUpdateProgressFrom({ ...base, state: "done" })).toBeNull();
    expect(dbUpdateProgressFrom({ ...base, extra: 1 })).toBeNull();
  });
});

describe("the command update.sh runs", () => {
  it("says the waiting commit and whether the host's backup was confirmed", async () => {
    const out: string[] = [];
    expect(
      await runHandoffCli(
        ["request", "--status", statusFile],
        (t) => out.push(t),
        () => undefined,
      ),
    ).toBe(1);
    await writeDbUpdateRequest(statusFile, { by: BY, commit: COMMIT, hostBackupConfirmed: true });
    expect(
      await runHandoffCli(
        ["request", "--status", statusFile],
        (t) => out.push(t),
        () => undefined,
      ),
    ).toBe(0);
    expect(out).toEqual([`${COMMIT} yes\n`]);
    expect(
      await runHandoffCli(
        ["other"],
        () => undefined,
        () => undefined,
      ),
    ).toBe(2);
  });

  it("prints the owner's settings only on standard output once the password is right", async () => {
    const env = join(dir, "oculus.env");
    writeFileSync(env, `OCULUS_DATABASE_URL='${WRITER_URL}'\n`);
    const { ticket } = await writeDbUpdateRequest(statusFile, {
      by: BY,
      commit: COMMIT,
      hostBackupConfirmed: false,
    });
    const out: string[] = [];
    const err: string[] = [];
    const run = runHandoffCli(
      ["receive", "--status", statusFile, "--env", env],
      (t) => out.push(t),
      (l) => err.push(l),
      (url) =>
        Promise.resolve(
          decodeURIComponent(new URL(url).password) === PASSWORD ? "ok" : "wrong_password",
        ),
    );
    await socketReady();
    await deliverOwnerPassword(statusFile, {
      ticket,
      by: BY,
      owner: "oculus_owner",
      password: "nope",
    });
    await deliverOwnerPassword(statusFile, {
      ticket,
      by: BY,
      owner: "oculus_owner",
      password: PASSWORD,
    });
    expect(await run).toBe(0);
    expect(parseEnvFile(out.join("")).OCULUS_WRITER_ROLE).toBe("oculus_writer");
    // The log lines never hold the password.
    expect(err.join("\n")).toContain("refused by the database");
    expect(err.join("\n")).not.toContain("nope");
    expect(err.join("\n")).not.toContain(PASSWORD);
  });
});

describe("the owner's sign-in saved on the server (S-598)", () => {
  it("installs with the saved sign-in opened by the key in oculus.env, with no socket or wait", async () => {
    const { randomBytes } = await import("node:crypto");
    const { loadSecretKeyring } = await import("@oculus/db");
    const { saveOwnerSignIn, readSavedOwner } = await import("./update-owner-saved.js");
    const secret = randomBytes(32).toString("base64url");
    const env = join(dir, "oculus.env");
    writeFileSync(env, `OCULUS_DATABASE_URL='${WRITER_URL}'\nOCULUS_SECRET_KEY='${secret}'\n`);
    await saveOwnerSignIn(statusFile, loadSecretKeyring({ OCULUS_SECRET_KEY: secret }), {
      owner: "oculus_owner",
      password: PASSWORD,
      by: BY,
    });
    await writeDbUpdateRequest(statusFile, {
      by: BY,
      commit: COMMIT,
      hostBackupConfirmed: false,
      useSaved: true,
    });
    const out: string[] = [];
    const err: string[] = [];
    const code = await runHandoffCli(
      ["receive", "--status", statusFile, "--env", env],
      (t) => out.push(t),
      (l) => err.push(l),
      (url) =>
        Promise.resolve(
          decodeURIComponent(new URL(url).password) === PASSWORD ? "ok" : "wrong_password",
        ),
    );
    expect(code).toBe(0);
    const settings = parseEnvFile(out.join(""));
    expect(settings.OCULUS_UPDATE_COMMIT).toBe(COMMIT);
    expect(decodeURIComponent(new URL(settings.OCULUS_DATABASE_URL ?? "").password)).toBe(PASSWORD);
    expect(err.join("\n")).not.toContain(PASSWORD);
    // No socket was made, the request is taken, and nothing on disk holds the password.
    expect(await readDbUpdateRequest(statusFile)).toBeNull();
    expect(everyFileText(dir)).not.toContain(PASSWORD);
    expect(await readSavedOwner(statusFile)).not.toBeNull();
  });

  it("refuses and forgets a saved sign-in the database refuses, and refuses one that doesn't open", async () => {
    const { randomBytes } = await import("node:crypto");
    const { loadSecretKeyring } = await import("@oculus/db");
    const { saveOwnerSignIn, readSavedOwner } = await import("./update-owner-saved.js");
    const env = join(dir, "oculus.env");
    // The key in oculus.env isn't the one it was saved with.
    writeFileSync(
      env,
      `OCULUS_DATABASE_URL='${WRITER_URL}'\nOCULUS_SECRET_KEY='${randomBytes(32).toString("base64url")}'\n`,
    );
    await saveOwnerSignIn(
      statusFile,
      loadSecretKeyring({ OCULUS_SECRET_KEY: randomBytes(32).toString("base64url") }),
      { owner: "oculus_owner", password: PASSWORD, by: BY },
    );
    await writeDbUpdateRequest(statusFile, {
      by: BY,
      commit: COMMIT,
      hostBackupConfirmed: false,
      useSaved: true,
    });
    const err: string[] = [];
    const ok = () => Promise.resolve("ok" as const);
    expect(
      await runHandoffCli(
        ["receive", "--status", statusFile, "--env", env],
        () => undefined,
        (l) => err.push(l),
        ok,
      ),
    ).toBe(1);
    expect(err.join("\n")).toContain("doesn't open");
    // Its own state since S-622, so the tab can say the saved sign-in wasn't used.
    expect((await readDbUpdateProgress(statusFile))?.state).toBe("saved_refused");
    // Not forgotten for a key mismatch: the right key may come back.
    expect(await readSavedOwner(statusFile)).not.toBeNull();

    // Refused by the database: forgotten.
    const secret = randomBytes(32).toString("base64url");
    writeFileSync(env, `OCULUS_DATABASE_URL='${WRITER_URL}'\nOCULUS_SECRET_KEY='${secret}'\n`);
    await saveOwnerSignIn(statusFile, loadSecretKeyring({ OCULUS_SECRET_KEY: secret }), {
      owner: "oculus_owner",
      password: PASSWORD,
      by: BY,
    });
    await writeDbUpdateRequest(statusFile, {
      by: BY,
      commit: COMMIT,
      hostBackupConfirmed: false,
      useSaved: true,
    });
    expect(
      await runHandoffCli(
        ["receive", "--status", statusFile, "--env", env],
        () => undefined,
        (l) => err.push(l),
        () => Promise.resolve("wrong_password"),
      ),
    ).toBe(1);
    expect(err.join("\n")).toContain("so it was forgotten");
    expect(await readSavedOwner(statusFile)).toBeNull();
    expect(everyFileText(dir)).not.toContain(PASSWORD);
  });

  it("reads an older request without useSaved as typed", () => {
    const r = dbUpdateRequestFrom({
      version: 1,
      at: "2026-12-01T00:00:00Z",
      expiresAt: "2026-12-01T00:30:00Z",
      by: BY,
      commit: COMMIT,
      hostBackupConfirmed: false,
      ticketHash: "0".repeat(64),
    });
    expect(r?.useSaved).toBe(false);
    expect(
      dbUpdateRequestFrom({
        version: 1,
        at: "2026-12-01T00:00:00Z",
        expiresAt: "2026-12-01T00:30:00Z",
        by: BY,
        commit: COMMIT,
        hostBackupConfirmed: false,
        ticketHash: "0".repeat(64),
        useSaved: "yes",
      }),
    ).toBeNull();
  });
});
