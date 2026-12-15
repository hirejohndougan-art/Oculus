// Sign-in pictures in the change log (S-420, D-409): 0437's append-only
// events (chosen, credit changed, removed) are lines of the audit trail for
// system managers only, with the asset's title as now, paged by their own
// cursor prefix. Every name is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newOrganizationId, newRecordId, type OrganizationId, type UserId } from "@oculus/core";
import { createFirstSystemAdmin } from "./accounts.js";
import { insertOrganization } from "./catalog.js";
import { openDatabase, type Database } from "./client.js";
import { migrate } from "./migrate.js";
import { isAuditCursor, readAuditTrail } from "./people.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

let testDb: TestDatabase;
let db: Database;
let admin: UserId;
let org: OrganizationId;

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 2 });
  const made = await createFirstSystemAdmin(db, {
    email: "pictures.admin@example.org",
    displayName: "Pictures Admin",
    password: "an invented passphrase for pictures",
  });
  if (!made.ok) throw new Error("no admin");
  admin = made.value.userId;
  org = newOrganizationId();
  const inserted = await insertOrganization(db, { id: org, name: "Invented Picture Society" });
  if (!inserted.ok) throw new Error("no organization");
}, 120_000);

afterAll(async () => {
  await db.close();
  await testDb.drop();
});

describe("sign-in pictures in the audit trail (S-420)", () => {
  it("shows each change to system managers only, newest first, by its own cursor", async () => {
    const recordId = newRecordId();
    for (const action of ["chosen", "credit_changed", "removed"]) {
      await db.execute(sql`
        INSERT INTO public.sign_in_picture_events (organization_id, id, record_id, action, actor_id)
        VALUES (${org}::uuid, ${randomUUID()}::uuid, ${recordId}::uuid, ${action}, ${admin}::uuid)`);
    }
    const page = await readAuditTrail(
      db,
      org,
      { records: "all", people: "all", system: true },
      { limit: 2 },
    );
    const pictures = page.entries.filter((e) => e.type === "sign_in_picture");
    expect(pictures.map((e) => ("kind" in e ? e.kind : null))).toEqual([
      "removed",
      "credit_changed",
    ]);
    expect(pictures[0]).toMatchObject({ actor: `user:${admin}`, recordId, title: null });
    expect(page.next).not.toBeNull();
    expect(isAuditCursor(page.next)).toBe(true);
    const rest = await readAuditTrail(
      db,
      org,
      { records: "all", people: "all", system: true },
      { limit: 10, after: page.next ?? "" },
    );
    expect(
      rest.entries
        .filter((e) => e.type === "sign_in_picture")
        .map((e) => ("kind" in e ? e.kind : null)),
    ).toEqual(["chosen"]);
    const others = await readAuditTrail(db, org, { records: "all", people: "all" }, {});
    expect(others.entries.filter((e) => e.type === "sign_in_picture")).toEqual([]);
  });
});
