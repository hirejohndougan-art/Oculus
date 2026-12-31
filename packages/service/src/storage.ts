/**
 * Storage levels, locations and moves through the service (T-018d, D-115;
 * core: storage.ts, D-040).
 *
 * **Who.** Reading locations takes `records.view` from a whole-catalog grant
 * on any site; a record's whereabouts and history take `records.view` for
 * the whole catalog of its home site. Changing locations takes
 * `records.edit` from a whole-catalog grant on any site (they are the
 * organization's shelves and boxes, used by every site); the levels are
 * system managers' (as definitions are, D-072). A move takes `records.edit`
 * for the whole catalog of the record's home site. System managers may do
 * everything. Another organization's anything answers like a missing one.
 *
 * **Saving.** Every save takes the organization's storage lock first, reads
 * the whole storage, and has core check the result whole (`indexLocations`,
 * `indexMoves`, `withMove`, `reindexLocations`), so no save can leave a
 * record's history unreadable. A move is written down at the database's
 * time; moves are never changed or deleted (a mistake is put right by a
 * `correction`). An outside location's agent must be one of the
 * organization's agent records.
 *
 * **Containers** (T-133a, D-290). Container profiles are saved like
 * locations (`records.edit` from a whole-catalog grant on any site) and
 * checked with the whole storage; a container's barcode is unique in the
 * organization. `findByBarcode` and `containerContents` ("what's in this
 * box?") take `records.view` from a whole-catalog grant on any site, as
 * reading locations does; the records a container holds are listed only
 * where the person may see their home site's whole catalog.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import {
  type Issue,
  DEFAULT_STORAGE_LEVELS,
  awayFromNormal,
  planContainerLinks,
  MAX_LINK_RECORDS,
  calculateExtent,
  grantPermissions,
  createStorageMove,
  holdsForWholeCatalog,
  indexLocations,
  indexMoves,
  containerProfile,
  isContainerProfileId,
  isIsoDay,
  isLocationId,
  locationByBarcode,
  locationChildren,
  locationContents,
  locationLabel,
  newContainerProfileId,
  isRecordId,
  isSiteId,
  issue,
  moveHistory,
  newLocationId,
  newRecordId,
  overdueReturns,
  presetDublinCoreMapping,
  reindexLocations,
  storageLocation,
  validateContainerProfile,
  validateStorageLevels,
  validateStorageLocation,
  whereabouts,
  withMove,
  type Access,
  type ContainerProfile,
  type ExtentFound,
  type ContainerLinkPlan,
  type LinkTarget,
  type LocationId,
  type LocationIndex,
  type MoveLog,
  type OrganizationId,
  type RecordId,
  type RolePermission,
  type UnplacedReason,
  type SiteId,
  type StorageLevels,
  type StorageLocation,
  type StorageMove,
  type Whereabouts,
} from "@oculus/core";
import {
  insertStorageMove,
  lockStorage,
  readDublinCoreMapping,
  readRecordPlace,
  readSite,
  readStorage,
  saveContainerProfile,
  saveStorageLevels,
  saveStorageLocation,
  sql,
  storageNow,
  storagePlaceSite,
  type Queryable,
  type StoredStorage,
} from "@oculus/db";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";
import {
  OTHER_SITE_MESSAGE,
  mayOnPlace,
  mayOnStorage,
  moveRefusal,
  otherSite,
  sameStorage,
  siteOfPlace,
} from "./storage-sites.js";

// The words of an exhibit label (T-166, D-498), read from a record's own fields by key: pure, so what a label says can be tested without drawing a PDF. (Kept here, not in a file of its own, to stay within the start-up module budget.)
// The record's own fields the exhibit label reads, by key: the first one a record has.
export const EXHIBIT_MAKER_KEYS = ["creator", "maker", "artist"];
export const EXHIBIT_DATE_KEYS = ["date", "date_made", "date_created"];
export const EXHIBIT_CREDIT_KEYS = ["credit_line"];

/**
 * The fields an exhibit label reads for one Dublin Core term (T-166): the
 * fields the template's own mapping publishes as `terms` (the organization's
 * stored mapping, else its preset's), in the mapping's order, then the keys
 * above, each once. A mapping never names a staff-only field (D-030), so
 * nothing private is read this way. The stored mapping is read as data: an
 * entry that isn't `{ field, term }` is passed over.
 */
export function exhibitKeysFor(
  mapping: unknown,
  terms: readonly string[],
  fallback: readonly string[],
): readonly string[] {
  const out: string[] = [];
  const entries =
    typeof mapping === "object" && mapping !== null && !Array.isArray(mapping)
      ? (mapping as { entries?: unknown }).entries
      : undefined;
  if (Array.isArray(entries)) {
    for (const entry of entries as unknown[]) {
      if (typeof entry !== "object" || entry === null) continue;
      const { field, term } = entry as { field?: unknown; term?: unknown };
      if (typeof field === "string" && typeof term === "string" && terms.includes(term)) {
        if (!out.includes(field)) out.push(field);
      }
    }
  }
  for (const key of fallback) if (!out.includes(key)) out.push(key);
  return out;
}

/** A field value as one line of text: text as written, a list's values joined, a term's label. */
export function fieldLine(value: unknown): string {
  if (typeof value === "string") return value.replace(/\s+/g, " ").trim();
  if (Array.isArray(value)) {
    return value
      .map(fieldLine)
      .filter((x) => x !== "")
      .join("; ");
  }
  if (typeof value === "object" && value !== null) {
    const label = (value as Record<string, unknown>).label;
    return typeof label === "string" ? label.replace(/\s+/g, " ").trim() : "";
  }
  return "";
}

/** The first of `keys` a record's fields have, as one line ("" if none). */
export function firstFieldLine(fields: unknown, keys: readonly string[]): string {
  if (typeof fields !== "object" || fields === null) return "";
  for (const key of keys) {
    const line = Object.hasOwn(fields, key)
      ? fieldLine((fields as Record<string, unknown>)[key])
      : "";
    if (line !== "") return line;
  }
  return "";
}

/** The organization's storage as staff see it. */
export interface StorageView {
  readonly levels: StorageLevels;
  /** Pass it as `expectedVersion` when saving the levels; 0 while they are core's defaults. */
  readonly levelsVersion: number;
  readonly locations: readonly { readonly location: StorageLocation; readonly version: number }[];
  /** Container profiles (T-133a); pass a profile's version as `expectedVersion` when saving it. */
  readonly profiles: readonly { readonly profile: ContainerProfile; readonly version: number }[];
}

/** A container found by its barcode. */
export interface FoundContainer {
  readonly location: StorageLocation;
  readonly version: number;
  /** Its path, e.g. "Archive room › Shelf A › Box 12". */
  readonly label: string;
}

/** What linking box and folder text did, or would do (T-133e3). */
export interface ContainerLinkReply {
  readonly applied: boolean;
  /** The containers made (or to make), by path. */
  readonly made: readonly string[];
  /** Each record placed (or to place) and the path of its container. */
  readonly placed: readonly { readonly recordId: RecordId; readonly label: string }[];
  /** The records left for staff, with their text and why. */
  readonly unplaced: readonly {
    readonly recordId: RecordId;
    readonly text: string;
    readonly reason: string;
  }[];
}

/** The most records one `placeFromSheet` places. */
export const MAX_SHEET_PLACED = 500;

/** What placing a spreadsheet's records in their boxes did, or would do (T-116). */
export interface SheetPlacing {
  /** The boxes and folders made (or to make), by path. */
  readonly made: readonly string[];
  /** One for each item, in order. */
  readonly items: readonly SheetPlaced[];
}

/** One item: where it goes, and where it is now when it was placed before. */
export type SheetPlaced =
  | {
      readonly outcome: "placed" | "same";
      readonly locationId: LocationId;
      readonly label: string;
      readonly from: { readonly locationId: LocationId; readonly label: string } | null;
    }
  | { readonly outcome: "unplaced"; readonly message: string };

/** Why a record can't go where its row says, in plain words. */
const UNPLACED: Readonly<Record<UnplacedReason | "before_last_move", string>> = Object.freeze({
  unreadable: "its box or folder can't be read",
  ambiguous: "more than one box or folder there has that name",
  already_placed: "it has a place already",
  too_deep: "there is no storage level left below that place for it",
  name_taken: "another place there already has that name",
  too_many: "the spreadsheet names too many new boxes and folders at once",
  away: "it is away (on loan, on show …): move it on its own",
  before_last_move: "it moved after that day: give a later day",
});

/** What is in a container (or any location): "what's in this box?" (T-133a). */
export interface ContainerContents {
  readonly location: StorageLocation;
  readonly label: string;
  readonly profile: ContainerProfile | null;
  /** The locations directly inside it (folders in a box), by name. */
  readonly inside: readonly { readonly location: StorageLocation; readonly label: string }[];
  /**
   * The records now in it (and, with `within`, in every location inside
   * it) that the person may see: where each is and its position there.
   */
  readonly records: readonly {
    readonly recordId: RecordId;
    readonly locationId: LocationId;
    readonly position: string | null;
    /** Its name and home site, so a page listing them asks nothing more (S-1884). */
    readonly title: string;
    readonly siteId: string | null;
  }[];
}

/** What a container batch move did (or would do) to one record (S-355). */
export interface ContainerBatchResult {
  readonly recordId: string;
  /** `moved`: moved (or, checking, would move); `unchanged`: already where the action leaves it. */
  readonly outcome: "moved" | "unchanged" | "refused";
  readonly moveId?: string;
  readonly issues?: readonly Issue[];
  /** Where it is now, when the person may read its whereabouts (null: never placed). */
  readonly now?: string | null;
  readonly away?: boolean;
  /** Whether the person may move it (the edit permission for its home site's whole catalog). */
  readonly movable?: boolean;
}

/** The most records one container batch move takes (a shared host's request). */
export const MAX_CONTAINER_BATCH = 25;

/** A label sheet made by `storageLabels` (T-133d). */
export interface StorageLabelSheet {
  readonly pdf: Uint8Array;
  readonly pages: number;
  readonly labels: number;
  /** Labels printed without a barcode: text too long for the label, or not ASCII. */
  readonly withoutBarcode: number;
  /** Labels asked to carry a QR code that could not: no public address for the site, or too long. */
  readonly withoutQr: number;
}

const LABEL_KEYS = [
  "stock",
  "start",
  "locationIds",
  "recordIds",
  "setId",
  "qr",
  "book",
  "layout",
  "creditLine",
];

/**
 * What a record's label shows (T-166, D-498): `item`, as before (its ID number
 * or title, where it belongs and a barcode); `exhibit`, the visitor's label
 * (title, maker, date and, only when asked, the credit line); `tag`, a small
 * tag on the object (ID number, title, barcode; no whereabouts, which is
 * staff's business and doesn't belong on an object).
 */
export const LABEL_LAYOUTS = ["item", "exhibit", "tag"] as const;
export type LabelLayout = (typeof LABEL_LAYOUTS)[number];

/** What the API tells the service about public addresses (T-166). */
export interface LabelOptions {
  /** A site's public origin, or null when it has none (the "View public site" address). */
  readonly publicOrigin?: (organizationId: string, siteId: string) => string | null;
}

/** Where a record is, and how it got there. */
export interface RecordStorage {
  readonly whereabouts: Whereabouts | null;
  readonly history: readonly StorageMove[];
}

export interface StorageOperations {
  readStorage(context: unknown): Promise<ServiceResult<StorageView>>;
  saveStorageLevels(
    context: unknown,
    levels: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<{ readonly levels: StorageLevels; readonly version: number }>>;
  /** A new location when `locationId` is null (expected version 0). */
  saveStorageLocation(
    context: unknown,
    locationId: unknown,
    location: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<{ readonly location: StorageLocation; readonly version: number }>>;
  /** A new profile when `profileId` is null (expected version 0). */
  saveContainerProfile(
    context: unknown,
    profileId: unknown,
    profile: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<{ readonly profile: ContainerProfile; readonly version: number }>>;
  findByBarcode(context: unknown, barcode: unknown): Promise<ServiceResult<FoundContainer>>;
  containerContents(
    context: unknown,
    locationId: unknown,
    options?: { readonly within?: unknown },
  ): Promise<ServiceResult<ContainerContents>>;
  /**
   * Many locations changed in one save (T-133f1): each `{ locationId,
   * expectedVersion, location }` as `saveStorageLocation` takes it, all
   * checked together and saved together, or none.
   */
  saveStorageLocations(
    context: unknown,
    changes: unknown,
  ): Promise<
    ServiceResult<readonly { readonly location: StorageLocation; readonly version: number }[]>
  >;
  /**
   * Merge one container into another (T-133f1): every record now in `from`
   * moves to `into` on `movedOn`, keeping its position, and the places
   * inside `from` move into `into`. `from` is left empty (it stays, so
   * every record's history stays complete).
   */
  mergeContainers(
    context: unknown,
    input: unknown,
  ): Promise<ServiceResult<{ readonly moved: number; readonly rehoused: number }>>;
  /**
   * Calculate extent (T-133f3): the outermost containers a record and
   * everything filed under it sit in, and the space their profiles take,
   * with a draft for its extent field. Only records the person may see count.
   */
  calculateExtent(context: unknown, recordId: unknown): Promise<ServiceResult<ExtentFound>>;
  /**
   * Label sheets as a PDF (T-133d, D-383): `{ stock, start, locationIds?,
   * recordIds? }`. A location's label is its name, its place and profile,
   * and its barcode; a record's is its ID number (the barcode too), its
   * title and where it belongs. Locations take `records.view` from a
   * whole-catalog grant on any site, as reading storage does; every record
   * must be one whose home site's whole catalog the person may view (one
   * they can't see answers like a missing one). At most MAX_LABELS labels.
   * `book: "spine"` (T-149d) prints each record's call number on its own
   * lines (local, else LC, else Dewey; the ID number when it has none);
   * `book: "pocket"` the call number, title, first author and copy.
   */
  storageLabels(
    context: unknown,
    input: unknown,
    options?: LabelOptions,
  ): Promise<ServiceResult<StorageLabelSheet>>;
  /**
   * Box and folder text into containers (T-133e2, T-133e3): for a record
   * and everything filed under it, read each one's storage-location text
   * ("Box 1; Folder 2"), find or make those containers under `placeId`, and
   * place the records there on `movedOn`. With `apply: false` only says
   * what it would do. Only records the person may edit are looked at.
   */
  linkContainerText(context: unknown, input: unknown): Promise<ServiceResult<ContainerLinkReply>>;
  /**
   * Records into the boxes and folders a spreadsheet's rows name (T-116), as
   * `linkContainerText` reads such text: `{ placeId, movedOn, items: [{
   * recordId, text }], apply }`, at most `MAX_SHEET_PLACED` items. `recordId`
   * is null, in a check only, for a record not made yet; it stands for one
   * on the working site. Boxes that aren't there are made under `placeId`.
   * A record placed before moves there (a rehousing, with its event); one
   * already there is `same`; one that can't go is `unplaced`, with why, and
   * the others still go. Everything is saved together. Each record needs
   * the edit permission for its home site's whole catalog.
   */
  placeFromSheet(context: unknown, input: unknown): Promise<ServiceResult<SheetPlacing>>;
  recordMove(context: unknown, move: unknown): Promise<ServiceResult<StorageMove>>;
  /**
   * Many records into a container, or out of it, in one save under the
   * storage lock (T-147c2b, S-355): `{ action: "into" | "out", containerId,
   * to? (out), movedOn, position? (into), note?, recordIds, check? }`. Each
   * record is decided under the lock from the one storage read: `into`
   * moves it unless it is in the container or a place inside it; `out`
   * moves it to `to` when it is in the container itself; one away
   * (`away`), or moved after `movedOn` (`before_last_move`), is refused, as
   * is one the person may not move (the edit permission for its home site's
   * whole catalog). Each move is a rehousing, with a "rehoused" event.
   * With `check: true` nothing is written and the answer says what would
   * happen. Where the person may read a record's whereabouts the answer
   * gives them (`now`, `away`).
   */
  containerBatchMove(
    context: unknown,
    input: unknown,
  ): Promise<ServiceResult<readonly ContainerBatchResult[]>>;
  recordStorage(context: unknown, recordId: unknown): Promise<ServiceResult<RecordStorage>>;
  overdueReturns(context: unknown): Promise<ServiceResult<readonly Whereabouts[]>>;
}

type Refusal = ServiceRefusal;

function refusal(path: (string | number)[], code: string, message: string): Refusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

/** Move reasons that are a use a NAGPRA consent governs (T-171b2, D-603), and that use. */
const NAGPRA_MOVE_USES: Readonly<Partial<Record<string, string>>> = Object.freeze({
  exhibition: "exhibition",
  loan_out: "loan",
  photography: "photography",
  research: "research",
});

const NOT_PERMITTED = (): Refusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_RECORD = (): Refusal =>
  refusal(["recordId"], "unknown_record", "There is no such record here.");
const BAD_VERSION = (): Refusal =>
  refusal(
    ["options", "expectedVersion"],
    "invalid_version",
    "Give the version you edited (a whole number; 0 for a new one) as expectedVersion.",
  );
const CONFLICT = (): Refusal =>
  refusal(
    ["options", "expectedVersion"],
    "version_conflict",
    "It was saved by someone else since you opened it. Read it again.",
  );

/**
 * Core's refusal of the storage as a whole, without paths: they can name
 * moves of records the person may not see. Codes and fixed messages stay.
 */
function wholeRefusal(issues: readonly { code: string; message: string }[]): Refusal {
  return {
    ok: false,
    issues: issues.map((i) => issue(["storage"], i.code, i.message)),
  };
}

/** A whole-catalog grant, on any site, of a role holding `permission` (or a system manager). */
function holdsSomewhere(access: Access, permission: RolePermission): boolean {
  if (access.systemManager) return true;
  return access.grants.some((g) => g.scope === null && grantPermissions(g).includes(permission));
}

/** The containers a plan makes, with their new IDs, so its labels and moves can name them. */
function containersOf(
  plan: ContainerLinkPlan,
  index: LocationIndex,
  placeId: LocationId,
  organizationId: OrganizationId,
): {
  readonly made: readonly StorageLocation[];
  readonly idOf: (target: LinkTarget) => LocationId;
} {
  const ids = new Map(plan.make.map((m) => [m.key, newLocationId()]));
  // Every made key has an ID (the map is built from the same plan).
  const idOf = (t: LinkTarget): LocationId =>
    "existing" in t ? t.existing : (ids.get(t.made) ?? placeId);
  const kind = storageLocation(index, placeId)?.kind === "display" ? "display" : "storage";
  const siteId = storageLocation(index, placeId)?.siteId;
  return {
    idOf,
    made: plan.make.map((m) => ({
      id: idOf({ made: m.key }),
      organizationId,
      ...(siteId === undefined ? {} : { siteId }),
      kind,
      name: m.name,
      level: m.level,
      parentId: idOf(m.parent),
      container: true,
      containerType: m.containerType,
      indicator: m.indicator,
    })),
  };
}

function expectedOf(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

const MOVE_KEYS = [
  "recordId",
  "locationId",
  "position",
  "movedOn",
  "reason",
  "expectedReturnOn",
  "authorisedBy",
  "note",
];
const LOCATION_KEYS = [
  "siteId",
  "kind",
  "name",
  "level",
  "parentId",
  "container",
  "containerType",
  "indicator",
  "barcode",
  "profileId",
  "agentId",
  "environment",
  "security",
  "note",
];
const PROFILE_KEYS = ["name", "width", "height", "depth", "unit", "note"];
/** The most locations one batch save may change (T-133f1). */
export const MAX_LOCATION_BATCH = 500;
/** The most records one merge may move (each is a move checked in its history). */
export const MAX_MERGE_RECORDS = 2000;
const UNKNOWN_LOCATION = (): Refusal =>
  refusal(["locationId"], "unknown_location", "There is no such location.");
const UNREADABLE = (): Refusal =>
  refusal(["storage"], "unreadable_storage", "The stored locations can't be read now.");
const DUPLICATE_BARCODE = (): Refusal =>
  refusal(
    ["barcode"],
    "duplicate_barcode",
    "Another container has this barcode. Each barcode finds one container.",
  );

export function storageOperations(run: SiteRunner): StorageOperations {
  async function accessOf(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<{ ok: true; access: Access; userId: string } | Refusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    return { ok: true, access: access.value, userId: access.userId };
  }

  /** The levels as stored, or core's defaults for the organization. */
  function levelsOf(org: OrganizationId, stored: StoredStorage): unknown {
    return (
      stored.levels?.definition ?? { organizationId: org, levels: [...DEFAULT_STORAGE_LEVELS] }
    );
  }

  /** The container profiles as stored. */
  function profilesOf(stored: StoredStorage): unknown[] {
    return stored.profiles.map((p) => p.definition);
  }

  /** The organization's move log as stored, through core. */
  function logOf(org: OrganizationId, stored: StoredStorage): { ok: true; log: MoveLog } | Refusal {
    const index = indexLocations(
      levelsOf(org, stored),
      stored.locations.map((l) => l.definition),
      profilesOf(stored),
    );
    if (!index.ok) {
      return refusal(["storage"], "unreadable_storage", "The stored locations can't be read now.");
    }
    const log = indexMoves(index.value, stored.moves);
    if (!log.ok) {
      return refusal(["storage"], "unreadable_storage", "The stored moves can't be read now.");
    }
    return { ok: true, log: log.value };
  }

  /** Whether the person may see or change `recordId`'s storage (its home site's whole catalog). */
  async function onRecord(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    recordId: unknown,
    permission: "records.view" | "records.edit",
  ): Promise<{ ok: true; recordId: RecordId; siteId: SiteId | null } | Refusal> {
    if (!isRecordId(recordId)) return UNKNOWN_RECORD();
    const place = await readRecordPlace(tx, org, recordId);
    if (place === undefined) return UNKNOWN_RECORD();
    if (access.systemManager) return { ok: true, recordId, siteId: place.siteId };
    if (place.siteId === null || !holdsForWholeCatalog(access, permission, place.siteId)) {
      // One the person can't see answers like a missing one.
      return place.siteId !== null && holdsForWholeCatalog(access, "records.view", place.siteId)
        ? NOT_PERMITTED()
        : UNKNOWN_RECORD();
    }
    return { ok: true, recordId, siteId: place.siteId };
  }

  /** The site whose storage the person may change, when there is just one: nothing to ask. */
  async function onlySite(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
  ): Promise<SiteId | undefined> {
    const rows = await tx.rows<{ id: SiteId }>(
      sql`SELECT id::text AS id FROM public.sites WHERE organization_id = ${org}::uuid`,
    );
    const mine = rows.filter((r) => mayOnStorage(access, "records.edit", r.id));
    return mine.length === 1 ? mine[0]?.id : undefined;
  }

  async function today(tx: Queryable, org: OrganizationId): Promise<string> {
    const [row] = await tx.rows<{ today: string | null }>(
      sql`SELECT public.organization_local_day(${org}::uuid) AS today`,
    );
    return row?.today ?? "";
  }

  return {
    readStorage(context) {
      return run("readStorage", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        const site = who.siteId;
        if (
          site === null
            ? !holdsSomewhere(may.access, "records.view")
            : !mayOnStorage(may.access, "records.view", site)
        ) {
          return NOT_PERMITTED();
        }
        const stored = await readStorage(tx, who.organizationId);
        // The working site's places; with none, those of every site the person may see.
        const own = stored.locations.filter((l) =>
          site === null
            ? mayOnPlace(may.access, "records.view", l.definition)
            : siteOfPlace(l.definition) === site,
        );
        const levels = validateStorageLevels(levelsOf(who.organizationId, stored));
        if (!levels.ok) {
          return refusal(["levels"], "unreadable_storage", "The stored levels can't be read now.");
        }
        return {
          ok: true,
          value: Object.freeze({
            levels: levels.value,
            levelsVersion: stored.levels?.version ?? 0,
            locations: Object.freeze(
              own.map((l) =>
                Object.freeze({ location: l.definition as StorageLocation, version: l.version }),
              ),
            ),
            profiles: Object.freeze(
              stored.profiles.map((p) =>
                Object.freeze({ profile: p.definition as ContainerProfile, version: p.version }),
              ),
            ),
          }),
        };
      });
    },

    saveStorageLevels(context, input, options) {
      return run("saveStorageLevels", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!may.access.systemManager) return NOT_PERMITTED();
        const expected = expectedOf(own(options, "expectedVersion"));
        if (expected === undefined) return BAD_VERSION();
        if (!hasOnly(input, ["levels"])) {
          return refusal(["levels"], "invalid_request", "Storage levels are { levels }.");
        }
        const candidate = { organizationId: who.organizationId, levels: own(input, "levels") };
        const checked = validateStorageLevels(candidate);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        await lockStorage(tx, who.organizationId);
        const stored = await readStorage(tx, who.organizationId);
        if ((stored.levels?.version ?? 0) !== expected) return CONFLICT();
        const log = logOf(who.organizationId, stored);
        if (!log.ok) return log;
        // A level still in use can't go: core checks the whole storage again.
        const again = reindexLocations(
          log.log,
          checked.value,
          stored.locations.map((l) => l.definition),
          profilesOf(stored),
        );
        if (!again.ok) return wholeRefusal(again.issues);
        const saved = await saveStorageLevels(
          tx,
          who.organizationId,
          checked.value,
          may.userId,
          expected,
        );
        if (!saved.ok) return CONFLICT();
        return {
          ok: true,
          value: Object.freeze({ levels: checked.value, version: saved.value.version }),
        };
      });
    },

    saveStorageLocation(context, locationId, input, options) {
      return run("saveStorageLocation", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.edit")) return NOT_PERMITTED();
        const expected = expectedOf(own(options, "expectedVersion"));
        if (expected === undefined) return BAD_VERSION();
        if (locationId !== null && !isLocationId(locationId)) {
          return refusal(["locationId"], "unknown_location", "There is no such location.");
        }
        if ((locationId === null) !== (expected === 0)) return BAD_VERSION();
        if (!hasOnly(input, LOCATION_KEYS)) {
          return refusal(
            ["location"],
            "invalid_request",
            `A location is given as ${LOCATION_KEYS.join(", ")}.`,
          );
        }
        const id = locationId ?? newLocationId();
        const candidate: Record<string, unknown> = { id, organizationId: who.organizationId };
        for (const key of LOCATION_KEYS) {
          const value = own(input, key);
          if (value !== undefined) candidate[key] = value;
        }
        const parentId = own(input, "parentId");
        // The site: a stored place keeps its own; a new one takes the one
        // named, else that of the place it sits in, else the working site.
        const before =
          locationId === null
            ? undefined
            : await storagePlaceSite(tx, who.organizationId, locationId);
        const named = own(input, "siteId");
        const site =
          before ??
          named ??
          (typeof parentId === "string"
            ? await storagePlaceSite(tx, who.organizationId, parentId)
            : undefined) ??
          who.siteId ??
          (await onlySite(tx, who.organizationId, may.access));
        if (locationId !== null && !mayOnStorage(may.access, "records.view", before)) {
          return UNKNOWN_LOCATION();
        }
        if (site === undefined) {
          return refusal(["siteId"], "site_required", "Say which site this place belongs to.");
        }
        if (named !== undefined && named !== site) {
          return refusal(["siteId"], "other_site", "A place stays in its own site's storage.");
        }
        if (!isSiteId(site) || (await readSite(tx, who.organizationId, site)) === undefined) {
          return refusal(["siteId"], "unknown_site", "There is no such site here.");
        }
        if (!mayOnStorage(may.access, "records.edit", site)) return NOT_PERMITTED();
        candidate.siteId = site;
        const checked = validateStorageLocation(candidate);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        // An outside location's agent: one of the organization's agents.
        const agentId = checked.value.agentId;
        if (agentId !== undefined) {
          const place = await readRecordPlace(tx, who.organizationId, agentId);
          // One the person can't edit on its home site answers like a missing one.
          const mayUse =
            may.access.systemManager ||
            (place?.siteId != null &&
              holdsForWholeCatalog(may.access, "records.edit", place.siteId));
          if (place?.kind !== "agent" || !mayUse) {
            return refusal(
              ["agentId"],
              "unknown_agent",
              "An outside location's agent is an agent record.",
            );
          }
        }
        await lockStorage(tx, who.organizationId);
        const stored = await readStorage(tx, who.organizationId);
        const current = stored.locations.find((l) => (l.definition as { id?: unknown }).id === id);
        if ((current?.version ?? 0) !== expected) {
          return expected === 0 || current !== undefined
            ? CONFLICT()
            : refusal(["locationId"], "unknown_location", "There is no such location.");
        }
        const log = logOf(who.organizationId, stored);
        if (!log.ok) return log;
        const locations = [
          ...stored.locations
            .filter((l) => (l.definition as { id?: unknown }).id !== id)
            .map((l) => l.definition),
          checked.value,
        ];
        const again = reindexLocations(
          log.log,
          levelsOf(who.organizationId, stored),
          locations,
          profilesOf(stored),
        );
        if (!again.ok) {
          // A taken barcode names only this location's own field.
          if (again.issues.some((i) => i.code === "duplicate_barcode")) return DUPLICATE_BARCODE();
          if (again.issues.some((i) => i.code === "unknown_profile")) {
            return refusal(["profileId"], "unknown_profile", "There is no such container profile.");
          }
          return wholeRefusal(again.issues);
        }
        const saved = await saveStorageLocation(
          tx,
          who.organizationId,
          id,
          checked.value,
          may.userId,
          expected,
        );
        if (!saved.ok) {
          if (saved.code === "duplicate_barcode") return DUPLICATE_BARCODE();
          return saved.code === "missing_record"
            ? refusal(
                ["agentId"],
                "unknown_agent",
                "An outside location's agent is an agent record.",
              )
            : CONFLICT();
        }
        return {
          ok: true,
          value: Object.freeze({ location: checked.value, version: saved.value.version }),
        };
      });
    },

    saveContainerProfile(context, profileId, input, options) {
      return run("saveContainerProfile", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.edit")) return NOT_PERMITTED();
        const expected = expectedOf(own(options, "expectedVersion"));
        if (expected === undefined) return BAD_VERSION();
        if (profileId !== null && !isContainerProfileId(profileId)) {
          return refusal(["profileId"], "unknown_profile", "There is no such container profile.");
        }
        if ((profileId === null) !== (expected === 0)) return BAD_VERSION();
        if (!hasOnly(input, PROFILE_KEYS)) {
          return refusal(
            ["profile"],
            "invalid_request",
            `A container profile is given as ${PROFILE_KEYS.join(", ")}.`,
          );
        }
        const id = profileId ?? newContainerProfileId();
        const candidate: Record<string, unknown> = { id, organizationId: who.organizationId };
        for (const key of PROFILE_KEYS) {
          const value = own(input, key);
          if (value !== undefined) candidate[key] = value;
        }
        const checked = validateContainerProfile(candidate);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        await lockStorage(tx, who.organizationId);
        const stored = await readStorage(tx, who.organizationId);
        const current = stored.profiles.find((p) => (p.definition as { id?: unknown }).id === id);
        if ((current?.version ?? 0) !== expected) {
          return expected === 0 || current !== undefined
            ? CONFLICT()
            : refusal(["profileId"], "unknown_profile", "There is no such container profile.");
        }
        const log = logOf(who.organizationId, stored);
        if (!log.ok) return log;
        const profiles = [
          ...stored.profiles
            .filter((p) => (p.definition as { id?: unknown }).id !== id)
            .map((p) => p.definition),
          checked.value,
        ];
        // Names stay unique, and every container keeps a profile that exists.
        const again = reindexLocations(
          log.log,
          levelsOf(who.organizationId, stored),
          stored.locations.map((l) => l.definition),
          profiles,
        );
        if (!again.ok) {
          return again.issues.some((i) => i.code === "duplicate_name")
            ? refusal(["name"], "duplicate_name", "Another container profile has this name.")
            : wholeRefusal(again.issues);
        }
        const saved = await saveContainerProfile(
          tx,
          who.organizationId,
          id,
          checked.value,
          may.userId,
          expected,
        );
        if (!saved.ok) return CONFLICT();
        return {
          ok: true,
          value: Object.freeze({ profile: checked.value, version: saved.value.version }),
        };
      });
    },

    findByBarcode(context, barcode) {
      return run("findByBarcode", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        const stored = await readStorage(tx, who.organizationId);
        const index = indexLocations(
          levelsOf(who.organizationId, stored),
          stored.locations.map((l) => l.definition),
          profilesOf(stored),
        );
        if (!index.ok) {
          return refusal(
            ["storage"],
            "unreadable_storage",
            "The stored locations can't be read now.",
          );
        }
        const found = locationByBarcode(index.value, barcode);
        // Another site's container answers as none: a scan finds this site's own.
        const seen =
          found !== undefined &&
          mayOnPlace(may.access, "records.view", found) &&
          (who.siteId === null || found.siteId === who.siteId);
        const label = seen ? locationLabel(index.value, found.id) : undefined;
        const version = stored.locations.find(
          (l) => (l.definition as { id?: unknown }).id === found?.id,
        )?.version;
        if (found === undefined || label === undefined || version === undefined) {
          return refusal(["barcode"], "unknown_barcode", "No container has this barcode.");
        }
        return { ok: true, value: Object.freeze({ location: found, version, label }) };
      });
    },

    containerContents(context, locationId, options) {
      return run("containerContents", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        const within = own(options, "within");
        if (within !== undefined && typeof within !== "boolean") {
          return refusal(["options", "within"], "invalid_request", "within is true or false.");
        }
        const stored = await readStorage(tx, who.organizationId);
        const log = logOf(who.organizationId, stored);
        if (!log.ok) return log;
        const index = indexLocations(
          levelsOf(who.organizationId, stored),
          stored.locations.map((l) => l.definition),
          profilesOf(stored),
        );
        if (!index.ok || !isLocationId(locationId)) return UNKNOWN_LOCATION();
        const location = storageLocation(index.value, locationId);
        const label = locationLabel(index.value, locationId);
        if (location === undefined || label === undefined) return UNKNOWN_LOCATION();
        if (!mayOnPlace(may.access, "records.view", location)) return UNKNOWN_LOCATION();
        const held = locationContents(log.log, locationId, { within: within === true });
        if (!held.ok) return UNKNOWN_LOCATION();
        // Every record's name and home site in one query per 5,000, not one per record.
        const headOf = new Map<string, { title: string; site_id: string | null }>();
        for (let at = 0; at < held.value.length; at += 5000) {
          const ids = held.value.slice(at, at + 5000);
          const rows = await tx.rows<{ id: string; site_id: string | null; title: string }>(sql`
            SELECT id::text AS id, site_id::text AS site_id, title FROM public.records
            WHERE organization_id = ${who.organizationId}::uuid AND id = ANY(${ids}::uuid[])`);
          for (const row of rows) headOf.set(row.id, row);
        }
        const records: ContainerContents["records"][number][] = [];
        for (const recordId of held.value) {
          const head = headOf.get(recordId);
          const siteId = head?.site_id ?? null;
          if (!may.access.systemManager) {
            if (
              siteId === null ||
              !holdsForWholeCatalog(may.access, "records.view", siteId as SiteId)
            ) {
              continue;
            }
          }
          const where = whereabouts(log.log, recordId);
          if (!where.ok || where.value === null) continue;
          records.push(
            Object.freeze({
              recordId,
              locationId: where.value.current.id,
              position: where.value.position,
              title: head?.title ?? "",
              siteId,
            }),
          );
        }
        const inside = locationChildren(index.value, locationId).flatMap((kid) => {
          const kidLabel = locationLabel(index.value, kid.id);
          return kidLabel === undefined ? [] : [Object.freeze({ location: kid, label: kidLabel })];
        });
        return {
          ok: true,
          value: Object.freeze({
            location,
            label,
            profile:
              location.profileId === undefined
                ? null
                : (containerProfile(index.value, location.profileId) ?? null),
            inside: Object.freeze(inside),
            records: Object.freeze(records),
          }),
        };
      });
    },

    saveStorageLocations(context, changes) {
      return run("saveStorageLocations", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.edit")) return NOT_PERMITTED();
        if (!Array.isArray(changes) || changes.length === 0) {
          return refusal(["changes"], "invalid_request", "Give the changes as a list.");
        }
        if (changes.length > MAX_LOCATION_BATCH) {
          return refusal(
            ["changes"],
            "too_many",
            `At most ${String(MAX_LOCATION_BATCH)} locations can be changed at once.`,
          );
        }
        const wanted: { id: LocationId; expected: number; location: StorageLocation }[] = [];
        const seen = new Set<string>();
        for (const [i, change] of (changes as unknown[]).entries()) {
          if (!hasOnly(change, ["locationId", "expectedVersion", "location"])) {
            return refusal(
              ["changes", i],
              "invalid_request",
              "Each change is { locationId, expectedVersion, location }.",
            );
          }
          const id = own(change, "locationId");
          const expected = expectedOf(own(change, "expectedVersion"));
          if (seen.has(id as string)) {
            return refusal(
              ["changes", i, "locationId"],
              "duplicate_location",
              "This location is changed twice in one save.",
            );
          }
          if (!isLocationId(id)) {
            return refusal(
              ["changes", i, "locationId"],
              "unknown_location",
              "There is no such location.",
            );
          }
          seen.add(id);
          if (expected === undefined || expected === 0) {
            return refusal(
              ["changes", i, "expectedVersion"],
              "invalid_version",
              "Give the version you edited as expectedVersion.",
            );
          }
          const input = own(change, "location");
          if (!hasOnly(input, LOCATION_KEYS)) {
            return refusal(
              ["changes", i, "location"],
              "invalid_request",
              `A location is given as ${LOCATION_KEYS.join(", ")}.`,
            );
          }
          const candidate: Record<string, unknown> = { id, organizationId: who.organizationId };
          for (const key of LOCATION_KEYS) {
            const value = own(input, key);
            if (value !== undefined) candidate[key] = value;
          }
          const site = await storagePlaceSite(tx, who.organizationId, id);
          if (!mayOnStorage(may.access, "records.view", site)) return UNKNOWN_LOCATION();
          if (!mayOnStorage(may.access, "records.edit", site)) return NOT_PERMITTED();
          if (candidate.siteId !== undefined && candidate.siteId !== site) {
            return refusal(
              ["changes", i, "location", "siteId"],
              "other_site",
              "A place stays in its own site's storage.",
            );
          }
          if (site !== undefined) candidate.siteId = site;
          const checked = validateStorageLocation(candidate);
          if (!checked.ok) {
            return {
              ok: false,
              issues: checked.issues.map((f) =>
                issue(["changes", i, ...f.path], f.code, f.message),
              ),
            };
          }
          // A bulk change never sets an outside location's agent (one at a time, checked).
          if (checked.value.agentId !== undefined) {
            return refusal(
              ["changes", i, "location", "agentId"],
              "invalid_request",
              "Change an outside location's agent one location at a time.",
            );
          }
          wanted.push({ id, expected, location: checked.value });
        }
        await lockStorage(tx, who.organizationId);
        const stored = await readStorage(tx, who.organizationId);
        const versions = new Map(
          stored.locations.map((l) => [(l.definition as { id?: unknown }).id, l] as const),
        );
        for (const w of wanted) {
          const current = versions.get(w.id);
          if (current === undefined) return UNKNOWN_LOCATION();
          if (current.version !== w.expected) return CONFLICT();
          // An outside location keeps its agent: a bulk change can't drop it.
          if ((current.definition as { agentId?: unknown }).agentId !== undefined) {
            return refusal(
              ["changes"],
              "invalid_request",
              "Change an outside location one at a time.",
            );
          }
        }
        const log = logOf(who.organizationId, stored);
        if (!log.ok) return log;
        const replaced = new Map(wanted.map((w) => [w.id as string, w.location]));
        const locations = stored.locations.map(
          (l) => replaced.get((l.definition as { id: string }).id) ?? l.definition,
        );
        const again = reindexLocations(
          log.log,
          levelsOf(who.organizationId, stored),
          locations,
          profilesOf(stored),
        );
        if (!again.ok) {
          if (again.issues.some((i) => i.code === "duplicate_barcode")) return DUPLICATE_BARCODE();
          if (again.issues.some((i) => i.code === "unknown_profile")) {
            return refusal(["profileId"], "unknown_profile", "There is no such container profile.");
          }
          return wholeRefusal(again.issues);
        }
        const out: { location: StorageLocation; version: number }[] = [];
        for (const w of wanted) {
          const saved = await saveStorageLocation(
            tx,
            who.organizationId,
            w.id,
            w.location,
            may.userId,
            w.expected,
          );
          if (!saved.ok) {
            // One failed: a refusal rolls the transaction back, so none is saved.
            return saved.code === "duplicate_barcode" ? DUPLICATE_BARCODE() : CONFLICT();
          }
          out.push(Object.freeze({ location: w.location, version: saved.value.version }));
        }
        return { ok: true, value: Object.freeze(out) };
      });
    },

    mergeContainers(context, input) {
      return run("mergeContainers", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.edit")) return NOT_PERMITTED();
        if (!hasOnly(input, ["from", "into", "movedOn", "note"])) {
          return refusal(["merge"], "invalid_request", "A merge is { from, into, movedOn, note }.");
        }
        const from = own(input, "from");
        const into = own(input, "into");
        const movedOn = own(input, "movedOn");
        const note = own(input, "note");
        if (!isLocationId(from) || !isLocationId(into)) return UNKNOWN_LOCATION();
        if (from === into) {
          return refusal(["into"], "same_container", "A container can't be merged into itself.");
        }
        const [fromSite, intoSite] = [
          await storagePlaceSite(tx, who.organizationId, from),
          await storagePlaceSite(tx, who.organizationId, into),
        ];
        for (const site of [fromSite, intoSite]) {
          if (!mayOnStorage(may.access, "records.view", site)) return UNKNOWN_LOCATION();
          if (!mayOnStorage(may.access, "records.edit", site)) return NOT_PERMITTED();
        }
        if (fromSite !== undefined && intoSite !== undefined && fromSite !== intoSite) {
          return otherSite(["into"]);
        }
        await lockStorage(tx, who.organizationId);
        const now = await storageNow(tx);
        const stored = await readStorage(tx, who.organizationId);
        const log = logOf(who.organizationId, stored);
        if (!log.ok) return log;
        const index = indexLocations(
          levelsOf(who.organizationId, stored),
          stored.locations.map((l) => l.definition),
          profilesOf(stored),
        );
        if (!index.ok) return UNREADABLE();
        const source = storageLocation(index.value, from);
        const target = storageLocation(index.value, into);
        if (source === undefined || target === undefined) return UNKNOWN_LOCATION();
        if (source.container !== true || target.container !== true) {
          return refusal(
            ["from"],
            "not_a_container",
            "Only a container can be merged into another.",
          );
        }
        // Into a box inside the one being emptied would leave it inside itself.
        let up: StorageLocation | undefined = target;
        for (let i = 0; up !== undefined && i <= 8; i += 1) {
          if (up.id === source.id) {
            return refusal(
              ["into"],
              "inside_itself",
              "A container can't be merged into one inside it.",
            );
          }
          up = up.parentId === undefined ? undefined : storageLocation(index.value, up.parentId);
        }
        const held = locationContents(log.log, from);
        if (!held.ok) return UNKNOWN_LOCATION();
        if (held.value.length > MAX_MERGE_RECORDS) {
          return refusal(
            ["from"],
            "too_many",
            `At most ${String(MAX_MERGE_RECORDS)} records can be moved by one merge.`,
          );
        }
        // Records that belong in `from` but are out now would come back to an
        // empty box: they are moved first, one at a time.
        const away = awayFromNormal(log.log);
        if (!away.ok) return UNREADABLE();
        if (away.value.some((w) => w.normal?.id === from && w.current.id !== from)) {
          return refusal(
            ["from"],
            "records_away",
            "Some records that belong in this container are out now. Return or rehouse them first.",
          );
        }
        // Every record moved must be the person's to move.
        const sites = new Map<string, string | null>();
        for (let at = 0; at < held.value.length; at += 5000) {
          const ids = held.value.slice(at, at + 5000);
          const rows = await tx.rows<{ id: string; site_id: string | null }>(sql`
            SELECT id::text AS id, site_id::text AS site_id FROM public.records
            WHERE organization_id = ${who.organizationId}::uuid AND id = ANY(${ids}::uuid[])`);
          for (const row of rows) sites.set(row.id, row.site_id);
        }
        if (!may.access.systemManager) {
          for (const recordId of held.value) {
            const site = sites.get(recordId) ?? null;
            if (
              site === null ||
              !holdsForWholeCatalog(may.access, "records.edit", site as SiteId)
            ) {
              return NOT_PERMITTED();
            }
          }
        }
        // The places inside `from` move into `into`.
        const kids = locationChildren(index.value, from);
        const kidIds = new Set(kids.map((k) => k.id as string));
        const locations = stored.locations.map((l) => {
          const d = l.definition as StorageLocation;
          return kidIds.has(d.id) ? { ...d, parentId: into } : d;
        });
        let current = log.log;
        if (kids.length > 0) {
          const again = reindexLocations(
            current,
            levelsOf(who.organizationId, stored),
            locations,
            profilesOf(stored),
          );
          if (!again.ok) return wholeRefusal(again.issues);
          current = again.value.log;
        }
        const made: StorageMove[] = [];
        for (const recordId of held.value) {
          const where = whereabouts(current, recordId);
          if (!where.ok || where.value === null) return UNREADABLE();
          // A merge dated before a record got there would be filed before
          // that move and leave the record where it is.
          if (typeof movedOn === "string" && movedOn < where.value.since) {
            return refusal(
              ["movedOn"],
              "merge_before_move",
              `Something came into this container on ${where.value.since}. Date the merge then or later.`,
            );
          }
          const fields: Record<string, unknown> = {
            organizationId: who.organizationId,
            recordId,
            locationId: into,
            movedOn,
            // Its home moves with it; one only passing through is put right.
            reason: where.value.normal?.id === from ? "rehousing" : "correction",
          };
          if (where.value.position !== null) fields.position = where.value.position;
          if (note !== undefined) fields.note = note;
          const move = createStorageMove(fields as never, new Date(now));
          if (!move.ok) return { ok: false, issues: move.issues };
          made.push(move.value);
        }
        // The whole log checked once with the new moves (withMove per record
        // copies the log each time, too slow under the lock for a big box).
        if (made.length > 0) {
          const after = indexLocations(
            levelsOf(who.organizationId, stored),
            locations,
            profilesOf(stored),
          );
          if (!after.ok) return wholeRefusal(after.issues);
          const all = indexMoves(after.value, [...stored.moves, ...made]);
          if (!all.ok) return wholeRefusal(all.issues);
          for (const recordId of held.value) {
            const now = whereabouts(all.value, recordId);
            if (!now.ok || now.value?.current.id !== into) {
              return refusal(
                ["movedOn"],
                "merge_before_move",
                "Date the merge on or after the last move into this container.",
              );
            }
          }
        }
        for (const kid of kids) {
          const row = stored.locations.find(
            (l) => (l.definition as { id?: unknown }).id === kid.id,
          );
          if (row === undefined) return CONFLICT();
          const saved = await saveStorageLocation(
            tx,
            who.organizationId,
            kid.id,
            { ...kid, parentId: into },
            may.userId,
            row.version,
          );
          if (!saved.ok) return CONFLICT();
        }
        for (const move of made) {
          const saved = await insertStorageMove(
            tx,
            who.organizationId,
            move.id,
            move,
            may.userId,
            move.recordedAt,
          );
          if (!saved.ok) return moveRefusal(saved.code, ["locationId"], UNKNOWN_RECORD());
        }
        // Each record rehoused gets a "rehoused" event (T-159b2, D-331), in
        // this transaction; one only passing through (a correction) doesn't.
        const rehousedEvents = made.filter((m) => m.reason === "rehousing");
        if (rehousedEvents.length > 0) {
          // The containers' own names, so "into" survives the one-line limit.
          const outcome = `Containers merged: moved from ${source.name} into ${target.name}`;
          const { addAutomaticEvents } = await import("./collection-events.js");
          await addAutomaticEvents(
            tx,
            who.organizationId,
            may.userId,
            rehousedEvents.map((m) => ({
              recordId: m.recordId,
              type: "rehoused" as const,
              on: m.movedOn,
              outcome,
            })),
          );
        }
        return { ok: true, value: Object.freeze({ moved: made.length, rehoused: kids.length }) };
      });
    },

    calculateExtent(context, recordId) {
      return run("calculateExtent", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        const target = await onRecord(tx, who.organizationId, may.access, recordId, "records.view");
        if (!target.ok) return target;
        // The record and everything filed under it (parts, not files that represent them).
        const rows = await tx.rows<{ id: string; site_id: string | null }>(sql`
          WITH RECURSIVE down(id) AS (
            SELECT ${target.recordId}::uuid
            UNION
            SELECT r.id FROM public.records r JOIN down ON r.parent_id = down.id
            WHERE r.organization_id = ${who.organizationId}::uuid
          )
          SELECT r.id::text AS id, r.site_id::text AS site_id
          FROM public.records r JOIN down ON r.id = down.id
          WHERE r.organization_id = ${who.organizationId}::uuid`);
        const seen = rows
          .filter(
            (row) =>
              may.access.systemManager ||
              (row.site_id !== null &&
                holdsForWholeCatalog(may.access, "records.view", row.site_id as SiteId)),
          )
          .map((row) => row.id as RecordId);
        const log = logOf(who.organizationId, await readStorage(tx, who.organizationId));
        if (!log.ok) return log;
        return { ok: true, value: calculateExtent(log.log, seen) };
      });
    },

    async storageLabels(context, input, options) {
      // The labels are read in the transaction; the PDF is drawn after it ends.
      const read = await run("storageLabels", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        if (!hasOnly(input, LABEL_KEYS)) {
          return refusal(
            ["labels"],
            "invalid_request",
            `Labels are given as ${LABEL_KEYS.join(", ")}.`,
          );
        }
        const sheets = await import("./label-pdf.js");
        const stock = sheets.labelStock(own(input, "stock"));
        if (stock === undefined) {
          return refusal(
            ["stock"],
            "unknown_stock",
            `Choose a label stock: ${sheets.LABEL_STOCKS.map((x) => x.key).join(", ")}.`,
          );
        }
        const start = own(input, "start") ?? 1;
        const perSheet = stock.columns * stock.rows;
        if (
          typeof start !== "number" ||
          !Number.isSafeInteger(start) ||
          start < 1 ||
          start > perSheet
        ) {
          return refusal(
            ["start"],
            "invalid_start",
            `Start at a label from 1 to ${String(perSheet)}.`,
          );
        }
        const listOf = (key: string): unknown[] | undefined => {
          const value = own(input, key) ?? [];
          return Array.isArray(value) ? value : undefined;
        };
        const locationIds = listOf("locationIds");
        const recordIds = listOf("recordIds");
        if (locationIds === undefined || recordIds === undefined) {
          return refusal(["labels"], "invalid_request", "locationIds and recordIds are lists.");
        }
        // A saved set as the label source (T-166, T-147): the records of the set the
        // person may see, after any chosen records. Loaded only when asked for.
        const setId = own(input, "setId");
        if (setId !== undefined) {
          if (typeof setId !== "string" || !isRecordId(setId)) {
            return refusal(["setId"], "unknown_set", "There is no such set.");
          }
          const [{ readRecordSet, viewableSetRecords }, { actorUser }, { sitesFor }] =
            await Promise.all([
              import("@oculus/db/on-demand"),
              import("./access.js"),
              import("./authorities.js"),
            ]);
          const user = actorUser(who.actor);
          const sites = await sitesFor(tx, { ...who, siteId: null });
          if (user === undefined || !sites.ok) return NOT_PERMITTED();
          const set = await readRecordSet(tx, who.organizationId, setId);
          const mine = set?.ownerId === user;
          const sharedTo = set?.sharedSiteId ?? null;
          const shared =
            sharedTo !== null &&
            (sites.value === "all" || sites.value.includes(sharedTo as SiteId));
          if (set === undefined || !(mine || shared)) {
            return refusal(["setId"], "unknown_set", "There is no such set.");
          }
          const members = (set.definition as { recordIds?: unknown }).recordIds;
          const wanted = Array.isArray(members) ? members : [];
          const seen = await viewableSetRecords(tx, who.organizationId, wanted, sites.value);
          const have = new Set(recordIds);
          for (const member of seen) if (!have.has(member.id)) recordIds.push(member.id);
        }
        const total = locationIds.length + recordIds.length;
        if (total === 0) return refusal(["labels"], "no_labels", "Choose something to label.");
        if (total > sheets.MAX_LABELS) {
          return refusal(
            ["labels"],
            "too_many_labels",
            `At most ${String(sheets.MAX_LABELS)} labels at once.`,
          );
        }
        const stored = await readStorage(tx, who.organizationId);
        const index = indexLocations(
          levelsOf(who.organizationId, stored),
          stored.locations.map((l) => l.definition),
          profilesOf(stored),
        );
        if (!index.ok) return UNREADABLE();
        const wantsQr = own(input, "qr");
        if (wantsQr !== undefined && typeof wantsQr !== "boolean") {
          return refusal(["qr"], "invalid_request", "qr is true or false.");
        }
        // Books' spine or pocket labels instead of a record's usual one (T-149d).
        const book = own(input, "book");
        if (book !== undefined && book !== "spine" && book !== "pocket") {
          return refusal(["book"], "invalid_request", "book is spine or pocket.");
        }
        const layoutInput = own(input, "layout") ?? "item";
        const layout = LABEL_LAYOUTS.find((x) => x === layoutInput);
        if (layout === undefined) {
          return refusal(
            ["layout"],
            "invalid_request",
            `layout is one of ${LABEL_LAYOUTS.join(", ")}.`,
          );
        }
        if (book !== undefined && layout !== "item") {
          return refusal(["layout"], "invalid_request", "A book's labels have no other layout.");
        }
        const wantsCredit = own(input, "creditLine");
        if (wantsCredit !== undefined && typeof wantsCredit !== "boolean") {
          return refusal(["creditLine"], "invalid_request", "creditLine is true or false.");
        }
        const labels: {
          heading: string;
          lines: string[];
          barcode: string | null;
          qr?: string | null;
          spine?: string[];
        }[] = [];
        for (const locationId of locationIds) {
          const location = isLocationId(locationId)
            ? storageLocation(index.value, locationId)
            : undefined;
          const path = location === undefined ? undefined : locationLabel(index.value, location.id);
          // Outside places (a conservator, a borrower) are people's addresses, not shelves to label.
          if (
            location === undefined ||
            path === undefined ||
            location.kind === "external" ||
            !mayOnPlace(may.access, "records.view", location)
          ) {
            return UNKNOWN_LOCATION();
          }
          const parent =
            location.parentId === undefined
              ? undefined
              : locationLabel(index.value, location.parentId);
          const profile =
            location.profileId === undefined
              ? undefined
              : containerProfile(index.value, location.profileId);
          labels.push({
            heading: location.name,
            lines: [parent ?? "", profile?.name ?? ""],
            barcode: location.barcode ?? null,
          });
        }
        if (recordIds.length > 0) {
          if (!recordIds.every(isRecordId)) {
            return UNKNOWN_RECORD();
          }
          const rows = await tx.rows<{
            id: string;
            site_id: string | null;
            title: string | null;
            identifier: string | null;
            fields: Record<string, unknown> | null;
            template_key: string;
          }>(sql`
            SELECT r.id::text AS id, r.site_id::text AS site_id, r.title, r.template_key,
                   CASE WHEN ${book !== undefined || layout === "exhibit"}::boolean THEN r.fields END AS fields,
                   (SELECT i.value FROM public.record_identifiers i
                    WHERE i.organization_id = r.organization_id AND i.record_id = r.id
                      AND i.is_primary
                    ORDER BY i.position LIMIT 1) AS identifier
            FROM public.records r
            WHERE r.organization_id = ${who.organizationId}::uuid
              AND r.id = ANY(${recordIds}::uuid[])`);
          const byId = new Map(rows.map((row) => [row.id, row]));
          // Exhibit labels read the maker and date through each template's Dublin Core mapping (T-166).
          const exhibitKeys = new Map<
            string,
            { maker: readonly string[]; date: readonly string[] }
          >();
          if (layout === "exhibit" && book === undefined) {
            for (const key of new Set(rows.map((row) => row.template_key))) {
              const own = await readDublinCoreMapping(tx, who.organizationId, key);
              const mapping = own?.mapping ?? presetDublinCoreMapping(key);
              exhibitKeys.set(key, {
                maker: exhibitKeysFor(mapping, ["creator"], EXHIBIT_MAKER_KEYS),
                date: exhibitKeysFor(mapping, ["date", "created"], EXHIBIT_DATE_KEYS),
              });
            }
          }
          const log = logOf(who.organizationId, stored);
          if (!log.ok) return log;
          // Books' call numbers (T-149d): loaded only for book labels, never at start-up.
          const books = book === undefined ? undefined : await import("@oculus/core/library-books");
          // A QR code's address (D-498), at a path on the admin's host too (S-1110): the same.
          const codes = wantsQr === true ? await import("@oculus/core/public-address") : undefined;
          for (const recordId of recordIds) {
            const row = byId.get(recordId);
            const visible =
              row !== undefined &&
              (may.access.systemManager ||
                (row.site_id !== null &&
                  holdsForWholeCatalog(may.access, "records.view", row.site_id as SiteId)));
            if (!visible) {
              return UNKNOWN_RECORD();
            }
            const where = whereabouts(log.log, recordId);
            // Where it belongs: its normal place, with its folder only while
            // it is there (the position is its current move's); with no
            // normal place, where it is unless that is outside (a person's
            // or a conservator's address is no shelf label).
            const now = where.ok ? where.value : null;
            const parts =
              now === null
                ? []
                : now.normal !== null
                  ? [now.normalLabel, now.current.id === now.normal.id ? now.position : null]
                  : now.current.kind === "external"
                    ? []
                    : [now.currentLabel, now.position];
            const place = parts.filter((x): x is string => x !== null && x !== "").join(" · ");
            const title = row.title ?? "";
            const number = row.identifier ?? "";
            if (book !== undefined && books !== undefined) {
              const fields = row.fields ?? {};
              const call = books.bookCallNumber(fields);
              const callLines =
                call === undefined ? [] : books.callNumberLines(call.value, call.scheme);
              if (book === "spine") {
                // No call number yet: the ID number (or title), so no label is blank.
                labels.push({
                  heading: "",
                  lines: [],
                  barcode: null,
                  spine: callLines.length > 0 ? callLines : [number !== "" ? number : title],
                });
                continue;
              }
              const authors = fields.authors;
              const author = Array.isArray(authors)
                ? authors.find((a): a is string => typeof a === "string" && a.trim() !== "")
                : typeof authors === "string"
                  ? authors
                  : undefined;
              const copy = typeof fields.copy_number === "string" ? fields.copy_number : "";
              labels.push({
                heading: callLines.length > 0 ? callLines.join(" ") : title,
                lines: [callLines.length > 0 ? title : "", author ?? "", copy],
                barcode: number !== "" ? number : null,
              });
              continue;
            }
            const credit =
              wantsCredit === true ? firstFieldLine(row.fields, EXHIBIT_CREDIT_KEYS) : "";
            labels.push({
              heading: layout === "exhibit" ? title : number !== "" ? number : title,
              lines:
                layout === "exhibit"
                  ? [
                      firstFieldLine(
                        row.fields,
                        exhibitKeys.get(row.template_key)?.maker ?? EXHIBIT_MAKER_KEYS,
                      ),
                      firstFieldLine(
                        row.fields,
                        exhibitKeys.get(row.template_key)?.date ?? EXHIBIT_DATE_KEYS,
                      ),
                      credit,
                    ]
                  : [number !== "" ? title : "", layout === "tag" ? "" : place],
              barcode: layout !== "exhibit" && number !== "" ? number : null,
              // The record's own permanent public address: the page answers 404
              // while it is unpublished, like any private record (D-133).
              ...(codes === undefined
                ? {}
                : {
                    qr:
                      codes.publicCodeAddress(
                        row.site_id === null
                          ? null
                          : options?.publicOrigin?.(who.organizationId, row.site_id),
                        recordId,
                      ) ?? null,
                  }),
            });
          }
        }
        return { ok: true, value: { stock, start, labels } };
      });
      if (!read.ok) return read;
      const sheets = await import("./label-pdf.js");
      const sheet = await sheets.labelSheetPdf({
        ...read.value,
        title: "Labels",
        madeAt: new Date(),
      });
      return { ok: true, value: Object.freeze(sheet) };
    },

    linkContainerText(context, input) {
      return run("linkContainerText", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.edit")) return NOT_PERMITTED();
        if (!hasOnly(input, ["placeId", "recordId", "movedOn", "apply", "expect"])) {
          return refusal(
            ["link"],
            "invalid_request",
            "Linking is { placeId, recordId, movedOn, apply }.",
          );
        }
        const placeId = own(input, "placeId");
        const apply = own(input, "apply");
        const movedOn = own(input, "movedOn");
        if (typeof apply !== "boolean") {
          return refusal(["apply"], "invalid_request", "apply is true or false.");
        }
        const target = await onRecord(
          tx,
          who.organizationId,
          may.access,
          own(input, "recordId"),
          "records.edit",
        );
        if (!target.ok) return target;
        if (!isLocationId(placeId)) return UNKNOWN_LOCATION();
        // The record and everything filed under it, with their text, in a fixed order.
        const rows = await tx.rows<{ id: string; site_id: string | null; text: string | null }>(sql`
          WITH RECURSIVE down(id) AS (
            SELECT ${target.recordId}::uuid
            UNION
            SELECT r.id FROM public.records r JOIN down ON r.parent_id = down.id
            WHERE r.organization_id = ${who.organizationId}::uuid
          )
          SELECT r.id::text AS id, r.site_id::text AS site_id,
                 CASE WHEN jsonb_typeof(r.fields -> 'storage_location') = 'string'
                      THEN r.fields ->> 'storage_location' END AS text
          FROM public.records r JOIN down ON r.id = down.id
          WHERE r.organization_id = ${who.organizationId}::uuid
          ORDER BY r.id
          LIMIT ${MAX_LINK_RECORDS + 1}::integer`);
        if (rows.length > MAX_LINK_RECORDS) {
          return refusal(
            ["recordId"],
            "too_many",
            `At most ${String(MAX_LINK_RECORDS)} records can be linked at once; choose a unit lower down.`,
          );
        }
        const placeSite = await storagePlaceSite(tx, who.organizationId, placeId);
        if (!mayOnStorage(may.access, "records.view", placeSite)) return UNKNOWN_LOCATION();
        if (!mayOnStorage(may.access, "records.edit", placeSite)) return NOT_PERMITTED();
        // Only records the person may edit, of the place's own site, are looked at; the rest stay out of the plan.
        const items = rows
          .filter(
            (row) =>
              row.text !== null &&
              sameStorage(row.site_id, placeSite ?? null) &&
              (may.access.systemManager ||
                (row.site_id !== null &&
                  holdsForWholeCatalog(may.access, "records.edit", row.site_id as SiteId))),
          )
          .map((row) => ({ recordId: row.id as RecordId, text: row.text ?? "" }));
        if (apply) await lockStorage(tx, who.organizationId);
        const stored = await readStorage(tx, who.organizationId);
        const log = logOf(who.organizationId, stored);
        if (!log.ok) return log;
        const index = indexLocations(
          levelsOf(who.organizationId, stored),
          stored.locations.map((l) => l.definition),
          profilesOf(stored),
        );
        if (!index.ok) return UNREADABLE();
        const plan = planContainerLinks(index.value, log.log, placeId, items);
        if (plan === undefined) return UNKNOWN_LOCATION();
        const { made, idOf } = containersOf(plan, index.value, placeId, who.organizationId);
        const locations = [...stored.locations.map((l) => l.definition), ...made];
        const after = indexLocations(
          levelsOf(who.organizationId, stored),
          locations,
          profilesOf(stored),
        );
        if (!after.ok) return wholeRefusal(after.issues);
        const label = (id: LocationId): string => locationLabel(after.value, id) ?? "";
        const reply = {
          applied: apply,
          made: Object.freeze(made.map((m) => label(m.id))),
          placed: Object.freeze(
            plan.place.map((p) =>
              Object.freeze({ recordId: p.recordId, label: label(idOf(p.into)) }),
            ),
          ),
          unplaced: plan.unplaced,
        };
        if (!apply) return { ok: true, value: Object.freeze(reply) };
        // Applying names what the dry run said, so a changed place, date or
        // catalog can't apply a plan nobody saw.
        const expected = own(input, "expect");
        if (
          !hasOnly(expected, ["made", "placed"]) ||
          own(expected, "made") !== made.length ||
          own(expected, "placed") !== plan.place.length
        ) {
          return refusal(
            ["expect"],
            "plan_changed",
            "This isn't what the check said. Check again, then do it.",
          );
        }
        if (!isIsoDay(movedOn)) {
          return refusal(["movedOn"], "invalid_date", "movedOn must be a day written YYYY-MM-DD.");
        }
        const now = await storageNow(tx);
        const moves: StorageMove[] = [];
        for (const p of plan.place) {
          const move = createStorageMove(
            {
              organizationId: who.organizationId,
              recordId: p.recordId,
              locationId: idOf(p.into),
              movedOn,
              reason: "placement",
            },
            new Date(now),
          );
          if (!move.ok) return { ok: false, issues: move.issues };
          moves.push(move.value);
        }
        // The whole storage checked once with everything new, before anything is written.
        const all = indexMoves(after.value, [...stored.moves, ...moves]);
        if (!all.ok) return wholeRefusal(all.issues);
        for (const m of made) {
          const saved = await saveStorageLocation(tx, who.organizationId, m.id, m, may.userId, 0);
          if (!saved.ok) return CONFLICT();
        }
        for (const move of moves) {
          const saved = await insertStorageMove(
            tx,
            who.organizationId,
            move.id,
            move,
            may.userId,
            move.recordedAt,
          );
          if (!saved.ok) return moveRefusal(saved.code, ["locationId"], UNKNOWN_RECORD());
        }
        return { ok: true, value: Object.freeze(reply) };
      });
    },

    placeFromSheet(context, input) {
      return run("placeFromSheet", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.edit")) return NOT_PERMITTED();
        const bad = refusal(
          ["placing"],
          "invalid_request",
          `Placing is { placeId, movedOn, items: [{ recordId, text }], apply }, at most ${String(MAX_SHEET_PLACED)} items.`,
        );
        if (!hasOnly(input, ["placeId", "movedOn", "items", "apply"])) return bad;
        const placeId = own(input, "placeId");
        const movedOn = own(input, "movedOn");
        const list = own(input, "items");
        const apply = own(input, "apply");
        if (typeof apply !== "boolean" || !Array.isArray(list) || list.length > MAX_SHEET_PLACED) {
          return bad;
        }
        if (!isIsoDay(movedOn)) {
          return refusal(["movedOn"], "invalid_date", "movedOn must be a day written YYYY-MM-DD.");
        }
        if (!isLocationId(placeId)) return UNKNOWN_LOCATION();
        const placeSite = await storagePlaceSite(tx, who.organizationId, placeId);
        if (!mayOnStorage(may.access, "records.view", placeSite)) return UNKNOWN_LOCATION();
        if (!mayOnStorage(may.access, "records.edit", placeSite)) return NOT_PERMITTED();
        const items: { recordId: RecordId; text: string }[] = [];
        const refusedAt = new Map<number, string>();
        const seen = new Set<string>();
        for (const [i, item] of (list as unknown[]).entries()) {
          if (!hasOnly(item, ["recordId", "text"])) return bad;
          const text = own(item, "text");
          const given = own(item, "recordId");
          if (typeof text !== "string" || text.trim() === "" || text.length > 1000) return bad;
          if (given === null) {
            // Not made yet: only a check, and only where the person could place it.
            if (apply) return bad;
            if (
              !may.access.systemManager &&
              (who.siteId === null || !holdsForWholeCatalog(may.access, "records.edit", who.siteId))
            ) {
              return NOT_PERMITTED();
            }
            if (!sameStorage(who.siteId, placeSite ?? null)) return otherSite(["placeId"]);
            items.push({ recordId: newRecordId(), text });
            continue;
          }
          const target = await onRecord(tx, who.organizationId, may.access, given, "records.edit");
          if (!target.ok) {
            refusedAt.set(i, target.issues[0]?.message ?? "");
            items.push({ recordId: newRecordId(), text: "" });
            continue;
          }
          if (seen.has(target.recordId)) return bad;
          seen.add(target.recordId);
          if (!sameStorage(target.siteId, placeSite ?? null)) {
            refusedAt.set(i, OTHER_SITE_MESSAGE);
            items.push({ recordId: target.recordId, text: "" });
            continue;
          }
          items.push({ recordId: target.recordId, text });
        }
        if (apply) await lockStorage(tx, who.organizationId);
        const stored = await readStorage(tx, who.organizationId);
        const log = logOf(who.organizationId, stored);
        if (!log.ok) return log;
        const levels = levelsOf(who.organizationId, stored);
        const index = indexLocations(
          levels,
          stored.locations.map((l) => l.definition),
          profilesOf(stored),
        );
        if (!index.ok) return UNREADABLE();
        // A record that moved after the day isn't placed: its row says so,
        // and no box is made for it.
        const from = new Map<string, { locationId: LocationId; label: string }>();
        items.forEach((item, i) => {
          const where = whereabouts(log.log, item.recordId);
          if (!where.ok || where.value === null) return;
          from.set(item.recordId, {
            locationId: where.value.current.id,
            label: where.value.currentLabel,
          });
          if (movedOn < where.value.since) {
            refusedAt.set(i, UNPLACED.before_last_move);
            item.text = "";
          }
        });
        const plan = planContainerLinks(index.value, log.log, placeId, items, { rehouse: true });
        if (plan === undefined) return UNKNOWN_LOCATION();
        const { made, idOf } = containersOf(plan, index.value, placeId, who.organizationId);
        const after = indexLocations(
          levels,
          [...stored.locations.map((l) => l.definition), ...made],
          profilesOf(stored),
        );
        if (!after.ok) return wholeRefusal(after.issues);
        const label = (id: LocationId): string => locationLabel(after.value, id) ?? "";
        const into = new Map(plan.place.map((p) => [p.recordId as string, idOf(p.into)]));
        const why = new Map(plan.unplaced.map((u) => [u.recordId as string, u.reason]));
        const reply = Object.freeze({
          made: Object.freeze(made.map((m) => label(m.id))),
          items: Object.freeze(
            items.map(({ recordId }, i): SheetPlaced => {
              const refused = refusedAt.get(i);
              if (refused !== undefined) return { outcome: "unplaced", message: refused };
              const to = into.get(recordId);
              const now = from.get(recordId) ?? null;
              if (to !== undefined) {
                return { outcome: "placed", locationId: to, label: label(to), from: now };
              }
              const reason = why.get(recordId);
              return reason === undefined && now !== null
                ? { outcome: "same", locationId: now.locationId, label: now.label, from: now }
                : { outcome: "unplaced", message: UNPLACED[reason ?? "unreadable"] };
            }),
          ),
        });
        if (!apply) return { ok: true, value: reply };
        const now = await storageNow(tx);
        const moves: StorageMove[] = [];
        for (const p of plan.place) {
          const move = createStorageMove(
            {
              organizationId: who.organizationId,
              recordId: p.recordId,
              locationId: idOf(p.into),
              movedOn,
              reason: from.has(p.recordId) ? "rehousing" : "placement",
              note: "From a spreadsheet",
            },
            new Date(now),
          );
          if (!move.ok) return { ok: false, issues: move.issues };
          moves.push(move.value);
        }
        // The whole storage checked once with everything new, before anything is written.
        const all = indexMoves(after.value, [...stored.moves, ...moves]);
        if (!all.ok) return wholeRefusal(all.issues);
        for (const m of made) {
          const saved = await saveStorageLocation(tx, who.organizationId, m.id, m, may.userId, 0);
          if (!saved.ok) return CONFLICT();
        }
        for (const move of moves) {
          const saved = await insertStorageMove(
            tx,
            who.organizationId,
            move.id,
            move,
            may.userId,
            move.recordedAt,
          );
          if (!saved.ok) return moveRefusal(saved.code, ["locationId"], UNKNOWN_RECORD());
        }
        const rehoused = moves.filter((m) => m.reason === "rehousing");
        if (rehoused.length > 0) {
          // A rehousing adds a "rehoused" event (T-159b2, D-331), in this transaction.
          const { addAutomaticEvents } = await import("./collection-events.js");
          await addAutomaticEvents(
            tx,
            who.organizationId,
            may.userId,
            rehoused.map((m) => ({
              recordId: m.recordId,
              type: "rehoused" as const,
              on: m.movedOn,
              outcome: `Rehoused in ${label(m.locationId)}`,
            })),
          );
        }
        return { ok: true, value: reply };
      });
    },

    recordMove(context, input) {
      return run("recordMove", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!hasOnly(input, MOVE_KEYS)) {
          return refusal(
            ["move"],
            "invalid_request",
            `A move is given as ${MOVE_KEYS.join(", ")}.`,
          );
        }
        const target = await onRecord(
          tx,
          who.organizationId,
          may.access,
          own(input, "recordId"),
          "records.edit",
        );
        if (!target.ok) return target;
        await lockStorage(tx, who.organizationId);
        const now = await storageNow(tx);
        const fields: Record<string, unknown> = { organizationId: who.organizationId };
        for (const key of MOVE_KEYS) {
          const value = own(input, key);
          if (value !== undefined) fields[key] = value;
        }
        const made = createStorageMove(fields as never, new Date(now));
        if (!made.ok) return { ok: false, issues: made.issues };
        // A move for a use a NAGPRA consent governs (T-171b2, D-603): a
        // marked record (or a scan of one) needs a consent in force that day.
        const use = NAGPRA_MOVE_USES[made.value.reason];
        if (use !== undefined) {
          const { nagpraConsentMissing } = await import("@oculus/db/on-demand");
          const missing = await nagpraConsentMissing(
            tx,
            who.organizationId,
            [made.value.recordId],
            use,
            made.value.movedOn,
          );
          if (missing.length > 0) {
            return refusal(
              ["move", "recordId"],
              "nagpra_consent_needed",
              `This object needs a NAGPRA consent for ${use === "loan" ? "a loan" : use} first: someone with NAGPRA access records it.`,
            );
          }
        }
        const stored = await readStorage(tx, who.organizationId);
        const log = logOf(who.organizationId, stored);
        if (!log.ok) return log;
        const next = withMove(log.log, made.value, new Date(now));
        if (!next.ok) return wholeRefusal(next.issues);
        const saved = await insertStorageMove(
          tx,
          who.organizationId,
          made.value.id,
          made.value,
          may.userId,
          made.value.recordedAt,
        );
        if (!saved.ok) return moveRefusal(saved.code, ["locationId"], UNKNOWN_RECORD());
        // A rehousing adds a "rehoused" event (T-159b2, D-331), in this transaction.
        if (made.value.reason === "rehousing") {
          const index = indexLocations(
            levelsOf(who.organizationId, stored),
            stored.locations.map((l) => l.definition),
            profilesOf(stored),
          );
          const label = index.ok ? locationLabel(index.value, made.value.locationId) : undefined;
          const { addAutomaticEvents } = await import("./collection-events.js");
          await addAutomaticEvents(tx, who.organizationId, may.userId, [
            {
              recordId: made.value.recordId,
              type: "rehoused",
              on: made.value.movedOn,
              outcome: `Rehoused in ${label ?? "a new place"}`,
            },
          ]);
        }
        return { ok: true, value: made.value };
      });
    },

    containerBatchMove(context, input) {
      return run("containerBatchMove", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        const keys = [
          "action",
          "containerId",
          "to",
          "movedOn",
          "position",
          "note",
          "recordIds",
          "check",
        ];
        if (!hasOnly(input, keys)) {
          return refusal(
            ["batch"],
            "invalid_request",
            `A batch move is given as ${keys.join(", ")}.`,
          );
        }
        const action = own(input, "action");
        const containerId = own(input, "containerId");
        const to = own(input, "to");
        const movedOn = own(input, "movedOn");
        const position = own(input, "position");
        const note = own(input, "note");
        const recordIds = own(input, "recordIds");
        const check = own(input, "check");
        if (action !== "into" && action !== "out") {
          return refusal(["action"], "invalid_action", "The action is into or out.");
        }
        if (check !== undefined && typeof check !== "boolean") {
          return refusal(["check"], "invalid_request", "check is true or false.");
        }
        if (
          !Array.isArray(recordIds) ||
          (recordIds.length === 0 && check !== true) ||
          recordIds.length > MAX_CONTAINER_BATCH ||
          !recordIds.every((id) => isRecordId(id)) ||
          new Set(recordIds).size !== recordIds.length
        ) {
          return refusal(
            ["recordIds"],
            "invalid_records",
            `A batch moves 1 to ${String(MAX_CONTAINER_BATCH)} records, each named once (a check may name none).`,
          );
        }
        if (action === "into" ? to !== undefined : position !== undefined) {
          return refusal(
            [action === "into" ? "to" : "position"],
            "unknown_property",
            action === "into"
              ? "Moving into a container goes to it."
              : "A position is given only in a container.",
          );
        }
        const writing = check !== true;
        if (writing) await lockStorage(tx, who.organizationId);
        const now = await storageNow(tx);
        const stored = await readStorage(tx, who.organizationId);
        const index = indexLocations(
          levelsOf(who.organizationId, stored),
          stored.locations.map((l) => l.definition),
          profilesOf(stored),
        );
        if (!index.ok) return UNREADABLE();
        const log = logOf(who.organizationId, stored);
        if (!log.ok) return log;
        const box = isLocationId(containerId)
          ? storageLocation(index.value, containerId)
          : undefined;
        if (box?.container !== true || !mayOnPlace(may.access, "records.view", box)) {
          return refusal(
            ["containerId"],
            "unknown_container",
            "There is no such box or container.",
          );
        }
        let destination: StorageLocation = box;
        // A check may leave out the day and, moving out, the place: then it
        // says only which records would move.
        const sketch =
          !writing && (movedOn === undefined || (action === "out" && to === undefined));
        if (action === "out" && !(sketch && to === undefined)) {
          const place = isLocationId(to) ? storageLocation(index.value, to) : undefined;
          if (
            place === undefined ||
            place.id === box.id ||
            !mayOnPlace(may.access, "records.view", place)
          ) {
            return refusal(["to"], "unknown_location", "Choose the place the records go to.");
          }
          destination = place;
        }
        // The container and every place inside it (folders in a box).
        const within = new Set<string>([box.id]);
        for (let grew = true; grew;) {
          grew = false;
          for (const l of stored.locations) {
            const d = l.definition as StorageLocation;
            if (d.parentId !== undefined && within.has(d.parentId) && !within.has(d.id)) {
              within.add(d.id);
              grew = true;
            }
          }
        }
        const results: ContainerBatchResult[] = [];
        const made: StorageMove[] = [];
        for (const recordId of recordIds) {
          const seen = await onRecord(tx, who.organizationId, may.access, recordId, "records.view");
          if (!seen.ok) {
            results.push({ recordId, outcome: "refused", issues: seen.issues });
            continue;
          }
          const where = whereabouts(log.log, recordId);
          if (!where.ok) return UNREADABLE();
          const at = where.value;
          const editable = await onRecord(
            tx,
            who.organizationId,
            may.access,
            recordId,
            "records.edit",
          );
          const shown = {
            now: at === null ? null : at.currentLabel,
            away: at?.away === true,
            movable: editable.ok,
          };
          const applies =
            action === "into"
              ? at === null || !within.has(at.current.id)
              : at?.current.id === box.id;
          if (!applies) {
            results.push({ recordId, outcome: "unchanged", ...shown });
            continue;
          }
          if (!editable.ok) {
            results.push({ recordId, outcome: "refused", issues: editable.issues, ...shown });
            continue;
          }
          if (!sameStorage(editable.siteId, destination.siteId ?? null)) {
            results.push({
              recordId,
              outcome: "refused",
              issues: otherSite(["recordId"]).issues,
              ...shown,
            });
            continue;
          }
          if (at?.away === true) {
            results.push({
              recordId,
              outcome: "refused",
              issues: [
                issue(
                  ["recordId"],
                  "away",
                  "This record is away (on loan, on show …): move it on its own.",
                ),
              ],
              ...shown,
            });
            continue;
          }
          if (at !== null && typeof movedOn === "string" && movedOn < at.since) {
            results.push({
              recordId,
              outcome: "refused",
              issues: [
                issue(
                  ["movedOn"],
                  "before_last_move",
                  "This record moved after that day: give a later day.",
                ),
              ],
              ...shown,
            });
            continue;
          }
          if (sketch) {
            results.push({ recordId, outcome: "moved", ...shown });
            continue;
          }
          const fields: Record<string, unknown> = {
            organizationId: who.organizationId,
            recordId,
            locationId: destination.id,
            movedOn,
            reason: "rehousing",
          };
          if (position !== undefined) fields.position = position;
          if (note !== undefined) fields.note = note;
          const move = createStorageMove(fields as never, new Date(now));
          // The day, position or note isn't right: the same for every record.
          if (!move.ok) return { ok: false, issues: move.issues };
          made.push(move.value);
          results.push({
            recordId,
            outcome: "moved",
            ...(writing ? { moveId: move.value.id } : {}),
            ...shown,
          });
        }
        if (made.length > 0) {
          // The whole log checked once with the new moves (as mergeContainers).
          const all = indexMoves(index.value, [...stored.moves, ...made]);
          if (!all.ok) return wholeRefusal(all.issues);
          for (const move of made) {
            const after = whereabouts(all.value, move.recordId);
            if (!after.ok || after.value?.current.id !== destination.id) {
              return refusal(
                ["movedOn"],
                "before_last_move",
                "Date the move on or after each record's last move.",
              );
            }
          }
        }
        if (!writing) return { ok: true, value: Object.freeze(results) };
        for (const move of made) {
          const saved = await insertStorageMove(
            tx,
            who.organizationId,
            move.id,
            move,
            may.userId,
            move.recordedAt,
          );
          if (!saved.ok) return moveRefusal(saved.code, ["locationId"], UNKNOWN_RECORD());
        }
        if (made.length > 0) {
          // A rehousing adds a "rehoused" event (T-159b2, D-331), in this transaction.
          const label = locationLabel(index.value, destination.id);
          const { addAutomaticEvents } = await import("./collection-events.js");
          await addAutomaticEvents(
            tx,
            who.organizationId,
            may.userId,
            made.map((m) => ({
              recordId: m.recordId,
              type: "rehoused" as const,
              on: m.movedOn,
              outcome: `Rehoused in ${label ?? "a new place"}`,
            })),
          );
        }
        return { ok: true, value: Object.freeze(results) };
      });
    },

    recordStorage(context, recordId) {
      return run("recordStorage", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        const target = await onRecord(tx, who.organizationId, may.access, recordId, "records.view");
        if (!target.ok) return target;
        const log = logOf(who.organizationId, await readStorage(tx, who.organizationId));
        if (!log.ok) return log;
        const where = whereabouts(log.log, target.recordId);
        const history = moveHistory(log.log, target.recordId);
        if (!where.ok || !history.ok) {
          return refusal(["storage"], "unreadable_storage", "The stored moves can't be read now.");
        }
        return {
          ok: true,
          value: Object.freeze({ whereabouts: where.value, history: history.value }),
        };
      });
    },

    overdueReturns(context) {
      return run("overdueReturns", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        const log = logOf(who.organizationId, await readStorage(tx, who.organizationId));
        if (!log.ok) return log;
        const day = await today(tx, who.organizationId);
        const late = overdueReturns(log.log, day);
        if (!late.ok) {
          return refusal(["today"], "unreadable_storage", "Today's date can't be worked out now.");
        }
        const out: Whereabouts[] = [];
        for (const w of late.value) {
          if (may.access.systemManager) {
            out.push(w);
            continue;
          }
          const place = await readRecordPlace(tx, who.organizationId, w.recordId);
          if (
            place?.siteId != null &&
            holdsForWholeCatalog(may.access, "records.view", place.siteId)
          ) {
            out.push(w);
          }
        }
        return { ok: true, value: Object.freeze(out) };
      });
    },
  };
}
