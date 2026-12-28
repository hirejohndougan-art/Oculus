// What removing a file costs (S-1611, migration 1234): each of its pages'
// text and each of its captions logs which record the file was on (0404,
// 0456), found in the files' own log by the file, never by reading back
// through everything the organization ever stored. Every file is invented.
import { afterAll, beforeAll, expect, it } from "vitest";
import { newRecordId } from "@oculus/core";
import { sql } from "@oculus/db";
import { actorOf, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";

const PAGES = 40;
const OTHERS = 5000;
let w: World;

beforeAll(async () => {
  w = await makeWorld();
}, 180_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
});

it("finds the record of a removed file's pages and captions without reading every file's log", async () => {
  const record = await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    title: "An invented scanned book",
    templateKey: "t-asset",
    mediaType: "application/pdf",
    fields: {},
  });
  const file = newRecordId();
  const sha = "cd".repeat(32);
  await w.db.execute(sql`
    INSERT INTO public.stored_file_events
      (organization_id, id, kind, file_id, record_id, sha256, byte_size, actor)
    SELECT ${w.a}::uuid, gen_random_uuid(), 'attached', gen_random_uuid(), gen_random_uuid(),
           ${"ab".repeat(32)}, 5, 'system:test' FROM generate_series(1, ${OTHERS}::integer)`);
  await w.db.execute(sql`
    INSERT INTO public.stored_files (organization_id, id, record_id, sha256, byte_size,
      media_type, original_name, created_by, created_at)
    VALUES (${w.a}::uuid, ${file}::uuid, ${record}::uuid, ${sha}, 5, 'application/pdf',
      'book.pdf', ${actorOf(w.root)}, date_trunc('milliseconds', now()))`);
  await w.db.execute(sql`
    INSERT INTO public.stored_file_events
      (organization_id, id, kind, file_id, record_id, sha256, byte_size, actor)
    VALUES (${w.a}::uuid, gen_random_uuid(), 'attached', ${file}::uuid, ${record}::uuid, ${sha},
            5, 'system:test')`);
  await w.db.execute(sql`
    INSERT INTO public.file_texts
      (organization_id, file_id, page, text, source, languages, saved_by)
    SELECT ${w.a}::uuid, ${file}::uuid, n, 'Invented words', 'person', 'eng', ${actorOf(w.root)}
    FROM generate_series(1, ${PAGES}::integer) AS n`);
  await w.db.execute(sql`
    INSERT INTO public.recording_tracks
      (organization_id, id, file_id, kind, language, label, vtt, cue_count, saved_by)
    VALUES (${w.a}::uuid, ${newRecordId()}::uuid, ${file}::uuid, 'chapters', '', 'Chapters',
            ${"WEBVTT\n\n00:00.000 --> 00:01.000\nHello\n"}, 1, ${w.root}::uuid)`);
  await w.db.execute(sql`ANALYZE public.stored_file_events`);

  const read = await w.db.transaction(async (tx) => {
    await tx.execute(sql`DELETE FROM public.stored_files WHERE id = ${file}::uuid`);
    // The rows of the files' log this transaction read, whichever way.
    const [row] = await tx.rows<{ n: number }>(sql`
      SELECT (coalesce(seq_tup_read, 0) + coalesce(idx_tup_fetch, 0))::integer AS n
      FROM pg_catalog.pg_stat_xact_user_tables
      WHERE relid = 'public.stored_file_events'::regclass`);
    return row?.n ?? -1;
  });
  // One for each page and caption, and a few for the removal itself.
  expect(read).toBeGreaterThan(0);
  expect(read).toBeLessThan(3 * PAGES);

  const logged = await w.db.rows<{ pages: number; tracks: number }>(sql`
    SELECT (SELECT count(*)::integer FROM public.file_text_events
            WHERE file_id = ${file}::uuid AND record_id = ${record}::uuid
              AND kind = 'removed_with_file') AS pages,
           (SELECT count(*)::integer FROM public.recording_track_events
            WHERE file_id = ${file}::uuid AND record_id = ${record}::uuid
              AND kind = 'removed_with_file') AS tracks`);
  expect(logged).toEqual([{ pages: PAGES, tracks: 1 }]);
}, 60_000);
