/**
 * Newspapers on a public site (T-118, D-444): a title's issues by year and
 * date, read from the site's public search index, never from records'
 * fields. A title is an archival unit made from the `newspaper-title`
 * template; its issues are the archival units filed directly under it made
 * from `newspaper-issue`. An issue's date is the sort key of its public
 * `issue_date` field, which the background pass writes into the index
 * (`sort_fields`, S-214) only from what the site's public output shows, so
 * nothing here reads a value the public pages wouldn't show.
 *
 * Like `listShownBooks`, these are candidates as the last pass left them: a
 * title or issue withdrawn since then still lists until the next pass, and
 * its own page (which reads the record through the public reader) is the
 * gate. Loaded with `import("@oculus/db/newspapers")` where used, never at
 * one-request start-up.
 */
import { isOrganizationId, isRecordId, isSiteId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The template a newspaper title is made from (the preset's key). */
export const NEWSPAPER_TITLE_TEMPLATE = "newspaper-title";
/** The template a newspaper issue is made from (the preset's key). */
export const NEWSPAPER_ISSUE_TEMPLATE = "newspaper-issue";
/** The issue's date field, whose sort key the index keeps. */
export const ISSUE_DATE_SORT_FIELD = "issue_date";
/** The most issues one year's page lists (a daily with several editions fits). */
export const MAX_YEAR_ISSUES = 1_000;
/** The earliest and latest years a title's page lists. */
export const MIN_ISSUE_YEAR = 1;
export const MAX_ISSUE_YEAR = 9_999;

function bad(): never {
  throw new TypeError("Not a newspaper read.");
}

/** A year of a title and how many of its issues the site shows. */
export interface IssueYear {
  readonly year: number;
  readonly issues: number;
}

/** A title's years, and its shown issues with no readable date. */
export interface IssueYears {
  readonly years: readonly IssueYear[];
  readonly undated: number;
}

/** One issue the site shows: its ID and its date's sort key (`year*10000 + month*100 + day`). */
export interface ListedIssue {
  readonly id: string;
  readonly key: number;
}

const TITLE_SHOWN = (organizationId: string, siteId: string, titleId: string) => sql`
  EXISTS (SELECT 1 FROM public.records t
          JOIN public.public_search_documents ts
            ON ts.organization_id = t.organization_id AND ts.record_id = t.id
           AND ts.site_id = ${siteId}::uuid
          WHERE t.organization_id = ${organizationId}::uuid AND t.id = ${titleId}::uuid
            AND t.kind = 'archival_unit' AND t.template_key = ${NEWSPAPER_TITLE_TEMPLATE})`;

const ISSUE_KEY = sql`(CASE WHEN jsonb_typeof(s.sort_fields -> ${ISSUE_DATE_SORT_FIELD}::text) = 'number'
  THEN (s.sort_fields ->> ${ISSUE_DATE_SORT_FIELD}::text)::numeric END)`;

const ISSUES_OF = (organizationId: string, siteId: string, titleId: string) => sql`
  FROM public.records c
  JOIN public.public_search_documents s
    ON s.organization_id = c.organization_id AND s.record_id = c.id AND s.site_id = ${siteId}::uuid
  WHERE c.organization_id = ${organizationId}::uuid AND c.parent_id = ${titleId}::uuid
    AND c.kind = 'archival_unit' AND c.template_key = ${NEWSPAPER_ISSUE_TEMPLATE}`;

function checkIds(organizationId: string, siteId: string, titleId: string): void {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(titleId)) bad();
}

/**
 * The years of newspaper title `titleId`'s issues the site shows, oldest
 * first, with how many in each, and how many have no date the index holds
 * (or one outside years 1 to 9999). `undefined` when the site doesn't show
 * the record as a newspaper title. Throws `TypeError` on malformed IDs.
 */
export async function newspaperIssueYears(
  db: Queryable,
  organizationId: string,
  siteId: string,
  titleId: string,
): Promise<IssueYears | undefined> {
  checkIds(organizationId, siteId, titleId);
  const rows = await db.rows<{ shown: boolean; year: number | null; n: string | null }>(sql`
    WITH keyed AS (
      SELECT ${ISSUE_KEY} AS k ${ISSUES_OF(organizationId, siteId, titleId)}
    ), years AS (
      SELECT CASE WHEN k >= ${MIN_ISSUE_YEAR * 10_000} AND k < ${(MAX_ISSUE_YEAR + 1) * 10_000}
                  THEN floor(k / 10000)::integer END AS year
      FROM keyed
    )
    SELECT ${TITLE_SHOWN(organizationId, siteId, titleId)} AS shown, y.year, y.n::text AS n
    FROM (SELECT year, count(*) AS n FROM years GROUP BY year) y
    RIGHT JOIN (SELECT 1) one ON true
    ORDER BY y.year NULLS LAST`);
  if (rows[0]?.shown !== true) return undefined;
  const years: IssueYear[] = [];
  let undated = 0;
  for (const row of rows) {
    if (row.n === null) continue;
    const n = Number(row.n);
    if (row.year === null) undated += n;
    else years.push(Object.freeze({ year: row.year, issues: n }));
  }
  return Object.freeze({ years: Object.freeze(years), undated });
}

/**
 * The issues of newspaper title `titleId` the site shows dated in `year`,
 * by date then ID, at most `MAX_YEAR_ISSUES`, and whether more are dated
 * that year. `undefined` when the site doesn't show the record as a
 * newspaper title. Throws `TypeError` on malformed arguments.
 */
export async function listNewspaperIssues(
  db: Queryable,
  organizationId: string,
  siteId: string,
  titleId: string,
  year: number,
): Promise<{ readonly issues: readonly ListedIssue[]; readonly more: boolean } | undefined> {
  checkIds(organizationId, siteId, titleId);
  if (!Number.isInteger(year) || year < MIN_ISSUE_YEAR || year > MAX_ISSUE_YEAR) bad();
  const shown = await db.rows<{ shown: boolean }>(
    sql`SELECT ${TITLE_SHOWN(organizationId, siteId, titleId)} AS shown`,
  );
  if (shown[0]?.shown !== true) return undefined;
  const rows = await db.rows<{ id: string; k: string }>(sql`
    SELECT x.id, x.k::text AS k FROM (
      SELECT c.id::text AS id, ${ISSUE_KEY} AS k ${ISSUES_OF(organizationId, siteId, titleId)}
    ) x
    WHERE x.k >= ${year * 10_000} AND x.k < ${(year + 1) * 10_000}
    ORDER BY x.k, x.id
    LIMIT ${MAX_YEAR_ISSUES + 1}`);
  const issues: ListedIssue[] = [];
  for (const row of rows.slice(0, MAX_YEAR_ISSUES)) {
    const key = Number(row.k);
    if (!isRecordId(row.id) || !Number.isSafeInteger(key)) continue;
    issues.push(Object.freeze({ id: row.id, key }));
  }
  return Object.freeze({ issues: Object.freeze(issues), more: rows.length > MAX_YEAR_ISSUES });
}
