// S-621: the update job's `receive` step with the owner's sign-in saved on
// the server (S-598, D-557), run the way deploy/siteground/update.sh runs
// it: a child process (`node update-owner-handoff.js receive --status FILE
// --env FILE`), nothing connecting to its socket. On the live install it
// exited at once with "unsettled top-level await": update-owner-saved.js,
// loaded on demand by the running command, imported the command's own
// module, which was still waiting at its top level for that very import.
//
// The test compiles the sources one file to a file, as `tsc` builds dist/
// (so the module graph is the one Node sees on the host, not one merged
// bundle), and fails on an unsettled
// await, on a hang, or on the password reaching the output. Every value is
// invented; the database is the throwaway test server.
import { spawn } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadSecretKeyring } from "../../db/src/secret-key.js";
import { openDatabase } from "../../db/src/client.js";
import { sql } from "../../db/src/sql.js";
import {
  readDbUpdateProgress,
  readDbUpdateRequest,
  writeDbUpdateRequest,
} from "./update-owner-handoff.js";
import { saveOwnerSignIn, savedOwnerPath } from "./update-owner-saved.js";

const API_SRC = dirname(fileURLToPath(import.meta.url));
const ROOT = join(API_SRC, "..", "..", "..");
/** The api modules the command loads, each its own file as in dist/. */
const ENTRIES = [
  "update-owner-handoff.ts",
  "update-owner-paths.ts",
  "update-owner-saved.ts",
  "with-env.ts",
];
const PASSWORD = "saved-owner-pw-plugh";
const BY = "11111111-2222-4333-8444-555555555555";
const COMMIT = "c".repeat(40);
const SITE_KEY = FAKE_TEST_SECRET_KEY;

/** Every source file of a package (not tests or fixtures), compiled one to one. */
function sources(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".ts") && !/\.(test|fixtures|d)\.ts$/.test(f))
    .map((f) => join(dir, f));
}

interface Run {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** The command as update.sh starts it; killed (and failed) if it hangs. */
function runReceive(command: string, statusFile: string, envFile: string): Promise<Run> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [command, "receive", "--status", statusFile, "--env", envFile],
      {
        stdio: ["ignore", "pipe", "pipe"],
        // As update.sh exports them for every node it starts on the host.
        env: {
          PATH: process.env.PATH ?? "/usr/bin:/bin",
          NODE_OPTIONS: "--v8-pool-size=1 --disable-wasm-trap-handler",
        },
      },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString("utf8")));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString("utf8")));
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`receive hung; stderr so far: ${stderr}`));
    }, 30_000);
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

describe("receive with the saved owner's sign-in, run as update.sh runs it (S-621)", () => {
  let work: string;
  let command: string;
  let database: TestDatabase | undefined;
  /** The test server's own superuser stands in for the owner of Oculus's tables. */
  let ownerName: string;
  let loggingUrl = "";
  let writerUrl: string;

  beforeAll(async () => {
    work = mkdtempSync(join(tmpdir(), "oculus-s621-"));
    // Like the host's copy: each package compiled file for file into its
    // dist/, @oculus/core and @oculus/db found through node_modules, every
    // other npm package linked from the repository's node_modules.
    const modules = join(work, "node_modules");
    mkdirSync(join(modules, "@oculus"), { recursive: true });
    for (const name of readdirSync(join(ROOT, "node_modules"))) {
      if (name === "@oculus" || name.startsWith(".")) continue;
      symlinkSync(join(ROOT, "node_modules", name), join(modules, name));
    }
    const compile = (entryPoints: string[], outbase: string, outdir: string) =>
      build({
        entryPoints,
        outbase,
        outdir,
        bundle: false,
        format: "esm",
        platform: "node",
        target: "node22",
        logLevel: "silent",
      });
    for (const pkg of ["core", "db"]) {
      const src = join(ROOT, "packages", pkg, "src");
      const target = join(modules, "@oculus", pkg);
      await compile(sources(src), src, join(target, "dist"));
      copyFileSync(join(ROOT, "packages", pkg, "package.json"), join(target, "package.json"));
    }
    const api = join(work, "api");
    await compile(
      ENTRIES.map((e) => join(API_SRC, e)),
      API_SRC,
      join(api, "dist"),
    );
    writeFileSync(join(api, "package.json"), '{"type":"module"}\n');
    command = join(api, "dist", "update-owner-handoff.js");

    const fresh = await freshDatabase();
    database = fresh;
    const url = new URL(fresh.url);
    ownerName = decodeURIComponent(url.username);
    // The owner's table, owned by the test server's user (checkOwnerConnection's test).
    const db = openDatabase(fresh.url);
    try {
      await db.execute(sql`CREATE TABLE oculus_migrations (id integer)`);
      // A user that doesn't own the table (cluster-wide, so made afresh).
      await db.execute(sql`DROP ROLE IF EXISTS s621_not_owner`);
      // Its password is PASSWORD's (DDL takes no parameters), so it signs in and isn't the owner.
      await db.execute(sql`CREATE ROLE s621_not_owner LOGIN PASSWORD 'saved-owner-pw-plugh'`);
      // The change log's columns this writes, and a writer that may only add
      // rows (S-599; the table's own rules: system-events-owner.test.ts).
      await db.execute(
        sql`CREATE TABLE system_events (id uuid, actor_id uuid, kind text, source text)`,
      );
      await db.execute(sql`DROP ROLE IF EXISTS s599_writer`);
      await db.execute(sql`CREATE ROLE s599_writer LOGIN PASSWORD 'writer-pw'`);
      await db.execute(sql`GRANT INSERT ON system_events TO s599_writer`);
    } finally {
      await db.close();
    }
    url.username = "s599_writer";
    url.password = "writer-pw";
    loggingUrl = url.toString();
    url.username = "oculus_writer";
    url.password = "writer-pw";
    writerUrl = url.toString();
  }, 120_000);

  afterAll(async () => {
    if (database !== undefined) {
      await database.drop();
      const db = openDatabase(testServerUrl());
      await db.execute(sql`DROP ROLE IF EXISTS s599_writer`);
      await db.execute(sql`DROP ROLE IF EXISTS s621_not_owner`).finally(() => db.close());
    }
    rmSync(work, { recursive: true, force: true });
  });

  /** A fresh state folder: the request asked with the saved sign-in, and the site's settings. */
  async function state(name: string, settings: Record<string, string>) {
    const dir = join(work, name);
    mkdirSync(dir);
    const statusFile = join(dir, "oculus-update-status.json");
    await writeDbUpdateRequest(statusFile, {
      by: BY,
      commit: COMMIT,
      hostBackupConfirmed: false,
      useSaved: true,
    });
    const envFile = join(dir, "oculus.env");
    writeFileSync(
      envFile,
      Object.entries(settings)
        .map(([k, v]) => `${k}='${v}'\n`)
        .join(""),
      { mode: 0o600 },
    );
    return { dir, statusFile, envFile };
  }

  /** No file in the state folder holds the password as text (the sealed one is encrypted). */
  function expectNoPasswordInFiles(dir: string) {
    for (const f of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
      let text: string;
      try {
        text = readFileSync(join(dir, f), "utf8");
      } catch {
        continue; // a folder
      }
      expect(text, f).not.toContain(PASSWORD);
    }
  }

  function expectSettled(run: Run) {
    expect(run.stderr).not.toMatch(/unsettled top-level await/i);
    expect(run.code === 0 || run.code === 1).toBe(true);
    expect(run.stdout + run.stderr).not.toContain(PASSWORD);
  }

  // The test server lets its own user in with any password (trust, as in
  // gate.mjs's throwaway server and CI's service container), so the saved
  // password stands in for the owner's.
  it("answers the owner's settings from the saved sign-in, the password only on standard output", async () => {
    const s = await state("ok", {
      OCULUS_DATABASE_URL: writerUrl,
      OCULUS_SECRET_KEY: SITE_KEY,
    });
    await saveOwnerSignIn(s.statusFile, loadSecretKeyring({ OCULUS_SECRET_KEY: SITE_KEY }), {
      owner: ownerName,
      password: PASSWORD,
      by: BY,
    });
    const run = await runReceive(command, s.statusFile, s.envFile);
    expect(run.stderr).not.toMatch(/unsettled top-level await/i);
    expect(run.stderr).not.toContain(PASSWORD);
    expect(run.code).toBe(0);
    expect(run.stdout).toContain(`OCULUS_UPDATE_COMMIT='${COMMIT}'`);
    expect(run.stdout).toContain(`OCULUS_DATABASE_URL='postgresql://${ownerName}:`);
    expectNoPasswordInFiles(s.dir);
    expect(run.stderr).toContain("using the owner's sign-in saved on the server");
    // Taken: the next run doesn't ask again.
    expect(await readDbUpdateRequest(s.statusFile)).toBeNull();
  }, 60_000);

  it("refuses plainly with exit 1 when no sign-in is saved", async () => {
    const s = await state("none", { OCULUS_DATABASE_URL: writerUrl, OCULUS_SECRET_KEY: SITE_KEY });
    const run = await runReceive(command, s.statusFile, s.envFile);
    expectSettled(run);
    expect(run.code).toBe(1);
    expect(run.stdout).toBe("");
    expect(run.stderr).toContain("none is saved or it doesn't open");
    expect(await readDbUpdateRequest(s.statusFile)).toBeNull();
    // What the Updates tab reads to say so (S-622).
    expect((await readDbUpdateProgress(s.statusFile))?.state).toBe("saved_refused");
  }, 60_000);

  it("refuses with exit 1 when the server's secret key no longer opens it", async () => {
    const s = await state("key", {
      OCULUS_DATABASE_URL: writerUrl,
      OCULUS_SECRET_KEY: Buffer.alloc(32, 7).toString("base64url"),
    });
    await saveOwnerSignIn(s.statusFile, loadSecretKeyring({ OCULUS_SECRET_KEY: SITE_KEY }), {
      owner: ownerName,
      password: PASSWORD,
      by: BY,
    });
    const run = await runReceive(command, s.statusFile, s.envFile);
    expectSettled(run);
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("none is saved or it doesn't open");
  }, 60_000);

  it("forgets a saved sign-in the database refuses, exit 1", async () => {
    const s = await state("wrong", { OCULUS_DATABASE_URL: writerUrl, OCULUS_SECRET_KEY: SITE_KEY });
    // A user that doesn't own the table: the database answers "not the owner".
    const other = "s621_not_owner";
    await saveOwnerSignIn(s.statusFile, loadSecretKeyring({ OCULUS_SECRET_KEY: SITE_KEY }), {
      owner: other,
      password: PASSWORD,
      by: BY,
    });
    const run = await runReceive(command, s.statusFile, s.envFile);
    expectSettled(run);
    expect(run.code).toBe(1);
    expect(run.stdout).toBe("");
    expect(run.stderr).toContain("no longer owns Oculus's tables");
    expectNoPasswordInFiles(s.dir);
    expect(() => readFileSync(savedOwnerPath(s.statusFile))).toThrow();
  }, 60_000);

  it("writes in the change log that it forgot one, and still ends when it can't (S-599)", async () => {
    const forgets = async (name: string, databaseUrl: string) => {
      const s = await state(name, {
        OCULUS_DATABASE_URL: databaseUrl,
        OCULUS_SECRET_KEY: SITE_KEY,
      });
      await saveOwnerSignIn(s.statusFile, loadSecretKeyring({ OCULUS_SECRET_KEY: SITE_KEY }), {
        owner: "s621_not_owner",
        password: PASSWORD,
        by: BY,
      });
      const run = await runReceive(command, s.statusFile, s.envFile);
      expectSettled(run);
      expect(run.code).toBe(1);
      expect(() => readFileSync(savedOwnerPath(s.statusFile))).toThrow();
      return run;
    };
    const db = openDatabase(database?.url ?? "");
    const events = () =>
      db.rows<{ whole: string }>(sql`SELECT row_to_json(e)::text AS whole FROM system_events e`);
    try {
      const run = await forgets("logged", loggingUrl);
      expect(run.stderr).not.toContain("couldn't be written");
      const rows = await events();
      expect(rows.map((r) => JSON.parse(r.whole) as object)).toEqual([
        expect.objectContaining({
          actor_id: null,
          kind: "owner_sign_in_forgotten",
          source: "automatic",
        }),
      ]);
      expect(rows[0]?.whole).not.toContain(PASSWORD);
      expect(rows[0]?.whole).not.toContain("s621_not_owner");
      // No right to write there: said, and nothing else changes.
      await db.execute(sql`REVOKE INSERT ON system_events FROM s599_writer`);
      const refused = await forgets("unlogged", loggingUrl);
      expect(refused.stderr).toContain("couldn't be written in the change log");
      expect(await events()).toHaveLength(1);
    } finally {
      await db.close();
    }
  }, 60_000);

  it("refuses with exit 1 when the database can't be reached", async () => {
    const s = await state("down", {
      OCULUS_DATABASE_URL: "postgresql://oculus_writer:w@127.0.0.1:1/oculus",
      OCULUS_SECRET_KEY: SITE_KEY,
    });
    await saveOwnerSignIn(s.statusFile, loadSecretKeyring({ OCULUS_SECRET_KEY: SITE_KEY }), {
      owner: "oculus_owner",
      password: PASSWORD,
      by: BY,
    });
    const run = await runReceive(command, s.statusFile, s.envFile);
    expectSettled(run);
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("couldn't reach the database");
    expectNoPasswordInFiles(s.dir);
  }, 60_000);
});

// The rule update-owner-paths.ts states: nothing the command loads on demand
// imports the command's own module.
describe("the handoff command's on-demand modules (S-621)", () => {
  it("never import the command back", () => {
    const command = readFileSync(join(API_SRC, "update-owner-handoff.ts"), "utf8");
    const loaded = [...command.matchAll(/import\("\.\/([a-z0-9-]+)\.js"\)/g)].map((m) => m[1]);
    expect(loaded).toContain("update-owner-saved");
    for (const name of loaded) {
      const text = readFileSync(join(API_SRC, `${String(name)}.ts`), "utf8");
      expect(text, String(name)).not.toMatch(/from "\.\/update-owner-handoff\.js"/);
    }
    expect(command).not.toMatch(/^\s*process\.exitCode = await /m);
  });
});
