/**
 * Image rights (T-158b, D-432; storage: migration 0547): a largest public
 * side and a watermark for a site, or for a record (an item, a collection
 * or a digital asset). The nearest applies to a digital asset's pictures:
 * the asset's own, else the record it represents, else its collections up
 * the arrangement, else the site's, else none (full size, no watermark).
 *
 * **Who.** A record's: seeing the record to read them, and
 * `records.publish` on it to change them (they decide what the public sees
 * of everything below it). A site's: any grant on the site to read them,
 * `site.settings` on it to change them, like its other settings (D-169).
 * Another organization's site or record, or one out of sight, answers as
 * one that doesn't exist.
 *
 * **What.** `{ largestSide, watermark }`, either `null` (or absent) for not
 * set: core's `parseImageRights` checks them. Live at once, and logged.
 */
import {
  isRecordId,
  isSiteId,
  issue,
  permits,
  type OrganizationId,
  type SiteId,
} from "@oculus/core";
import { parseImageRights, type ImageRights } from "@oculus/core/image-rights";
import {
  effectiveImageRights,
  lockRecord,
  readImageRights,
  readRecordPlace,
  siteOfOrganization,
  writeImageRights,
  type ImageRightsTarget,
  type Queryable,
} from "@oculus/db";
import { RecordAccess, noSuchRecord, readAccess } from "./access.js";
import { hasOnly, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A site's or record's image rights as its staff see them. */
export interface ImageRightsView {
  readonly target: "site" | "record";
  readonly id: string;
  /** What is set here; `null` for each that isn't. */
  readonly largestSide: number | null;
  readonly watermark: ImageRights["watermark"] | null;
  /** When they were last set (UTC), or null for never. */
  readonly setAt: string | null;
  /**
   * What applies to the pictures here (D-436): these, else the nearest
   * above (a record's collections, then its site's); `{}` for full size and
   * no watermark.
   */
  readonly applies: ImageRights;
  /** Whether the person may change them. */
  readonly canChange: boolean;
}

export interface ImageRightsOperations {
  /** A site's (`{ siteId }`) or a record's (`{ recordId }`) image rights. */
  imageRights(context: unknown, target: unknown): Promise<ServiceResult<ImageRightsView>>;
  /** Sets them (`{ largestSide, watermark }`, null for not set); live at once, logged. */
  setImageRights(
    context: unknown,
    target: unknown,
    rights: unknown,
  ): Promise<ServiceResult<ImageRightsView>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
const NOT_PERMITTED = (): ServiceRefusal =>
  refusal([], "not_permitted", "You don't have permission to do this.");
const BAD_TARGET = (): ServiceRefusal =>
  refusal(["target"], "invalid_request", "Give a siteId or a recordId.");

/** Kinds of record image rights are set on (0547's check). */
const RIGHTS_KINDS = new Set(["digital_asset", "object", "archival_unit"]);

export function imageRightsOperations(run: Runner): ImageRightsOperations {
  /** The target, whether the person may see it (else a refusal) and change it. */
  async function targetFor(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    target: unknown,
    mode: "read" | "write",
  ): Promise<
    | {
        ok: true;
        target: ImageRightsTarget;
        canChange: boolean;
        userId: Parameters<typeof writeImageRights>[3];
        /** The record's site, for what applies (records only). */
        siteId?: SiteId;
      }
    | ServiceRefusal
  > {
    if (typeof target !== "object" || target === null || Array.isArray(target)) {
      return BAD_TARGET();
    }
    const t = target as Record<string, unknown>;
    const keys = Object.keys(t);
    if (keys.length !== 1 || (keys[0] !== "siteId" && keys[0] !== "recordId")) {
      return BAD_TARGET();
    }
    const access = await readAccess(tx, who.organizationId, who.actor, { lock: true });
    if (!access.ok) return access;
    if (keys[0] === "siteId") {
      const siteId = t.siteId;
      if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
        return UNKNOWN_SITE();
      }
      const onSite =
        access.value.systemManager ||
        access.value.grants.some((g) => g.siteId === null || g.siteId === siteId);
      if (!onSite) return UNKNOWN_SITE();
      const canChange = permits(access.value, "site.settings", { on: "site", siteId });
      return {
        ok: true,
        target: { kind: "site", id: siteId },
        canChange,
        userId: access.userId,
      };
    }
    const recordId = t.recordId;
    if (!isRecordId(recordId)) {
      return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
    }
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
      ...(place.siteId === null ? {} : { siteId: place.siteId }),
    };
    const seen = await checker.onRecord(position, []);
    if (seen) return seen;
    if (!RIGHTS_KINDS.has(place.kind)) {
      return refusal(
        ["recordId"],
        "not_for_pictures",
        "Image rights are set on an item, a collection or a digital asset.",
      );
    }
    const canChange = (await checker.onRecord(position, [], ["records.publish"])) === undefined;
    return {
      ok: true,
      target: { kind: "record", id: recordId },
      canChange,
      userId: access.userId,
      ...(place.siteId === null ? {} : { siteId: place.siteId }),
    };
  }

  async function view(
    tx: Queryable,
    organizationId: OrganizationId,
    found: { target: ImageRightsTarget; canChange: boolean; siteId?: SiteId },
  ): Promise<ImageRightsView> {
    const stored = await readImageRights(tx, organizationId, found.target);
    const applies =
      found.target.kind === "site"
        ? (stored?.rights ?? {})
        : found.siteId === undefined
          ? (stored?.rights ?? {})
          : await effectiveImageRights(tx, organizationId, found.siteId, found.target.id);
    return Object.freeze({
      target: found.target.kind,
      id: found.target.id,
      largestSide: stored?.rights.largestSide ?? null,
      watermark: stored?.rights.watermark ?? null,
      setAt: stored?.setAt ?? null,
      applies,
      canChange: found.canChange,
    });
  }

  return {
    imageRights(context, target) {
      return run("imageRights", context, async (tx, who) => {
        const found = await targetFor(tx, who, target, "read");
        if (!found.ok) return found;
        return { ok: true, value: await view(tx, who.organizationId, found) };
      });
    },

    setImageRights(context, target, rights) {
      return run("setImageRights", context, async (tx, who) => {
        if (!hasOnly(rights, ["largestSide", "watermark"])) {
          return refusal(
            ["rights"],
            "invalid_request",
            "Give largestSide and watermark, each null for not set.",
          );
        }
        const parsed = parseImageRights(rights);
        if (!parsed.ok) return parsed;
        const found = await targetFor(tx, who, target, "write");
        if (!found.ok) return found;
        if (!found.canChange) {
          return found.target.kind === "site" ? UNKNOWN_SITE() : NOT_PERMITTED();
        }
        await writeImageRights(tx, who.organizationId, found.target, found.userId, parsed.value);
        return { ok: true, value: await view(tx, who.organizationId, found) };
      });
    },
  };
}
