/**
 * The NAGPRA switch and mark through the service (T-171b1, D-602; D-503's
 * design; core: `@oculus/core/nagpra`; storage: migration 0595). Loaded on
 * first use, never at start-up.
 *
 * **Who.**
 * - The organization's switch: anyone in it reads whether the tools are
 *   on; only a system manager turns them on or off.
 * - A record's mark: *reading* it takes seeing the record and `nagpra.view`
 *   where it is (system managers hold everything); *setting, changing or
 *   taking it off* takes `nagpra.edit` there, and the tools turned on for
 *   the organization. Someone without `nagpra.view` is told only that they
 *   can't see it (`not_permitted`), never whether the record is marked.
 *
 * A marked record, and every scan of it, is never public (0595's
 * record_public_on_site), at once and whatever the switch says: turning the
 * tools off hides the tools, never a marked record. Every change is logged
 * with the mark as it was made.
 */
import { isRecordId, issue, type OrganizationId, type RecordId, type UserId } from "@oculus/core";
import {
  consentAllows,
  validateConsentWithdrawal,
  validateNagpraConsent,
  validateNagpraMark,
  type NagpraCategory,
  type NagpraConsentUse,
} from "@oculus/core/nagpra";
import { lockRecord, readRecordPlace, sql, type Queryable } from "@oculus/db";
import {
  MAX_NAGPRA_CONSENTS,
  countNagpraConsents,
  insertNagpraConsent,
  readNagpraConsents,
  withdrawNagpraConsent,
  readNagpraEnabled,
  readNagpraHistory,
  readNagpraMark,
  writeNagpraEnabled,
  writeNagpraMark,
  type StoredNagpraChange,
  type StoredNagpraConsent,
} from "@oculus/db/on-demand";
import { RecordAccess, noSuchRecord, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface NagpraSettingsView {
  readonly enabled: boolean;
  /** Whether the person may turn the tools on or off (system managers). */
  readonly canChange: boolean;
}

export interface NagpraMarkView {
  readonly recordId: RecordId;
  /** The mark, or null when the record has none. */
  readonly mark: {
    readonly category: NagpraCategory;
    readonly note: string;
    readonly handling: string;
    readonly setBy: string;
    readonly setAt: string;
  } | null;
  /** Whether the person may mark the record or change its mark (`nagpra.edit`, tools on). */
  readonly canChange: boolean;
}

/** A consent as staff see it (`nagpra.view`), with whether it allows each use today. */
export interface NagpraConsentView extends StoredNagpraConsent {
  /** The uses it allows on the organization's today: none once ended or withdrawn. */
  readonly inForce: readonly NagpraConsentUse[];
}

export interface NagpraConsentsView {
  readonly recordId: RecordId;
  /** Whether the record is marked: a record with no mark needs no consent. */
  readonly marked: boolean;
  /** The organization's today, `YYYY-MM-DD`, that `inForce` was worked out on. */
  readonly today: string;
  /** Newest given first. */
  readonly consents: readonly NagpraConsentView[];
  /** Whether the person may record or withdraw one (`nagpra.edit`, tools on). */
  readonly canChange: boolean;
}

export interface NagpraOperations {
  /** Whether the organization offers the NAGPRA tools. */
  nagpraSettings(context: unknown): Promise<ServiceResult<NagpraSettingsView>>;
  /** `{ enabled }`: turns them on or off (system managers). */
  setNagpraSettings(context: unknown, request: unknown): Promise<ServiceResult<NagpraSettingsView>>;
  /** A record's NAGPRA mark (`nagpra.view`). */
  nagpraMark(context: unknown, recordId: unknown): Promise<ServiceResult<NagpraMarkView>>;
  /**
   * `{ mark: { category, note?, handling? } }` marks the record or changes
   * its mark; `{ mark: null }` takes it off (`nagpra.edit`, tools on).
   */
  setNagpraMark(
    context: unknown,
    recordId: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraMarkView>>;
  /** The changes of a record's mark, newest first (`nagpra.view`). */
  nagpraHistory(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<readonly StoredNagpraChange[]>>;
  /**
   * A record's handling instructions (T-171b3, D-503: shown to anyone who
   * may see the record, so whoever handles it knows how): the text, or null
   * when it has no mark or the mark gives none. Nothing else of the mark.
   */
  nagpraHandling(
    context: unknown,
    recordId: unknown,
  ): Promise<
    ServiceResult<{
      readonly recordId: RecordId;
      readonly handling: string | null;
      /** Whether the person holds `nagpra.view` there (and may read the mark itself). */
      readonly canView: boolean;
    }>
  >;
  /** A record's consents (T-171b2, `nagpra.view`). */
  nagpraConsents(context: unknown, recordId: unknown): Promise<ServiceResult<NagpraConsentsView>>;
  /**
   * `{ consent: { parties, givenOn, uses, conditions?, endsOn? } }`: records
   * a consent for a marked record (`nagpra.edit`, tools on). Never changed
   * afterwards: withdraw it and record another.
   */
  recordNagpraConsent(
    context: unknown,
    recordId: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraConsentsView>>;
  /** `{ reason }`: withdraws one of the record's consents, once (`nagpra.edit`, tools on). */
  withdrawNagpraConsent(
    context: unknown,
    recordId: unknown,
    consentId: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraConsentsView>>;
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

/** The organization's today, `YYYY-MM-DD` (its time zone), as exhibitions and loans read it. */
export async function organizationToday(tx: Queryable, org: OrganizationId): Promise<string> {
  const [row] = await tx.rows<{ today: string | null }>(
    sql`SELECT public.organization_local_day(${org}::uuid) AS today`,
  );
  return row?.today ?? new Date().toISOString().slice(0, 10);
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal =>
  refusal([], "not_permitted", "You don't have permission to do this.");
const NAGPRA_OFF = (): ServiceRefusal =>
  refusal(
    [],
    "nagpra_off",
    "The NAGPRA tools are turned off for this organization: a system manager turns them on.",
  );

export function nagpraOperations(run: Runner): NagpraOperations {
  async function recordFor(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    recordId: unknown,
    mode: "read" | "write",
    seeingOnly = false,
  ): Promise<
    | { ok: true; recordId: RecordId; userId: UserId; edits: boolean; views: boolean }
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
    // Someone who can't see the record is told there is no such record.
    const seen = await checker.onRecord(position, []);
    if (seen) return seen;
    const views = (await checker.onRecord(position, ["nagpra.view"])) === undefined;
    if (seeingOnly) return { ok: true, recordId, userId: access.userId, edits: false, views };
    if (!views) return NOT_PERMITTED();
    const edits = (await checker.onRecord(position, ["nagpra.edit"])) === undefined;
    return { ok: true, recordId, userId: access.userId, edits, views };
  }

  async function view(
    tx: Queryable,
    organizationId: OrganizationId,
    found: { recordId: RecordId; edits: boolean },
  ): Promise<NagpraMarkView> {
    const stored = await readNagpraMark(tx, organizationId, found.recordId);
    const enabled = await readNagpraEnabled(tx, organizationId);
    return Object.freeze({
      recordId: found.recordId,
      mark:
        stored === undefined
          ? null
          : Object.freeze({
              category: stored.category as NagpraCategory,
              note: stored.note,
              handling: stored.handling,
              setBy: stored.setBy,
              setAt: stored.setAt,
            }),
      canChange: found.edits && enabled,
    });
  }

  async function consentsView(
    tx: Queryable,
    organizationId: OrganizationId,
    found: { recordId: RecordId; edits: boolean },
  ): Promise<NagpraConsentsView> {
    const today = await organizationToday(tx, organizationId);
    const stored = await readNagpraConsents(tx, organizationId, found.recordId);
    const marked = (await readNagpraMark(tx, organizationId, found.recordId)) !== undefined;
    const enabled = await readNagpraEnabled(tx, organizationId);
    return Object.freeze({
      recordId: found.recordId,
      marked,
      today,
      consents: Object.freeze(
        stored.map((c) =>
          Object.freeze({
            ...c,
            inForce: Object.freeze(
              (c.uses as NagpraConsentUse[]).filter((u) => consentAllows(c, u, today)),
            ),
          }),
        ),
      ),
      canChange: found.edits && enabled,
    });
  }

  /** The record for a consent change: `nagpra.edit` there and the tools on. */
  async function forChange(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    recordId: unknown,
  ): Promise<{ ok: true; recordId: RecordId; userId: UserId; edits: boolean } | ServiceRefusal> {
    const found = await recordFor(tx, who, recordId, "write");
    if (!found.ok) return found;
    if (!found.edits) return NOT_PERMITTED();
    if (!(await readNagpraEnabled(tx, who.organizationId))) return NAGPRA_OFF();
    return found;
  }

  return {
    nagpraSettings(context) {
      return run("nagpraSettings", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        return {
          ok: true,
          value: Object.freeze({
            enabled: await readNagpraEnabled(tx, who.organizationId),
            canChange: access.value.systemManager,
          }),
        };
      });
    },

    setNagpraSettings(context, request) {
      return run("setNagpraSettings", context, async (tx, who) => {
        const enabled = own(request, "enabled");
        if (!hasOnly(request, ["enabled"]) || typeof enabled !== "boolean") {
          return refusal(["request"], "invalid_request", "Give { enabled: true } or false.");
        }
        const access = await readAccess(tx, who.organizationId, who.actor, { lock: true });
        if (!access.ok) return access;
        if (!access.value.systemManager) return NOT_PERMITTED();
        await writeNagpraEnabled(tx, who.organizationId, enabled, access.userId);
        return { ok: true, value: Object.freeze({ enabled, canChange: true }) };
      });
    },

    nagpraMark(context, recordId) {
      return run("nagpraMark", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "read");
        if (!found.ok) return found;
        return { ok: true, value: await view(tx, who.organizationId, found) };
      });
    },

    setNagpraMark(context, recordId, request) {
      return run("setNagpraMark", context, async (tx, who) => {
        const given = own(request, "mark");
        if (!hasOnly(request, ["mark"]) || given === undefined) {
          return refusal(
            ["request"],
            "invalid_request",
            "Give { mark: { category, note?, handling? } }, or { mark: null } to take it off.",
          );
        }
        let mark: { category: string; note: string; handling: string } | null = null;
        if (given !== null) {
          const checked = validateNagpraMark(given);
          if (!checked.ok) {
            return {
              ok: false,
              issues: checked.issues.map((i) => ({ ...i, path: ["mark", ...i.path] })),
            };
          }
          mark = checked.value;
        }
        const found = await recordFor(tx, who, recordId, "write");
        if (!found.ok) return found;
        if (!found.edits) return NOT_PERMITTED();
        if (!(await readNagpraEnabled(tx, who.organizationId))) return NAGPRA_OFF();
        await writeNagpraMark(tx, who.organizationId, found.recordId, mark, found.userId);
        return { ok: true, value: await view(tx, who.organizationId, found) };
      });
    },

    nagpraHistory(context, recordId) {
      return run("nagpraHistory", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "read");
        if (!found.ok) return found;
        return {
          ok: true,
          value: await readNagpraHistory(tx, who.organizationId, found.recordId),
        };
      });
    },

    nagpraHandling(context, recordId) {
      return run("nagpraHandling", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "read", true);
        if (!found.ok) return found;
        let mark = await readNagpraMark(tx, who.organizationId, found.recordId);
        if (mark === undefined || mark.handling === "") {
          // A scan is handled as the record it shows (0595's record_nagpra_hides),
          // even when it has a mark of its own that says nothing about handling.
          const place = await readRecordPlace(tx, who.organizationId, found.recordId);
          if (place?.kind === "digital_asset" && place.represents != null) {
            mark = await readNagpraMark(tx, who.organizationId, place.represents);
          }
        }
        const handling = mark === undefined || mark.handling === "" ? null : mark.handling;
        return {
          ok: true,
          value: Object.freeze({ recordId: found.recordId, handling, canView: found.views }),
        };
      });
    },

    nagpraConsents(context, recordId) {
      return run("nagpraConsents", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "read");
        if (!found.ok) return found;
        return { ok: true, value: await consentsView(tx, who.organizationId, found) };
      });
    },

    recordNagpraConsent(context, recordId, request) {
      return run("recordNagpraConsent", context, async (tx, who) => {
        const given = own(request, "consent");
        if (!hasOnly(request, ["consent"]) || given === undefined) {
          return refusal(
            ["request"],
            "invalid_request",
            "Give { consent: { parties, givenOn, uses, conditions?, endsOn? } }.",
          );
        }
        const checked = validateNagpraConsent(given);
        if (!checked.ok) {
          return {
            ok: false,
            issues: checked.issues.map((i) => ({ ...i, path: ["consent", ...i.path] })),
          };
        }
        const found = await forChange(tx, who, recordId);
        if (!found.ok) return found;
        // A consent is recorded once given: never on a day still to come.
        if (checked.value.givenOn > (await organizationToday(tx, who.organizationId))) {
          return refusal(
            ["consent", "givenOn"],
            "given_later",
            "Record a consent once it is given: the day it was given hasn't come yet.",
          );
        }
        if ((await readNagpraMark(tx, who.organizationId, found.recordId)) === undefined) {
          return refusal(
            [],
            "not_marked",
            "This record isn't marked possibly NAGPRA-related, so it needs no consent.",
          );
        }
        if (
          (await countNagpraConsents(tx, who.organizationId, found.recordId)) >= MAX_NAGPRA_CONSENTS
        ) {
          return refusal(
            [],
            "too_many",
            `A record keeps at most ${String(MAX_NAGPRA_CONSENTS)} consents.`,
          );
        }
        await insertNagpraConsent(
          tx,
          who.organizationId,
          found.recordId,
          checked.value,
          found.userId,
        );
        return { ok: true, value: await consentsView(tx, who.organizationId, found) };
      });
    },

    withdrawNagpraConsent(context, recordId, consentId, request) {
      return run("withdrawNagpraConsent", context, async (tx, who) => {
        if (typeof consentId !== "string" || !UUID_V4.test(consentId)) {
          return refusal(
            ["consentId"],
            "invalid_id",
            "A consent ID is a lowercase version 4 UUID.",
          );
        }
        const checked = validateConsentWithdrawal(request);
        if (!checked.ok) return checked;
        const found = await forChange(tx, who, recordId);
        if (!found.ok) return found;
        const done = await withdrawNagpraConsent(
          tx,
          who.organizationId,
          found.recordId,
          consentId,
          checked.value.reason,
          found.userId,
        );
        if (!done) {
          return refusal(
            ["consentId"],
            "unknown_consent",
            "This record has no such consent in force: it may have been withdrawn already.",
          );
        }
        return { ok: true, value: await consentsView(tx, who.organizationId, found) };
      });
    },
  };
}
