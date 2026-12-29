/**
 * Public Subjects counts (T-034d, D-095, on D-062): how many of the records
 * public on a site show each controlled term in their public output.
 *
 * The staff index of `vocabularies.ts` (`record_terms`, `termUsageCounts`)
 * counts every field of every record, published or not, so it is never
 * read here. `publicTermCounts` works the counts out from the public output
 * itself: every record public on the site (by 0017's `record_public_on_site`)
 * goes through `publicRecordIn` (`readPublicRecord`'s own path through
 * `public_record_snapshot`), all in one Repeatable Read, read-only
 * transaction, so the counts are of one moment. A record counts for a term
 * when its public output was made (anything the public output refuses, such
 * as a record a deed or restriction holds back, counts for nothing) and the
 * term is the value, or one of the values, of a `controlled_term` field of
 * its template that its Dublin Core mapping maps: exactly the terms its
 * public output shows. Inherited values count where they are shown, on the
 * record that shows them. A record showing a term twice counts once for it.
 *
 * **What comes out is public; how it is worked out is not.** The listing
 * reads the records table, so the connection is the server's staff one (the
 * writer role, which a public site's process already holds), never the
 * public reader: giving the public reader a list of every published record
 * would hand it the IDs of records the public output holds back, whose
 * snapshots carry staff values (review of T-034d). The result holds only
 * what the public output shows: each term's label and URI and how many
 * records show it, and how many records' public output was counted. It
 * never holds a vocabulary key, a term key, an ID or a count of records
 * held back.
 *
 * Terms are told apart by what the public sees: a term with a URI by
 * `termUriKey(uri)` (so an http and an https copy of one address count as
 * one term), any other by its exact label. The vocabulary is never read,
 * since public output never shows it. Asked for Dublin Core terms (the
 * Subjects page asks for `subject`), a value those show that is plain text
 * and no controlled term counts too, once a record, as a term with no URI
 * (S-2890): a search by subject finds it, so the list says it. What is
 * written like exactly one term with a URI is that term. Each count shows the label and URI the
 * most counted records show (ties to the lowest in code unit order).
 *
 * The work grows with the records on the site (one snapshot each), so a
 * public site must cache the answer, never work it out per request. At most
 * `MAX_PUBLIC_COUNT_RECORDS` records are read, and the work stops after
 * `timeLimitMs` (default 30 seconds): either refuses the whole count
 * (`too_many_records`, `too_slow`), never a part. Issues are for staff.
 */
import { createHash } from "node:crypto";
import {
  durationParts,
  isFieldKey,
  isOrganizationId,
  isRecordId,
  isSiteId,
  issue,
  measurementInBaseUnits,
  parseEdtf,
  SORTABLE_FIELD_KINDS,
  termUriKey,
  validateDublinCoreMapping,
  type FieldTemplate,
  type FieldValue,
  type OrganizationId,
  type PublicOutput,
  type RecordId,
  type SiteId,
  type Validated,
} from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { sql } from "./sql.js";
import { publicRecordIn } from "./workflow.js";
import {
  MAX_PUBLIC_PAGE_TEXT,
  MAX_SORT_FIELDS,
  isFacetValue,
  publicSearchDocument,
  type PublicSearchDocument,
  linkedRecords,
} from "./public-search.js";

/** At most this many records public on one site are counted (more refuses). */
export const MAX_PUBLIC_COUNT_RECORDS = 10_000;

/** The most units above a record looked at for its collections (S-433); deeper ones are left out. */
export const MAX_ANCESTOR_DEPTH = 20;

/** How many of a site's public records show one term. */
export interface PublicTermCount {
  /** The label most of the counted records' public output shows. */
  readonly label: string;
  /** The URI shown with that label, when it has one. */
  readonly uri?: string;
  readonly records: number;
}

export interface PublicTermCounts {
  /** Most records first, then by label, then by URI. */
  readonly counts: readonly PublicTermCount[];
  /** How many records' public output was counted (records held back aren't). */
  readonly recordsCounted: number;
}

export interface PublicTermCountOptions {
  /** As `readPublicRecord`'s: the URL records are published under, ending in `/`. */
  readonly baseUrl: string;
  /** As `readPublicRecord`'s: the organization's Dublin Core mappings; the stored ones when left out. */
  readonly mappings?: readonly unknown[];
  /** Only these fields count; all when left out. */
  readonly fields?: readonly string[];
  /**
   * Only fields the record's mapping maps to these Dublin Core terms count
   * (a Subjects page: `["subject"]`, S-038); all mapped fields when left out.
   */
  readonly terms?: readonly string[];
  /** Stop and refuse (`too_slow`) after this long; default 30 000, at most 300 000. */
  readonly timeLimitMs?: number;
}

/** What only a server-side caller may add (S-038): a way to stop a count early. */
export interface StaffCountControl {
  /** Checked before each record; true stops the count, refused as `stopped`. */
  readonly shouldStop?: () => boolean;
}

function refused<T>(
  path: readonly (string | number)[],
  code: string,
  message: string,
): Validated<T> {
  return { ok: false, issues: [issue(path, code, message)] };
}

/** An own data property, never a getter or an inherited one. */
function own(obj: unknown, name: string): unknown {
  if (typeof obj !== "object" || obj === null) return undefined;
  const d = Object.getOwnPropertyDescriptor(obj, name);
  return d !== undefined && "value" in d ? d.value : undefined;
}

const DEFAULT_TIME_LIMIT_MS = 30_000;
const MAX_TIME_LIMIT_MS = 300_000;

interface ReadOptions {
  baseUrl: string;
  mappings: readonly unknown[] | undefined;
  fields: ReadonlySet<string> | undefined;
  terms: ReadonlySet<string> | undefined;
  timeLimitMs: number;
}

function readOptions(options: unknown): Validated<ReadOptions> {
  const bad = (): Validated<never> =>
    refused([], "invalid_options", "Give { baseUrl, mappings?, fields?, terms?, timeLimitMs? }.");
  if (typeof options !== "object" || options === null) return bad();
  for (const key of Object.keys(options)) {
    if (!["baseUrl", "mappings", "fields", "terms", "timeLimitMs"].includes(key)) return bad();
  }
  const baseUrl = own(options, "baseUrl");
  const mappings = own(options, "mappings");
  if (typeof baseUrl !== "string") return bad();
  if (Object.hasOwn(options, "mappings") && !Array.isArray(mappings)) return bad();
  const mappingList = Array.isArray(mappings) ? (mappings as readonly unknown[]) : undefined;
  const limit = own(options, "timeLimitMs");
  if (Object.hasOwn(options, "timeLimitMs")) {
    if (
      typeof limit !== "number" ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > MAX_TIME_LIMIT_MS
    ) {
      return refused(
        ["timeLimitMs"],
        "invalid_time_limit",
        `timeLimitMs must be a whole number of milliseconds from 1 to ${String(MAX_TIME_LIMIT_MS)}.`,
      );
    }
  }
  const timeLimitMs = typeof limit === "number" ? limit : DEFAULT_TIME_LIMIT_MS;
  let fields: ReadonlySet<string> | undefined;
  if (Object.hasOwn(options, "fields")) {
    const fieldList = own(options, "fields");
    if (fieldList === undefined) return bad();
    if (!Array.isArray(fieldList) || fieldList.length > 200 || !fieldList.every(isFieldKey)) {
      return refused(["fields"], "invalid_fields", "fields must be a list of field keys.");
    }
    fields = new Set<string>(fieldList);
  }
  let terms: ReadonlySet<string> | undefined;
  if (Object.hasOwn(options, "terms")) {
    const termList = own(options, "terms");
    if (
      !Array.isArray(termList) ||
      termList.length > 50 ||
      !termList.every((t) => typeof t === "string" && /^[a-zA-Z]{1,40}$/.test(t))
    ) {
      return refused(["terms"], "invalid_terms", "terms must be a list of Dublin Core terms.");
    }
    terms = new Set<string>(termList as string[]);
  }
  return { ok: true, value: { baseUrl, mappings: mappingList, fields, terms, timeLimitMs } };
}

interface Tally {
  /** The counted records that show it, by their place in the count. */
  readonly records: Set<number>;
  /** How many counted records show each `label\0uri`. */
  shown: Map<string, number>;
}

/**
 * How many of the records public on `siteId` show each controlled term in
 * their public output (see the module header). `db` is the server's staff
 * connection (it reads the records table), never the public reader's.
 * Refused with `not_available` alone for an organization or site ID that
 * isn't one, as `readPublicRecord` is; a site that isn't the organization's
 * has no public records, so its counts are empty.
 */
export async function publicTermCounts(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  options: PublicTermCountOptions,
): Promise<Validated<PublicTermCounts>> {
  const result = await publicTermCountsForStaff(db, organizationId, siteId, options);
  return result.ok ? { ok: true, value: result.value.counts } : result;
}

/** The counts, and for staff only: how many public records were left out, by reason. */
export interface PublicTermCountsForStaff {
  /** What a public site may show (no ID, no count of records held back). */
  readonly counts: PublicTermCounts;
  /**
   * Staff only (S-038): how many records public on the site were left out
   * because their public output was refused, by each refusal's issue code
   * (a record refused for two reasons counts under both). Never shown to
   * the public.
   */
  readonly leftOut: Readonly<Record<string, number>>;
  /** Staff only: how many records were left out in all. */
  readonly recordsLeftOut: number;
  /**
   * Staff only (S-041): each counted record's ID and a SHA-256 of its
   * oai_dc record, for the stored OAI-PMH datestamps. Never shown.
   */
  readonly fingerprints: ReadonlyMap<string, string>;
  /**
   * Staff only (S-440d, D-564): each counted record's ID and a SHA-256 of
   * its public output (what its public page draws of its fields), for the
   * sitemap's last-changed days. Never shown.
   */
  readonly pagePrints: ReadonlyMap<string, string>;
  /**
   * What each counted record puts in the public search index (T-080d2,
   * D-153; facets T-080d3, D-155): from its public Dublin Core only (never a
   * staff-only field), through `publicSearchDocument`.
   */
  readonly searchDocuments: ReadonlyMap<string, PublicSearchDocument>;
}

/** As `publicTermCounts`, with the staff-only count of records left out and why. */
export async function publicTermCountsForStaff(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  options: PublicTermCountOptions,
  control: StaffCountControl = {},
): Promise<Validated<PublicTermCountsForStaff>> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) {
    return refused([], "not_available", "This record is not available.");
  }
  const read = readOptions(options);
  if (!read.ok) return read;
  try {
    return await countIn(db, organizationId, siteId, read.value, control.shouldStop);
  } catch (error) {
    // The statement timeout cancelled a read (57014): the same refusal as the deadline.
    if ((error as { code?: unknown } | null)?.code === QUERY_CANCELED) return tooSlow();
    throw error;
  }
}

const QUERY_CANCELED = "57014";

function tooSlow(): Validated<never> {
  return refused([], "too_slow", "Counting the records public on this site took too long.");
}

async function countIn(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  { baseUrl, mappings, fields, terms, timeLimitMs }: ReadOptions,
  shouldStop: (() => boolean) | undefined,
): Promise<Validated<PublicTermCountsForStaff>> {
  const deadline = Date.now() + timeLimitMs;
  return db.transaction(async (tx) => {
    // One snapshot for every read below, and nothing written.
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    const remaining = async (): Promise<boolean> => {
      const left = deadline - Date.now();
      if (left < 1) return false;
      // Each statement may take only what is left, so the limit is a ceiling.
      await tx.execute(
        sql`SELECT pg_catalog.set_config('statement_timeout', ${String(left)}, true)`,
      );
      return true;
    };
    if (!(await remaining())) return tooSlow();
    const rows = await tx.rows<{ id: string }>(sql`
      SELECT r.id::text AS id FROM public.records r
      WHERE r.organization_id = ${organizationId}::uuid
        AND public.record_public_on_site(r, ${siteId}::uuid)
      ORDER BY r.id
      LIMIT ${MAX_PUBLIC_COUNT_RECORDS + 1}`);
    if (rows.length > MAX_PUBLIC_COUNT_RECORDS) {
      return refused(
        [],
        "too_many_records",
        `More than ${String(MAX_PUBLIC_COUNT_RECORDS)} records are public on this site, so they can't be counted here.`,
      );
    }
    const ids: RecordId[] = [];
    for (const row of rows) {
      if (!isRecordId(row.id)) return refused([], "unreadable_record", CANT_COUNT);
      ids.push(row.id);
    }
    const tallies = new Map<string, Tally>();
    let counted = 0;
    let leftOutRecords = 0;
    const fingerprints = new Map<string, string>();
    const pagePrints = new Map<string, string>();
    const searchDocuments = new Map<string, PublicSearchDocument>();
    const shownDublinCore = new Map<string, Readonly<Record<string, readonly string[]>>>();
    const translated = new Map<string, PublicOutput["translations"]>();
    const sortKeys = new Map<string, Readonly<Record<string, number>>>();
    const linked = new Map<string, readonly string[]>();
    const leftOut = new Map<string, number>();
    for (const id of ids) {
      if (shouldStop?.() === true) return refused([], "stopped", "The count was stopped.");
      if (!(await remaining())) return tooSlow();
      const one = await publicRecordIn(tx, organizationId, siteId, id, baseUrl, mappings);
      // What the public output refuses shows nothing, so it counts for nothing.
      if (!one.ok) {
        leftOutRecords += 1;
        for (const code of new Set(one.issues.map((i) => i.code))) {
          leftOut.set(code, (leftOut.get(code) ?? 0) + 1);
        }
        continue;
      }
      counted += 1;
      const { view, template, mapping, output } = one.value;
      fingerprints.set(id, createHash("sha256").update(output.oaiDcXml, "utf8").digest("hex"));
      // What its public page draws (the output, with the fields the site
      // hides already left out: never the whole public view, which holds
      // them, review of S-440d): its Dublin Core, JSON-LD, oai_dc (linked
      // records' titles, vocabulary labels) and a book's place.
      pagePrints.set(
        id,
        createHash("sha256")
          .update(
            JSON.stringify([
              output.dublinCore,
              output.jsonLdText,
              output.oaiDcXml,
              output.bookPlace ?? null,
              // A holding institution's details (S-492), only when it has
              // them, so other records' prints stay as they were.
              ...(output.institution === undefined ? [] : [output.institution]),
              // When a place stood (T-212), only when it says.
              ...(output.placeHistory === undefined ? [] : [output.placeHistory]),
              // A dictionary entry's parts (T-175b), only when it has them.
              ...(output.dictionaryEntry === undefined ? [] : [output.dictionaryEntry]),
              // Its values in other languages (S-468), only when it has them.
              ...(output.translations === undefined ? [] : [output.translations]),
            ]),
            "utf8",
          )
          .digest("hex"),
      );
      // Only what the public output shows (T-080d2, T-080d3): its Dublin Core.
      shownDublinCore.set(id, output.dublinCore);
      if (output.translations !== undefined) translated.set(id, output.translations);
      linked.set(id, linkedRecords(output, baseUrl, id));
      const mapped = validateDublinCoreMapping(mapping, template);
      if (!mapped.ok) continue;
      // S-214: the sortable fields' keys, from what this site's output shows.
      const sorts = fieldSortKeys(
        template,
        new Set(mapped.value.entries.map((e) => e.field)),
        view.entries,
      );
      if (sorts !== undefined) sortKeys.set(id, sorts);
      const shownFields = new Set(
        mapped.value.entries
          .filter((e) => terms === undefined || terms.has(e.term))
          .map((e) => e.field),
      );
      const termFields = new Set(
        template.fields.filter((f) => f.kind === "controlled_term").map((f) => f.key),
      );
      const seen = new Map<string, ShownTerm>();
      for (const entry of view.entries) {
        if (!termFields.has(entry.key) || !shownFields.has(entry.key)) continue;
        if (fields !== undefined && !fields.has(entry.key)) continue;
        for (const term of termsOf(entry.value)) {
          const key = keyOf(term);
          if (!seen.has(key)) seen.set(key, term);
        }
      }
      // Plain text the asked-for terms show (S-2890), as the search index keeps it.
      if (terms !== undefined && fields === undefined) {
        const labels = new Set([...seen.values()].map((t) => t.label));
        const shown: Readonly<Record<string, readonly string[] | undefined>> = output.dublinCore;
        for (const label of [...terms].flatMap((t) => shown[t] ?? [])) {
          if (labels.has(label) || !isFacetValue(label)) continue;
          labels.add(label);
          seen.set(keyOf({ label }), { label });
        }
      }
      for (const [key, term] of seen) {
        let tally = tallies.get(key);
        if (tally === undefined) {
          tally = { records: new Set(), shown: new Map() };
          tallies.set(key, tally);
        }
        tally.records.add(counted);
        const shown = `${term.label}\u0000${term.uri ?? ""}`;
        tally.shown.set(shown, (tally.shown.get(shown) ?? 0) + 1);
      }
    }
    // Which shown records the site has a picture of (S-203's "has image"):
    // a published asset's own image file, or a scan's for the item it
    // represents, as the public reader's file list gives them: found clean,
    // or stored with no scanner (never pending, failed or infected). Same snapshot.
    if (!(await remaining())) return tooSlow();
    const shownIds = [...shownDublinCore.keys()];
    const pictured = new Set<string>();
    for (const row of await tx.rows<{ id: string; represents: string | null }>(sql`
      SELECT a.id::text AS id, a.represents_id::text AS represents
      FROM public.records a
      WHERE a.organization_id = ${organizationId}::uuid AND a.kind = 'digital_asset'
        AND a.id = ANY (${shownIds}::uuid[])
        AND EXISTS (
          SELECT 1 FROM pg_catalog.jsonb_array_elements(
            public.public_record_files(${organizationId}::uuid, ${siteId}::uuid, a.id)) AS f
          WHERE f->>'mediaType' LIKE 'image/%'
            -- Found clean, or never scanned (no scanner): never pending,
            -- failed, infected or released and not found clean since.
            AND (f->>'scanState' = 'clean'
                 OR (f->>'scanState' IS NULL
                     AND NOT coalesce((f->>'released')::boolean, false))))`)) {
      pictured.add(row.id);
      if (row.represents !== null) pictured.add(row.represents);
    }
    // The text of pages staff marked public, of the files the site serves
    // (T-117e, D-402): through 0435's public_page_texts, the public
    // reader's own rule, for a shown asset and the item it represents. Same
    // snapshot.
    if (!(await remaining())) return tooSlow();
    const pageTexts = new Map<string, string[]>();
    const addText = (id: string, text: string): void => {
      if (!shownDublinCore.has(id) || text === "") return;
      const list = pageTexts.get(id) ?? [];
      list.push(text);
      pageTexts.set(id, list);
    };
    for (const row of await tx.rows<{ id: string; represents: string | null; text: string }>(sql`
      SELECT a.id::text AS id, a.represents_id::text AS represents,
             string_agg(p.text, E'\n' ORDER BY p.n) AS text
      FROM public.records a
      CROSS JOIN LATERAL public.public_page_texts(${organizationId}::uuid, ${siteId}::uuid, a.id,
        ${MAX_PUBLIC_PAGE_TEXT}::integer) WITH ORDINALITY AS p(file_id, page, text, machine, n)
      WHERE a.organization_id = ${organizationId}::uuid AND a.kind = 'digital_asset'
        AND a.id = ANY (${shownIds}::uuid[])
      GROUP BY a.id, a.represents_id`)) {
      addText(row.id, row.text);
      if (row.represents !== null) addText(row.represents, row.text);
    }
    // The units above each shown record (S-433): its parent, theirs and so
    // on, nearest first. Only those the site shows lend their (public)
    // title to its collections, so a draft or staff-only unit is never
    // named. Same snapshot.
    if (!(await remaining())) return tooSlow();
    const ancestors = new Map<string, string[]>();
    for (const row of await tx.rows<{ id: string; ancestor: string }>(sql`
      WITH RECURSIVE up(id, ancestor, depth) AS (
        SELECT r.id, r.parent_id, 1
        FROM public.records r
        WHERE r.organization_id = ${organizationId}::uuid AND r.id = ANY (${shownIds}::uuid[])
          AND r.parent_id IS NOT NULL
        UNION ALL
        SELECT up.id, p.parent_id, up.depth + 1
        FROM up
        JOIN public.records p
          ON p.organization_id = ${organizationId}::uuid AND p.id = up.ancestor
        WHERE p.parent_id IS NOT NULL AND up.depth < ${MAX_ANCESTOR_DEPTH}::integer
      )
      SELECT id::text AS id, ancestor::text AS ancestor FROM up ORDER BY id, depth`)) {
      const title = shownDublinCore.get(row.ancestor)?.title?.[0];
      if (title === undefined) continue;
      const list = ancestors.get(row.id) ?? [];
      list.push(title);
      ancestors.set(row.id, list);
    }
    // The shown records that are places: what a place is part of is a larger
    // place, never a collection to search in (T-210a). Same snapshot.
    const places = new Set(
      (
        await tx.rows<{ id: string }>(sql`
          SELECT r.id::text AS id FROM public.records r
          WHERE r.organization_id = ${organizationId}::uuid AND r.kind = 'place'
            AND r.id = ANY (${shownIds}::uuid[])`)
      ).map((r) => r.id),
    );
    for (const [id, dublinCore] of shownDublinCore) {
      // Only what the public output shows (T-080d2, T-080d3): its Dublin
      // Core, and the page text staff published (T-117e).
      const sortFields = sortKeys.get(id);
      const pageText = pageTexts.get(id)?.join("\n").slice(0, MAX_PUBLIC_PAGE_TEXT);
      const above = ancestors.get(id);
      searchDocuments.set(
        id,
        publicSearchDocument(dublinCore, {
          hasImage: pictured.has(id),
          ...(sortFields === undefined ? {} : { sortFields }),
          ...(pageText === undefined ? {} : { pageText }),
          ...(above === undefined ? {} : { ancestors: above }),
          ...(places.has(id) ? { place: true } : {}),
          translations: translated.get(id),
          names: linked.get(id) ?? [],
        }),
      );
    }
    mergeWritten(tallies);
    const counts = [...tallies.values()].map((t) => {
      const [label = "", uri = ""] = mostShown(t.shown).split("\u0000");
      return Object.freeze({ label, ...(uri === "" ? {} : { uri }), records: t.records.size });
    });
    counts.sort(
      (a, b) =>
        b.records - a.records || compare(a.label, b.label) || compare(a.uri ?? "", b.uri ?? ""),
    );
    return {
      ok: true as const,
      value: Object.freeze({
        counts: Object.freeze({ counts: Object.freeze(counts), recordsCounted: counted }),
        leftOut: Object.freeze(Object.fromEntries([...leftOut].sort(([a], [b]) => compare(a, b)))),
        recordsLeftOut: leftOutRecords,
        fingerprints,
        pagePrints,
        searchDocuments,
      }),
    };
  });
}

const CANT_COUNT = "The records public on this site can't be read for counting.";
function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** A term with no URI, written like exactly one term that has one, is counted with it (S-2890). */
function mergeWritten(tallies: Map<string, Tally>): void {
  const written = new Map<string, Set<string>>();
  for (const [key, { shown }] of tallies) {
    for (const [label = "", uri = ""] of [...shown.keys()].map((s) => s.split("\u0000"))) {
      if (uri !== "") written.set(label, (written.get(label) ?? new Set()).add(key));
    }
  }
  for (const [label, keys] of written) {
    const [into] = keys;
    const alone = tallies.get(keyOf({ label }));
    const tally = into === undefined ? undefined : tallies.get(into);
    if (keys.size !== 1 || alone === undefined || tally === undefined) continue;
    for (const record of alone.records) tally.records.add(record);
    tallies.delete(keyOf({ label }));
  }
}

/** The `label\0uri` most records show; ties to the lowest in code unit order. */
function mostShown(shown: ReadonlyMap<string, number>): string {
  let best = "";
  let most = -1;
  for (const [text, n] of shown) {
    if (n > most || (n === most && compare(text, best) < 0)) {
      best = text;
      most = n;
    }
  }
  return best;
}

/** A term as public output shows it: its label, and its URI if it has one. */
interface ShownTerm {
  readonly label: string;
  readonly uri?: string;
}

/**
 * The terms a shown value holds, as public output shows them (label and URI,
 * D-016): one term, or each term of a list. A value with no label shows no
 * term. The vocabulary is never read: public output doesn't show it.
 */
function termsOf(value: FieldValue): ShownTerm[] {
  const items: readonly unknown[] = Array.isArray(value) ? value : [value];
  const out: ShownTerm[] = [];
  for (const item of items) {
    const label = own(item, "label");
    const uri = own(item, "uri");
    if (typeof label !== "string" || label === "") continue;
    out.push(typeof uri === "string" && uri !== "" ? { label, uri } : { label });
  }
  return out;
}

/**
 * Which term a shown term is, by what the public sees: its URI as
 * `termUriKey` compares URIs (so http and https copies of one address are
 * one term), or its exact label when it has no URI.
 */
function keyOf(term: ShownTerm): string {
  if (term.uri === undefined) return `label\u0000${term.label}`;
  let key: string;
  try {
    key = termUriKey(term.uri);
  } catch {
    key = term.uri;
  }
  return `uri\u0000${key}`;
}

/**
 * A marker that changes whenever something a site's public output reads may
 * have changed in the organization (S-038): a record's version (every edit,
 * publish and withdraw writes one), its identifiers (saved without a new
 * version), vocabulary terms (a label shown in stored values' place), a stored mapping, a template version, an identifier type.
 * Compared, never shown. Counts and versions catch every insert and delete;
 * the row versions (`xmin`) catch every update, whatever its `now()` (a
 * transaction's start, so a timestamp can go backwards). Its cost grows with
 * the organization's rows in those tables (one index-only or sequential pass
 * each, a minute apart).
 */
export async function publicOutputMarker(
  db: Database,
  organizationId: OrganizationId,
  timeLimitMs = 30_000,
): Promise<string> {
  if (!isOrganizationId(organizationId)) throw new TypeError("not an organization ID");
  if (!Number.isInteger(timeLimitMs) || timeLimitMs < 1 || timeLimitMs > MAX_TIME_LIMIT_MS) {
    throw new RangeError("timeLimitMs out of range");
  }
  const org = organizationId;
  // A time limit of its own, so a lock (a migration) or a large organization
  // can't hold the caller up: past it the query is cancelled and throws.
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true),
                 pg_catalog.set_config('lock_timeout', ${String(timeLimitMs)}, true)`,
    );
    return markerIn(tx, org);
  });
}

async function markerIn(tx: Queryable, org: OrganizationId): Promise<string> {
  const [row] = await tx.rows<{ marker: string }>(sql`
    SELECT concat_ws('|',
      (SELECT count(*)::text || ':' || coalesce(max(recorded_at)::text, '')
         FROM public.record_versions WHERE organization_id = ${org}::uuid),
      (SELECT count(*)::text || ':' || coalesce(sum(version), 0)::text
         FROM public.dublin_core_mappings WHERE organization_id = ${org}::uuid),
      (SELECT count(*)::text FROM public.template_versions WHERE organization_id = ${org}::uuid),
      (SELECT count(*)::text || ':' || coalesce(sum(xmin::text::numeric), 0)::text
         FROM public.identifier_types WHERE organization_id = ${org}::uuid),
      (SELECT count(*)::text || ':' || coalesce(sum(xmin::text::numeric), 0)::text
         FROM public.record_identifiers WHERE organization_id = ${org}::uuid),
      (SELECT count(*)::text || ':' || coalesce(sum(xmin::text::numeric), 0)::text
         FROM public.former_identifiers WHERE organization_id = ${org}::uuid),
      (SELECT count(*)::text || ':' || coalesce(sum(xmin::text::numeric), 0)::text
         FROM public.terms WHERE organization_id = ${org}::uuid),
      -- T-122 (D-288): which other sites a record shows on.
      (SELECT count(*)::text || ':' || coalesce(sum(xmin::text::numeric), 0)::text
         FROM public.record_site_showings WHERE organization_id = ${org}::uuid),
      -- T-132a (D-391): assets whose files are hidden from the public.
      (SELECT count(*)::text || ':' || coalesce(sum(xmin::text::numeric), 0)::text
         FROM public.hidden_assets WHERE organization_id = ${org}::uuid),
      -- T-117e (D-402): page text marked public (a page taken off, or read
      -- again by machine, leaves the public search at the next pass), and
      -- the scans and holds that decide which files' text may show.
      (SELECT count(*)::text || ':' || coalesce(sum(xmin::text::numeric), 0)::text
         FROM public.file_texts WHERE organization_id = ${org}::uuid AND public),
      (SELECT count(*)::text || ':' || coalesce(sum(xmin::text::numeric), 0)::text
         FROM public.file_scans WHERE organization_id = ${org}::uuid),
      (SELECT count(*)::text || ':' || coalesce(sum(xmin::text::numeric), 0)::text
         FROM public.stored_file_holds WHERE organization_id = ${org}::uuid),
      -- T-172b (D-506): cultural protocols, the records under them and,
      -- while one has a time of year, the organization's day (a season
      -- starting or ending changes what is public with no row changed).
      (SELECT count(*)::text || ':' || coalesce(sum(xmin::text::numeric), 0)::text
         FROM public.record_protocols WHERE organization_id = ${org}::uuid),
      (SELECT count(*)::text || ':' || coalesce(sum(xmin::text::numeric), 0)::text
         FROM public.cultural_protocols WHERE organization_id = ${org}::uuid),
      (SELECT to_char(now() AT TIME ZONE o.time_zone, 'MM-DD')
         FROM public.organizations o
         WHERE o.id = ${org}::uuid
           AND EXISTS (SELECT 1 FROM public.cultural_protocols c
                       WHERE c.organization_id = o.id AND c.season_from IS NOT NULL)),
      -- S-1762: TK and BC Labels (in the rights every public form gives), the
      -- NAGPRA marks (one taken off shows the record again) and the fields a
      -- site hides, none of which writes a version of the record.
      (SELECT count(*)::text || ':' || coalesce(sum(xmin::text::numeric), 0)::text
         FROM public.record_cultural_labels WHERE organization_id = ${org}::uuid),
      (SELECT count(*)::text || ':' || coalesce(sum(xmin::text::numeric), 0)::text
         FROM public.record_nagpra_marks WHERE organization_id = ${org}::uuid),
      (SELECT count(*)::text || ':' || coalesce(sum(xmin::text::numeric), 0)::text
         FROM public.site_field_displays WHERE organization_id = ${org}::uuid)
    ) AS marker`);
  return row?.marker ?? "";
}

/** Numbers are kept to a thousandth: at most 10^12 either way, so 10^15, inside a safe integer. */
const NUMBER_SCALE = 1000;

/**
 * One value's sort key (a safe integer), or null when it has none (T-192c,
 * D-377): a date's EDTF key; a number to a thousandth; a measurement's
 * largest size in millimetres, grams or millilitres to a thousandth (so 8
 * in. and 20 cm compare; lengths, weights and volumes share one order, so
 * a template should hold one quantity per field); a duration in seconds.
 */
function sortKeyOf(kind: string, value: unknown): number | null {
  let key: number | null = null;
  if (kind === "date") {
    const parsed = parseEdtf(value);
    key = parsed.ok ? parsed.value.sortKey : null;
  } else if (kind === "number") {
    key =
      typeof value === "number" && Number.isFinite(value) ? Math.round(value * NUMBER_SCALE) : null;
  } else if (kind === "measurement") {
    const base = measurementInBaseUnits(value);
    key = base === undefined ? null : Math.round(Math.max(...base.values) * NUMBER_SCALE);
  } else if (kind === "duration") {
    const parts = durationParts(value);
    key = parts === undefined ? null : parts.h * 3600 + parts.m * 60 + parts.s;
  }
  return key !== null && Number.isSafeInteger(key) ? key : null;
}

/**
 * A record's sort keys for its template's sortable fields (S-214, D-304):
 * for each public `date`, `number`, `measurement` or `duration` field marked `sortable` that the site's Dublin Core
 * mapping shows (`shown`: after the site's hidden fields, T-082b), the EDTF
 * sort key of its earliest value in the record's public view. A field with
 * no readable date puts nothing. Undefined when there are none.
 */
export function fieldSortKeys(
  template: FieldTemplate,
  shown: ReadonlySet<string>,
  entries: readonly { readonly key: string; readonly value: FieldValue }[],
): Readonly<Record<string, number>> | undefined {
  const kindOf = new Map(
    template.fields
      .filter(
        (f) =>
          f.sortable === true &&
          f.visibility === "public" &&
          SORTABLE_FIELD_KINDS.includes(f.kind) &&
          shown.has(f.key),
      )
      .map((f) => [f.key, f.kind] as const),
  );
  if (kindOf.size === 0) return undefined;
  const keys: Record<string, number> = {};
  let count = 0;
  for (const entry of entries) {
    const kind = kindOf.get(entry.key);
    if (kind === undefined || count >= MAX_SORT_FIELDS) continue;
    const values: readonly unknown[] = Array.isArray(entry.value) ? entry.value : [entry.value];
    let least: number | undefined;
    for (const value of values) {
      const key = sortKeyOf(kind, value);
      if (key !== null && Number.isSafeInteger(key) && (least === undefined || key < least)) {
        least = key;
      }
    }
    if (least === undefined) continue;
    if (!Object.hasOwn(keys, entry.key)) count += 1;
    const before = Object.hasOwn(keys, entry.key) ? keys[entry.key] : undefined;
    keys[entry.key] = before === undefined ? least : Math.min(before, least);
  }
  return count === 0 ? undefined : Object.freeze(keys);
}

/**
 * A public site's last good Subjects counts as the background pass keeps
 * them in the database (S-447, D-560), so one-request mode, where each
 * request is a process of its own, can serve them. Times are milliseconds
 * since the epoch.
 */
export interface StoredPublicSubjects {
  readonly counts: readonly PublicTermCount[];
  readonly recordsCounted: number;
  readonly recordsLeftOut: number;
  readonly leftOut: Readonly<Record<string, number>>;
  /** Since when the counts have been the same (ISO, to the second). */
  readonly asOf: string;
  /** When they were counted. */
  readonly countedAt: number;
  /** The marker of public output they were made at (`publicOutputMarker`). */
  readonly marker: string;
  /** When the pass last read the marker. */
  readonly checkedAt: number;
  /** When it first saw a change the counts don't reflect; null: none seen. */
  readonly changedSince: number | null;
}

const MAX_STORED_MARKER = 4000;

/** Replaces a site's stored Subjects counts (S-447): one row per site. */
export async function storePublicSubjects(
  db: Database,
  organizationId: string,
  siteId: string,
  stored: StoredPublicSubjects,
): Promise<void> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) {
    throw new TypeError("not an organization or site ID");
  }
  const times = [stored.countedAt, stored.checkedAt, stored.changedSince ?? 0];
  if (
    times.some((t) => !Number.isSafeInteger(t) || t < 0) ||
    !Number.isSafeInteger(stored.recordsCounted) ||
    stored.recordsCounted < 0 ||
    !Number.isSafeInteger(stored.recordsLeftOut) ||
    stored.recordsLeftOut < 0 ||
    stored.marker.length > MAX_STORED_MARKER ||
    Number.isNaN(Date.parse(stored.asOf))
  ) {
    throw new RangeError("stored Subjects counts out of range");
  }
  const at = (ms: number): string => new Date(ms).toISOString();
  await db.transaction(async (tx) => {
    // Bounded, so a migration's lock can't hang the pass.
    await tx.execute(
      sql`SELECT pg_catalog.set_config('lock_timeout', '30000', true),
                 pg_catalog.set_config('statement_timeout', '30000', true)`,
    );
    await tx.execute(sql`
      INSERT INTO public.public_subject_counts AS c
        (organization_id, site_id, counts, records_counted, records_left_out, left_out,
         as_of, counted_at, marker, checked_at, changed_since)
      VALUES (${organizationId}::uuid, ${siteId}::uuid, ${JSON.stringify(stored.counts)}::jsonb,
              ${stored.recordsCounted}, ${stored.recordsLeftOut},
              ${JSON.stringify(stored.leftOut)}::jsonb, ${stored.asOf}::timestamptz,
              ${at(stored.countedAt)}::timestamptz, ${stored.marker},
              ${at(stored.checkedAt)}::timestamptz,
              ${stored.changedSince === null ? null : at(stored.changedSince)}::timestamptz)
      ON CONFLICT (organization_id, site_id) DO UPDATE SET
        counts = excluded.counts,
        records_counted = excluded.records_counted,
        records_left_out = excluded.records_left_out,
        left_out = excluded.left_out,
        as_of = excluded.as_of,
        counted_at = excluded.counted_at,
        marker = excluded.marker,
        checked_at = excluded.checked_at,
        changed_since = excluded.changed_since`);
  });
}

/** A site's stored Subjects counts (S-447), or undefined when none were stored. */
export async function readStoredPublicSubjects(
  db: Database,
  organizationId: string,
  siteId: string,
): Promise<StoredPublicSubjects | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) {
    throw new TypeError("not an organization or site ID");
  }
  const [row] = await db.rows<{
    counts: unknown;
    records_counted: number;
    records_left_out: number;
    left_out: unknown;
    as_of: string;
    counted_at: string;
    marker: string;
    checked_at: string;
    changed_since: string | null;
  }>(sql`
    SELECT counts, records_counted, records_left_out, left_out,
           to_char(as_of AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS as_of,
           (extract(epoch FROM counted_at) * 1000)::bigint::text AS counted_at,
           marker,
           (extract(epoch FROM checked_at) * 1000)::bigint::text AS checked_at,
           (extract(epoch FROM changed_since) * 1000)::bigint::text AS changed_since
      FROM public.public_subject_counts
     WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
  if (row === undefined) return undefined;
  const counts: PublicTermCount[] = [];
  if (Array.isArray(row.counts)) {
    for (const c of row.counts as unknown[]) {
      if (typeof c !== "object" || c === null) continue;
      const { label, uri, records } = c as Record<string, unknown>;
      if (typeof label !== "string" || typeof records !== "number") continue;
      counts.push(typeof uri === "string" ? { label, uri, records } : { label, records });
    }
  }
  const leftOut: Record<string, number> = {};
  if (typeof row.left_out === "object" && row.left_out !== null) {
    for (const [code, n] of Object.entries(row.left_out as Record<string, unknown>)) {
      if (typeof n === "number") leftOut[code] = n;
    }
  }
  return {
    counts,
    recordsCounted: row.records_counted,
    recordsLeftOut: row.records_left_out,
    leftOut,
    asOf: row.as_of,
    countedAt: Number(row.counted_at),
    marker: row.marker,
    checkedAt: Number(row.checked_at),
    changedSince: row.changed_since === null ? null : Number(row.changed_since),
  };
}
