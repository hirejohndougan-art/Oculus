// Every kind of stored file is in what the file jobs read (S-077, D-180).
//
// The quota, the virus scan queue and the purge read contents through two
// views and two functions (`stored_contents`, `stored_content_events`,
// `stored_content_kept`, `stored_content_same_size`), and each migration that
// adds a kind of file writes all four out again, whole. The last to run
// decides the list, so one written before another kind existed would leave
// that kind out: its files wouldn't be counted or scanned, and the purge
// would free them while still in use. This file fails the gate when that
// happens, whatever order the kinds were added in:
//
// 1. every table with a SHA-256 column is sorted here (a holder of content,
//    a log of content events, or neither, with the reason), and the views
//    and functions of the migrated database name every holder and log;
// 2. for each holder, a row of that kind alone keeps a removed content from
//    the purge, with its copy still on disk afterwards.
//
// A migration that adds a table with a SHA-256 column fails test 1 until
// the table is sorted below, and a new holder fails test 2 until `HOLD` can
// make one of its rows. Against a fresh migrated database and a throwaway
// files folder (never OCULUS_FILES_DIR). Everything here is invented.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RecordId } from "@oculus/core";
import { purgeCandidates, sql } from "@oculus/db";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import { actorOf } from "../../service/src/people.fixtures.js";
import { INC, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";

/**
 * Tables with a SHA-256 column that hold no stored content and log none of
 * its events, each with why. Anything else with such a column must be in the
 * views and functions.
 */
const NEITHER: Record<string, string> = {
  file_purge_steps: "the purge's own steps: a step names a content, it doesn't hold one",
  file_scan_events: "the scans' log: a scan reads a content, it doesn't hold one",
  file_scans:
    "a content's scan state, not a copy; an infected one is kept by its own line in stored_content_kept",
  oculus_migrations: "the hash of a migration file, not of stored content",
};

/**
 * Holders left out of the one-size rule (`stored_content_same_size`), each
 * with why. Every other holder must be in it.
 */
const NOT_ONE_SIZE: Record<string, string> = {};

const DAY = 86_400_000;
let w: World;
let dir: string;
let store: FileStore;
let service: RecordService;
let asset: RecordId;
let otherAsset: RecordId;

const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");
const bytes = (): Buffer => Buffer.concat([Buffer.from("%PDF-1.7\ninvented "), randomBytes(300)]);
const ctx = () => ({ organizationId: w.a, actor: actorOf(w.root) });

/**
 * For each holder table, the least that makes it hold a content: one row,
 * written as the owner, with no event beside it (so only
 * `stored_content_kept` stands between the content and the purge).
 */
const HOLD: Record<string, (body: Buffer) => Promise<void>> = {
  stored_files: async (body) => {
    await w.db.execute(sql`INSERT INTO public.stored_files
      (organization_id, id, record_id, sha256, byte_size, media_type, original_name,
       created_by, created_at)
      VALUES (${w.a}::uuid, gen_random_uuid(), ${otherAsset}::uuid, ${sha(body)}, ${body.length},
              'application/pdf', 'scan.pdf', 'system:test', date_trunc('milliseconds', now()))`);
  },
  accession_files: async (body) => {
    const id = randomUUID();
    const number = `2026.${String(randomBytes(3).readUIntBE(0, 3))}`;
    const definition = {
      id,
      organizationId: w.a,
      number: { type: "accession_number", value: number },
      receivedOn: "2026-03-14",
      method: "gift",
      deedStatus: "signed",
      deedSignedOn: "2026-03-20",
      records: [],
    };
    await w.db.execute(sql`INSERT INTO public.accessions
      (organization_id, id, definition, number_key, created_by, updated_by)
      VALUES (${w.a}::uuid, ${id}::uuid, ${JSON.stringify(definition)}::jsonb, ${number},
              ${w.root}::uuid, ${w.root}::uuid)`);
    await w.db.execute(sql`INSERT INTO public.accession_files
      (organization_id, id, accession_id, sha256, byte_size, media_type, original_name,
       created_by, created_at)
      VALUES (${w.a}::uuid, gen_random_uuid(), ${id}::uuid, ${sha(body)}, ${body.length},
              'application/pdf', 'deed.pdf', 'system:test', date_trunc('milliseconds', now()))`);
  },
};

/**
 * Public tables with a column whose name holds `sha256`. A log of content
 * events is one with the purge's `touch_failed` column (0049).
 */
async function hashTables(): Promise<{ name: string; log: boolean }[]> {
  return await w.db.rows<{ name: string; log: boolean }>(sql`
    SELECT c.relname AS name,
           EXISTS (SELECT 1 FROM pg_catalog.pg_attribute m
                   WHERE m.attrelid = c.oid AND m.attname = 'touch_failed'
                     AND NOT m.attisdropped) AS log
    FROM pg_catalog.pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'f', 'm')
      AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
                  WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
                    AND a.attname LIKE '%sha256%')
    ORDER BY c.relname`);
}

async function holders(): Promise<string[]> {
  return (await hashTables()).filter((t) => !t.log && !(t.name in NEITHER)).map((t) => t.name);
}

/** The tables a view reads, by the database's own record of what it depends on. */
async function viewReads(view: string): Promise<string[]> {
  const rows = await w.db.rows<{ name: string }>(sql`
    SELECT DISTINCT t.relname AS name
    FROM pg_catalog.pg_rewrite r
    JOIN pg_catalog.pg_depend d
      ON d.classid = 'pg_catalog.pg_rewrite'::regclass AND d.objid = r.oid
     AND d.refclassid = 'pg_catalog.pg_class'::regclass
    JOIN pg_catalog.pg_class t ON t.oid = d.refobjid
    WHERE r.ev_class = ('public.' || ${view})::regclass AND t.oid <> r.ev_class
    ORDER BY t.relname`);
  return rows.map((row) => row.name);
}

/** The one function of that name in `public`, as the database stores its body. */
async function functionBody(name: string): Promise<string> {
  const rows = await w.db.rows<{ body: string }>(sql`
    SELECT p.prosrc AS body FROM pg_catalog.pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ${name}`);
  const [row] = rows;
  if (row === undefined || rows.length !== 1) throw new Error(`Expected one function ${name}.`);
  return row.body;
}

/** The `public.<table>` names a function's body reads. */
function bodyReads(body: string): string[] {
  const names = new Set<string>();
  for (const match of body.matchAll(/\bpublic\.([a-z_][a-z0-9_]*)\b/g)) {
    if (match[1] !== undefined) names.add(match[1]);
  }
  return [...names].sort();
}

async function receive(body: Buffer) {
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield body;
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  return received.file;
}

/** A content an asset's file named and removed long enough ago for the purge to take it. */
async function removedLongAgo(): Promise<Buffer> {
  const body = bytes();
  const made = await service.attachFile(ctx(), asset, await receive(body), {
    name: "scan.bin",
    expectedVersion: 1,
  });
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  const past = new Date(Date.now() - 10 * DAY);
  utimesSync(store.pathFor(w.a, sha(body)), past, past);
  const removed = await service.removeFile(ctx(), asset, made.value.file.id, {
    expectedVersion: 1,
  });
  expect(removed.ok).toBe(true);
  await w.db.transaction(async (q) => {
    await q.execute(
      sql`ALTER TABLE public.stored_file_events DISABLE TRIGGER stored_file_events_append_only`,
    );
    await q.execute(sql`UPDATE public.stored_file_events
      SET occurred_at = occurred_at - make_interval(days => 8) WHERE sha256 = ${sha(body)}`);
    await q.execute(
      sql`ALTER TABLE public.stored_file_events ENABLE ALWAYS TRIGGER stored_file_events_append_only`,
    );
  });
  return body;
}

async function candidates(): Promise<string[]> {
  return (await purgeCandidates(w.db, w.a, null)).map((c) => c.sha256);
}

async function one<T>(query: ReturnType<typeof sql>): Promise<T> {
  const rows = await w.db.rows<{ value: T }>(query);
  const [row] = rows;
  if (row === undefined || rows.length !== 1) throw new Error("Expected one row.");
  return row.value;
}

beforeAll(async () => {
  w = await makeWorld();
  dir = mkdtempSync(join(tmpdir(), "oculus-content-kinds-"));
  store = await openFileStore({ dir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  const draft = {
    kind: "digital_asset",
    mediaType: "image/tiff",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  };
  asset = (await makeAs(w, w.a, w.a1, { ...draft, title: "An invented scan" })) as RecordId;
  otherAsset = (await makeAs(w, w.a, w.a1, { ...draft, title: "Another one" })) as RecordId;
});

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

describe("every kind of stored file is in what the file jobs read (S-077)", () => {
  it("sorts every table with a SHA-256 column: a holder, a log, or neither with its reason", async () => {
    const found = await hashTables();
    const names = found.map((t) => t.name);
    // A name in NEITHER or NOT_ONE_SIZE that no table has is a stale entry.
    for (const name of Object.keys(NEITHER)) expect(names).toContain(name);
    const held = await holders();
    for (const name of Object.keys(NOT_ONE_SIZE)) expect(held).toContain(name);
    // A holder this file can't make a row of isn't tested below: add it to HOLD.
    expect(Object.keys(HOLD).sort()).toEqual(held);
    // A log is never also listed as neither.
    for (const t of found) if (t.log) expect(NEITHER[t.name]).toBeUndefined();
  });

  it("the views and functions name every holder and every log, and nothing else", async () => {
    const found = await hashTables();
    const held = await holders();
    const logs = found.filter((t) => t.log).map((t) => t.name);

    expect(await viewReads("stored_contents")).toEqual(held);
    expect(await viewReads("stored_content_events")).toEqual(logs);
    expect(bodyReads(await functionBody("stored_content_kept"))).toEqual(
      [...held, "file_scans"].sort(),
    );
    expect(bodyReads(await functionBody("stored_content_same_size"))).toEqual(
      held.filter((name) => !(name in NOT_ONE_SIZE)),
    );
  });

  it("the purge would take a removed content that nothing holds (the control)", async () => {
    const body = await removedLongAgo();
    expect(await candidates()).toContain(sha(body));
    expect(
      await one<boolean>(
        sql`SELECT public.stored_content_kept(${w.a}::uuid, ${sha(body)}) AS value`,
      ),
    ).toBe(false);
    const report = await service.purgeFiles({ apply: true });
    expect(report.ok && report.value.trashed.files).toBe(1);
    expect(existsSync(store.pathFor(w.a, sha(body)))).toBe(false);
  });

  it("a row of each kind alone keeps its content: counted, kept, one size, never purged", async () => {
    const held = await holders();
    expect(held.length).toBeGreaterThan(0);
    for (const kind of held) {
      const hold = HOLD[kind];
      if (hold === undefined) throw new Error(`HOLD has no row-maker for ${kind}.`);
      const body = await removedLongAgo();
      const content = sha(body);
      expect(await candidates(), kind).toContain(content);

      await hold(body);

      expect(
        await one<number>(sql`SELECT count(*)::int AS value FROM public.stored_contents
          WHERE organization_id = ${w.a}::uuid AND sha256 = ${content}
            AND byte_size = ${body.length}`),
        `${kind} in stored_contents`,
      ).toBe(1);
      expect(
        await one<boolean>(
          sql`SELECT public.stored_content_kept(${w.a}::uuid, ${content}) AS value`,
        ),
        `${kind} in stored_content_kept`,
      ).toBe(true);
      if (!(kind in NOT_ONE_SIZE)) {
        expect(
          await one<boolean>(sql`SELECT public.stored_content_same_size(
            ${w.a}::uuid, ${content}, ${body.length + 1}) AS value`),
          `${kind} in stored_content_same_size`,
        ).toBe(false);
      }
      expect(await candidates(), kind).not.toContain(content);
      const report = await service.purgeFiles({ apply: true });
      if (!report.ok) throw new Error(report.problem);
      expect(report.value.trashed.files, kind).toBe(0);
      expect(existsSync(store.pathFor(w.a, content)), `${kind}: the copy is still there`).toBe(
        true,
      );
    }
  });
});
