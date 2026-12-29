/**
 * Stored inventory checks (T-148a, `0585_inventories.sql`, built as 0498): an inventory of a
 * site, a place or a saved set, and one entry per record that should be
 * there. Who may do what is the service's (packages/service `inventories.ts`);
 * these functions only read and write, each in the caller's transaction,
 * always within one organization. A finished inventory and an entry of one
 * can't change (the migration's triggers). Loaded on demand
 * (`@oculus/db/on-demand`), never at start-up.
 *
 * STAFF ONLY: nothing here may reach a public reply.
 */
import { isOrganizationId, type OrganizationId, type SiteId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

export const INVENTORY_OUTCOMES = ["pending", "in_place", "elsewhere", "missing"] as const;
export type InventoryOutcome = (typeof INVENTORY_OUTCOMES)[number];

/** The most records one inventory lists. */
export const MAX_INVENTORY_ENTRIES = 5_000;

export type InventoryScope =
  | { readonly kind: "site" }
  | { readonly kind: "location"; readonly locationId: string }
  | { readonly kind: "set"; readonly setId: string };

export interface StoredInventory {
  readonly id: string;
  readonly siteId: string;
  readonly name: string;
  readonly scope: InventoryScope;
  readonly state: "open" | "finished";
  readonly startedBy: string;
  readonly startedAt: string;
  readonly finishedBy: string | null;
  readonly finishedAt: string | null;
  readonly movesApplied: boolean;
  readonly version: number;
  /** How many entries are in each outcome. */
  readonly counts: Readonly<Record<InventoryOutcome, number>>;
}

export interface StoredInventoryEntry {
  readonly recordId: string;
  /** The record's title now; null when the record has been deleted. */
  readonly title: string | null;
  readonly expectedLocationId: string | null;
  readonly outcome: InventoryOutcome;
  readonly foundLocationId: string | null;
  readonly note: string | null;
  readonly checkedBy: string | null;
  readonly checkedAt: string | null;
  readonly applied: boolean;
  /** Found though it wasn't on the list: added by its mark (S-1970). */
  readonly added: boolean;
}

interface InventoryRow {
  id: string;
  site_id: string;
  name: string;
  scope: InventoryScope;
  state: "open" | "finished";
  started_by: string;
  started_at: string;
  finished_by: string | null;
  finished_at: string | null;
  moves_applied: boolean;
  version: number;
  pending: string;
  in_place: string;
  elsewhere: string;
  missing: string;
}

function inventoryFrom(row: InventoryRow): StoredInventory {
  return Object.freeze({
    id: row.id,
    siteId: row.site_id,
    name: row.name,
    scope: row.scope,
    state: row.state,
    startedBy: row.started_by,
    startedAt: row.started_at,
    finishedBy: row.finished_by,
    finishedAt: row.finished_at,
    movesApplied: row.moves_applied,
    version: row.version,
    counts: Object.freeze({
      pending: Number(row.pending),
      in_place: Number(row.in_place),
      elsewhere: Number(row.elsewhere),
      missing: Number(row.missing),
    }),
  });
}

/** Inventories of the given sites ("all": every site), newest first, with their counts. */
export async function listInventories(
  db: Queryable,
  organizationId: OrganizationId,
  sites: "all" | readonly SiteId[],
  limit = 200,
): Promise<readonly StoredInventory[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const all = sites === "all";
  const rows = await db.rows<InventoryRow>(sql`
    SELECT i.id::text AS id, i.site_id::text AS site_id, i.name, i.scope, i.state,
           i.started_by::text AS started_by,
           to_char(i.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS started_at,
           i.finished_by::text AS finished_by,
           to_char(i.finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS finished_at,
           i.moves_applied, i.version,
           count(*) FILTER (WHERE e.outcome = 'pending') AS pending,
           count(*) FILTER (WHERE e.outcome = 'in_place') AS in_place,
           count(*) FILTER (WHERE e.outcome = 'elsewhere') AS elsewhere,
           count(*) FILTER (WHERE e.outcome = 'missing') AS missing
    FROM public.inventories i
    LEFT JOIN public.inventory_entries e
      ON e.organization_id = i.organization_id AND e.inventory_id = i.id
    WHERE i.organization_id = ${organizationId}::uuid
      AND (${all}::boolean OR i.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
    GROUP BY i.organization_id, i.id
    ORDER BY i.started_at DESC, i.id
    LIMIT ${Math.max(1, Math.min(limit, 500))}`);
  return Object.freeze(rows.map(inventoryFrom));
}

export async function readInventory(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredInventory | undefined> {
  if (!isOrganizationId(organizationId) || !UUID.test(id)) return undefined;
  if (options.lock === true) {
    await db.rows(sql`
      SELECT 1 FROM public.inventories
      WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`);
  }
  const rows = await db.rows<InventoryRow>(sql`
    SELECT i.id::text AS id, i.site_id::text AS site_id, i.name, i.scope, i.state,
           i.started_by::text AS started_by,
           to_char(i.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS started_at,
           i.finished_by::text AS finished_by,
           to_char(i.finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS finished_at,
           i.moves_applied, i.version,
           count(*) FILTER (WHERE e.outcome = 'pending') AS pending,
           count(*) FILTER (WHERE e.outcome = 'in_place') AS in_place,
           count(*) FILTER (WHERE e.outcome = 'elsewhere') AS elsewhere,
           count(*) FILTER (WHERE e.outcome = 'missing') AS missing
    FROM public.inventories i
    LEFT JOIN public.inventory_entries e
      ON e.organization_id = i.organization_id AND e.inventory_id = i.id
    WHERE i.organization_id = ${organizationId}::uuid AND i.id = ${id}::uuid
    GROUP BY i.organization_id, i.id`);
  return rows[0] === undefined ? undefined : inventoryFrom(rows[0]);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Writes a new, open inventory with its entries (each record once) in the caller's transaction. */
export async function insertInventory(
  db: Queryable,
  organizationId: OrganizationId,
  input: {
    readonly id: string;
    readonly siteId: string;
    readonly name: string;
    readonly scope: InventoryScope;
    readonly startedBy: string;
    readonly entries: readonly {
      readonly recordId: string;
      readonly expectedLocationId: string | null;
    }[];
  },
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.inventories (organization_id, id, site_id, name, scope, started_by)
    VALUES (${organizationId}::uuid, ${input.id}::uuid, ${input.siteId}::uuid, ${input.name},
            ${JSON.stringify(input.scope)}::jsonb, ${input.startedBy}::uuid)`);
  if (input.entries.length === 0) return;
  const records = input.entries.map((e) => e.recordId);
  const places = input.entries.map((e) => e.expectedLocationId ?? "");
  await db.execute(sql`
    INSERT INTO public.inventory_entries (organization_id, inventory_id, record_id, expected_location_id)
    SELECT ${organizationId}::uuid, ${input.id}::uuid, r.record_id, nullif(r.place, '')::uuid
    FROM unnest(${records}::uuid[], ${places}::text[]) AS r(record_id, place)
    ON CONFLICT DO NOTHING`);
}

/** The entries of one inventory (or its entry for `recordId`), by title then ID, with the record's title now. */
export async function readInventoryEntries(
  db: Queryable,
  organizationId: OrganizationId,
  inventoryId: string,
  recordId?: string,
): Promise<readonly StoredInventoryEntry[]> {
  if (!isOrganizationId(organizationId) || !UUID.test(inventoryId)) return Object.freeze([]);
  if (recordId !== undefined && !UUID.test(recordId)) return Object.freeze([]);
  const rows = await db.rows<{
    record_id: string;
    title: string | null;
    expected_location_id: string | null;
    outcome: InventoryOutcome;
    found_location_id: string | null;
    note: string | null;
    checked_by: string | null;
    checked_at: string | null;
    applied: boolean;
    added: boolean;
  }>(sql`
    SELECT e.record_id::text AS record_id, r.title,
           e.expected_location_id::text AS expected_location_id, e.outcome,
           e.found_location_id::text AS found_location_id, e.note,
           e.checked_by::text AS checked_by,
           to_char(e.checked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS checked_at,
           e.applied_at IS NOT NULL AS applied, e.added
    FROM public.inventory_entries e
    LEFT JOIN public.records r
      ON r.organization_id = e.organization_id AND r.id = e.record_id
    WHERE e.organization_id = ${organizationId}::uuid AND e.inventory_id = ${inventoryId}::uuid
      AND (${recordId ?? null}::uuid IS NULL OR e.record_id = ${recordId ?? null}::uuid)
    ORDER BY lower(coalesce(r.title, '')), e.record_id
    LIMIT ${MAX_INVENTORY_ENTRIES}`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        recordId: r.record_id,
        title: r.title,
        expectedLocationId: r.expected_location_id,
        outcome: r.outcome,
        foundLocationId: r.found_location_id,
        note: r.note,
        checkedBy: r.checked_by,
        checkedAt: r.checked_at,
        applied: r.applied,
        added: r.added,
      }),
    ),
  );
}

export async function countInventoryEntries(
  db: Queryable,
  organizationId: OrganizationId,
  inventoryId: string,
): Promise<number> {
  const [row] = await db.rows<{ n: string }>(sql`
    SELECT count(*) AS n FROM public.inventory_entries
    WHERE organization_id = ${organizationId}::uuid AND inventory_id = ${inventoryId}::uuid`);
  return Number(row?.n ?? 0);
}

/**
 * Marks one record in an open inventory. A record not on the list is added
 * (with the place it is recorded in, `expectedLocationId`); one already
 * there keeps its expected place. `outcome: "pending"` takes a mark back.
 * False when the inventory isn't open (the trigger refuses).
 */
export async function saveInventoryEntry(
  db: Queryable,
  organizationId: OrganizationId,
  inventoryId: string,
  entry: {
    readonly recordId: string;
    readonly expectedLocationId: string | null;
    readonly outcome: InventoryOutcome;
    readonly foundLocationId: string | null;
    readonly note: string | null;
    readonly userId: string;
  },
): Promise<void> {
  const pending = entry.outcome === "pending";
  await db.execute(sql`
    INSERT INTO public.inventory_entries
      (organization_id, inventory_id, record_id, expected_location_id, outcome,
       found_location_id, note, checked_by, checked_at, added)
    VALUES (${organizationId}::uuid, ${inventoryId}::uuid, ${entry.recordId}::uuid,
            ${entry.expectedLocationId}::uuid, ${entry.outcome}, ${entry.foundLocationId}::uuid,
            ${entry.note}, ${pending ? null : entry.userId}::uuid,
            CASE WHEN ${pending}::boolean THEN NULL ELSE clock_timestamp() END, true)
    ON CONFLICT (organization_id, inventory_id, record_id) DO UPDATE
      SET outcome = EXCLUDED.outcome, found_location_id = EXCLUDED.found_location_id,
          note = EXCLUDED.note, checked_by = EXCLUDED.checked_by,
          checked_at = CASE WHEN EXCLUDED.outcome = 'pending' THEN NULL ELSE clock_timestamp() END`);
}

/** Takes a record off an open inventory that its mark added (S-1970); the trigger refuses any other. */
export async function removeAddedEntry(
  db: Queryable,
  organizationId: OrganizationId,
  inventoryId: string,
  recordId: string,
): Promise<void> {
  await db.execute(sql`
    DELETE FROM public.inventory_entries
    WHERE organization_id = ${organizationId}::uuid AND inventory_id = ${inventoryId}::uuid
      AND record_id = ${recordId}::uuid AND added`);
}

/** Finishing: what was never found becomes missing, by this person, now. Returns how many. */
export async function markPendingMissing(
  db: Queryable,
  organizationId: OrganizationId,
  inventoryId: string,
  userId: string,
): Promise<number> {
  const rows = await db.rows<{ record_id: string }>(sql`
    UPDATE public.inventory_entries
    SET outcome = 'missing', checked_by = ${userId}::uuid, checked_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND inventory_id = ${inventoryId}::uuid
      AND outcome = 'pending'
    RETURNING record_id`);
  return rows.length;
}

/** Writes down that these "elsewhere" entries' new places were recorded as storage moves. */
export async function markEntriesApplied(
  db: Queryable,
  organizationId: OrganizationId,
  inventoryId: string,
  recordIds: readonly string[],
): Promise<void> {
  if (recordIds.length === 0) return;
  await db.execute(sql`
    UPDATE public.inventory_entries SET applied_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND inventory_id = ${inventoryId}::uuid
      AND outcome = 'elsewhere' AND record_id = ANY(${[...recordIds]}::uuid[])`);
}

/** Closes an open inventory at its expected version; false when it changed meanwhile. */
export async function closeInventory(
  db: Queryable,
  organizationId: OrganizationId,
  inventoryId: string,
  userId: string,
  expectedVersion: number,
  movesApplied: boolean,
): Promise<boolean> {
  const rows = await db.rows<{ id: string }>(sql`
    UPDATE public.inventories
    SET state = 'finished', finished_by = ${userId}::uuid, finished_at = clock_timestamp(),
        moves_applied = ${movesApplied}, version = version + 1
    WHERE organization_id = ${organizationId}::uuid AND id = ${inventoryId}::uuid
      AND state = 'open' AND version = ${expectedVersion}
    RETURNING id::text AS id`);
  return rows.length > 0;
}

/** Bumps an open inventory's version (a mark was saved), so a finish started before it is refused. */
export async function touchInventory(
  db: Queryable,
  organizationId: OrganizationId,
  inventoryId: string,
): Promise<void> {
  await db.execute(sql`
    UPDATE public.inventories SET version = version + 1
    WHERE organization_id = ${organizationId}::uuid AND id = ${inventoryId}::uuid AND state = 'open'`);
}

export interface MissingRecord {
  readonly recordId: string;
  readonly title: string | null;
  readonly siteId: string;
  readonly inventoryId: string;
  readonly inventoryName: string;
  readonly since: string;
  readonly expectedLocationId: string | null;
}

/**
 * Records flagged missing: the latest finished inventory that lists them
 * marked them missing, and no storage move has been written down since it
 * finished (and no later inventory found them). Of the given sites. A record
 * deleted since isn't listed: nothing could ever find it (S-1970).
 */
export async function readMissingRecords(
  db: Queryable,
  organizationId: OrganizationId,
  sites: "all" | readonly SiteId[],
  options: { readonly recordIds?: readonly string[]; readonly limit?: number } = {},
): Promise<readonly MissingRecord[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const all = sites === "all";
  const only = options.recordIds?.filter((id) => UUID.test(id));
  const filter = only !== undefined;
  const rows = await db.rows<{
    record_id: string;
    title: string | null;
    site_id: string;
    inventory_id: string;
    inventory_name: string;
    since: string;
    expected_location_id: string | null;
  }>(sql`
    WITH latest AS (
      SELECT DISTINCT ON (e.record_id)
             e.record_id, e.outcome, e.expected_location_id,
             i.id AS inventory_id, i.name AS inventory_name, i.site_id, i.finished_at
      FROM public.inventory_entries e
      JOIN public.inventories i
        ON i.organization_id = e.organization_id AND i.id = e.inventory_id
      WHERE e.organization_id = ${organizationId}::uuid AND i.state = 'finished'
        AND (${all}::boolean OR i.site_id = ANY(${all ? [] : [...sites]}::uuid[]))
        AND (NOT ${filter}::boolean OR e.record_id = ANY(${filter ? [...only] : []}::uuid[]))
      ORDER BY e.record_id, i.finished_at DESC, i.id)
    SELECT l.record_id::text AS record_id, r.title, l.site_id::text AS site_id,
           l.inventory_id::text AS inventory_id, l.inventory_name,
           to_char(l.finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS since,
           l.expected_location_id::text AS expected_location_id
    FROM latest l
    JOIN public.records r
      ON r.organization_id = ${organizationId}::uuid AND r.id = l.record_id
    WHERE l.outcome = 'missing'
      AND NOT EXISTS (
        SELECT 1 FROM public.storage_moves m
        WHERE m.organization_id = ${organizationId}::uuid AND m.record_id = l.record_id
          AND m.recorded_at > l.finished_at)
    ORDER BY l.finished_at DESC, lower(coalesce(r.title, '')), l.record_id
    LIMIT ${Math.max(1, Math.min(options.limit ?? 500, 2_000))}`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        recordId: r.record_id,
        title: r.title,
        siteId: r.site_id,
        inventoryId: r.inventory_id,
        inventoryName: r.inventory_name,
        since: r.since,
        expectedLocationId: r.expected_location_id,
      }),
    ),
  );
}
