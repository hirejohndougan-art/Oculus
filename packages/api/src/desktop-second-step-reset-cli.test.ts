// The desktop's way out when the secret key is truly lost (S-034g, D-129):
// against a real throwaway database, with invented people and fake keys.
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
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
import { freshDatabase, type TestDatabase } from "../../db/src/test-database.fixtures.js";
import { CONFIRMATION, runSecondStepReset } from "./desktop-second-step-reset-cli.js";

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
  folder = mkdtempSync(join(tmpdir(), "oculus-desktop-2sr-"));
  writeFileSync(join(folder, "desktop.json"), JSON.stringify({ databaseUrl: database.url }));
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

function run(answers: (string | undefined)[], env: Record<string, string> = {}) {
  const lines: string[] = [];
  const asked: string[] = [];
  const done = runSecondStepReset({
    env: { OCULUS_DESKTOP_HOME: folder, ...env },
    ask: (question) => {
      asked.push(question);
      return Promise.resolve(answers.shift());
    },
    out: (l) => lines.push(l),
    err: (l) => lines.push(`ERR ${l}`),
    now: () => new Date("2026-11-30T08:00:00.000Z"),
  });
  return { done, lines, asked };
}

async function liveFactors(): Promise<number> {
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM public.second_factors WHERE state <> 'revoked'`);
  return row?.n ?? -1;
}

describe("npm run desktop:second-step-reset", () => {
  it("has nothing to do when every set-up opens with the key file's key", async () => {
    await giveTestFactor(db, testKeyring(), rootId, 1, 10);
    writeFileSync(join(folder, "secret-key"), `${FAKE_TEST_SECRET_KEY}\n`, { mode: 0o600 });
    const r = run([]);
    expect(await r.done).toBe(0);
    expect(r.lines.join("\n")).toContain("Nothing to reset");
    expect(r.asked).toEqual([]);
    expect(await liveFactors()).toBe(1);
  });

  it("keeps set-ups a previous key opens (OCULUS_SECRET_KEY_PREVIOUS)", async () => {
    const r = run([], {
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2,
      OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY,
    });
    expect(await r.done).toBe(0);
    expect(r.lines.join("\n")).toContain("Nothing to reset");
  });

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
});
