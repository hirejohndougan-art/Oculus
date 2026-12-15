// The audit trail read page by page gives exactly what one large page gives
// (S-066's review): since S-066 each kind is paged on its own and merged, so
// walking the pages must never drop or repeat an entry, with many entries
// at the same time across kinds and between a share's steps. Every row is
// invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newOrganizationId } from "@oculus/core";
import { openDatabase, type Database } from "./client.js";
import { migrate } from "./migrate.js";
import { readAuditTrail } from "./people.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

let testDb: TestDatabase;
let db: Database;
const org = newOrganizationId();
const T = "2026-01-01T00:00:00.123456Z";
const SCOPE = { records: "all", people: "all", system: true, accessions: true } as const;

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 1 });
  const user = randomUUID();
  // Put straight in as the owner with every trigger off (the test's own
  // database): only the times matter here, three to a second apart.
  await db.transaction(async (tx) => {
    for (const table of [
      "stored_file_events",
      "storage_moves",
      "accession_versions",
      "record_shares",
      "sync_keys",
      "site_footer_credit_events",
      "site_advanced_design_events",
      "site_rights_choice_events",
      "hidden_asset_events",
    ]) {
      await tx.execute(sql`SELECT set_config('oculus_test.t', ${table}, true)`);
      await tx.execute(
        sql`DO $$ BEGIN EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER ALL', current_setting('oculus_test.t')); END $$`,
      );
    }
    await tx.execute(sql`
      INSERT INTO public.stored_file_events
        (organization_id, id, kind, file_id, record_id, sha256, byte_size, actor, occurred_at)
      SELECT ${org}::uuid, gen_random_uuid(), 'attached', gen_random_uuid(), gen_random_uuid(),
             repeat('a', 64), 1, 'user:' || ${user}::text,
             ${T}::timestamptz - make_interval(secs => (g % 3))
      FROM generate_series(1, 9) g`);
    await tx.execute(sql`
      INSERT INTO public.storage_moves (organization_id, id, definition, recorded_by, recorded_at)
      SELECT ${org}::uuid, m.id,
             jsonb_build_object('id', m.id, 'organizationId', ${org}::text,
                                'recordId', gen_random_uuid(), 'locationId', gen_random_uuid()),
             ${user}::uuid, ${T}::timestamptz - make_interval(secs => (m.g % 3))
      FROM (SELECT gen_random_uuid() AS id, g FROM generate_series(1, 7) g) m`);
    await tx.execute(sql`
      INSERT INTO public.accession_versions
        (organization_id, accession_id, version, definition, saved_by, saved_at)
      SELECT ${org}::uuid, gen_random_uuid(), (g % 2) + 1, '{}'::jsonb, ${user}::uuid,
             ${T}::timestamptz - make_interval(secs => (g % 3))
      FROM generate_series(1, 8) g`);
    await tx.execute(sql`
      INSERT INTO public.record_shares
        (id, organization_id, record_id, target_organization_id, target_site_id, state,
         offered_by, offered_at, decided_by, decided_at, ended_by, ended_at)
      SELECT gen_random_uuid(), ${org}::uuid, gen_random_uuid(), ${org}::uuid, gen_random_uuid(),
             'withdrawn', ${user}::uuid, ${T}::timestamptz - make_interval(secs => (g % 3)),
             ${user}::uuid, ${T}::timestamptz - make_interval(secs => (g % 2)),
             ${user}::uuid, ${T}::timestamptz
      FROM generate_series(1, 6) g`);
    // S-367: sync keys (made, and some revoked) and footer credits, whose
    // cursors the trail once refused.
    await tx.execute(sql`
      INSERT INTO public.sync_keys
        (organization_id, id, name, set_id, key_hash, hint, created_by, created_at,
         revoked_by, revoked_at)
      SELECT ${org}::uuid, gen_random_uuid(), 'Invented key ' || g, gen_random_uuid(),
             encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'), 'abcd',
             ${user}::uuid, ${T}::timestamptz - make_interval(secs => (g % 3)),
             CASE WHEN g % 2 = 0 THEN ${user}::uuid END,
             CASE WHEN g % 2 = 0 THEN ${T}::timestamptz END
      FROM generate_series(1, 5) g`);
    await tx.execute(sql`
      INSERT INTO public.site_footer_credit_events
        (organization_id, id, occurred_at, actor_id, site_id, shown, version)
      SELECT ${org}::uuid, gen_random_uuid(), ${T}::timestamptz - make_interval(secs => (g % 3)),
             ${user}::uuid, gen_random_uuid(), g % 2 = 0, g
      FROM generate_series(1, 4) g`);
    // T-131f: Advanced design turned on and off, with its own cursor (`ad`).
    await tx.execute(sql`
      INSERT INTO public.site_advanced_design_events
        (organization_id, id, occurred_at, actor_id, site_id, enabled, version)
      SELECT ${org}::uuid, gen_random_uuid(), ${T}::timestamptz - make_interval(secs => (g % 3)),
             ${user}::uuid, gen_random_uuid(), g % 2 = 0, g
      FROM generate_series(1, 4) g`);
    // T-132b: assets hidden and shown, and the rights choices whose cursor
    // (`rc`) the trail refused until then.
    await tx.execute(sql`
      INSERT INTO public.site_rights_choice_events
        (organization_id, id, occurred_at, actor_id, site_id, hidden, version)
      SELECT ${org}::uuid, gen_random_uuid(), ${T}::timestamptz - make_interval(secs => (g % 3)),
             ${user}::uuid, gen_random_uuid(), ARRAY['x'], g
      FROM generate_series(1, 3) g`);
    await tx.execute(sql`
      INSERT INTO public.hidden_asset_events
        (organization_id, id, occurred_at, record_id, action, actor_id)
      SELECT ${org}::uuid, gen_random_uuid(), ${T}::timestamptz - make_interval(secs => (g % 3)),
             gen_random_uuid(), CASE WHEN g % 2 = 0 THEN 'hidden' ELSE 'shown' END, ${user}::uuid
      FROM generate_series(1, 5) g`);
  });
}, 120_000);

afterAll(async () => {
  await db.close();
  await testDb.drop();
});

const idOf = (entry: object): string => JSON.stringify(entry);

describe("the audit trail's pages (S-066)", () => {
  it("walked at any page size, give exactly one large page, in its order", async () => {
    const all = await readAuditTrail(db, org, SCOPE, { limit: 1000 });
    // 9 files, 7 moves, 8 accession saves, 6 shares with three steps each,
    // 5 sync keys made and 2 revoked, and 4 footer credits (S-367); 3
    // rights choices and 5 assets hidden or shown (T-132b); 4 Advanced
    // design changes (T-131f).
    expect(all.entries.length).toBe(9 + 7 + 8 + 18 + 7 + 4 + 3 + 5 + 4);
    for (const limit of [1, 2, 3, 5, 7, 11]) {
      const got: string[] = [];
      let after: string | undefined;
      for (;;) {
        const page = await readAuditTrail(db, org, SCOPE, {
          limit,
          ...(after === undefined ? {} : { after }),
        });
        got.push(...page.entries.map(idOf));
        if (page.next === null) break;
        after = page.next;
      }
      expect([limit, got]).toEqual([limit, all.entries.map(idOf)]);
    }
  });
});
