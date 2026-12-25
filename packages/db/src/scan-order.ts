/**
 * An item's scans in their own order (S-878, D-950; migration 0960): where
 * each scan comes among the item's scans. The public pages and the staff
 * list read it with their own queries (public-scans.ts, the service's
 * `listScansOf`); this sets it. Nothing here decides who may do what: the
 * service does. Loaded with `@oculus/db/on-demand`, never at start-up.
 */
import {
  isOrganizationId,
  isRecordId,
  isUserId,
  type OrganizationId,
  type RecordId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The constraint a row naming something that isn't a scan of the item breaks (0960). */
export const SCAN_ORDER_NOT_A_SCAN = "scan_order_of_item";

function ids(organizationId: unknown, recordId: unknown): void {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) {
    throw new TypeError("Not an organization or record ID.");
  }
}

/**
 * The item's scans that have a place, in their order. A row of a scan since
 * moved to another item doesn't count.
 */
export async function readScanOrder(
  db: Queryable,
  organizationId: OrganizationId,
  itemId: RecordId,
): Promise<RecordId[]> {
  ids(organizationId, itemId);
  const rows = await db.rows<{ id: string }>(sql`
    SELECT o.scan_id::text AS id
    FROM public.scan_order o
    JOIN public.records r ON r.organization_id = o.organization_id AND r.id = o.scan_id
    WHERE o.organization_id = ${organizationId}::uuid AND o.item_id = ${itemId}::uuid
      AND r.represents_id = o.item_id
    ORDER BY o.position`);
  return rows.map((r) => r.id).filter((id): id is RecordId => isRecordId(id));
}

/**
 * Sets the item's order: `scanIds` take places 0, 1, 2… in that order, and
 * the item's other scans have none (they come after, by title). Each must be
 * a scan of the item (else the database refuses, `SCAN_ORDER_NOT_A_SCAN`).
 * A row a listed scan kept from an item it showed before goes too.
 */
export async function writeScanOrder(
  db: Queryable,
  organizationId: OrganizationId,
  itemId: RecordId,
  scanIds: readonly RecordId[],
  actor: UserId,
): Promise<void> {
  ids(organizationId, itemId);
  if (!isUserId(actor) || !scanIds.every((id) => isRecordId(id))) {
    throw new TypeError("Not a user or record ID.");
  }
  const list = [...scanIds];
  await db.execute(sql`
    DELETE FROM public.scan_order
    WHERE organization_id = ${organizationId}::uuid
      AND (item_id = ${itemId}::uuid OR scan_id = ANY (${list}::uuid[]))`);
  if (list.length === 0) return;
  await db.execute(sql`
    INSERT INTO public.scan_order (organization_id, item_id, scan_id, position, set_by)
    SELECT ${organizationId}::uuid, ${itemId}::uuid, s.id, (s.n - 1)::integer, ${actor}::uuid
    FROM unnest(${list}::uuid[]) WITH ORDINALITY AS s (id, n)`);
}
