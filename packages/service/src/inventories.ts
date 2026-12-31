/**
 * Inventory checks (T-148a, D-501): check what is really on the shelves, as
 * Spectrum's inventory control procedure and PastPerfect's Inventory Manager
 * describe (designed to the procedure's steps; none of its text is copied).
 *
 * **Start** an inventory of a site, a place (a room, shelf or box and
 * everything in it) or a saved set: the records of that site that should be
 * there, each with the place storage says it is in (never more than 5,000).
 * **Mark** each as found (the person says where they are: the place storage
 * has it in, or one that contains it, is "in place", any other is "elsewhere"
 * and where) or missing; a record found that wasn't listed is added; a mark
 * can be taken back while the inventory is open (one that added its record
 * takes it off again). **Finish** (confirmed): what
 * was never found becomes missing, and, when asked, each "elsewhere" record's
 * new place is written down as an ordinary storage move (reason correction,
 * today, in the same transaction and with storage's own checks; one moved
 * again since it was found keeps that later move), then the
 * inventory is kept for good with its day and who did it. A record is
 * flagged missing from its latest finished inventory until a later storage
 * move or inventory finds it.
 *
 * **One item** (S-3210): someone who may edit its site's whole catalog marks
 * it missing, or found again, from its own page; a damage and loss incident
 * does it too (incidents.ts). Whatever was said last counts.
 *
 * **Who:** starting, marking and finishing need the right to edit every
 * record of the inventory's site; seeing needs the right to view them.
 * Another site's records, or ones the person can't see, never appear. An
 * inventory a person may not see answers as a missing one.
 *
 * STAFF ONLY. Loaded on first use (service.ts `onDemand`).
 */
import {
  DEFAULT_STORAGE_LEVELS,
  createStorageMove,
  holdsForWholeCatalog,
  indexLocations,
  indexMoves,
  isIsoDay,
  isLocationId,
  isRecordId,
  issue,
  locationContents,
  locationLabel,
  moveHistory,
  storageLocation,
  whereabouts,
  withMove,
  type Access,
  type LocationId,
  type MoveLog,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import {
  insertStorageMove,
  lockStorage,
  readStorage,
  sql,
  storageNow,
  type Queryable,
} from "@oculus/db";
import {
  MAX_INVENTORY_ENTRIES,
  closeInventory,
  countInventoryEntries,
  insertInventory,
  insertMissingMarks,
  listInventories,
  markEntriesApplied,
  markPendingMissing,
  outsideOwners,
  readInventory,
  readInventoryEntries,
  readMissingRecords,
  readRecordGlances,
  readRecordSet,
  removeAddedEntry,
  saveInventoryEntry,
  touchInventory,
  type InventoryOutcome,
  type InventoryScope,
  type MissingMark,
  type OutsideOwner,
  type StoredInventory,
} from "@oculus/db/on-demand";
import { readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import { careRecordSite } from "./care-tasks.js";
import type { SiteRunner } from "./authorities.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";
import { moveRefusal, sameStorage, siteOfPlace } from "./storage-sites.js";
import { randomUUID } from "node:crypto";

export const MAX_INVENTORY_NAME_LENGTH = 200;
export const MAX_INVENTORY_NOTE_LENGTH = 2000;

/** An inventory as listed. */
export interface InventorySummary {
  readonly id: string;
  readonly siteId: string;
  readonly name: string;
  readonly scope: InventoryScope;
  /** The place an inventory of a place checks, as its path ("Archive › Shelf A"). */
  readonly scopeLabel: string | null;
  readonly state: "open" | "finished";
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly movesApplied: boolean;
  readonly version: number;
  readonly counts: StoredInventory["counts"];
}

export interface InventoryEntryView {
  readonly recordId: string;
  readonly title: string | null;
  readonly expectedLabel: string | null;
  readonly outcome: InventoryOutcome;
  readonly foundLocationId: string | null;
  readonly foundLabel: string | null;
  readonly note: string | null;
  /** Where it was found has been written down as a storage move. */
  readonly applied: boolean;
  /**
   * Whose it is when it isn't the organization's (S-633, D-680): the lender
   * of a loan in, or the owner an open intake names. `name` is null for
   * someone who may not read that loan (D-196) or intake (D-351).
   */
  readonly owner: InventoryOwner | null;
}

export interface InventoryOwner {
  readonly from: "loan" | "intake";
  readonly name: string | null;
}

export interface InventoryView extends InventorySummary {
  readonly entries: readonly InventoryEntryView[];
  /** Records the person's site doesn't own, or the person can't edit, left off when it started. */
  readonly skipped: number;
}

export interface MissingView {
  readonly recordId: string;
  readonly title: string | null;
  readonly siteId: string;
  /** The inventory that missed it; null when it was marked missing by itself (S-3210). */
  readonly inventoryId: string | null;
  readonly inventoryName: string | null;
  /** The damage and loss incident that says so, or null. */
  readonly incidentId: string | null;
  /** Who marked it, and what they wrote; null for an inventory's. */
  readonly markedBy: string | null;
  readonly note: string | null;
  readonly since: string;
  readonly expectedLabel: string | null;
}

/** A missing record as a list to look for it with shows it (S-3220). */
export interface MissingDetail extends MissingView {
  /** Its primary ID number, or "". */
  readonly number: string;
  readonly picture: { readonly assetId: string; readonly fileId: string } | null;
}

export interface RecordMissingView {
  /** Its flag, or none. */
  readonly missing: readonly MissingView[];
  /** Whether this person may mark it missing or found. */
  readonly mayMark: boolean;
}

export interface InventoryOperations {
  /** The inventories of the sites the person sees whole, newest first. */
  listInventories(context: unknown): Promise<ServiceResult<readonly InventorySummary[]>>;
  /** One inventory with its entries. */
  readInventory(context: unknown, id: unknown): Promise<ServiceResult<InventoryView>>;
  /**
   * `{ siteId, name, scope: { kind: "site" } | { kind: "location", locationId } |
   * { kind: "set", setId } }`: starts an inventory and lists what should be there.
   */
  startInventory(context: unknown, input: unknown): Promise<ServiceResult<InventoryView>>;
  /**
   * `{ recordId, action: "found" | "missing" | "undo", locationId?, note? }`:
   * `found` needs the place the person is standing in.
   */
  markInventoryRecord(
    context: unknown,
    id: unknown,
    input: unknown,
  ): Promise<ServiceResult<InventoryView>>;
  /** `{ expectedVersion, confirm: true, applyMoves }`: see the module's text. */
  finishInventory(
    context: unknown,
    id: unknown,
    input: unknown,
  ): Promise<ServiceResult<InventoryView>>;
  /** Records flagged missing at the sites the person sees whole; `recordIds` narrows it. */
  missingRecords(context: unknown, input?: unknown): Promise<ServiceResult<readonly MissingView[]>>;
  /** The same, up to 2,000, each with its ID number and first picture: to print (S-3220). */
  missingDetails(context: unknown): Promise<ServiceResult<readonly MissingDetail[]>>;
  /** One record's flag, and whether the person may change it (S-3210). */
  recordMissing(context: unknown, recordId: unknown): Promise<ServiceResult<RecordMissingView>>;
  /**
   * `{ recordId, missing, note? }`: marks an item missing, or found again
   * (`missing: false`), whatever said it was missing (S-3210).
   */
  markMissing(context: unknown, input: unknown): Promise<ServiceResult<RecordMissingView>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const MISSING = (): ServiceRefusal =>
  refusal(["id"], "unknown_inventory", "There is no such inventory.");
const NOT_PERMITTED = (): ServiceRefusal =>
  refusal(["context"], "not_permitted", "You don't have permission to do that.");

function nameOf(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  // eslint-disable-next-line no-control-regex
  if (text.length < 1 || text.length > MAX_INVENTORY_NAME_LENGTH || /[\x00-\x1f\x7f]/.test(text)) {
    return undefined;
  }
  return text;
}

function noteOf(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (text === "") return null;
  // eslint-disable-next-line no-control-regex
  if (text.length > MAX_INVENTORY_NOTE_LENGTH || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) {
    return undefined;
  }
  return text;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function mayEdit(access: Access, site: SiteId): boolean {
  return access.systemManager || holdsForWholeCatalog(access, "records.edit", site);
}

function mayView(access: Access, site: SiteId): boolean {
  return access.systemManager || holdsForWholeCatalog(access, "records.view", site);
}

/**
 * The sites whose records the person may view: "all" for a system manager,
 * otherwise the list, so a list's LIMIT counts only what they may see
 * (train-M3-16's review: filtered after the LIMIT, a site-only reader's list
 * came back short once other sites had more).
 */
async function viewableSites(
  tx: Queryable,
  org: OrganizationId,
  access: Access,
): Promise<"all" | readonly SiteId[]> {
  if (access.systemManager) return "all";
  const rows = await tx.rows<{ id: string }>(sql`
    SELECT id::text AS id FROM public.sites WHERE organization_id = ${org}::uuid`);
  return rows.map((r) => r.id as SiteId).filter((site) => mayView(access, site));
}

/** An outside owner as this person may see it: by name only when they may read the loan or intake. */
function ownerOf(access: Access, owner: OutsideOwner): InventoryOwner {
  const holds = (permission: "records.view" | "records.edit" | "donors.view", site: string) =>
    access.systemManager ||
    (site !== "" && holdsForWholeCatalog(access, permission, site as SiteId));
  const loan = owner.from === "loan";
  const reads = owner.siteIds.every((s) => holds(loan ? "records.edit" : "donors.view", s));
  const agentSite = owner.agentSiteId ?? "";
  const seesAgent = holds("records.view", agentSite) || (!loan && holds("donors.view", agentSite));
  return Object.freeze({
    from: owner.from,
    name: !reads ? null : ((seesAgent ? owner.agentTitle : null) ?? owner.name),
  });
}

/** The organization's places and moves as core reads them, or a refusal. */
async function placesOf(
  tx: Queryable,
  org: OrganizationId,
  options: { readonly lock: boolean },
): Promise<
  | { ok: true; index: ReturnType<typeof indexLocations> & { ok: true }; log: MoveLog }
  | ServiceRefusal
> {
  const stored = await readStorage(tx, org, { lock: options.lock });
  const index = indexLocations(
    stored.levels?.definition ?? { organizationId: org, levels: [...DEFAULT_STORAGE_LEVELS] },
    stored.locations.map((l) => l.definition),
    stored.profiles.map((p) => p.definition),
  );
  const log = index.ok ? indexMoves(index.value, stored.moves) : undefined;
  if (!index.ok || log?.ok !== true) {
    return refusal(["storage"], "unreadable_storage", "The stored locations can't be read now.");
  }
  return { ok: true, index, log: log.value };
}

/** Records' flags, with their places as they are named now. */
async function flagsOf(
  tx: Queryable,
  org: OrganizationId,
  access: Access,
  options: { readonly recordIds?: readonly string[]; readonly limit?: number },
): Promise<readonly MissingView[]> {
  const sites = await viewableSites(tx, org, access);
  const rows = await readMissingRecords(tx, org, sites, options);
  if (rows.length === 0) return Object.freeze([]);
  const places = await placesOf(tx, org, { lock: false });
  const label = (id: string | null): string | null =>
    id === null || !places.ok || !isLocationId(id)
      ? null
      : (locationLabel(places.index.value, id) ?? null);
  return Object.freeze(
    rows
      .filter((r) => mayView(access, r.siteId as SiteId))
      .map(({ expectedLocationId, ...r }) =>
        Object.freeze({ ...r, expectedLabel: label(expectedLocationId) }),
      ),
  );
}

/**
 * Writes marks that records are missing or found again, in the caller's
 * transaction (S-3210), each missing one with the place storage has it in.
 * The caller has checked who may.
 */
export async function writeMissingMarks(
  tx: Queryable,
  org: OrganizationId,
  userId: string,
  marks: readonly Omit<MissingMark, "expectedLocationId">[],
): Promise<void> {
  if (marks.length === 0) return;
  const places = marks.some((m) => m.missing) ? await placesOf(tx, org, { lock: false }) : null;
  await insertMissingMarks(
    tx,
    org,
    marks.map((m) => {
      const where =
        m.missing && places?.ok === true && isRecordId(m.recordId)
          ? whereabouts(places.log, m.recordId)
          : undefined;
      return {
        ...m,
        expectedLocationId: where?.ok === true ? (where.value?.current.id ?? null) : null,
      };
    }),
    userId,
  );
}

export function inventoryOperations(run: SiteRunner): InventoryOperations {
  function viewOf(
    inventory: StoredInventory,
    labelOf: (id: string | null) => string | null,
  ): InventorySummary {
    return Object.freeze({
      id: inventory.id,
      siteId: inventory.siteId,
      name: inventory.name,
      scope: inventory.scope,
      scopeLabel: inventory.scope.kind === "location" ? labelOf(inventory.scope.locationId) : null,
      state: inventory.state,
      startedAt: inventory.startedAt,
      finishedAt: inventory.finishedAt,
      movesApplied: inventory.movesApplied,
      version: inventory.version,
      counts: inventory.counts,
    });
  }

  /**
   * The inventory with its entries, labelled with the places as they are
   * named now: `read` when the caller has read them (every storage move is
   * read and checked with them, so once a request is enough: S-1971).
   */
  async function full(
    tx: Queryable,
    org: OrganizationId,
    inventory: StoredInventory,
    skipped: number,
    access: Access,
    read?: Awaited<ReturnType<typeof placesOf>>,
  ): Promise<ServiceResult<InventoryView>> {
    const places = read ?? (await placesOf(tx, org, { lock: false }));
    const label = (id: string | null): string | null =>
      id === null || !places.ok || !isLocationId(id)
        ? null
        : (locationLabel(places.index.value, id) ?? null);
    const entries = await readInventoryEntries(tx, org, inventory.id);
    const owners = new Map(
      (
        await outsideOwners(
          tx,
          org,
          entries.map((e) => e.recordId),
        )
      ).map((o) => [o.recordId, ownerOf(access, o)]),
    );
    return {
      ok: true,
      value: Object.freeze({
        ...viewOf(inventory, label),
        skipped,
        entries: Object.freeze(
          entries.map((e) =>
            Object.freeze({
              recordId: e.recordId,
              title: e.title,
              expectedLabel: label(e.expectedLocationId),
              outcome: e.outcome,
              foundLocationId: e.foundLocationId,
              foundLabel: label(e.foundLocationId),
              note: e.note,
              applied: e.applied,
              owner: owners.get(e.recordId) ?? null,
            }),
          ),
        ),
      }),
    };
  }

  async function today(tx: Queryable, org: OrganizationId): Promise<string> {
    const [row] = await tx.rows<{ today: string | null }>(
      sql`SELECT public.organization_local_day(${org}::uuid) AS today`,
    );
    return row?.today ?? "";
  }

  /** The site's records, of the given IDs, that exist. */
  async function ofSite(
    tx: Queryable,
    org: OrganizationId,
    site: string,
    ids: readonly string[],
  ): Promise<readonly string[]> {
    if (ids.length === 0) return [];
    const rows = await tx.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.records
      WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid
        AND id = ANY(${[...ids]}::uuid[])`);
    return rows.map((r) => r.id);
  }

  return {
    listInventories(context) {
      return run("listInventories", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const all = access.value.systemManager;
        const sites = await viewableSites(tx, who.organizationId, access.value);
        const rows = await listInventories(tx, who.organizationId, sites);
        const seen = rows.filter((r) => all || mayView(access.value, r.siteId as SiteId));
        const places = await placesOf(tx, who.organizationId, { lock: false });
        const label = (id: string | null): string | null =>
          id === null || !places.ok || !isLocationId(id)
            ? null
            : (locationLabel(places.index.value, id) ?? null);
        return { ok: true, value: Object.freeze(seen.map((r) => viewOf(r, label))) };
      });
    },

    readInventory(context, id) {
      return run("readInventory", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (typeof id !== "string") return MISSING();
        const found = await readInventory(tx, who.organizationId, id);
        if (found === undefined || !mayView(access.value, found.siteId as SiteId)) return MISSING();
        return full(tx, who.organizationId, found, 0, access.value);
      });
    },

    startInventory(context, input) {
      return run("startInventory", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!hasOnly(input, ["siteId", "name", "scope"])) {
          return refusal(
            ["inventory"],
            "invalid_request",
            "An inventory is given as siteId, name and scope.",
          );
        }
        const siteId = own(input, "siteId");
        const name = nameOf(own(input, "name"));
        if (typeof siteId !== "string" || !UUID.test(siteId)) {
          return refusal(["siteId"], "invalid_site", "Choose the site to check.");
        }
        if (name === undefined) {
          return refusal(
            ["name"],
            "invalid_name",
            "Give the inventory a name of 1 to 200 characters on one line.",
          );
        }
        const [site] = await tx.rows<{ id: string }>(sql`
          SELECT id::text AS id FROM public.sites
          WHERE organization_id = ${who.organizationId}::uuid AND id = ${siteId}::uuid`);
        if (site === undefined)
          return refusal(["siteId"], "unknown_site", "There is no such site.");
        if (!mayEdit(access.value, siteId as SiteId)) return NOT_PERMITTED();
        const scopeInput = own(input, "scope");
        const kind = own(scopeInput, "kind");

        await lockStorage(tx, who.organizationId);
        const places = await placesOf(tx, who.organizationId, { lock: false });
        if (!places.ok) return places;
        let scope: InventoryScope;
        let candidates: readonly string[];
        let skipped = 0;
        if (kind === "site" && hasOnly(scopeInput, ["kind"])) {
          scope = { kind: "site" };
          const rows = await tx.rows<{ id: string }>(sql`
            SELECT DISTINCT r.id::text AS id
            FROM public.storage_moves m
            JOIN public.records r ON r.organization_id = m.organization_id AND r.id = m.record_id
            WHERE m.organization_id = ${who.organizationId}::uuid AND r.site_id = ${siteId}::uuid
            LIMIT ${MAX_INVENTORY_ENTRIES + 1}`);
          // Too many before any is dropped (on loan, no place), so the list
          // is never cut short without saying so (train-M3-16's review).
          if (rows.length > MAX_INVENTORY_ENTRIES) {
            return refusal(
              ["scope"],
              "too_many_records",
              `An inventory holds at most ${String(MAX_INVENTORY_ENTRIES)} records: choose a place or a saved set.`,
            );
          }
          candidates = rows.map((r) => r.id);
        } else if (kind === "location" && hasOnly(scopeInput, ["kind", "locationId"])) {
          const locationId = own(scopeInput, "locationId");
          if (
            !isLocationId(locationId) ||
            !sameStorage(siteId, siteOfPlace(storageLocation(places.index.value, locationId))) ||
            storageLocation(places.index.value, locationId) === undefined
          ) {
            return refusal(["scope", "locationId"], "unknown_location", "There is no such place.");
          }
          scope = { kind: "location", locationId };
          const inside = locationContents(places.log, locationId, { within: true });
          if (!inside.ok) return refusal(["scope"], "unknown_location", "There is no such place.");
          const mine = await ofSite(tx, who.organizationId, siteId, inside.value);
          skipped = inside.value.length - mine.length;
          candidates = mine;
        } else if (kind === "set" && hasOnly(scopeInput, ["kind", "setId"])) {
          const setId = own(scopeInput, "setId");
          if (typeof setId !== "string" || !UUID.test(setId)) {
            return refusal(["scope", "setId"], "unknown_set", "There is no such set.");
          }
          const set = await readRecordSet(tx, who.organizationId, setId);
          const shared = set?.sharedSiteId;
          if (
            set === undefined ||
            !(
              set.ownerId === access.userId ||
              (shared !== null && shared !== undefined && mayView(access.value, shared as SiteId))
            )
          ) {
            return refusal(["scope", "setId"], "unknown_set", "There is no such set.");
          }
          scope = { kind: "set", setId };
          const ids = ((set.definition as { recordIds?: unknown }).recordIds ?? []) as unknown[];
          const wanted = ids.filter((x): x is string => typeof x === "string" && UUID.test(x));
          const mine = await ofSite(tx, who.organizationId, siteId, wanted);
          skipped = wanted.length - mine.length;
          candidates = mine;
        } else {
          return refusal(
            ["scope"],
            "invalid_scope",
            "Choose what to check: the site, a place, or a saved set.",
          );
        }
        // What storage says: a record on loan or otherwise outside the organization isn't on the shelves.
        const entries: { recordId: string; expectedLocationId: string | null }[] = [];
        for (const recordId of candidates) {
          if (!isRecordId(recordId)) continue;
          const where = whereabouts(places.log, recordId);
          const current = where.ok ? where.value : null;
          if (current !== null && current.current.kind === "external") {
            skipped += 1;
            continue;
          }
          if (current === null && scope.kind !== "set") continue;
          entries.push({
            recordId,
            expectedLocationId: current === null ? null : current.current.id,
          });
        }
        if (entries.length > MAX_INVENTORY_ENTRIES) {
          return refusal(
            ["scope"],
            "too_many_records",
            `An inventory lists at most ${String(MAX_INVENTORY_ENTRIES)} records. Check a smaller place or a set instead.`,
          );
        }
        const id = randomUUID();
        await insertInventory(tx, who.organizationId, {
          id,
          siteId,
          name,
          scope,
          startedBy: access.userId,
          entries,
        });
        const stored = await readInventory(tx, who.organizationId, id);
        if (stored === undefined) return MISSING();
        return full(tx, who.organizationId, stored, skipped, access.value, places);
      });
    },

    markInventoryRecord(context, id, input) {
      return run("markInventoryRecord", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (typeof id !== "string") return MISSING();
        const found = await readInventory(tx, who.organizationId, id, { lock: true });
        if (found === undefined || !mayView(access.value, found.siteId as SiteId)) return MISSING();
        if (!mayEdit(access.value, found.siteId as SiteId)) return NOT_PERMITTED();
        if (found.state !== "open") {
          return refusal(
            ["id"],
            "inventory_finished",
            "This inventory is finished and can't change.",
          );
        }
        if (!hasOnly(input, ["recordId", "action", "locationId", "note"])) {
          return refusal(
            ["mark"],
            "invalid_request",
            "A mark is given as recordId, action, locationId and note.",
          );
        }
        const recordId = own(input, "recordId");
        const action = own(input, "action");
        const note = noteOf(own(input, "note"));
        if (typeof recordId !== "string" || !isRecordId(recordId)) {
          return refusal(
            ["recordId"],
            "unknown_record",
            "There is no such record in this inventory.",
          );
        }
        if (action !== "found" && action !== "missing" && action !== "undo") {
          return refusal(["action"], "invalid_action", "The action is found, missing or undo.");
        }
        if (note === undefined) {
          return refusal(["note"], "invalid_note", "A note is up to 2,000 characters.");
        }
        const [entry] = await readInventoryEntries(tx, who.organizationId, id, recordId);
        let expected = entry?.expectedLocationId ?? null;
        const places = await placesOf(tx, who.organizationId, { lock: false });
        if (!places.ok) return places;
        if (entry === undefined) {
          // Found but not listed: only a record of this site that exists, and (while there are entries to spare) its recorded place.
          if (action === "undo") {
            return refusal(
              ["recordId"],
              "unknown_record",
              "There is no such record in this inventory.",
            );
          }
          if ((await countInventoryEntries(tx, who.organizationId, id)) >= MAX_INVENTORY_ENTRIES) {
            return refusal(["recordId"], "too_many_records", "This inventory is full.");
          }
          const mine = await ofSite(tx, who.organizationId, found.siteId, [recordId]);
          if (mine.length === 0) {
            return refusal(["recordId"], "unknown_record", "There is no such record at this site.");
          }
          const where = whereabouts(places.log, recordId);
          expected = where.ok && where.value !== null ? where.value.current.id : null;
        }
        let outcome: InventoryOutcome = "missing";
        let foundAt: string | null = null;
        if (action === "undo") outcome = "pending";
        if (action === "found") {
          const locationId = own(input, "locationId");
          if (
            !isLocationId(locationId) ||
            storageLocation(places.index.value, locationId) === undefined ||
            // Another site's place only where the record is already kept (S-3540).
            (locationId !== expected &&
              !sameStorage(
                found.siteId,
                siteOfPlace(storageLocation(places.index.value, locationId)),
              ))
          ) {
            return refusal(["locationId"], "unknown_location", "Say which place you found it in.");
          }
          const inside = locationContents(places.log, locationId, { within: true });
          const here = inside.ok && inside.value.includes(recordId);
          outcome = here ? "in_place" : "elsewhere";
          foundAt = here ? null : locationId;
        }
        if (action === "undo" && entry?.added === true) {
          // It was never on the list, so it isn't one still to find (S-1970).
          await removeAddedEntry(tx, who.organizationId, id, recordId);
        } else {
          await saveInventoryEntry(tx, who.organizationId, id, {
            recordId,
            expectedLocationId: expected,
            outcome,
            foundLocationId: foundAt,
            note,
            userId: access.userId,
          });
        }
        await touchInventory(tx, who.organizationId, id);
        const stored = await readInventory(tx, who.organizationId, id);
        if (stored === undefined) return MISSING();
        return full(tx, who.organizationId, stored, 0, access.value, places);
      });
    },

    finishInventory(context, id, input) {
      return run("finishInventory", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (typeof id !== "string") return MISSING();
        // Storage first (the storage lock is taken before any inventory row, as moves do).
        await lockStorage(tx, who.organizationId);
        const found = await readInventory(tx, who.organizationId, id, { lock: true });
        if (found === undefined || !mayView(access.value, found.siteId as SiteId)) return MISSING();
        if (!mayEdit(access.value, found.siteId as SiteId)) return NOT_PERMITTED();
        if (!hasOnly(input, ["expectedVersion", "confirm", "applyMoves"])) {
          return refusal(
            ["finish"],
            "invalid_request",
            "Finishing is given as expectedVersion, confirm and applyMoves.",
          );
        }
        if (own(input, "confirm") !== true) {
          return refusal(
            ["confirm"],
            "confirmation_needed",
            "Finishing marks everything not found as missing and keeps the inventory as it is. Confirm to go on.",
          );
        }
        const applyMoves = own(input, "applyMoves");
        if (applyMoves !== undefined && typeof applyMoves !== "boolean") {
          return refusal(["applyMoves"], "invalid_request", "applyMoves is true or false.");
        }
        if (found.state !== "open") {
          return refusal(["id"], "inventory_finished", "This inventory is already finished.");
        }
        if (own(input, "expectedVersion") !== found.version) {
          return {
            ok: false,
            issues: [
              issue(
                ["expectedVersion"],
                "version_conflict",
                "This inventory changed. Look again, then finish it.",
              ),
            ],
          };
        }
        const apply = applyMoves === true;
        await markPendingMissing(tx, who.organizationId, id, access.userId);
        if (apply) {
          const places = await placesOf(tx, who.organizationId, { lock: false });
          if (!places.ok) return places;
          let log = places.log;
          const day = await today(tx, who.organizationId);
          if (!isIsoDay(day))
            return refusal(["applyMoves"], "invalid_time", "Today's date can't be read now.");
          const now = new Date(await storageNow(tx));
          const entries = await readInventoryEntries(tx, who.organizationId, id);
          const done: string[] = [];
          for (const e of entries) {
            if (e.outcome !== "elsewhere" || e.foundLocationId === null) continue;
            // Deleted since: there is nothing left to place.
            if (e.title === null) continue;
            // Moved since it was found (S-1970): that later move says where
            // it is now, and the inventory mustn't write over it.
            const { checkedAt } = e;
            const moves = moveHistory(log, e.recordId as RecordId);
            if (
              checkedAt !== null &&
              moves.ok &&
              moves.value.some((m) => m.recordedAt > checkedAt)
            ) {
              continue;
            }
            const made = createStorageMove(
              {
                organizationId: who.organizationId,
                recordId: e.recordId as RecordId,
                locationId: e.foundLocationId as LocationId,
                movedOn: day,
                reason: "correction",
                note: `Found in the inventory "${found.name}"`.slice(0, 2000),
              },
              now,
            );
            if (!made.ok) return { ok: false, issues: made.issues };
            const next = withMove(log, made.value, now);
            if (!next.ok) {
              return refusal(
                ["applyMoves"],
                "move_refused",
                `Where "${e.title}" was found can't be written down: ${next.issues[0]?.message ?? "storage refused it"}`,
              );
            }
            log = next.value;
            const saved = await insertStorageMove(
              tx,
              who.organizationId,
              made.value.id,
              made.value,
              access.userId,
              made.value.recordedAt,
            );
            if (!saved.ok) {
              return moveRefusal(
                saved.code,
                ["applyMoves"],
                refusal(["applyMoves"], "move_refused", `"${e.title}" no longer exists.`),
              );
            }
            done.push(e.recordId);
          }
          await markEntriesApplied(tx, who.organizationId, id, done);
        }
        const closed = await closeInventory(
          tx,
          who.organizationId,
          id,
          access.userId,
          found.version,
          apply,
        );
        if (!closed) {
          return {
            ok: false,
            issues: [
              issue(
                ["expectedVersion"],
                "version_conflict",
                "This inventory changed. Look again, then finish it.",
              ),
            ],
          };
        }
        const stored = await readInventory(tx, who.organizationId, id);
        if (stored === undefined) return MISSING();
        return full(tx, who.organizationId, stored, 0, access.value);
      });
    },

    missingRecords(context, input) {
      return run("missingRecords", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (input !== undefined && !hasOnly(input, ["recordIds"])) {
          return refusal(["missing"], "invalid_request", "Narrow the list with recordIds only.");
        }
        const wanted = own(input, "recordIds");
        if (wanted !== undefined && (!Array.isArray(wanted) || wanted.length > 500)) {
          return refusal(["recordIds"], "invalid_request", "recordIds is a list of up to 500 IDs.");
        }
        return {
          ok: true,
          value: await flagsOf(
            tx,
            who.organizationId,
            access.value,
            wanted === undefined ? {} : { recordIds: wanted as string[] },
          ),
        };
      });
    },

    missingDetails(context) {
      return run("missingDetails", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const flags = await flagsOf(tx, who.organizationId, access.value, { limit: 2_000 });
        const glances = await readRecordGlances(
          tx,
          who.organizationId,
          flags.map((f) => f.recordId),
        );
        return {
          ok: true,
          value: Object.freeze(
            flags.map((f) => {
              const seen = glances.get(f.recordId);
              return Object.freeze({
                ...f,
                number: seen?.number ?? "",
                picture: seen?.picture ?? null,
              });
            }),
          ),
        };
      });
    },

    recordMissing(context, recordId) {
      return run("recordMissing", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (typeof recordId !== "string") {
          return refusal(["recordId"], "invalid_request", "Give the record's ID.");
        }
        const mine = await careRecordSite(tx, org, access.value, recordId, "edit");
        const missing = await flagsOf(tx, org, access.value, { recordIds: [recordId] });
        return { ok: true, value: Object.freeze({ missing, mayMark: mine.ok }) };
      });
    },

    markMissing(context, input) {
      return run("markMissing", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!hasOnly(input, ["recordId", "missing", "note"])) {
          return refusal(
            ["mark"],
            "invalid_request",
            "A mark is given as recordId, missing and note.",
          );
        }
        const missing = own(input, "missing");
        const note = noteOf(own(input, "note"));
        if (typeof missing !== "boolean") {
          return refusal(["missing"], "invalid_request", "missing is true or false.");
        }
        if (note === undefined) {
          return refusal(["note"], "invalid_note", "A note is up to 2,000 characters.");
        }
        const record = await careRecordSite(tx, org, access.value, own(input, "recordId"), "edit");
        if (!record.ok) return record;
        const recordIds = [record.recordId];
        const before = await flagsOf(tx, org, access.value, { recordIds });
        if (before.length > 0 === missing) {
          return missing
            ? refusal(["missing"], "already_missing", "This item is already marked missing.")
            : refusal(["missing"], "not_missing", "This item isn't marked missing any more.");
        }
        await writeMissingMarks(tx, org, access.userId, [
          { recordId: record.recordId, missing, note, incidentId: null },
        ]);
        return {
          ok: true,
          value: Object.freeze({
            missing: await flagsOf(tx, org, access.value, { recordIds }),
            mayMark: true,
          }),
        };
      });
    },
  };
}
