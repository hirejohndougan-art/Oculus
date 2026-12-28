// The desktop's re-seal after a key change (S-119): against a real throwaway
// database, with invented people and fake keys that protect nothing.
import { chmodSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  migrate,
  openDatabase,
  secondFactorKeyUse,
  setUpFirstInstall,
  type Database,
} from "@oculus/db";
import type { UserId } from "@oculus/core";
import {
  FAKE_TEST_SECRET_KEY,
  FAKE_TEST_SECRET_KEY_2,
  giveTestFactor,
  testKeyring,
} from "../../db/src/second-factor.fixtures.js";
import { loadSecretKeyring } from "../../db/src/secret-key.js";
import { freshDatabase, type TestDatabase } from "../../db/src/test-database.fixtures.js";
import { privateTempFolder } from "./desktop-folder.fixtures.js";
import { runDesktopReseal } from "./desktop-reseal-secrets-cli.js";

// The administrator's acceptances are read from the computer's own /etc: a
// test says what they would be.
let accepted: readonly string[] = [];
vi.mock("./desktop.js", async (original) => {
  const real = await original<typeof import("./desktop.js")>();
  return {
    ...real,
    checkSettingsFolder: (...args: Parameters<typeof real.checkSettingsFolder>) => [
      ...real.checkSettingsFolder(...args),
      ...accepted,
    ],
  };
});

let database: TestDatabase;
let db: Database;
let folder: string;
let rootId: UserId;

const id = (key: string): string => loadSecretKeyring({ OCULUS_SECRET_KEY: key }).currentKeyId;

beforeAll(async () => {
  database = await freshDatabase();
  await migrate({ connectionString: database.url });
  db = openDatabase(database.url, { max: 2 });
  const result = await setUpFirstInstall(db, {
    email: "desktop.reseal.root@example.org",
    displayName: "Invented Root",
    password: "Invented desktop reseal lantern 2026",
    organizationName: "Invented Historical Society",
    siteName: "Invented Archive",
  });
  if (!result.ok) throw new Error("setup failed");
  rootId = result.value.userId;
  await giveTestFactor(db, testKeyring(), rootId, 1, 2);
}, 120_000);
afterAll(async () => {
  await db.close();
  await database.drop();
});
beforeEach(() => {
  folder = privateTempFolder("oculus-desktop-reseal-");
  writeFileSync(join(folder, "desktop.json"), JSON.stringify({ databaseUrl: database.url }), {
    mode: 0o600,
  });
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

function run(env: Record<string, string> = {}) {
  const lines: string[] = [];
  const done = runDesktopReseal({
    env: { OCULUS_DESKTOP_HOME: folder, ...env },
    out: (l) => lines.push(l),
    err: (l) => lines.push(`ERR ${l}`),
  });
  return { done, lines };
}

async function keyUse(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const [k, use] of await secondFactorKeyUse(db)) out[k] = use.factors;
  return out;
}

describe("npm run desktop:reseal-secrets", () => {
  it("refuses without a key and never makes one", async () => {
    const r = run();
    expect(await r.done).toBe(2);
    expect(r.lines.join("\n")).toContain("never makes one");
    expect(await keyUse()).toEqual({ [id(FAKE_TEST_SECRET_KEY)]: 1 });
  });

  it.runIf(process.platform !== "win32")(
    "refuses a key file others can read, before reading the database",
    async () => {
      writeFileSync(join(folder, "secret-key"), `${FAKE_TEST_SECRET_KEY_2}\n`, { mode: 0o600 });
      chmodSync(join(folder, "secret-key"), 0o644);
      const r = run({ OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY });
      expect(await r.done).toBe(1);
      expect(r.lines.join("\n")).toContain("can be read by other people");
      expect(await keyUse()).toEqual({ [id(FAKE_TEST_SECRET_KEY)]: 1 });
    },
  );

  it("re-seals under the key file's new key with the old one as previous, then says the old may go", async () => {
    writeFileSync(join(folder, "secret-key"), `${FAKE_TEST_SECRET_KEY_2}\n`, { mode: 0o600 });
    const r = run({ OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY });
    expect(await r.done).toBe(0);
    const text = r.lines.join("\n");
    expect(text).toContain("Re-sealed 1 two-step sign-in set-up");
    expect(text).toContain("The old key may now be removed");
    expect(text).not.toContain(FAKE_TEST_SECRET_KEY);
    expect(text).not.toContain(FAKE_TEST_SECRET_KEY_2);
    expect(text).not.toContain(database.url);
    expect(await keyUse()).toEqual({ [id(FAKE_TEST_SECRET_KEY_2)]: 1 });

    // And back, with OCULUS_SECRET_KEY in place of the file.
    const back = run({
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY_2,
    });
    expect(await back.done).toBe(0);
    expect(await keyUse()).toEqual({ [id(FAKE_TEST_SECRET_KEY)]: 1 });
  });

  it("says it when the administrator accepted a folder others may change, as every start does (S-1537)", async () => {
    accepted = ["Invented note: others may change this folder."];
    try {
      const r = run();
      expect(await r.done).toBe(2);
      expect(r.lines).toContain("ERR Invented note: others may change this folder.");
    } finally {
      accepted = [];
    }
  });

  it("uses only desktop.json's database, never one from the environment", async () => {
    writeFileSync(join(folder, "desktop.json"), JSON.stringify({ port: 4999 }), { mode: 0o600 });
    const r = run({
      OCULUS_DATABASE_URL: database.url,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY_2,
      OCULUS_SECRET_KEY_PREVIOUS: FAKE_TEST_SECRET_KEY,
    });
    expect(await r.done).toBe(2);
    expect(r.lines.join("\n")).toContain("don't name a database");
    expect(await keyUse()).toEqual({ [id(FAKE_TEST_SECRET_KEY)]: 1 });
  });
});
