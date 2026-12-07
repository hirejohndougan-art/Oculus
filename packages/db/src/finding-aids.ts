/**
 * Reading finding aids for EAD exports (T-059b, D-120).
 *
 * - `readPublicFindingAid`: a public host's "Download EAD". The units below
 *   the top unit that are public on the site (reached only through such
 *   units) are listed on the server's **staff** connection, never the
 *   public reader's, as OAI-PMH's lists are (D-095, D-105: a listing
 *   function for the public reader would hand it the IDs of published units
 *   that public output holds back, and `public_record_snapshot` returns
 *   their staff values to anyone who has an ID; review of T-059b, 2026-11-30).
 *   Nothing listed leaves the server as it is: each unit is then read
 *   through the public reader exactly as `readPublicRecord` reads one record
 *   (`publicRecordIn`, all in one Repeatable Read snapshot), and only the
 *   values its public view holds **and its template's Dublin Core mapping
 *   maps** are used (D-096: the mapping decides which public values go out),
 *   links by their address only, as public output gives them. A unit that
 *   read refuses (held back by a deed or an access restriction, no Dublin
 *   Core mapping, anything else) is left out with everything below it. The
 *   top unit refused, or the tree too big, answers like an unknown record.
 * - `findingAidUnitIds`: the staff side's list of archival units below a
 *   unit on the same site (the service reads and checks each one).
 */
import {
  findingAidFromUnits,
  isOrganizationId,
  isRecordId,
  isSiteId,
  type EadExport,
  type EadSettings,
  type EadExportField,
  type EadExportUnit,
  type Issue,
  type JsonValue,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type Validated,
  ARCHIVAL_LEVELS,
  type ArchivalLevel,
} from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { readEadSettings } from "./ead-settings.js";
import { sql } from "./sql.js";
import {
  MAX_PUBLIC_READ_TIME_LIMIT_MS,
  PUBLIC_READ_TIME_LIMIT_MS,
  publicRecordIn,
} from "./workflow.js";

/** The most units a public finding aid holds (the listing stops counting past it). */
export const MAX_PUBLIC_FINDING_AID_UNITS = 1_000;

/** The most units a staff finding aid holds. */
export const MAX_STAFF_FINDING_AID_UNITS = 2_000;

const NOT_AVAILABLE: readonly Issue[] = Object.freeze([
  Object.freeze({ path: [], code: "not_available", message: "No such public finding aid." }),
]);

export interface PublicFindingAidOptions {
  /**
   * The server's staff connection: only the list of candidate units' IDs is
   * read through it (`listPublicFindingAidUnits`), never a record's value;
   * and the organization's EAD settings (S-071b), which every export carries.
   */
  readonly staffDb: Database;
  /** The public URL records are published under, as `readPublicRecord` takes it. */
  readonly baseUrl: string;
  /** Each statement's time limit (S-037); `PUBLIC_READ_TIME_LIMIT_MS` by default. */
  readonly timeLimitMs?: number;
  /** The whole read's time limit, in milliseconds (`PUBLIC_FINDING_AID_DEADLINE_MS` by default). */
  readonly deadlineMs?: number;
  /** The clock (tests). */
  readonly clock?: () => number;
  /** The top unit alone, for a collection-level MARC record (T-135a). */
  readonly topOnly?: boolean;
}

/** How long one public finding aid may take to read, in all (T-059b review). */
export const PUBLIC_FINDING_AID_DEADLINE_MS = 20_000;

interface UnitRow {
  readonly id: string;
  readonly parentId: string | null;
  readonly level: string;
}

function isLevel(level: unknown): level is ArchivalLevel {
  return (ARCHIVAL_LEVELS as readonly unknown[]).includes(level);
}

/** A public finding aid with the organization's EAD settings for its header (`withEadSettings`). */
export interface PublicFindingAid extends EadExport {
  readonly settings: EadSettings;
}

/**
 * The public finding aid of `rootId` on a site, as `findingAidFromUnits`
 * makes it for the public: only what that site shows. Refused
 * (`not_available`) for anything a public visitor shouldn't tell apart from
 * an unknown record, and `too_many_units` past
 * `MAX_PUBLIC_FINDING_AID_UNITS`.
 */
export async function readPublicFindingAid(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  rootId: RecordId,
  options: PublicFindingAidOptions,
): Promise<Validated<PublicFindingAid>> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(rootId)) {
    return { ok: false, issues: NOT_AVAILABLE };
  }
  const timeLimitMs = options.timeLimitMs ?? PUBLIC_READ_TIME_LIMIT_MS;
  if (
    typeof options.baseUrl !== "string" ||
    !Number.isInteger(timeLimitMs) ||
    timeLimitMs < 1 ||
    timeLimitMs > MAX_PUBLIC_READ_TIME_LIMIT_MS
  ) {
    return {
      ok: false,
      issues: [{ path: [], code: "invalid_options", message: "Give { baseUrl, timeLimitMs? }." }],
    };
  }
  const listed = await listPublicFindingAidUnits(
    options.staffDb,
    organizationId,
    siteId,
    rootId,
    timeLimitMs,
    options.topOnly === true ? 0 : 64,
  );
  if (listed === null) return { ok: false, issues: NOT_AVAILABLE };
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    if (listed.tooMany === true) {
      return {
        ok: false,
        issues: [
          {
            path: [],
            code: "too_many_units",
            message: `A public finding aid holds at most ${String(MAX_PUBLIC_FINDING_AID_UNITS)} units.`,
          },
        ],
      };
    }
    const listedRows = Array.isArray(listed.units) ? listed.units : [];
    const rows = options.topOnly === true ? listedRows.filter((r) => r.id === rootId) : listedRows;
    const units: EadExportUnit[] = [];
    const clock = options.clock ?? Date.now;
    const until = clock() + (options.deadlineMs ?? PUBLIC_FINDING_AID_DEADLINE_MS);
    // Units read and kept: nothing below a unit left out is read at all.
    const kept = new Set<string>();
    for (const row of rows) {
      const left = until - clock();
      if (left <= 0) {
        return {
          ok: false,
          issues: [
            { path: [], code: "timeout", message: "The finding aid took too long to read." },
          ],
        };
      }
      if (!isRecordId(row.id) || !isLevel(row.level)) continue;
      const parentId = row.id === rootId ? undefined : row.parentId;
      if (parentId !== undefined && (parentId === null || !kept.has(parentId))) continue;
      // Every statement from here on stops by the deadline, too.
      const limit = Math.max(1, Math.min(timeLimitMs, Math.ceil(left)));
      await tx.execute(
        sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limit)}, true)`,
      );
      // Exactly the read a public record page makes, in this snapshot.
      const read = await publicRecordIn(
        tx,
        organizationId,
        siteId,
        row.id,
        options.baseUrl,
        undefined,
      );
      if (!read.ok) {
        if (row.id === rootId) return { ok: false, issues: NOT_AVAILABLE };
        continue;
      }
      const { view, template, mapping } = read.value;
      const defs = new Map(template.fields.map((d) => [d.key, d]));
      const mapped = mappedFields(mapping);
      const fields: EadExportField[] = [];
      for (const entry of view.entries) {
        // Own values only, but the top unit's inherited ones too: the tree
        // carries what the units below inherit, and nothing carries the top's.
        if (!entry.own && row.id !== rootId) continue;
        const def = defs.get(entry.key);
        if (def?.visibility !== "public" || !mapped.has(entry.key)) continue;
        fields.push({
          key: entry.key,
          label: def.label,
          kind: def.kind,
          value: def.kind === "link" ? linksByAddress(entry.value) : entry.value,
          staffOnly: false,
          ...(def.options === undefined ? {} : { options: def.options }),
        });
      }
      kept.add(row.id);
      units.push({
        id: row.id,
        ...(parentId === undefined ? {} : { parentId: parentId as RecordId }),
        level: row.level,
        title: view.title,
        fields,
      });
    }
    const made = findingAidFromUnits(rootId, units, { audience: "public", fileId: rootId });
    return made.ok
      ? { ok: true, value: { ...made.value, settings: listed.settings ?? {} } }
      : { ok: false, issues: NOT_AVAILABLE };
  });
}

/** The field keys a (validated) Dublin Core mapping maps. */
function mappedFields(mapping: unknown): ReadonlySet<string> {
  const keys = new Set<string>();
  const entries = (mapping as { entries?: unknown } | null | undefined)?.entries;
  if (!Array.isArray(entries)) return keys;
  for (const e of entries as unknown[]) {
    const key = (e as { field?: unknown } | null)?.field;
    if (typeof key === "string") keys.add(key);
  }
  return keys;
}

/** Link values with their address only: public output never gives a link's label. */
function linksByAddress(value: JsonValue): JsonValue {
  const one = (v: JsonValue): JsonValue =>
    v !== null && typeof v === "object" && !Array.isArray(v) && "url" in v
      ? { url: v.url ?? null }
      : v;
  return Array.isArray(value) ? value.map(one) : one(value);
}

/**
 * The archival units public on `siteId` below `rootId` (the top unit first),
 * reached only through such units, on the **staff** connection (see the
 * header): null when the top unit isn't one, `{ tooMany: true }` past
 * `MAX_PUBLIC_FINDING_AID_UNITS`; `maxDepth` 0 lists the top unit alone. Their IDs never leave the server unread:
 * `readPublicFindingAid` reads each through the public reader.
 */
async function listPublicFindingAidUnits(
  staffDb: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  rootId: RecordId,
  timeLimitMs: number,
  /** How deep below the top unit to walk: 0 for the top unit alone (T-135a's MARC record). */
  maxDepth: number,
): Promise<{ tooMany?: boolean; units?: UnitRow[]; settings?: EadSettings } | null> {
  return staffDb.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ id: string; parent_id: string | null; level: string }>(sql`
      WITH RECURSIVE tree(id, parent_id, level, depth) AS (
        SELECT r.id, NULL::uuid, r.level, 0
        FROM public.records r
        WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${rootId}::uuid
          AND r.kind = 'archival_unit' AND r.site_id = ${siteId}::uuid
          AND public.record_public_on_site(r, ${siteId}::uuid)
        UNION ALL
        SELECT c.id, c.parent_id, c.level, tree.depth + 1
        FROM tree
        JOIN public.records c
          ON c.organization_id = ${organizationId}::uuid AND c.parent_id = tree.id
        WHERE c.kind = 'archival_unit' AND c.site_id = ${siteId}::uuid
          AND public.record_public_on_site(c, ${siteId}::uuid)
          AND tree.depth < ${maxDepth}::int
      )
      -- At most one unit more than the limit is walked at all.
      , limited AS (SELECT * FROM tree LIMIT ${MAX_PUBLIC_FINDING_AID_UNITS + 1})
      SELECT id::text, parent_id::text, level FROM limited ORDER BY depth, id`);
    if (rows.length === 0) return null;
    if (rows.length > MAX_PUBLIC_FINDING_AID_UNITS) return { tooMany: true };
    // The organization's EAD settings (S-071b): the header's codes and name,
    // which every export carries; read here because the public reader has
    // no privilege on the organization's row.
    const stored = await readEadSettings(tx, organizationId);
    return {
      units: rows.map((r) => ({ id: r.id, parentId: r.parent_id, level: r.level })),
      settings: stored?.settings ?? {},
    };
  });
}

/** An archival unit below a finding aid's top unit, for the staff export. */
export interface FindingAidUnitRow {
  readonly id: RecordId;
  readonly parentId?: RecordId;
  readonly depth: number;
}

/**
 * The archival units below `rootId` (the top unit first) on the top unit's
 * own site, through units of that site only, at most `limit` + 1 rows so the
 * caller can tell "too many". Nothing is checked for the person here: the
 * service checks each unit. Run inside the caller's transaction.
 */
export async function findingAidUnitIds(
  tx: Queryable,
  organizationId: OrganizationId,
  rootId: RecordId,
  limit: number = MAX_STAFF_FINDING_AID_UNITS,
): Promise<readonly FindingAidUnitRow[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(rootId)) return [];
  const max = Math.max(1, Math.min(MAX_STAFF_FINDING_AID_UNITS, Math.floor(limit))) + 1;
  const rows = await tx.rows<{ id: string; parent_id: string | null; depth: number }>(sql`
    WITH RECURSIVE tree(id, parent_id, site_id, depth) AS (
      SELECT r.id, NULL::uuid, r.site_id, 0 FROM public.records r
      WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${rootId}::uuid
        AND r.kind = 'archival_unit'
      UNION ALL
      SELECT c.id, c.parent_id, c.site_id, tree.depth + 1
      FROM tree JOIN public.records c
        ON c.organization_id = ${organizationId}::uuid AND c.parent_id = tree.id
      WHERE c.kind = 'archival_unit' AND c.site_id IS NOT DISTINCT FROM tree.site_id
        AND tree.depth < 64
    )
    SELECT id::text, parent_id::text, depth FROM tree ORDER BY depth, id LIMIT ${max}`);
  return rows
    .filter((r) => isRecordId(r.id) && (r.parent_id === null || isRecordId(r.parent_id)))
    .map((r) => ({
      id: r.id as RecordId,
      ...(r.parent_id === null ? {} : { parentId: r.parent_id as RecordId }),
      depth: r.depth,
    }));
}
