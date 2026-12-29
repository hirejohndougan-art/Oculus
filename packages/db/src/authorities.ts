/**
 * The Authorities screen's reads (roadmap T-138a, D-293): an organization's
 * agent, place and event records with how many records link to each, and
 * the records that link to one.
 *
 * ===========================================================================
 * STAFF ONLY, like record-list.ts: names and states of unpublished records
 * and the labels staff typed on links. Never for a public site.
 * ===========================================================================
 *
 * **Links are counted in SQL** from the records' own fields, as core reads
 * them (record-links.ts, D-039): every value, or every entry of a list
 * value, that is an object with a string `recordId` (a `record_link`, or a
 * place naming a place record). Inherited values are counted on the record
 * holding them only, as `findStaleLinkLabels` does. A record linking to
 * itself isn't counted.
 *
 * **Every filter is in the SQL**, as in the items list: the service passes
 * the home sites the person sees every record of (D-074, D-079), and both
 * the authorities listed and the records whose links are counted come from
 * those sites only, so neither a count nor a list says anything about a
 * record the person can't see. Every query names one organization (D-019).
 *
 * The list reads every authority of one kind on those sites (at most
 * `MAX_AUTHORITIES`) with its counts in one query, and the caller (the
 * service) finds likely duplicates, filters, searches and pages in memory:
 * an organization has hundreds or a few thousand authorities, and the
 * duplicate check needs all of a kind at once. The scan of the records'
 * links is one pass over the organization's records on those sites; the
 * service runs it under its search time limit.
 */
import {
  AUTHORITY_KINDS,
  authorityUriPattern,
  isOrganizationId,
  isRecordId,
  isSiteId,
  isWorkflowState,
  type AuthorityKind,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type WorkflowState,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/**
 * Every character JavaScript's `\s` matches (core compares labels with it,
 * D-055), as a PostgreSQL regular expression whatever the database's locale.
 */
const SPACES =
  "[[:space:]\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+";

/** The most authorities of one kind read at once; past it the list says it was cut short. */
export const MAX_AUTHORITIES = 20_000;
/** The most linking records `recordsLinkingTo` returns in one page. */
export const MAX_LINKING_PAGE = 100;

/** One authority with its counts. */
export interface AuthorityRow {
  readonly recordId: RecordId;
  readonly kind: AuthorityKind;
  readonly title: string;
  /** `person`, `organization` or `family` for an agent; null otherwise. */
  readonly agentType: string | null;
  readonly siteId: string | null;
  readonly state: WorkflowState;
  readonly version: number;
  readonly updatedAt: string;
  /** Records on the sites given that link to it (each counted once). */
  readonly linkedRecords: number;
  /** Links to it whose label differs from its title (after NFC, trimming and collapsing spaces). */
  readonly staleLabels: number;
  /** Whether its own fields hold an address in one of the authority files (core's `AUTHORITY_URI_HOSTS`). */
  readonly hasUri: boolean;
}

export interface AuthorityRows {
  readonly authorities: readonly AuthorityRow[];
  /** True when there were more than `MAX_AUTHORITIES`: the rest are left out. */
  readonly truncated: boolean;
}

/** Which sites' records to read: `"all"` for every record (on no site too). */
export type AuthoritySites = "all" | readonly SiteId[];

/** One record linking to an authority. */
export interface LinkingRecord {
  readonly recordId: RecordId;
  readonly title: string;
  readonly kind: string;
  readonly siteId: string | null;
  readonly state: WorkflowState;
  /** The field keys holding the link, sorted. */
  readonly fields: readonly string[];
  /** The labels it gives the link, as typed (staff only), distinct, sorted. */
  readonly labels: readonly string[];
  /** The relationship types its links name (T-155b3a), distinct, sorted. */
  readonly relations: readonly string[];
}

export interface LinkingRecords {
  readonly records: readonly LinkingRecord[];
  /** Present when there are more: the offset of the next page. */
  readonly next?: number;
}

/** A string literal in an SQL/JSON path: backslashes and double quotes escaped. */
function pathString(text: string): string {
  return `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

/** Every value, or list entry, of a record's fields that names a record. */
const LINK_VALUES = 'lax $.*[*] ? (@.recordId.type() == "string")';

/** Every value, or list entry, of a record's fields that names the record `$id`. */
const LINKS_TO = "lax $.*[*] ? (@.recordId == $id)";

/** An authority-file address as a link's `url` or a term's or place's `uri`. */
function uriPath(): string {
  const pattern = pathString(authorityUriPattern());
  return `lax $.*[*] ? (@.url like_regex ${pattern} flag "i" || @.uri like_regex ${pattern} flag "i")`;
}

function checkSites(sites: AuthoritySites): boolean {
  return sites === "all" || (Array.isArray(sites) && sites.every((s) => isSiteId(s)));
}

/**
 * STAFF ONLY: the organization's authorities of `kind` on `sites`, by
 * title, with their link counts. Throws on a malformed organization, kind or
 * site list (the service checks them first).
 */
export async function readAuthorities(
  db: Queryable,
  organizationId: OrganizationId,
  kind: AuthorityKind,
  sites: AuthoritySites,
  /**
   * Folded name words (core's `foldName`, split on spaces) each of which
   * must begin a word of the title (S-241): the search in SQL, so it reaches
   * past the first `MAX_AUTHORITIES`. Plain ASCII words only (letters a to
   * z and digits): the database's locale may not know other letters, and
   * only those words make this a wider net than the service's own match,
   * which it applies after. The caller passes the ASCII ones.
   */
  words: readonly string[] = [],
  /**
   * One authority to read whatever its name (S-1954): with `words`, beside
   * those they match; with none, alone. How one past `MAX_AUTHORITIES` is read.
   */
  only?: RecordId,
): Promise<AuthorityRows> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!(AUTHORITY_KINDS as readonly string[]).includes(kind)) {
    throw new TypeError("Not an authority kind.");
  }
  if (!checkSites(sites)) throw new TypeError('sites is "all" or a list of site IDs.');
  if (words.length > 20 || !words.every((w) => /^[a-z0-9]{1,100}$/.test(w))) {
    throw new TypeError("Not a list of folded words.");
  }
  if (only !== undefined && !isRecordId(only)) throw new TypeError("Not a record ID.");
  const all = sites === "all";
  const siteList = all ? [] : [...sites];
  const anyWords = words.length > 0;
  const one = only ?? null;
  const rows = await db.rows<{
    id: string;
    kind: string;
    title: string;
    agent_type: string | null;
    site_id: string | null;
    workflow_state: string;
    version: number;
    updated_at: string;
    has_uri: boolean;
    linked: number;
    stale: number;
  }>(sql`
    WITH auth AS (
      SELECT r.id, r.kind, r.title, r.agent_type, r.site_id, r.workflow_state, r.version,
             r.updated_at,
             jsonb_path_exists(r.fields - 'rights', ${uriPath()}::jsonpath) AS has_uri
      FROM public.records r
      WHERE r.organization_id = ${organizationId}::uuid
        AND r.kind = ${kind}::text
        AND (${all}::boolean OR r.site_id = ANY(${siteList}::uuid[]))
        AND ((NOT ${anyWords}::boolean AND ${one}::uuid IS NULL)
             OR r.id = ${one}::uuid
             OR (${anyWords}::boolean AND NOT EXISTS (
          SELECT 1 FROM unnest(${[...words]}::text[]) AS w
          WHERE ' ' || regexp_replace(
                  lower(regexp_replace(normalize(r.title, NFKD), '[\u0300-\u036f]', '', 'g')),
                  '[^[:alnum:]]+', ' ', 'g')
                NOT LIKE '% ' || w || '%')))
      ORDER BY (r.id = ${one}::uuid) DESC NULLS LAST, lower(r.title), r.title, r.id
      LIMIT ${MAX_AUTHORITIES + 1}::integer
    ),
    links AS (
      SELECT r.id AS source, v ->> 'recordId' AS target, v ->> 'label' AS label
      FROM public.records r
      CROSS JOIN LATERAL jsonb_path_query(r.fields, ${LINK_VALUES}::jsonpath) AS v
      WHERE r.organization_id = ${organizationId}::uuid
        AND (${all}::boolean OR r.site_id = ANY(${siteList}::uuid[]))
    )
    SELECT a.id::text AS id, a.kind, a.title, a.agent_type, a.site_id::text AS site_id,
           a.workflow_state, a.version, a.has_uri,
           to_char(a.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at,
           (count(DISTINCT l.source) FILTER (WHERE l.source <> a.id))::integer AS linked,
           (count(*) FILTER (
              WHERE l.source <> a.id
                AND l.label IS NOT NULL
                AND btrim(regexp_replace(normalize(l.label, NFC), ${SPACES}, ' ', 'g'))
                    <> btrim(regexp_replace(normalize(a.title, NFC), ${SPACES}, ' ', 'g'))
           ))::integer AS stale
    FROM auth a
    LEFT JOIN links l ON l.target = a.id::text
    GROUP BY a.id, a.kind, a.title, a.agent_type, a.site_id, a.workflow_state, a.version,
             a.updated_at, a.has_uri
    ORDER BY lower(a.title), a.title, a.id`);
  const truncated = rows.length > MAX_AUTHORITIES;
  const authorities = rows.slice(0, MAX_AUTHORITIES).map((row): AuthorityRow => {
    if (!isRecordId(row.id) || !isWorkflowState(row.workflow_state) || row.kind !== kind) {
      throw new Error("A stored record row doesn't read as an authority.");
    }
    return Object.freeze({
      recordId: row.id,
      kind,
      title: row.title,
      agentType: row.agent_type,
      siteId: row.site_id,
      state: row.workflow_state,
      version: row.version,
      updatedAt: row.updated_at,
      linkedRecords: row.linked,
      staleLabels: row.stale,
      hasUri: row.has_uri,
    });
  });
  return Object.freeze({ authorities: Object.freeze(authorities), truncated });
}

/**
 * STAFF ONLY: how many authorities of each kind are on `sites`, for the
 * screen's tabs.
 */
export async function countAuthorities(
  db: Queryable,
  organizationId: OrganizationId,
  sites: AuthoritySites,
): Promise<Readonly<Record<AuthorityKind, number>>> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!checkSites(sites)) throw new TypeError('sites is "all" or a list of site IDs.');
  const all = sites === "all";
  const rows = await db.rows<{ kind: string; n: number }>(sql`
    SELECT r.kind, count(*)::integer AS n
    FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid
      AND r.kind = ANY(${[...AUTHORITY_KINDS]}::text[])
      AND (${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
    GROUP BY r.kind`);
  const counts: Record<AuthorityKind, number> = { agent: 0, place: 0, event: 0 };
  for (const row of rows) {
    if ((AUTHORITY_KINDS as readonly string[]).includes(row.kind)) {
      counts[row.kind as AuthorityKind] = row.n;
    }
  }
  return Object.freeze(counts);
}

/**
 * STAFF ONLY: the records on `sites` whose own fields link to `recordId`,
 * by title, a page at a time (`offset`, `limit` 1 to `MAX_LINKING_PAGE`).
 * The record itself is never listed. Throws on malformed arguments.
 */
export async function recordsLinkingTo(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  sites: AuthoritySites,
  page: { readonly offset: number; readonly limit: number },
): Promise<LinkingRecords> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!isRecordId(recordId)) throw new TypeError("Not a record ID.");
  if (!checkSites(sites)) throw new TypeError('sites is "all" or a list of site IDs.');
  const { offset, limit } = page;
  if (!Number.isInteger(offset) || offset < 0 || offset > 100_000) {
    throw new TypeError("Not an offset.");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LINKING_PAGE) {
    throw new TypeError("Not a page length.");
  }
  const all = sites === "all";
  const rows = await db.rows<{
    id: string;
    title: string;
    kind: string;
    site_id: string | null;
    workflow_state: string;
    fields: string[];
    labels: (string | null)[];
    relations: (string | null)[];
  }>(sql`
    WITH linking AS (
      SELECT r.id, r.title, r.kind, r.site_id, r.workflow_state, f.key, f.ord,
             v ->> 'label' AS label, v ->> 'relation' AS relation
      FROM public.records r
      CROSS JOIN LATERAL jsonb_each(r.fields) WITH ORDINALITY AS f(key, value, ord)
      CROSS JOIN LATERAL jsonb_path_query(
        f.value, 'lax $[*] ? (@.recordId == $id)'::jsonpath, jsonb_build_object('id', ${recordId}::text)
      ) AS v
      WHERE r.organization_id = ${organizationId}::uuid
        AND r.id <> ${recordId}::uuid
        AND (${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
        AND jsonb_path_exists(
          r.fields, ${LINKS_TO}::jsonpath,
          jsonb_build_object('id', ${recordId}::text)
        )
    )
    SELECT id::text AS id, title, kind, site_id::text AS site_id, workflow_state,
           array_agg(DISTINCT key ORDER BY key) AS fields,
           array_agg(DISTINCT label ORDER BY label) AS labels,
           array_agg(DISTINCT relation ORDER BY relation) AS relations
    FROM linking
    GROUP BY id, title, kind, site_id, workflow_state
    ORDER BY lower(title), title, id
    OFFSET ${offset}::integer
    LIMIT ${limit + 1}::integer`);
  const records = rows.slice(0, limit).map((row): LinkingRecord => {
    if (!isRecordId(row.id) || !isWorkflowState(row.workflow_state)) {
      throw new Error("A stored record row doesn't read as a record.");
    }
    return Object.freeze({
      recordId: row.id,
      title: row.title,
      kind: row.kind,
      siteId: row.site_id,
      state: row.workflow_state,
      fields: Object.freeze([...row.fields]),
      labels: Object.freeze(row.labels.filter((l): l is string => l !== null)),
      relations: Object.freeze(row.relations.filter((l): l is string => l !== null)),
    });
  });
  return Object.freeze({
    records: Object.freeze(records),
    ...(rows.length > limit ? { next: offset + limit } : {}),
  });
}

/**
 * STAFF ONLY: the events on `sites` whose `field` links to agent
 * `recordId` (an ISDF function's `carried_out_by`, S-635), by title: at
 * most `limit` IDs, and whether there are more.
 */
export async function functionsCarriedOutBy(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  sites: AuthoritySites,
  field: string,
  limit: number,
): Promise<{ readonly ids: readonly RecordId[]; readonly more: boolean }> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!isRecordId(recordId)) throw new TypeError("Not a record ID.");
  if (!checkSites(sites)) throw new TypeError('sites is "all" or a list of site IDs.');
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LINKING_PAGE) {
    throw new TypeError("Not a page length.");
  }
  const all = sites === "all";
  const rows = await db.rows<{ id: string }>(sql`
    SELECT r.id::text AS id FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid AND r.kind = 'event'
      AND (${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
      AND jsonb_path_exists(r.fields -> ${field}::text, 'lax $[*] ? (@.recordId == $id)',
                            jsonb_build_object('id', ${recordId}::text))
    ORDER BY lower(r.title), r.title, r.id
    LIMIT ${limit + 1}::integer`);
  return Object.freeze({
    ids: Object.freeze(
      rows
        .slice(0, limit)
        .map((r) => r.id)
        .filter(isRecordId),
    ),
    more: rows.length > limit,
  });
}

/** STAFF ONLY: the events on `sites` of a template with one of `names`, whatever the case (S-635). */
export async function readEventsNamed(
  db: Queryable,
  organizationId: OrganizationId,
  sites: AuthoritySites,
  templateKey: string,
  names: readonly string[],
): Promise<readonly { readonly recordId: RecordId; readonly title: string }[]> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!checkSites(sites)) throw new TypeError('sites is "all" or a list of site IDs.');
  const all = sites === "all";
  const rows = await db.rows<{ id: string; title: string }>(sql`
    SELECT DISTINCT ON (lower(r.title)) r.id::text AS id, r.title FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid AND r.kind = 'event'
      AND r.template_key = ${templateKey}
      AND (${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
      AND lower(r.title) IN (SELECT lower(n) FROM unnest(${[...names]}::text[]) AS n)
    ORDER BY lower(r.title), r.id`);
  return Object.freeze(
    rows.flatMap((r) =>
      isRecordId(r.id) ? [Object.freeze({ recordId: r.id, title: r.title })] : [],
    ),
  );
}

/** The most agents `agentsRelatedTo` reads; past it the list says it was cut short. */
export const MAX_RELATED_AGENTS = 2000;

/** An agent record with only its relationship fields (T-138c2). */
export interface RelatedAgentRow {
  readonly id: RecordId;
  readonly kind: "agent";
  readonly organizationId: OrganizationId;
  readonly title: string;
  /** `person`, `organization` or `family`. */
  readonly agentType: string | null;
  /** Its dates as recorded (`dates_of_existence`), for its card (S-2870). */
  readonly dates: string | null;
  /** Only the keys asked for, those the record holds. */
  readonly fields: Readonly<Record<string, unknown>>;
}

export interface RelatedAgentRows {
  readonly agents: readonly RelatedAgentRow[];
  readonly truncated: boolean;
}

/**
 * The agent `recordId` and the agents on `sites` it links to, or that link
 * to it, through the fields `keys` (T-138c2, D-297), each with only those
 * fields: what core's `authorityRelations` reads. Staff only. A linked or
 * linking agent on a site not given is left out, so nothing is said about a
 * record the person can't see; `recordId` itself must be checked by the
 * caller. At most `MAX_RELATED_AGENTS`.
 */
export async function agentsRelatedTo(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  sites: AuthoritySites,
  keys: readonly string[],
): Promise<RelatedAgentRows> {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
  if (!isRecordId(recordId)) throw new TypeError("Not a record ID.");
  if (!checkSites(sites)) throw new TypeError('sites is "all" or a list of site IDs.');
  if (
    keys.length === 0 ||
    keys.length > 50 ||
    !keys.every((k) => /^[a-z][a-z0-9_]{0,63}$/.test(k))
  ) {
    throw new TypeError("Not a list of field keys.");
  }
  const all = sites === "all";
  const rows = await db.rows<{
    id: string;
    title: string;
    agent_type: string | null;
    dates: string | null;
    fields: Record<string, unknown> | null;
  }>(sql`
    WITH me AS (
      SELECT r.fields FROM public.records r
      WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${recordId}::uuid
        AND r.kind = 'agent'
    ),
    targets AS (
      SELECT v ->> 'recordId' AS id
      FROM me
      CROSS JOIN LATERAL jsonb_each(me.fields) AS f(key, value)
      CROSS JOIN LATERAL jsonb_path_query(
        f.value, 'lax $[*] ? (@.recordId.type() == "string")'::jsonpath
      ) AS v
      WHERE f.key = ANY(${[...keys]}::text[])
    )
    SELECT r.id::text AS id, r.title, r.agent_type,
           CASE WHEN jsonb_typeof(r.fields -> 'dates_of_existence') = 'string'
                THEN r.fields ->> 'dates_of_existence' END AS dates,
           (SELECT jsonb_object_agg(k, r.fields -> k)
              FROM unnest(${[...keys]}::text[]) AS k WHERE r.fields ? k) AS fields
    FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid
      AND r.kind = 'agent'
      AND (
        r.id = ${recordId}::uuid
        OR ((${all}::boolean OR r.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
            AND (r.id::text IN (SELECT id FROM targets)
                 OR EXISTS (
                   SELECT 1 FROM unnest(${[...keys]}::text[]) AS k
                   WHERE jsonb_path_exists(r.fields -> k, 'lax $[*] ? (@.recordId == $id)'::jsonpath,
                                           jsonb_build_object('id', ${recordId}::text)))))
      )
    ORDER BY (r.id = ${recordId}::uuid) DESC, lower(r.title), r.id
    LIMIT ${MAX_RELATED_AGENTS + 1}::integer`);
  const agents = rows.slice(0, MAX_RELATED_AGENTS).map((row): RelatedAgentRow => {
    if (!isRecordId(row.id)) throw new Error("A stored record row doesn't read as a record.");
    return Object.freeze({
      id: row.id,
      kind: "agent",
      organizationId,
      title: row.title,
      agentType: row.agent_type,
      dates: row.dates,
      fields: Object.freeze({ ...(row.fields ?? {}) }),
    });
  });
  return Object.freeze({
    agents: Object.freeze(agents),
    truncated: rows.length > MAX_RELATED_AGENTS,
  });
}
