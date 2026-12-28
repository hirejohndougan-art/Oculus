/**
 * Image adjustments (S-437b, D-430; storage: migration 0546): rotate, flip,
 * crop and tone fixes for a digital asset's image files, kept as a recipe
 * per file and never written into the file. Thumbnails, IIIF sizes and
 * tiles and `info.json` show the file adjusted (S-437a, S-437b2); the
 * original's download stays the master.
 *
 * **Who.**
 * - *Reading* a record's adjustments takes being able to see the asset.
 * - *Changing* them takes being able to edit the asset; on a published
 *   asset, also the deployment's `mayChangePublicOutput` (a change the
 *   public sees at once, D-430). `canAdjust` says so by the person's roles
 *   (S-1714), so nobody is offered tools whose Save is always refused.
 * An asset the person can't see is `unknown_record`; another kind of record
 * is `not_an_asset`; a file that isn't one of the asset's images is
 * `unknown_file`. Each change is logged with who and when, and the recipe
 * it set.
 *
 * **What a change says** (`setImageAdjustments`): which files (`fileId`,
 * or `all: true` for every image file of the asset, as for a whole set of
 * scans turned the wrong way), and exactly one of
 * - `adjust`: the whole recipe (core's `parseImageAdjustment`), as the
 *   staff screen sends it after a preview;
 * - `steps`: rotate and flip steps done on top of each file's recipe
 *   (`rotate_left`, `rotate_right`, `rotate_180`, `flip_horizontal`,
 *   `flip_vertical`); a file with a crop is refused (`crop_set`): turning a
 *   crop needs the image's size, so the screen sends the whole recipe;
 * - `reset: true`: back to the original.
 *
 * A crop is in the picture's own pixels, so one that reaches past the edge
 * of any picture it is given for is refused (`crop_outside`, S-1715): that
 * picture could be shown nowhere, not even to the public.
 */
import { isRecordId, issue, type OrganizationId, type RecordId } from "@oculus/core";
import {
  adjustedImageSize,
  applyImageSteps,
  IMAGE_ORIENTATION_STEPS,
  NO_IMAGE_ADJUSTMENT,
  parseImageAdjustment,
  type ImageAdjustment,
  type ImageOrientationStep,
} from "@oculus/core/image-adjustments";
import {
  IMAGE_ADJUSTMENT_NOT_IMAGE,
  listStoredFiles,
  lockRecord,
  readImageAdjustments,
  readRecordPlace,
  readWorkflowState,
  writeImageAdjustment,
  type Queryable,
  type StoredFile,
} from "@oculus/db";
import { RecordAccess, editPermissions, noSuchRecord, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { FileStore } from "./file-store.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The image types a recipe applies to: the decoders' (thumbnail-worker.ts's `THUMBNAIL_TYPES`). */
const IMAGE_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

/** The most steps one change may carry. */
export const MAX_IMAGE_STEPS = 8;

/** One image file of the asset and its adjustments. */
export interface ImageFileAdjustment {
  readonly fileId: string;
  readonly mediaType: string;
  /** The recipe, or null for none (the file as uploaded). */
  readonly adjust: ImageAdjustment | null;
  /** When it was last set (UTC), or null for none. */
  readonly adjustedAt: string | null;
}

/** A digital asset's image files' adjustments, and what the person may do. */
export interface ImageAdjustmentsView {
  readonly recordId: RecordId;
  readonly files: readonly ImageFileAdjustment[];
  /** Whether the person may change them. */
  readonly canAdjust: boolean;
}

export interface ImageAdjustmentOperations {
  /** A digital asset's image files and their adjustments. */
  imageAdjustments(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<ImageAdjustmentsView>>;
  /** Sets, steps or resets one file's or every image file's adjustments. */
  setImageAdjustments(
    context: unknown,
    recordId: unknown,
    request: unknown,
  ): Promise<ServiceResult<ImageAdjustmentsView>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal =>
  refusal([], "not_permitted", "You don't have permission to do this.");
const NOT_AN_ASSET = (): ServiceRefusal =>
  refusal(["recordId"], "not_an_asset", "Only a digital asset's pictures are adjusted.");
const UNKNOWN_FILE = (): ServiceRefusal =>
  refusal(["fileId"], "unknown_file", "This item has no such picture.");
const INVALID = (): ServiceRefusal =>
  refusal(
    ["request"],
    "invalid_request",
    "Give fileId or all: true, and one of adjust, steps or reset: true.",
  );

type Change =
  | { readonly kind: "adjust"; readonly adjust: ImageAdjustment }
  | { readonly kind: "steps"; readonly steps: readonly ImageOrientationStep[] }
  | { readonly kind: "reset" };

/** The request read, or why not. */
function readRequest(
  request: unknown,
): { ok: true; fileId: string | undefined; change: Change } | ServiceRefusal {
  if (!hasOnly(request, ["fileId", "all", "adjust", "steps", "reset"])) return INVALID();
  const fileId = own(request, "fileId");
  const all = own(request, "all");
  if ((fileId === undefined) === (all === undefined)) return INVALID();
  if (all !== undefined && all !== true) return INVALID();
  if (fileId !== undefined && typeof fileId !== "string") return INVALID();
  const adjust = own(request, "adjust");
  const steps = own(request, "steps");
  const reset = own(request, "reset");
  const given = [adjust, steps, reset].filter((v) => v !== undefined).length;
  if (given !== 1) return INVALID();
  const file = typeof fileId === "string" ? fileId : undefined;
  if (reset !== undefined) {
    return reset === true ? { ok: true, fileId: file, change: { kind: "reset" } } : INVALID();
  }
  if (steps !== undefined) {
    if (
      !Array.isArray(steps) ||
      steps.length < 1 ||
      steps.length > MAX_IMAGE_STEPS ||
      !steps.every((s) => (IMAGE_ORIENTATION_STEPS as readonly unknown[]).includes(s))
    ) {
      return refusal(
        ["steps"],
        "invalid_steps",
        `Steps are 1 to ${String(MAX_IMAGE_STEPS)} of: ${IMAGE_ORIENTATION_STEPS.join(", ")}.`,
      );
    }
    return {
      ok: true,
      fileId: file,
      change: { kind: "steps", steps: steps as ImageOrientationStep[] },
    };
  }
  const parsed = parseImageAdjustment(adjust);
  if (!parsed.ok) {
    return { ok: false, issues: parsed.issues.map((i) => ({ ...i, path: ["adjust", ...i.path] })) };
  }
  return { ok: true, fileId: file, change: { kind: "adjust", adjust: parsed.value } };
}

export function imageAdjustmentOperations(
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
  /** Where the pictures are kept, to know how large each is. */
  store?: FileStore,
): ImageAdjustmentOperations {
  /** Whether the recipe's crop lies within every one of these pictures whose size can be read. */
  async function cropFits(
    organizationId: OrganizationId,
    files: readonly StoredFile[],
    adjust: ImageAdjustment,
  ): Promise<boolean> {
    if (store === undefined) return true;
    // Loaded only for a crop: the thumbnails' own reading of a picture's size.
    const { imageDimensions, THUMBNAIL_HEADER_BYTES } = await import("./thumbnail-worker.js");
    for (const file of files) {
      const head = await store.readContent(
        organizationId,
        file.sha256,
        file.size,
        THUMBNAIL_HEADER_BYTES,
      );
      const size = head === undefined ? undefined : imageDimensions(file.mediaType, head);
      if (size === undefined || size.width < 1 || size.height < 1) continue;
      if (adjustedImageSize(adjust, size) === undefined) return false;
    }
    return true;
  }

  /** The asset's files that take a recipe. */
  async function pictures(
    tx: Queryable,
    organizationId: OrganizationId,
    recordId: RecordId,
  ): Promise<StoredFile[]> {
    return (await listStoredFiles(tx, organizationId, recordId)).filter((f) =>
      IMAGE_TYPES.has(f.mediaType),
    );
  }

  /** The asset under its row lock, and whether the person may change it. */
  async function assetFor(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    recordId: unknown,
    mode: "read" | "write",
  ): Promise<
    | {
        ok: true;
        recordId: RecordId;
        userId: Parameters<typeof writeImageAdjustment>[4];
        edits: boolean;
        /** Whether the tools are offered: `edits`, and on a published asset `records.publish`. */
        offers: boolean;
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
    const edits = (await checker.onRecord(position, [], editPermissions(place.kind))) === undefined;
    const offers =
      edits &&
      ((await readWorkflowState(tx, who.organizationId, recordId))?.state !== "published" ||
        (await checker.onRecord(position, ["records.publish"])) === undefined);
    return { ok: true, recordId, userId: access.userId, edits, offers };
  }

  async function view(
    tx: Queryable,
    organizationId: OrganizationId,
    found: { recordId: RecordId; offers: boolean },
  ): Promise<ImageAdjustmentsView> {
    const files = await pictures(tx, organizationId, found.recordId);
    const stored = await readImageAdjustments(tx, organizationId, found.recordId);
    return Object.freeze({
      recordId: found.recordId,
      files: Object.freeze(
        files.map((f) => {
          const s = stored.get(f.id);
          return Object.freeze({
            fileId: f.id,
            mediaType: f.mediaType,
            adjust: s?.adjust ?? null,
            adjustedAt: s?.adjustedAt ?? null,
          });
        }),
      ),
      canAdjust: found.offers,
    });
  }

  return {
    imageAdjustments(context, recordId) {
      return run("imageAdjustments", context, async (tx, who) => {
        const found = await assetFor(tx, who, recordId, "read");
        if (!found.ok) return found;
        return { ok: true, value: await view(tx, who.organizationId, found) };
      });
    },

    setImageAdjustments(context, recordId, request) {
      return run("setImageAdjustments", context, async (tx, who) => {
        const read = readRequest(request);
        if (!read.ok) return read;
        const found = await assetFor(tx, who, recordId, "write");
        if (!found.ok) return found;
        if (!found.edits) return NOT_PERMITTED();
        const before = await view(tx, who.organizationId, found);
        const targets =
          read.fileId === undefined
            ? before.files
            : before.files.filter((f) => f.fileId === read.fileId);
        if (targets.length === 0) return UNKNOWN_FILE();
        if (read.change.kind === "adjust" && read.change.adjust.crop !== undefined) {
          const chosen = new Set(targets.map((f) => f.fileId));
          const files = await pictures(tx, who.organizationId, found.recordId);
          if (
            !(await cropFits(
              who.organizationId,
              files.filter((f) => chosen.has(f.id)),
              read.change.adjust,
            ))
          ) {
            return refusal(
              ["adjust", "crop"],
              "crop_outside",
              "The crop reaches past the edge of at least one of these pictures. Save it for one picture at a time, or take the crop off.",
            );
          }
        }
        const next = new Map<string, ImageAdjustment | undefined>();
        for (const file of targets) {
          const now = file.adjust ?? NO_IMAGE_ADJUSTMENT;
          const change = read.change;
          if (change.kind === "reset") next.set(file.fileId, undefined);
          else if (change.kind === "adjust") next.set(file.fileId, change.adjust);
          else {
            if (now.crop !== undefined) {
              return refusal(
                ["steps"],
                "crop_set",
                "This picture is cropped: send the whole adjustment instead of steps.",
              );
            }
            next.set(file.fileId, applyImageSteps(now, change.steps));
          }
        }
        const state = await readWorkflowState(tx, who.organizationId, found.recordId);
        if (state?.state === "published") {
          const hook = await mayChangePublicOutput?.(tx, {
            organizationId: who.organizationId,
            actor: who.actor,
            recordId: found.recordId,
            change: "publish",
          });
          if (hook) return hook;
        }
        try {
          for (const [fileId, adjust] of next) {
            await writeImageAdjustment(
              tx,
              who.organizationId,
              found.recordId,
              fileId,
              found.userId,
              adjust,
            );
          }
        } catch (error) {
          const constraint = (error as { constraint?: unknown } | null)?.constraint;
          if (constraint === IMAGE_ADJUSTMENT_NOT_IMAGE) return UNKNOWN_FILE();
          throw error;
        }
        return { ok: true, value: await view(tx, who.organizationId, found) };
      });
    },
  };
}
