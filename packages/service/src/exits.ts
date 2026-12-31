/**
 * Object exit through the service (T-168b1, D-354; core: exits.ts; db:
 * exits.ts, 0392). Loaded on demand.
 *
 * **Who.** As intakes (D-351): an exit belongs to the site it leaves.
 * Reading takes `donors.view` there, changing it `donors.edit`: recipients
 * are donor data. Another site's exit, another organization's and a missing
 * one answer alike (`unknown_exit`). The records it names (the recipient's
 * and authoriser's agent records, the catalogued objects) are checked as an
 * intake's: a newly named one takes `donors.edit` on its home site; ones
 * the stored exit names already stay; a reader sees a named record's ID only
 * when they may see that record. The intake it returns must be one the
 * person may read (`donors.view` on its site); a reader who can't see that
 * intake isn't told its ID. A save checks the stored version first, and the
 * person must be allowed on the site before and after.
 *
 * **Moves** (T-168b2, D-354 amended). `recordExitMove` writes one
 * catalogued object's move out of a `done` exit (core's `exitMove`: a
 * `departure`, or the exit's temporary reason due back on its return day)
 * and the exit's link to it in one save, under the organization's storage
 * lock, as a loan's move is. It takes `donors.edit` on the exit's site and
 * `records.edit` on the object's home site (as any move). The links are the
 * service's: a save sends back `moves` as it was shown, or none, and the
 * stored ones are kept (a reader sees only the moves of records they may
 * see).
 *
 * **Repatriations** (T-171e, D-655). An exit of reason `repatriation` is made
 * by a NAGPRA repatriation request's transfer, never here, and can be told
 * apart as one: it is seen only with `nagpra.view` on its site as well, and
 * changed only with `nagpra.edit`; its number, method, day authorised and
 * notes may be corrected here, everything else is the request's. Someone
 * without `nagpra.view` is told there is no such exit.
 *
 * STAFF ONLY: nothing here is ever public. Exits are never deleted.
 */
import {
  createStorageMove,
  grantPermissions,
  holdsForWholeCatalog,
  indexLocations,
  indexMoves,
  DEFAULT_STORAGE_LEVELS,
  withMove,
  type StorageMove,
  isRecordId,
  issue,
  type Access,
  type Issue,
  type OrganizationId,
  type RecordId,
  type RolePermission,
  type SiteId,
} from "@oculus/core";
// Its own entry point, so one-request start-up never loads it (D-273).
import {
  exitLeaveIssues,
  exitMove,
  exitNumberKey,
  exitOverdue,
  isExitId,
  isTemporaryExit,
  newExitId,
  validateExit,
  type ObjectExit,
} from "@oculus/core/exits";
import { intakeNumberKey, validateIntake, type Intake } from "@oculus/core/intakes";
import {
  insertStorageMove,
  lockStorage,
  readRecordPlace,
  readStorage,
  sql,
  storageNow,
  type Queryable,
} from "@oculus/db";
import {
  MAX_EXITS,
  countExits,
  exitsOfRecord,
  insertExit,
  intakeSites,
  readExit,
  readExitHistory,
  readExits,
  readIntake,
  updateExit,
  updateIntake,
  type StoredExit,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess, recordPlaces } from "./access.js";
import type { Runner } from "./admin.js";
import { keepHiddenLinks } from "./hidden-links.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";
import { moveRefusal } from "./storage-sites.js";

/** An exit as staff see it. */
export interface ExitView {
  readonly exit: ObjectExit;
  readonly version: number;
  readonly updatedAt: string;
  /** Open and past its return date, on the organization's day. */
  readonly overdue: boolean;
}

export interface ExitVersion {
  readonly version: number;
  readonly exit: ObjectExit;
  readonly savedBy: string;
  readonly savedAt: string;
}

export interface ExitOperations {
  /** Every exit of the sites where the person holds `donors.view`, newest first. */
  listExits(context: unknown): Promise<ServiceResult<readonly ExitView[]>>;
  readExit(context: unknown, exitId: unknown): Promise<ServiceResult<ExitView>>;
  /**
   * Saves an exit: a new one when `exitId` is null (expected version 0;
   * the service gives it its ID and organization), otherwise the whole
   * exit again at `expectedVersion`.
   */
  saveExit(
    context: unknown,
    exitId: unknown,
    exit: unknown,
    options: {
      readonly expectedVersion: unknown;
      /**
       * S-342: also mark the intake this exit returns `returned` on the
       * day it left, in the same save. Only for an exit saved `done` (or
       * `returned`) naming an open intake the person may change.
       */
      readonly returnIntake?: unknown;
    },
  ): Promise<ServiceResult<ExitView>>;
  exitHistory(context: unknown, exitId: unknown): Promise<ServiceResult<readonly ExitVersion[]>>;
  /** The exits naming a record the person may view, on sites where they hold `donors.view`. */
  recordExits(context: unknown, recordId: unknown): Promise<ServiceResult<readonly ExitView[]>>;
  /**
   * One catalogued object's move out of a `done` exit, and the exit's link
   * to it, in one save (T-168b2): `{ recordId, locationId, movedOn?, note? }`
   * at the exit's `expectedVersion`.
   */
  recordExitMove(
    context: unknown,
    exitId: unknown,
    move: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<{ readonly move: StorageMove; readonly exit: ExitView }>>;
}

const EXIT_MOVE_KEYS = ["recordId", "locationId", "movedOn", "note"] as const;

type Refusal = ServiceRefusal;

function refusal(path: (string | number)[], code: string, message: string): Refusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): Refusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN = (): Refusal => refusal(["exitId"], "unknown_exit", "There is no such exit here.");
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

function prefixed(issues: readonly Issue[]): Refusal {
  return {
    ok: false,
    issues: issues.map((i) => issue(["exit", ...i.path], i.code, i.message)),
  };
}

/** The sites where the person holds `permission` for the whole catalog, or "all". */
function sitesWith(access: Access, permission: RolePermission): "all" | readonly string[] {
  if (access.systemManager) return "all";
  const sites = new Set<string>();
  for (const g of access.grants) {
    if (g.scope !== null || !grantPermissions(g).includes(permission)) continue;
    if (g.siteId === null) return "all";
    sites.add(g.siteId);
  }
  return [...sites];
}

/** What a repatriation's request decided of its exit, whatever its keys' order (T-171e). */
function requestsOwn(exit: ObjectExit): string {
  const free = ["number", "method", "authorisedOn", "notes", "moves"];
  const sorted = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sorted)
      : typeof v === "object" && v !== null
        ? Object.entries(v)
            .sort(([x], [y]) => (x < y ? -1 : 1))
            .map(([k, w]) => [k, sorted(w)])
        : v;
  return JSON.stringify(
    sorted(Object.fromEntries(Object.entries(exit).filter(([k]) => !free.includes(k)))),
  );
}

/** A list of moves' links compared whatever its keys' order; anything else never matches one. */
function movesKey(moves: unknown): string {
  if (moves === undefined) return "none";
  if (!Array.isArray(moves)) return "invalid";
  return JSON.stringify(
    moves.map((m: unknown) => {
      if (typeof m !== "object" || m === null || Array.isArray(m)) return null;
      const keys = Object.keys(m).sort();
      if (keys.length !== 2 || keys[0] !== "moveId" || keys[1] !== "recordId") return null;
      const { moveId, recordId } = m as Record<string, unknown>;
      return [recordId, moveId];
    }),
  );
}

/** Whether the person holds `permission` for the site's whole catalog. */
const may = (access: Access, permission: "donors.view" | "donors.edit", siteId: string): boolean =>
  access.systemManager || holdsForWholeCatalog(access, permission, siteId as SiteId);

/** `may` for one exit: a repatriation also takes the NAGPRA permission (T-171e). */
export const mayExit = (
  access: Access,
  permission: "donors.view" | "donors.edit",
  exit: ObjectExit,
): boolean =>
  may(access, permission, exit.siteId) &&
  (exit.reason !== "repatriation" ||
    access.systemManager ||
    (holdsForWholeCatalog(access, "nagpra.view", exit.siteId) &&
      (permission === "donors.view" || holdsForWholeCatalog(access, "nagpra.edit", exit.siteId))));

/** An exit as stored now, read back through core. */
export function readStoredExit(stored: StoredExit): ObjectExit | undefined {
  const valid = validateExit(stored.definition);
  return valid.ok ? valid.value : undefined;
}

/** The records an exit names. */
const recordsOf = (exit: ObjectExit): readonly RecordId[] =>
  [
    exit.recipient?.recordId,
    exit.authorisedBy?.recordId,
    ...exit.objects.map((o) => o.recordId),
    ...(exit.moves ?? []).map((m) => m.recordId),
  ].filter((id) => id !== undefined);

export function exitOperations(run: Runner): ExitOperations {
  const places = recordPlaces();
  async function accessOf(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<{ ok: true; access: Access; userId: string } | Refusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    return { ok: true, access: access.value, userId: access.userId };
  }

  async function today(tx: Queryable, org: OrganizationId): Promise<string> {
    const [row] = await tx.rows<{ today: string | null }>(
      sql`SELECT public.organization_local_day(${org}::uuid) AS today`,
    );
    return row?.today ?? new Date().toISOString().slice(0, 10);
  }

  /**
   * The exit as this person sees it: a named record's ID only when they
   * may see that record (`records.view` or `donors.view` on its home site;
   * as intakes), and the intake it returns only when they may read it.
   */
  /** Whether the person may see a record: `records.view` or `donors.view` on its home site. */
  function seer(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
  ): (id: RecordId | undefined) => Promise<boolean> {
    return async (id) => {
      if (id === undefined || access.systemManager) return true;
      const place = await places.of(tx, org, id);
      return (
        place?.siteId != null &&
        (holdsForWholeCatalog(access, "records.view", place.siteId) ||
          holdsForWholeCatalog(access, "donors.view", place.siteId))
      );
    };
  }

  async function shown(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    raw: ObjectExit,
    /** The sites of the intakes a list's exits return, read together; asked here when left out. */
    known?: ReadonlyMap<string, string>,
  ): Promise<ObjectExit> {
    const sees = seer(tx, org, access);
    const party = async (p: ObjectExit["recipient"]): Promise<ObjectExit["recipient"]> => {
      if (p === undefined || (await sees(p.recordId))) return p;
      return Object.freeze(p.name === undefined ? {} : { name: p.name });
    };
    const objects = [];
    for (const o of raw.objects) {
      if (await sees(o.recordId)) objects.push(o);
      else {
        objects.push(
          Object.freeze({
            description: o.description,
            ...(o.count === undefined ? {} : { count: o.count }),
            ...(o.condition === undefined ? {} : { condition: o.condition }),
          }),
        );
      }
    }
    const recipient = await party(raw.recipient);
    const authorisedBy = await party(raw.authorisedBy);
    // The intake it returns, only when the reader may read that intake.
    let hideIntake = false;
    if (raw.intakeId !== undefined && !access.systemManager) {
      const site = (known ?? (await intakeSites(tx, org, [raw.intakeId]))).get(raw.intakeId);
      hideIntake = site === undefined || !may(access, "donors.view", site);
    }
    const rest = Object.fromEntries(
      Object.entries(raw).filter(([key]) => key !== "intakeId"),
    ) as unknown as ObjectExit;
    // A move's link shows only with its record (T-168b2).
    const moves = [];
    for (const m of raw.moves ?? []) {
      if (await sees(m.recordId)) moves.push(m);
    }
    const exit: ObjectExit = Object.freeze({
      ...(hideIntake ? rest : raw),
      ...(recipient === undefined ? {} : { recipient }),
      ...(authorisedBy === undefined ? {} : { authorisedBy }),
      objects: Object.freeze(objects),
      ...(raw.moves === undefined ? {} : { moves: Object.freeze(moves) }),
    });
    return exit;
  }

  async function viewOf(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    raw: ObjectExit,
    stored: StoredExit,
    day: string,
    known?: ReadonlyMap<string, string>,
  ): Promise<ExitView> {
    const exit = await shown(tx, org, access, raw, known);
    return Object.freeze({
      exit,
      version: stored.version,
      updatedAt: stored.updatedAt,
      overdue: exitOverdue(exit, day),
    });
  }

  /** The records a candidate names exist here, are of the right kind, and the person may view them. */
  async function checkRecords(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    exit: ObjectExit,
    before: ObjectExit | undefined,
  ): Promise<Refusal | undefined> {
    // Records the stored exit names already stay as they are, whoever
    // named them (as intakes, review of T-168a); a newly named one is checked.
    // Keyed by role, so a record named in one role isn't moved to another
    // unchecked (review of T-168b1).
    const already = new Set<string>(
      before === undefined
        ? []
        : [
            `recipient ${before.recipient?.recordId ?? ""}`,
            `authorisedBy ${before.authorisedBy?.recordId ?? ""}`,
            ...before.objects.map((o) => `objects ${o.recordId ?? ""}`),
          ],
    );
    const named: [RecordId, (string | number)[], "agent" | "object"][] = [];
    const roleOf = (path: (string | number)[]): string => String(path[1]);
    if (exit.recipient?.recordId !== undefined) {
      named.push([exit.recipient.recordId, ["exit", "recipient", "recordId"], "agent"]);
    }
    if (exit.authorisedBy?.recordId !== undefined) {
      named.push([exit.authorisedBy.recordId, ["exit", "authorisedBy", "recordId"], "agent"]);
    }
    exit.objects.forEach((o, i) => {
      if (o.recordId !== undefined) {
        named.push([o.recordId, ["exit", "objects", i, "recordId"], "object"]);
      }
    });
    for (const [id, path, role] of named) {
      const place = await readRecordPlace(tx, org, id);
      if (place === undefined) return UNKNOWN_RECORD(path);
      // Naming a record keeps it from being deleted, so, as accessions do,
      // a new one takes `donors.edit` on its home site (as intakes).
      if (
        !already.has(`${roleOf(path)} ${id}`) &&
        !access.systemManager &&
        (place.siteId === null || !holdsForWholeCatalog(access, "donors.edit", place.siteId))
      ) {
        return place.siteId !== null &&
          (holdsForWholeCatalog(access, "records.view", place.siteId) ||
            holdsForWholeCatalog(access, "donors.view", place.siteId))
          ? refusal(path, "not_permitted", NOT_PERMITTED_MESSAGE)
          : UNKNOWN_RECORD(path);
      }
      if (role === "agent" && place.kind !== "agent") {
        return refusal(
          path,
          "not_an_agent",
          "A recipient or who authorised it is a person, family or organization record.",
        );
      }
      if (role === "object" && ["agent", "place", "event"].includes(place.kind)) {
        return refusal(
          path,
          "not_an_object",
          "An object is an object, archival unit or scan record.",
        );
      }
    }
    return undefined;
  }

  return {
    listExits(context) {
      return run("listExits", context, async (tx, who) => {
        const got = await accessOf(tx, who);
        if (!got.ok) return got;
        const sites = sitesWith(got.access, "donors.view");
        if (sites !== "all" && sites.length === 0) return NOT_PERMITTED();
        const day = await today(tx, who.organizationId);
        const out: ExitView[] = [];
        const all = (await readExits(tx, who.organizationId, sites)).flatMap((stored) => {
          const exit = readStoredExit(stored);
          return exit !== undefined && mayExit(got.access, "donors.view", exit)
            ? [{ exit, stored }]
            : [];
        });
        if (!got.access.systemManager) {
          await places.load(
            tx,
            who.organizationId,
            all.flatMap((x) => recordsOf(x.exit)),
          );
        }
        // One question for every intake they return, not one an exit.
        const known = got.access.systemManager
          ? undefined
          : await intakeSites(
              tx,
              who.organizationId,
              all.flatMap((x) => (x.exit.intakeId === undefined ? [] : [x.exit.intakeId])),
            );
        for (const { exit, stored } of all) {
          out.push(await viewOf(tx, who.organizationId, got.access, exit, stored, day, known));
        }
        return { ok: true, value: Object.freeze(out.reverse()) };
      });
    },

    readExit(context, exitId) {
      return run("readExit", context, async (tx, who) => {
        const got = await accessOf(tx, who);
        if (!got.ok) return got;
        if (!isExitId(exitId)) return UNKNOWN();
        const stored = await readExit(tx, who.organizationId, exitId);
        const exit = stored === undefined ? undefined : readStoredExit(stored);
        if (stored === undefined || exit === undefined) return UNKNOWN();
        if (!mayExit(got.access, "donors.view", exit)) return UNKNOWN();
        return {
          ok: true,
          value: await viewOf(
            tx,
            who.organizationId,
            got.access,
            exit,
            stored,
            await today(tx, who.organizationId),
          ),
        };
      });
    },

    saveExit(context, exitId, input, options) {
      return run("saveExit", context, async (tx, who) => {
        const org = who.organizationId;
        const got = await accessOf(tx, who);
        if (!got.ok) return got;
        const editSites = sitesWith(got.access, "donors.edit");
        if (editSites !== "all" && editSites.length === 0) return NOT_PERMITTED();
        const expected = options.expectedVersion;
        if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 0) {
          return BAD_VERSION();
        }
        if (typeof input !== "object" || input === null || Array.isArray(input)) {
          return refusal(["exit"], "not_an_object", "The exit is an object.");
        }
        const isNew = exitId === null;
        if (isNew && expected !== 0) return BAD_VERSION();
        if (!isNew && !isExitId(exitId)) return UNKNOWN();
        let before: ObjectExit | undefined;
        if (!isNew) {
          const stored = await readExit(tx, org, exitId);
          before = stored === undefined ? undefined : readStoredExit(stored);
          if (stored === undefined || before === undefined) return UNKNOWN();
          if (!mayExit(got.access, "donors.view", before)) return UNKNOWN();
          if (!mayExit(got.access, "donors.edit", before)) return NOT_PERMITTED();
          if (stored.version !== expected) return CONFLICT();
        } else if ((await countExits(tx, org)) >= MAX_EXITS) {
          return refusal(
            ["exit"],
            "too_many",
            `An organization keeps at most ${String(MAX_EXITS)} exits.`,
          );
        }
        const kept = await keepHiddenLinks(
          seer(tx, org, got.access),
          "exit",
          ["recipient", "authorisedBy"],
          before,
          input as Record<string, unknown>,
        );
        if (!kept.ok) return kept;
        let named = kept.value;
        // The intake it returns (review of T-168b1): one sent must be one the
        // person may read, whatever the stored exit names (so sending one is
        // no test of a hidden link); a link they aren't shown stays when they
        // leave it out, and can't be swapped for another.
        const readable = async (id: unknown): Promise<boolean> => {
          if (!isRecordId(id)) return false;
          const linked = await readIntake(tx, org, id);
          const intake = linked === undefined ? undefined : validateIntake(linked.definition);
          return intake?.ok === true && may(got.access, "donors.view", intake.value.siteId);
        };
        const sent = Object.hasOwn(named, "intakeId") ? named.intakeId : undefined;
        if (sent !== undefined && isRecordId(sent) && !(await readable(sent))) {
          return refusal(["exit", "intakeId"], "unknown_intake", "There is no such intake here.");
        }
        if (before?.intakeId !== undefined && !(await readable(before.intakeId))) {
          if (sent === undefined) named = { ...named, intakeId: before.intakeId };
          else if (sent !== before.intakeId) {
            return refusal(
              ["exit", "intakeId"],
              "not_permitted",
              `${NOT_PERMITTED_MESSAGE} It returns an intake you can't see; that stays as it is.`,
            );
          }
        }
        for (const key of ["id", "organizationId"] as const) {
          const own = Object.hasOwn(named, key) ? named[key] : undefined;
          const wanted = key === "id" ? (isNew ? undefined : exitId) : org;
          if (own !== undefined && own !== wanted) {
            return refusal(["exit", key], "not_allowed", `Leave ${key} out: the service sets it.`);
          }
        }
        // The moves' links are the service's (T-168b2): sent back as shown,
        // or left out; the stored ones are kept, hidden ones included.
        if (Object.hasOwn(named, "moves")) {
          const shownMoves =
            before === undefined ? undefined : (await shown(tx, org, got.access, before)).moves;
          if (movesKey(named.moves) !== movesKey(shownMoves)) {
            return refusal(
              ["exit", "moves"],
              "not_allowed",
              "Leave moves as they are: an object's move out is recorded on its own.",
            );
          }
        }
        const unmoved = Object.fromEntries(Object.entries(named).filter(([k]) => k !== "moves"));
        const candidate = validateExit({
          ...unmoved,
          ...(before?.moves === undefined ? {} : { moves: before.moves }),
          id: isNew ? newExitId() : exitId,
          organizationId: org,
        });
        if (!candidate.ok) return prefixed(candidate.issues);
        const next = candidate.value;
        if (!may(got.access, "donors.edit", next.siteId)) {
          return refusal(["exit", "siteId"], "not_permitted", NOT_PERMITTED_MESSAGE);
        }
        // A repatriation is its request's (T-171e): not begun, ended or remade here.
        if (before?.reason === "repatriation" || next.reason === "repatriation") {
          if (before === undefined || requestsOwn(before) !== requestsOwn(next)) {
            return refusal(
              ["exit", "reason"],
              "from_request",
              "A repatriation is recorded from its NAGPRA request: here only its number, method, day authorised and notes change.",
            );
          }
        }
        // Once objects moved, what the moves were made from stays (review of
        // T-168b2): a reason for good or for a while stays so, and the day it
        // left never moves later than it was.
        if (before?.moves !== undefined && before.moves.length > 0) {
          if (isTemporaryExit(before.reason) !== isTemporaryExit(next.reason)) {
            return refusal(
              ["exit", "reason"],
              "moved",
              "Objects of this exit were moved in storage as leaving for good or for a while; that stays.",
            );
          }
          if (
            before.exitedOn !== undefined &&
            next.exitedOn !== undefined &&
            next.exitedOn > before.exitedOn
          ) {
            return refusal(
              ["exit", "exitedOn"],
              "moved",
              "Objects of this exit were moved in storage; the day it left can't be later.",
            );
          }
        }
        // Authorised before it leaves (S-631, D-712).
        const early = exitLeaveIssues(next, before);
        if (early.length > 0) return prefixed(early);
        const refused = await checkRecords(tx, org, got.access, next, before);
        if (refused !== undefined) return refused;
        // S-342: the intake it returns, marked returned on the day it left,
        // in this same save (written after the exit, so a refusal of either
        // leaves both as they were).
        const returnIntake = options.returnIntake;
        if (returnIntake !== undefined && typeof returnIntake !== "boolean") {
          return refusal(["options", "returnIntake"], "invalid", "returnIntake is true or false.");
        }
        let intakeToReturn: { intake: Intake; version: number } | undefined;
        if (returnIntake === true) {
          const left = next.exitedOn;
          if ((next.status !== "done" && next.status !== "returned") || left === undefined) {
            return refusal(
              ["options", "returnIntake"],
              "not_done",
              "Mark the intake returned when the exit is done, with the day it left.",
            );
          }
          if (next.intakeId === undefined) {
            return refusal(
              ["options", "returnIntake"],
              "no_intake",
              "This exit returns no intake.",
            );
          }
          const linked = await readIntake(tx, org, next.intakeId);
          const valid = linked === undefined ? undefined : validateIntake(linked.definition);
          if (
            linked === undefined ||
            valid?.ok !== true ||
            !may(got.access, "donors.view", valid.value.siteId)
          ) {
            return refusal(["exit", "intakeId"], "unknown_intake", "There is no such intake here.");
          }
          if (!may(got.access, "donors.edit", valid.value.siteId)) {
            return refusal(["options", "returnIntake"], "not_permitted", NOT_PERMITTED_MESSAGE);
          }
          if (valid.value.status !== "open") {
            return refusal(
              ["options", "returnIntake"],
              "intake_not_open",
              "The intake isn't open (it was returned, accessioned, kept or closed already).",
            );
          }
          const returned = validateIntake({ ...valid.value, status: "returned", returnedOn: left });
          if (!returned.ok) {
            return {
              ok: false,
              issues: returned.issues.map((i) => issue(["intake", ...i.path], i.code, i.message)),
            };
          }
          intakeToReturn = { intake: returned.value, version: linked.version };
        }
        const key = exitNumberKey(next.number);
        const saved = isNew
          ? await insertExit(tx, next, key, got.userId)
          : await updateExit(tx, next, key, got.userId, expected);
        if (!saved.ok) {
          switch (saved.code) {
            case "duplicate_number":
              return refusal(
                ["exit", "number"],
                "duplicate_number",
                "Another exit has this exit number.",
              );
            case "missing_record":
              return UNKNOWN_RECORD(["exit"]);
            case "retry":
              return refusal(
                ["exit"],
                "retry",
                "Someone else was saving at the same moment. Try again.",
              );
            case "refused":
              return refusal(
                ["exit"],
                saved.constraint ?? "refused",
                "The database refused this change.",
              );
            default:
              return CONFLICT();
          }
        }
        if (intakeToReturn !== undefined) {
          const { intake, version } = intakeToReturn;
          const marked = await updateIntake(
            tx,
            intake,
            intakeNumberKey(intake.number),
            got.userId,
            version,
          );
          if (!marked.ok) {
            // A refusal rolls the exit's save back with it (the runner).
            return refusal(
              ["exit", "intakeId"],
              marked.code === "version_conflict" ? "retry" : "intake_not_returned",
              "The intake was being changed at the same moment. Try again.",
            );
          }
        }
        return {
          ok: true,
          value: await viewOf(tx, org, got.access, next, saved.value, await today(tx, org)),
        };
      });
    },

    exitHistory(context, exitId) {
      return run("exitHistory", context, async (tx, who) => {
        const org = who.organizationId;
        const got = await accessOf(tx, who);
        if (!got.ok) return got;
        if (!isExitId(exitId)) return UNKNOWN();
        const stored = await readExit(tx, org, exitId);
        const now = stored === undefined ? undefined : readStoredExit(stored);
        if (now === undefined) return UNKNOWN();
        const versions: ExitVersion[] = [];
        const saved = (await readExitHistory(tx, org, exitId)).flatMap((v) => {
          const d = validateExit(v.definition);
          return d.ok ? [{ v, exit: d.value }] : [];
        });
        const known = await intakeSites(
          tx,
          org,
          saved.flatMap((x) => (x.exit.intakeId === undefined ? [] : [x.exit.intakeId])),
        );
        for (const { v, exit } of saved) {
          versions.push(
            Object.freeze({
              version: v.version,
              // Each version hides what the current view hides (review of T-168b1).
              exit: await shown(tx, org, got.access, exit, known),
              savedBy: v.savedBy,
              savedAt: v.savedAt,
            }),
          );
        }
        if (!mayExit(got.access, "donors.view", now)) return UNKNOWN();
        // Every site any version was received by must be one the person may read.
        for (const site of new Set([now.siteId, ...versions.map((v) => v.exit.siteId)])) {
          if (!may(got.access, "donors.view", site)) return UNKNOWN();
        }
        return { ok: true, value: Object.freeze(versions) };
      });
    },

    recordExits(context, recordId) {
      return run("recordExits", context, async (tx, who) => {
        const org = who.organizationId;
        const got = await accessOf(tx, who);
        if (!got.ok) return got;
        if (!isRecordId(recordId)) return UNKNOWN_RECORD(["recordId"]);
        const place = await readRecordPlace(tx, org, recordId);
        if (
          place === undefined ||
          (!got.access.systemManager &&
            (place.siteId === null ||
              (!holdsForWholeCatalog(got.access, "records.view", place.siteId) &&
                !holdsForWholeCatalog(got.access, "donors.view", place.siteId))))
        ) {
          return UNKNOWN_RECORD(["recordId"]);
        }
        const day = await today(tx, org);
        const out: ExitView[] = [];
        for (const stored of await exitsOfRecord(tx, org, recordId)) {
          const exit = readStoredExit(stored);
          if (exit !== undefined && mayExit(got.access, "donors.view", exit)) {
            out.push(await viewOf(tx, org, got.access, exit, stored, day));
          }
        }
        return { ok: true, value: Object.freeze(out) };
      });
    },

    recordExitMove(context, exitId, input, options) {
      return run("recordExitMove", context, async (tx, who) => {
        const org = who.organizationId;
        const got = await accessOf(tx, who);
        if (!got.ok) return got;
        const expected = options.expectedVersion;
        if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 1) {
          return BAD_VERSION();
        }
        if (
          typeof input !== "object" ||
          input === null ||
          Array.isArray(input) ||
          Object.keys(input).some((k) => !(EXIT_MOVE_KEYS as readonly string[]).includes(k))
        ) {
          return refusal(
            ["move"],
            "invalid_request",
            `An exit's move is given as ${EXIT_MOVE_KEYS.join(", ")}.`,
          );
        }
        const field = (key: (typeof EXIT_MOVE_KEYS)[number]): unknown =>
          Object.hasOwn(input, key) ? (input as Record<string, unknown>)[key] : undefined;
        if (!isExitId(exitId)) return UNKNOWN();
        // The storage lock first, as every move (D-115), then the exit.
        await lockStorage(tx, org);
        const stored = await readExit(tx, org, exitId);
        const exit = stored === undefined ? undefined : readStoredExit(stored);
        if (stored === undefined || exit === undefined) return UNKNOWN();
        if (!mayExit(got.access, "donors.view", exit)) return UNKNOWN();
        if (!mayExit(got.access, "donors.edit", exit)) return NOT_PERMITTED();
        if (stored.version !== expected) return CONFLICT();
        const recordId = field("recordId");
        // The object: one the person may see, and move (`records.edit` on its home site).
        const place = isRecordId(recordId) ? await readRecordPlace(tx, org, recordId) : undefined;
        if (
          place === undefined ||
          !(await seer(tx, org, got.access)(recordId as RecordId)) ||
          !exit.objects.some((o) => o.recordId === recordId)
        ) {
          return refusal(
            ["move", "recordId"],
            "not_an_object",
            "This record isn't one of the exit's objects.",
          );
        }
        if (
          !got.access.systemManager &&
          (place.siteId === null || !holdsForWholeCatalog(got.access, "records.edit", place.siteId))
        ) {
          return refusal(["move", "recordId"], "not_permitted", NOT_PERMITTED_MESSAGE);
        }
        const planned = exitMove(exit, recordId, field("locationId"), {
          movedOn: field("movedOn"),
          note: field("note"),
        });
        if (!planned.ok) {
          return {
            ok: false,
            issues: planned.issues.map((i) =>
              issue(i.path[0] === "exitId" ? ["exitId"] : ["move", ...i.path], i.code, i.message),
            ),
          };
        }
        const now = await storageNow(tx);
        const made = createStorageMove(planned.value, new Date(now));
        if (!made.ok) {
          return {
            ok: false,
            issues: made.issues.map((i) => issue(["move", ...i.path], i.code, i.message)),
          };
        }
        const storage = await readStorage(tx, org);
        const index = indexLocations(
          storage.levels?.definition ?? {
            organizationId: org,
            levels: [...DEFAULT_STORAGE_LEVELS],
          },
          storage.locations.map((l) => l.definition),
          storage.profiles.map((p) => p.definition),
        );
        const log = index.ok ? indexMoves(index.value, storage.moves) : undefined;
        if (!log?.ok) {
          return refusal(["storage"], "unreadable_storage", "The stored moves can't be read now.");
        }
        const next = withMove(log.value, made.value, new Date(now));
        if (!next.ok) {
          return {
            ok: false,
            issues: next.issues.map((i) => issue(["move", ...i.path], i.code, i.message)),
          };
        }
        const written = await insertStorageMove(
          tx,
          org,
          made.value.id,
          made.value,
          got.userId,
          made.value.recordedAt,
        );
        if (!written.ok) {
          return moveRefusal(
            written.code,
            ["move", "locationId"],
            UNKNOWN_RECORD(["move", "recordId"]),
          );
        }
        const linked = validateExit({
          ...exit,
          moves: [...(exit.moves ?? []), { recordId: made.value.recordId, moveId: made.value.id }],
        });
        if (!linked.ok) return prefixed(linked.issues);
        const saved = await updateExit(
          tx,
          linked.value,
          exitNumberKey(linked.value.number),
          got.userId,
          expected,
        );
        if (!saved.ok) {
          if (saved.code === "retry") {
            return refusal(
              ["exit"],
              "retry",
              "Someone else was saving at the same moment. Try again.",
            );
          }
          // A refusal rolls the whole transaction back, the move above included.
          return saved.code === "version_conflict"
            ? CONFLICT()
            : refusal(["exit"], saved.code, "The database refused this change.");
        }
        return {
          ok: true,
          value: Object.freeze({
            move: made.value,
            exit: await viewOf(
              tx,
              org,
              got.access,
              linked.value,
              saved.value,
              await today(tx, org),
            ),
          }),
        };
      });
    },
  };
}
