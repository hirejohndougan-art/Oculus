/**
 * Visitor groups and cultural protocols in storage (T-172a, D-502;
 * migration 0504). A site's groups of public visitors, its protocols, and
 * the protocol a record is under; `record_public_on_site` (every public
 * read) leaves out a record a protocol keeps from the public. Every change
 * is logged. Nothing here decides who may change what: the service does,
 * after core's checks (`@oculus/core/cultural-protocols`).
 */
import { randomUUID } from "node:crypto";
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  isUserId,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The writer's grants on 0504's tables (D-067 allow-list, roles.ts). */
export const CULTURAL_PROTOCOL_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    visitor_groups: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    cultural_protocols: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    cultural_protocol_groups: Object.freeze(["INSERT", "DELETE"]),
    record_protocols: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // The change log: insert only (0504's guard).
    cultural_protocol_events: Object.freeze(["INSERT"]),
  });

/** The unique indexes 0504 raises for a name already used on the site. */
export const VISITOR_GROUP_NAME_TAKEN = "visitor_groups_name";
export const CULTURAL_PROTOCOL_NAME_TAKEN = "cultural_protocols_name";
/** The constraint 0504 raises for a record put under another site's protocol. */
export const RECORD_PROTOCOL_OTHER_SITE = "record_protocols_site";

export interface StoredVisitorGroup {
  readonly id: string;
  readonly siteId: SiteId;
  readonly name: string;
  readonly kind: string;
  readonly description: string;
  readonly changedAt: string;
  /** The protocols that name it. */
  readonly protocolCount: number;
}

export interface StoredCulturalProtocol {
  readonly id: string;
  readonly siteId: SiteId;
  readonly name: string;
  readonly description: string;
  readonly access: "open" | "group" | "strict";
  readonly groupIds: readonly string[];
  readonly season: { readonly from: string; readonly to: string } | null;
  readonly changedAt: string;
  /** How many records are put under it. */
  readonly recordCount: number;
}

export interface StoredRecordProtocol {
  readonly protocolId: string;
  readonly siteId: SiteId;
  readonly name: string;
  readonly access: "open" | "group" | "strict";
  readonly setAt: string;
}

function orgSite(organizationId: OrganizationId, siteId: SiteId): void {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) throw new TypeError("not an ID");
}

function checkId(id: string): void {
  if (!isRecordId(id)) throw new TypeError("not an ID");
}

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

async function log(
  tx: Queryable,
  organizationId: OrganizationId,
  entry: {
    siteId: SiteId | null;
    action: string;
    subjectId: string;
    subjectName: string;
    recordId?: RecordId;
    actor: UserId;
  },
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO public.cultural_protocol_events
      (organization_id, id, site_id, action, subject_id, record_id, subject_name, actor_id)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${entry.siteId}::uuid,
            ${entry.action}, ${entry.subjectId}::uuid, ${entry.recordId ?? null}::uuid,
            ${entry.subjectName}, ${entry.actor}::uuid)`);
}

// ---------------------------------------------------------------------------
// Visitor groups

/** A site's visitor groups, by name. */
export async function listVisitorGroups(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly StoredVisitorGroup[]> {
  orgSite(organizationId, siteId);
  const rows = await db.rows<{
    id: string;
    name: string;
    kind: string;
    description: string;
    changed_at: string;
    protocols: number;
  }>(sql`
    SELECT g.id::text AS id, g.name, g.kind, g.description,
           to_char(g.changed_at AT TIME ZONE 'UTC', ${ISO}) AS changed_at,
           (SELECT count(*) FROM public.cultural_protocol_groups p
            WHERE p.organization_id = g.organization_id AND p.group_id = g.id)::int AS protocols
    FROM public.visitor_groups g
    WHERE g.organization_id = ${organizationId}::uuid AND g.site_id = ${siteId}::uuid
    ORDER BY lower(g.name) COLLATE "C", g.id`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        siteId,
        name: r.name,
        kind: r.kind,
        description: r.description,
        changedAt: r.changed_at,
        protocolCount: r.protocols,
      }),
    ),
  );
}

/** How many visitor groups a site has. */
export async function countVisitorGroups(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<number> {
  orgSite(organizationId, siteId);
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM public.visitor_groups
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
  return row?.n ?? 0;
}

/**
 * Makes a group (`id` undefined) or changes one of the site's, and logs it.
 * Returns the group's ID, or `undefined` when there is no such group on
 * the site. A name already used on the site throws with constraint
 * `VISITOR_GROUP_NAME_TAKEN`.
 */
export async function writeVisitorGroup(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string | undefined,
  group: { readonly name: string; readonly kind: string; readonly description: string },
  actor: UserId,
): Promise<string | undefined> {
  orgSite(organizationId, siteId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  let saved: string | undefined;
  if (id === undefined) {
    saved = randomUUID();
    await tx.execute(sql`
      INSERT INTO public.visitor_groups
        (organization_id, site_id, id, name, kind, description, changed_by)
      VALUES (${organizationId}::uuid, ${siteId}::uuid, ${saved}::uuid, ${group.name},
              ${group.kind}, ${group.description}, ${actor}::uuid)`);
  } else {
    checkId(id);
    const changed = await tx.execute(sql`
      UPDATE public.visitor_groups
      SET name = ${group.name}, kind = ${group.kind}, description = ${group.description},
          changed_by = ${actor}::uuid, changed_at = clock_timestamp()
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
        AND id = ${id}::uuid`);
    if (changed === 0) return undefined;
    saved = id;
  }
  await log(tx, organizationId, {
    siteId,
    action: id === undefined ? "group_made" : "group_changed",
    subjectId: saved,
    subjectName: group.name,
    actor,
  });
  return saved;
}

/**
 * Removes one of the site's groups and logs it: `missing` when there is no
 * such group, `in_use` (nothing removed) while a protocol names it.
 */
export async function deleteVisitorGroup(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  actor: UserId,
): Promise<"removed" | "missing" | "in_use"> {
  orgSite(organizationId, siteId);
  checkId(id);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const [found] = await tx.rows<{ name: string; used: boolean }>(sql`
    SELECT g.name, EXISTS (SELECT 1 FROM public.cultural_protocol_groups p
                           WHERE p.organization_id = g.organization_id AND p.group_id = g.id) AS used
    FROM public.visitor_groups g
    WHERE g.organization_id = ${organizationId}::uuid AND g.site_id = ${siteId}::uuid
      AND g.id = ${id}::uuid
    FOR UPDATE`);
  if (found === undefined) return "missing";
  if (found.used) return "in_use";
  await tx.execute(sql`
    DELETE FROM public.visitor_groups
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`);
  await log(tx, organizationId, {
    siteId,
    action: "group_removed",
    subjectId: id,
    subjectName: found.name,
    actor,
  });
  return "removed";
}

// ---------------------------------------------------------------------------
// Cultural protocols

/** A site's cultural protocols, by name, with their groups and how many records each holds. */
export async function listCulturalProtocols(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly StoredCulturalProtocol[]> {
  orgSite(organizationId, siteId);
  const rows = await db.rows<{
    id: string;
    name: string;
    description: string;
    access: "open" | "group" | "strict";
    season_from: string | null;
    season_to: string | null;
    changed_at: string;
    group_ids: string[];
    records: number;
  }>(sql`
    SELECT c.id::text AS id, c.name, c.description, c.access, c.season_from, c.season_to,
           to_char(c.changed_at AT TIME ZONE 'UTC', ${ISO}) AS changed_at,
           coalesce((SELECT array_agg(g.group_id::text ORDER BY g.group_id::text)
                     FROM public.cultural_protocol_groups g
                     WHERE g.organization_id = c.organization_id AND g.protocol_id = c.id),
                    '{}'::text[]) AS group_ids,
           (SELECT count(*) FROM public.record_protocols x
            WHERE x.organization_id = c.organization_id AND x.protocol_id = c.id)::int AS records
    FROM public.cultural_protocols c
    WHERE c.organization_id = ${organizationId}::uuid AND c.site_id = ${siteId}::uuid
    ORDER BY lower(c.name) COLLATE "C", c.id`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        siteId,
        name: r.name,
        description: r.description,
        access: r.access,
        groupIds: Object.freeze([...r.group_ids]),
        season:
          r.season_from === null || r.season_to === null
            ? null
            : Object.freeze({ from: r.season_from, to: r.season_to }),
        changedAt: r.changed_at,
        recordCount: r.records,
      }),
    ),
  );
}

/** How many cultural protocols a site has. */
export async function countCulturalProtocols(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<number> {
  orgSite(organizationId, siteId);
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM public.cultural_protocols
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
  return row?.n ?? 0;
}

/**
 * Makes a protocol (`id` undefined) or changes one of the site's, with the
 * groups it names (which must be the site's: a foreign key refuses
 * another's), and logs it. Returns its ID, or `undefined` when there is no
 * such protocol on the site. A name already used on the site throws with
 * constraint `CULTURAL_PROTOCOL_NAME_TAKEN`.
 */
export async function writeCulturalProtocol(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string | undefined,
  protocol: {
    readonly name: string;
    readonly description: string;
    readonly access: string;
    readonly groupIds: readonly string[];
    readonly season: { readonly from: string; readonly to: string } | null;
  },
  actor: UserId,
): Promise<string | undefined> {
  orgSite(organizationId, siteId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  for (const g of protocol.groupIds) checkId(g);
  const from = protocol.season?.from ?? null;
  const to = protocol.season?.to ?? null;
  let saved: string;
  if (id === undefined) {
    saved = randomUUID();
    await tx.execute(sql`
      INSERT INTO public.cultural_protocols
        (organization_id, site_id, id, name, description, access, season_from, season_to,
         changed_by)
      VALUES (${organizationId}::uuid, ${siteId}::uuid, ${saved}::uuid, ${protocol.name},
              ${protocol.description}, ${protocol.access}, ${from}, ${to}, ${actor}::uuid)`);
  } else {
    checkId(id);
    const changed = await tx.execute(sql`
      UPDATE public.cultural_protocols
      SET name = ${protocol.name}, description = ${protocol.description},
          access = ${protocol.access}, season_from = ${from}, season_to = ${to},
          changed_by = ${actor}::uuid, changed_at = clock_timestamp()
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
        AND id = ${id}::uuid`);
    if (changed === 0) return undefined;
    saved = id;
    await tx.execute(sql`
      DELETE FROM public.cultural_protocol_groups
      WHERE organization_id = ${organizationId}::uuid AND protocol_id = ${id}::uuid
        AND NOT (group_id = ANY (${[...protocol.groupIds]}::uuid[]))`);
  }
  if (protocol.groupIds.length > 0) {
    await tx.execute(sql`
      INSERT INTO public.cultural_protocol_groups (organization_id, site_id, protocol_id, group_id)
      SELECT ${organizationId}::uuid, ${siteId}::uuid, ${saved}::uuid, g
      FROM unnest(${[...protocol.groupIds]}::uuid[]) AS g
      ON CONFLICT DO NOTHING`);
  }
  await log(tx, organizationId, {
    siteId,
    action: id === undefined ? "protocol_made" : "protocol_changed",
    subjectId: saved,
    subjectName: protocol.name,
    actor,
  });
  return saved;
}

/**
 * Removes one of the site's protocols and logs it: `missing` when there is
 * no such protocol, `in_use` (nothing removed) while a record is under it.
 */
export async function deleteCulturalProtocol(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  actor: UserId,
): Promise<"removed" | "missing" | "in_use"> {
  orgSite(organizationId, siteId);
  checkId(id);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const [found] = await tx.rows<{ name: string }>(sql`
    SELECT name FROM public.cultural_protocols
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ${id}::uuid
    FOR UPDATE`);
  if (found === undefined) return "missing";
  const [used] = await tx.rows<{ used: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM public.record_protocols
                   WHERE organization_id = ${organizationId}::uuid
                     AND protocol_id = ${id}::uuid) AS used`);
  if (used?.used === true) return "in_use";
  await tx.execute(sql`
    DELETE FROM public.cultural_protocols
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid`);
  await log(tx, organizationId, {
    siteId,
    action: "protocol_removed",
    subjectId: id,
    subjectName: found.name,
    actor,
  });
  return "removed";
}

/**
 * One of the organization's protocols under a row lock, or undefined: a
 * share lock (so it isn't removed or changed meanwhile) to put a record
 * under it, an update lock to change it (so no record is put under it
 * meanwhile).
 */
export async function lockCulturalProtocol(
  tx: Queryable,
  organizationId: OrganizationId,
  id: string,
  mode: "share" | "update" = "share",
): Promise<
  { readonly siteId: SiteId; readonly name: string; readonly access: string } | undefined
> {
  if (!isOrganizationId(organizationId)) throw new TypeError("not an ID");
  if (!isRecordId(id)) return undefined;
  const [row] = await tx.rows<{ site_id: SiteId; name: string; access: string }>(sql`
    SELECT site_id::text AS site_id, name, access FROM public.cultural_protocols
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
    ${mode === "update" ? sql`FOR UPDATE` : sql`FOR SHARE`}`);
  return row === undefined
    ? undefined
    : Object.freeze({ siteId: row.site_id, name: row.name, access: row.access });
}

// ---------------------------------------------------------------------------
// A record's protocol

/** The protocol a record is under, if any. */
export async function readRecordProtocol(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<StoredRecordProtocol | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) {
    throw new TypeError("not an ID");
  }
  const [row] = await db.rows<{
    protocol_id: string;
    site_id: SiteId;
    name: string;
    access: "open" | "group" | "strict";
    set_at: string;
  }>(sql`
    SELECT x.protocol_id::text AS protocol_id, c.site_id::text AS site_id, c.name, c.access,
           to_char(x.set_at AT TIME ZONE 'UTC', ${ISO}) AS set_at
    FROM public.record_protocols x
    JOIN public.cultural_protocols c
      ON c.organization_id = x.organization_id AND c.id = x.protocol_id
    WHERE x.organization_id = ${organizationId}::uuid AND x.record_id = ${recordId}::uuid`);
  return row === undefined
    ? undefined
    : Object.freeze({
        protocolId: row.protocol_id,
        siteId: row.site_id,
        name: row.name,
        access: row.access,
        setAt: row.set_at,
      });
}

/**
 * Puts a record under a protocol (of its home site: the database refuses
 * another's with `RECORD_PROTOCOL_OTHER_SITE`), or takes it off (`null`),
 * and logs it; nothing happens (and nothing is logged) when it is already
 * so. Returns whether anything changed. Run in the caller's transaction,
 * after its permission check and the record's lock.
 */
export async function writeRecordProtocol(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  protocolId: string | null,
  actor: UserId,
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId) || !isUserId(actor)) {
    throw new TypeError("not an ID");
  }
  const before = await readRecordProtocol(tx, organizationId, recordId);
  if ((before?.protocolId ?? null) === protocolId) return false;
  if (protocolId === null) {
    if (before === undefined) return false;
    await tx.execute(sql`
      DELETE FROM public.record_protocols
      WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`);
    await log(tx, organizationId, {
      siteId: before.siteId,
      action: "record_cleared",
      subjectId: before.protocolId,
      subjectName: before.name,
      recordId,
      actor,
    });
    return true;
  }
  checkId(protocolId);
  await tx.execute(sql`
    INSERT INTO public.record_protocols (organization_id, record_id, protocol_id, set_by)
    VALUES (${organizationId}::uuid, ${recordId}::uuid, ${protocolId}::uuid, ${actor}::uuid)
    ON CONFLICT (organization_id, record_id) DO UPDATE
      SET protocol_id = EXCLUDED.protocol_id, set_by = EXCLUDED.set_by,
          set_at = clock_timestamp()`);
  const after = await readRecordProtocol(tx, organizationId, recordId);
  if (after === undefined) throw new Error("record_protocols row missing after write");
  await log(tx, organizationId, {
    siteId: after.siteId,
    action: "record_set",
    subjectId: after.protocolId,
    subjectName: after.name,
    recordId,
    actor,
  });
  return true;
}

/** The records under a protocol, by ID. */
export async function listProtocolRecords(
  db: Queryable,
  organizationId: OrganizationId,
  protocolId: string,
): Promise<readonly RecordId[]> {
  if (!isOrganizationId(organizationId)) throw new TypeError("not an ID");
  checkId(protocolId);
  const rows = await db.rows<{ id: RecordId }>(sql`
    SELECT record_id::text AS id FROM public.record_protocols
    WHERE organization_id = ${organizationId}::uuid AND protocol_id = ${protocolId}::uuid
    ORDER BY record_id`);
  return Object.freeze(rows.map((r) => r.id));
}

/**
 * Whether a protocol keeps a record from the public now (0504's
 * `record_protocol_hides`): the record, one it is filed below, or the one
 * it represents is under a protocol that isn't open and in season.
 */
export async function recordProtocolHides(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) {
    throw new TypeError("not an ID");
  }
  const [row] = await db.rows<{ hides: boolean }>(sql`
    SELECT public.record_protocol_hides(r) AS hides FROM public.records r
    WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${recordId}::uuid`);
  return row?.hides ?? false;
}

/**
 * The protocols that can hide (not open, or with a time of year) covering a
 * place in the catalogue (T-172b, D-506): those on `parentId` and the
 * records above it, and on `representsId` and the records above that. A
 * record moved from one place to another loses the cover of any protocol
 * here before and not after, which can show it (and what is below it) again.
 */
export async function hidingProtocolsAbove(
  db: Queryable,
  organizationId: OrganizationId,
  parentId: string | null,
  representsId: string | null,
): Promise<readonly string[]> {
  if (!isOrganizationId(organizationId)) throw new TypeError("not an ID");
  const starts = [parentId, representsId].filter((id): id is string => id !== null);
  for (const id of starts) checkId(id);
  if (starts.length === 0) return [];
  const rows = await db.rows<{ id: string }>(sql`
    WITH RECURSIVE up(id, depth) AS (
      SELECT v, 0 FROM unnest(${starts}::uuid[]) AS v
      UNION
      SELECT p.parent_id, up.depth + 1
      FROM up
      JOIN public.records p ON p.organization_id = ${organizationId}::uuid AND p.id = up.id
      WHERE p.parent_id IS NOT NULL AND up.depth < 1000
    )
    SELECT DISTINCT c.id::text AS id
    FROM up
    JOIN public.record_protocols x
      ON x.organization_id = ${organizationId}::uuid AND x.record_id = up.id
    JOIN public.cultural_protocols c
      ON c.organization_id = x.organization_id AND c.id = x.protocol_id
    WHERE c.access <> 'open' OR c.season_from IS NOT NULL
    ORDER BY 1`);
  return Object.freeze(rows.map((r) => r.id));
}

/**
 * Which of these records a protocol hides now (T-172b, D-506), read at
 * write time by the background pass's writers: a record hidden after the
 * pass took its snapshot is left out of what it writes back, so the pass
 * never puts back what 0507's triggers just took out. One short probe when
 * the organization has no protocol that can hide.
 */
export async function protocolHiddenAmong(
  db: Queryable,
  organizationId: string,
  ids: readonly string[],
): Promise<ReadonlySet<string>> {
  if (!isOrganizationId(organizationId)) throw new TypeError("not an ID");
  if (ids.length === 0) return new Set();
  const rows = await db.rows<{ id: string }>(sql`
    SELECT r.id::text AS id FROM public.records r
    WHERE EXISTS (SELECT 1 FROM public.record_protocols x
                  JOIN public.cultural_protocols c
                    ON c.organization_id = x.organization_id AND c.id = x.protocol_id
                  WHERE x.organization_id = ${organizationId}::uuid
                    AND (c.access <> 'open' OR c.season_from IS NOT NULL))
      AND r.organization_id = ${organizationId}::uuid AND r.id = ANY (${[...ids]}::uuid[])
      AND public.record_protocol_hides(r)`);
  return new Set(rows.map((r) => r.id));
}
