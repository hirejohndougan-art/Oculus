// Public reads look only at the records they are about (S-1600 to S-1603;
// full review, run F11; migration 1230), and answer as before. Counted, not
// timed. Every value is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newOrganizationId, newRecordId, newSiteId } from "@oculus/core";
import { openDatabase, type Database } from "./client.js";
import { migrate } from "./migrate.js";
import { sql, type Sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

let testDb: TestDatabase;
let db: Database;
const org = newOrganizationId();
const site = newSiteId();
const other = newSiteId();
const maker = newRecordId();
const series = newRecordId();
const drafts = newRecordId();

/** `count` records of one shape, titled "<title> 0001" and on. */
async function add(
  count: number,
  title: string,
  o: {
    kind?: string;
    level?: string;
    agentType?: string;
    parent?: string;
    fields?: object;
    state?: string;
    site?: string;
    id?: string;
  } = {},
): Promise<string[]> {
  const rows = await db.rows<{ id: string }>(sql`
    INSERT INTO public.records (id, organization_id, kind, template_key, title, site_id, fields,
      created_at, updated_at, workflow_state, level, agent_type, parent_id)
    SELECT coalesce(${o.id ?? null}::uuid, gen_random_uuid()), ${org}::uuid,
           ${o.kind ?? "object"}, 'plain', ${title} || ' ' || lpad(n::text, 4, '0'),
           ${o.site ?? site}::uuid, ${JSON.stringify(o.fields ?? {})}::jsonb,
           '2026-01-02T00:00:00Z', '2026-01-02T00:00:00Z', ${o.state ?? "published"},
           ${o.level ?? null}, ${o.agentType ?? null}, ${o.parent ?? null}::uuid
    FROM generate_series(1, ${count}::integer) AS n
    ORDER BY n
    RETURNING id::text AS id`);
  return rows.map((r) => r.id);
}

/** What `read` answers, how often it asked whether a record is public, and the records it read. */
async function counted(read: Sql): Promise<{ answer: unknown; asked: number; touched: number }> {
  return db.transaction(async (q) => {
    await q.execute(sql`SELECT set_config('track_functions', 'all', true)`);
    // The counts of a connection's last reads may still be in these: the difference is this one's.
    const now = async () => {
      const [row] = await q.rows<{ asked: number; touched: number }>(sql`
        SELECT coalesce((SELECT calls FROM pg_stat_xact_user_functions
                         WHERE schemaname = 'public'
                           AND funcname = 'record_public_on_site'), 0)::int AS asked,
               coalesce((SELECT seq_tup_read + coalesce(idx_tup_fetch, 0)
                         FROM pg_stat_xact_user_tables
                         WHERE schemaname = 'public' AND relname = 'records'), 0)::int AS touched`);
      if (row === undefined) throw new Error("no counts");
      return row;
    };
    const before = await now();
    const [row] = await q.rows<{ answer: unknown }>(read);
    const after = await now();
    if (row === undefined) throw new Error("no answer");
    return {
      answer: row.answer,
      asked: after.asked - before.asked,
      touched: after.touched - before.touched,
    };
  });
}

interface Naming {
  kind: string;
  agentType: string | null;
  records: string[];
  more: boolean;
}
interface Contents {
  level: string;
  children: { id: string; hasChildren: boolean }[];
  more: boolean;
}
const naming = async (record: string, offset: number, limit: number) => {
  const { answer, asked } = await counted(sql`
    SELECT public.public_records_naming(${org}::uuid, ${site}::uuid, ${record}::uuid,
      ${offset}::integer, ${limit}::integer) AS answer`);
  return { answer: answer as Naming | null, asked };
};
const contents = async (record: string, offset: number, limit: number) => {
  const { answer, asked } = await counted(sql`
    SELECT public.public_record_contents(${org}::uuid, ${site}::uuid, ${record}::uuid,
      ${offset}::integer, ${limit}::integer) AS answer`);
  return { answer: answer as Contents | null, asked };
};

let made: string[];
let parts: string[];
/** PostgreSQL 15 numbers a list (`row_number()`) by reading one row past the page; from 16 on it doesn't. */
let ahead: number;

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 2 });
  const [server] = await db.rows<{ version: number }>(
    sql`SELECT current_setting('server_version_num')::int AS version`,
  );
  ahead = (server?.version ?? 0) < 160_000 ? 1 : 0;
  await db.execute(sql`
    INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'An invented museum')`);
  await db.execute(sql`
    INSERT INTO public.sites (organization_id, id, name)
    VALUES (${org}::uuid, ${site}::uuid, 'Invented site'),
           (${org}::uuid, ${other}::uuid, 'Invented other site')`);
  await db.execute(sql`
    INSERT INTO public.templates (organization_id, key) VALUES (${org}::uuid, 'plain')`);
  // Thousands of rows with no versions of their own: only what reading them
  // costs matters here, in a database that is thrown away.
  await db.execute(sql`ALTER TABLE public.records DISABLE TRIGGER USER`);
  await db.execute(sql`ALTER TABLE public.record_nagpra_marks DISABLE TRIGGER USER`);

  await add(1, "Invented maker", { kind: "agent", agentType: "person", id: maker });
  await add(1, "Invented series", { kind: "archival_unit", level: "series", id: series });
  await add(1, "Invented drafts", { kind: "archival_unit", level: "series", id: drafts });
  // With text, as records have: a small table of empty ones is quicker read whole.
  await add(3000, "Invented object", { fields: { note: "Invented words of a note. ".repeat(40) } });
  const link = { creator: { recordId: maker, label: "Invented maker" } };
  made = await add(30, "Invented chair", { fields: link });
  await add(3, "Invented chair draft", { fields: link, state: "draft" });
  await add(3, "Invented chair elsewhere", { fields: link, site: other });
  parts = await add(400, "Invented folder", {
    kind: "archival_unit",
    level: "file",
    parent: series,
  });
  await add(3, "Invented folder draft", {
    kind: "archival_unit",
    level: "file",
    parent: series,
    state: "draft",
  });
  await add(400, "Invented hidden folder", {
    kind: "archival_unit",
    level: "file",
    parent: drafts,
    state: "draft",
  });
  // The first folder holds a published item, the second only a draft.
  await add(1, "Invented letter", { parent: parts[0] ?? "", kind: "archival_unit", level: "item" });
  await add(1, "Invented draft letter", {
    parent: parts[1] ?? "",
    kind: "archival_unit",
    level: "item",
    state: "draft",
  });
  // A chair and a folder kept from the public by the NAGPRA mark.
  const [user] = await db.rows<{ id: string }>(sql`
    INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
    VALUES (gen_random_uuid(), 'invented@example.org', 'Invented Person',
            '$scrypt$ln=14,r=8,p=5$' || repeat('A', 22) || '$' || repeat('A', 43), true, true)
    RETURNING id::text AS id`);
  for (const id of [made[4], parts[4]]) {
    await db.execute(sql`
      INSERT INTO public.record_nagpra_marks (organization_id, record_id, category, set_by)
      VALUES (${org}::uuid, ${id ?? ""}::uuid, 'sacred_object', ${user?.id ?? ""}::uuid)`);
  }
  await db.execute(sql`VACUUM ANALYZE public.records`);
}, 120_000);
afterAll(async () => {
  await db.close();
  await testDb.drop();
});

describe("what a public read costs", () => {
  it("lists what names a person without asking about the rest of the collection (S-1600)", async () => {
    const shown = made.filter((_, i) => i !== 4);
    const first = await naming(maker, 0, 10);
    expect(first.answer).toEqual({
      kind: "agent",
      agentType: "person",
      records: shown.slice(0, 10),
      more: true,
    });
    // The maker, then the ten shown, the one after and the marked one.
    expect(first.asked).toBe(13 + ahead);
    const last = await naming(maker, 20, 10);
    expect(last.answer?.records).toEqual(shown.slice(20));
    expect(last.answer?.more).toBe(false);
    expect((await naming(parts[0] ?? "", 0, 10)).answer).toBeNull();
  });

  it("lists a page of a collection's parts without asking about the others (S-1601)", async () => {
    const shown = parts.filter((_, i) => i !== 4);
    const first = await contents(series, 0, 10);
    expect(first.answer?.level).toBe("series");
    expect(first.answer?.more).toBe(true);
    expect(first.answer?.children).toEqual(
      shown.slice(0, 10).map((id) => ({ id, hasChildren: id === parts[0] })),
    );
    // The series, eleven parts and the marked one, and the first part's letter.
    expect(first.asked).toBe(14 + ahead);
    const last = await contents(series, 395, 10);
    expect(last.answer?.children.map((c) => c.id)).toEqual(shown.slice(395));
    expect(last.answer?.more).toBe(false);
  });

  it("asks nothing about drafts, and never lists one (S-1601)", async () => {
    const { answer, asked } = await contents(drafts, 0, 10);
    expect(answer).toEqual({ level: "series", children: [], more: false });
    expect(asked).toBe(1);
  });

  it("reads one record without reading the organization's others (S-1602)", async () => {
    const read = await counted(sql`
      SELECT public.public_record_snapshot(${org}::uuid, ${site}::uuid,
                                           ${made[0] ?? ""}::uuid) AS answer`);
    const answer = read.answer as { records: { id: string }[]; public: string[] };
    expect(answer.records.map((r) => r.id).sort()).toEqual([made[0], maker].sort());
    expect([...answer.public].sort()).toEqual([made[0], maker].sort());
    // Of more than three thousand.
    expect(read.touched).toBeLessThan(50);
  });

  it("keeps the plans of the checks asked of every record (S-1602)", async () => {
    // A SQL function inside another is planned again at every call, thirteen
    // times the cost of the check; a plpgsql one keeps its plans.
    const rows = await db.rows<{ name: string; language: string }>(sql`
      SELECT p.proname AS name, l.lanname AS language
      FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
      WHERE p.pronamespace = 'public'::regnamespace
        AND p.proname IN ('record_protocol_hides', 'record_nagpra_hides')
      ORDER BY 1`);
    expect(rows).toEqual([
      { name: "record_nagpra_hides", language: "plpgsql" },
      { name: "record_protocol_hides", language: "plpgsql" },
    ]);
  });
});

describe("the indexes", () => {
  it("has none that another index already serves (S-1603)", async () => {
    // Same table, method and WHERE, plain columns, and the same first
    // columns: every save would write both. A unique one is a rule, so it stays.
    const spare = await db.rows<{ spare: string; served_by: string }>(sql`
      WITH i AS (
        SELECT x.indexrelid AS id, x.indrelid AS tbl, x.indisunique AS uniq, x.indnkeyatts AS n,
               string_to_array(x.indkey::text, ' ') AS cols,
               string_to_array(x.indclass::text, ' ') AS classes,
               coalesce(pg_get_expr(x.indpred, x.indrelid), '') AS pred, c.relam AS method
        FROM pg_index x JOIN pg_class c ON c.oid = x.indexrelid
        WHERE c.relnamespace = 'public'::regnamespace AND x.indexprs IS NULL)
      SELECT a.id::regclass::text AS spare, b.id::regclass::text AS served_by
      FROM i a JOIN i b ON a.tbl = b.tbl AND a.id <> b.id AND a.method = b.method
        AND a.pred = b.pred AND a.n <= b.n AND a.cols[1:a.n] = b.cols[1:a.n]
        AND a.classes[1:a.n] = b.classes[1:a.n]
      WHERE NOT a.uniq AND (a.n < b.n OR b.uniq OR a.id < b.id)`);
    expect(spare).toEqual([]);
  });
});
