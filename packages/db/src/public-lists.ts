/**
 * What the public lists of names, collections and subjects are made of
 * (S-2900 to S-2930): which people, families, organizations and places a
 * site shows, by letter and by what is typed, with how many of its records
 * name each; which records name one; its collections; and the records on a
 * subject. Loaded with `import("@oculus/db/public-lists")` where used, never
 * at start-up.
 *
 * Every value read here is of public output only (the public search index,
 * `public_search_documents`), and every record on either side of a link or a
 * count is asked whether it is public on the site now, by Browse's own rule
 * (`publicNow`). So a record withdrawn, held back or marked since the last
 * background pass is in no list, no count and no letter, and a link kept in
 * a staff-only field counts for nothing. The caller still reads each record
 * it draws through the public reader.
 *
 * A record names a person, group or place when its public output links to
 * it, or when one of its subjects (for a place, its places too) is exactly
 * that record's own public title, as records with only the name typed have.
 */
import { isOrganizationId, isRecordId, isSiteId } from "@oculus/core";
import { publicNow } from "./browse-filters.js";
import type { Database, Queryable } from "./client.js";
import { MAX_SHOWN_OFFSET, NOT_AN_ITEM, SCAN_OF_SHOWN_ITEM } from "./oai.js";
import { MAX_FACET_VALUE, searchTerms, type SearchQuery } from "./public-search.js";
import { sql, type Sql } from "./sql.js";

/** The four lists of names, in the order of their tabs. */
export const NAME_LISTS = ["people", "families", "organizations", "places"] as const;
export type NameList = (typeof NAME_LISTS)[number];

/** A person, group or place in a list, and how many of the site's records name it. */
export interface ListedName {
  readonly id: string;
  readonly list: NameList;
  readonly records: number;
}

export interface NamesFound {
  /** How many of each the site shows, whatever was typed or chosen. */
  readonly counts: Readonly<Record<NameList, number>>;
  /** The first letters there are in the list asked for; "#" for a name that starts with none. */
  readonly letters: readonly string[];
  /** The letter the rows are of; none when something was typed. */
  readonly letter?: string;
  readonly total: number;
  readonly names: readonly ListedName[];
  /** Names the site may have a picture of, those in the most records first. */
  readonly pictured: readonly ListedName[];
}

interface Asked {
  readonly timeLimitMs?: number;
}

const whole = (n: number, most: number, least = 0): boolean =>
  Number.isInteger(n) && n >= least && n <= most;

function check(organizationId: string, siteId: string, timeLimitMs: number, ok = true): void {
  if (
    !isOrganizationId(organizationId) ||
    !isSiteId(siteId) ||
    !whole(timeLimitMs, 60_000, 1) ||
    !ok
  ) {
    throw new TypeError("invalid list arguments");
  }
}

/** One read-only statement or more, of one moment, under the public time limit. */
function reading<T>(
  db: Database,
  timeLimitMs: number,
  work: (tx: Queryable) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    return work(tx);
  });
}

/** Which list a record `r` is in; NULL for one that is no name. */
const LIST = sql`CASE WHEN r.kind = 'place' THEN 'places'
  WHEN r.kind <> 'agent' THEN NULL
  WHEN r.agent_type = 'family' THEN 'families'
  WHEN r.agent_type = 'organization' THEN 'organizations'
  ELSE 'people' END`;

/** `b`: the site's records public now, but scans shown on their item's page. */
function shownNow(
  organizationId: string,
  siteId: string,
  /** How well each matches a search's words; null for one that doesn't. */
  words?: Sql,
): Sql {
  const { from, rule } = publicNow(organizationId);
  return sql`${from},
    b AS MATERIALIZED (
      SELECT d.record_id, r.kind::text AS kind, r.parent_id, ${LIST} AS list, d.heading,
             d.sort_title, d.has_image, d.subjects, d.places, d.names, d.year_from, d.year_to,
             ${NOT_AN_ITEM} AS holds, r.level::text AS level
             ${
               words === undefined
                 ? sql``
                 : sql`, CASE WHEN d.document @@ ${words}
                     THEN pg_catalog.ts_rank(d.title_words, ${words}) * 4
                          + pg_catalog.ts_rank(d.document, ${words}) END AS rank`
             }
      FROM public.public_search_documents d
      JOIN public.records r ON r.organization_id = d.organization_id AND r.id = d.record_id
      WHERE d.organization_id = ${organizationId}::uuid AND d.site_id = ${siteId}::uuid
        AND ${rule}
        AND NOT ${SCAN_OF_SHOWN_ITEM}
    )`;
}

/** `named`: each name and each record that names it, once. Names naming names aren't records. */
const NAMED = sql`named AS (
      SELECT n.record_id AS name, s.record_id
      FROM b s CROSS JOIN LATERAL unnest(s.names) AS link(id)
      JOIN b n ON n.record_id = link.id AND n.list IS NOT NULL
      WHERE s.list IS NULL
      UNION
      SELECT n.record_id, s.record_id
      FROM b s CROSS JOIN LATERAL unnest(s.subjects) AS typed(value)
      JOIN b n ON n.heading = typed.value AND n.list IS NOT NULL
      WHERE s.list IS NULL
      UNION
      SELECT n.record_id, s.record_id
      FROM b s CROSS JOIN LATERAL unnest(s.places) AS typed(value)
      JOIN b n ON n.heading = typed.value AND n.list = 'places'
      WHERE s.list IS NULL
    )`;

/** The letter a name is under: its first, without accents; "#" when it starts with a number or sign. */
const LETTER = sql`(SELECT CASE WHEN f.c = '' OR f.c ~ '[0-9[:punct:][:space:]]' THEN '#' ELSE f.c END
    FROM (SELECT upper(left(ltrim(coalesce(b.fold, ''), ' "''([“‘¿¡'), 1)) AS c) f)`;

/** The most words of a typed name that are looked for. */
const MAX_NAME_WORDS = 8;

/** The names a site shows, one page of one letter of a list, or of what was typed over all four. */
export async function publicNames(
  db: Database,
  organizationId: string,
  siteId: string,
  options: Asked & {
    readonly list: NameList;
    /** The first letter there is, when it isn't said or there is none of it. */
    readonly letter?: string;
    readonly typed?: string;
    readonly offset?: number;
    readonly limit: number;
    /** How many names with pictures to give. */
    readonly pictured?: number;
  },
): Promise<NamesFound> {
  const { list, letter = "", typed = "", offset = 0, limit, pictured = 0 } = options;
  const { timeLimitMs = 5_000 } = options;
  check(
    organizationId,
    siteId,
    timeLimitMs,
    NAME_LISTS.includes(list) &&
      Array.from(letter).length <= 2 &&
      typed.length <= MAX_FACET_VALUE &&
      whole(offset, MAX_SHOWN_OFFSET) &&
      whole(limit, 200, 1) &&
      whole(pictured, 24),
  );
  const words = typed
    .split(/[\s,.;:()"“”]+/)
    .filter((word) => word !== "")
    .slice(0, MAX_NAME_WORDS);
  // Only signs were typed: nothing is called that.
  const nothing = typed.trim() !== "" && words.length === 0;
  const all = typed.trim() !== "";
  return reading(db, timeLimitMs, async (tx) => {
    const rows = await tx.rows<{
      what: string;
      id: string | null;
      list: string | null;
      n: string;
    }>(sql`
      WITH RECURSIVE ${shownNow(organizationId, siteId)},
      ${NAMED},
      -- Counted once for all of them: a large site has thousands of names.
      tally AS MATERIALIZED (SELECT m.name, count(*) AS n FROM named m GROUP BY m.name),
      n AS MATERIALIZED (
        SELECT b.record_id, b.list, b.has_image, b.fold, ${LETTER} AS letter
        FROM (SELECT x.record_id, x.list,
                     -- It may have a picture (S-2880): its own, one it is tagged in, or one
                     -- chosen. The caller asks the public reader which, if any.
                     x.has_image
                       OR EXISTS (SELECT 1 FROM public.photo_tags t
                                  WHERE t.organization_id = ${organizationId}::uuid
                                    AND t.person_id = x.record_id AND NOT t.staff_only)
                       OR EXISTS (SELECT 1 FROM public.main_pictures m
                                  WHERE m.organization_id = ${organizationId}::uuid
                                    AND m.record_id = x.record_id) AS has_image,
                     public.search_fold(x.sort_title) AS fold
              FROM b x WHERE x.list IS NOT NULL) b
      ),
      letters AS (SELECT DISTINCT n.letter FROM n WHERE n.list = ${list}),
      here AS (
        SELECT coalesce((SELECT l.letter FROM letters l WHERE l.letter = upper(${letter})),
                        (SELECT min(l.letter COLLATE "C") FILTER (WHERE l.letter <> '#')
                         FROM letters l),
                        '#') AS letter
      ),
      found AS (
        SELECT n.* FROM n
        WHERE ${
          all
            ? sql`${!nothing}::boolean AND NOT EXISTS (
                SELECT 1 FROM unnest(${words}::text[]) AS w(word)
                WHERE strpos(coalesce(n.fold, ''), public.search_fold(w.word)) = 0)`
            : sql`n.list = ${list} AND n.letter = (SELECT here.letter FROM here)`
        }
      ),
      page AS (
        SELECT f.record_id, f.list,
               row_number() OVER (ORDER BY f.fold NULLS LAST, f.record_id) AS place
        FROM found f ORDER BY f.fold NULLS LAST, f.record_id
        LIMIT ${limit} OFFSET ${offset}
      ),
      pictured AS (
        SELECT n.record_id, n.list,
               row_number() OVER (ORDER BY coalesce(t.n, 0) DESC, n.fold, n.record_id) AS place
        FROM n LEFT JOIN tally t ON t.name = n.record_id
        WHERE n.has_image AND ${pictured > 0}::boolean
        ORDER BY place LIMIT ${pictured}
      )
      SELECT 'count' AS what, NULL AS id, n.list, count(*)::text AS n, 0::bigint AS place
      FROM n GROUP BY n.list
      UNION ALL SELECT 'letter', l.letter, NULL, '0', 0 FROM letters l
      UNION ALL SELECT 'here', here.letter, NULL, '0', 0 FROM here
      UNION ALL SELECT 'total', NULL, NULL, count(*)::text, 0 FROM found
      UNION ALL SELECT 'name', p.record_id::text, p.list,
                       coalesce(t.n, 0)::text, p.place
                FROM page p LEFT JOIN tally t ON t.name = p.record_id
      UNION ALL SELECT 'pictured', p.record_id::text, p.list,
                       coalesce(t.n, 0)::text, p.place
                FROM pictured p LEFT JOIN tally t ON t.name = p.record_id
      ORDER BY what, place`);
    const of = (what: string) => rows.filter((row) => row.what === what);
    const names = (what: string): readonly ListedName[] =>
      Object.freeze(
        of(what).map((row) =>
          Object.freeze({ id: row.id ?? "", list: row.list as NameList, records: Number(row.n) }),
        ),
      );
    const count = (one: NameList) => Number(of("count").find((row) => row.list === one)?.n ?? "0");
    const letters = of("letter").map((row) => row.id ?? "#");
    const here = of("here")[0]?.id ?? "#";
    return Object.freeze({
      counts: Object.freeze({
        people: count("people"),
        families: count("families"),
        organizations: count("organizations"),
        places: count("places"),
      }),
      letters: Object.freeze([
        ...letters.filter((l) => l !== "#").sort((a, b) => a.localeCompare(b)),
        ...letters.filter((l) => l === "#"),
      ]),
      ...(all || letters.length === 0 ? {} : { letter: here }),
      total: Number(of("total")[0]?.n ?? "0"),
      names: names("name"),
      pictured: names("pictured"),
    });
  });
}

/** One of the site's collections: how many items are in it, and one that may lend it a picture. */
export interface ListedCollection {
  readonly id: string;
  readonly items: number;
  readonly pictureOf?: string;
}

/** The site's public collections by title, a page of them, narrowed by words of their titles. */
export async function publicCollections(
  db: Database,
  organizationId: string,
  siteId: string,
  options: Asked & { readonly typed?: string; readonly offset?: number; readonly limit: number },
): Promise<{ readonly total: number; readonly collections: readonly ListedCollection[] }> {
  const { typed = "", offset = 0, limit, timeLimitMs = 5_000 } = options;
  check(
    organizationId,
    siteId,
    timeLimitMs,
    typed.length <= MAX_FACET_VALUE && whole(offset, MAX_SHOWN_OFFSET) && whole(limit, 200, 1),
  );
  const words = typed.split(/\s+/).filter((word) => word !== "");
  return reading(db, timeLimitMs, async (tx) => {
    const rows = await tx.rows<{ id: string | null; n: string; picture: string | null }>(sql`
      WITH RECURSIVE ${shownNow(organizationId, siteId)},
      found AS (
        SELECT b.record_id, b.sort_title FROM b
        WHERE b.kind = 'archival_unit' AND b.level IN ('fonds', 'collection')
          AND NOT EXISTS (
            SELECT 1 FROM unnest(${words}::text[]) AS w(word)
            WHERE strpos(coalesce(public.search_fold(b.sort_title), ''),
                         public.search_fold(w.word)) = 0)
      ),
      page AS (
        SELECT f.record_id, row_number() OVER (ORDER BY f.sort_title, f.record_id) AS place
        FROM found f ORDER BY f.sort_title, f.record_id LIMIT ${limit} OFFSET ${offset}
      ),
      below(top, id) AS (
        SELECT p.record_id, r.id FROM page p
        JOIN public.records r
          ON r.organization_id = ${organizationId}::uuid AND r.parent_id = p.record_id
        UNION
        SELECT below.top, r.id FROM below
        JOIN public.records r
          ON r.organization_id = ${organizationId}::uuid AND r.parent_id = below.id
      ),
      held_in AS (
        SELECT below.top, count(*) AS n,
               (array_agg(b.record_id ORDER BY b.sort_title, b.record_id)
                  FILTER (WHERE b.has_image))[1] AS picture
        FROM below JOIN b ON b.record_id = below.id AND NOT b.holds GROUP BY below.top
      )
      SELECT NULL AS id, count(*)::text AS n, NULL AS picture, 0::bigint AS place FROM found
      UNION ALL
      SELECT p.record_id::text, coalesce(h.n, 0)::text, h.picture::text, p.place
      FROM page p LEFT JOIN held_in h ON h.top = p.record_id
      ORDER BY place`);
    return Object.freeze({
      total: Number(rows.find((row) => row.id === null)?.n ?? "0"),
      collections: Object.freeze(
        rows.flatMap((row) =>
          row.id === null
            ? []
            : [
                Object.freeze({
                  id: row.id,
                  items: Number(row.n),
                  ...(row.picture === null ? {} : { pictureOf: row.picture }),
                }),
              ],
        ),
      ),
    });
  });
}

/** A name found beside others, and in how many of the same records. */
export type RelatedName = ListedName & {
  readonly heading: string;
  /** Some of those records with a picture. */
  readonly pictures: readonly string[];
};

/** What is said of a set of records: the names in them and their subjects, most found first. */
export interface FoundWith {
  readonly names: readonly RelatedName[];
  readonly subjects: readonly {
    readonly value: string;
    readonly records: number;
    readonly pictures: readonly string[];
  }[];
}

/** A record as the lists below weigh it. */
interface Row {
  readonly id: string;
  readonly image: boolean;
  readonly year: number | null;
  readonly subjects: readonly string[];
  readonly places: readonly string[];
  readonly names: readonly string[];
}

/** The most records a name's or a subject's page is made of. */
export const MAX_RECORDS_WITH = 5_000;

const ROW = sql`b.record_id::text AS id, b.has_image AS image, b.year_from AS year, b.subjects,
  b.places, b.names::text[] AS names`;

/** The names and subjects of `rows`, without `but` (the page's own). */
async function foundWith(
  tx: Queryable,
  organizationId: string,
  siteId: string,
  rows: readonly Row[],
  but: { readonly id?: string; readonly subject?: (value: string) => boolean },
): Promise<FoundWith> {
  const linked = new Map<string, Set<string>>();
  const typed = new Map<string, Set<string>>();
  const typedPlaces = new Map<string, Set<string>>();
  const add = (to: Map<string, Set<string>>, key: string, id: string) => {
    const set = to.get(key);
    if (set === undefined) to.set(key, new Set([id]));
    else set.add(id);
  };
  for (const row of rows) {
    for (const id of row.names) add(linked, id, row.id);
    for (const value of row.subjects) add(typed, value, row.id);
    for (const value of row.places) add(typedPlaces, value, row.id);
  }
  const pictured = new Set(rows.filter((row) => row.image).map((row) => row.id));
  const some = (records: ReadonlySet<string>) => ({
    records: records.size,
    pictures: Object.freeze([...records].filter((id) => pictured.has(id)).slice(0, 4)),
  });
  const headings = [...new Set([...typed.keys(), ...typedPlaces.keys()])];
  if (linked.size === 0 && headings.length === 0) return { names: [], subjects: [] };
  const found = await tx.rows<{ id: string; list: NameList; heading: string }>(sql`
    WITH RECURSIVE ${shownNow(organizationId, siteId)}
    SELECT b.record_id::text AS id, b.list, coalesce(b.heading, '') AS heading FROM b
    WHERE b.list IS NOT NULL
      AND (b.record_id = ANY (${[...linked.keys()]}::uuid[]) OR b.heading = ANY (${headings}::text[]))`);
  const names = found
    .filter((name) => name.id !== but.id && name.heading !== "")
    .map((name) =>
      Object.freeze({
        ...name,
        ...some(
          new Set([
            ...(linked.get(name.id) ?? []),
            ...(typed.get(name.heading) ?? []),
            ...((name.list === "places" ? typedPlaces.get(name.heading) : undefined) ?? []),
          ]),
        ),
      }),
    )
    .filter((name) => name.records > 0)
    .sort((a, b) => b.records - a.records || (a.heading < b.heading ? -1 : 1));
  const isName = new Set(found.map((name) => name.heading));
  const subjects = [...typed]
    .filter(([value]) => !isName.has(value) && but.subject?.(value) !== true)
    .map(([value, ids]) => Object.freeze({ value, ...some(ids) }))
    .sort((a, b) => b.records - a.records || (a.value < b.value ? -1 : 1));
  return Object.freeze({ names: Object.freeze(names), subjects: Object.freeze(subjects) });
}

export interface RecordsNaming extends FoundWith {
  /** The records that name it: those with a picture first, then by date. */
  readonly ids: readonly string[];
  /** Other people, groups and places whose own pages link to it, or that its page links to. */
  readonly linked: readonly RelatedName[];
}

/** Every record that names a person, group or place, or `undefined` unless the site shows it now. */
export async function publicRecordsWithName(
  db: Database,
  organizationId: string,
  siteId: string,
  recordId: string,
  /** `most`: the most records read, fewer in a test. */
  options: Asked & { readonly most?: number } = {},
): Promise<RecordsNaming | undefined> {
  const { timeLimitMs = 5_000, most = MAX_RECORDS_WITH } = options;
  check(
    organizationId,
    siteId,
    timeLimitMs,
    isRecordId(recordId) && whole(most, MAX_RECORDS_WITH, 1),
  );
  return reading(db, timeLimitMs, async (tx) => {
    const rows = await tx.rows<Row & { list: NameList | null; heading: string | null }>(sql`
      WITH RECURSIVE ${shownNow(organizationId, siteId)},
      own AS (SELECT * FROM b WHERE b.record_id = ${recordId}::uuid AND b.list IS NOT NULL)
      SELECT ${ROW}, b.list, b.heading
      FROM b, own
      WHERE b.record_id = own.record_id
         OR own.record_id = ANY (b.names)
         OR (b.list IS NOT NULL AND b.record_id = ANY (own.names))
         OR (b.list IS NULL AND own.heading = ANY (b.subjects))
         OR (b.list IS NULL AND own.list = 'places' AND own.heading = ANY (b.places))
      -- Its own row first: without it there is no page's worth to tell (S-2042).
      ORDER BY b.record_id = own.record_id DESC, b.has_image DESC, b.year_from NULLS LAST,
               b.sort_title, b.record_id
      LIMIT ${most + 1}`);
    const own = rows.find((row) => row.id === recordId);
    if (own === undefined) return undefined;
    const records = rows.filter((row) => row.list === null);
    const linked = rows.flatMap((row) =>
      row.list === null || row === own || row.heading === null
        ? []
        : [
            Object.freeze({
              id: row.id,
              list: row.list,
              heading: row.heading,
              records: 0,
              pictures: [],
            }),
          ],
    );
    const beside = await foundWith(tx, organizationId, siteId, records, {
      id: recordId,
      subject: (value) => value === own.heading,
    });
    return Object.freeze({
      ...beside,
      ids: Object.freeze(records.map((row) => row.id)),
      linked: Object.freeze(linked),
    });
  });
}

/** The first part of a subject heading ("Railroad stations--Texas" is under "Railroad stations"). */
export const headOf = (heading: string): string =>
  (heading.split("--")[0] ?? "").trim() || heading.trim();
const HEAD = (value: Sql) =>
  sql`coalesce(nullif(btrim(split_part(${value}, '--', 1)), ''), btrim(${value}))`;

export interface SubjectHead {
  readonly head: string;
  readonly records: number;
  /** Some of its records with a picture. */
  readonly pictures: readonly string[];
  /** It is the name of a person, group or place with a page of its own. */
  readonly name: boolean;
  /** Its headings as written, and how many records public now have each. */
  readonly headings: readonly { readonly heading: string; readonly records: number }[];
}

/** How many records public now are under each first part of the site's subject headings. */
export async function publicSubjectHeads(
  db: Database,
  organizationId: string,
  siteId: string,
  options: Asked = {},
): Promise<readonly SubjectHead[]> {
  const { timeLimitMs = 5_000 } = options;
  check(organizationId, siteId, timeLimitMs);
  return reading(db, timeLimitMs, async (tx) => {
    const rows = await tx.rows<{
      head: string;
      n: string;
      pictures: string[];
      name: boolean;
      headings: { heading: string; records: number }[];
    }>(sql`
      WITH RECURSIVE ${shownNow(organizationId, siteId)},
      on_it AS (
        SELECT DISTINCT ${HEAD(sql`v`)} AS head, b.record_id, b.has_image
        FROM b, unnest(b.subjects) AS v
      ),
      heads AS (
        SELECT o.head, count(*) AS n,
               (array_agg(o.record_id::text ORDER BY md5(o.head || o.record_id::text))
                  FILTER (WHERE o.has_image)) AS pictures
        FROM on_it o GROUP BY o.head
      ),
      written AS (
        SELECT ${HEAD(sql`v`)} AS head, v AS heading, count(*) AS n
        FROM b, unnest(b.subjects) AS v GROUP BY v
      ),
      under AS (
        SELECT w.head, jsonb_agg(jsonb_build_object('heading', w.heading, 'records', w.n)
                                 ORDER BY w.n DESC, w.heading) AS headings
        FROM written w GROUP BY w.head
      ),
      titles AS (SELECT DISTINCT b.heading FROM b WHERE b.list IS NOT NULL AND b.heading IS NOT NULL)
      SELECT h.head, h.n::text AS n, coalesce(h.pictures[1:6], '{}') AS pictures,
             t.heading IS NOT NULL AS name, u.headings
      FROM heads h JOIN under u ON u.head = h.head LEFT JOIN titles t ON t.heading = h.head
      ORDER BY h.n DESC, h.head`);
    return Object.freeze(
      rows.map(({ head, n, pictures, name, headings }) =>
        Object.freeze({ head, records: Number(n), pictures, name, headings }),
      ),
    );
  });
}

export interface SubjectRecord {
  readonly id: string;
  /** Its headings under the subject, as written. */
  readonly headings: readonly string[];
}

export interface OnSubject {
  /** Those with a picture first, then the newest change. */
  readonly records: readonly SubjectRecord[];
}

/** The records on a subject: every heading whose first part is `head`. */
export async function publicOnSubject(
  db: Database,
  organizationId: string,
  siteId: string,
  head: string,
  /** Which of them the page is of, once narrowed: what else is found is found in those. */
  narrow: (records: readonly SubjectRecord[]) => readonly SubjectRecord[],
  options: Asked = {},
): Promise<OnSubject & FoundWith> {
  const { timeLimitMs = 5_000 } = options;
  check(organizationId, siteId, timeLimitMs, head !== "" && head.length <= MAX_FACET_VALUE);
  return reading(db, timeLimitMs, async (tx) => {
    const rows = await tx.rows<Row>(sql`
      WITH RECURSIVE ${shownNow(organizationId, siteId)}
      SELECT ${ROW} FROM b
      LEFT JOIN public.oai_datestamps s
        ON s.organization_id = ${organizationId}::uuid AND s.site_id = ${siteId}::uuid
       AND s.record_id = b.record_id
      WHERE EXISTS (SELECT 1 FROM unnest(b.subjects) AS v WHERE ${HEAD(sql`v`)} = ${head})
      ORDER BY b.has_image DESC, s.stamp DESC NULLS LAST, b.record_id
      LIMIT ${MAX_RECORDS_WITH}`);
    const records = rows.map((row) =>
      Object.freeze({
        id: row.id,
        headings: Object.freeze(row.subjects.filter((value) => headOf(value) === head)),
      }),
    );
    const kept = new Set(narrow(records).map((record) => record.id));
    const beside = await foundWith(
      tx,
      organizationId,
      siteId,
      rows.filter((row) => kept.has(row.id)),
      { subject: (value) => headOf(value) === head },
    );
    return Object.freeze({ ...beside, records: Object.freeze(records) });
  });
}

/** What a search over people, places, dates and events finds of one kind (T-218). */
export interface FoundOfKind {
  readonly total: number;
  readonly ids: readonly string[];
}

/** One found name, event or place, and another it is found with. */
export interface FoundLink {
  readonly from: string;
  readonly to: string;
  readonly list: NameList;
  readonly records: number;
}

export interface FoundByKind {
  /** People, families and organizations together. */
  readonly people: FoundOfKind;
  readonly places: FoundOfKind;
  readonly events: FoundOfKind;
  readonly collections: FoundOfKind;
  /** Names in the records found that the words themselves don't name, most often first. */
  readonly beside: readonly ListedName[];
  /** The decades of what was found, earliest first. */
  readonly decades: readonly { readonly decade: number; readonly records: number }[];
  /** How many records of any kind are dated within the years asked for, with the words. */
  readonly dated: number;
  readonly links: readonly FoundLink[];
}

/** How many links one of them has at most. */
const MAX_FOUND_LINKS = 3;
/** The most records a found kind is told from. */
const MAX_FOUND = 5_000;

/**
 * A public search by kind (T-218): the people, places, events and
 * collections whose public words match, the decades of what matches, and the
 * people and places each is found with. `years` keeps events and the dated
 * count to those within them. Everything is of records public now, on both
 * sides of every link.
 */
export async function publicFoundByKind(
  db: Database,
  organizationId: string,
  siteId: string,
  query: SearchQuery,
  options: Asked & {
    readonly years?: { readonly from: number; readonly to: number };
    /** How many of each kind to give. */
    readonly limit: number;
  },
): Promise<FoundByKind> {
  const { years, limit, timeLimitMs = 5_000 } = options;
  check(
    organizationId,
    siteId,
    timeLimitMs,
    whole(limit, 100, 1) &&
      (years === undefined ||
        (whole(years.from, 9999) && whole(years.to, 9999) && years.from <= years.to)),
  );
  const words = searchTerms(query);
  if (words === undefined && years === undefined) throw new TypeError("invalid list arguments");
  const within =
    years === undefined
      ? sql`true`
      : sql`(h.year_from <= ${years.to}::integer AND h.year_to >= ${years.from}::integer)`;
  return reading(db, timeLimitMs, async (tx) => {
    const rows = await tx.rows<{
      what: string;
      id: string | null;
      other: string | null;
      list: string | null;
      n: string;
      place: string;
    }>(sql`
      WITH RECURSIVE ${shownNow(organizationId, siteId, words)},
      ${NAMED},
      h AS MATERIALIZED (
        SELECT b.record_id, b.kind, b.list, b.level, b.year_from, b.year_to, b.sort_title,
               ${words === undefined ? sql`1::real AS rank` : sql`b.rank`}
        FROM b WHERE ${words === undefined ? sql`true` : sql`b.rank IS NOT NULL`}
        ORDER BY rank DESC, b.record_id LIMIT ${MAX_FOUND}
      ),
      sorted AS (
        SELECT CASE WHEN h.list = 'places' THEN 'places' WHEN h.list IS NOT NULL THEN 'people'
                    WHEN h.kind = 'event' THEN 'events' ELSE 'collections' END AS what,
               h.record_id, h.list, h.rank, h.year_from, h.sort_title
        FROM h
        WHERE (h.list IS NOT NULL AND ${words !== undefined}::boolean)
           OR (h.kind = 'event' AND ${within})
           OR (h.kind = 'archival_unit' AND h.level IN ('fonds', 'collection')
               AND ${words !== undefined}::boolean)
      ),
      placed AS (
        SELECT s.*, row_number() OVER (
                 PARTITION BY s.what
                 ORDER BY s.rank DESC, s.year_from NULLS LAST, s.sort_title, s.record_id) AS place,
               count(*) OVER (PARTITION BY s.what) AS total
        FROM sorted s
      ),
      shown AS (SELECT p.* FROM placed p WHERE p.place <= ${limit}),
      -- Counted first, and only the few most often found looked up.
      often AS MATERIALIZED (
        SELECT m.name, count(*) AS n
        FROM named m JOIN h ON h.record_id = m.record_id AND ${within}
        GROUP BY m.name
        ORDER BY count(*) DESC, m.name LIMIT ${limit * 3}
      ),
      beside AS (
        SELECT o.name, n.list, o.n
        FROM often o JOIN b n ON n.record_id = o.name
        WHERE NOT EXISTS (SELECT 1 FROM sorted s WHERE s.record_id = o.name)
        ORDER BY o.n DESC, o.name LIMIT ${limit}
      ),
      near AS (
        -- In the same records, people beside places and places beside people.
        SELECT s.record_id AS a, n.record_id AS z, n.list, count(*) AS n
        FROM shown s JOIN named x ON x.name = s.record_id
        JOIN named y ON y.record_id = x.record_id AND y.name <> x.name
        JOIN b n ON n.record_id = y.name AND (n.list = 'places') IS DISTINCT FROM (s.list = 'places')
        WHERE s.list IS NOT NULL
        GROUP BY s.record_id, n.record_id, n.list
        UNION ALL
        -- Linked by their own public pages, either way round; an event's people and places.
        SELECT s.record_id, n.record_id, n.list, 0
        FROM shown s JOIN b own ON own.record_id = s.record_id
        JOIN b n ON n.list IS NOT NULL AND n.record_id <> s.record_id
         AND (n.record_id = ANY (own.names) OR own.record_id = ANY (n.names))
         AND (s.list IS NULL OR (n.list = 'places') IS DISTINCT FROM (s.list = 'places'))
        WHERE s.what <> 'collections'
      ),
      links AS (
        SELECT a, z, list, max(n) AS n,
               row_number() OVER (PARTITION BY a ORDER BY bool_or(n = 0) DESC, max(n) DESC, z) AS place
        FROM near GROUP BY a, z, list
      )
      SELECT s.what, s.record_id::text AS id, NULL AS other, s.list, s.total::text AS n, s.place
      FROM shown s
      UNION ALL SELECT 'beside', x.name::text, NULL, x.list, x.n::text,
                       row_number() OVER (ORDER BY x.n DESC, x.name) FROM beside x
      UNION ALL SELECT 'decade', NULL, NULL, NULL, count(*)::text, v.decade
                FROM h, LATERAL (SELECT (h.year_from / 10) * 10 AS decade) v
                WHERE h.year_from IS NOT NULL AND h.list IS NULL GROUP BY v.decade
      UNION ALL SELECT 'dated', NULL, NULL, NULL, count(*)::text, 0
                FROM h WHERE h.list IS NULL AND ${within}
      UNION ALL SELECT 'link', l.a::text, l.z::text, l.list, l.n::text, l.place
                FROM links l WHERE l.place <= ${MAX_FOUND_LINKS}
      ORDER BY what, place`);
    const of = (what: string) => rows.filter((row) => row.what === what);
    const kind = (what: string): FoundOfKind => {
      const found = of(what);
      return Object.freeze({
        total: Number(found[0]?.n ?? "0"),
        ids: Object.freeze(found.map((row) => row.id ?? "")),
      });
    };
    return Object.freeze({
      people: kind("people"),
      places: kind("places"),
      events: kind("events"),
      collections: kind("collections"),
      beside: Object.freeze(
        of("beside").map((row) =>
          Object.freeze({ id: row.id ?? "", list: row.list as NameList, records: Number(row.n) }),
        ),
      ),
      decades: Object.freeze(
        rows
          .filter((row) => row.what === "decade")
          .map((row) =>
            Object.freeze({
              decade: Number(row.place),
              records: Number(row.n),
            }),
          ),
      ),
      dated: years === undefined ? 0 : Number(of("dated")[0]?.n ?? "0"),
      links: Object.freeze(
        of("link").map((row) =>
          Object.freeze({
            from: row.id ?? "",
            to: row.other ?? "",
            list: row.list as NameList,
            records: Number(row.n),
          }),
        ),
      ),
    });
  });
}
