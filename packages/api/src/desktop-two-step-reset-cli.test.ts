// The desktop's way out when the secret key is truly lost (S-034g, D-129):
// against a real throwaway database, with invented people and fake keys.
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createServer as createHttpServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { privateTempFolder } from "./desktop-folder.fixtures.js";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runManagerPasswordCli } from "../../db/src/manager-password-cli.js";
import { migrate, openDatabase, setUpFirstInstall, type Database } from "@oculus/db";
import type { UserId } from "@oculus/core";
import {
  FAKE_TEST_SECRET_KEY,
  FAKE_TEST_SECRET_KEY_2,
  giveTestFactor,
  testKeyring,
} from "../../db/src/second-factor.fixtures.js";
import { loadSecretKeyring } from "../../db/src/secret-key.js";
import { sql } from "../../db/src/sql.js";
import {
  freshDatabase,
  setUpFirstInstallAsBefore,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { defaultMigrationsDir } from "../../db/src/migrate.js";
import { instanceProof, takeLock } from "./desktop.js";
import { CONFIRMATION, runTwoStepReset } from "./desktop-two-step-reset-cli.js";

let database: TestDatabase;
let db: Database;
let folder: string;
let rootId: UserId;

beforeAll(async () => {
  database = await freshDatabase();
  await migrate({ connectionString: database.url });
  db = openDatabase(database.url, { max: 2 });
  const result = await setUpFirstInstall(db, {
    email: "keyloss.root@example.org",
    displayName: "Invented Root",
    password: "Invented lost key lantern 2026",
    organizationName: "Invented Historical Society",
    siteName: "Invented Archive",
  });
  if (!result.ok) throw new Error("setup failed");
  rootId = result.value.userId;
}, 120_000);
afterAll(async () => {
  await db.close();
  await database.drop();
});
beforeEach(() => {
  folder = privateTempFolder("oculus-desktop-2sr-");
  writeFileSync(join(folder, "desktop.json"), JSON.stringify({ databaseUrl: database.url }), {
    mode: 0o600,
  });
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

function run(answers: (string | undefined)[], env: Record<string, string> = {}) {
  const lines: string[] = [];
  const asked: string[] = [];
  const done = runTwoStepReset({
    env: { OCULUS_DESKTOP_HOME: folder, ...env },
    ask: (question) => {
      asked.push(question);
      return Promise.resolve(answers.shift());
    },
    out: (l) => lines.push(l),
    err: (l) => lines.push(`ERR ${l}`),
    now: () => new Date("2026-11-30T08:00:00.000Z"),
    probeTimeoutMs: 1000,
  });
  return { done, lines, asked };
}

async function liveFactors(): Promise<number> {
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM public.second_factors WHERE state <> 'revoked'`);
  return row?.n ?? -1;
}

describe("npm run desktop:two-step-reset", () => {
  it("has nothing to do when every set-up opens with the key file's key", async () => {
    await giveTestFactor(db, testKeyring(), rootId, 1, 10);
    writeFileSync(join(folder, "secret-key"), `${FAKE_TEST_SECRET_KEY}\n`, { mode: 0o600 });
    const r = run([]);
    expect(await r.done).toBe(0);
    expect(r.lines.join("\n")).toContain("Nothing to reset");
    expect(r.asked).toEqual([]);
    expect(await liveFactors()).toBe(1);
  });

  it("refuses a database a restore left unfinished (S-094a)", async () => {
    const before = await liveFactors();
    await db.execute(sql`CREATE SCHEMA oculus_restore_unfinished`);
    try {
      const r = run([]);
      expect(await r.done).toBe(1);
      expect(r.lines.join("\n")).toContain("A restore into this database did not finish");
    } finally {
      await db.execute(sql`DROP SCHEMA oculus_restore_unfinished`);
    }
    expect(await liveFactors()).toBe(before);
  });

  describe("while Oculus runs on this computer (S-120)", () => {
    async function lostKeyInstall(): Promise<void> {
      // One live set-up per person: reuse one an earlier test left (sealed with the same fake key).
      if ((await liveFactors()) === 0) await giveTestFactor(db, testKeyring(), rootId, 1, 10);
      writeFileSync(join(folder, "secret-key"), `${FAKE_TEST_SECRET_KEY_2}\n`, { mode: 0o600 });
    }

    it("refuses while a launcher is starting, and changes nothing", async () => {
      await lostKeyInstall();
      const before = await liveFactors();
      const lock = await takeLock(folder, "test-database");
      expect(lock.kind).toBe("taken");
      try {
        const r = run([CONFIRMATION]);
        expect(await r.done).toBe(1);
        expect(r.lines.join("\n")).toContain("Oculus is starting on this computer");
        expect(r.asked).toEqual([]);
      } finally {
        if (lock.kind === "taken") lock.release();
      }
      expect(await liveFactors()).toBe(before);
    });

    it("refuses while a launcher answers at its address, and names the address", async () => {
      await lostKeyInstall();
      const before = await liveFactors();
      const lock = await takeLock(folder, "test-database");
      if (lock.kind !== "taken") throw new Error("lock not taken");
      const server: Server = createHttpServer((req, res) => {
        const challenge = new URL(req.url ?? "/", "http://127.0.0.1").searchParams.get("challenge");
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ proof: instanceProof(lock.lock.token, challenge ?? "") }));
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      try {
        const { port } = server.address() as AddressInfo;
        expect(lock.setUrl(`http://127.0.0.1:${String(port)}/`)).toBe(true);
        const r = run([CONFIRMATION]);
        expect(await r.done).toBe(1);
        expect(r.lines.join("\n")).toContain(
          `Oculus is running on this computer (http://127.0.0.1:${String(port)}/)`,
        );
        expect(r.asked).toEqual([]);
      } finally {
        lock.release();
        await new Promise<void>((resolve) =>
          server.close(() => {
            resolve();
          }),
        );
      }
      expect(await liveFactors()).toBe(before);
    });

    it("goes on when the lock is stale (its launcher is gone)", async () => {
      await lostKeyInstall();
      writeFileSync(
        join(folder, "desktop.lock"),
        JSON.stringify({
          pid: 2_147_483_000,
          token: "a".repeat(43),
          database: "test-database",
          started: Date.now() - 60 * 60_000,
        }),
        { mode: 0o600 },
      );
      const r = run([undefined]);
      expect(await r.done).toBe(1);
      // It got as far as asking for the typed confirmation; nobody typed it.
      expect(r.asked).toHaveLength(1);
      expect(r.lines.join("\n")).not.toContain("nothing was changed");
    });
  });

  it("keeps set-ups a previous key opens (OCULUS_SECRET_KEY_PREVIOUS)", async () => {
    const r = run([], {
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2,
      OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY,
    });
    expect(await r.done).toBe(0);
    expect(r.lines.join("\n")).toContain("Nothing to reset");
  });

  it.runIf(process.platform !== "win32")(
    "refuses a desktop.json others can change, before asking or changing anything (S-034c)",
    async () => {
      const before = await liveFactors();
      chmodSync(join(folder, "desktop.json"), 0o666);
      try {
        const r = run(["RESET"]);
        expect(await r.done).toBe(1);
        expect(r.asked).toHaveLength(0);
        expect(r.lines.join("\n")).toContain("can be changed by other people");
        expect(await liveFactors()).toBe(before);
      } finally {
        chmodSync(join(folder, "desktop.json"), 0o600);
      }
    },
  );

  it("changes nothing without the typed confirmation", async () => {
    // No key file: the key is lost.
    for (const answer of [undefined, "yes", "reset"]) {
      const r = run([answer]);
      expect(await r.done).toBe(1);
      expect(r.lines.join("\n")).toContain("1 two-step sign-in set-up (1 person)");
      expect(r.lines.join("\n")).toContain("Nothing was changed.");
    }
    expect(await liveFactors()).toBe(1);
  });

  it("refuses an unusable OCULUS_SECRET_KEY before reading the database", async () => {
    const r = run([], { OCULUS_SECRET_KEY: "too short" });
    expect(await r.done).toBe(2);
    expect(r.asked).toEqual([]);
    expect(await liveFactors()).toBe(1);
  });

  it("uses only desktop.json's database, never one from the environment", async () => {
    writeFileSync(join(folder, "desktop.json"), JSON.stringify({ port: 4999 }));
    const r = run([], { OCULUS_DATABASE_URL: database.url });
    expect(await r.done).toBe(2);
    expect(r.asked).toEqual([]);
  });

  it("with the key lost, revokes the set-ups and moves an unusable key file aside", async () => {
    writeFileSync(join(folder, "secret-key"), "not a key\n", { mode: 0o600 });
    const r = run([` ${CONFIRMATION.toUpperCase()} `]);
    expect(await r.done, r.lines.join("\n")).toBe(0);
    const printed = r.lines.join("\n");
    expect(printed).toContain("Done: 1 set-up revoked");
    expect(printed).not.toContain(FAKE_TEST_SECRET_KEY);
    expect(await liveFactors()).toBe(0);
    expect(existsSync(join(folder, "secret-key"))).toBe(false);
    expect(readdirSync(folder)).toContain("secret-key.unusable-2026-11-30T08-00-00-000Z");
    // A second run has nothing left to do.
    const again = run([]);
    expect(await again.done).toBe(0);
    expect(again.lines.join("\n")).toContain("Nothing to reset");
  });

  it("keeps the set-ups the key in use opens and revokes only the others", async () => {
    const lost = loadSecretKeyring({ OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2 });
    await giveTestFactor(db, lost, rootId, 1, 10);
    const r = run([CONFIRMATION], { OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY });
    expect(await r.done, r.lines.join("\n")).toBe(0);
    expect(await liveFactors()).toBe(0);
    await giveTestFactor(db, testKeyring(), rootId, 1, 10);
    const kept = run([], { OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY });
    expect(await kept.done).toBe(0);
    expect(await liveFactors()).toBe(1);
  });

  // From S-034g's review.
  it("refuses a mistyped previous key rather than count its set-ups as lost", async () => {
    const before = await liveFactors();
    const r = run([CONFIRMATION], {
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2,
      OCULUS_SECRET_KEY_PREVIOUS: `${FAKE_TEST_SECRET_KEY.slice(0, -3)} `,
    });
    expect(await r.done).toBe(2);
    expect(r.asked).toEqual([]);
    expect(r.lines.join("\n")).toContain("OCULUS_SECRET_KEY_PREVIOUS");
    expect(r.lines.join("\n")).not.toContain(FAKE_TEST_SECRET_KEY.slice(0, -3));
    expect(await liveFactors()).toBe(before);
  });

  it("says where it looked for the key before asking", async () => {
    expect(await liveFactors()).toBe(1);
    const noFile = run([undefined]);
    expect(await noFile.done).toBe(1);
    expect(noFile.lines.join("\n")).toContain(
      `${join(folder, "secret-key")} (there is no such file), and OCULUS_SECRET_KEY isn't set`,
    );
    expect(noFile.lines.join("\n")).toContain("Close Oculus");
    const fromEnv = run([undefined], { OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2 });
    expect(await fromEnv.done).toBe(1);
    expect(fromEnv.lines.join("\n")).toContain("the OCULUS_SECRET_KEY setting of this window");
    expect(await liveFactors()).toBe(1);
  });

  it("says so when only a previous key opens the set-ups and no key is in use", async () => {
    const r = run([], { OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY });
    expect(await r.done).toBe(0);
    expect(r.asked).toEqual([]);
    expect(r.lines.join("\n")).toContain("put that previous key back");
    expect(r.lines.join("\n")).not.toContain("Start Oculus as usual");
    expect(await liveFactors()).toBe(1);
  });

  it("refuses when the owner's and the app's addresses are different databases", async () => {
    const other = await freshDatabase();
    try {
      await migrate({ connectionString: other.url });
      writeFileSync(
        join(folder, "desktop.json"),
        JSON.stringify({ databaseUrl: other.url, ownerDatabaseUrl: database.url }),
      );
      const r = run([CONFIRMATION]);
      expect(await r.done).toBe(1);
      expect(r.asked).toEqual([]);
      expect(r.lines.join("\n")).toContain("different databases");
      expect(await liveFactors()).toBe(1);
    } finally {
      await other.drop();
    }
  });

  it("updates a database that never got this release's changes, backing it up first", async () => {
    // A stuck install: the launcher refuses (key lost) before it migrates,
    // so the database stops just short of 0117.
    const old = await freshDatabase();
    const dir = privateTempFolder("oculus-2sr-migrations-");
    const oldDb = openDatabase(old.url, { max: 2 });
    try {
      for (const name of readdirSync(defaultMigrationsDir())) {
        if (name < "0117_") copyFileSync(join(defaultMigrationsDir(), name), join(dir, name));
      }
      await migrate({ connectionString: old.url, dir });
      // The hash that release made (U-004: before 0252, scrypt only).
      const set = await setUpFirstInstallAsBefore(oldDb, {
        email: "keyloss.old@example.org",
        displayName: "Invented Old Root",
        password: "Invented lost key lantern 2026",
        organizationName: "Invented Old Society",
        siteName: "Invented Old Archive",
      });
      if (!set.ok) throw new Error("setup failed");
      await giveTestFactor(oldDb, testKeyring(), set.value.userId, 1, 10);
      const live = async (): Promise<number> =>
        (
          await oldDb.rows<{ n: number }>(sql`
            SELECT count(*)::int AS n FROM public.second_factors WHERE state <> 'revoked'`)
        )[0]?.n ?? -1;

      // Not confirmed: nothing is migrated or backed up.
      writeFileSync(join(folder, "desktop.json"), JSON.stringify({ databaseUrl: old.url }));
      const refused = run(["no"]);
      expect(await refused.done).toBe(1);
      expect(existsSync(join(folder, "backups"))).toBe(false);
      const [early] = await oldDb.rows<{ present: boolean }>(
        sql`SELECT to_regclass('public.second_factor_key_losses') IS NOT NULL AS present`,
      );
      expect(early?.present).toBe(false);

      // Nobody has signed in since scrypt ended (0891, S-139): it says how to
      // set the password, and goes on once that is done.
      const held = run([CONFIRMATION]);
      expect(await held.done).toBe(1);
      expect(held.lines.join("\n")).toContain("Backup saved:");
      expect(held.lines.join("\n")).toContain("npm run db:manager-password");
      expect(await live()).toBe(1);
      const answers = [
        "keyloss.old@example.org",
        "Invented newer key lantern",
        "Invented newer key lantern",
      ];
      const said: string[] = [];
      const say = (line: string): void => {
        said.push(line);
      };
      expect(
        await runManagerPasswordCli(
          { OCULUS_DATABASE_URL: old.url },
          () => Promise.resolve(answers.shift()),
          say,
          say,
        ),
        said.join("\n"),
      ).toBe(0);

      const r = run([CONFIRMATION]);
      expect(await r.done, r.lines.join("\n")).toBe(0);
      const printed = r.lines.join("\n");
      expect(printed).toContain("Done: 1 set-up revoked");
      expect(readdirSync(join(folder, "backups")).some((f) => f.endsWith(".oculus-backup"))).toBe(
        true,
      );
      expect(await live()).toBe(0);
      const [logged] = await oldDb.rows<{ n: number }>(sql`
        SELECT count(*)::int AS n FROM public.system_events
        WHERE kind = 'second_factors_key_lost'`);
      expect(logged?.n).toBe(1);
      // The launcher's next start brings in what the first run stopped at.
      expect((await migrate({ connectionString: old.url })).applied).toEqual([
        "0891_end_scrypt_passwords.sql",
      ]);
    } finally {
      await oldDb.close();
      await old.drop();
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(folder, { recursive: true });
    }
  }, 120_000);
});
