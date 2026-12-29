/**
 * NAGPRA summaries and inventories through the service (T-171c1, D-607;
 * core: `@oculus/core/nagpra`; storage: migration 0619). Loaded on first
 * use, never at start-up. Not legal advice: Oculus keeps the records and
 * works out the deadlines the rule gives; the museum's staff and the
 * consulting parties decide what the law requires of it.
 *
 * **What.** A summary (43 CFR 10.9) or an inventory (10.10) of one site's
 * holdings: its fields, what started the clock and when, its deadline
 * (worked out from those, moved past weekends and Federal holidays; staff
 * may set another), the day it was completed (for an inventory, the notice
 * of inventory completion is due 6 months later), its entries (marked
 * records only, of the categories its kind covers, each with its counts
 * and, in an inventory, its determination) and its extensions (asked for
 * before the deadline with the parties who agreed in writing, a plan and
 * funding; granted with a new deadline or denied, once). Every change is
 * logged. Never deleted.
 *
 * **Who.** Seeing a site's summaries and inventories takes `nagpra.view` and
 * `records.view` for its whole catalog (system managers hold everything);
 * changing them also `nagpra.edit` for the whole catalog, and the tools
 * turned on. Someone who can't see one is told there is no such document.
 * Nothing here is ever public: every record listed is marked (0595).
 */
import {
  holdsForWholeCatalog,
  isRecordId,
  isSiteId,
  issue,
  type Access,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  MAX_NAGPRA_DOCUMENT_ITEMS,
  NAGPRA_DOCUMENT_CATEGORIES,
  NAGPRA_DOCUMENT_KINDS,
  isConsentDay,
  isNagpraPartyKind,
  nagpraDeadlineDay,
  nagpraDueDay,
  nagpraResponseDue,
  validateNagpraConsultation,
  nagpraReminder,
  validateNagpraDocument,
  validateNagpraDocumentItem,
  validateNagpraExtension,
  type NagpraCategory,
  type NagpraConsultationInput,
  type NagpraDocumentKind,
  type NagpraReminder,
  type NagpraSituation,
} from "@oculus/core/nagpra";
import { nagpraNoticeDue } from "@oculus/core/nagpra-requests";
import { lockRecord, sql, type Queryable } from "@oculus/db";
import {
  MAX_NAGPRA_CONSULTATIONS,
  MAX_NAGPRA_EXTENSIONS,
  MAX_NAGPRA_PARTIES,
  deleteNagpraParty,
  insertNagpraConsultation,
  readNagpraConsultation,
  readNagpraConsultations,
  readNagpraConsultationFiles,
  readNagpraParties,
  saveNagpraParty,
  updateNagpraConsultation,
  type NagpraConsultationFields,
  type NagpraConsultationFile,
  type StoredNagpraConsultation,
  type StoredNagpraParty,
  decideNagpraExtension,
  deleteNagpraDocumentItem,
  insertNagpraDocument,
  insertNagpraExtension,
  listNagpraDocuments,
  logNagpraDocumentEvent,
  readNagpraDocument,
  readNagpraDocumentEvents,
  readNagpraDocumentItem,
  readNagpraDocumentItems,
  readNagpraEnabled,
  readNagpraExtensions,
  readNagpraMark,
  readNagpraRequests,
  saveNagpraDocumentItem,
  touchNagpraDocument,
  updateNagpraDocument,
  type NagpraDocumentFields,
  type StoredNagpraDocument,
  type StoredNagpraDocumentEvent,
  type StoredNagpraDocumentItem,
  type StoredNagpraExtension,
} from "@oculus/db/on-demand";
import { readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import { organizationToday } from "./nagpra.js";
import {
  requestViews,
  requestsSummary,
  standingSteps,
  type NagpraRequestView,
  type NagpraRequestsSummary,
} from "./nagpra-request-views.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A summary or inventory as listed. */
export interface NagpraDocumentSummary extends StoredNagpraDocument, NagpraRequestsSummary {
  /** The deadline core works out from the situation (shown when staff set another). */
  readonly workedOutDue: string;
  /** Not completed and its deadline has passed (on the organization's today). */
  readonly overdue: boolean;
  /** When an inventory's notice of inventory completion is due (6 months after completion, 14 days after a return: 10.10(e)); null once sent. */
  readonly noticeDue: string | null;
  /** The reminder ahead of its deadline on the organization's day (T-171c2): none once completed. */
  readonly reminder: NagpraReminder | null;
  /** The reminder ahead of the notice of inventory completion's deadline, or null. */
  readonly noticeReminder: NagpraReminder | null;
}

export interface NagpraDocumentView extends NagpraDocumentSummary {
  readonly today: string;
  readonly entries: readonly StoredNagpraDocumentItem[];
  readonly totals: { readonly individuals: number; readonly objects: number };
  readonly extensions: readonly StoredNagpraExtension[];
  /** Its consulting parties (T-171d1), by name. */
  readonly parties: readonly StoredNagpraParty[];
  /** Its record of consultation (T-171d1), newest first. */
  readonly consultations: readonly NagpraConsultationView[];
  /** Its repatriation requests (T-171e), oldest first. */
  readonly requests: readonly NagpraRequestView[];
  /** Whether the person may change it (`nagpra.edit` for the site's whole catalog, tools on). */
  readonly canChange: boolean;
}

/** A consultation as shown: whether its answer is overdue on the organization's day. */
export interface NagpraConsultationView extends StoredNagpraConsultation {
  /** Still pending and its answer's due day has passed. */
  readonly responseOverdue: boolean;
  /** Its letters and other files (T-171d2), oldest first. */
  readonly files: readonly NagpraConsultationFile[];
}

export interface NagpraDocumentListView {
  readonly today: string;
  readonly documents: readonly NagpraDocumentSummary[];
  /** The sites where the person may start one. */
  readonly canCreateOn: readonly SiteId[];
}

export interface NagpraDocumentOperations {
  /** The summaries and inventories of the sites the person may see them on, soonest deadline first. */
  listNagpraDocuments(context: unknown): Promise<ServiceResult<NagpraDocumentListView>>;
  /** One with its entries and extensions. */
  readNagpraDocument(context: unknown, id: unknown): Promise<ServiceResult<NagpraDocumentView>>;
  /**
   * `{ siteId, kind: "summary" | "inventory", document: { title, situation,
   * situationOn?, description?, location?, acquisition?, hazards?, other? },
   * dueOn? }`: starts one; its deadline is worked out unless `dueOn` is given.
   */
  createNagpraDocument(
    context: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraDocumentView>>;
  /**
   * `{ expectedVersion, document: {…}, dueOn?, completedOn? }`: `dueOn` a day
   * sets the deadline by hand, null works it out again, left out keeps it
   * (worked out again from a changed situation when it was worked out);
   * `completedOn` a day (no later than today) or null.
   */
  updateNagpraDocument(
    context: unknown,
    id: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraDocumentView>>;
  /** `{ item: { individuals?, objects?, determination?, note? } }`: adds a marked record, or changes its entry. */
  saveNagpraDocumentItem(
    context: unknown,
    id: unknown,
    recordId: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraDocumentView>>;
  /** Takes a record's entry off. */
  removeNagpraDocumentItem(
    context: unknown,
    id: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<NagpraDocumentView>>;
  /** `{ extension: { requestedOn, agreedBy, plan, funding? } }`: records an extension asked for. */
  requestNagpraExtension(
    context: unknown,
    id: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraDocumentView>>;
  /** `{ outcome: "granted" | "denied", decidedOn, newDueOn? }`: decides one, once. */
  decideNagpraExtension(
    context: unknown,
    id: unknown,
    extensionId: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraDocumentView>>;
  /**
   * `{ kind }` (indian_tribe, native_hawaiian_organization or
   * lineal_descendant): names an agent authority record of the document's
   * site (or of no site) a consulting party, or changes its kind (T-171d1).
   */
  saveNagpraParty(
    context: unknown,
    id: unknown,
    recordId: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraDocumentView>>;
  /** Takes a consulting party off, unless a consultation names it. */
  removeNagpraParty(
    context: unknown,
    id: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<NagpraDocumentView>>;
  /**
   * `{ consultation: { heldOn, method, subject, parties, present?, proof?,
   * receivedOn?, responseDays?, outcome?, notes? } }`: records a
   * consultation; an answer's due day is counted from `heldOn` (10.1(f)).
   */
  recordNagpraConsultation(
    context: unknown,
    id: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraDocumentView>>;
  /** `{ expectedVersion, consultation: {…} }`: changes one (never deleted). */
  updateNagpraConsultation(
    context: unknown,
    id: unknown,
    consultationId: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraDocumentView>>;
  /** Its changes, newest first. */
  nagpraDocumentHistory(
    context: unknown,
    id: unknown,
  ): Promise<ServiceResult<readonly StoredNagpraDocumentEvent[]>>;
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

export function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NO_DOCUMENT = (): ServiceRefusal =>
  refusal(["id"], "unknown_document", "There is no such summary or inventory.");
const NOT_PERMITTED = (): ServiceRefusal =>
  refusal([], "not_permitted", "You don't have permission to do this.");
const NAGPRA_OFF = (): ServiceRefusal =>
  refusal(
    [],
    "nagpra_off",
    "The NAGPRA tools are turned off for this organization: a system manager turns them on.",
  );
const CLOCK_LATER = (): ServiceRefusal =>
  refusal(
    ["document", "situationOn"],
    "clock_later",
    "The day the clock started is no later than today.",
  );
export const STALE = (): ServiceRefusal =>
  refusal(
    ["expectedVersion"],
    "version_conflict",
    "Someone else changed it since you opened it: open it again.",
  );

function mayView(access: Access, site: SiteId): boolean {
  return (
    access.systemManager ||
    (holdsForWholeCatalog(access, "nagpra.view", site) &&
      holdsForWholeCatalog(access, "records.view", site))
  );
}

function mayEdit(access: Access, site: SiteId): boolean {
  return (
    mayView(access, site) &&
    (access.systemManager || holdsForWholeCatalog(access, "nagpra.edit", site))
  );
}

export function prefixed(issues: ServiceRefusal["issues"], key: string): ServiceRefusal {
  return { ok: false, issues: issues.map((i) => ({ ...i, path: [key, ...i.path] })) };
}

function workedOut(doc: {
  readonly kind: NagpraDocumentKind;
  readonly situation: string;
  readonly situationOn: string | null;
}): string {
  return nagpraDueDay(doc.kind, doc.situation as NagpraSituation, doc.situationOn);
}

function summaryOf(
  doc: StoredNagpraDocument,
  today: string,
  requests: readonly NagpraRequestView[],
): NagpraDocumentSummary {
  const noticeDue =
    doc.kind === "inventory"
      ? nagpraNoticeDue(doc.completedOn, {
          submittedOn: doc.noticeSubmittedOn,
          returnedOn: doc.noticeReturnedOn,
          publishedOn: doc.noticePublishedOn,
        })
      : null;
  return Object.freeze({
    ...doc,
    workedOutDue: workedOut(doc),
    overdue: doc.completedOn === null && doc.dueOn < today,
    noticeDue,
    reminder: nagpraReminder(doc.dueOn, today, doc.completedOn !== null),
    noticeReminder: noticeDue === null ? null : nagpraReminder(noticeDue, today),
    ...requestsSummary(requests, today),
  });
}

/** The document if the person may see it (and, for `write`, change it), locked for a change. */
export async function found(
  tx: Queryable,
  who: { organizationId: OrganizationId; actor: string },
  id: unknown,
  mode: "read" | "write",
): Promise<
  | {
      ok: true;
      doc: StoredNagpraDocument;
      userId: UserId;
      edits: boolean;
      enabled: boolean;
    }
  | ServiceRefusal
> {
  if (typeof id !== "string" || !UUID_V4.test(id)) {
    return refusal(["id"], "invalid_id", "A document ID is a lowercase version 4 UUID.");
  }
  const access = await readAccess(tx, who.organizationId, who.actor, { lock: true });
  if (!access.ok) return access;
  const seen = await readNagpraDocument(tx, who.organizationId, id);
  if (seen === undefined || !mayView(access.value, seen.siteId)) return NO_DOCUMENT();
  // Locked only once it is known to be theirs to see; read again under the lock.
  const doc =
    mode === "write" ? await readNagpraDocument(tx, who.organizationId, id, { lock: true }) : seen;
  if (doc === undefined) return NO_DOCUMENT();
  const enabled = await readNagpraEnabled(tx, who.organizationId);
  const edits = mayEdit(access.value, doc.siteId);
  if (mode === "write") {
    if (!edits) return NOT_PERMITTED();
    if (!enabled) return NAGPRA_OFF();
  }
  return { ok: true, doc, userId: access.userId, edits, enabled };
}

/**
 * A consultation of a document the person may see (for `write`, change, with
 * the tools on; the document locked), for its letters and files (T-171d2):
 * someone who can't see the document is told there is no such document.
 */
export async function reachNagpraConsultation(
  tx: Queryable,
  who: { organizationId: OrganizationId; actor: string },
  id: unknown,
  consultationId: unknown,
  mode: "read" | "write",
): Promise<
  | { ok: true; doc: StoredNagpraDocument; consultation: StoredNagpraConsultation; userId: UserId }
  | ServiceRefusal
> {
  const got = await found(tx, who, id, mode);
  if (!got.ok) return got;
  const consultation =
    typeof consultationId === "string" && UUID_V4.test(consultationId)
      ? await readNagpraConsultation(tx, who.organizationId, got.doc.id, consultationId)
      : undefined;
  if (consultation === undefined) {
    return refusal(["consultationId"], "unknown_consultation", "There is no such consultation.");
  }
  return { ok: true, doc: got.doc, consultation, userId: got.userId };
}

/** A summary or inventory with everything kept with it, as staff see it. */
export async function nagpraDocumentView(
  tx: Queryable,
  org: OrganizationId,
  doc: StoredNagpraDocument,
  canChange: boolean,
): Promise<NagpraDocumentView> {
  const today = await organizationToday(tx, org);
  const entries = await readNagpraDocumentItems(tx, org, doc.id);
  const extensions = await readNagpraExtensions(tx, org, doc.id);
  const parties = await readNagpraParties(tx, org, doc.id);
  const stored = await readNagpraConsultations(tx, org, doc.id);
  const files = await readNagpraConsultationFiles(
    tx,
    org,
    stored.map((c) => c.id),
  );
  const consultations = stored.map((c) =>
    Object.freeze({
      ...c,
      files: Object.freeze(files.get(c.id) ?? []),
      responseOverdue:
        c.outcome === "pending" && c.responseDueOn !== null && c.responseDueOn < today,
    }),
  );
  const requests = requestViews(await readNagpraRequests(tx, org, [doc.siteId]), doc.id, today);
  let individuals = 0;
  let objects = 0;
  for (const e of entries) {
    individuals += e.individuals ?? 0;
    objects += e.objects;
  }
  return Object.freeze({
    ...summaryOf(doc, today, requests),
    today,
    entries,
    totals: Object.freeze({ individuals, objects }),
    extensions,
    parties,
    consultations: Object.freeze(consultations),
    requests,
    canChange,
  });
}

/** Whether any of the document's requests is as `test` says. */
async function requested(
  tx: Queryable,
  org: OrganizationId,
  doc: StoredNagpraDocument,
  test: (request: {
    readonly records: readonly string[];
    readonly parties: readonly string[];
  }) => boolean,
): Promise<boolean> {
  return (await readNagpraRequests(tx, org, [doc.siteId])).some(
    (q) => q.documentId === doc.id && test(q),
  );
}

export function nagpraDocumentOperations(run: Runner): NagpraDocumentOperations {
  /** A checked consultation's stored fields: its parties the document's own, no day to come, its answer's due day counted. */
  async function consultationFields(
    tx: Queryable,
    org: OrganizationId,
    doc: StoredNagpraDocument,
    c: NagpraConsultationInput,
  ): Promise<{ ok: true; value: NagpraConsultationFields } | ServiceRefusal> {
    const today = await organizationToday(tx, org);
    if (c.heldOn > today) {
      return refusal(
        ["consultation", "heldOn"],
        "held_later",
        "Record a consultation once it has been sent or held.",
      );
    }
    if (c.receivedOn !== null && c.receivedOn > today) {
      return refusal(
        ["consultation", "receivedOn"],
        "received_later",
        "Record the day it was received once it has come.",
      );
    }
    const parties = new Set(
      (await readNagpraParties(tx, org, doc.id)).map((p) => p.recordId as string),
    );
    const stranger = c.parties.findIndex((p) => !parties.has(p));
    if (stranger >= 0) {
      return refusal(
        ["consultation", "parties", stranger],
        "not_a_party",
        "Add them as a consulting party first.",
      );
    }
    return {
      ok: true,
      value: Object.freeze({
        ...c,
        responseDueOn: c.responseDays === null ? null : nagpraResponseDue(c.heldOn, c.responseDays),
      }),
    };
  }

  function expected(request: unknown, doc: StoredNagpraDocument): ServiceRefusal | undefined {
    const v = own(request, "expectedVersion");
    if (v === undefined) return undefined;
    if (typeof v !== "number" || !Number.isInteger(v)) {
      return refusal(["expectedVersion"], "invalid_version", "The version is a whole number.");
    }
    return v === doc.version ? undefined : STALE();
  }

  /** The record for an entry: in the document's site, marked, of a category its kind covers. */
  async function entryRecord(
    tx: Queryable,
    org: OrganizationId,
    doc: StoredNagpraDocument,
    recordId: unknown,
  ): Promise<{ ok: true; recordId: RecordId } | ServiceRefusal> {
    if (!isRecordId(recordId)) {
      return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
    }
    if ((await lockRecord(tx, org, recordId, "share")) === undefined) {
      return refusal(["recordId"], "unknown_record", "There is no such record.");
    }
    const [place] = await tx.rows<{ site_id: string | null }>(sql`
      SELECT site_id::text AS site_id FROM public.records
      WHERE organization_id = ${org}::uuid AND id = ${recordId}::uuid`);
    // Another site's record answers as a missing one: its site may be out of sight.
    if (place?.site_id !== doc.siteId) {
      return refusal(["recordId"], "unknown_record", "There is no such record in this site.");
    }
    const mark = await readNagpraMark(tx, org, recordId);
    if (mark === undefined) {
      return refusal(
        ["recordId"],
        "not_marked",
        "Mark the record possibly NAGPRA-related first: only marked records are listed.",
      );
    }
    const kind = doc.kind;
    if (!NAGPRA_DOCUMENT_CATEGORIES[kind].includes(mark.category as NagpraCategory)) {
      return refusal(
        ["recordId"],
        "wrong_category",
        kind === "inventory"
          ? "An inventory lists human remains and associated funerary objects (or undetermined)."
          : "A summary lists unassociated funerary objects, sacred objects and objects of cultural patrimony (or undetermined).",
      );
    }
    return { ok: true, recordId };
  }

  return {
    listNagpraDocuments(context) {
      return run("listNagpraDocuments", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const rows = await tx.rows<{ id: string }>(sql`
          SELECT id::text AS id FROM public.sites
          WHERE organization_id = ${who.organizationId}::uuid ORDER BY id`);
        const all = rows.map((r) => r.id as SiteId);
        const seen = access.value.systemManager
          ? "all"
          : all.filter((site) => mayView(access.value, site));
        const today = await organizationToday(tx, who.organizationId);
        const docs = await listNagpraDocuments(tx, who.organizationId, seen);
        const enabled = await readNagpraEnabled(tx, who.organizationId);
        const requests = await readNagpraRequests(tx, who.organizationId, seen);
        return {
          ok: true,
          value: Object.freeze({
            today,
            documents: Object.freeze(
              docs.map((d) => summaryOf(d, today, requestViews(requests, d.id, today))),
            ),
            canCreateOn: Object.freeze(
              enabled ? all.filter((site) => mayEdit(access.value, site)) : [],
            ),
          }),
        };
      });
    },

    readNagpraDocument(context, id) {
      return run("readNagpraDocument", context, async (tx, who) => {
        const got = await found(tx, who, id, "read");
        if (!got.ok) return got;
        return {
          ok: true,
          value: await nagpraDocumentView(
            tx,
            who.organizationId,
            got.doc,
            got.edits && got.enabled,
          ),
        };
      });
    },

    createNagpraDocument(context, request) {
      return run("createNagpraDocument", context, async (tx, who) => {
        if (!hasOnly(request, ["siteId", "kind", "document", "dueOn"])) {
          return refusal(
            ["request"],
            "invalid_request",
            "Give { siteId, kind, document, dueOn? }.",
          );
        }
        const kind = own(request, "kind");
        if (
          typeof kind !== "string" ||
          !(NAGPRA_DOCUMENT_KINDS as readonly string[]).includes(kind)
        ) {
          return refusal(["kind"], "invalid_kind", "The kind is summary or inventory.");
        }
        const checked = validateNagpraDocument(
          kind as NagpraDocumentKind,
          own(request, "document"),
        );
        if (!checked.ok) return prefixed(checked.issues, "document");
        const dueOn = own(request, "dueOn");
        if (dueOn !== undefined && dueOn !== null && !isConsentDay(dueOn)) {
          return refusal(["dueOn"], "invalid_day", "The deadline, as YYYY-MM-DD.");
        }
        const siteId = own(request, "siteId");
        if (!isSiteId(siteId)) {
          return refusal(["siteId"], "invalid_id", "A site ID is a lowercase version 4 UUID.");
        }
        const access = await readAccess(tx, who.organizationId, who.actor, { lock: true });
        if (!access.ok) return access;
        const [site] = await tx.rows(sql`
          SELECT 1 FROM public.sites
          WHERE organization_id = ${who.organizationId}::uuid AND id = ${siteId}::uuid`);
        if (site === undefined || !mayView(access.value, siteId)) {
          return refusal(["siteId"], "unknown_site", "There is no such site.");
        }
        if (!mayEdit(access.value, siteId)) return NOT_PERMITTED();
        if (!(await readNagpraEnabled(tx, who.organizationId))) return NAGPRA_OFF();
        const doc = checked.value;
        if (
          doc.situationOn !== null &&
          doc.situationOn > (await organizationToday(tx, who.organizationId))
        ) {
          return CLOCK_LATER();
        }
        const fields: NagpraDocumentFields = {
          ...doc,
          dueOn:
            typeof dueOn === "string"
              ? dueOn
              : workedOut({ kind: kind as NagpraDocumentKind, ...doc }),
          dueSource: typeof dueOn === "string" ? "staff" : "worked_out",
          completedOn: null,
        };
        const id = await insertNagpraDocument(
          tx,
          who.organizationId,
          siteId,
          kind as NagpraDocumentKind,
          fields,
          access.userId,
        );
        await logNagpraDocumentEvent(
          tx,
          who.organizationId,
          id,
          "created",
          { kind, title: fields.title, dueOn: fields.dueOn, dueSource: fields.dueSource },
          access.userId,
        );
        const stored = await readNagpraDocument(tx, who.organizationId, id);
        if (stored === undefined) return NO_DOCUMENT();
        return { ok: true, value: await nagpraDocumentView(tx, who.organizationId, stored, true) };
      });
    },

    updateNagpraDocument(context, id, request) {
      return run("updateNagpraDocument", context, async (tx, who) => {
        if (!hasOnly(request, ["expectedVersion", "document", "dueOn", "completedOn"])) {
          return refusal(
            ["request"],
            "invalid_request",
            "Give { expectedVersion, document, dueOn?, completedOn? }.",
          );
        }
        const dueOn = own(request, "dueOn");
        if (dueOn !== undefined && dueOn !== null && !isConsentDay(dueOn)) {
          return refusal(["dueOn"], "invalid_day", "The deadline, as YYYY-MM-DD, or null.");
        }
        const completedOn = own(request, "completedOn");
        if (completedOn !== undefined && completedOn !== null && !isConsentDay(completedOn)) {
          return refusal(
            ["completedOn"],
            "invalid_day",
            "The day it was completed, as YYYY-MM-DD, or null.",
          );
        }
        const got = await found(tx, who, id, "write");
        if (!got.ok) return got;
        const stale = expected(request, got.doc);
        if (stale) return stale;
        if (own(request, "expectedVersion") === undefined) {
          return refusal(["expectedVersion"], "invalid_version", "Give the version you opened.");
        }
        const checked = validateNagpraDocument(got.doc.kind, own(request, "document"));
        if (!checked.ok) return prefixed(checked.issues, "document");
        const today = await organizationToday(tx, who.organizationId);
        if (typeof completedOn === "string" && completedOn > today) {
          return refusal(
            ["completedOn"],
            "completed_later",
            "Record the day it was completed once it has come.",
          );
        }
        const doc = checked.value;
        if (doc.situationOn !== null && doc.situationOn > today) return CLOCK_LATER();
        // A request that came before a summary's deadline is dated that day
        // (10.9(d)(1)), so its steps' last days count from it (S-1763).
        if (got.doc.kind === "summary") {
          const was = nagpraDeadlineDay(
            "summary",
            got.doc.situation as NagpraSituation,
            got.doc.situationOn,
          );
          const now = nagpraDeadlineDay("summary", doc.situation, doc.situationOn);
          const dated = (day: string, receivedOn: string) => (day > receivedOn ? day : receivedOn);
          if (
            was !== now &&
            (await readNagpraRequests(tx, who.organizationId, [got.doc.siteId])).some(
              (q) =>
                q.documentId === got.doc.id &&
                standingSteps(q).length > 0 &&
                dated(was, q.receivedOn) !== dated(now, q.receivedOn),
            )
          ) {
            return refusal(
              ["document", "situationOn"],
              "clock_in_use",
              "A request's steps count from this summary's deadline: take them back first.",
            );
          }
        }
        const recomputed = workedOut({ kind: got.doc.kind, ...doc });
        let due: { dueOn: string; dueSource: NagpraDocumentFields["dueSource"] };
        if (typeof dueOn === "string") due = { dueOn, dueSource: "staff" };
        else if (dueOn === null) due = { dueOn: recomputed, dueSource: "worked_out" };
        else if (got.doc.dueSource === "worked_out") {
          due = { dueOn: recomputed, dueSource: "worked_out" };
        } else due = { dueOn: got.doc.dueOn, dueSource: got.doc.dueSource };
        const fields: NagpraDocumentFields = {
          ...doc,
          ...due,
          completedOn: completedOn === undefined ? got.doc.completedOn : completedOn,
        };
        // The notice of inventory completion comes after the inventory (10.10(e), T-171e).
        if (
          got.doc.noticeSubmittedOn !== null &&
          (fields.completedOn === null || fields.completedOn > got.doc.noticeSubmittedOn)
        ) {
          return refusal(
            ["completedOn"],
            "notice_submitted",
            `Its notice of inventory completion was submitted on ${got.doc.noticeSubmittedOn}: it was completed by then.`,
          );
        }
        const changed: Record<string, unknown> = {};
        for (const key of Object.keys(fields) as (keyof NagpraDocumentFields)[]) {
          if (fields[key] !== got.doc[key]) changed[key] = fields[key];
        }
        if (Object.keys(changed).length > 0) {
          await updateNagpraDocument(tx, who.organizationId, got.doc.id, fields, got.userId);
          // Long texts are logged as changed, not copied (they can name people).
          for (const key of ["description", "location", "acquisition", "hazards", "other"]) {
            if (key in changed) changed[key] = true;
          }
          await logNagpraDocumentEvent(
            tx,
            who.organizationId,
            got.doc.id,
            "changed",
            changed,
            got.userId,
          );
        }
        const stored = await readNagpraDocument(tx, who.organizationId, got.doc.id);
        if (stored === undefined) return NO_DOCUMENT();
        return { ok: true, value: await nagpraDocumentView(tx, who.organizationId, stored, true) };
      });
    },

    saveNagpraDocumentItem(context, id, recordId, request) {
      return run("saveNagpraDocumentItem", context, async (tx, who) => {
        if (!hasOnly(request, ["item", "expectedVersion"])) {
          return refusal(["request"], "invalid_request", "Give { item, expectedVersion? }.");
        }
        const got = await found(tx, who, id, "write");
        if (!got.ok) return got;
        const stale = expected(request, got.doc);
        if (stale) return stale;
        const checked = validateNagpraDocumentItem(got.doc.kind, own(request, "item") ?? {});
        if (!checked.ok) return prefixed(checked.issues, "item");
        const entry = await entryRecord(tx, who.organizationId, got.doc, recordId);
        if (!entry.ok) return entry;
        const before = await readNagpraDocumentItem(
          tx,
          who.organizationId,
          got.doc.id,
          entry.recordId,
        );
        if (before === undefined && got.doc.items >= MAX_NAGPRA_DOCUMENT_ITEMS) {
          return refusal(
            [],
            "too_many",
            `A summary or inventory lists at most ${MAX_NAGPRA_DOCUMENT_ITEMS.toLocaleString("en-US")} records.`,
          );
        }
        const item = checked.value;
        if (
          before?.individuals !== item.individuals ||
          before.objects !== item.objects ||
          before.determination !== item.determination ||
          before.note !== item.note
        ) {
          await saveNagpraDocumentItem(
            tx,
            who.organizationId,
            got.doc.id,
            entry.recordId,
            item,
            got.userId,
          );
          await touchNagpraDocument(tx, who.organizationId, got.doc.id, got.userId);
          await logNagpraDocumentEvent(
            tx,
            who.organizationId,
            got.doc.id,
            before === undefined ? "item_added" : "item_changed",
            {
              recordId: entry.recordId,
              individuals: item.individuals,
              objects: item.objects,
              determination: item.determination,
            },
            got.userId,
          );
        }
        const stored = await readNagpraDocument(tx, who.organizationId, got.doc.id);
        if (stored === undefined) return NO_DOCUMENT();
        return { ok: true, value: await nagpraDocumentView(tx, who.organizationId, stored, true) };
      });
    },

    removeNagpraDocumentItem(context, id, recordId) {
      return run("removeNagpraDocumentItem", context, async (tx, who) => {
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        const got = await found(tx, who, id, "write");
        if (!got.ok) return got;
        if (await requested(tx, who.organizationId, got.doc, (q) => q.records.includes(recordId))) {
          return refusal(
            ["recordId"],
            "item_requested",
            "A repatriation request asks for this record: its entry stays.",
          );
        }
        if (!(await deleteNagpraDocumentItem(tx, who.organizationId, got.doc.id, recordId))) {
          return refusal(["recordId"], "not_listed", "This record isn't listed in it.");
        }
        await touchNagpraDocument(tx, who.organizationId, got.doc.id, got.userId);
        await logNagpraDocumentEvent(
          tx,
          who.organizationId,
          got.doc.id,
          "item_removed",
          { recordId },
          got.userId,
        );
        const stored = await readNagpraDocument(tx, who.organizationId, got.doc.id);
        if (stored === undefined) return NO_DOCUMENT();
        return { ok: true, value: await nagpraDocumentView(tx, who.organizationId, stored, true) };
      });
    },

    requestNagpraExtension(context, id, request) {
      return run("requestNagpraExtension", context, async (tx, who) => {
        if (!hasOnly(request, ["extension"])) {
          return refusal(
            ["request"],
            "invalid_request",
            "Give { extension: { requestedOn, agreedBy, plan, funding? } }.",
          );
        }
        const checked = validateNagpraExtension(own(request, "extension"));
        if (!checked.ok) return prefixed(checked.issues, "extension");
        const got = await found(tx, who, id, "write");
        if (!got.ok) return got;
        const ext = checked.value;
        const today = await organizationToday(tx, who.organizationId);
        if (ext.requestedOn > today) {
          return refusal(
            ["extension", "requestedOn"],
            "requested_later",
            "Record an extension once it has been asked for.",
          );
        }
        if (got.doc.completedOn !== null) {
          return refusal([], "completed", "It is completed: an extension isn't needed.");
        }
        if (got.doc.situationOn !== null && ext.requestedOn < got.doc.situationOn) {
          return refusal(
            ["extension", "requestedOn"],
            "before_clock",
            "An extension is asked for after the clock started.",
          );
        }
        if (ext.requestedOn > got.doc.dueOn) {
          return refusal(
            ["extension", "requestedOn"],
            "after_deadline",
            "An extension is asked for before the deadline.",
          );
        }
        const all = await readNagpraExtensions(tx, who.organizationId, got.doc.id);
        if (all.some((x) => x.outcome === "requested")) {
          return refusal([], "extension_waiting", "An extension already waits for an answer.");
        }
        if (all.length >= MAX_NAGPRA_EXTENSIONS) {
          return refusal([], "too_many", `At most ${String(MAX_NAGPRA_EXTENSIONS)} extensions.`);
        }
        const extensionId = await insertNagpraExtension(
          tx,
          who.organizationId,
          got.doc.id,
          { ...ext, dueBefore: got.doc.dueOn },
          got.userId,
        );
        await touchNagpraDocument(tx, who.organizationId, got.doc.id, got.userId);
        await logNagpraDocumentEvent(
          tx,
          who.organizationId,
          got.doc.id,
          "extension_requested",
          { extensionId, requestedOn: ext.requestedOn, parties: ext.agreedBy.length },
          got.userId,
        );
        const stored = await readNagpraDocument(tx, who.organizationId, got.doc.id);
        if (stored === undefined) return NO_DOCUMENT();
        return { ok: true, value: await nagpraDocumentView(tx, who.organizationId, stored, true) };
      });
    },

    decideNagpraExtension(context, id, extensionId, request) {
      return run("decideNagpraExtension", context, async (tx, who) => {
        if (typeof extensionId !== "string" || !UUID_V4.test(extensionId)) {
          return refusal(
            ["extensionId"],
            "invalid_id",
            "An extension ID is a lowercase version 4 UUID.",
          );
        }
        const outcome = own(request, "outcome");
        const decidedOn = own(request, "decidedOn");
        const newDueOn = own(request, "newDueOn");
        if (
          !hasOnly(request, ["outcome", "decidedOn", "newDueOn"]) ||
          (outcome !== "granted" && outcome !== "denied")
        ) {
          return refusal(
            ["request"],
            "invalid_request",
            'Give { outcome: "granted" | "denied", decidedOn, newDueOn? }.',
          );
        }
        if (!isConsentDay(decidedOn)) {
          return refusal(["decidedOn"], "invalid_day", "The day it was decided, as YYYY-MM-DD.");
        }
        if (outcome === "granted" ? !isConsentDay(newDueOn) : newDueOn != null) {
          return refusal(
            ["newDueOn"],
            "invalid_day",
            outcome === "granted"
              ? "A granted extension gives the new deadline, as YYYY-MM-DD."
              : "A denied extension gives no new deadline.",
          );
        }
        const got = await found(tx, who, id, "write");
        if (!got.ok) return got;
        const ext = (await readNagpraExtensions(tx, who.organizationId, got.doc.id)).find(
          (x) => x.id === extensionId,
        );
        if (ext?.outcome !== "requested") {
          return refusal(
            ["extensionId"],
            "unknown_extension",
            "No such extension waits for an answer: it may have been decided already.",
          );
        }
        const today = await organizationToday(tx, who.organizationId);
        if (decidedOn > today || decidedOn < ext.requestedOn) {
          return refusal(
            ["decidedOn"],
            "invalid_day",
            "It was decided after it was asked for, and no later than today.",
          );
        }
        if (got.doc.completedOn !== null) {
          return refusal([], "completed", "It is completed: an extension isn't needed.");
        }
        // Never earlier than the deadline it extends, nor than one set since.
        const floor = ext.dueBefore > got.doc.dueOn ? ext.dueBefore : got.doc.dueOn;
        if (outcome === "granted" && (newDueOn as string) <= floor) {
          return refusal(
            ["newDueOn"],
            "not_later",
            "The new deadline comes after the one it extends.",
          );
        }
        await decideNagpraExtension(
          tx,
          who.organizationId,
          got.doc.id,
          extensionId,
          {
            outcome,
            decidedOn,
            newDueOn: outcome === "granted" ? (newDueOn as string) : null,
          },
          got.userId,
        );
        if (outcome === "granted") {
          await updateNagpraDocument(
            tx,
            who.organizationId,
            got.doc.id,
            { ...got.doc, dueOn: newDueOn as string, dueSource: "extension" },
            got.userId,
          );
        } else {
          await touchNagpraDocument(tx, who.organizationId, got.doc.id, got.userId);
        }
        await logNagpraDocumentEvent(
          tx,
          who.organizationId,
          got.doc.id,
          "extension_decided",
          { extensionId, outcome, decidedOn, newDueOn: newDueOn ?? null },
          got.userId,
        );
        const stored = await readNagpraDocument(tx, who.organizationId, got.doc.id);
        if (stored === undefined) return NO_DOCUMENT();
        return { ok: true, value: await nagpraDocumentView(tx, who.organizationId, stored, true) };
      });
    },

    saveNagpraParty(context, id, recordId, request) {
      return run("saveNagpraParty", context, async (tx, who) => {
        if (!hasOnly(request, ["kind"]) || !isNagpraPartyKind(own(request, "kind"))) {
          return refusal(
            ["kind"],
            "invalid_kind",
            "Give { kind }: indian_tribe, native_hawaiian_organization or lineal_descendant.",
          );
        }
        const kind = own(request, "kind") as StoredNagpraParty["kind"];
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        const got = await found(tx, who, id, "write");
        if (!got.ok) return got;
        if ((await lockRecord(tx, who.organizationId, recordId, "share")) === undefined) {
          return refusal(["recordId"], "unknown_record", "There is no such record.");
        }
        const [rec] = await tx.rows<{ kind: string; site_id: string | null }>(sql`
          SELECT kind, site_id::text AS site_id FROM public.records
          WHERE organization_id = ${who.organizationId}::uuid AND id = ${recordId}::uuid`);
        // Another site's record answers as a missing one: its site may be out of sight.
        if (rec === undefined || (rec.site_id !== null && rec.site_id !== got.doc.siteId)) {
          return refusal(["recordId"], "unknown_record", "There is no such record in this site.");
        }
        if (rec.kind !== "agent") {
          return refusal(
            ["recordId"],
            "not_an_agent",
            "A consulting party is a person, family or organization authority.",
          );
        }
        const all = await readNagpraParties(tx, who.organizationId, got.doc.id);
        const before = all.find((p) => p.recordId === recordId);
        if (before === undefined && all.length >= MAX_NAGPRA_PARTIES) {
          return refusal(
            [],
            "too_many",
            `At most ${String(MAX_NAGPRA_PARTIES)} consulting parties.`,
          );
        }
        if (before?.kind !== kind) {
          await saveNagpraParty(tx, who.organizationId, got.doc.id, recordId, kind, got.userId);
          await touchNagpraDocument(tx, who.organizationId, got.doc.id, got.userId);
          await logNagpraDocumentEvent(
            tx,
            who.organizationId,
            got.doc.id,
            before === undefined ? "party_added" : "party_changed",
            { recordId, kind },
            got.userId,
          );
        }
        const stored = await readNagpraDocument(tx, who.organizationId, got.doc.id);
        if (stored === undefined) return NO_DOCUMENT();
        return { ok: true, value: await nagpraDocumentView(tx, who.organizationId, stored, true) };
      });
    },

    removeNagpraParty(context, id, recordId) {
      return run("removeNagpraParty", context, async (tx, who) => {
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        const got = await found(tx, who, id, "write");
        if (!got.ok) return got;
        const consultations = await readNagpraConsultations(tx, who.organizationId, got.doc.id);
        if (consultations.some((c) => c.parties.includes(recordId))) {
          return refusal(
            ["recordId"],
            "party_consulted",
            "A consultation names this party: the record of consultation keeps it.",
          );
        }
        if (await requested(tx, who.organizationId, got.doc, (q) => q.parties.includes(recordId))) {
          return refusal(
            ["recordId"],
            "party_requested",
            "This party made a repatriation request: it stays.",
          );
        }
        if (!(await deleteNagpraParty(tx, who.organizationId, got.doc.id, recordId))) {
          return refusal(["recordId"], "not_a_party", "This record isn't a consulting party here.");
        }
        await touchNagpraDocument(tx, who.organizationId, got.doc.id, got.userId);
        await logNagpraDocumentEvent(
          tx,
          who.organizationId,
          got.doc.id,
          "party_removed",
          { recordId },
          got.userId,
        );
        const stored = await readNagpraDocument(tx, who.organizationId, got.doc.id);
        if (stored === undefined) return NO_DOCUMENT();
        return { ok: true, value: await nagpraDocumentView(tx, who.organizationId, stored, true) };
      });
    },

    recordNagpraConsultation(context, id, request) {
      return run("recordNagpraConsultation", context, async (tx, who) => {
        if (!hasOnly(request, ["consultation"])) {
          return refusal(["request"], "invalid_request", "Give { consultation }.");
        }
        const checked = validateNagpraConsultation(own(request, "consultation"));
        if (!checked.ok) return prefixed(checked.issues, "consultation");
        const got = await found(tx, who, id, "write");
        if (!got.ok) return got;
        const fields = await consultationFields(tx, who.organizationId, got.doc, checked.value);
        if (!fields.ok) return fields;
        const existing = await readNagpraConsultations(tx, who.organizationId, got.doc.id);
        if (existing.length >= MAX_NAGPRA_CONSULTATIONS) {
          return refusal(
            [],
            "too_many",
            `At most ${MAX_NAGPRA_CONSULTATIONS.toLocaleString("en-US")} consultations.`,
          );
        }
        const consultationId = await insertNagpraConsultation(
          tx,
          who.organizationId,
          got.doc.id,
          fields.value,
          got.userId,
        );
        await touchNagpraDocument(tx, who.organizationId, got.doc.id, got.userId);
        await logNagpraDocumentEvent(
          tx,
          who.organizationId,
          got.doc.id,
          "consultation_recorded",
          {
            consultationId,
            heldOn: fields.value.heldOn,
            method: fields.value.method,
            parties: fields.value.parties.length,
            outcome: fields.value.outcome,
            responseDueOn: fields.value.responseDueOn,
          },
          got.userId,
        );
        const stored = await readNagpraDocument(tx, who.organizationId, got.doc.id);
        if (stored === undefined) return NO_DOCUMENT();
        return { ok: true, value: await nagpraDocumentView(tx, who.organizationId, stored, true) };
      });
    },

    updateNagpraConsultation(context, id, consultationId, request) {
      return run("updateNagpraConsultation", context, async (tx, who) => {
        if (typeof consultationId !== "string" || !UUID_V4.test(consultationId)) {
          return refusal(
            ["consultationId"],
            "invalid_id",
            "A consultation ID is a lowercase version 4 UUID.",
          );
        }
        if (!hasOnly(request, ["expectedVersion", "consultation"])) {
          return refusal(["request"], "invalid_request", "Give { expectedVersion, consultation }.");
        }
        const version = own(request, "expectedVersion");
        if (typeof version !== "number" || !Number.isInteger(version)) {
          return refusal(["expectedVersion"], "invalid_version", "Give the version you opened.");
        }
        const checked = validateNagpraConsultation(own(request, "consultation"));
        if (!checked.ok) return prefixed(checked.issues, "consultation");
        const got = await found(tx, who, id, "write");
        if (!got.ok) return got;
        const before = await readNagpraConsultation(
          tx,
          who.organizationId,
          got.doc.id,
          consultationId,
          { lock: true },
        );
        if (before === undefined) {
          return refusal(
            ["consultationId"],
            "unknown_consultation",
            "There is no such consultation.",
          );
        }
        if (before.version !== version) return STALE();
        const fields = await consultationFields(tx, who.organizationId, got.doc, checked.value);
        if (!fields.ok) return fields;
        const changed: Record<string, unknown> = {};
        for (const key of Object.keys(fields.value) as (keyof NagpraConsultationFields)[]) {
          const a = fields.value[key];
          const b = before[key];
          const same = Array.isArray(a) && Array.isArray(b) ? a.join() === b.join() : a === b;
          if (!same) changed[key] = a;
        }
        if (Object.keys(changed).length > 0) {
          await updateNagpraConsultation(
            tx,
            who.organizationId,
            got.doc.id,
            consultationId,
            fields.value,
            got.userId,
          );
          await touchNagpraDocument(tx, who.organizationId, got.doc.id, got.userId);
          // Texts are logged as changed, not copied (they can name people); parties as a count.
          for (const key of ["subject", "present", "proof", "notes"]) {
            if (key in changed) changed[key] = true;
          }
          if ("parties" in changed) changed.parties = fields.value.parties.length;
          await logNagpraDocumentEvent(
            tx,
            who.organizationId,
            got.doc.id,
            "consultation_changed",
            { consultationId, ...changed },
            got.userId,
          );
        }
        const stored = await readNagpraDocument(tx, who.organizationId, got.doc.id);
        if (stored === undefined) return NO_DOCUMENT();
        return { ok: true, value: await nagpraDocumentView(tx, who.organizationId, stored, true) };
      });
    },

    nagpraDocumentHistory(context, id) {
      return run("nagpraDocumentHistory", context, async (tx, who) => {
        const got = await found(tx, who, id, "read");
        if (!got.ok) return got;
        return {
          ok: true,
          value: await readNagpraDocumentEvents(tx, who.organizationId, got.doc.id),
        };
      });
    },
  };
}
