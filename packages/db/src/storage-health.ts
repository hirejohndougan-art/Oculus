/**
 * The storage health screen's numbers (S-595, D-782): for each content the
 * files folder holds, how many good copies there are, its last fixity check,
 * its format's risk class, whether it is off-site and whether it was ever
 * scanned for viruses; counted for the organization, and the files behind
 * each count a page at a time. Only read: every fact is another feature's
 * (fixity D-544 and D-780, the second location D-549, off-site copies D-781,
 * formats D-543 and D-770, scans D-113). STAFF ONLY. Loaded on demand.
 *
 * **A good copy** is one not known to be wrong: the files folder's unless its
 * last check failed; the second location's when it was last found right
 * since the file was last stored (and a second location is set now); the
 * off-site one when the storage answered right for it.
 */
import { isOrganizationId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { COUNTED_RISK } from "./file-formats.js";
import { FIXITY_SPARE_DAYS } from "./file-fixity.js";
import { FIXITY_DAYS } from "./preservation-schedule.js";
import { sql, type Sql } from "./sql.js";

/** The lists behind the counts. */
export const HEALTH_LISTS = [
  "all",
  "no_good_copy",
  "one_copy",
  "failing",
  "never_checked",
  "overdue",
  "at_risk",
  "no_offsite",
  "never_scanned",
] as const;
export type HealthList = (typeof HEALTH_LISTS)[number];
export const isHealthList = (value: unknown): value is HealthList =>
  HEALTH_LISTS.some((l) => l === value);

/** Files on one page of a list. */
export const HEALTH_PAGE = 50;

const AT = (column: Sql): Sql =>
  sql`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** One row per content held, with the facts every count and list is made of. */
function facts(organizationId: OrganizationId, second: boolean): Sql {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  return sql`
    SELECT d.organization_id, d.sha256, d.byte_size, d.stored_at, d.failing AS here_failing,
           CASE WHEN x.checked_at > d.stored_at THEN x.outcome END AS here_outcome,
           CASE WHEN x.checked_at > d.stored_at THEN x.checked_at END AS here_checked_at,
           greatest(x.last_ok_at, nullif(d.stored_at, '-infinity')) AS here_ok_at,
           NOT d.failing AND d.due_at < clock_timestamp()
             - make_interval(days => ${FIXITY_SPARE_DAYS}) AS overdue,
           ${
             second
               ? sql`CASE WHEN y.checked_at > d.stored_at OR y.outcome IN ('mismatch', 'unreadable')
                      THEN y.outcome END`
               : sql`NULL::text`
           } AS second_outcome,
           o.copied_at AS offsite_at,
           ff.name AS format_name, ff.version AS format_version,
           CASE WHEN ff.sha256 IS NOT NULL THEN ${COUNTED_RISK} END AS risk,
           v.scanned_at, coalesce(v.state = 'infected', false) AS infected
    FROM public.file_fixity_due d
    LEFT JOIN public.file_fixity x
      ON x.organization_id = d.organization_id AND x.sha256 = d.sha256 AND x.location = 'primary'
    ${
      second
        ? sql`LEFT JOIN public.file_fixity y
      ON y.organization_id = d.organization_id AND y.sha256 = d.sha256 AND y.location = 'second'`
        : sql``
    }
    LEFT JOIN public.offsite_settings s ON s.organization_id = d.organization_id
    LEFT JOIN public.offsite_copies o
      ON o.organization_id = d.organization_id AND o.target_id = s.target_id
     AND o.object_key = d.organization_id::text || '/sha256/' || left(d.sha256, 2) || '/' || d.sha256
     AND o.state = 'copied'
    LEFT JOIN public.file_formats ff
      ON ff.organization_id = d.organization_id AND ff.sha256 = d.sha256
    LEFT JOIN public.file_scans v
      ON v.organization_id = d.organization_id AND v.sha256 = d.sha256
    WHERE d.organization_id = ${organizationId}::uuid AND d.location = 'primary'`;
}

/** How many good copies the row `h` has. */
const COPIES = sql`((NOT h.here_failing)::int + (coalesce(h.second_outcome, '') = 'ok')::int
  + (h.offsite_at IS NOT NULL)::int)`;

/** Which rows `h` each list holds. */
const WHICH: Readonly<Record<HealthList, Sql>> = {
  all: sql`true`,
  no_good_copy: sql`${COPIES} = 0`,
  one_copy: sql`${COPIES} = 1`,
  failing: sql`(h.here_failing OR coalesce(h.second_outcome, 'ok') <> 'ok')`,
  never_checked: sql`h.here_outcome IS NULL`,
  overdue: sql`h.overdue`,
  at_risk: sql`coalesce(h.risk, '') = 'at_risk'`,
  no_offsite: sql`h.offsite_at IS NULL`,
  never_scanned: sql`h.scanned_at IS NULL`,
};

export interface HealthCount {
  readonly files: number;
  readonly bytes: number;
}

export interface StorageHealth {
  readonly counts: Readonly<Record<HealthList, HealthCount>>;
  /** Files by how many good copies they have: none, one, two, three. */
  readonly copies: readonly [number, number, number, number];
  /** When a copy was last checked here, or null. */
  readonly lastCheckedAt: string | null;
  /** Within how many days every file is checked again (S-597). */
  readonly cycleDays: number;
}

export async function storageHealth(
  q: Queryable,
  organizationId: OrganizationId,
  second: boolean,
): Promise<StorageHealth> {
  // Each name is one of this file's own (never what a person typed).
  const columns = HEALTH_LISTS.flatMap((list) => [
    sql`count(*) FILTER (WHERE ${WHICH[list]})::text`,
    sql`coalesce(sum(h.byte_size) FILTER (WHERE ${WHICH[list]}), 0)::text`,
  ]);
  const array = columns.reduce((all, next) => sql`${all}, ${next}`);
  const rows = await q.rows<{
    numbers: string[];
    copies: string[];
    last: string | null;
    cycle_days: number;
  }>(sql`
    SELECT ARRAY[${array}] AS numbers,
           ARRAY[count(*) FILTER (WHERE ${COPIES} = 0)::text,
                 count(*) FILTER (WHERE ${COPIES} = 1)::text,
                 count(*) FILTER (WHERE ${COPIES} = 2)::text,
                 count(*) FILTER (WHERE ${COPIES} = 3)::text] AS copies,
           ${AT(sql`max(h.here_checked_at)`)} AS last, ${FIXITY_DAYS} AS cycle_days
    FROM (${facts(organizationId, second)}) h`);
  const row = rows[0];
  const at = (i: number): number => Number(row?.numbers[i] ?? 0);
  const counts = Object.fromEntries(
    HEALTH_LISTS.map((list, i) => [
      list,
      Object.freeze({ files: at(2 * i), bytes: at(2 * i + 1) }),
    ]),
  ) as Record<HealthList, HealthCount>;
  const copies = (i: number): number => Number(row?.copies[i] ?? 0);
  return Object.freeze({
    counts: Object.freeze(counts),
    copies: Object.freeze([copies(0), copies(1), copies(2), copies(3)] as const),
    lastCheckedAt: row?.last ?? null,
    cycleDays: row?.cycle_days ?? 0,
  });
}

/** Days a file has to reach its other places before the bell counts it short. */
export const COPIES_GRACE_DAYS = 7;

/** What the bell tells of stored files (S-847), counted as the screen counts them. */
export interface StorageAlerts {
  /** Files held longer than `COPIES_GRACE_DAYS` with no good copy, and with only one. */
  readonly noGoodCopy: number;
  readonly oneCopy: number;
  /** Files whose format is at risk. */
  readonly atRisk: number;
}

export async function storageAlerts(
  q: Queryable,
  organizationId: OrganizationId,
  second: boolean,
): Promise<StorageAlerts> {
  const held = sql`h.stored_at < clock_timestamp() - make_interval(days => ${COPIES_GRACE_DAYS})`;
  const rows = await q.rows<{ none: string; one: string; risk: string }>(sql`
    SELECT count(*) FILTER (WHERE ${WHICH.no_good_copy} AND ${held})::text AS none,
           count(*) FILTER (WHERE ${WHICH.one_copy} AND ${held})::text AS one,
           count(*) FILTER (WHERE ${WHICH.at_risk})::text AS risk
    FROM (${facts(organizationId, second)}) h`);
  return Object.freeze({
    noGoodCopy: Number(rows[0]?.none ?? 0),
    oneCopy: Number(rows[0]?.one ?? 0),
    atRisk: Number(rows[0]?.risk ?? 0),
  });
}

/** One file of a list. */
export interface HealthFile {
  readonly sha256: string;
  readonly bytes: number;
  /** One record file holding it (the oldest), or nulls when only another kind of file does. */
  readonly name: string | null;
  readonly recordId: string | null;
  readonly recordTitle: string | null;
  readonly siteId: string | null;
  /** Good copies: 0 to 3. */
  readonly copies: number;
  /** The files folder's last check since it was stored: null when none was made. */
  readonly outcome: string | null;
  readonly checkedAt: string | null;
  /** When it was last known right here, by a check or its upload; null when that is older than the log. */
  readonly okAt: string | null;
  /** The second location's copy as last checked; null with none (or no second location). */
  readonly secondOutcome: string | null;
  readonly offsiteAt: string | null;
  readonly format: string | null;
  readonly risk: string | null;
  readonly scannedAt: string | null;
  readonly infected: boolean;
}

/** A list's files after `after` (a SHA-256), at most `HEALTH_PAGE` and one more. */
export async function storageHealthFiles(
  q: Queryable,
  organizationId: OrganizationId,
  second: boolean,
  list: HealthList,
  after: string | undefined,
): Promise<readonly HealthFile[]> {
  const rows = await q.rows<{
    sha256: string;
    byte_size: string;
    copies: number;
    here_outcome: string | null;
    checked: string | null;
    ok: string | null;
    second_outcome: string | null;
    offsite: string | null;
    format: string | null;
    risk: string | null;
    scanned: string | null;
    infected: boolean;
    name: string | null;
    record_id: string | null;
    title: string | null;
    site_id: string | null;
  }>(sql`
    SELECT p.sha256, p.byte_size::text AS byte_size, p.copies, p.here_outcome,
           ${AT(sql`p.here_checked_at`)} AS checked, ${AT(sql`p.here_ok_at`)} AS ok,
           p.second_outcome, ${AT(sql`p.offsite_at`)} AS offsite,
           concat_ws(' ', p.format_name, p.format_version) AS format, p.risk,
           ${AT(sql`p.scanned_at`)} AS scanned, p.infected,
           one.original_name AS name, one.record_id::text AS record_id, r.title,
           r.site_id::text AS site_id
    FROM (SELECT h.*, ${COPIES} AS copies FROM (${facts(organizationId, second)}) h
          WHERE ${WHICH[list]} ${after === undefined ? sql`` : sql`AND h.sha256 > ${after}`}
          ORDER BY h.sha256 LIMIT ${HEALTH_PAGE + 1}) p
    LEFT JOIN LATERAL (
      SELECT f.record_id, f.original_name FROM public.stored_files f
      WHERE f.organization_id = p.organization_id AND f.sha256 = p.sha256
      ORDER BY f.created_at, f.id LIMIT 1) one ON true
    LEFT JOIN public.records r ON r.organization_id = p.organization_id AND r.id = one.record_id
    ORDER BY p.sha256`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        sha256: r.sha256,
        bytes: Number(r.byte_size),
        name: r.name,
        recordId: r.record_id,
        recordTitle: r.title,
        siteId: r.site_id,
        copies: r.copies,
        outcome: r.here_outcome,
        checkedAt: r.checked,
        okAt: r.ok,
        secondOutcome: r.second_outcome,
        offsiteAt: r.offsite,
        format: r.format === "" ? null : r.format,
        risk: r.risk,
        scannedAt: r.scanned,
        infected: r.infected,
      }),
    ),
  );
}
