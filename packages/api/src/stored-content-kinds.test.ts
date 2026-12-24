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
// 1. every table with a column named like `sha256`, or a `byte_size`, is
//    sorted here (a holder of content, a log of content
//    events, or neither, with the reason and its columns as they were when
//    it was sorted), and the views and functions of the migrated database
//    name every holder and log;
// 2. for each holder, a row of that kind alone keeps a removed content from
//    the purge, with its copy still on disk afterwards; for each log, a
//    `placing` event of that kind alone (an upload in flight) does the same.
//
// A migration that adds such a table, or a column to one sorted as neither,
// fails test 1 until it is sorted again below; a new holder or log fails
// until `HOLD` or `PLACING` can make one of its rows. Against a fresh
// migrated database and a throwaway files folder (never OCULUS_FILES_DIR).
// Everything here is invented.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RecordId } from "@oculus/core";
import { purgeCandidates, sql } from "@oculus/db";
import { FIXITY_HOLDERS_BESIDE_VIEW } from "@oculus/db/on-demand";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import { actorOf } from "../../service/src/people.fixtures.js";
import { INC, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";

/**
 * Tables with a SHA-256 column that hold no stored content and log none of
 * its events, each with why, and its columns when that was decided: a
 * migration that adds a column to one (as `in_store`, S-075's 0201, made EAD
 * imports holders) must sort it again. Anything else with such a column must be in
 * the views and functions.
 */
const NEITHER: Record<string, { why: string; columns: string }> = {
  archivematica_links: {
    why: "which file the organization's own Archivematica preserved from a content (T-144b6, D-548; sorted by train-M3-14), a link to a copy outside Oculus, not a copy in the store",
    columns: "aip_uuid dip_uuid file_uuid linked_at organization_id record_id sha256 transfer_id",
  },
  archivematica_transfer_files: {
    why: "an entry written into a zipped bag in the Archivematica transfer folder outside the store, deleted when the transfer finishes (T-144b6, D-548; sorted by train-M3-14), not a copy",
    columns:
      "byte_size crc32 local_offset name organization_id payload_path position record_id sha256 transfer_id",
  },
  bag_export_entries: {
    why: "a file written into a BagIt bag, kept in the bag's own folder outside the store until the bag's manifests are written (T-144b5, D-547), not a copy",
    columns: "bag_id byte_size organization_id path sha256 sha512",
  },
  file_fixity: {
    why: "a content's last fixity check (T-144b2, D-544), not a copy",
    columns: "checked_at last_ok_at location organization_id outcome sha256",
  },
  file_fixity_due: {
    why: "when a content's copies are next checked (S-537, D-780), not a copy",
    columns: "byte_size copy_needed due_at failing location organization_id sha256 stored_at",
  },
  file_fixity_failures: {
    why: "a failed fixity check (T-144b2, D-544), not a copy",
    columns: "checked_at found_bytes found_sha256 id location organization_id outcome sha256",
  },
  file_fixity_progress: {
    why: "how far a large copy's fixity check got (T-144b2), not a copy",
    columns: "copy_stamp done_bytes hash_state location organization_id sha256 updated_at",
  },
  file_format_waits: {
    why: "when the format pass tries an unreadable copy again (T-144b1), not a copy",
    columns: "attempts organization_id retry_at sha256",
  },
  file_formats: {
    why: "a content's identified format (T-144b1, D-543), not a copy",
    columns:
      "identified_at identifier media_type name organization_id puid requested_at risk sha256 version",
  },
  file_technical_metadata: {
    why: "what the background job read in a content (S-591, D-771), not a copy",
    columns: "media_type metadata organization_id read_at readers sha256 tried",
  },
  file_technical_waits: {
    why: "when the technical metadata pass tries an unreadable copy again (S-591), not a copy",
    columns: "attempts organization_id retry_at sha256",
  },
  file_preservation_events: {
    why: "a preservation event of a content (T-144b3, D-545), not a copy",
    columns:
      "agent event_type format_name format_puid format_risk format_version id note occurred_at organization_id outcome related_sha256 sha256",
  },
  file_purge_steps: {
    why: "the purge's own steps: a step names a content, it doesn't hold one",
    columns:
      "actor byte_size copy_mtime_ns epoch id kind occurred_at organization_id removal_id sha256",
  },
  file_scan_events: {
    why: "the scans' log: a scan reads a content, it doesn't hold one",
    columns: "actor failure id kind occurred_at organization_id queued reason sha256 signature",
  },
  file_scans: {
    why: "a content's scan state, not a copy; an infected one is kept by its own line in stored_content_kept",
    columns:
      "attempts failure generation leased_until next_attempt_at organization_id quarantined_at released_at rescan_requested_at scanned_at sha256 signature state updated_at",
  },
  preservation_copy_validations: {
    why: "what JHOVE said of a preservation copy (S-538, D-774), not a copy",
    columns: "attempts checked_at organization_id retry_at sha256 validator verdict",
  },
  preservation_copy_waits: {
    why: "an original waiting for its preservation copy (T-144b4, D-546), not a copy",
    columns: "attempts copier noted_at organization_id reason retry_at role source_sha256 target",
  },
  fixity_alerts: {
    why: "a failed fixity check told by email or looked at (S-596, D-783), not a copy",
    columns: "emailed_at good_at location organization_id seen_at seen_by sha256",
  },
  offsite_copies: {
    why: "what was sent to the organization's off-site storage (S-594, D-781), a copy outside the store",
    columns:
      "attempts byte_size checked_at claim_token claimed_until copied_at done_bytes failure hash_state kind object_key organization_id parts removal_asked_at removal_asked_by removed_at retry_at sha256 state target_id",
  },
  oculus_migrations: {
    why: "the hash of a migration file, not of stored content",
    columns: "applied_at name sha256",
  },
  spreadsheet_import_files: {
    why: "the hash of a spreadsheet whose rows were saved as drafts, for the same-file guard (T-116 part, migration 0626); the file itself is never kept",
    columns:
      "created first_saved_at first_saved_by last_saved_at organization_id sha256 site_id times",
  },
  pastperfect_imports: {
    why: "the hash of a set of PastPerfect files brought in, so an import can go on after a pause and be undone (S-554, D-720); the files themselves are never kept",
    columns: "id made_by organization_id sha256 site_id started_at undone_at",
  },
  packs: {
    why: "an installed pack file's own SHA-256 (T-123b, D-518), not stored content",
    columns: "installed_at installed_by key name pack revision sha256 version",
  },
  deletion_files: {
    why: "which removed files a deletion took (S-929, D-930), not a copy; one that can still be undone keeps them by its own line in stored_content_kept",
    columns: "deletion_version file_id organization_id record_id sha256",
  },
  removed_files: {
    why: "what a file removed from its asset was (name, type, who attached it), kept so a restored record can be offered it back (S-582, D-591), not a copy: taking it back attaches it again as any file",
    columns:
      "byte_size claimed_type created_at created_by file_id media_type organization_id original_name record_id removed_at sha256",
  },
  second_copy_progress: {
    why: "how far a large second copy made in parts got (S-541, D-619), not a copy: the partial file is in the second location, never the files folder",
    columns:
      "claim_token claimed_until done_bytes hash_state organization_id part_stamp sha256 updated_at",
  },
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

let accessions = 0;

/** A new invented accession, written as the owner. */
async function accession(): Promise<string> {
  const id = randomUUID();
  accessions += 1;
  const number = `2026.${String(900 + accessions)}`;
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
  return id;
}

/**
 * An EAD import's row with these bytes as its original, with no top unit
 * (as one whose top unit was deleted later), in the files store or not.
 */
async function eadImport(body: Buffer, inStore: boolean): Promise<string> {
  const id = randomUUID();
  await w.db.execute(sql`INSERT INTO public.ead_imports
    (organization_id, id, sha256, byte_size, content, original_name, unit_count, as_copy,
     created_by, in_store)
    VALUES (${w.a}::uuid, ${id}::uuid, ${sha(body)}, ${body.length}, ${body},
            'invented.xml', 1, false, 'system:test', ${inStore})`);
  return id;
}

let deedTemplate: string | undefined;

/** An invented deed template of the organization's (once), for donors' files to answer. */
async function aDeedTemplate(): Promise<string> {
  if (deedTemplate !== undefined) return deedTemplate;
  const id = randomUUID();
  await w.db.execute(sql`INSERT INTO public.deed_templates
    (organization_id, id, status, current_version, created_by, family_id, language)
    VALUES (${w.a}::uuid, ${id}::uuid, 'draft', 1, ${w.root}::uuid, ${id}::uuid, 'en')`);
  deedTemplate = id;
  return id;
}

/** A new invented message from the public about a record, written as the owner (0570). */
async function itemMessage(): Promise<string> {
  const id = randomUUID();
  await w.db.execute(sql`INSERT INTO public.item_messages
    (organization_id, id, site_id, record_id, kind, urgent, sender_name, sender_email, message)
    VALUES (${w.a}::uuid, ${id}::uuid, ${w.a1}::uuid, ${otherAsset}::uuid, 'know_more', false,
            'Invented Visitor', 'visitor@example.org', 'An invented message.')`);
  return id;
}

/** A new invented NAGPRA consultation of a new summary, written as the owner (0619, 0625). */
async function consultation(): Promise<string> {
  const doc = randomUUID();
  const id = randomUUID();
  await w.db.execute(sql`INSERT INTO public.nagpra_documents
    (organization_id, id, site_id, kind, title, situation, situation_on, due_on, due_source,
     created_by, changed_by)
    VALUES (${w.a}::uuid, ${doc}::uuid, ${w.a1}::uuid, 'summary', 'An invented summary',
            'acquired', '2026-01-05', '2026-07-06', 'worked_out', ${w.root}::uuid,
            ${w.root}::uuid)`);
  await w.db.execute(sql`INSERT INTO public.nagpra_consultations
    (organization_id, id, document_id, held_on, method, subject, parties, recorded_by,
     changed_by)
    VALUES (${w.a}::uuid, ${id}::uuid, ${doc}::uuid, '2026-02-02', 'certified_mail',
            'An invented letter', ARRAY[gen_random_uuid()], ${w.root}::uuid, ${w.root}::uuid)`);
  return id;
}

/** A new invented reply to a link made to take one, written as the owner (0691, 0812). */
async function reportReply(): Promise<string> {
  const share = randomUUID();
  const id = randomUUID();
  await w.db.execute(sql`INSERT INTO public.report_shares
    (organization_id, id, kind, report_id, record_id, token_hash, allow_reply, created_by,
     expires_at)
    VALUES (${w.a}::uuid, ${share}::uuid, 'treatment', gen_random_uuid(), ${otherAsset}::uuid,
            ${sha(randomBytes(32))}, true, ${w.root}::uuid,
            clock_timestamp() + interval '1 day')`);
  await w.db.execute(sql`INSERT INTO public.report_share_replies
    (organization_id, id, share_id, sender_name, recommendations)
    VALUES (${w.a}::uuid, ${id}::uuid, ${share}::uuid, 'Invented Conservator', 'Keep it flat.')`);
  return id;
}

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
    await w.db.execute(sql`INSERT INTO public.accession_files
      (organization_id, id, accession_id, sha256, byte_size, media_type, original_name,
       created_by, created_at)
      VALUES (${w.a}::uuid, gen_random_uuid(), ${await accession()}::uuid, ${sha(body)},
              ${body.length}, 'application/pdf', 'deed.pdf', 'system:test',
              date_trunc('milliseconds', now()))`);
  },
  // A site has one logo: this is called once, for the first site.
  site_logos: async (body) => {
    await w.db.execute(sql`INSERT INTO public.site_logos
      (organization_id, site_id, id, sha256, byte_size, media_type, width, height, description,
       set_by)
      VALUES (${w.a}::uuid, ${w.a1}::uuid, gen_random_uuid(), ${sha(body)}, ${body.length},
              'image/png', 10, 10, 'An invented logo', ${actorOf(w.root)})`);
  },
  // An EAD import whose original was also placed in the files store (S-075).
  ead_imports: async (body) => {
    await eadImport(body, true);
  },
  // A file a donor sent with the online deed form, held for its form (0206).
  deed_form_files: async (body) => {
    await w.db.execute(sql`INSERT INTO public.deed_form_files
      (organization_id, id, site_id, template_id, block_id, form_key, sha256, byte_size,
       media_type, original_name, created_at)
      VALUES (${w.a}::uuid, gen_random_uuid(), ${w.a1}::uuid, ${await aDeedTemplate()}::uuid,
              'photos', ${sha(randomBytes(16))}, ${sha(body)}, ${body.length},
              'application/pdf', 'list.pdf', date_trunc('milliseconds', now()))`);
  },
  // A site's own media (T-088e1, D-171): any number per site.
  site_media: async (body) => {
    await w.db.execute(sql`INSERT INTO public.site_media
      (organization_id, site_id, id, sha256, byte_size, media_type, width, height, description,
       set_by)
      VALUES (${w.a}::uuid, ${w.a1}::uuid, gen_random_uuid(), ${sha(body)}, ${body.length},
              'image/png', 10, 10, 'An invented banner', ${actorOf(w.root)})`);
  },
  // A preservation copy (T-144b4, D-546): one per original content.
  preservation_copies: async (body) => {
    await w.db.execute(sql`INSERT INTO public.preservation_copies
      (organization_id, source_sha256, sha256, byte_size, media_type, width, height, made_with,
       made_by)
      VALUES (${w.a}::uuid, ${sha(randomBytes(32))}, ${sha(body)}, ${body.length}, 'image/tiff',
              10, 10, 'oculus-tiff 1', 'system:preservation-copies')`);
  },
  // A visitor's file sent with a message (T-196c2, D-610): one per message.
  item_message_files: async (body) => {
    await w.db.execute(sql`INSERT INTO public.item_message_files
      (organization_id, message_id, sha256, byte_size, media_type, original_name)
      VALUES (${w.a}::uuid, ${await itemMessage()}::uuid, ${sha(body)}, ${body.length},
              'application/pdf', 'letter.pdf')`);
  },
  // A consultation's letter (T-171d2): any number per consultation.
  nagpra_consultation_files: async (body) => {
    await w.db.execute(sql`INSERT INTO public.nagpra_consultation_files
      (organization_id, id, consultation_id, sha256, byte_size, media_type, original_name,
       added_by)
      VALUES (${w.a}::uuid, gen_random_uuid(), ${await consultation()}::uuid, ${sha(body)},
              ${body.length}, 'application/pdf', 'letter.pdf', ${w.root}::uuid)`);
  },
  // A photograph sent with a reply to a shared report (T-176c, D-682): up to four a reply.
  report_share_reply_files: async (body) => {
    await w.db.execute(sql`INSERT INTO public.report_share_reply_files
      (organization_id, id, reply_id, position, sha256, byte_size, media_type, original_name)
      VALUES (${w.a}::uuid, gen_random_uuid(), ${await reportReply()}::uuid, 1, ${sha(body)},
              ${body.length}, 'image/jpeg', 'corner.jpg')`);
  },
};

/**
 * For a holder that holds a content only under a condition (EAD originals:
 * `WHERE in_store`), a row that does NOT meet it. Such a row must be neither
 * counted nor kept, so the view's condition and the function's stay the same.
 */
const UNHELD: Record<string, (body: Buffer) => Promise<void>> = {
  // The original kept in the row only (no files store when it was imported).
  ead_imports: async (body) => {
    await eadImport(body, false);
  },
};

/**
 * For each log, a `placing` event of that kind with no row beside it: an
 * upload in flight, which only the newest event keeps from the purge.
 */
const PLACING: Record<string, (body: Buffer) => Promise<void>> = {
  stored_file_events: async (body) => {
    await w.db.execute(sql`INSERT INTO public.stored_file_events
      (organization_id, id, kind, file_id, record_id, sha256, byte_size, actor)
      VALUES (${w.a}::uuid, gen_random_uuid(), 'placing', gen_random_uuid(), ${otherAsset}::uuid,
              ${sha(body)}, ${body.length}, 'system:test')`);
  },
  accession_file_events: async (body) => {
    await w.db.execute(sql`INSERT INTO public.accession_file_events
      (organization_id, id, kind, file_id, accession_id, sha256, byte_size, actor)
      VALUES (${w.a}::uuid, gen_random_uuid(), 'placing', gen_random_uuid(), ${await accession()}::uuid,
              ${sha(body)}, ${body.length}, 'system:test')`);
  },
  site_logo_events: async (body) => {
    await w.db.execute(sql`INSERT INTO public.site_logo_events
      (organization_id, id, kind, logo_id, site_id, sha256, byte_size, actor)
      VALUES (${w.a}::uuid, gen_random_uuid(), 'placing', gen_random_uuid(), ${w.a1}::uuid,
              ${sha(body)}, ${body.length}, 'system:test')`);
  },
  deed_form_file_events: async (body) => {
    await w.db.execute(sql`INSERT INTO public.deed_form_file_events
      (organization_id, id, kind, file_id, sha256, byte_size, actor)
      VALUES (${w.a}::uuid, gen_random_uuid(), 'placing', gen_random_uuid(), ${sha(body)},
              ${body.length}, 'system:test')`);
  },
  // A removed EAD original's log (0208): an import of other bytes names it.
  ead_import_events: async (body) => {
    const importId = await eadImport(randomBytes(64), false);
    await w.db.execute(sql`INSERT INTO public.ead_import_events
      (organization_id, id, kind, import_id, sha256, byte_size, actor)
      VALUES (${w.a}::uuid, gen_random_uuid(), 'placing', ${importId}::uuid, ${sha(body)},
              ${body.length}, 'system:test')`);
  },
  site_media_events: async (body) => {
    await w.db.execute(sql`INSERT INTO public.site_media_events
      (organization_id, id, kind, media_id, site_id, sha256, byte_size, actor)
      VALUES (${w.a}::uuid, gen_random_uuid(), 'placing', gen_random_uuid(), ${w.a1}::uuid,
              ${sha(body)}, ${body.length}, 'system:test')`);
  },
  preservation_copy_events: async (body) => {
    await w.db.execute(sql`INSERT INTO public.preservation_copy_events
      (organization_id, id, kind, source_sha256, sha256, byte_size, actor)
      VALUES (${w.a}::uuid, gen_random_uuid(), 'placing', ${sha(randomBytes(32))}, ${sha(body)},
              ${body.length}, 'system:test')`);
  },
  item_message_file_events: async (body) => {
    await w.db.execute(sql`INSERT INTO public.item_message_file_events
      (organization_id, id, kind, message_id, sha256, byte_size, actor)
      VALUES (${w.a}::uuid, gen_random_uuid(), 'placing', gen_random_uuid(), ${sha(body)},
              ${body.length}, 'system:test')`);
  },
  report_share_reply_file_events: async (body) => {
    await w.db.execute(sql`INSERT INTO public.report_share_reply_file_events
      (organization_id, id, kind, file_id, sha256, byte_size, actor)
      VALUES (${w.a}::uuid, gen_random_uuid(), 'placing', gen_random_uuid(), ${sha(body)},
              ${body.length}, 'system:test')`);
  },
  nagpra_consultation_file_events: async (body) => {
    await w.db.execute(sql`INSERT INTO public.nagpra_consultation_file_events
      (organization_id, id, kind, file_id, consultation_id, sha256, byte_size, actor)
      VALUES (${w.a}::uuid, gen_random_uuid(), 'placing', gen_random_uuid(), gen_random_uuid(),
              ${sha(body)}, ${body.length}, 'system:test')`);
  },
};

/**
 * Public tables with a column named like `sha256`, or with a `byte_size`
 * (D-180: a table that holds stored content names it by `sha256` and
 * `byte_size`, as the views need). A log of content events is one with the purge's `touch_failed`
 * column (0049). `columns` is every column's name, sorted.
 */
async function hashTables(): Promise<{ name: string; log: boolean; columns: string }[]> {
  return await w.db.rows<{ name: string; log: boolean; columns: string }>(sql`
    SELECT c.relname AS name,
           EXISTS (SELECT 1 FROM pg_catalog.pg_attribute m
                   WHERE m.attrelid = c.oid AND m.attname = 'touch_failed'
                     AND NOT m.attisdropped) AS log,
           (SELECT string_agg(a.attname, ' ' ORDER BY a.attname COLLATE "C")
            FROM pg_catalog.pg_attribute a
            WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS columns
    FROM pg_catalog.pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'f', 'm')
      AND (EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
                   WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
                     AND a.attname LIKE '%sha256%')
           OR EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
                      WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
                        AND a.attname = 'byte_size'))
    ORDER BY c.relname COLLATE "C"`);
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
    const held = await holders();
    const logs = found.filter((t) => t.log).map((t) => t.name);
    // Neither: still there, still the columns it had when it was sorted (a
    // new column may have made it a holder: sort it again), and not a log.
    for (const [name, sorted] of Object.entries(NEITHER)) {
      const table = found.find((t) => t.name === name);
      expect(table, name).toBeDefined();
      expect(table?.columns, `${name}'s columns changed: sort it again`).toBe(sorted.columns);
      expect(table?.log, name).toBe(false);
    }
    for (const name of Object.keys(NOT_ONE_SIZE)) expect(held).toContain(name);
    for (const name of Object.keys(UNHELD)) expect(held).toContain(name);
    // A holder that holds only under a condition (a WHERE in the view) needs
    // its UNHELD row, or the view's condition and the function's could differ
    // unseen (Stage 2 review).
    const view = await one<string>(
      sql`SELECT pg_catalog.pg_get_viewdef('public.stored_contents'::regclass, true) AS value`,
    );
    expect(view.match(/\bWHERE\b/gi)?.length ?? 0, "one UNHELD row-maker per condition").toBe(
      Object.keys(UNHELD).length,
    );
    // A holder or log this file can't make a row of isn't tested below.
    expect(Object.keys(HOLD).sort()).toEqual(held);
    expect(Object.keys(PLACING).sort()).toEqual(logs);
  });

  it("the views and functions name every holder and every log, and nothing else", async () => {
    const found = await hashTables();
    const held = await holders();
    const logs = found.filter((t) => t.log).map((t) => t.name);

    expect(await viewReads("stored_contents")).toEqual(held);
    expect(await viewReads("stored_content_events")).toEqual(logs);
    // The fixity checks' contents (T-144b2): every holder too, besides their
    // own checks and the logs that date a logo's or picture's last attach;
    // preservation copies are added beside the view by file-fixity.ts
    // (T-144b4, D-546: their migration sorts before the view's until the
    // merge train renumbers it), so they count as read too.
    const fixityExtras = ["file_fixity", "site_logo_events", "site_media_events"];
    expect([...(await viewReads("fixity_contents")), ...FIXITY_HOLDERS_BESIDE_VIEW].sort()).toEqual(
      [...held, ...fixityExtras].sort(),
    );
    // Besides the holders: an infected content, and one a deletion took while
    // that deletion is neither final nor undone (S-929).
    expect(bodyReads(await functionBody("stored_content_kept"))).toEqual(
      [...held, "deletion_files", "file_scans", "final_deletions", "record_versions"].sort(),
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

  it("a row that doesn't meet its kind's condition is neither counted nor kept", async () => {
    for (const [kind, unheld] of Object.entries(UNHELD)) {
      const body = await removedLongAgo();
      const content = sha(body);
      await unheld(body);
      expect(
        await one<number>(sql`SELECT count(*)::int AS value FROM public.stored_contents
          WHERE organization_id = ${w.a}::uuid AND sha256 = ${content}`),
        `${kind} not in stored_contents`,
      ).toBe(0);
      expect(
        await one<boolean>(
          sql`SELECT public.stored_content_kept(${w.a}::uuid, ${content}) AS value`,
        ),
        `${kind} not kept`,
      ).toBe(false);
      // So the purge takes it, as the control's (and nothing is left for
      // the tests below to find).
      expect(await candidates(), kind).toContain(content);
      const report = await service.purgeFiles({ apply: true });
      if (!report.ok) throw new Error(report.problem);
      expect(report.value.trashed.files, kind).toBe(1);
      expect(existsSync(store.pathFor(w.a, content)), `${kind}: the copy is gone`).toBe(false);
    }
  });

  it("a placing event of each kind alone (an upload in flight) stops the purge", async () => {
    const logs = (await hashTables()).filter((t) => t.log).map((t) => t.name);
    expect(logs.length).toBeGreaterThan(0);
    for (const log of logs) {
      const placing = PLACING[log];
      if (placing === undefined) throw new Error(`PLACING has no event-maker for ${log}.`);
      const body = await removedLongAgo();
      const content = sha(body);
      expect(await candidates(), log).toContain(content);

      const placings = () =>
        one<number>(sql`SELECT count(*)::int AS value FROM public.stored_content_events
          WHERE organization_id = ${w.a}::uuid AND sha256 = ${content} AND kind = 'placing'
            AND byte_size = ${body.length} AND NOT touch_failed AND copy_mtime_ns IS NULL`);
      const before = await placings();

      await placing(body);

      expect(await placings(), `${log} in stored_content_events`).toBe(before + 1);
      expect(await candidates(), log).not.toContain(content);
      const report = await service.purgeFiles({ apply: true });
      if (!report.ok) throw new Error(report.problem);
      expect(report.value.trashed.files, log).toBe(0);
      expect(existsSync(store.pathFor(w.a, content)), `${log}: the copy is still there`).toBe(true);
    }
  });
});
