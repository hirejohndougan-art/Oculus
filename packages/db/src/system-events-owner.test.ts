// The saved database owner's sign-in in the change log (S-599, D-751,
// migration 0761): saved, used and forgotten by a system manager, or
// forgotten by the update job itself; nothing else fits those kinds, and
// the kinds before them are as they were. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newRecordId, type UserId } from "@oculus/core";
import { openDatabase, type Database } from "./client.js";
import { migrate } from "./migrate.js";
import { sql } from "./sql.js";
import { insertOwnerSignInEvent, insertSystemEvent } from "./system-events.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

let testDb: TestDatabase;
let db: Database;
const USER = newRecordId() as unknown as UserId;

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 2 });
  await db.execute(sql`
    INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
    VALUES (${USER}::uuid, 'manager@example.org', 'Ada Invented',
            ${`$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"A".repeat(43)}`}, true, true)`);
}, 120_000);

afterAll(async () => {
  await db.close();
  await testDb.drop();
});

describe("the saved owner's sign-in in the change log", () => {
  it("keeps who and what, or that Oculus forgot it", async () => {
    await insertOwnerSignInEvent(db, { actorId: USER, kind: "owner_sign_in_saved" });
    await insertOwnerSignInEvent(db, { actorId: USER, kind: "owner_sign_in_used" });
    await insertOwnerSignInEvent(db, { actorId: USER, kind: "owner_sign_in_forgotten" });
    await insertOwnerSignInEvent(db, {
      actorId: null,
      kind: "owner_sign_in_forgotten",
      source: "automatic",
    });
    const rows = await db.rows<{ kind: string; actor: string | null; source: string | null }>(sql`
      SELECT kind, actor_id::text AS actor, source FROM public.system_events
      ORDER BY occurred_at, id`);
    expect(rows).toEqual([
      { kind: "owner_sign_in_saved", actor: USER, source: null },
      { kind: "owner_sign_in_used", actor: USER, source: null },
      { kind: "owner_sign_in_forgotten", actor: USER, source: null },
      { kind: "owner_sign_in_forgotten", actor: null, source: "automatic" },
    ]);
  });

  it("refuses anything else, in the code and in the database", async () => {
    for (const bad of [
      { actorId: null, kind: "owner_sign_in_saved", source: "automatic" },
      { actorId: null, kind: "owner_sign_in_forgotten" },
      { actorId: "someone", kind: "owner_sign_in_saved" },
      { actorId: USER, kind: "setup_test_mail" },
    ]) {
      await expect(insertOwnerSignInEvent(db, bad as never)).rejects.toThrow(/malformed/);
    }
    for (const values of [
      // Nobody, and nobody said to be Oculus.
      sql`NULL, 'owner_sign_in_saved', NULL, NULL`,
      sql`NULL, 'owner_sign_in_forgotten', NULL, NULL`,
      sql`NULL, 'owner_sign_in_used', 'automatic', NULL`,
      // A person and Oculus at once; a version, which means nothing here.
      sql`${USER}::uuid, 'owner_sign_in_forgotten', 'automatic', NULL`,
      sql`${USER}::uuid, 'owner_sign_in_saved', NULL, '1.2.3'`,
    ]) {
      await expect(
        db.execute(sql`
          INSERT INTO public.system_events (id, actor_id, kind, source, version)
          SELECT gen_random_uuid(), ${values}`),
      ).rejects.toThrow(/system_events/);
    }
  });

  it("leaves the kinds before it as they were", async () => {
    await insertSystemEvent(db, { actorId: USER, kind: "setup_test_mail" });
    await insertSystemEvent(db, {
      actorId: null,
      kind: "update_installed",
      version: "1.2.3",
      fromVersion: null,
      source: "automatic",
    });
    await insertSystemEvent(db, { actorId: null, kind: "files_deleted", files: 1, bytes: 2 });
    await expect(
      db.execute(sql`
        INSERT INTO public.system_events (id, kind) VALUES (gen_random_uuid(), 'files_deleted')`),
    ).rejects.toThrow(/system_events_shape/);
  });
});
