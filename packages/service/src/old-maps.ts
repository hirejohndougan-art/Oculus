/**
 * Old maps laid over today's (Time Machine, T-215, D-1465), for staff: the
 * pictures of an item (or of one scan) and, for each lined up with the ground,
 * what it covers and whether visitors may see it.
 *
 * **Reading** takes being able to see each scan. **Changing** one takes
 * `records.edit` on the scan that holds the picture; when that scan is
 * published and the change is one visitors would see, also the deployment's
 * `mayChangePublicOutput`, as for a picture's adjustments. A new old map is
 * never shown until someone turns it on. An annotation made for a picture of
 * another shape, or for another file here, is refused (core's old-maps.ts):
 * the picture's size is read as visitors get it, turned and cropped.
 *
 * STAFF ONLY. Every change is in the change log (1465's events).
 */
import { isRecordId, issue, type OrganizationId, type RecordId } from "@oculus/core";
import {
  fitDistance,
  groundBounds,
  groundSize,
  readGeoreference,
  sameShape,
  type GroundBounds,
} from "@oculus/core/old-maps";
import {
  listStoredFiles,
  lockRecord,
  readImageAdjustments,
  readWorkflowState,
  type Queryable,
} from "@oculus/db";
import {
  oldMapPictures,
  removeOldMap,
  saveOldMap,
  type OldMapAction,
  type OldMapPicture,
} from "@oculus/db/on-demand";
import { RecordAccess, noSuchRecord, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { FileStore } from "./file-store.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A picture as staff see it. */
export interface OldMapView {
  readonly fileId: string;
  readonly assetId: string;
  readonly assetTitle: string;
  readonly name: string;
  readonly canEdit: boolean;
  /** Its old map; none when it isn't lined up. */
  readonly map?: {
    readonly shown: boolean;
    readonly savedAt: string;
    /** How many maps are on the picture, and all their control points. */
    readonly sheets: number;
    readonly points: number;
    readonly bounds: GroundBounds;
    /** How wide and tall it is on the ground, in meters. */
    readonly across: number;
    readonly down: number;
    /** How far its points are from a straight fit, on average, in meters. */
    readonly fit: number;
    /** The picture was turned or cropped since, so it isn't laid over anything. */
    readonly outOfDate?: true;
  };
  /** 0 when there is none; also set for a stored one that no longer reads. */
  readonly version: number;
}

export interface OldMapOperations {
  oldMaps(context: unknown, recordId: unknown): Promise<ServiceResult<readonly OldMapView[]>>;
  /** `{ annotation?, shown?, expectedVersion }`: the annotation as pasted (its JSON text). */
  saveOldMap(context: unknown, fileId: unknown, input: unknown): Promise<ServiceResult<OldMapView>>;
  removeOldMap(
    context: unknown,
    fileId: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<null>>;
}

type MayChange = (
  tx: Queryable,
  request: {
    readonly organizationId: OrganizationId;
    readonly actor: string;
    readonly recordId: RecordId;
    readonly change: "publish" | "withdraw";
  },
) => Promise<ServiceRefusal | undefined>;

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_FILE = (): ServiceRefusal =>
  refusal(["fileId"], "unknown_file", "There is no such picture.");
const CHANGED = (): ServiceRefusal =>
  refusal(
    ["expectedVersion"],
    "version_conflict",
    "Someone else changed this old map. Open it again to see their change.",
  );

export function oldMapOperations(
  run: Runner,
  store: FileStore | undefined,
  mayChangePublicOutput?: MayChange,
): OldMapOperations {
  /** The picture's size as its image service gives it: adjusted, never capped (the shape is the same). */
  async function sizeOf(
    tx: Queryable,
    organizationId: OrganizationId,
    picture: OldMapPicture,
  ): Promise<{ width: number; height: number } | "too_large" | undefined> {
    if (store === undefined) return undefined;
    const file = (await listStoredFiles(tx, organizationId, picture.assetId)).find(
      (f) => f.id === picture.fileId,
    );
    if (file === undefined) return undefined;
    const adjust = (await readImageAdjustments(tx, organizationId, picture.assetId)).get(
      picture.fileId,
    )?.adjust;
    const { iiifInformation } = await import("./iiif-images.js");
    const info = await iiifInformation(
      store,
      {
        organizationId,
        sha256: file.sha256,
        size: file.size,
        mediaType: file.mediaType,
        ...(adjust === undefined ? {} : { adjust }),
      },
      "https://picture.invalid/iiif",
    );
    if (info.ok) return { width: info.value.width, height: info.value.height };
    return info.problem === "too_large" ? "too_large" : undefined;
  }

  async function view(
    tx: Queryable,
    organizationId: OrganizationId,
    picture: OldMapPicture,
    canEdit: boolean,
  ): Promise<OldMapView> {
    const g = picture.georeference;
    const size = g === undefined ? undefined : await sizeOf(tx, organizationId, picture);
    const bounds = g === undefined ? undefined : groundBounds(g);
    return Object.freeze({
      fileId: picture.fileId,
      assetId: picture.assetId,
      assetTitle: picture.assetTitle,
      name: picture.name,
      canEdit,
      version: picture.version,
      ...(g === undefined || bounds === undefined
        ? {}
        : {
            map: Object.freeze({
              shown: picture.shown,
              savedAt: picture.savedAt ?? "",
              sheets: g.maps.length,
              points: g.maps.reduce((sum, m) => sum + m.points.length, 0),
              bounds,
              ...groundSize(bounds),
              fit: fitDistance(g),
              // One whose picture can't be read now isn't called out of date.
              ...(typeof size === "object" && !sameShape(size, g)
                ? { outOfDate: true as const }
                : {}),
            }),
          }),
    });
  }

  /** The picture, its scan's row locked, for someone who may change it. */
  async function editable(
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    fileId: unknown,
  ) {
    const access = await readAccess(tx, who.organizationId, who.actor, { lock: true });
    if (!access.ok) return access;
    if (!isRecordId(fileId)) return UNKNOWN_FILE();
    const { taggableFile } = await import("@oculus/db/on-demand");
    const file = await taggableFile(tx, who.organizationId, fileId);
    if (file === undefined || !isRecordId(file.assetId)) return UNKNOWN_FILE();
    const assetId = file.assetId;
    const checker = new RecordAccess(tx, who.organizationId, access.value);
    const may = await checker.allowsUnlocked(assetId, ["records.edit"]);
    if (may?.allowed !== true) {
      // Seen but not editable says "not permitted"; not seen at all says "no such picture".
      const seen = may === undefined ? undefined : await checker.allowsUnlocked(assetId, []);
      return seen?.allowed === true
        ? refusal([], "not_permitted", "You don't have permission to do this.")
        : UNKNOWN_FILE();
    }
    if ((await lockRecord(tx, who.organizationId, assetId, "no_key_update")) === undefined) {
      return UNKNOWN_FILE();
    }
    const picture = (await oldMapPictures(tx, who.organizationId, assetId)).find(
      (p) => p.fileId === fileId,
    );
    if (picture === undefined) return UNKNOWN_FILE();
    return { ok: true as const, picture, userId: access.userId };
  }

  /** A change visitors would see at once needs the publish hook's leave (D-076). */
  async function publicLeave(
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
    recordId: RecordId,
  ): Promise<ServiceRefusal | undefined> {
    const state = await readWorkflowState(tx, who.organizationId, recordId);
    if (state?.state !== "published") return undefined;
    return mayChangePublicOutput?.(tx, { ...who, recordId, change: "publish" });
  }

  const versionIn = (value: unknown): value is number =>
    typeof value === "number" && Number.isInteger(value) && value >= 0 && value < 2 ** 31 - 1;

  return {
    oldMaps(context, recordId) {
      return run("oldMaps", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!isRecordId(recordId)) return noSuchRecord();
        const checker = new RecordAccess(tx, who.organizationId, access.value, "read");
        if ((await checker.allowsUnlocked(recordId, []))?.allowed !== true) return noSuchRecord();
        const pictures = await oldMapPictures(tx, who.organizationId, recordId);
        const assets = [...new Set(pictures.map((p) => p.assetId))];
        const seen = await checker.allowedAmongUnlocked(assets, []);
        const edits = await checker.allowedAmongUnlocked(assets, ["records.edit"]);
        const views: OldMapView[] = [];
        for (const p of pictures) {
          if (seen.has(p.assetId)) {
            views.push(await view(tx, who.organizationId, p, edits.has(p.assetId)));
          }
        }
        return { ok: true, value: Object.freeze(views) };
      });
    },

    saveOldMap(context, fileId, input) {
      return run("saveOldMap", context, async (tx, who): Promise<ServiceResult<OldMapView>> => {
        const annotation = own(input, "annotation");
        const shown = own(input, "shown");
        const expected = own(input, "expectedVersion");
        if (
          !hasOnly(input, ["annotation", "shown", "expectedVersion"]) ||
          (annotation !== undefined && typeof annotation !== "string") ||
          (shown !== undefined && typeof shown !== "boolean") ||
          (annotation === undefined && shown === undefined)
        ) {
          return refusal([], "invalid_input", "Send { annotation?, shown?, expectedVersion }.");
        }
        if (!versionIn(expected)) {
          return refusal(
            ["expectedVersion"],
            "invalid_version",
            "Name the version you started from: 0 for a new old map.",
          );
        }
        const found = await editable(tx, who, fileId);
        if (!found.ok) return found;
        const { picture, userId } = found;
        if (picture.version !== expected) return CHANGED();
        if (annotation === undefined && picture.georeference === undefined) {
          return refusal([], "not_lined_up", "Add the map's annotation first.");
        }
        let georeference:
          Extract<ReturnType<typeof readGeoreference>, { ok: true }>["value"] | undefined;
        if (annotation !== undefined) {
          const size = await sizeOf(tx, who.organizationId, picture);
          if (size === "too_large") {
            return refusal(
              ["annotation"],
              "picture_too_large",
              "This picture is larger than Oculus can show, so it can't be laid over a map.",
            );
          }
          if (size === undefined) {
            return refusal(["annotation"], "no_picture", "The picture can't be read just now.");
          }
          const read = readGeoreference(annotation, size, picture.fileId);
          if (!read.ok) {
            return {
              ok: false,
              issues: read.issues.map((i) => ({ ...i, path: ["annotation", ...i.path] })),
            };
          }
          georeference = read.value;
        }
        const next = shown ?? picture.shown;
        if (next || picture.shown) {
          const no = await publicLeave(tx, who, picture.assetId);
          if (no) return no;
        }
        const actions: OldMapAction[] = [
          ...(georeference === undefined ? [] : ["lined_up" as const]),
          ...(next === picture.shown ? [] : [next ? ("shown" as const) : ("hidden" as const)]),
        ];
        const saved = await saveOldMap(tx, who.organizationId, picture, userId, {
          expected,
          ...(georeference === undefined ? {} : { georeference }),
          shown: next,
          actions,
        });
        if (!saved) return CHANGED();
        const after = (await oldMapPictures(tx, who.organizationId, picture.assetId)).find(
          (p) => p.fileId === picture.fileId,
        );
        if (after === undefined) return UNKNOWN_FILE();
        return { ok: true, value: await view(tx, who.organizationId, after, true) };
      });
    },

    removeOldMap(context, fileId, expectedVersion) {
      return run("removeOldMap", context, async (tx, who): Promise<ServiceResult<null>> => {
        const found = await editable(tx, who, fileId);
        if (!found.ok) return found;
        const { picture, userId } = found;
        if (picture.version === 0 || !versionIn(expectedVersion)) return UNKNOWN_FILE();
        if (picture.shown) {
          const no = await publicLeave(tx, who, picture.assetId);
          if (no) return no;
        }
        const gone = await removeOldMap(tx, who.organizationId, picture, userId, expectedVersion);
        return gone ? { ok: true, value: null } : CHANGED();
      });
    },
  };
}
