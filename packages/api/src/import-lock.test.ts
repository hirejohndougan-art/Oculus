// One import of a kind at a time across servers (S-602), over two pools of
// one database: the second is turned away until the first lets go; another
// organization's and the other kind run; a lost connection is told.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newOrganizationId } from "@oculus/core";
import { openDatabase, sql, type Database } from "@oculus/db";
import { freshDatabase, type TestDatabase } from "../../db/src/test-database.fixtures.js";
import { importLock } from "./import-lock.js";

let testDb: TestDatabase;
let one: Database;
let two: Database;

beforeAll(async () => {
  testDb = await freshDatabase();
  one = openDatabase(testDb.url, { max: 2, idleInTransactionTimeoutMillis: 1_000 });
  two = openDatabase(testDb.url, { max: 2 });
}, 60_000);
afterAll(async () => {
  await one.close();
  await two.close();
  await testDb.drop();
});

describe("importLock", () => {
  it("lets one server's import run at a time, by organization and kind", async () => {
    const org = newOrganizationId();
    const here = importLock(one);
    const there = importLock(two);
    const held = await here(org, "omeka");
    expect(held).toBeDefined();
    expect(await there(org, "omeka")).toBeUndefined();
    expect(await here(org, "omeka")).toBeUndefined();
    const others = await Promise.all([
      there(org, "newspaper"),
      there(newOrganizationId(), "omeka"),
    ]);
    expect(others.every((o) => o !== undefined)).toBe(true);
    for (const o of others) await o?.release();
    await held?.release();
    expect(held?.lost.aborted).toBe(false);
    const next = await there(org, "omeka");
    expect(next).toBeDefined();
    await next?.release();
  });

  it("outlives the limit on idle transactions while the import runs", async () => {
    const org = newOrganizationId();
    const held = await importLock(one, 200)(org, "omeka");
    await new Promise((done) => setTimeout(done, 1_600));
    expect(held?.lost.aborted).toBe(false);
    expect(await importLock(two)(org, "omeka")).toBeUndefined();
    await held?.release();
  });

  it("says when the connection holding it is lost", async () => {
    const org = newOrganizationId();
    const held = await importLock(one, 50)(org, "newspaper");
    await two.execute(sql`
      SELECT pg_terminate_backend(l.pid) FROM pg_locks l
      WHERE l.locktype = 'advisory' AND l.pid <> pg_backend_pid()
        AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())`);
    await expect.poll(() => held?.lost.aborted, { timeout: 5_000 }).toBe(true);
    await held?.release();
    const next = await importLock(two)(org, "newspaper");
    expect(next).toBeDefined();
    await next?.release();
  });
});
