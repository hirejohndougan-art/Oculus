/**
 * An item's scans in their own order (S-878, D-950; storage: migration
 * 0960). The public pages list an item's scans in this order, and the first
 * is its main picture; scans with no place come after, by title. The Omeka
 * import sets Omeka's order through `setScanOrder` with `onlyIfNone`, so
 * an order staff set is never undone by running the import again.
 *
 * **Who.** Setting the order takes being able to edit the item; on a
 * published item, also the deployment's `mayChangePublicOutput` (a change
 * the public sees at once, as for a picture's adjustments, D-430). An item
 * the person can't see is `unknown_record`. Each scan named must be one of
 * the item's scans the person can see, else `not_a_scan` (one they can't
 * see is answered alike, never named). Who set it and when is kept.
 *
 * **What a change says:** `scans`, the item's scans in the order wanted (1
 * to `MAX_ORDERED_SCANS`, each once). Scans left out have no place and come
 * after the listed ones. `onlyIfNone: true` changes nothing when the item
 * already has an order.
 */
import { isRecordId, issue, type OrganizationId, type RecordId } from "@oculus/core";
import { lockRecord, readRecordPlace, readWorkflowState, type Queryable } from "@oculus/db";
import { RecordAccess, editPermissions, noSuchRecord, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The most scans one order lists: as many as the staff list shows (`MAX_LISTED_SCANS`). */
export const MAX_ORDERED_SCANS = 200;

/** What `setScanOrder` answers. */
export interface ScanOrderResult {
  /** The scans with a place, in their order. */
  readonly order: readonly RecordId[];
  /** Whether anything changed (`onlyIfNone` on an item with an order changes nothing). */
  readonly changed: boolean;
}

export interface ScanOrderOperations {
  /** Sets the order of an item's scans (module header). */
  setScanOrder(
    context: unknown,
    recordId: unknown,
    request: unknown,
  ): Promise<ServiceResult<ScanOrderResult>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal =>
  refusal([], "not_permitted", "You don't have permission to do this.");
const INVALID = (): ServiceRefusal =>
  refusal(
    ["scans"],
    "invalid_order",
    `Give scans: the item's scans in order, 1 to ${String(MAX_ORDERED_SCANS)}, each once.`,
  );
const NOT_A_SCAN = (): ServiceRefusal =>
  refusal(["scans"], "not_a_scan", "Each one must be one of this item's scans. Read them again.");

/** The request read, or why not. */
function readRequest(
  request: unknown,
): { ok: true; scans: RecordId[]; onlyIfNone: boolean } | ServiceRefusal {
  if (!hasOnly(request, ["scans", "onlyIfNone"])) return INVALID();
  const scans = own(request, "scans");
  const onlyIfNone = own(request, "onlyIfNone");
  if (onlyIfNone !== undefined && typeof onlyIfNone !== "boolean") return INVALID();
  if (
    !Array.isArray(scans) ||
    scans.length < 1 ||
    scans.length > MAX_ORDERED_SCANS ||
    !scans.every((id) => isRecordId(id)) ||
    new Set(scans).size !== scans.length
  ) {
    return INVALID();
  }
  return { ok: true, scans, onlyIfNone: onlyIfNone === true };
}

export function scanOrderOperations(
  run: Runner,
  mayChangePublicOutput?: (
    tx: Queryable,
    request: {
      readonly organizationId: OrganizationId;
      readonly actor: string;
      readonly recordId: RecordId;
      readonly change: "publish" | "withdraw";
    },
  ) => Promise<ServiceRefusal | undefined>,
): ScanOrderOperations {
  return {
    setScanOrder(context, recordId, request) {
      return run(
        "setScanOrder",
        context,
        async (tx, who): Promise<ServiceResult<ScanOrderResult>> => {
          if (!isRecordId(recordId)) {
            return refusal(
              ["recordId"],
              "invalid_id",
              "A record ID is a lowercase version 4 UUID.",
            );
          }
          const read = readRequest(request);
          if (!read.ok) return read;
          const access = await readAccess(tx, who.organizationId, who.actor, { lock: true });
          if (!access.ok) return access;
          const checker = new RecordAccess(tx, who.organizationId, access.value, "write");
          await checker.settle();
          // The item's row lock: two orders set at once take turns.
          if ((await lockRecord(tx, who.organizationId, recordId, "no_key_update")) === undefined) {
            return noSuchRecord();
          }
          const place = await readRecordPlace(tx, who.organizationId, recordId);
          if (place === undefined) return noSuchRecord();
          const position = {
            kind: place.kind,
            id: recordId,
            parentId: place.parentId,
            represents: place.represents,
            siteId: place.siteId,
          };
          const seen = await checker.onRecord(position, []);
          if (seen) return seen;
          if ((await checker.onRecord(position, [], editPermissions(place.kind))) !== undefined) {
            return NOT_PERMITTED();
          }
          // Each named scan: a scan of this item the person can see.
          for (const scanId of read.scans) {
            const scan = await readRecordPlace(tx, who.organizationId, scanId);
            if (scan?.kind !== "digital_asset" || scan.represents !== recordId) return NOT_A_SCAN();
            const hidden = await checker.onRecord(
              {
                kind: scan.kind,
                id: scanId,
                parentId: scan.parentId,
                represents: scan.represents,
                siteId: scan.siteId,
              },
              [],
            );
            if (hidden) return NOT_A_SCAN();
          }
          const { readScanOrder, writeScanOrder } = await import("@oculus/db/on-demand");
          const before = await readScanOrder(tx, who.organizationId, recordId);
          if (read.onlyIfNone && before.length > 0) {
            return { ok: true, value: Object.freeze({ order: before, changed: false }) };
          }
          if (
            before.length === read.scans.length &&
            before.every((id, i) => id === read.scans[i])
          ) {
            return { ok: true, value: Object.freeze({ order: before, changed: false }) };
          }
          const state = await readWorkflowState(tx, who.organizationId, recordId);
          if (state?.state === "published") {
            const hook = await mayChangePublicOutput?.(tx, {
              organizationId: who.organizationId,
              actor: who.actor,
              recordId,
              change: "publish",
            });
            if (hook) return hook;
          }
          await writeScanOrder(tx, who.organizationId, recordId, read.scans, access.userId);
          return {
            ok: true,
            value: Object.freeze({ order: Object.freeze([...read.scans]), changed: true }),
          };
        },
      );
    },
  };
}
