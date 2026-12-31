/**
 * Physical exhibitions through the service (T-154a, D-316; core:
 * exhibitions.ts; db: exhibitions.ts).
 *
 * **Who.** As loans (D-118): reading exhibitions takes `records.view` from
 * a whole-catalog grant on any site, and shows only exhibitions whose every
 * record (the objects shown and the curators) the person may view on its
 * home site; another exhibition answers like a missing one. Saving takes
 * `records.edit` from a whole-catalog grant somewhere, and on the home site
 * of each record the exhibition names, before and after the edit (so
 * nobody takes an object off an exhibition they couldn't see whole). The
 * curators must be agent records; the objects shown may not be agents,
 * places or events. System managers may do everything.
 *
 * **Overlaps** (Spectrum's "not booked for two uses at once") are worked
 * out on every read against the other exhibitions the person may see, as
 * a warning; one they may not see is never named.
 *
 * Exhibitions are never deleted: one that didn't happen is `cancelled`.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import {
  DEFAULT_STORAGE_LEVELS,
  createStorageMove,
  indexLocations,
  indexMoves,
  whereabouts,
  withMove,
  type MoveLog,
  type StorageMove,
  exhibitionNumberKey,
  exhibitionOverlaps,
  grantPermissions,
  holdsForWholeCatalog,
  isExhibitionId,
  isRecordId,
  issue,
  newExhibitionId,
  validateExhibition,
  type Access,
  type Exhibition,
  type ExhibitionOverlap,
  type Issue,
  type OrganizationId,
  type RecordId,
  type RolePermission,
} from "@oculus/core";
import {
  insertStorageMove,
  lockStorage,
  readStorage,
  sql,
  storageNow,
  type Queryable,
  type StoredExhibition,
  type StoredStorage,
  readRecordPlace,
} from "@oculus/db";
import {
  MAX_EXHIBITIONS,
  countExhibitions,
  exhibitionsOfRecord,
  insertExhibition,
  nagpraConsentMissing,
  readExhibition,
  readExhibitionHistory,
  readExhibitions,
  recordTitles,
  updateExhibition,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess, recordPlaces } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";
import { mayOnPlace, moveRefusal, sameStorage, siteOfPlace } from "./storage-sites.js";

/** An exhibition as staff see it. */
export interface ExhibitionView {
  readonly exhibition: Exhibition;
  readonly version: number;
  readonly updatedAt: string;
  /** Its objects also shown in another exhibition the person sees, on overlapping days. */
  readonly overlaps: readonly ExhibitionOverlap[];
  /**
   * The titles of the records it names, by ID (read and save only, T-154b):
   * the person may view every one of them, or the exhibition wouldn't show.
   */
  readonly titles?: Readonly<Record<string, string>>;
}

/** What installing or closing did. */
export interface ExhibitionMoves {
  readonly view: ExhibitionView;
  /** The moves written. */
  readonly moved: readonly StorageMove[];
  /** Objects left where they were, and why. */
  readonly left: readonly {
    readonly recordId: RecordId;
    readonly why:
      | "already_there"
      | "no_normal_location"
      | "not_there"
      | "away"
      | "in_another_exhibition"
      | "other_site";
  }[];
}

/** One saved version. */
export interface ExhibitionVersion {
  readonly version: number;
  readonly exhibition: Exhibition;
  readonly savedBy: string;
  readonly savedAt: string;
}

export interface ExhibitionOperations {
  /** Every exhibition the person may see, newest first. */
  listExhibitions(context: unknown): Promise<ServiceResult<readonly ExhibitionView[]>>;
  readExhibition(context: unknown, exhibitionId: unknown): Promise<ServiceResult<ExhibitionView>>;
  /**
   * Saves an exhibition: a new one when `exhibitionId` is null (expected
   * version 0; the service gives it its ID and organization), otherwise the
   * whole exhibition again at `expectedVersion`.
   */
  saveExhibition(
    context: unknown,
    exhibitionId: unknown,
    exhibition: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<ExhibitionView>>;
  exhibitionHistory(
    context: unknown,
    exhibitionId: unknown,
  ): Promise<ServiceResult<readonly ExhibitionVersion[]>>;
  /**
   * Installs it (T-154c): records each object's move to the exhibition's
   * storage location (reason `exhibition`, due back on the closing day), all
   * in one save under the storage lock, and marks it installed. Objects
   * already there are left as they are. `expectedVersion` is the
   * exhibition's.
   */
  installExhibition(
    context: unknown,
    exhibitionId: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<ExhibitionMoves>>;
  /**
   * Closes it (T-154c): each object still at the exhibition's location goes
   * back to its normal location (a `return` move); one with no normal
   * location, or already elsewhere, is left and listed. Marks it closed.
   */
  closeExhibition(
    context: unknown,
    exhibitionId: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<ExhibitionMoves>>;
  /** The exhibitions showing a record the person may view, oldest first: its exhibition history. */
  recordExhibitions(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<readonly ExhibitionView[]>>;
}

type Refusal = ServiceRefusal;

function refusal(path: (string | number)[], code: string, message: string): Refusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): Refusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_EXHIBITION = (): Refusal =>
  refusal(["exhibitionId"], "unknown_exhibition", "There is no such exhibition here.");
const UNKNOWN_RECORD = (path: (string | number)[]): Refusal =>
  refusal(path, "unknown_record", "There is no such record here.");
const CONFLICT = (): Refusal =>
  refusal(
    ["options", "expectedVersion"],
    "version_conflict",
    "It was saved by someone else since you opened it. Read it again.",
  );
const BAD_VERSION = (): Refusal =>
  refusal(
    ["options", "expectedVersion"],
    "invalid_version",
    "Give the version you edited (a whole number; 0 for a new one) as expectedVersion.",
  );

/** A whole-catalog grant, on any site, of a role holding `permission` (or a system manager). */
function holdsSomewhere(access: Access, permission: RolePermission): boolean {
  if (access.systemManager) return true;
  return access.grants.some((g) => g.scope === null && grantPermissions(g).includes(permission));
}

/** The records an exhibition names: its objects and its curators. */
function recordsOf(e: Exhibition): RecordId[] {
  return [...e.objects.map((o) => o.recordId), ...e.curatorIds];
}

/**
 * T-171b2 (D-603): of `objects`, the first marked possibly NAGPRA-related
 * with no consent in force today allowing exhibition, as a refusal. Said
 * without the mark's category; whoever may edit the exhibition sees the
 * record anyway.
 */
async function nagpraRefusal(
  tx: Queryable,
  org: OrganizationId,
  exhibition: Exhibition,
  objects: ReadonlySet<string> | undefined,
  day: string,
): Promise<Refusal | undefined> {
  const wanted = exhibition.objects
    .map((o) => o.recordId)
    .filter((id) => objects === undefined || objects.has(id));
  const missing = new Set<string>(await nagpraConsentMissing(tx, org, wanted, "exhibition", day));
  const i = exhibition.objects.findIndex((o) => missing.has(o.recordId));
  if (i < 0) return undefined;
  return refusal(
    ["exhibition", "objects", i, "recordId"],
    "nagpra_consent_needed",
    "This object needs a NAGPRA consent for exhibition first: someone with NAGPRA access records it.",
  );
}

function prefixed(issues: readonly Issue[]): Refusal {
  return {
    ok: false,
    issues: issues.map((i) => issue(["exhibition", ...i.path], i.code, i.message)),
  };
}

export function exhibitionOperations(run: Runner): ExhibitionOperations {
  async function accessOf(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<{ ok: true; access: Access; userId: string } | Refusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    return { ok: true, access: access.value, userId: access.userId };
  }

  /** Each transaction's record places, read once (as loans' third review). */
  const places = recordPlaces();
  const placeOf = (tx: Queryable, org: OrganizationId, id: RecordId) => places.of(tx, org, id);

  /** Whether the person may `permission` every record of `ids` on its home site. */
  async function mayAll(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    ids: readonly RecordId[],
    permission: "records.view" | "records.edit",
  ): Promise<boolean> {
    if (access.systemManager) return true;
    await places.load(tx, org, ids);
    for (const id of new Set(ids)) {
      const place = await placeOf(tx, org, id);
      if (place?.siteId == null || !holdsForWholeCatalog(access, permission, place.siteId)) {
        return false;
      }
    }
    return true;
  }

  function readStored(stored: StoredExhibition): Exhibition | undefined {
    const valid = validateExhibition(stored.definition);
    return valid.ok ? valid.value : undefined;
  }

  /** Every stored exhibition the person may view whole. */
  async function visible(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
  ): Promise<{ exhibition: Exhibition; stored: StoredExhibition }[]> {
    const out: { exhibition: Exhibition; stored: StoredExhibition }[] = [];
    const all = (await readExhibitions(tx, org)).flatMap((stored) => {
      const exhibition = readStored(stored);
      return exhibition === undefined ? [] : [{ exhibition, stored }];
    });
    if (!access.systemManager) {
      await places.load(
        tx,
        org,
        all.flatMap((x) => recordsOf(x.exhibition)),
      );
    }
    for (const { exhibition, stored } of all) {
      if (await mayAll(tx, org, access, recordsOf(exhibition), "records.view")) {
        out.push({ exhibition, stored });
      }
    }
    return out;
  }

  function viewOf(
    exhibition: Exhibition,
    stored: StoredExhibition,
    others: readonly Exhibition[],
  ): ExhibitionView {
    return Object.freeze({
      exhibition,
      version: stored.version,
      updatedAt: stored.updatedAt,
      overlaps: exhibitionOverlaps(exhibition, others),
    });
  }

  async function withTitles(
    tx: Queryable,
    org: OrganizationId,
    view: ExhibitionView,
  ): Promise<ExhibitionView> {
    const titles = await recordTitles(tx, org, recordsOf(view.exhibition));
    return Object.freeze({ ...view, titles: Object.freeze(Object.fromEntries(titles)) });
  }

  /** The records a candidate names exist here, are of the right kind, and the person may edit them all. */
  async function checkRecords(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    e: Exhibition,
  ): Promise<Refusal | undefined> {
    const named: [RecordId, (string | number)[], "object" | "curator"][] = [
      ...e.objects.map((o, i): [RecordId, (string | number)[], "object"] => [
        o.recordId,
        ["exhibition", "objects", i, "recordId"],
        "object",
      ]),
      ...e.curatorIds.map((c, i): [RecordId, (string | number)[], "curator"] => [
        c,
        ["exhibition", "curatorIds", i],
        "curator",
      ]),
    ];
    await places.load(
      tx,
      org,
      named.map(([id]) => id),
    );
    for (const [id, path, role] of named) {
      const place = await placeOf(tx, org, id);
      if (place === undefined) return UNKNOWN_RECORD(path);
      if (
        !access.systemManager &&
        (place.siteId === null || !holdsForWholeCatalog(access, "records.edit", place.siteId))
      ) {
        return place.siteId !== null && holdsForWholeCatalog(access, "records.view", place.siteId)
          ? NOT_PERMITTED()
          : UNKNOWN_RECORD(path);
      }
      if (role === "curator" && place.kind !== "agent") {
        return refusal(
          path,
          "not_an_agent",
          "A curator is a person, family or organization record.",
        );
      }
      if (role === "object" && ["agent", "place", "event"].includes(place.kind)) {
        return refusal(
          path,
          "not_an_object",
          "An exhibition shows objects, archival units and scans, not authorities.",
        );
      }
    }
    return undefined;
  }

  /** The organization's move log as stored, through core (as storage.ts reads it). */
  function moveLogOf(org: OrganizationId, stored: StoredStorage): MoveLog | undefined {
    const index = indexLocations(
      stored.levels?.definition ?? { organizationId: org, levels: [...DEFAULT_STORAGE_LEVELS] },
      stored.locations.map((l) => l.definition),
      stored.profiles.map((p) => p.definition),
    );
    if (!index.ok) return undefined;
    const log = indexMoves(index.value, stored.moves);
    return log.ok ? log.value : undefined;
  }

  /** The objects another installed exhibition shows at this one's place. */
  async function shownThereByOthers(
    tx: Queryable,
    org: OrganizationId,
    exhibition: Exhibition,
  ): Promise<ReadonlySet<string>> {
    const shown = new Set<string>();
    for (const other of await readExhibitions(tx, org)) {
      const e = readStored(other);
      if (
        e !== undefined &&
        e.id !== exhibition.id &&
        e.status === "installed" &&
        e.locationId === exhibition.locationId
      ) {
        for (const o of e.objects) shown.add(o.recordId);
      }
    }
    return shown;
  }

  /**
   * Whether one of these objects, taken off an installed exhibition's list,
   * is still where installing put it (S-1576): closing moves back only what
   * the list names, so it would stay at the gallery on paper for good.
   */
  async function leftOnShow(
    tx: Queryable,
    org: OrganizationId,
    exhibition: Exhibition,
    taken: readonly RecordId[],
  ): Promise<boolean> {
    if (taken.length === 0 || exhibition.locationId === undefined) return false;
    const log = moveLogOf(org, await readStorage(tx, org));
    if (log === undefined) return false;
    const there = taken.filter((id) => {
      const where = whereabouts(log, id);
      return (
        where.ok &&
        where.value != null &&
        where.value.current.id === exhibition.locationId &&
        where.value.reason === "exhibition"
      );
    });
    if (there.length === 0) return false;
    const kept = await shownThereByOthers(tx, org, exhibition);
    return there.some((id) => !kept.has(id));
  }

  async function today(tx: Queryable, org: OrganizationId): Promise<string> {
    const [row] = await tx.rows<{ today: string | null }>(
      sql`SELECT public.organization_local_day(${org}::uuid) AS today`,
    );
    return row?.today ?? "";
  }

  /** The organization's today, or the UTC day when its time zone can't be read. */
  async function dayOf(tx: Queryable, org: OrganizationId): Promise<string> {
    return (await today(tx, org)) || new Date(await storageNow(tx)).toISOString().slice(0, 10);
  }

  /**
   * Installs or closes: the exhibition at `expected`, which the person may
   * edit whole, with its moves written under the storage lock and its new
   * status saved, all in this transaction.
   */
  async function moveAll(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    exhibitionId: unknown,
    options: { readonly expectedVersion: unknown },
    action: "install" | "close",
  ): Promise<ServiceResult<ExhibitionMoves>> {
    const org = who.organizationId;
    const may = await accessOf(tx, who);
    if (!may.ok) return may;
    if (!holdsSomewhere(may.access, "records.edit")) return NOT_PERMITTED();
    const expected = options.expectedVersion;
    if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 1) {
      return BAD_VERSION();
    }
    if (!isExhibitionId(exhibitionId)) return UNKNOWN_EXHIBITION();
    const stored = await readExhibition(tx, org, exhibitionId);
    const exhibition = stored === undefined ? undefined : readStored(stored);
    if (stored === undefined || exhibition === undefined) return UNKNOWN_EXHIBITION();
    if (!(await mayAll(tx, org, may.access, recordsOf(exhibition), "records.view"))) {
      return UNKNOWN_EXHIBITION();
    }
    if (!(await mayAll(tx, org, may.access, recordsOf(exhibition), "records.edit"))) {
      return NOT_PERMITTED();
    }
    if (stored.version !== expected) return CONFLICT();
    // Installing takes a planned exhibition; closing an installed one.
    if (exhibition.status !== (action === "install" ? "planned" : "installed")) {
      return refusal(
        ["exhibition", "status"],
        "wrong_status",
        action === "install"
          ? "Only a planned exhibition is installed."
          : "Only an installed exhibition is closed.",
      );
    }
    // Installing moves every object onto show: each marked one needs a
    // consent in force today allowing exhibition (T-171b2, D-603).
    if (action === "install") {
      const nagpra = await nagpraRefusal(tx, org, exhibition, undefined, await dayOf(tx, org));
      if (nagpra !== undefined) return nagpra;
    }
    const locationId = exhibition.locationId;
    if (locationId === undefined) {
      return refusal(
        ["exhibition", "locationId"],
        "no_location",
        "Choose the storage location the objects go to first.",
      );
    }
    await lockStorage(tx, org);
    const now = new Date(await storageNow(tx));
    const storage = await readStorage(tx, org);
    // Checked again under the lock: still one of the organization's own places.
    const place = storage.locations
      .map((l) => l.definition as { id?: unknown; kind?: unknown })
      .find((l) => l.id === locationId);
    if (
      place === undefined ||
      place.kind === "external" ||
      !mayOnPlace(may.access, "records.edit", place)
    ) {
      return refusal(
        ["exhibition", "locationId"],
        "unknown_location",
        "Choose one of your own storage or display locations.",
      );
    }
    let log = moveLogOf(org, storage);
    if (log === undefined) {
      return refusal(["storage"], "unreadable_storage", "The stored moves can't be read now.");
    }
    // Moves are dated today, never back-dated: a move dated before later
    // ones would sort under them and not be where the record is.
    const movedOn = (await today(tx, org)) || now.toISOString().slice(0, 10);
    // Objects another installed exhibition shows at the same place stay
    // there when this one closes.
    const keptByOthers =
      action === "close" ? await shownThereByOthers(tx, org, exhibition) : new Set<string>();
    const moved: StorageMove[] = [];
    const left: {
      recordId: RecordId;
      why:
        | "already_there"
        | "no_normal_location"
        | "not_there"
        | "away"
        | "in_another_exhibition"
        | "other_site";
    }[] = [];
    for (const object of exhibition.objects) {
      const where = whereabouts(log, object.recordId);
      if (!where.ok) {
        return refusal(["storage"], "unreadable_storage", "The stored moves can't be read now.");
      }
      const here = where.value?.current.id === locationId;
      let target: string | undefined;
      let reason: "exhibition" | "return";
      if (action === "install") {
        if (here) {
          left.push({ recordId: object.recordId, why: "already_there" });
          continue;
        }
        // Out on loan, at conservation or anywhere else away: left where it
        // is, never moved in on paper.
        if (where.value?.away === true) {
          left.push({ recordId: object.recordId, why: "away" });
          continue;
        }
        // Each site keeps its own storage (S-3540): another site's object
        // stays where it is.
        const home = await readRecordPlace(tx, org, object.recordId);
        if (!sameStorage(home?.siteId ?? null, siteOfPlace(place))) {
          left.push({ recordId: object.recordId, why: "other_site" });
          continue;
        }
        target = locationId;
        reason = "exhibition";
      } else {
        if (!here || where.value.reason !== "exhibition") {
          left.push({ recordId: object.recordId, why: "not_there" });
          continue;
        }
        if (keptByOthers.has(object.recordId)) {
          left.push({ recordId: object.recordId, why: "in_another_exhibition" });
          continue;
        }
        target = where.value.normal?.id;
        if (target === undefined) {
          left.push({ recordId: object.recordId, why: "no_normal_location" });
          continue;
        }
        reason = "return";
      }
      const position = [object.case, object.position].filter((x) => x !== undefined).join(", ");
      const made = createStorageMove(
        {
          organizationId: org,
          recordId: object.recordId,
          locationId: target as never,
          movedOn,
          reason,
          ...(action === "install" && position !== "" ? { position } : {}),
          ...(action === "install" &&
          exhibition.closesOn !== undefined &&
          exhibition.closesOn >= movedOn
            ? { expectedReturnOn: exhibition.closesOn }
            : {}),
          note: `${action === "install" ? "Installed in" : "Back from"} exhibition ${exhibition.number}.`,
        },
        now,
      );
      if (!made.ok) return prefixed(made.issues);
      const next = withMove(log, made.value, now);
      if (!next.ok) {
        return {
          ok: false,
          issues: next.issues.map((i) => issue(["storage"], i.code, i.message)),
        };
      }
      log = next.value;
      const saved = await insertStorageMove(
        tx,
        org,
        made.value.id,
        made.value,
        may.userId,
        made.value.recordedAt,
      );
      if (!saved.ok) {
        return moveRefusal(
          saved.code,
          ["exhibition", "locationId"],
          UNKNOWN_RECORD(["exhibition"]),
        );
      }
      moved.push(made.value);
    }
    const status = action === "install" ? "installed" : "closed";
    const next = validateExhibition({
      ...exhibition,
      status,
      ...(action === "install" && exhibition.opensOn === undefined ? { opensOn: movedOn } : {}),
      ...(action === "close" && exhibition.closesOn === undefined ? { closesOn: movedOn } : {}),
    });
    if (!next.ok) return prefixed(next.issues);
    const saved = await updateExhibition(
      tx,
      next.value,
      exhibitionNumberKey(next.value.number),
      may.userId,
      expected,
    );
    if (!saved.ok)
      return saved.code === "version_conflict" ? CONFLICT() : UNKNOWN_RECORD(["exhibition"]);
    const others = (await visible(tx, org, may.access)).map((x) => x.exhibition);
    return {
      ok: true,
      value: Object.freeze({
        view: await withTitles(tx, org, viewOf(next.value, saved.value, others)),
        moved: Object.freeze(moved),
        left: Object.freeze(left.map((l) => Object.freeze(l))),
      }),
    };
  }

  return {
    installExhibition(context, exhibitionId, options) {
      return run("installExhibition", context, (tx, who) =>
        moveAll(tx, who, exhibitionId, options, "install"),
      );
    },

    closeExhibition(context, exhibitionId, options) {
      return run("closeExhibition", context, (tx, who) =>
        moveAll(tx, who, exhibitionId, options, "close"),
      );
    },

    listExhibitions(context) {
      return run("listExhibitions", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        const all = await visible(tx, who.organizationId, may.access);
        const exhibitions = all.map((x) => x.exhibition);
        const views = all.map((x) => viewOf(x.exhibition, x.stored, exhibitions)).reverse();
        return { ok: true, value: Object.freeze(views) };
      });
    },

    readExhibition(context, exhibitionId) {
      return run("readExhibition", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        if (!isExhibitionId(exhibitionId)) return UNKNOWN_EXHIBITION();
        const all = await visible(tx, who.organizationId, may.access);
        const found = all.find((x) => x.exhibition.id === exhibitionId);
        if (found === undefined) return UNKNOWN_EXHIBITION();
        return {
          ok: true,
          value: await withTitles(
            tx,
            who.organizationId,
            viewOf(
              found.exhibition,
              found.stored,
              all.map((x) => x.exhibition),
            ),
          ),
        };
      });
    },

    saveExhibition(context, exhibitionId, input, options) {
      return run("saveExhibition", context, async (tx, who) => {
        const org = who.organizationId;
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.edit")) return NOT_PERMITTED();
        const expected = options.expectedVersion;
        if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 0) {
          return BAD_VERSION();
        }
        if (typeof input !== "object" || input === null || Array.isArray(input)) {
          return refusal(["exhibition"], "not_an_object", "The exhibition is an object.");
        }
        const isNew = exhibitionId === null;
        if (isNew && expected !== 0) return BAD_VERSION();
        if (!isNew && !isExhibitionId(exhibitionId)) return UNKNOWN_EXHIBITION();
        let before: Exhibition | undefined;
        if (isNew && (await countExhibitions(tx, org)) >= MAX_EXHIBITIONS) {
          return refusal(
            ["exhibition"],
            "too_many",
            `An organization keeps at most ${String(MAX_EXHIBITIONS)} exhibitions.`,
          );
        }
        if (!isNew) {
          const stored = await readExhibition(tx, org, exhibitionId);
          before = stored === undefined ? undefined : readStored(stored);
          if (stored === undefined || before === undefined) return UNKNOWN_EXHIBITION();
          if (!(await mayAll(tx, org, may.access, recordsOf(before), "records.view"))) {
            return UNKNOWN_EXHIBITION();
          }
          if (!(await mayAll(tx, org, may.access, recordsOf(before), "records.edit"))) {
            return NOT_PERMITTED();
          }
          // Checked against the version it would overwrite, never an older one.
          if (stored.version !== expected) return CONFLICT();
        }
        const named = input as Record<string, unknown>;
        // The ID and organization are the service's: a body naming others is refused.
        for (const key of ["id", "organizationId"] as const) {
          const own = Object.hasOwn(named, key) ? named[key] : undefined;
          const wanted = key === "id" ? (isNew ? undefined : exhibitionId) : org;
          if (own !== undefined && own !== wanted) {
            return refusal(
              ["exhibition", key],
              "not_allowed",
              `Leave ${key} out: the service sets it.`,
            );
          }
        }
        const candidate = validateExhibition({
          ...named,
          id: isNew ? newExhibitionId() : exhibitionId,
          organizationId: org,
        });
        if (!candidate.ok) return prefixed(candidate.issues);
        const next = candidate.value;
        // Installed and closed come only from installing and closing (T-154c),
        // which move the objects: a save can't change into or out of
        // installed, nor move an installed exhibition's place. (A new one
        // may be recorded as already installed or closed: an exhibition from
        // before Oculus, with no moves.)
        if (before !== undefined) {
          const was = before.status;
          const into = next.status;
          if (
            (was !== into && (was === "installed" || into === "installed" || into === "closed")) ||
            (was === "installed" && before.locationId !== next.locationId)
          ) {
            return refusal(
              ["exhibition", "status"],
              "use_install_or_close",
              "Install or close the exhibition to change that: it moves the objects too.",
            );
          }
          const shown = new Set<string>(next.objects.map((o) => o.recordId));
          const taken = before.objects.map((o) => o.recordId).filter((id) => !shown.has(id));
          if (was === "installed" && (await leftOnShow(tx, org, before, taken))) {
            return refusal(
              ["exhibition", "objects"],
              "still_on_show",
              "An object you took off the list is still in the gallery. Record its move back first, then take it off the list.",
            );
          }
        }
        const refused = await checkRecords(tx, org, may.access, next);
        if (refused !== undefined) return refused;
        // An object new to the exhibition, marked possibly NAGPRA-related,
        // needs a consent allowing exhibition (T-171b2, D-603).
        const had = new Set<string>(before?.objects.map((o) => o.recordId) ?? []);
        const added = new Set(next.objects.map((o) => o.recordId).filter((id) => !had.has(id)));
        if (added.size > 0) {
          const nagpra = await nagpraRefusal(tx, org, next, added, await dayOf(tx, org));
          if (nagpra !== undefined) return nagpra;
        }
        if (next.locationId !== undefined && next.locationId !== before?.locationId) {
          // One of the organization's own shelves or display places, never an outside one.
          const location = (await readStorage(tx, org)).locations
            .map((l) => l.definition as { id?: unknown; kind?: unknown })
            .find((l) => l.id === next.locationId);
          if (
            location === undefined ||
            location.kind === "external" ||
            !mayOnPlace(may.access, "records.view", location)
          ) {
            return refusal(
              ["exhibition", "locationId"],
              "unknown_location",
              "Choose one of your own storage or display locations.",
            );
          }
        }
        const key = exhibitionNumberKey(next.number);
        const saved = isNew
          ? await insertExhibition(tx, next, key, may.userId)
          : await updateExhibition(tx, next, key, may.userId, expected);
        if (!saved.ok) {
          if (saved.code === "duplicate_number") {
            return refusal(
              ["exhibition", "number"],
              "duplicate_number",
              "Another exhibition has this number.",
            );
          }
          return saved.code === "missing_record" ? UNKNOWN_RECORD(["exhibition"]) : CONFLICT();
        }
        const others = (await visible(tx, org, may.access)).map((x) => x.exhibition);
        return { ok: true, value: await withTitles(tx, org, viewOf(next, saved.value, others)) };
      });
    },

    exhibitionHistory(context, exhibitionId) {
      return run("exhibitionHistory", context, async (tx, who) => {
        const org = who.organizationId;
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        if (!isExhibitionId(exhibitionId)) return UNKNOWN_EXHIBITION();
        const stored = await readExhibition(tx, org, exhibitionId);
        const now = stored === undefined ? undefined : readStored(stored);
        if (now === undefined) return UNKNOWN_EXHIBITION();
        const versions: ExhibitionVersion[] = [];
        for (const v of await readExhibitionHistory(tx, org, exhibitionId)) {
          const e = validateExhibition(v.definition);
          if (!e.ok) continue;
          versions.push(
            Object.freeze({
              version: v.version,
              exhibition: e.value,
              savedBy: v.savedBy,
              savedAt: v.savedAt,
            }),
          );
        }
        // Every record any version named must be visible, not only today's.
        const named = new Set<RecordId>([
          ...recordsOf(now),
          ...versions.flatMap((v) => recordsOf(v.exhibition)),
        ]);
        if (!may.access.systemManager) await places.load(tx, org, named);
        for (const id of may.access.systemManager ? [] : named) {
          const place = await placeOf(tx, org, id);
          if (place === undefined) continue;
          if (
            place.siteId === null ||
            !holdsForWholeCatalog(may.access, "records.view", place.siteId)
          ) {
            return UNKNOWN_EXHIBITION();
          }
        }
        return { ok: true, value: Object.freeze(versions) };
      });
    },

    recordExhibitions(context, recordId) {
      return run("recordExhibitions", context, async (tx, who) => {
        const org = who.organizationId;
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!isRecordId(recordId)) return UNKNOWN_RECORD(["recordId"]);
        if (!(await mayAll(tx, org, may.access, [recordId], "records.view"))) {
          return UNKNOWN_RECORD(["recordId"]);
        }
        const all = await visible(tx, org, may.access);
        const exhibitions = all.map((x) => x.exhibition);
        const showing = new Set(
          (await exhibitionsOfRecord(tx, org, recordId)).map(
            (s) => (s.definition as { id?: unknown }).id,
          ),
        );
        return {
          ok: true,
          value: Object.freeze(
            all
              .filter((x) => showing.has(x.exhibition.id))
              .map((x) => viewOf(x.exhibition, x.stored, exhibitions)),
          ),
        };
      });
    },
  };
}
