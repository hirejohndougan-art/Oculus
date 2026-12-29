/**
 * The Data Cleaning screen's reads (roadmap T-138e1, D-298): Library of
 * Congress terms typed without their id.loc.gov address, and links whose
 * label differs from the linked record's name, on the sites a person sees.
 *
 * ===========================================================================
 * STAFF ONLY: labels and titles of unpublished records. Never for a public
 * site.
 * ===========================================================================
 *
 * Both are read in SQL from records' own fields, with core's rules:
 *
 * - **Terms without a URI** (core's `findLcTermsWithoutUri`, T-009a): every
 *   value, or list entry, that is an object with a string `label`, a
 *   `vocabulary` of `lcsh`, `lcnaf` or `lcgft`, and no `uri`, grouped by
 *   vocabulary and exact label, with how many times and on how many records
 *   it is used. A place value has no `vocabulary`, so it is never one.
 * - **Link labels that differ** (core's `findStaleLinkLabels`, D-055): every
 *   value, or list entry, with a string `recordId` naming another record on
 *   those sites whose title differs from the label after Unicode NFC,
 *   trimming and collapsing spaces (case counts). A link to a record the
 *   person can't see here is never listed, so no title of one is shown.
 *
 * Every query names one organization (D-019) and the sites the service
 * passes (D-074, D-079), and both records of a stale link (the one holding
 * it and the one it names) must be on them.
 */
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/**
 * Every character JavaScript's `\s` matches (core compares labels with it,
 * D-055), as a PostgreSQL regular expression whatever the database's locale.
 */
const SPACES =
  "[[:space:]\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+";

/** The most groups or links one page returns. */
export const MAX_CLEANING_PAGE = 100;
/** The deepest page. */
export const MAX_CLEANING_OFFSET = 10_000;

export type CleaningSites = "all" | readonly SiteId[];

export interface TermWithoutUriRow {
  readonly vocabulary: "lcsh" | "lcnaf" | "lcgft";
  readonly label: string;
  /** How many values hold it. */
  readonly uses: number;
  /** On how many records. */
  readonly records: number;
  /** The first record using it, by title, to open. */
  readonly sampleRecordId: RecordId;
  readonly sampleTitle: string;
}

export interface StaleLinkRow {
  readonly recordId: RecordId;
  readonly title: string;
  readonly field: string;
  readonly label: string;
  readonly linkedRecordId: RecordId;
  readonly linkedTitle: string;
}

export interface CleaningPage<T> {
  readonly entries: readonly T[];
  /** Present when there are more: the offset of the next page. */
  readonly next?: number;
  /** How many there are in all (groups for terms, links for labels); 0 on a page past the end. */
  readonly total: number;
}

const LC_TERMS =
  'lax $.*[*] ? (@.label.type() == "string" && !exists(@.uri) && (@.vocabulary == "lcsh" || @.vocabulary == "lcnaf" || @.vocabulary == "lcgft"))';

function check(
  organizationId: OrganizationId,
  sites: CleaningSites,
  page: { readonly offset: number; readonly limit: number },
): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (sites !== "all" && (!Array.isArray(sites) || !sites.every((s) => isSiteId(s)))) {
    throw new TypeError('sites is "all" or a list of site IDs.');
  }
  if (!Number.isInteger(page.offset) || page.offset < 0 || page.offset > MAX_CLEANING_OFFSET) {
    throw new TypeError("Not an offset.");
  }
  if (!Number.isInteger(page.limit) || page.limit < 1 || page.limit > MAX_CLEANING_PAGE) {
    throw new TypeError("Not a page length.");
  }
}

/**
 * STAFF ONLY: the LCSH, LCNAF and LCGFT terms on `sites` typed without a
 * URI, grouped by vocabulary and exact label, most used first.
 */
export async function lcTermsWithoutUri(
  db: Queryable,
  organizationId: OrganizationId,
  sites: CleaningSites,
  page: { readonly offset: number; readonly limit: number },
): Promise<CleaningPage<TermWithoutUriRow>> {
  check(organizationId, sites, page);
  const all = sites === "all";
  const rows = await db.rows<{
    vocabulary: string;
    label: string;
    uses: number;
    records: number;
    sample_id: string;
    sample_title: string;
    total: number;
  }>(sql`
    WITH terms AS (
      SELECT r.id, r.title, v ->> 'vocabulary' AS vocabulary, v ->> 'label' AS label
      FROM public.records r
      CROSS JOIN LATERAL jsonb_path_query(r.fields, ${LC_TERMS}::jsonpath) AS v
      WHERE r.organization_id = ${organizationId}::uuid
        AND (${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
    ),
    groups AS (
      SELECT vocabulary, label, count(*)::integer AS uses,
             count(DISTINCT id)::integer AS records,
             (array_agg(id ORDER BY lower(title), title, id))[1] AS sample_id
      FROM terms
      GROUP BY vocabulary, label
    )
    SELECT g.vocabulary, g.label, g.uses, g.records, g.sample_id::text AS sample_id,
           r.title AS sample_title, (count(*) OVER ())::integer AS total
    FROM groups g
    JOIN public.records r ON r.organization_id = ${organizationId}::uuid AND r.id = g.sample_id
    ORDER BY g.uses DESC, array_position(ARRAY['lcsh', 'lcnaf', 'lcgft'], g.vocabulary), g.label
    OFFSET ${page.offset}::integer
    LIMIT ${page.limit + 1}::integer`);
  const entries = rows.slice(0, page.limit).map((row): TermWithoutUriRow => {
    if (
      !isRecordId(row.sample_id) ||
      (row.vocabulary !== "lcsh" && row.vocabulary !== "lcnaf" && row.vocabulary !== "lcgft")
    ) {
      throw new Error("A term row doesn't read as one.");
    }
    return Object.freeze({
      vocabulary: row.vocabulary,
      label: row.label,
      uses: row.uses,
      records: row.records,
      sampleRecordId: row.sample_id,
      sampleTitle: row.sample_title,
    });
  });
  return Object.freeze({
    entries: Object.freeze(entries),
    total: rows[0]?.total ?? 0,
    ...(rows.length > page.limit && page.offset + page.limit <= MAX_CLEANING_OFFSET
      ? { next: page.offset + page.limit }
      : {}),
  });
}

const LINK_VALUES = 'lax $.*[*] ? (@.recordId.type() == "string")';

/**
 * STAFF ONLY: links on `sites` whose label differs from the name of the
 * record they link to (also on `sites`), by the linking record's title.
 */
export async function staleLinkLabels(
  db: Queryable,
  organizationId: OrganizationId,
  sites: CleaningSites,
  page: { readonly offset: number; readonly limit: number },
): Promise<CleaningPage<StaleLinkRow>> {
  check(organizationId, sites, page);
  const all = sites === "all";
  const siteList = all ? [] : [...sites];
  const rows = await db.rows<{
    id: string;
    title: string;
    field: string;
    label: string;
    target_id: string;
    target_title: string;
    total: number;
  }>(sql`
    WITH links AS (
      SELECT r.id, r.title, f.key AS field, v.ord,
             v.value ->> 'recordId' AS target, v.value ->> 'label' AS label
      FROM public.records r
      CROSS JOIN LATERAL jsonb_each(r.fields) AS f(key, value)
      CROSS JOIN LATERAL jsonb_path_query(
        f.value, 'lax $[*] ? (@.recordId.type() == "string")'::jsonpath
      ) WITH ORDINALITY AS v(value, ord)
      WHERE r.organization_id = ${organizationId}::uuid
        AND (${all}::boolean OR r.site_id = ANY(${siteList}::uuid[]))
        AND jsonb_path_exists(r.fields, ${LINK_VALUES}::jsonpath)
    )
    SELECT l.id::text AS id, l.title, l.field, l.label, t.id::text AS target_id,
           t.title AS target_title, (count(*) OVER ())::integer AS total
    FROM links l
    JOIN public.records t
      ON t.organization_id = ${organizationId}::uuid
     AND t.id::text = l.target
     AND (${all}::boolean OR t.site_id = ANY(${siteList}::uuid[]))
    WHERE t.id <> l.id
      AND l.label IS NOT NULL
      AND btrim(regexp_replace(normalize(l.label, NFC), ${SPACES}, ' ', 'g'))
          <> btrim(regexp_replace(normalize(t.title, NFC), ${SPACES}, ' ', 'g'))
    ORDER BY lower(l.title), l.title, l.id, l.field, l.ord
    OFFSET ${page.offset}::integer
    LIMIT ${page.limit + 1}::integer`);
  const entries = rows.slice(0, page.limit).map((row): StaleLinkRow => {
    if (!isRecordId(row.id) || !isRecordId(row.target_id)) {
      throw new Error("A link row doesn't read as one.");
    }
    return Object.freeze({
      recordId: row.id,
      title: row.title,
      field: row.field,
      label: row.label,
      linkedRecordId: row.target_id,
      linkedTitle: row.target_title,
    });
  });
  return Object.freeze({
    entries: Object.freeze(entries),
    total: rows[0]?.total ?? 0,
    ...(rows.length > page.limit && page.offset + page.limit <= MAX_CLEANING_OFFSET
      ? { next: page.offset + page.limit }
      : {}),
  });
}

/** A term used in a field on the sites asked about, and how often (S-576). */
export interface UsedTermRow {
  readonly label: string;
  /** Empty when the term was kept without an address. */
  readonly uri: string;
  readonly vocabulary: string;
  readonly uses: number;
}

/** The most used terms one suggestion read returns. */
export const MAX_USED_TERMS = 30;

const TERM_FIELD = /^[a-z][a-z0-9_]{0,63}$/;
const NUMBER_TEXTS = 'lax $[*] ? (@.type() == "string" && @ like_regex "[0-9]")';
const TERM_VALUES = 'lax $[*] ? (@.label.type() == "string" && @.label != "")';

/**
 * STAFF ONLY: the terms already used in template field `field` of records on
 * `sites` (one organization), grouped by label, address and vocabulary,
 * most used first, at most `limit` (S-576's suggestions on the first-time
 * path). `words`, when given, keeps those whose label holds it, any case.
 */
export async function termsUsedInField(
  db: Queryable,
  organizationId: OrganizationId,
  sites: CleaningSites,
  field: string,
  options: { readonly words?: string; readonly limit?: number } = {},
): Promise<readonly UsedTermRow[]> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (sites !== "all" && (!Array.isArray(sites) || !sites.every((s) => isSiteId(s)))) {
    throw new TypeError('sites is "all" or a list of site IDs.');
  }
  if (!TERM_FIELD.test(field)) throw new TypeError("Not a field key.");
  const limit = options.limit ?? MAX_USED_TERMS;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_USED_TERMS) {
    throw new TypeError("Not a limit.");
  }
  const words = (options.words ?? "").normalize("NFC").trim().slice(0, 200);
  if (sites !== "all" && sites.length === 0) return Object.freeze([]);
  const all = sites === "all";
  const rows = await db.rows<{ label: string; uri: string; vocabulary: string; uses: number }>(sql`
    SELECT v ->> 'label' AS label, coalesce(v ->> 'uri', '') AS uri,
           coalesce(v ->> 'vocabulary', '') AS vocabulary, count(*)::integer AS uses
    FROM public.records r
    CROSS JOIN LATERAL jsonb_path_query(r.fields -> ${field}::text, ${TERM_VALUES}::jsonpath) AS v
    WHERE r.organization_id = ${organizationId}::uuid
      AND (${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
      AND r.fields ? ${field}::text
      AND (${words}::text = '' OR strpos(lower(v ->> 'label'), lower(${words}::text)) > 0)
    GROUP BY 1, 2, 3
    ORDER BY uses DESC, lower(v ->> 'label'), 1, 2, 3
    LIMIT ${limit}::integer`);
  return Object.freeze(
    rows
      .filter((r) => typeof r.label === "string" && r.label.trim() !== "")
      .map((r) =>
        Object.freeze({
          label: r.label.slice(0, 500),
          uri: r.uri,
          vocabulary: r.vocabulary,
          uses: r.uses,
        }),
      ),
  );
}

/**
 * STAFF ONLY: the different texts in template field `field` of records on
 * `sites` (one organization), a repeatable field's each on its own (S-3090:
 * what the next ID number is worked out from). Texts with no digit are left
 * out, and very long ones.
 */
export async function numberTextsInField(
  db: Queryable,
  organizationId: OrganizationId,
  sites: CleaningSites,
  field: string,
): Promise<readonly string[]> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (sites !== "all" && (!Array.isArray(sites) || !sites.every((s) => isSiteId(s)))) {
    throw new TypeError('sites is "all" or a list of site IDs.');
  }
  if (!TERM_FIELD.test(field)) throw new TypeError("Not a field key.");
  if (sites !== "all" && sites.length === 0) return Object.freeze([]);
  const all = sites === "all";
  const rows = await db.rows<{ text: string }>(sql`
    SELECT DISTINCT v #>> '{}' AS text
    FROM public.records r
    CROSS JOIN LATERAL jsonb_path_query(r.fields -> ${field}::text, ${NUMBER_TEXTS}::jsonpath) AS v
    WHERE r.organization_id = ${organizationId}::uuid
      AND (${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
      AND r.fields ? ${field}::text
      AND length(v #>> '{}') <= 500`);
  return Object.freeze(rows.map((r) => r.text));
}

// ---------------------------------------------------------------------------
// Names in a spreadsheet's term, place and record-link columns (T-116 part).

/** The most names one spreadsheet lookup takes. */
export const MAX_SHEET_LOOKUP_KEYS = 1000;

/** A term or place value used in a field, keyed as the spreadsheet keys names. */
export interface SheetUsedValueRow {
  /** The label with one space between words, lower case (core's `sheetMatchKey`). */
  readonly key: string;
  readonly label: string;
  /** Empty when the value was kept without an address. */
  readonly uri: string;
  /** Empty when the value names none (a local term, or a place). */
  readonly vocabulary: string;
  /** A place's record, when it links one; otherwise empty. */
  readonly recordId: string;
  readonly uses: number;
}

function sheetKeys(keys: unknown): string[] {
  if (
    !Array.isArray(keys) ||
    keys.length > MAX_SHEET_LOOKUP_KEYS ||
    !keys.every((k) => typeof k === "string" && k.length > 0 && k.length <= 500)
  ) {
    throw new TypeError("keys are up to 1,000 names of at most 500 characters.");
  }
  return [...new Set(keys as readonly string[])];
}

function checkSites(organizationId: OrganizationId, sites: CleaningSites): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (sites !== "all" && (!Array.isArray(sites) || !sites.every((s) => isSiteId(s)))) {
    throw new TypeError('sites is "all" or a list of site IDs.');
  }
}

/**
 * STAFF ONLY: the term or place values already used in template field
 * `field` of records on `sites`, whose label (spaces folded, any case) is
 * one of `keys`; grouped by label, address, vocabulary and linked record,
 * most used first. The spreadsheet import matches a cell's name to these.
 */
export async function sheetUsedValues(
  db: Queryable,
  organizationId: OrganizationId,
  sites: CleaningSites,
  field: string,
  keys: readonly string[],
): Promise<readonly SheetUsedValueRow[]> {
  checkSites(organizationId, sites);
  if (!TERM_FIELD.test(field)) throw new TypeError("Not a field key.");
  const wanted = sheetKeys(keys);
  if (wanted.length === 0 || (sites !== "all" && sites.length === 0)) return Object.freeze([]);
  const all = sites === "all";
  const rows = await db.rows<{
    key: string;
    label: string;
    uri: string;
    vocabulary: string;
    record_id: string;
    uses: number;
  }>(sql`
    SELECT lower(btrim(regexp_replace(v ->> 'label', ${SPACES}::text, ' ', 'g'))) AS key,
           v ->> 'label' AS label, coalesce(v ->> 'uri', '') AS uri,
           coalesce(v ->> 'vocabulary', '') AS vocabulary,
           coalesce(v ->> 'recordId', '') AS record_id, count(*)::integer AS uses
    FROM public.records r
    CROSS JOIN LATERAL jsonb_path_query(r.fields -> ${field}::text, ${TERM_VALUES}::jsonpath) AS v
    WHERE r.organization_id = ${organizationId}::uuid
      AND (${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
      AND r.fields ? ${field}::text
      AND lower(btrim(regexp_replace(v ->> 'label', ${SPACES}::text, ' ', 'g'))) = ANY(${wanted}::text[])
    GROUP BY 1, 2, 3, 4, 5
    ORDER BY 1, (coalesce(v ->> 'uri', '') <> '') DESC, uses DESC, 2, 3, 4, 5
    LIMIT 5000`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        key: r.key,
        label: r.label.slice(0, 500),
        uri: r.uri,
        vocabulary: r.vocabulary,
        recordId: isRecordId(r.record_id) ? r.record_id : "",
        uses: r.uses,
      }),
    ),
  );
}

/** A record a spreadsheet's name may mean, and how it answered to it. */
export interface SheetRecordRow {
  /** The name it answered to: a title key, an ID number's key or a record ID. */
  readonly key: string;
  readonly by: "title" | "identifier" | "id";
  readonly recordId: RecordId;
  readonly title: string;
  readonly kind: string;
}

/**
 * STAFF ONLY: the records on `sites` of `kinds` whose title (spaces folded,
 * any case) is one of `titleKeys`, which hold an ID number whose key is one
 * of `identifierKeys` (as staff search's identifier lookup), or whose ID is
 * one of `recordIds`. At most three per name, so the caller can tell one
 * from several.
 */
export async function sheetRecordMatches(
  db: Queryable,
  organizationId: OrganizationId,
  sites: CleaningSites,
  wanted: {
    readonly kinds: readonly string[];
    readonly titleKeys: readonly string[];
    readonly identifierKeys: readonly string[];
    readonly recordIds: readonly string[];
  },
): Promise<readonly SheetRecordRow[]> {
  checkSites(organizationId, sites);
  const titles = sheetKeys(wanted.titleKeys);
  const numbers = sheetKeys(wanted.identifierKeys);
  const ids = [...new Set(wanted.recordIds)];
  if (ids.length > MAX_SHEET_LOOKUP_KEYS || !ids.every((id) => isRecordId(id))) {
    throw new TypeError("recordIds are up to 1,000 record IDs.");
  }
  const kinds = [...new Set(wanted.kinds)];
  if (kinds.length === 0 || kinds.length > 20 || !kinds.every((k) => /^[a-z_]{1,32}$/.test(k))) {
    throw new TypeError("kinds are record kinds.");
  }
  if (sites !== "all" && sites.length === 0) return Object.freeze([]);
  if (titles.length + numbers.length + ids.length === 0) return Object.freeze([]);
  const all = sites === "all";
  const onSites = sql`(${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))`;
  const rows = await db.rows<{
    key: string;
    by: "title" | "identifier" | "id";
    id: RecordId;
    title: string;
    kind: string;
  }>(sql`
    WITH found AS (
      SELECT lower(btrim(regexp_replace(r.title, ${SPACES}::text, ' ', 'g'))) AS key,
             'title'::text AS by, r.id, r.title, r.kind
      FROM public.records r
      WHERE r.organization_id = ${organizationId}::uuid AND ${onSites}
        AND r.kind = ANY(${kinds}::text[])
        AND lower(btrim(regexp_replace(r.title, ${SPACES}::text, ' ', 'g'))) = ANY(${titles}::text[])
      UNION
      SELECT h.key, 'identifier'::text, r.id, r.title, r.kind
      FROM public.identifier_holdings h
      JOIN public.records r ON r.id = h.record_id AND r.organization_id = h.organization_id
      WHERE h.organization_id = ${organizationId}::uuid AND ${onSites}
        AND r.kind = ANY(${kinds}::text[])
        AND h.key = ANY(${numbers}::text[])
      UNION
      SELECT r.id::text, 'id'::text, r.id, r.title, r.kind
      FROM public.records r
      WHERE r.organization_id = ${organizationId}::uuid AND ${onSites}
        AND r.kind = ANY(${kinds}::text[])
        AND r.id = ANY(${ids}::uuid[])
    ), ranked AS (
      SELECT f.*, row_number() OVER (PARTITION BY f.by, f.key ORDER BY f.id) AS n FROM found f
    )
    SELECT key, by, id, title, kind FROM ranked WHERE n <= 3 ORDER BY by, key, id
    LIMIT 9000`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({ key: r.key, by: r.by, recordId: r.id, title: r.title, kind: r.kind }),
    ),
  );
}
