/**
 * A record's own position on a map (S-493 part a, D-637; storage: migration
 * 0628; the public map's rules: D-484). Loaded on first use, never at
 * start-up.
 *
 * **What.** One point per record of any kind but a place (a place keeps its
 * coordinates in its own fields): a latitude, a longitude and how exactly a
 * public map may show it: `exact`, `blurred` (at the middle of its 0.01
 * degree cell, about a kilometre: a grave, a find site, a private house) or
 * `hidden` (never on a public map). A public map shows only records public
 * on its site, through `public_record_points`.
 *
 * **Who.** Reading it takes being able to see the record; setting, changing
 * or taking it off takes being able to edit or publish it while it isn't
 * published. On a published record a change is before the public at once,
 * so it takes `records.publish` where the record is and passes the
 * deployment's `mayChangePublicOutput` ("publish"), as its TK Labels do. A
 * record the person can't see is `unknown_record`.
 *
 * **The map it is picked on** (S-493b, D-640). `recordPositionMap` gives the
 * System settings' tile provider (D-179; null for none) and, for a record
 * that links to a place with coordinates the person may see, that place as
 * where the map opens. Only for someone who may change the position.
 *
 * **A place's map** (T-210i). `placeMap` gives the same provider for the
 * place form, a new place's too: its point is saved with the record, never
 * here. For anyone who may make or change records somewhere.
 */
import {
  holdsAnywhere,
  isRecordId,
  issue,
  mapTilesOf,
  validateMapTiles,
  type MapTiles,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import {
  lockRecord,
  readRecordPlace,
  readSystemSettings,
  readWorkflowState,
  type Queryable,
} from "@oculus/db";
import {
  deleteRecordPosition,
  isRecordPositionPrecision,
  readLinkedPlacePoints,
  readRecordPosition,
  saveRecordPosition,
  type RecordPosition,
} from "@oculus/db/on-demand";
import { RecordAccess, editPermissions, noSuchRecord, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A record's position as staff see it, and whether the person may change it. */
export interface RecordPositionView {
  readonly recordId: RecordId;
  readonly position: RecordPosition | null;
  readonly canChange: boolean;
}

/** What the position picker draws: the tile provider, and where to open. */
export interface RecordPositionMap {
  /** Null when the install has no maps, or its stored provider can't be used. */
  readonly tiles: MapTiles | null;
  /** The first place the record links to that the person may see and that has coordinates. */
  readonly linkedPlace: { readonly latitude: number; readonly longitude: number } | null;
}

/** What the place form's picker draws (T-210i). */
export type PlaceMap = Pick<RecordPositionMap, "tiles">;

export interface RecordPositionOperations {
  /** The record's own position (or null), for anyone who may see the record. */
  recordPosition(context: unknown, recordId: unknown): Promise<ServiceResult<RecordPositionView>>;
  /** The map to pick the record's position on, for anyone who may change it. */
  recordPositionMap(context: unknown, recordId: unknown): Promise<ServiceResult<RecordPositionMap>>;
  /** The map to pick a place's point on, saved or new, for anyone who makes or changes records. */
  placeMap(context: unknown): Promise<ServiceResult<PlaceMap>>;
  /**
   * `{ position: { latitude, longitude, precision? } }` sets or changes it
   * (precision `exact` when left out); `{ position: null }` takes it off.
   */
  setRecordPosition(
    context: unknown,
    recordId: unknown,
    request: unknown,
  ): Promise<ServiceResult<RecordPositionView>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal =>
  refusal([], "not_permitted", "You don't have permission to do this.");
const A_PLACE = (): ServiceRefusal =>
  refusal(
    ["recordId"],
    "place_has_coordinates",
    "A place keeps its position in its own coordinates field.",
  );
const INVALID = (): ServiceRefusal =>
  refusal(
    ["request"],
    "invalid_request",
    "Give { position: { latitude, longitude, precision? } } or { position: null }.",
  );

/** A checked position from a request, or why not. */
function checkedPosition(value: unknown):
  | {
      ok: true;
      value: { latitude: number; longitude: number; precision: RecordPosition["precision"] };
    }
  | ServiceRefusal {
  if (!hasOnly(value, ["latitude", "longitude", "precision"])) return INVALID();
  const latitude = own(value, "latitude");
  const longitude = own(value, "longitude");
  const precision = own(value, "precision") ?? "exact";
  if (
    typeof latitude !== "number" ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90
  ) {
    return refusal(
      ["position", "latitude"],
      "invalid_latitude",
      "A latitude is a number from -90 to 90.",
    );
  }
  if (
    typeof longitude !== "number" ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    return refusal(
      ["position", "longitude"],
      "invalid_longitude",
      "A longitude is a number from -180 to 180.",
    );
  }
  if (!isRecordPositionPrecision(precision)) {
    return refusal(
      ["position", "precision"],
      "invalid_precision",
      "A position is exact, blurred or hidden.",
    );
  }
  return { ok: true, value: { latitude, longitude, precision } };
}

/** Any of these, anywhere, may meet a place's form with its fields open. */
const PLACE_WORK = ["records.create", "records.edit", "records.publish"] as const;

/** The System settings' tile provider; null for none, or one that can't be used. */
async function provider(tx: Queryable): Promise<MapTiles | null> {
  const stored = await readSystemSettings(tx);
  // Checked again in full: a provider stored before S-399's rule draws no map.
  const tiles = stored.ok ? validateMapTiles(mapTilesOf(stored.value.settings)) : undefined;
  return tiles?.ok === true ? tiles.value : null;
}

type Hook = (
  tx: Queryable,
  request: {
    readonly organizationId: OrganizationId;
    readonly actor: string;
    readonly recordId: RecordId;
    readonly change: "publish";
  },
) => Promise<ServiceRefusal | undefined>;

export function recordPositionOperations(
  run: Runner,
  mayChangePublicOutput?: Hook,
): RecordPositionOperations {
  /** The record under its row lock, if the person may see it, and whether they may edit it. */
  async function recordFor(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    recordId: unknown,
    mode: "read" | "write",
  ): Promise<
    | {
        ok: true;
        recordId: RecordId;
        userId: string;
        edits: boolean;
        published: boolean;
        checker: RecordAccess;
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
    if (place.kind === "place") return A_PLACE();
    const edits = (await checker.onRecord(position, [], editPermissions(place.kind))) === undefined;
    const publishes = (await checker.onRecord(position, ["records.publish"])) === undefined;
    const published =
      (await readWorkflowState(tx, who.organizationId, recordId))?.state === "published";
    return {
      ok: true,
      recordId,
      userId: access.userId,
      edits: published ? publishes : publishes || edits,
      published,
      checker,
    };
  }

  async function view(
    tx: Queryable,
    organizationId: OrganizationId,
    found: { recordId: RecordId; edits: boolean },
  ): Promise<RecordPositionView> {
    return Object.freeze({
      recordId: found.recordId,
      position: (await readRecordPosition(tx, organizationId, found.recordId)) ?? null,
      canChange: found.edits,
    });
  }

  return {
    recordPosition(context, recordId) {
      return run("recordPosition", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "read");
        if (!found.ok) return found;
        return { ok: true, value: await view(tx, who.organizationId, found) };
      });
    },

    recordPositionMap(context, recordId) {
      return run("recordPositionMap", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "read");
        if (!found.ok) return found;
        if (!found.edits) return NOT_PERMITTED();
        const tiles = await provider(tx);
        const places = await readLinkedPlacePoints(tx, who.organizationId, found.recordId);
        const seen = await found.checker.allowedAmongUnlocked(
          places.map((p) => p.placeId),
          [],
        );
        const place = places.find((p) => seen.has(p.placeId));
        return {
          ok: true,
          value: Object.freeze({
            tiles,
            linkedPlace:
              place === undefined
                ? null
                : Object.freeze({ latitude: place.latitude, longitude: place.longitude }),
          }),
        };
      });
    },

    placeMap(context) {
      return run("placeMap", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!PLACE_WORK.some((permission) => holdsAnywhere(access.value, permission))) {
          return NOT_PERMITTED();
        }
        return { ok: true, value: Object.freeze({ tiles: await provider(tx) }) };
      });
    },

    setRecordPosition(context, recordId, request) {
      return run("setRecordPosition", context, async (tx, who) => {
        if (!hasOnly(request, ["position"])) return INVALID();
        const raw = own(request, "position");
        const checked = raw === null ? null : checkedPosition(raw);
        if (checked !== null && !checked.ok) return checked;
        const found = await recordFor(tx, who, recordId, "write");
        if (!found.ok) return found;
        if (!found.edits) return NOT_PERMITTED();
        if (found.published) {
          const hook = await mayChangePublicOutput?.(tx, {
            organizationId: who.organizationId,
            actor: who.actor,
            recordId: found.recordId,
            change: "publish",
          });
          if (hook) return hook;
        }
        if (checked === null) {
          await deleteRecordPosition(tx, who.organizationId, found.recordId);
        } else {
          await saveRecordPosition(
            tx,
            who.organizationId,
            found.recordId,
            checked.value,
            found.userId,
          );
        }
        return { ok: true, value: await view(tx, who.organizationId, found) };
      });
    },
  };
}
