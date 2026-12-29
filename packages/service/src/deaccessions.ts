/**
 * Deaccessioning through the service (T-146a, D-339; core:
 * deaccessions.ts; db: deaccessions.ts, 0370).
 *
 * **Who.** Reading deaccessions takes `records.view` from a whole-catalog
 * grant on any site, and shows only deaccessions whose every record the
 * person may view on its home site; another answers like a missing one.
 * Proposing one, changing it while it is proposed, and recording the
 * disposal take `records.edit` on the home site of every record it names
 * (before and after the change). Deciding (approving, rejecting), completing
 * and cancelling take `records.publish` there as well: the same people who
 * decide what the public sees decide what leaves the collection. The
 * approval, a board decision included, is never recorded by the one who
 * proposed it (S-311 asks John whether one person may do both). People who
 * may view but not edit every record get a brief view; the proceeds are
 * shown only with `finances.view` and changed only with `finances.edit`
 * (D-338). System managers may do everything but approve their own
 * proposal. The database checks the steps again (0370).
 *
 * **Before approval** (Spectrum's research step): no record may be on an
 * agreed loan or in a planned or installed exhibition; when an accession
 * of a record has the donor's restrictions or an access restriction in its
 * deed, the approval must say the restrictions were reviewed
 * (`restrictionsReviewed`); the person learns only that a deed restricts,
 * never what it says (that is behind `donors.view`). **Completing** needs
 * the disposal recorded, the donor told (or not needing it), and none of
 * the records published: withdraw them first, so every public page of them
 * is the missing page's 404 (D-133); the database never lets one be
 * published again.
 *
 * STAFF ONLY: nothing here is ever public. Deaccessions are never deleted.
 */
import {
  grantPermissions,
  holdsForWholeCatalog,
  isRecordId,
  issue,
  type Access,
  type Issue,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type ReportResult,
  type RolePermission,
} from "@oculus/core";
// Its own entry point, so one-request start-up never loads it (D-273).
import {
  deaccessionChange,
  deaccessionNumberKey,
  isDeaccessionId,
  newDeaccessionId,
  validateDeaccession,
  type Deaccession,
  type DeaccessionDisposal,
} from "@oculus/core/deaccessions";
import { readRecordPlace, type Queryable } from "@oculus/db";
import {
  MAX_DEACCESSIONS,
  countDeaccessions,
  deaccessionChecks,
  deaccessionParts,
  deaccessionsOfRecord,
  insertDeaccession,
  readDeaccession,
  readDeaccessionHistory,
  readDeaccessions,
  recordTitles,
  updateDeaccession,
  type DeaccessionCheckRow,
  type DeaccessionPartRow,
  type StoredDeaccession,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess, recordPlaces } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A deaccession as staff see it. */
export interface DeaccessionView {
  readonly deaccession: Deaccession;
  readonly version: number;
  readonly updatedAt: string;
  /** What approval and completion look at, per record (read and save only). */
  readonly checks?: readonly DeaccessionCheckRow[];
  /** The titles of the records it names, by ID (read and save only). */
  readonly titles?: Readonly<Record<string, string>>;
  /**
   * The parts filed under its records and the scans of them that it
   * doesn't name, as far as the person may view them (read and save only,
   * S-312): approval and completion are refused while one is open
   * (published or waiting for review).
   */
  readonly parts?: readonly DeaccessionPart[];
  /** How many more there are that the person may not view, or past the list's end. */
  readonly partsNotShown?: number;
  /** Whether any part or scan, shown or not, is open. */
  readonly partsOpen?: boolean;
}

/** A part or scan of a record a deaccession names, that it doesn't name (S-312). */
export interface DeaccessionPart extends Omit<DeaccessionPartRow, "siteId"> {
  readonly title: string;
}

export interface DeaccessionVersion {
  readonly version: number;
  readonly deaccession: Deaccession;
  readonly savedBy: string;
  readonly savedAt: string;
}

export interface DeaccessionOperations {
  /** Every deaccession the person may see, newest first. */
  listDeaccessions(context: unknown): Promise<ServiceResult<readonly DeaccessionView[]>>;
  readDeaccession(
    context: unknown,
    deaccessionId: unknown,
  ): Promise<ServiceResult<DeaccessionView>>;
  /**
   * Saves a deaccession: a new (proposed) one when `deaccessionId` is null
   * (expected version 0; the service gives it its ID, organization and
   * proposer), otherwise the whole deaccession again at `expectedVersion`,
   * one step on from the stored one (core's `deaccessionChange`).
   */
  saveDeaccession(
    context: unknown,
    deaccessionId: unknown,
    deaccession: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<DeaccessionView>>;
  deaccessionHistory(
    context: unknown,
    deaccessionId: unknown,
  ): Promise<ServiceResult<readonly DeaccessionVersion[]>>;
  /**
   * The deaccessions completed in `year` (T-146c), as a report: one row
   * each, oldest first, with what the person may see of it (the brief
   * view's columns for those who may only view; the proceeds only with
   * `finances.view`, D-338).
   */
  deaccessionReport(context: unknown, year: unknown): Promise<ServiceResult<ReportResult>>;
  /** The deaccessions naming a record the person may view, oldest first. */
  recordDeaccessions(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<readonly DeaccessionView[]>>;
}

type Refusal = ServiceRefusal;

function refusal(path: (string | number)[], code: string, message: string): Refusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): Refusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN = (): Refusal =>
  refusal(["deaccessionId"], "unknown_deaccession", "There is no such deaccession here.");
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

type Need = "records.view" | "records.edit" | "records.publish" | "finances.view" | "finances.edit";

function holdsSomewhere(access: Access, permission: RolePermission): boolean {
  if (access.systemManager) return true;
  return access.grants.some((g) => g.scope === null && grantPermissions(g).includes(permission));
}

function prefixed(issues: readonly Issue[]): Refusal {
  return {
    ok: false,
    issues: issues.map((i) => issue(["deaccession", ...i.path], i.code, i.message)),
  };
}

function readStored(stored: StoredDeaccession): Deaccession | undefined {
  const valid = validateDeaccession(stored.definition);
  return valid.ok ? valid.value : undefined;
}

export function deaccessionOperations(run: Runner): DeaccessionOperations {
  async function accessOf(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<{ ok: true; access: Access; userId: string } | Refusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    return { ok: true, access: access.value, userId: access.userId };
  }

  /** Each transaction's record places, read once (as exhibitions'). */
  const places = recordPlaces();
  const placeOf = (tx: Queryable, org: OrganizationId, id: RecordId) => places.of(tx, org, id);

  /** Whether the person holds `permission` for every record of `ids` on its home site. */
  async function mayAll(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    ids: readonly RecordId[],
    permission: Need,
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

  async function visible(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
  ): Promise<{ deaccession: Deaccession; stored: StoredDeaccession }[]> {
    const out: { deaccession: Deaccession; stored: StoredDeaccession }[] = [];
    const all = (await readDeaccessions(tx, org)).flatMap((stored) => {
      const deaccession = readStored(stored);
      return deaccession === undefined ? [] : [{ deaccession, stored }];
    });
    if (!access.systemManager) {
      await places.load(
        tx,
        org,
        all.flatMap((x) => x.deaccession.recordIds),
      );
    }
    for (const { deaccession, stored } of all) {
      if (await mayAll(tx, org, access, deaccession.recordIds, "records.view")) {
        out.push({ deaccession, stored });
      }
    }
    return out;
  }

  function viewOf(deaccession: Deaccession, stored: StoredDeaccession): DeaccessionView {
    return Object.freeze({ deaccession, version: stored.version, updatedAt: stored.updatedAt });
  }

  /**
   * What a person who may view but not edit every record sees (as loans'
   * D-196): that it exists, its number, status, records, reason and days,
   * and how it left; never the case, notes, approval notes, recipient or
   * proceeds, and no checks (a deed's restrictions are donor data).
   */
  function brief(d: Deaccession): Deaccession {
    return Object.freeze({
      id: d.id,
      organizationId: d.organizationId,
      number: d.number,
      status: d.status,
      recordIds: d.recordIds,
      reason: d.reason,
      proposedBy: d.proposedBy,
      proposedOn: d.proposedOn,
      donorNotice: d.donorNotice,
      ...(d.disposal === undefined
        ? {}
        : {
            disposal: Object.freeze({
              method: d.disposal.method,
              ...(d.disposal.disposedOn === undefined ? {} : { disposedOn: d.disposal.disposedOn }),
            }),
          }),
      ...(d.completedOn === undefined ? {} : { completedOn: d.completedOn }),
    });
  }

  /** The view this person gets: whole for those who may edit every record, else `brief`. */
  async function seen(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    d: Deaccession,
    stored: StoredDeaccession,
  ): Promise<{ view: DeaccessionView; whole: boolean }> {
    return {
      view: viewOf(await shown(tx, org, access, d), stored),
      whole: await mayAll(tx, org, access, d.recordIds, "records.edit"),
    };
  }

  /** `d` as this person may see it: brief, or whole without the proceeds unless they may see money. */
  async function shown(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    d: Deaccession,
  ): Promise<Deaccession> {
    if (!(await mayAll(tx, org, access, d.recordIds, "records.edit"))) return brief(d);
    if (await mayAll(tx, org, access, d.recordIds, "finances.view")) return d;
    return withoutMoney(d);
  }

  function withoutMoney(d: Deaccession): Deaccession {
    if (d.disposal === undefined) return d;
    const rest: Record<string, unknown> = { ...d.disposal };
    delete rest.proceeds;
    delete rest.currency;
    delete rest.proceedsFund;
    return Object.freeze({ ...d, disposal: Object.freeze(rest) as unknown as DeaccessionDisposal });
  }

  async function titled(
    tx: Queryable,
    org: OrganizationId,
    view: DeaccessionView,
  ): Promise<DeaccessionView> {
    const titles = await recordTitles(tx, org, view.deaccession.recordIds);
    return Object.freeze({ ...view, titles: Object.freeze(Object.fromEntries(titles)) });
  }

  async function full(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    view: DeaccessionView,
  ): Promise<DeaccessionView> {
    const ids = view.deaccession.recordIds;
    const titles = await recordTitles(tx, org, ids);
    const checks = await deaccessionChecks(tx, org, ids);
    const found = await deaccessionParts(tx, org, ids);
    // Each part as far as the person may view it on its own site; the
    // others are only counted (S-312).
    const shownParts = found.parts.filter(
      (p) =>
        access.systemManager ||
        (p.siteId !== null && holdsForWholeCatalog(access, "records.view", p.siteId as SiteId)),
    );
    const partTitles = await recordTitles(
      tx,
      org,
      shownParts.map((p) => p.recordId as RecordId),
    );
    const parts = shownParts.map((p) =>
      Object.freeze({
        recordId: p.recordId,
        underId: p.underId,
        via: p.via,
        workflowState: p.workflowState,
        open: p.open,
        title: partTitles.get(p.recordId) ?? "",
      }),
    );
    return Object.freeze({
      ...view,
      checks,
      titles: Object.freeze(Object.fromEntries(titles)),
      parts: Object.freeze(parts),
      partsNotShown: found.parts.length - parts.length + (found.more ? 1 : 0),
      partsOpen: found.parts.some((p) => p.open),
    });
  }

  /** The records a candidate names exist here, are collection items, and the person may edit them all. */
  async function checkRecords(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    d: Deaccession,
  ): Promise<Refusal | undefined> {
    for (const [i, id] of d.recordIds.entries()) {
      const path = ["deaccession", "recordIds", i];
      const place = await readRecordPlace(tx, org, id);
      if (place === undefined) return UNKNOWN_RECORD(path);
      if (
        !access.systemManager &&
        (place.siteId === null || !holdsForWholeCatalog(access, "records.edit", place.siteId))
      ) {
        return place.siteId !== null && holdsForWholeCatalog(access, "records.view", place.siteId)
          ? NOT_PERMITTED()
          : UNKNOWN_RECORD(path);
      }
      if (["agent", "place", "event"].includes(place.kind)) {
        return refusal(
          path,
          "not_a_collection_item",
          "Only objects, archival units and scans leave the collection; authorities don't.",
        );
      }
    }
    const recipient = d.disposal?.recipientId;
    if (recipient !== undefined) {
      const path = ["deaccession", "disposal", "recipientId"];
      const place = await readRecordPlace(tx, org, recipient);
      if (
        place === undefined ||
        (!access.systemManager &&
          (place.siteId === null || !holdsForWholeCatalog(access, "records.view", place.siteId)))
      ) {
        return UNKNOWN_RECORD(path);
      }
      if (place.kind !== "agent") {
        return refusal(path, "not_an_agent", "The recipient is a person or organization record.");
      }
    }
    return undefined;
  }

  /** Whether the person may read the donors and deeds of every record's site (`donors.view`). */
  async function mayAllDonors(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    ids: readonly RecordId[],
  ): Promise<boolean> {
    if (access.systemManager) return true;
    await places.load(tx, org, ids);
    for (const id of new Set(ids)) {
      const place = await placeOf(tx, org, id);
      if (place?.siteId == null || !holdsForWholeCatalog(access, "donors.view", place.siteId)) {
        return false;
      }
    }
    return true;
  }

  /** Spectrum's research step, before approval and again at completion. */
  async function checkBeforeDecision(
    tx: Queryable,
    org: OrganizationId,
    d: Deaccession,
    step: "approve" | "complete",
    access?: Access,
  ): Promise<Refusal | undefined> {
    const checks = await deaccessionChecks(tx, org, d.recordIds);
    if (checks.some((c) => c.onAgreedLoan)) {
      return refusal(
        ["deaccession", "recordIds"],
        "on_agreed_loan",
        "A record is on an agreed loan. Close the loan first.",
      );
    }
    if (checks.some((c) => c.inOpenExhibition)) {
      return refusal(
        ["deaccession", "recordIds"],
        "in_open_exhibition",
        "A planned or installed exhibition names a record. Take it off the exhibition first.",
      );
    }
    const restricted = checks.filter((c) => c.deedRestricted).map((c) => c.recordId as RecordId);
    if (
      step === "approve" &&
      restricted.length > 0 &&
      access !== undefined &&
      !(await mayAllDonors(tx, org, access, restricted))
    ) {
      // Reviewing restrictions means reading them: someone who works with donors approves.
      return refusal(
        ["deaccession", "restrictionsReviewed"],
        "deed_restrictions_need_donors",
        "A record's deed of gift has restrictions. Someone who may read the deeds (Donor relations) approves this one.",
      );
    }
    if (step === "approve" && restricted.length > 0 && d.restrictionsReviewed !== true) {
      return refusal(
        ["deaccession", "restrictionsReviewed"],
        "deed_restrictions",
        "A record's deed of gift has restrictions. Read them (or ask someone who works with donors), then say they were reviewed.",
      );
    }
    // Its parts and scans it doesn't name (S-312): none published or
    // waiting for review, before approval and again at completion (new
    // ones may be filed in between). The database checks completion too.
    const { parts } = await deaccessionParts(tx, org, d.recordIds);
    if (parts.some((p) => p.open)) {
      return refusal(
        ["deaccession", "recordIds"],
        "parts_published",
        "Records filed under these records, or scans of them, are published or waiting for review. Name them in this deaccession (before approval), withdraw them or move them elsewhere first; for any on a site you can't see, ask a manager there.",
      );
    }
    if (step === "complete" && checks.some((c) => c.published)) {
      return refusal(
        ["deaccession", "recordIds"],
        "withdraw_first",
        "Withdraw its published records from the public sites first.",
      );
    }
    return undefined;
  }

  return {
    listDeaccessions(context) {
      return run("listDeaccessions", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        const all = await visible(tx, who.organizationId, may.access);
        const views: DeaccessionView[] = [];
        for (const x of all) {
          views.push(
            (await seen(tx, who.organizationId, may.access, x.deaccession, x.stored)).view,
          );
        }
        return { ok: true, value: Object.freeze(views.reverse()) };
      });
    },

    readDeaccession(context, deaccessionId) {
      return run("readDeaccession", context, async (tx, who) => {
        const org = who.organizationId;
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        if (!isDeaccessionId(deaccessionId)) return UNKNOWN();
        const stored = await readDeaccession(tx, org, deaccessionId);
        const d = stored === undefined ? undefined : readStored(stored);
        if (stored === undefined || d === undefined) return UNKNOWN();
        if (!(await mayAll(tx, org, may.access, d.recordIds, "records.view"))) return UNKNOWN();
        const { view, whole } = await seen(tx, org, may.access, d, stored);
        return {
          ok: true,
          value: whole ? await full(tx, org, may.access, view) : await titled(tx, org, view),
        };
      });
    },

    saveDeaccession(context, deaccessionId, input, options) {
      return run("saveDeaccession", context, async (tx, who) => {
        const org = who.organizationId;
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.edit")) return NOT_PERMITTED();
        const expected = options.expectedVersion;
        if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 0) {
          return BAD_VERSION();
        }
        if (typeof input !== "object" || input === null || Array.isArray(input)) {
          return refusal(["deaccession"], "not_an_object", "The deaccession is an object.");
        }
        const isNew = deaccessionId === null;
        if (isNew && expected !== 0) return BAD_VERSION();
        if (!isNew && !isDeaccessionId(deaccessionId)) return UNKNOWN();
        let before: Deaccession | undefined;
        if (!isNew) {
          const stored = await readDeaccession(tx, org, deaccessionId);
          before = stored === undefined ? undefined : readStored(stored);
          if (stored === undefined || before === undefined) return UNKNOWN();
          if (!(await mayAll(tx, org, may.access, before.recordIds, "records.view"))) {
            return UNKNOWN();
          }
          if (!(await mayAll(tx, org, may.access, before.recordIds, "records.edit"))) {
            return NOT_PERMITTED();
          }
          if (stored.version !== expected) return CONFLICT();
        } else if ((await countDeaccessions(tx, org)) >= MAX_DEACCESSIONS) {
          return refusal(
            ["deaccession"],
            "too_many",
            `An organization keeps at most ${String(MAX_DEACCESSIONS)} deaccessions.`,
          );
        }
        let named = input as Record<string, unknown>;
        // Money (D-338): only with `finances.edit` may proceeds be given or
        // changed; without `finances.view` the stored ones, which the person
        // never saw, are kept as they are.
        const recordsNow = [
          ...(before?.recordIds ?? []),
          ...(Array.isArray(named.recordIds)
            ? (named.recordIds as unknown[]).filter((id): id is RecordId => isRecordId(id))
            : []),
        ];
        const seesMoney = await mayAll(tx, org, may.access, recordsNow, "finances.view");
        const editsMoney = await mayAll(tx, org, may.access, recordsNow, "finances.edit");
        const givenDisposal =
          typeof named.disposal === "object" &&
          named.disposal !== null &&
          !Array.isArray(named.disposal)
            ? (named.disposal as Record<string, unknown>)
            : undefined;
        if (givenDisposal !== undefined) {
          const money = (
            x: { proceeds?: unknown; currency?: unknown; proceedsFund?: unknown } | undefined,
          ) => JSON.stringify([x?.proceeds, x?.currency, x?.proceedsFund]);
          const keptMoney = before?.disposal;
          if (!seesMoney) {
            if (
              ["proceeds", "currency", "proceedsFund"].some((k) => Object.hasOwn(givenDisposal, k))
            ) {
              return NOT_PERMITTED();
            }
            named = {
              ...named,
              disposal: {
                ...givenDisposal,
                ...(keptMoney?.proceeds === undefined ? {} : { proceeds: keptMoney.proceeds }),
                ...(keptMoney?.currency === undefined ? {} : { currency: keptMoney.currency }),
                ...(keptMoney?.proceedsFund === undefined
                  ? {}
                  : { proceedsFund: keptMoney.proceedsFund }),
              },
            };
          } else if (!editsMoney && money(givenDisposal) !== money(keptMoney)) {
            return NOT_PERMITTED();
          }
        } else if (!editsMoney && before?.disposal?.proceeds !== undefined) {
          // Leaving the disposal out would take its proceeds with it (S-1780).
          return NOT_PERMITTED();
        }
        // The ID, organization and proposer are the service's.
        for (const key of ["id", "organizationId", "proposedBy"] as const) {
          const own = Object.hasOwn(named, key) ? named[key] : undefined;
          const wanted =
            key === "id"
              ? isNew
                ? undefined
                : deaccessionId
              : key === "organizationId"
                ? org
                : isNew
                  ? undefined
                  : before?.proposedBy;
          if (own !== undefined && own !== wanted) {
            return refusal(
              ["deaccession", key],
              "not_allowed",
              `Leave ${key} out: the service sets it.`,
            );
          }
        }
        const candidate = validateDeaccession({
          ...named,
          id: isNew ? newDeaccessionId() : deaccessionId,
          organizationId: org,
          proposedBy: isNew ? may.userId : before?.proposedBy,
        });
        if (!candidate.ok) return prefixed(candidate.issues);
        const next = candidate.value;
        if (isNew && next.status !== "proposed") {
          return refusal(
            ["deaccession", "status"],
            "wrong_step",
            "A new deaccession starts as proposed.",
          );
        }
        if (before !== undefined) {
          const change = deaccessionChange(before, next);
          if (change.length > 0) return prefixed(change);
        }
        const from = before?.status ?? "proposed";
        const into = next.status;
        // While proposed, only the proposer changes what is proposed (the
        // records, reason and case), so the person who approves never chose
        // them (review of T-146b).
        if (
          before?.status === "proposed" &&
          before.proposedBy !== may.userId &&
          (JSON.stringify([...before.recordIds].sort()) !==
            JSON.stringify([...next.recordIds].sort()) ||
            before.reason !== next.reason ||
            before.reasonNote !== next.reasonNote)
        ) {
          return refusal(
            ["deaccession", "recordIds"],
            "proposer_only",
            "Only the one who proposed it changes its records, reason or case.",
          );
        }
        const deciding = from !== into;
        if (deciding && !(await mayAll(tx, org, may.access, next.recordIds, "records.publish"))) {
          return NOT_PERMITTED();
        }
        const refused = await checkRecords(tx, org, may.access, next);
        if (refused !== undefined) return refused;
        if (from === "proposed" && into === "approved") {
          const approval = next.approval;
          if (approval?.by !== may.userId) {
            return refusal(
              ["deaccession", "approval", "by"],
              "not_allowed",
              "An approval is recorded by the person saving it.",
            );
          }
          // A second person's approval is never the proposer's (D-339). The
          // proposer may record the board's decision, with the meeting's day
          // and minute reference (S-311, D-464; core requires both for a
          // board decision); the version then names them as proposer and
          // recorder. 0475 checks the same.
          if (next.proposedBy === may.userId && approval.kind !== "board") {
            return refusal(
              ["deaccession", "approval"],
              "second_person",
              "Someone other than the proposer approves it. The one who proposed it may only record the board's decision, with the meeting's date and minute.",
            );
          }
          const blocked = await checkBeforeDecision(tx, org, next, "approve", may.access);
          if (blocked !== undefined) return blocked;
        }
        if (into === "completed" && from === "approved") {
          const blocked = await checkBeforeDecision(tx, org, next, "complete");
          if (blocked !== undefined) return blocked;
        }
        const key = deaccessionNumberKey(next.number);
        const saved = isNew
          ? await insertDeaccession(tx, next, key, may.userId)
          : await updateDeaccession(tx, next, key, may.userId, expected);
        if (!saved.ok) {
          switch (saved.code) {
            case "duplicate_number":
              return refusal(
                ["deaccession", "number"],
                "duplicate_number",
                "Another deaccession has this number.",
              );
            case "in_another_deaccession":
              return refusal(
                ["deaccession", "recordIds"],
                "in_another_deaccession",
                "A record is already in another deaccession (proposed, approved or completed).",
              );
            case "missing_record":
              return UNKNOWN_RECORD(["deaccession"]);
            case "retry":
              return refusal(
                ["deaccession"],
                "retry",
                "Someone else was saving these records at the same moment. Try again.",
              );
            case "refused":
              return refusal(
                ["deaccession"],
                saved.constraint ?? "refused",
                "The database refused this step.",
              );
            default:
              return CONFLICT();
          }
        }
        // As the person may see it, as when it is read: proceeds they never
        // saw are kept with the rest, and not told in the reply (S-1780).
        const now = viewOf(await shown(tx, org, may.access, next), saved.value);
        return { ok: true, value: await full(tx, org, may.access, now) };
      });
    },

    deaccessionHistory(context, deaccessionId) {
      return run("deaccessionHistory", context, async (tx, who) => {
        const org = who.organizationId;
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        if (!isDeaccessionId(deaccessionId)) return UNKNOWN();
        const stored = await readDeaccession(tx, org, deaccessionId);
        const now = stored === undefined ? undefined : readStored(stored);
        if (now === undefined) return UNKNOWN();
        const versions: DeaccessionVersion[] = [];
        for (const v of await readDeaccessionHistory(tx, org, deaccessionId)) {
          const d = validateDeaccession(v.definition);
          if (!d.ok) continue;
          versions.push(
            Object.freeze({
              version: v.version,
              // As the person may see it (review of T-146a): brief, or without money.
              deaccession: await shown(tx, org, may.access, d.value),
              savedBy: v.savedBy,
              savedAt: v.savedAt,
            }),
          );
        }
        // Every record any version named must be visible, not only today's.
        const named = [...now.recordIds, ...versions.flatMap((v) => v.deaccession.recordIds)];
        if (!(await mayAll(tx, org, may.access, named, "records.view"))) return UNKNOWN();
        return { ok: true, value: Object.freeze(versions) };
      });
    },

    deaccessionReport(context, year) {
      return run("deaccessionReport", context, async (tx, who) => {
        const org = who.organizationId;
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        if (typeof year !== "number" || !Number.isInteger(year) || year < 1000 || year > 9999) {
          return refusal(["year"], "invalid_year", "Give the year as four digits.");
        }
        const prefix = `${String(year)}-`;
        const done = (await visible(tx, org, may.access))
          .filter((x) => x.deaccession.status === "completed")
          .filter((x) => x.deaccession.completedOn?.startsWith(prefix) === true)
          .sort((a, b) =>
            (a.deaccession.completedOn ?? "").localeCompare(b.deaccession.completedOn ?? ""),
          );
        const ids = done.flatMap((x) => x.deaccession.recordIds);
        const titles = await recordTitles(tx, org, ids);
        // Recipients named by their own record, where the person may view it (S-1782).
        const to = done.flatMap((x) => x.deaccession.disposal?.recipientId ?? []);
        await places.load(tx, org, to);
        const named = await recordTitles(tx, org, to);
        const recipientOf = async (d: Deaccession): Promise<string> => {
          const id = d.disposal?.recipientId;
          if (d.disposal?.recipient !== undefined || id === undefined) {
            return d.disposal?.recipient ?? "";
          }
          return (await mayAll(tx, org, may.access, [id], "records.view"))
            ? (named.get(id) ?? "")
            : "";
        };
        const columns = [
          { key: "number", label: "Number" },
          { key: "completedOn", label: "Completed" },
          { key: "records", label: "Records" },
          { key: "reason", label: "Reason" },
          { key: "method", label: "Method" },
          { key: "disposedOn", label: "Left on" },
          { key: "recipient", label: "Recipient" },
          { key: "approval", label: "Approval" },
          { key: "proceeds", label: "Proceeds" },
        ];
        const rows: string[][] = [];
        for (const x of done) {
          const d = await shown(tx, org, may.access, x.deaccession);
          const a = d.approval;
          rows.push([
            d.number,
            d.completedOn ?? "",
            d.recordIds.map((id) => titles.get(id) ?? id).join("; "),
            d.reason,
            d.disposal?.method ?? "",
            d.disposal?.disposedOn ?? "",
            await recipientOf(d),
            a === undefined
              ? ""
              : a.kind === "board"
                ? `Board, ${a.decidedOn}, ${a.minute}`
                : `Second person, ${a.approvedOn}`,
            d.disposal?.proceeds === undefined
              ? ""
              : `${d.disposal.proceeds} ${d.disposal.currency ?? ""}`.trim(),
          ]);
        }
        return {
          ok: true,
          value: Object.freeze({ columns, rows, total: rows.length, rowsCut: false }),
        };
      });
    },

    recordDeaccessions(context, recordId) {
      return run("recordDeaccessions", context, async (tx, who) => {
        const org = who.organizationId;
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!isRecordId(recordId)) return UNKNOWN_RECORD(["recordId"]);
        if (!(await mayAll(tx, org, may.access, [recordId], "records.view"))) {
          return UNKNOWN_RECORD(["recordId"]);
        }
        const out: DeaccessionView[] = [];
        for (const stored of await deaccessionsOfRecord(tx, org, recordId)) {
          const d = readStored(stored);
          if (d === undefined) continue;
          if (await mayAll(tx, org, may.access, d.recordIds, "records.view")) {
            out.push((await seen(tx, org, may.access, d, stored)).view);
          }
        }
        return { ok: true, value: Object.freeze(out) };
      });
    },
  };
}
