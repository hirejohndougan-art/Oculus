/**
 * Reading-room researchers and their visits through the service (T-198a,
 * D-344; core: `@oculus/core/researchers`; db: `@oculus/db/researchers`).
 *
 * **Who.** A researcher belongs to a site (the reading room where they
 * registered). Reading them takes `researchers.view`, changing them
 * `researchers.edit`, each held for the whole catalog of that site (a grant
 * on the site or on every site); system managers may do everything. A
 * researcher out of the person's sites, another organization's and a
 * missing one answer alike (`unknown_researcher`). Moving a researcher to
 * another site takes `researchers.edit` on both. A visit is to one of the
 * sites where the person holds `researchers.edit`.
 *
 * **Deleting on request** removes the researcher and every visit at once.
 * The change log (`researcher_events`) keeps what happened, when and by
 * which staff member, never the researcher's name or details.
 *
 * STAFF ONLY: private data about real people. Nothing here reaches public
 * output, exports or Claude (no assistant ability holds these permissions).
 */
import {
  grantPermissions,
  holdsForWholeCatalog,
  isRecordId,
  issue,
  type Access,
  type OrganizationId,
  type RolePermission,
} from "@oculus/core";
import {
  CHECKOUT_INPUT_KEYS,
  COPY_INPUT_KEYS,
  MAX_COPIES_LISTED,
  newCopyId,
  validateCopy,
  type ReadingRoomCopy,
  CHECKOUT_STATUSES,
  MAX_CHECKOUTS_LISTED,
  MAX_RESEARCHERS_LISTED,
  MAX_VISITS_LISTED,
  RESEARCHER_INPUT_KEYS,
  VISIT_INPUT_KEYS,
  isResearcherId,
  newCheckoutId,
  newResearcherId,
  newResearcherVisitId,
  validateCheckout,
  validateResearcher,
  validateResearcherVisit,
  type Checkout,
  type CheckoutStatus,
  type Researcher,
  type ResearcherVisit,
} from "@oculus/core/researchers";
import { readAssistantCap, readRecordPlace, sql, type Queryable } from "@oculus/db";
import { forgetOldUseNames } from "@oculus/db/collection-uses";
import {
  forgetOldReadingRoomNames,
  readNameYears,
  readingRoomTopics,
  readingRoomUse,
  saveNameYears,
  deleteResearcher,
  deleteResearcherVisit,
  hasCheckoutOut,
  insertCheckout,
  insertCopy,
  listCopies,
  listCheckouts,
  moveCheckout,
  readCheckout,
  insertResearcher,
  insertResearcherEvent,
  insertResearcherVisit,
  listResearcherEvents,
  listResearcherVisits,
  listResearchers,
  readResearcher,
  readResearcherVisit,
  updateResearcher,
  type ResearcherEventKind,
  type StoredCheckout,
  type StoredCopy,
  type StoredResearcher,
} from "@oculus/db/researchers";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The most change-log entries one researcher's history reads. */
const MAX_EVENTS_LISTED = 1000;

export interface ResearcherView {
  readonly researcher: Researcher;
  readonly version: number;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedBy: string;
  readonly updatedAt: string;
}

export interface ResearcherVisitView {
  readonly visit: ResearcherVisit;
  readonly recordedBy: string;
  readonly recordedAt: string;
}

/** A request or checkout as staff see it (T-198b, D-352). */
export interface CheckoutView {
  /**
   * What was asked for. `recordId` is null when the person may not view
   * that record now (moved to another site since, or never theirs to see:
   * S-339); `recordHidden` says so.
   */
  readonly checkout: Omit<Checkout, "recordId"> & { readonly recordId: string | null };
  readonly recordHidden: boolean;
  readonly status: CheckoutStatus;
  readonly outAt: string | null;
  readonly returnedAt: string | null;
  readonly cancelledAt: string | null;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedBy: string;
  readonly updatedAt: string;
  /**
   * The researcher's name: everyone who sees a checkout may see its
   * researcher, since a researcher with open requests isn't moved to
   * another reading room (D-352).
   */
  readonly researcherName?: string;
}

/** A copies entry as staff see it (T-198c, D-362). */
export interface CopyView {
  /** `recordId` is null when the person may not view that record now (as requests, S-339). */
  readonly copy: Omit<ReadingRoomCopy, "recordId"> & { readonly recordId: string | null };
  readonly recordHidden: boolean;
  readonly recordedBy: string;
  readonly recordedAt: string;
  readonly researcherName?: string;
}

/** A record's place in a reading room now (T-198b). */
export interface RecordInReadingRoom {
  readonly out: {
    readonly siteId: string;
    readonly since: string;
    /** Only for people who may see that reading room's researchers. */
    readonly researcher?: { readonly id: string; readonly name: string };
  } | null;
}

export interface ResearcherHistoryEntry {
  readonly kind: ResearcherEventKind;
  readonly siteId: string;
  readonly actor: string;
  readonly at: string;
}

export interface ResearcherOperations {
  /** The researchers the person may see, by name; `siteId` narrows to one site. */
  researchers(
    context: unknown,
    filter: { readonly siteId?: unknown },
  ): Promise<
    ServiceResult<{ readonly researchers: readonly ResearcherView[]; readonly more: boolean }>
  >;
  /** One researcher with their visits, the latest first. */
  researcher(
    context: unknown,
    researcherId: unknown,
  ): Promise<
    ServiceResult<{
      readonly researcher: ResearcherView;
      readonly visits: readonly ResearcherVisitView[];
    }>
  >;
  addResearcher(context: unknown, input: unknown): Promise<ServiceResult<ResearcherView>>;
  updateResearcher(
    context: unknown,
    researcherId: unknown,
    input: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<ResearcherView>>;
  /** Deletes a researcher and their visits (on request, D-344). */
  deleteResearcher(context: unknown, researcherId: unknown): Promise<ServiceResult<null>>;
  addResearcherVisit(
    context: unknown,
    researcherId: unknown,
    input: unknown,
  ): Promise<ServiceResult<ResearcherVisitView>>;
  removeResearcherVisit(
    context: unknown,
    researcherId: unknown,
    visitId: unknown,
  ): Promise<ServiceResult<null>>;
  /**
   * Requests and checkouts (T-198b, D-352) on the reading rooms the person
   * may see: `siteId` narrows to one, `status` to one status ("out" is what
   * hasn't come back), `researcherId` to one researcher; the newest first.
   */
  checkouts(
    context: unknown,
    filter: {
      readonly siteId?: unknown;
      readonly status?: unknown;
      readonly researcherId?: unknown;
    },
  ): Promise<
    ServiceResult<{ readonly checkouts: readonly CheckoutView[]; readonly more: boolean }>
  >;
  /** A researcher asks for a box, folder or item (`recordId`), entered by staff. */
  requestItem(
    context: unknown,
    researcherId: unknown,
    input: unknown,
  ): Promise<ServiceResult<CheckoutView>>;
  /** Checks a requested item out to its researcher. */
  checkOut(context: unknown, checkoutId: unknown): Promise<ServiceResult<CheckoutView>>;
  /** Checks an item that is out back in. */
  checkIn(context: unknown, checkoutId: unknown): Promise<ServiceResult<CheckoutView>>;
  /** Cancels a request that hasn't gone out. */
  cancelRequest(context: unknown, checkoutId: unknown): Promise<ServiceResult<CheckoutView>>;
  /**
   * Whether a record is out in a reading room now, for its page (T-198b):
   * for people who may view the record; the researcher's name only for
   * those who may see that reading room's researchers.
   */
  recordInReadingRoom(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<RecordInReadingRoom>>;
  /**
   * Copies made (T-198c, D-362) in the reading rooms the person may see,
   * the newest first: `researcherId` narrows to one researcher (as their
   * page lists them), `recordId` to one record the person may view (who
   * copied it, for rights and fees).
   */
  copies(
    context: unknown,
    filter: { readonly researcherId?: unknown; readonly recordId?: unknown },
  ): Promise<ServiceResult<{ readonly copies: readonly CopyView[]; readonly more: boolean }>>;
  /** Notes copies a researcher took or ordered of a record the person may view. */
  recordCopy(
    context: unknown,
    researcherId: unknown,
    input: unknown,
  ): Promise<ServiceResult<CopyView>>;
  /** What happened to a researcher's entry, oldest first (no names). */
  researcherHistory(
    context: unknown,
    researcherId: unknown,
  ): Promise<ServiceResult<readonly ResearcherHistoryEntry[]>>;
  /**
   * How long names stay in the reading room's history, in whole years
   * (T-198d, D-364): read by anyone who may see some reading room's
   * researchers; set (1 to 50) by system managers only. Setting it shorter
   * forgets what is now past it at once.
   */
  readingRoomRetention(context: unknown): Promise<ServiceResult<{ readonly years: number }>>;
  setReadingRoomRetention(
    context: unknown,
    years: unknown,
  ): Promise<ServiceResult<{ readonly years: number }>>;
  /**
   * A reading room's use without names (T-198d): visits and items gone out
   * by month from `from` to `to` (`YYYY-MM`, at most 120 months), the
   * records that went out most (titles only where the person may view the
   * record), and the research topics of those who visited. For people who
   * may see that site's researchers.
   */
  readingRoomStatistics(
    context: unknown,
    query: { readonly siteId: unknown; readonly from: unknown; readonly to: unknown },
  ): Promise<ServiceResult<ReadingRoomStatistics>>;
}

/** A reading room's use without names (T-198d, D-364). */
export interface ReadingRoomStatistics {
  readonly months: readonly {
    readonly month: string;
    readonly visits: number;
    readonly itemsOut: number;
  }[];
  readonly visits: number;
  readonly itemsOut: number;
  /** The records that went out most; `title` null for one the person may not view (or deleted since). */
  readonly records: readonly {
    readonly recordId: string | null;
    readonly title: string | null;
    readonly times: number;
  }[];
  readonly topics: readonly { readonly topic: string; readonly researchers: number }[];
}

/** The most records and topics the statistics list. */
const STATISTICS_TOP = 20;
/** The longest span the statistics read, in months. */
const MAX_STATISTICS_MONTHS = 120;

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_RESEARCHER = (): ServiceRefusal =>
  refusal(["researcherId"], "unknown_researcher", "There is no such researcher here.");
const UNKNOWN_VISIT = (): ServiceRefusal =>
  refusal(["visitId"], "unknown_visit", "There is no such visit here.");
const UNKNOWN_CHECKOUT = (): ServiceRefusal =>
  refusal(["checkoutId"], "unknown_checkout", "There is no such request here.");
const UNKNOWN_RECORD = (): ServiceRefusal =>
  refusal(["recordId"], "unknown_record", "There is no such record here.");
const UNKNOWN_SITE = (path: string[]): ServiceRefusal =>
  refusal(path, "unknown_site", "There is no such site here, or you can't add researchers to it.");
const VERSION_CONFLICT = (): ServiceRefusal =>
  refusal(
    ["options", "expectedVersion"],
    "version_conflict",
    "Someone changed this researcher since you opened it. Load it again.",
  );
const BAD_VERSION = (): ServiceRefusal =>
  refusal(
    ["options", "expectedVersion"],
    "invalid_version",
    "Give the version you edited (a whole number) as expectedVersion.",
  );

/**
 * Where `access` holds `permission` for the whole catalog: `"all"` (a
 * system manager, or a grant on every site), or those sites.
 */
export function researcherSites(
  access: Access,
  permission: RolePermission,
): "all" | ReadonlySet<string> {
  if (access.systemManager) return "all";
  const sites = new Set<string>();
  for (const g of access.grants) {
    if (g.scope !== null || !grantPermissions(g).includes(permission)) continue;
    if (g.siteId === null) return "all";
    sites.add(g.siteId);
  }
  return sites;
}

const reaches = (sites: "all" | ReadonlySet<string>, siteId: string): boolean =>
  sites === "all" || sites.has(siteId);

function view(stored: StoredResearcher): ResearcherView | undefined {
  const valid = validateResearcher(stored.definition);
  if (!valid.ok) return undefined;
  return Object.freeze({
    researcher: valid.value,
    version: stored.version,
    createdBy: stored.createdBy,
    createdAt: stored.createdAt,
    updatedBy: stored.updatedBy,
    updatedAt: stored.updatedAt,
  });
}

/** The researcher fields given, as an object of only the known keys; undefined when others are given. */
function fieldsOf(input: unknown, keys: readonly string[]): Record<string, unknown> | undefined {
  if (!hasOnly(input, keys)) return undefined;
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    const value = own(input, key);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

export function researcherOperations(run: Runner): ResearcherOperations {
  async function accessFor(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<{ ok: true; userId: string; access: Access } | ServiceRefusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    // Never through Claude, at any level (D-344): researchers are private
    // people, and no assistant ability or level reaches them.
    if ((await readAssistantCap(tx, who.organizationId, access.userId)) !== undefined) {
      return NOT_PERMITTED();
    }
    return { ok: true, userId: access.userId, access: access.value };
  }

  async function today(tx: Queryable, org: OrganizationId): Promise<string> {
    const [row] = await tx.rows<{ today: string | null }>(
      sql`SELECT public.organization_local_day(${org}::uuid) AS today`,
    );
    return row?.today ?? new Date().toISOString().slice(0, 10);
  }

  /** Whether the site is the organization's. */
  async function siteExists(tx: Queryable, org: OrganizationId, siteId: unknown): Promise<boolean> {
    if (!isResearcherId(siteId)) return false;
    const rows = await tx.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.sites
      WHERE organization_id = ${org}::uuid AND id = ${siteId}::uuid`);
    return rows.length > 0;
  }

  /** The researcher if the person holds `permission` on its site (locked FOR UPDATE for a change). */
  async function reachable(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    researcherId: unknown,
    permission: "researchers.view" | "researchers.edit",
  ): Promise<{ ok: true; stored: StoredResearcher } | ServiceRefusal> {
    if (!isResearcherId(researcherId)) return UNKNOWN_RESEARCHER();
    const stored = await readResearcher(tx, org, researcherId, permission === "researchers.edit");
    if (stored === undefined) return UNKNOWN_RESEARCHER();
    if (!reaches(researcherSites(access, "researchers.view"), stored.siteId)) {
      return UNKNOWN_RESEARCHER();
    }
    if (!reaches(researcherSites(access, permission), stored.siteId)) return NOT_PERMITTED();
    return { ok: true, stored };
  }

  async function log(
    tx: Queryable,
    org: OrganizationId,
    researcherId: string,
    siteId: string,
    kind: ResearcherEventKind,
    actor: string,
  ): Promise<void> {
    await insertResearcherEvent(tx, { organizationId: org, researcherId, siteId, kind, actor });
  }

  /** Whether the person may view the record (its home site's whole catalog). */
  async function mayViewRecord(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    recordId: string,
  ): Promise<boolean> {
    const place = await readRecordPlace(tx, org, recordId as never);
    if (place === undefined) return false;
    if (access.systemManager) return true;
    return place.siteId !== null && holdsForWholeCatalog(access, "records.view", place.siteId);
  }

  /**
   * Which of `recordIds` the person may view (their home site's whole
   * catalog), read in one query (S-339).
   */
  async function viewableRecords(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    recordIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    const ids = [...new Set(recordIds.filter((id) => isRecordId(id)))];
    if (ids.length === 0) return new Set();
    const rows = await tx.rows<{ id: string; site_id: string | null }>(sql`
      SELECT id::text AS id, site_id::text AS site_id FROM public.records
      WHERE organization_id = ${org}::uuid AND id = ANY (${ids}::uuid[])`);
    return new Set(
      rows
        .filter(
          (r) =>
            access.systemManager ||
            (r.site_id !== null &&
              holdsForWholeCatalog(access, "records.view", r.site_id as never)),
        )
        .map((r) => r.id),
    );
  }

  /**
   * A checkout as staff see it, with its researcher's name when given; the
   * record's ID only when the person may view it (`visible`, S-339).
   */
  function checkoutView(
    stored: StoredCheckout,
    visible: ReadonlySet<string>,
    researcherName?: string,
  ): CheckoutView | undefined {
    const valid = validateCheckout(stored.definition, "9999-12-31");
    if (!valid.ok) return undefined;
    const hidden = !visible.has(valid.value.recordId);
    return Object.freeze({
      checkout: hidden ? Object.freeze({ ...valid.value, recordId: null }) : valid.value,
      recordHidden: hidden,
      status: stored.status,
      outAt: stored.outAt,
      returnedAt: stored.returnedAt,
      cancelledAt: stored.cancelledAt,
      createdBy: stored.createdBy,
      createdAt: stored.createdAt,
      updatedBy: stored.updatedBy,
      updatedAt: stored.updatedAt,
      ...(researcherName === undefined ? {} : { researcherName }),
    });
  }

  /** A copies entry as staff see it; the record's ID only when the person may view it. */
  function copyView(
    stored: StoredCopy,
    visible: ReadonlySet<string>,
    researcherName?: string,
  ): CopyView | undefined {
    const valid = validateCopy(stored.definition, "9999-12-31");
    if (!valid.ok) return undefined;
    const hidden = !visible.has(valid.value.recordId);
    return Object.freeze({
      copy: hidden ? Object.freeze({ ...valid.value, recordId: null }) : valid.value,
      recordHidden: hidden,
      recordedBy: stored.recordedBy,
      recordedAt: stored.recordedAt,
      ...(researcherName === undefined ? {} : { researcherName }),
    });
  }

  /** The researcher's name, read once per list. */
  async function nameOf(
    tx: Queryable,
    org: OrganizationId,
    researcherId: string,
    names: Map<string, string | undefined>,
  ): Promise<string | undefined> {
    if (names.has(researcherId)) return names.get(researcherId);
    const stored = await readResearcher(tx, org, researcherId);
    const valid = stored === undefined ? undefined : validateResearcher(stored.definition);
    const name = valid?.ok === true ? valid.value.name : undefined;
    names.set(researcherId, name);
    return name;
  }

  /** Moves a checkout on, for someone who may change its reading room's researchers. */
  function step(
    name: string,
    from: CheckoutStatus,
    to: CheckoutStatus,
    kind: ResearcherEventKind,
  ): (context: unknown, checkoutId: unknown) => Promise<ServiceResult<CheckoutView>> {
    return (context, checkoutId) =>
      run(name, context, async (tx, who) => {
        const org = who.organizationId;
        const a = await accessFor(tx, who);
        if (!a.ok) return a;
        if (!isResearcherId(checkoutId)) return UNKNOWN_CHECKOUT();
        // The researcher's row first (FOR SHARE), as deleting them takes it
        // FOR UPDATE before checking nothing is out: a check-out can't slip
        // in between and be deleted with them (review of T-198b).
        const peek = await readCheckout(tx, org, checkoutId);
        const owner = (peek?.definition as { researcherId?: unknown } | undefined)?.researcherId;
        if (peek === undefined || typeof owner !== "string" || !isResearcherId(owner)) {
          return UNKNOWN_CHECKOUT();
        }
        await tx.rows(sql`
          SELECT 1 FROM public.researchers
          WHERE organization_id = ${org}::uuid AND id = ${owner}::uuid FOR SHARE`);
        const stored = await readCheckout(tx, org, checkoutId, true);
        const def = stored?.definition as { siteId?: unknown; researcherId?: unknown } | undefined;
        if (stored === undefined || typeof def?.siteId !== "string") return UNKNOWN_CHECKOUT();
        if (!reaches(researcherSites(a.access, "researchers.view"), def.siteId)) {
          return UNKNOWN_CHECKOUT();
        }
        if (!reaches(researcherSites(a.access, "researchers.edit"), def.siteId)) {
          return NOT_PERMITTED();
        }
        // Handing out a record the person may not view now (moved to another
        // site since it was asked for) is refused as an unknown record;
        // checking one in or cancelling it is still theirs to do (S-339).
        const recordId = (stored.definition as { recordId?: unknown }).recordId;
        const visible = await viewableRecords(
          tx,
          org,
          a.access,
          typeof recordId === "string" ? [recordId] : [],
        );
        if (to === "out" && (typeof recordId !== "string" || !visible.has(recordId))) {
          return UNKNOWN_RECORD();
        }
        if (stored.status !== from) {
          return refusal(
            ["checkoutId"],
            "wrong_status",
            from === "requested"
              ? "This request has already gone out or been cancelled."
              : "This isn't checked out now.",
          );
        }
        let moved: StoredCheckout | undefined;
        try {
          await tx.execute(sql`SAVEPOINT checkout_step`);
          moved = await moveCheckout(tx, org, checkoutId, from, to, a.userId);
          await tx.execute(sql`RELEASE SAVEPOINT checkout_step`);
        } catch (error) {
          if ((error as { constraint?: unknown }).constraint !== "reading_room_checkouts_one_out") {
            throw error;
          }
          await tx.execute(sql`ROLLBACK TO SAVEPOINT checkout_step`);
          return refusal(
            ["checkoutId"],
            "already_out",
            "This is checked out to someone already. Check it in first.",
          );
        }
        if (moved === undefined) return UNKNOWN_CHECKOUT();
        const researcherId = String(def.researcherId);
        await log(tx, org, researcherId, def.siteId, kind, a.userId);
        const shown = checkoutView(moved, visible, await nameOf(tx, org, researcherId, new Map()));
        if (shown === undefined) throw new Error("A saved request doesn't read back.");
        return { ok: true, value: shown };
      });
  }

  return {
    checkouts(context, filter) {
      return run("checkouts", context, async (tx, who) => {
        const org = who.organizationId;
        const a = await accessFor(tx, who);
        if (!a.ok) return a;
        const sites = researcherSites(a.access, "researchers.view");
        let wanted: "all" | readonly string[];
        if (filter.siteId !== undefined) {
          const siteId = filter.siteId;
          if (typeof siteId !== "string" || !isResearcherId(siteId) || !reaches(sites, siteId)) {
            return UNKNOWN_SITE(["siteId"]);
          }
          wanted = [siteId];
        } else {
          wanted = sites === "all" ? "all" : [...sites];
          if (wanted !== "all" && wanted.length === 0) return NOT_PERMITTED();
        }
        const status = filter.status;
        if (status !== undefined && !(CHECKOUT_STATUSES as readonly unknown[]).includes(status)) {
          return refusal(
            ["status"],
            "invalid_status",
            `status is one of ${CHECKOUT_STATUSES.join(", ")}.`,
          );
        }
        let researcherId: string | undefined;
        if (filter.researcherId !== undefined) {
          const found = await reachable(tx, org, a.access, filter.researcherId, "researchers.view");
          if (!found.ok) return found;
          researcherId = (found.stored.definition as { id: string }).id;
        }
        const rows = await listCheckouts(
          tx,
          org,
          {
            sites: wanted,
            ...(status === undefined ? {} : { statuses: [status as CheckoutStatus] }),
            ...(researcherId === undefined ? {} : { researcherId }),
          },
          MAX_CHECKOUTS_LISTED + 1,
        );
        const names = new Map<string, string | undefined>();
        const views: CheckoutView[] = [];
        const listed = rows.slice(0, MAX_CHECKOUTS_LISTED);
        const visible = await viewableRecords(
          tx,
          org,
          a.access,
          listed.map((r) => String((r.definition as { recordId?: unknown }).recordId)),
        );
        for (const row of listed) {
          const rid = (row.definition as { researcherId?: unknown }).researcherId;
          const shown = checkoutView(
            row,
            visible,
            typeof rid === "string" ? await nameOf(tx, org, rid, names) : undefined,
          );
          if (shown !== undefined) views.push(shown);
        }
        return {
          ok: true,
          value: Object.freeze({
            checkouts: Object.freeze(views),
            more: rows.length > MAX_CHECKOUTS_LISTED,
          }),
        };
      });
    },

    requestItem(context, researcherId, input) {
      return run("requestItem", context, async (tx, who) => {
        const org = who.organizationId;
        const a = await accessFor(tx, who);
        if (!a.ok) return a;
        const found = await reachable(tx, org, a.access, researcherId, "researchers.edit");
        if (!found.ok) return found;
        const fields = fieldsOf(input, CHECKOUT_INPUT_KEYS);
        if (fields === undefined) {
          return refusal(
            ["request"],
            "invalid_request",
            `A request is given as ${CHECKOUT_INPUT_KEYS.join(", ")}.`,
          );
        }
        // Only a record the person may see; another site's, another
        // organization's and a missing one answer alike.
        const recordId = fields.recordId;
        if (!isRecordId(recordId) || !(await mayViewRecord(tx, org, a.access, recordId))) {
          return UNKNOWN_RECORD();
        }
        const id = (found.stored.definition as { id: string }).id;
        const checked = validateCheckout(
          {
            id: newCheckoutId(),
            organizationId: org,
            researcherId: id,
            siteId: found.stored.siteId,
            requestedOn: await today(tx, org),
            ...fields,
          },
          await today(tx, org),
        );
        if (!checked.ok) return { ok: false, issues: checked.issues };
        const stored = await insertCheckout(tx, checked.value, a.userId);
        await log(tx, org, id, found.stored.siteId, "requested", a.userId);
        const name = validateResearcher(found.stored.definition);
        // The record was just checked as one the person may view.
        const shown = checkoutView(
          stored,
          new Set([checked.value.recordId]),
          name.ok ? name.value.name : undefined,
        );
        if (shown === undefined) throw new Error("A saved request doesn't read back.");
        return { ok: true, value: shown };
      });
    },

    copies(context, filter) {
      return run("copies", context, async (tx, who) => {
        const org = who.organizationId;
        const a = await accessFor(tx, who);
        if (!a.ok) return a;
        const sites = researcherSites(a.access, "researchers.view");
        if (sites !== "all" && sites.size === 0) return NOT_PERMITTED();
        let researcherId: string | undefined;
        if (filter.researcherId !== undefined) {
          const found = await reachable(tx, org, a.access, filter.researcherId, "researchers.view");
          if (!found.ok) return found;
          researcherId = (found.stored.definition as { id: string }).id;
        }
        let recordId: string | undefined;
        if (filter.recordId !== undefined) {
          if (
            !isRecordId(filter.recordId) ||
            !(await mayViewRecord(tx, org, a.access, filter.recordId))
          ) {
            return UNKNOWN_RECORD();
          }
          recordId = filter.recordId;
        }
        const rows = await listCopies(
          tx,
          org,
          {
            sites: sites === "all" ? "all" : [...sites],
            ...(researcherId === undefined ? {} : { researcherId }),
            ...(recordId === undefined ? {} : { recordId }),
          },
          MAX_COPIES_LISTED + 1,
        );
        const listed = rows.slice(0, MAX_COPIES_LISTED);
        const visible = await viewableRecords(
          tx,
          org,
          a.access,
          listed.map((r) => String((r.definition as { recordId?: unknown }).recordId)),
        );
        const names = new Map<string, string | undefined>();
        const views: CopyView[] = [];
        for (const row of listed) {
          const rid = (row.definition as { researcherId?: unknown }).researcherId;
          const shown = copyView(
            row,
            visible,
            typeof rid === "string" ? await nameOf(tx, org, rid, names) : undefined,
          );
          if (shown !== undefined) views.push(shown);
        }
        return {
          ok: true,
          value: Object.freeze({
            copies: Object.freeze(views),
            more: rows.length > MAX_COPIES_LISTED,
          }),
        };
      });
    },

    recordCopy(context, researcherId, input) {
      return run("recordCopy", context, async (tx, who) => {
        const org = who.organizationId;
        const a = await accessFor(tx, who);
        if (!a.ok) return a;
        const found = await reachable(tx, org, a.access, researcherId, "researchers.edit");
        if (!found.ok) return found;
        const fields = fieldsOf(input, COPY_INPUT_KEYS);
        if (fields === undefined) {
          return refusal(
            ["copy"],
            "invalid_request",
            `A copies entry is given as ${COPY_INPUT_KEYS.join(", ")}.`,
          );
        }
        // Only a record the person may see; another site's, another
        // organization's and a missing one answer alike.
        const recordId = fields.recordId;
        if (!isRecordId(recordId) || !(await mayViewRecord(tx, org, a.access, recordId))) {
          return UNKNOWN_RECORD();
        }
        const id = (found.stored.definition as { id: string }).id;
        const day = await today(tx, org);
        const checked = validateCopy(
          {
            id: newCopyId(),
            organizationId: org,
            researcherId: id,
            siteId: found.stored.siteId,
            madeOn: day,
            ...fields,
          },
          day,
        );
        if (!checked.ok) return { ok: false, issues: checked.issues };
        // Under the researcher's row (FOR SHARE), as a request is, so a
        // deletion on request can't miss it.
        await tx.rows(sql`
          SELECT 1 FROM public.researchers
          WHERE organization_id = ${org}::uuid AND id = ${id}::uuid FOR SHARE`);
        const stored = await insertCopy(tx, checked.value, a.userId);
        const name = validateResearcher(found.stored.definition);
        const shown = copyView(
          stored,
          new Set([checked.value.recordId]),
          name.ok ? name.value.name : undefined,
        );
        if (shown === undefined) throw new Error("A saved copies entry doesn't read back.");
        return { ok: true, value: shown };
      });
    },

    checkOut: step("checkOut", "requested", "out", "checked_out"),
    checkIn: step("checkIn", "out", "returned", "returned"),
    cancelRequest: step("cancelRequest", "requested", "cancelled", "request_cancelled"),

    recordInReadingRoom(context, recordId) {
      return run(
        "recordInReadingRoom",
        context,
        async (tx, who): Promise<ServiceResult<RecordInReadingRoom>> => {
          const org = who.organizationId;
          const a = await accessFor(tx, who);
          if (!a.ok) return a;
          if (!isRecordId(recordId) || !(await mayViewRecord(tx, org, a.access, recordId))) {
            return UNKNOWN_RECORD();
          }
          const [row] = await listCheckouts(
            tx,
            org,
            { sites: "all", statuses: ["out"], recordId },
            1,
          );
          const def = row?.definition as { siteId?: unknown; researcherId?: unknown } | undefined;
          if (row === undefined || typeof def?.siteId !== "string" || row.outAt === null) {
            return { ok: true, value: Object.freeze({ out: null }) };
          }
          let researcher: { id: string; name: string } | undefined;
          if (
            typeof def.researcherId === "string" &&
            reaches(researcherSites(a.access, "researchers.view"), def.siteId)
          ) {
            const name = await nameOf(tx, org, def.researcherId, new Map());
            if (name !== undefined) researcher = { id: def.researcherId, name };
          }
          return {
            ok: true,
            value: Object.freeze({
              out: Object.freeze({
                siteId: def.siteId,
                since: row.outAt,
                ...(researcher === undefined ? {} : { researcher: Object.freeze(researcher) }),
              }),
            }),
          };
        },
      );
    },

    researchers(context, filter) {
      return run("researchers", context, async (tx, who) => {
        const org = who.organizationId;
        const a = await accessFor(tx, who);
        if (!a.ok) return a;
        const sites = researcherSites(a.access, "researchers.view");
        const siteId = filter.siteId;
        let wanted: "all" | readonly string[];
        if (siteId !== undefined) {
          if (typeof siteId !== "string" || !isResearcherId(siteId) || !reaches(sites, siteId)) {
            return UNKNOWN_SITE(["siteId"]);
          }
          wanted = [siteId];
        } else {
          wanted = sites === "all" ? "all" : [...sites];
          if (wanted !== "all" && wanted.length === 0) return NOT_PERMITTED();
        }
        const rows = await listResearchers(tx, org, wanted, MAX_RESEARCHERS_LISTED + 1);
        const views = rows
          .slice(0, MAX_RESEARCHERS_LISTED)
          .map(view)
          .filter((v): v is ResearcherView => v !== undefined);
        return {
          ok: true,
          value: Object.freeze({
            researchers: Object.freeze(views),
            more: rows.length > MAX_RESEARCHERS_LISTED,
          }),
        };
      });
    },

    researcher(context, researcherId) {
      return run("researcher", context, async (tx, who) => {
        const org = who.organizationId;
        const a = await accessFor(tx, who);
        if (!a.ok) return a;
        const found = await reachable(tx, org, a.access, researcherId, "researchers.view");
        if (!found.ok) return found;
        const shown = view(found.stored);
        if (shown === undefined) throw new Error("A stored researcher doesn't read back.");
        const viewSites = researcherSites(a.access, "researchers.view");
        const visits: ResearcherVisitView[] = [];
        for (const v of await listResearcherVisits(
          tx,
          org,
          shown.researcher.id,
          MAX_VISITS_LISTED,
        )) {
          const valid = validateResearcherVisit(v.definition, "9999-12-31");
          // A visit to another site shows only to those who may see that site's researchers.
          if (valid.ok && reaches(viewSites, valid.value.siteId)) {
            visits.push(
              Object.freeze({
                visit: valid.value,
                recordedBy: v.recordedBy,
                recordedAt: v.recordedAt,
              }),
            );
          }
        }
        return {
          ok: true,
          value: Object.freeze({ researcher: shown, visits: Object.freeze(visits) }),
        };
      });
    },

    addResearcher(context, input) {
      return run("addResearcher", context, async (tx, who) => {
        const org = who.organizationId;
        const a = await accessFor(tx, who);
        if (!a.ok) return a;
        const fields = fieldsOf(input, RESEARCHER_INPUT_KEYS);
        if (fields === undefined) {
          return refusal(
            ["researcher"],
            "invalid_request",
            `A researcher is given as ${RESEARCHER_INPUT_KEYS.join(", ")}.`,
          );
        }
        const editSites = researcherSites(a.access, "researchers.edit");
        if (editSites !== "all" && editSites.size === 0) return NOT_PERMITTED();
        const siteId = fields.siteId;
        if (
          typeof siteId !== "string" ||
          !reaches(editSites, siteId) ||
          !(await siteExists(tx, org, siteId))
        ) {
          return UNKNOWN_SITE(["siteId"]);
        }
        const checked = validateResearcher({
          id: newResearcherId(),
          organizationId: org,
          ...fields,
        });
        if (!checked.ok) return { ok: false, issues: checked.issues };
        const stored = await insertResearcher(tx, checked.value, a.userId);
        await log(tx, org, checked.value.id, stored.siteId, "created", a.userId);
        const shown = view(stored);
        if (shown === undefined) throw new Error("A saved researcher doesn't read back.");
        return { ok: true, value: shown };
      });
    },

    updateResearcher(context, researcherId, input, options) {
      return run("updateResearcher", context, async (tx, who) => {
        const org = who.organizationId;
        const a = await accessFor(tx, who);
        if (!a.ok) return a;
        const expected = options.expectedVersion;
        if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 1) {
          return BAD_VERSION();
        }
        const found = await reachable(tx, org, a.access, researcherId, "researchers.edit");
        if (!found.ok) return found;
        const fields = fieldsOf(input, RESEARCHER_INPUT_KEYS);
        if (fields === undefined) {
          return refusal(
            ["researcher"],
            "invalid_request",
            `A researcher is given as ${RESEARCHER_INPUT_KEYS.join(", ")}.`,
          );
        }
        const siteId = fields.siteId;
        if (
          siteId !== found.stored.siteId &&
          (typeof siteId !== "string" ||
            !reaches(researcherSites(a.access, "researchers.edit"), siteId) ||
            !(await siteExists(tx, org, siteId)))
        ) {
          return UNKNOWN_SITE(["siteId"]);
        }
        if (found.stored.version !== expected) return VERSION_CONFLICT();
        const id = (found.stored.definition as { id: string }).id;
        // Not to another reading room while requests are open there (T-198b
        // review): they belong to this site's staff, who would go on seeing
        // the name, and the new site's couldn't check them in.
        if (
          siteId !== found.stored.siteId &&
          (
            await listCheckouts(
              tx,
              org,
              { sites: "all", statuses: ["requested", "out"], researcherId: id },
              1,
            )
          ).length > 0
        ) {
          return refusal(
            ["siteId"],
            "open_requests",
            "This researcher has requests that are open or out here. Check them in or cancel them before moving them to another reading room.",
          );
        }
        // Copies noted here stay with this reading room's staff (T-198c's
        // review): a researcher who has some isn't moved away from them.
        if (
          siteId !== found.stored.siteId &&
          (await listCopies(tx, org, { sites: "all", researcherId: id }, 1)).length > 0
        ) {
          return refusal(
            ["siteId"],
            "copies_noted",
            "Copies this researcher made are noted in this reading room, so they stay registered here.",
          );
        }
        const checked = validateResearcher({ id, organizationId: org, ...fields });
        if (!checked.ok) return { ok: false, issues: checked.issues };
        const stored = await updateResearcher(tx, checked.value, expected, a.userId);
        if (stored === undefined) return VERSION_CONFLICT();
        await log(tx, org, id, stored.siteId, "changed", a.userId);
        const shown = view(stored);
        if (shown === undefined) throw new Error("A saved researcher doesn't read back.");
        return { ok: true, value: shown };
      });
    },

    deleteResearcher(context, researcherId) {
      return run("deleteResearcher", context, async (tx, who) => {
        const org = who.organizationId;
        const a = await accessFor(tx, who);
        if (!a.ok) return a;
        const found = await reachable(tx, org, a.access, researcherId, "researchers.edit");
        if (!found.ok) return found;
        const id = (found.stored.definition as { id: string }).id;
        // Not while something is out to them (T-198b): it would lose track of it.
        if (await hasCheckoutOut(tx, org, id)) {
          return refusal(
            ["researcherId"],
            "items_out",
            "Something is still checked out to this researcher. Check it in first.",
          );
        }
        if (!(await deleteResearcher(tx, org, id))) return UNKNOWN_RESEARCHER();
        await log(tx, org, id, found.stored.siteId, "deleted", a.userId);
        return { ok: true, value: null };
      });
    },

    addResearcherVisit(context, researcherId, input) {
      return run("addResearcherVisit", context, async (tx, who) => {
        const org = who.organizationId;
        const a = await accessFor(tx, who);
        if (!a.ok) return a;
        const found = await reachable(tx, org, a.access, researcherId, "researchers.edit");
        if (!found.ok) return found;
        const fields = fieldsOf(input, VISIT_INPUT_KEYS);
        if (fields === undefined) {
          return refusal(
            ["visit"],
            "invalid_request",
            `A visit is given as ${VISIT_INPUT_KEYS.join(", ")}.`,
          );
        }
        // The researcher's own reading room unless another is named.
        const siteId = fields.siteId ?? found.stored.siteId;
        if (
          typeof siteId !== "string" ||
          !reaches(researcherSites(a.access, "researchers.edit"), siteId) ||
          !(await siteExists(tx, org, siteId))
        ) {
          return UNKNOWN_SITE(["siteId"]);
        }
        const id = (found.stored.definition as { id: string }).id;
        const checked = validateResearcherVisit(
          { id: newResearcherVisitId(), organizationId: org, researcherId: id, ...fields, siteId },
          await today(tx, org),
        );
        if (!checked.ok) return { ok: false, issues: checked.issues };
        const stored = await insertResearcherVisit(tx, checked.value, a.userId);
        await log(tx, org, id, siteId, "visit_added", a.userId);
        return {
          ok: true,
          value: Object.freeze({
            visit: checked.value,
            recordedBy: stored.recordedBy,
            recordedAt: stored.recordedAt,
          }),
        };
      });
    },

    removeResearcherVisit(context, researcherId, visitId) {
      return run("removeResearcherVisit", context, async (tx, who) => {
        const org = who.organizationId;
        const a = await accessFor(tx, who);
        if (!a.ok) return a;
        const found = await reachable(tx, org, a.access, researcherId, "researchers.edit");
        if (!found.ok) return found;
        const id = (found.stored.definition as { id: string }).id;
        if (!isResearcherId(visitId)) return UNKNOWN_VISIT();
        const visit = await readResearcherVisit(tx, org, visitId);
        const def = visit?.definition as { researcherId?: unknown; siteId?: unknown } | undefined;
        if (def?.researcherId !== id) return UNKNOWN_VISIT();
        const siteId = typeof def.siteId === "string" ? def.siteId : found.stored.siteId;
        // A visit to another site is that site's staff's to remove.
        const sites = researcherSites(a.access, "researchers.view");
        if (!reaches(sites, siteId)) return UNKNOWN_VISIT();
        if (!reaches(researcherSites(a.access, "researchers.edit"), siteId)) return NOT_PERMITTED();
        if (!(await deleteResearcherVisit(tx, org, visitId))) return UNKNOWN_VISIT();
        await log(tx, org, id, siteId, "visit_removed", a.userId);
        return { ok: true, value: null };
      });
    },

    researcherHistory(context, researcherId) {
      return run("researcherHistory", context, async (tx, who) => {
        const org = who.organizationId;
        const a = await accessFor(tx, who);
        if (!a.ok) return a;
        const found = await reachable(tx, org, a.access, researcherId, "researchers.view");
        if (!found.ok) return found;
        const id = (found.stored.definition as { id: string }).id;
        const events = await listResearcherEvents(tx, org, id, MAX_EVENTS_LISTED);
        // Entries about another site's visits only to those who may see that site's researchers.
        const sites = researcherSites(a.access, "researchers.view");
        return {
          ok: true,
          value: Object.freeze(
            events.filter((e) => reaches(sites, e.siteId)).map((e) => Object.freeze({ ...e })),
          ),
        };
      });
    },

    readingRoomRetention(context) {
      return run("readingRoomRetention", context, async (tx, who) => {
        const a = await accessFor(tx, who);
        if (!a.ok) return a;
        const sites = researcherSites(a.access, "researchers.view");
        if (sites !== "all" && sites.size === 0) return NOT_PERMITTED();
        return { ok: true, value: { years: await readNameYears(tx, who.organizationId) } };
      });
    },

    setReadingRoomRetention(context, years) {
      return run("setReadingRoomRetention", context, async (tx, who) => {
        const a = await accessFor(tx, who);
        if (!a.ok) return a;
        if (!a.access.systemManager) return NOT_PERMITTED();
        if (typeof years !== "number" || !Number.isInteger(years) || years < 1 || years > 50) {
          return refusal(
            ["years"],
            "invalid_years",
            "Keep names in the reading room's history for 1 to 50 whole years.",
          );
        }
        await saveNameYears(tx, who.organizationId, years, a.userId);
        // A shorter period forgets what is now past it, a batch at once and
        // the rest at the hourly cleanup.
        await forgetOldReadingRoomNames(tx, who.organizationId);
        await forgetOldUseNames(tx, who.organizationId);
        return { ok: true, value: { years } };
      });
    },

    readingRoomStatistics(context, query) {
      return run("readingRoomStatistics", context, async (tx, who) => {
        const org = who.organizationId;
        const a = await accessFor(tx, who);
        if (!a.ok) return a;
        const { siteId, from, to } = query;
        const sites = researcherSites(a.access, "researchers.view");
        if (typeof siteId !== "string" || !isResearcherId(siteId) || !reaches(sites, siteId)) {
          return UNKNOWN_SITE(["siteId"]);
        }
        const month = /^(\d{4})-(0[1-9]|1[0-2])$/;
        const f = typeof from === "string" ? month.exec(from) : null;
        const t = typeof to === "string" ? month.exec(to) : null;
        if (f === null || t === null) {
          return refusal(["from"], "invalid_months", "from and to are months: YYYY-MM.");
        }
        const span = (Number(t[1]) - Number(f[1])) * 12 + (Number(t[2]) - Number(f[2]));
        if (span < 0 || span >= MAX_STATISTICS_MONTHS) {
          return refusal(
            ["to"],
            "invalid_months",
            `to is from or later, at most ${String(MAX_STATISTICS_MONTHS)} months on.`,
          );
        }
        const fromDay = `${String(from)}-01`;
        const toDay = `${String(to)}-01`;
        const use = await readingRoomUse(tx, org, siteId, fromDay, toDay, STATISTICS_TOP);
        const visible = await viewableRecords(
          tx,
          org,
          a.access,
          use.records.map((r) => r.recordId),
        );
        const shownIds = use.records.map((r) => r.recordId).filter((id) => visible.has(id));
        const titles = new Map<string, string>();
        if (shownIds.length > 0) {
          const rows = await tx.rows<{ id: string; title: string }>(sql`
            SELECT id::text AS id, title FROM public.records
            WHERE organization_id = ${org}::uuid AND id = ANY(${shownIds}::uuid[])`);
          for (const r of rows) titles.set(r.id, r.title);
        }
        const lastDay = new Date(Date.UTC(Number(t[1]), Number(t[2]), 0)).getUTCDate();
        const topics = await readingRoomTopics(
          tx,
          org,
          siteId,
          fromDay,
          `${String(to)}-${String(lastDay).padStart(2, "0")}`,
          STATISTICS_TOP,
        );
        return {
          ok: true,
          value: Object.freeze({
            months: Object.freeze(use.months.map((m) => Object.freeze({ ...m }))),
            visits: use.months.reduce((n, m) => n + m.visits, 0),
            itemsOut: use.months.reduce((n, m) => n + m.itemsOut, 0),
            records: Object.freeze(
              use.records.map((r) =>
                Object.freeze(
                  visible.has(r.recordId)
                    ? {
                        recordId: r.recordId,
                        title: titles.get(r.recordId) ?? null,
                        times: r.times,
                      }
                    : { recordId: null, title: null, times: r.times },
                ),
              ),
            ),
            topics: Object.freeze(topics.map((x) => Object.freeze({ ...x }))),
          }),
        };
      });
    },
  };
}
