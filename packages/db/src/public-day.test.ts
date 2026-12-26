// The organization's day, which a saved public page never outlives (S-1004's
// second check). Every value is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newOrganizationId } from "@oculus/core";
import { openDatabase, type Database } from "./client.js";
import { migrate } from "./migrate.js";
import { readPublicDay } from "./public-day.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

let testDb: TestDatabase;
let db: Database;
const org = newOrganizationId();

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 2 });
  await db.execute(sql`
    INSERT INTO public.organizations (id, name, time_zone)
    VALUES (${org}::uuid, 'An invented museum', 'Asia/Tokyo')`);
});
afterAll(async () => {
  await db.close();
  await testDb.drop();
});

describe("an organization's day (S-1004)", () => {
  it("ends at its own midnight, wherever the server is", async () => {
    const day = await readPublicDay(db, org);
    const tokyo = (Math.floor(Date.now() / 1000) + 9 * 3600) % 86_400;
    expect(Math.abs((day?.secondsLeft ?? 0) - (86_400 - tokyo))).toBeLessThan(5);
    expect(day?.seasons).toBe(false);
    expect(await readPublicDay(db, newOrganizationId())).toBeUndefined();
  });
});
