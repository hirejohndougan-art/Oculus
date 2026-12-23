// Migration 0850 (S-122, D-841) finds a record's numbers another way and must
// give what the functions it replaces gave (0123, 0141): both are asked about
// the same made-up rows, current and former numbers of several types.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { openDatabase } from "./client.js";
import { defaultMigrationsDir, migrate } from "./migrate.js";
import { sql } from "./sql.js";
import { freshDatabase } from "./test-database.fixtures.js";

/** A function as an earlier migration made it, under another name. */
function before(file: string, name: string): string {
  const text = readFileSync(join(defaultMigrationsDir(), file), "utf8");
  const from = text.indexOf(`CREATE FUNCTION public.${name}(`);
  expect(from, name).toBeGreaterThan(0);
  return text
    .slice(from, text.indexOf("$$;", from) + 3)
    .replace(`public.${name}(`, `public.before_${name}(`);
}

it("0850 reads a record's numbers as 0123 and 0141 did", async () => {
  const testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  const db = openDatabase(testDb.url, { max: 1 });
  try {
    for (const text of [
      before("0123_identifier_versions.sql", "record_identifier_snapshot"),
      before("0141_identifier_changes_need_version.sql", "record_identifier_type_snapshot"),
    ]) {
      await db.transaction(async (tx) => {
        await tx.rows(sql`SELECT set_config('oculus_test.statement', ${text}, true)`);
        await tx.execute(sql`DO $do$ BEGIN
          EXECUTE current_setting('oculus_test.statement');
        END $do$`);
      });
    }
    // Rows alone, without the records they would belong to.
    await db.execute(sql`ALTER TABLE public.record_identifiers DISABLE TRIGGER ALL`);
    await db.execute(sql`ALTER TABLE public.former_identifiers DISABLE TRIGGER ALL`);
    await db.execute(sql`
      INSERT INTO public.record_identifiers
        (organization_id, record_id, position, type_key, value, key, is_primary)
      SELECT ('00000000-0000-4000-8000-00000000000' || (n % 3))::uuid,
             ('00000000-0000-4000-8000-0000000000' || lpad((n % 40)::text, 2, '0'))::uuid,
             n / 40, 't' || (n * 7 % 5), 'v' || n, 'v' || n, n < 40
      FROM generate_series(0, 399) AS n`);
    await db.execute(sql`
      INSERT INTO public.former_identifiers
        (organization_id, record_id, position, type_key, value, key, retired_at, note)
      SELECT ('00000000-0000-4000-8000-00000000000' || (n % 3))::uuid,
             ('00000000-0000-4000-8000-0000000000' || lpad((n % 50)::text, 2, '0'))::uuid,
             n / 50, 't' || (n * 3 % 7), 'f' || n, 'f' || n,
             CASE WHEN n % 2 = 0 THEN date_trunc('milliseconds', now()) END,
             CASE WHEN n % 3 = 0 THEN 'A note' END
      FROM generate_series(0, 299) AS n`);
    const [row] = await db.rows<Record<string, number>>(sql`
      SELECT count(*)::int AS records,
             count(DISTINCT public.record_identifier_snapshot(o, r))::int AS different,
             count(*) FILTER (
               WHERE public.record_identifier_snapshot(o, r)
                     IS DISTINCT FROM public.before_record_identifier_snapshot(o, r))::int AS changed,
             count(*) FILTER (WHERE EXISTS (
               SELECT 1 FROM generate_series(0, 8) AS t
               WHERE public.record_identifier_type_snapshot(o, r, 't' || t)
                     IS DISTINCT FROM public.before_record_identifier_type_snapshot(o, r, 't' || t)
             ))::int AS changed_type
      FROM (SELECT ('00000000-0000-4000-8000-00000000000' || a)::uuid AS o,
                   ('00000000-0000-4000-8000-0000000000' || lpad(b::text, 2, '0'))::uuid AS r
            FROM generate_series(0, 3) AS a, generate_series(0, 59) AS b) AS every_one`);
    expect(row).toMatchObject({ records: 240, changed: 0, changed_type: 0 });
    expect(row?.different).toBeGreaterThan(50);
  } finally {
    await db.close();
    await testDb.drop();
  }
}, 60_000);
