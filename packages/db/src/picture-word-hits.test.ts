// A visitor's words on scanned pictures (S-1630; full review, run F14;
// migration 1239): the answers 0815's function gave, without folding every
// word of every page. Counted, not timed. Every word is invented.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newOrganizationId, newRecordId, newSiteId } from "@oculus/core";
import { openDatabase, type Database } from "./client.js";
import { migrate } from "./migrate.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

let testDb: TestDatabase;
let db: Database;
const org = newOrganizationId();
const site = newSiteId();
const scan = newRecordId();

const PAGE = 3000;
/** Words a page may hold: accents, other alphabets, punctuation, spaces, numbers like a box's. */
const ODD = [
  "Depot",
  "DEPOT,",
  "depots",
  "(depot)",
  "half-depot",
  "Dépôt",
  "de\u0301po\u0302t",
  "Straße",
  "STRASSE",
  "Ærø",
  "ΛΟΓΟΣ",
  "Железная",
  "depot house",
  "200",
  "1900.",
  "$5",
  "a+b",
  "€uro",
  "ﬁre",
  "½",
  "naïve",
  "O'Brien",
  "x",
];

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 2 });
  // The function as 0815 made it, beside the one there is now.
  const file = fileURLToPath(new URL("../migrations/0815_picture_word_hits.sql", import.meta.url));
  const before = (await readFile(file, "utf8")).split("\n");
  const from = before.findIndex((l) =>
    l.startsWith("CREATE FUNCTION public.public_picture_word_hits("),
  );
  const made = before.slice(from).join("\n").replace("public_picture_word_hits(", "words_before(");
  await db.transaction(async (q) => {
    await q.execute(sql`SELECT set_config('invented.made', ${made}, true)`);
    await q.execute(sql`DO $do$ BEGIN EXECUTE current_setting('invented.made'); END $do$`);
  });
  await db.execute(sql`
    INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'An invented museum')`);
  await db.execute(sql`
    INSERT INTO public.sites (organization_id, id, name)
    VALUES (${org}::uuid, ${site}::uuid, 'Invented site')`);
  await db.execute(sql`
    INSERT INTO public.templates (organization_id, key) VALUES (${org}::uuid, 'plain')`);
  // Rows with no versions or logs of their own: only the reading matters here.
  await db.execute(sql`ALTER TABLE public.records DISABLE TRIGGER USER`);
  await db.execute(sql`ALTER TABLE public.stored_files DISABLE TRIGGER USER`);
  await db.execute(sql`
    INSERT INTO public.records (id, organization_id, kind, template_key, title, site_id, fields,
      created_at, updated_at, workflow_state, media_type)
    VALUES (${scan}::uuid, ${org}::uuid, 'digital_asset', 'plain', 'An invented newspaper',
            ${site}::uuid, '{}', '2026-01-02T00:00:00Z', '2026-01-02T00:00:00Z', 'published',
            'image/jpeg')`);
  // Four pictures: one of odd words, three newspaper pages.
  for (let n = 1; n <= 4; n += 1) {
    const words = Array.from({ length: n === 1 ? ODD.length : PAGE }, (_, k) =>
      n === 1 ? (ODD[k] ?? "") : k % 100 === n ? "Depot" : `railroad${String(k % 50)}`,
    );
    const [stored] = await db.rows<{ id: string }>(sql`
      INSERT INTO public.stored_files (id, organization_id, record_id, sha256, byte_size,
                                       media_type, original_name, created_by, created_at)
      VALUES (gen_random_uuid(), ${org}::uuid, ${scan}::uuid,
              encode(sha256(convert_to(${String(n)}, 'UTF8')), 'hex'), 1000, 'image/jpeg',
              ${`invented-${String(n)}.jpg`}, 'system:test',
              '2026-01-02T00:00:00Z'::timestamptz + make_interval(secs => ${n}))
      RETURNING id::text AS id`);
    const id = stored?.id ?? "";
    await db.execute(sql`
      INSERT INTO public.file_texts (organization_id, file_id, page, text, source, languages,
                                     saved_by, public)
      VALUES (${org}::uuid, ${id}::uuid, 1, ${words.join(" ")}, 'machine', 'eng', 'system:test',
              true)`);
    await db.execute(sql`
      INSERT INTO public.file_text_words (organization_id, file_id, page, width, height, words)
      VALUES (${org}::uuid, ${id}::uuid, 1, 3000, 4000,
              ${words.map((w, k) => `${String(k % 900)} 200 90 40 ${w}`).join("\n")})`);
  }
});

afterAll(async () => {
  await db.close();
  await testDb.drop();
});

type Which = "public_picture_word_hits" | "words_before";

/** What the function answers, and how many words it folded to answer it. */
async function hits(which: Which, terms: readonly (string | null)[], max: number) {
  return db.transaction(async (q) => {
    await q.execute(sql`SELECT set_config('track_functions', 'all', true)`);
    const folded = async () => {
      const [row] = await q.rows<{ n: number }>(sql`
        SELECT coalesce((SELECT calls FROM pg_stat_xact_user_functions
                         WHERE schemaname = 'public' AND funcname = 'search_fold'), 0)::int AS n`);
      return row?.n ?? 0;
    };
    const start = await folded();
    const args = sql`${org}::uuid, ${site}::uuid, ${scan}::uuid, ${[...terms]}::text[], NULL,
      ${max}::integer`;
    const rows = await q.rows<Record<string, unknown>>(
      which === "words_before"
        ? sql`SELECT * FROM public.words_before(${args})`
        : sql`SELECT * FROM public.public_picture_word_hits(${args})`,
    );
    return { rows, folded: (await folded()) - start };
  });
}

describe("a visitor's words on scanned pictures (S-1630)", () => {
  it("answers as it did, whatever is asked for", async () => {
    const asked: (string | null)[][] = [
      ["depot"],
      ["depot", "railroad7", "strasse"],
      ["200"],
      ["1900"],
      ["aero", "aerø", "λογοσ", "железная", "железная"],
      ["€uro", "5", "a", "b"],
      ["fire", "1", "2", "naive", "o", "brien", "x"],
      // Never a word of its own, and what would mean something in a pattern.
      ["half-depot", "depot house", ".", "a+b", ".*", "", "\\"],
      ["house", ".*"],
      [null, "depot"],
      [null],
      [],
      ["nowhere"],
    ];
    let found = 0;
    for (const terms of asked) {
      for (const max of [1, 5, 1000]) {
        const now = await hits("public_picture_word_hits", terms, max);
        const then = await hits("words_before", terms, max);
        expect(now.rows, JSON.stringify([terms, max])).toEqual(then.rows);
        found += now.rows.length;
      }
    }
    expect(found).toBeGreaterThan(500);
  });

  it("folds only the words that may be the ones asked for", async () => {
    // 90 of the 9,000 words are "Depot".
    const all = await hits("public_picture_word_hits", ["depot"], 1000);
    expect(all.rows.length).toBeGreaterThan(90);
    expect(all.folded).toBeLessThan(200);
    expect((await hits("words_before", ["depot"], 1000)).folded).toBeGreaterThan(9000);
    // "Has it the word at all?", asked of every search result: a page is left at its first.
    const any = await hits("public_picture_word_hits", ["depot"], 1);
    expect(any.rows).toHaveLength(1);
    expect(any.folded).toBeLessThan(40);
  });
});
