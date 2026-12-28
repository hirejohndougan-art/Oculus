/**
 * Reproductions through the service (S-630, D-711; core:
 * `@oculus/core/reproductions`; db: reproductions.ts). Loaded on first use.
 *
 * **Requests.** A request for pictures or copies is one site's. It is read
 * by people who may view the site's whole catalog and recorded and changed by
 * those who may edit it; approving or refusing one, changing that answer, or
 * adding a record to one approved takes `records.publish` there: the people
 * who decide what leaves (as treatments, D-466). A record, copy, person or
 * license is named only by someone who may view it; one the reader can't see
 * is listed without its title. Out of reach answers like missing.
 *
 * **NAGPRA** (S-614, D-713). A record marked possibly NAGPRA-related, or a
 * scan of one, asked for or sent as a copy, is refused without a consent in
 * force allowing `photography`: when it is named, and again of all of them
 * when the request is approved and when its copies are delivered, on the day
 * of each.
 *
 * **What is known of the rights** (`rights`) in the records asked for is
 * given with a request: the rights records naming them (S-629) that the
 * person may read.
 *
 * **A copy's own details** (`reproduction`) are read by anyone who may view
 * the digital asset and saved by anyone who may edit it.
 *
 * Every save is a version; nothing is deleted. STAFF ONLY.
 */
import {
  holdsForWholeCatalog,
  isRecordId,
  issue,
  newRecordId,
  type Access,
  type OrganizationId,
  type SiteId,
} from "@oculus/core";
import {
  NO_REPRODUCTION,
  REPRODUCTION_KEYS,
  REQUEST_KEYS,
  checkReproduction,
  checkReproductionRequest,
  requestOpen,
  type Reproduction,
  type ReproductionRequest,
} from "@oculus/core/reproductions";
import { rightsState, type RightsRecord, type RightsState } from "@oculus/core/rights-records";
import { readRecordPlace, readSite, type Queryable } from "@oculus/db";
import {
  insertReproduction,
  insertReproductionRequest,
  listReproductionRequests,
  listRightsRecords,
  readReproduction,
  readRequestVersions,
  readRightsVersions,
  type StoredRequest,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, RecordAccess, editPermissions, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import { mayEditSite, mayViewSite, organizationDay, readableSites } from "./care-tasks.js";
import { visibleTitles } from "./date-reminders.js";
import { nagpraUseRefusal } from "./nagpra-consent.js";
import { rightsOf } from "./rights-records.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** What can be copied. */
const ITEM_KINDS = ["object", "archival_unit", "digital_asset"] as const;

/** One request in a list. */
export interface RequestSummary {
  readonly id: string;
  readonly siteId: string;
  readonly status: ReproductionRequest["status"];
  readonly requester: string;
  readonly purpose: ReproductionRequest["purpose"];
  readonly askedOn: string;
  readonly neededBy: string | null;
  readonly items: number;
  /** Still waiting for an answer, its copies or its fee. */
  readonly open: boolean;
  /** Needed by a day that has gone, and not delivered. */
  readonly late: boolean;
  /** A fee not paid yet. */
  readonly unpaid: boolean;
}

/** A rights record naming something asked for. */
export interface KnownRight {
  readonly id: string;
  readonly siteId: string;
  readonly kind: RightsRecord["kind"];
  readonly party: string;
  readonly holder: RightsRecord["holder"];
  readonly state: RightsState;
  /** Which of the records asked for it names. */
  readonly recordIds: readonly string[];
}

interface Saved {
  readonly version: number;
  readonly savedBy: string;
  readonly savedAt: string;
}

export interface RequestView {
  readonly id: string;
  readonly siteId: string;
  readonly request: ReproductionRequest;
  readonly open: boolean;
  /** Pass it as `expectedVersion` with a change. */
  readonly version: number;
  readonly mayEdit: boolean;
  /** Whether this person may approve or refuse it. */
  readonly mayDecide: boolean;
  /** The titles of the records, copies and person this person may see, by ID. */
  readonly titles: Readonly<Record<string, string>>;
  readonly rights: readonly KnownRight[];
  readonly history: readonly Saved[];
}

export interface ReproductionView {
  readonly reproduction: Reproduction;
  /** 0 when nothing is saved yet. */
  readonly version: number;
  readonly mayEdit: boolean;
  /** The maker's own record's title, when the person may see it. */
  readonly makerTitle: string | null;
  readonly history: readonly Saved[];
}

export interface ReproductionOperations {
  /** Requests of every site the person may read, of `{ siteId }`, or naming `{ recordId }`. */
  listReproductionRequests(
    context: unknown,
    query?: unknown,
  ): Promise<
    ServiceResult<{
      readonly requests: readonly RequestSummary[];
      /** Whether this person may record one at the site asked for. */
      readonly mayAdd: boolean;
      readonly mayDecide: boolean;
    }>
  >;
  readReproductionRequest(
    context: unknown,
    requestId: unknown,
  ): Promise<ServiceResult<RequestView>>;
  /** Records a request at a site. */
  addReproductionRequest(
    context: unknown,
    siteId: unknown,
    input: unknown,
  ): Promise<ServiceResult<RequestView>>;
  /** Saves a request's next version, if it is still at `expectedVersion`. */
  changeReproductionRequest(
    context: unknown,
    requestId: unknown,
    input: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<RequestView>>;
  /** A digital asset's own details as a copy. */
  reproduction(context: unknown, recordId: unknown): Promise<ServiceResult<ReproductionView>>;
  /** Saves their next version, if they are still at `expectedVersion` (0 for the first). */
  saveReproduction(
    context: unknown,
    recordId: unknown,
    input: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<ReproductionView>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}
const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site.");
const UNKNOWN_REQUEST = (): ServiceRefusal =>
  refusal(["requestId"], "unknown_reproduction_request", "There is no such request here.");
const UNKNOWN_COPY = (): ServiceRefusal =>
  refusal(["recordId"], "unknown_record", "There is no such digital file here.");
const STALE = (): ServiceRefusal =>
  refusal(
    ["expectedVersion"],
    "version_conflict",
    "Someone else changed this since you opened it: open it again.",
  );

const mayDecideAt = (access: Access, site: string): boolean =>
  access.systemManager || holdsForWholeCatalog(access, "records.publish", site as SiteId);

/** A request as stored now, read back through core. */
function requestOf(stored: StoredRequest): ReproductionRequest | undefined {
  const valid = checkReproductionRequest(stored.definition as never, "2999-12-31");
  return valid.ok ? valid.value : undefined;
}

/** The answer a request was given, or undefined when it has none. */
function answerOf(r: ReproductionRequest | undefined): string | undefined {
  if (r === undefined || r.status === "asked" || r.status === "cancelled") return undefined;
  return JSON.stringify([r.status === "refused", r.decidedOn, r.decision]);
}

export function reproductionOperations(run: SiteRunner): ReproductionOperations {
  async function viewOf(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    requestId: string,
  ): Promise<RequestView> {
    const versions = await readRequestVersions(tx, org, requestId);
    const now = versions[0];
    const request = now === undefined ? undefined : requestOf(now);
    if (now === undefined || request === undefined) {
      throw new Error("A reproduction request doesn't read back.");
    }
    const itemIds = request.items.map((i) => i.recordId);
    const titles = await visibleTitles(tx, org, access, [
      ...itemIds,
      ...request.copies.flatMap((c) => (c.assetId === null ? [] : [c.assetId])),
      ...(request.requesterId === null ? [] : [request.requesterId]),
    ]);
    const today = await organizationDay(tx, org);
    const rights = (
      await listRightsRecords(tx, org, {
        sites: await readableSites(tx, org, access),
        recordIds: itemIds,
      })
    ).flatMap((stored) => {
      const r = rightsOf(stored);
      if (r === undefined) return [];
      return [
        Object.freeze({
          id: stored.id,
          siteId: stored.siteId,
          kind: r.kind,
          party: r.party,
          holder: r.holder,
          state: rightsState(r, today),
          recordIds: Object.freeze(itemIds.filter((id) => r.objects.includes(id))),
        }),
      ];
    });
    return Object.freeze({
      id: now.id,
      siteId: now.siteId,
      request,
      open: requestOpen(request),
      version: now.version,
      mayEdit: mayEditSite(access, now.siteId),
      mayDecide: mayEditSite(access, now.siteId) && mayDecideAt(access, now.siteId),
      titles: Object.freeze(Object.fromEntries(titles)),
      rights: Object.freeze(rights),
      history: Object.freeze(
        versions.map(({ version, savedBy, savedAt }) =>
          Object.freeze({ version, savedBy, savedAt }),
        ),
      ),
    });
  }

  /** Checks one as sent; what `before` didn't name must be records the person may view. */
  async function checked(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    siteId: string,
    input: unknown,
    before: ReproductionRequest | undefined,
  ): Promise<{ ok: true; value: ReproductionRequest } | ServiceRefusal> {
    if (!hasOnly(input, REQUEST_KEYS)) {
      return refusal(
        ["request"],
        "invalid_request",
        `A request is given as ${REQUEST_KEYS.join(", ")}.`,
      );
    }
    const valid = checkReproductionRequest(
      input as Readonly<Record<string, unknown>>,
      await organizationDay(tx, org),
    );
    if (!valid.ok) return { ok: false, issues: valid.issues };
    const r = valid.value;
    const had = new Set(before?.items.map((i) => i.recordId));
    const added = r.items.filter((i) => !had.has(i.recordId)).map((i) => i.recordId);
    const seen = await visibleTitles(tx, org, access, added, ITEM_KINDS);
    const hadCopies = new Set(before?.copies.map((c) => c.assetId));
    const assets = r.copies.flatMap((c) =>
      c.assetId === null || hadCopies.has(c.assetId) ? [] : [c.assetId],
    );
    const seenAssets = await visibleTitles(tx, org, access, assets, ["digital_asset"]);
    const issues = [
      ...r.items.flatMap((i, at) =>
        had.has(i.recordId) || seen.has(i.recordId)
          ? []
          : [issue(["items", at, "recordId"], "unknown_record", "There is no such record here.")],
      ),
      ...r.copies.flatMap((c, at) =>
        c.assetId === null || hadCopies.has(c.assetId) || seenAssets.has(c.assetId)
          ? []
          : [
              issue(
                ["copies", at, "assetId"],
                "unknown_record",
                "There is no such digital file here.",
              ),
            ],
      ),
    ];
    if (
      r.requesterId !== null &&
      r.requesterId !== before?.requesterId &&
      (await visibleTitles(tx, org, access, [r.requesterId], ["agent"])).size === 0
    ) {
      issues.push(
        issue(["requesterId"], "unknown_record", "There is no such person or group here."),
      );
    }
    if (r.rightsId !== null && r.rightsId !== before?.rightsId) {
      const [license] = await readRightsVersions(tx, org, r.rightsId);
      if (
        license?.siteId !== siteId ||
        !mayViewSite(access, license.siteId) ||
        rightsOf(license)?.kind !== "granted"
      ) {
        issues.push(issue(["rightsId"], "unknown_license", "There is no such license here."));
      }
    }
    if (issues.length > 0) return { ok: false, issues };
    const answer = answerOf(r);
    const answered = answerOf(before);
    // Taking an answer back, or a refusal out of sight, changes it too (S-1466).
    const undone =
      answered !== undefined &&
      (r.status === "asked" || (before?.status === "refused" && r.status === "cancelled"));
    if (
      (undone || (answer !== undefined && (answer !== answered || added.length > 0))) &&
      !mayDecideAt(access, siteId)
    ) {
      return refusal(
        ["status"],
        "not_permitted",
        "Approving or refusing a request takes the permission to publish this site's records.",
      );
    }
    const step =
      r.status !== before?.status && (r.status === "approved" || r.status === "delivered");
    if (r.status !== "refused" && r.status !== "cancelled") {
      const day =
        (r.status === "delivered" ? r.deliveredOn : step ? r.decidedOn : null) ??
        (await organizationDay(tx, org));
      const consent = await nagpraUseRefusal(tx, org, "photography", day, [
        ...r.items.flatMap((i, at) =>
          !step && had.has(i.recordId) ? [] : [{ id: i.recordId, path: ["items", at, "recordId"] }],
        ),
        ...r.copies.flatMap((c, at) =>
          c.assetId === null || (!step && hadCopies.has(c.assetId))
            ? []
            : [{ id: c.assetId, path: ["copies", at, "assetId"] }],
        ),
      ]);
      if (consent !== undefined) return consent;
    }
    return { ok: true, value: r };
  }

  async function copyView(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    recordId: string,
    mayEdit: boolean,
  ): Promise<ReproductionView> {
    const versions = await readReproduction(tx, org, recordId);
    const valid = checkReproduction((versions[0]?.definition ?? {}) as never, "2999-12-31");
    const reproduction = valid.ok ? valid.value : NO_REPRODUCTION;
    const { makerId } = reproduction;
    return Object.freeze({
      reproduction,
      version: versions[0]?.version ?? 0,
      mayEdit,
      makerTitle:
        makerId === null
          ? null
          : ((await visibleTitles(tx, org, access, [makerId])).get(makerId) ?? null),
      history: Object.freeze(
        versions.map(({ version, savedBy, savedAt }) =>
          Object.freeze({ version, savedBy, savedAt }),
        ),
      ),
    });
  }

  /** Whether a digital asset the person may view is theirs to edit, or a refusal. */
  async function copyAt(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    recordId: unknown,
    mode: "read" | "write",
  ): Promise<{ ok: true; recordId: string; mayEdit: boolean } | ServiceRefusal> {
    if (!isRecordId(recordId)) return UNKNOWN_COPY();
    const checker = new RecordAccess(tx, org, access, mode);
    await checker.settle();
    const place = await readRecordPlace(tx, org, recordId);
    if (place?.kind !== "digital_asset") return UNKNOWN_COPY();
    const position = {
      id: recordId,
      kind: place.kind,
      parentId: place.parentId,
      represents: place.represents,
      siteId: place.siteId,
    };
    if ((await checker.onRecord(position, [])) !== undefined) return UNKNOWN_COPY();
    const mayEdit =
      (await checker.onRecord(position, [], editPermissions("digital_asset"))) === undefined;
    return { ok: true, recordId, mayEdit };
  }

  return {
    listReproductionRequests(context, query) {
      return run("listReproductionRequests", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const q = query ?? {};
        if (!hasOnly(q, ["siteId", "recordId"])) {
          return refusal(["query"], "invalid_query", "Ask by siteId or recordId.");
        }
        const [siteId, recordId] = [own(q, "siteId"), own(q, "recordId")];
        let sites = await readableSites(tx, org, access.value);
        let mayAdd = false;
        let mayDecide = false;
        if (siteId !== undefined) {
          if (
            !isRecordId(siteId) ||
            !mayViewSite(access.value, siteId) ||
            (await readSite(tx, org, siteId as unknown as SiteId)) === undefined
          ) {
            return UNKNOWN_SITE();
          }
          sites = [siteId];
          mayAdd = mayEditSite(access.value, siteId);
          mayDecide = mayAdd && mayDecideAt(access.value, siteId);
        }
        if (
          recordId !== undefined &&
          (typeof recordId !== "string" ||
            (await visibleTitles(tx, org, access.value, [recordId])).size === 0)
        ) {
          return refusal(["recordId"], "unknown_record", "There is no such record here.");
        }
        if (sites !== "all" && sites.length === 0) return NOT_PERMITTED();
        const today = await organizationDay(tx, org);
        const list = await listReproductionRequests(tx, org, {
          sites,
          ...(typeof recordId === "string" ? { recordId } : {}),
        });
        const requests = list.flatMap((stored) => {
          const r = requestOf(stored);
          if (r === undefined) return [];
          return [
            Object.freeze({
              id: stored.id,
              siteId: stored.siteId,
              status: r.status,
              requester: r.requester,
              purpose: r.purpose,
              askedOn: r.askedOn,
              neededBy: r.neededBy,
              items: r.items.length,
              open: requestOpen(r),
              late:
                (r.status === "asked" || r.status === "approved") &&
                r.neededBy !== null &&
                r.neededBy < today,
              unpaid:
                r.fee !== null &&
                r.feePaidOn === null &&
                r.status !== "refused" &&
                r.status !== "cancelled",
            }),
          ];
        });
        return {
          ok: true,
          value: Object.freeze({ requests: Object.freeze(requests), mayAdd, mayDecide }),
        };
      });
    },

    readReproductionRequest(context, requestId) {
      return run("readReproductionRequest", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (typeof requestId !== "string") return UNKNOWN_REQUEST();
        const [now] = await readRequestVersions(tx, org, requestId);
        if (now === undefined || !mayViewSite(access.value, now.siteId)) return UNKNOWN_REQUEST();
        return { ok: true, value: await viewOf(tx, org, access.value, now.id) };
      });
    },

    addReproductionRequest(context, siteId, input) {
      return run("addReproductionRequest", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (
          !isRecordId(siteId) ||
          !mayViewSite(access.value, siteId) ||
          (await readSite(tx, org, siteId as unknown as SiteId)) === undefined
        ) {
          return UNKNOWN_SITE();
        }
        if (!mayEditSite(access.value, siteId)) return NOT_PERMITTED();
        const valid = await checked(tx, org, access.value, siteId, input, undefined);
        if (!valid.ok) return valid;
        const id = newRecordId();
        await insertReproductionRequest(
          tx,
          org,
          { id, siteId, version: 1, definition: valid.value },
          access.userId,
        );
        return { ok: true, value: await viewOf(tx, org, access.value, id) };
      });
    },

    changeReproductionRequest(context, requestId, input, expectedVersion) {
      return run("changeReproductionRequest", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const [now] =
          typeof requestId === "string" ? await readRequestVersions(tx, org, requestId) : [];
        if (now === undefined || !mayViewSite(access.value, now.siteId)) return UNKNOWN_REQUEST();
        if (!mayEditSite(access.value, now.siteId)) return NOT_PERMITTED();
        if (now.version !== expectedVersion) return STALE();
        const valid = await checked(tx, org, access.value, now.siteId, input, requestOf(now));
        if (!valid.ok) return valid;
        const saved = await insertReproductionRequest(
          tx,
          org,
          { id: now.id, siteId: now.siteId, version: now.version + 1, definition: valid.value },
          access.userId,
        );
        if (!saved) return STALE();
        return { ok: true, value: await viewOf(tx, org, access.value, now.id) };
      });
    },

    reproduction(context, recordId) {
      return run("reproduction", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const at = await copyAt(tx, org, access.value, recordId, "read");
        if (!at.ok) return at;
        return { ok: true, value: await copyView(tx, org, access.value, at.recordId, at.mayEdit) };
      });
    },

    saveReproduction(context, recordId, input, expectedVersion) {
      return run("saveReproduction", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const at = await copyAt(tx, org, access.value, recordId, "write");
        if (!at.ok) return at;
        if (!at.mayEdit) return NOT_PERMITTED();
        if (!hasOnly(input, REPRODUCTION_KEYS)) {
          return refusal(
            ["reproduction"],
            "invalid_request",
            `A copy's own details are given as ${REPRODUCTION_KEYS.join(", ")}.`,
          );
        }
        const valid = checkReproduction(
          input as Readonly<Record<string, unknown>>,
          await organizationDay(tx, org),
        );
        if (!valid.ok) return { ok: false, issues: valid.issues };
        const before = await copyView(tx, org, access.value, at.recordId, true);
        const { makerId } = valid.value;
        if (
          makerId !== null &&
          makerId !== before.reproduction.makerId &&
          (await visibleTitles(tx, org, access.value, [makerId], ["agent"])).size === 0
        ) {
          return refusal(["makerId"], "unknown_record", "There is no such person or group here.");
        }
        if (
          before.version !== expectedVersion ||
          !(await insertReproduction(
            tx,
            org,
            at.recordId,
            before.version + 1,
            valid.value,
            access.userId,
          ))
        ) {
          return STALE();
        }
        return { ok: true, value: await copyView(tx, org, access.value, at.recordId, true) };
      });
    },
  };
}
