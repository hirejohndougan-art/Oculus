/**
 * Hiding a digital asset's files from the public (T-132a, D-391; storage:
 * migration 0425). A hidden asset may still be published: its title and
 * description show, but its files are never served publicly (no download,
 * IIIF, card, thumbnail, sitemap, OAI-PMH or public API file), exactly as an
 * unpublished asset's files. The public pages' placeholder ("Available to
 * view in person") is T-132c.
 *
 * **Who.**
 * - *Hiding* takes being able to edit the asset or publish it: it only ever
 *   takes something off the public.
 * - *Showing it again* takes `records.publish` where the asset is (as
 *   publishing it does), and the deployment's `mayChangePublicOutput`.
 * - *Reading* whether it is hidden takes being able to see the asset.
 * An asset the person can't see is `unknown_record`; another kind of
 * record is `not_an_asset`. Each change is logged with who and when.
 */
import { isRecordId, issue, type OrganizationId, type RecordId } from "@oculus/core";
import {
  HIDDEN_ASSET_NOT_ASSET,
  lockRecord,
  readAssetHidden,
  readRecordPlace,
  sql,
  writeAssetHidden,
  type Queryable,
} from "@oculus/db";
import { RecordAccess, editPermissions, noSuchRecord, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** Whether an asset is hidden from the public, and what the person may do. */
export interface AssetHiddenView {
  readonly recordId: RecordId;
  readonly hidden: boolean;
  /** When it was hidden (UTC), while hidden. */
  readonly hiddenAt: string | null;
  /** Whether the person may hide it. */
  readonly canHide: boolean;
  /** Whether the person may show it again. */
  readonly canShow: boolean;
}

export interface HiddenAssetOperations {
  /** Whether a digital asset is hidden from the public. */
  assetHidden(context: unknown, recordId: unknown): Promise<ServiceResult<AssetHiddenView>>;
  /** Hides a digital asset from the public (`{ hidden: true }`), or shows it again. */
  setAssetHidden(
    context: unknown,
    recordId: unknown,
    request: unknown,
  ): Promise<ServiceResult<AssetHiddenView>>;
  /**
   * Every photo and file record of an item, however many (the staff list
   * stops at 200), and whether each is hidden: for hiding or showing them
   * all (S-3610). `unseen` counts the ones the person may not see.
   */
  itemMediaHidden(
    context: unknown,
    recordId: unknown,
  ): Promise<
    ServiceResult<{
      readonly media: readonly { readonly id: RecordId; readonly hidden: boolean }[];
      readonly unseen: number;
    }>
  >;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal =>
  refusal([], "not_permitted", "You don't have permission to do this.");
const NOT_AN_ASSET = (): ServiceRefusal =>
  refusal(["recordId"], "not_an_asset", "Only a digital asset's files are hidden from the public.");

export function hiddenAssetOperations(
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
): HiddenAssetOperations {
  /** The asset under its row lock, and what the person may do with it. */
  async function assetFor(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    recordId: unknown,
    mode: "read" | "write",
  ): Promise<
    | {
        ok: true;
        recordId: RecordId;
        userId: Parameters<typeof writeAssetHidden>[3];
        publishes: boolean;
        edits: boolean;
      }
    | ServiceRefusal
  > {
    if (!isRecordId(recordId)) {
      return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
    }
    const access = await readAccess(tx, who.organizationId, who.actor, { lock: true });
    if (!access.ok) return access;
    const checker = new RecordAccess(tx, who.organizationId, access.value, mode);
    await checker.settle();
    if (
      (await lockRecord(
        tx,
        who.organizationId,
        recordId,
        mode === "write" ? "no_key_update" : "share",
      )) === undefined
    ) {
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
    if (place.kind !== "digital_asset") return NOT_AN_ASSET();
    const publishes = (await checker.onRecord(position, ["records.publish"])) === undefined;
    const edits = (await checker.onRecord(position, [], editPermissions(place.kind))) === undefined;
    return { ok: true, recordId, userId: access.userId, publishes, edits };
  }

  async function view(
    tx: Queryable,
    organizationId: OrganizationId,
    found: { recordId: RecordId; publishes: boolean; edits: boolean },
  ): Promise<AssetHiddenView> {
    const now = await readAssetHidden(tx, organizationId, found.recordId);
    return Object.freeze({
      recordId: found.recordId,
      hidden: now.hidden,
      hiddenAt: now.hiddenAt ?? null,
      canHide: found.publishes || found.edits,
      canShow: found.publishes,
    });
  }

  return {
    itemMediaHidden(context, recordId) {
      return run("itemMediaHidden", context, async (tx, who) => {
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        const access = await readAccess(tx, who.organizationId, who.actor, { lock: true });
        if (!access.ok) return access;
        const checker = new RecordAccess(tx, who.organizationId, access.value, "read");
        if (!(await checker.allowedAmongUnlocked([recordId], [])).has(recordId)) {
          return noSuchRecord();
        }
        const rows = await tx.rows<{ id: RecordId; hidden: boolean }>(sql`
          SELECT r.id::text AS id,
                 EXISTS (SELECT 1 FROM public.hidden_assets x
                         WHERE x.organization_id = r.organization_id
                           AND x.record_id = r.id) AS hidden
          FROM public.records r
          WHERE r.organization_id = ${who.organizationId}::uuid
            AND r.represents_id = ${recordId}::uuid
            AND r.kind = 'digital_asset'
          ORDER BY r.created_at, r.id`);
        const seen = await checker.allowedAmongUnlocked(
          rows.map((r) => r.id),
          [],
        );
        const media = rows.filter((r) => seen.has(r.id));
        return {
          ok: true,
          value: Object.freeze({
            media: Object.freeze(media.map((r) => Object.freeze({ id: r.id, hidden: r.hidden }))),
            unseen: rows.length - media.length,
          }),
        };
      });
    },

    assetHidden(context, recordId) {
      return run("assetHidden", context, async (tx, who) => {
        const found = await assetFor(tx, who, recordId, "read");
        if (!found.ok) return found;
        return { ok: true, value: await view(tx, who.organizationId, found) };
      });
    },

    setAssetHidden(context, recordId, request) {
      return run("setAssetHidden", context, async (tx, who) => {
        if (!hasOnly(request, ["hidden"]) || typeof own(request, "hidden") !== "boolean") {
          return refusal(
            ["request"],
            "invalid_request",
            "Give { hidden: true } or { hidden: false }.",
          );
        }
        const hidden = own(request, "hidden") === true;
        const found = await assetFor(tx, who, recordId, "write");
        if (!found.ok) return found;
        if (hidden ? !(found.publishes || found.edits) : !found.publishes) return NOT_PERMITTED();
        if (!hidden) {
          const hook = await mayChangePublicOutput?.(tx, {
            organizationId: who.organizationId,
            actor: who.actor,
            recordId: found.recordId,
            change: "publish",
          });
          if (hook) return hook;
        }
        try {
          await writeAssetHidden(tx, who.organizationId, found.recordId, found.userId, hidden);
        } catch (error) {
          const constraint = (error as { constraint?: unknown } | null)?.constraint;
          if (constraint === HIDDEN_ASSET_NOT_ASSET) return NOT_AN_ASSET();
          throw error;
        }
        return { ok: true, value: await view(tx, who.organizationId, found) };
      });
    },
  };
}
