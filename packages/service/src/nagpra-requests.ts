/**
 * NAGPRA repatriation requests through the service (T-171e, D-655; core:
 * `@oculus/core/nagpra-requests`; storage: migration 0655). Loaded on first
 * use, never at start-up. Not legal advice: Oculus keeps the record and works
 * out the days 43 CFR Part 10 gives.
 *
 * **What.** The days of an inventory's notice of inventory completion
 * (10.10(e)); a written request for some of a summary's or inventory's
 * entries, by one or more of its consulting parties; its steps in order, each
 * checked by core against the rule's days and against the other requests for
 * the same records; and the transfer, which makes an object exit of reason
 * `repatriation` in the same save. The last step may be taken back, with a
 * reason; a transfer's exit is then cancelled, unless its objects were
 * already moved in storage.
 *
 * **Who.** As its summary or inventory (nagpra-documents.ts): `nagpra.view`
 * and `records.view` for the site's whole catalog to see, `nagpra.edit` and
 * the tools on to change. The transfer, and taking it back, also take
 * `donors.edit` there, as any object exit.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import {
  holdsForWholeCatalog,
  type OrganizationId,
  type RecordId,
  type UserId,
} from "@oculus/core";
import { exitNumberKey, newExitId, validateExit } from "@oculus/core/exits";
import { MAX_NAGPRA_TEXT, isConsentDay, nagpraText } from "@oculus/core/nagpra";
import {
  MAX_REQUEST_STEPS,
  checkNagpraStep,
  validateNagpraNoticeDays,
  validateNagpraRequest,
  validateNagpraStep,
  type NagpraRequestInput,
  type NagpraStep,
} from "@oculus/core/nagpra-requests";
import { MAX_STORAGE_NOTE_LENGTH, type Issue } from "@oculus/core";
import type { Queryable } from "@oculus/db";
import {
  MAX_EXITS,
  MAX_NAGPRA_REQUESTS,
  countExits,
  insertExit,
  insertNagpraRequest,
  insertNagpraStep,
  lockNagpraRequests,
  logNagpraDocumentEvent,
  readExit,
  readNagpraDocument,
  readNagpraDocumentItems,
  readNagpraParties,
  readNagpraRequests,
  setNagpraNoticeDays,
  takeBackNagpraStep,
  touchNagpraDocument,
  touchNagpraRequest,
  updateExit,
  updateNagpraRequest,
  type StoredNagpraDocument,
  type StoredNagpraRequest,
} from "@oculus/db/on-demand";
import { readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import {
  STALE,
  found,
  nagpraDocumentView,
  prefixed,
  refusal,
  type NagpraDocumentView,
} from "./nagpra-documents.js";
import { requestContext, standingSteps } from "./nagpra-request-views.js";
import { organizationToday } from "./nagpra.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface NagpraRequestOperations {
  /**
   * `{ expectedVersion, notice: { submittedOn, returnedOn?, publishedOn? } }`:
   * an inventory's notice of inventory completion (10.10(e)), staff's own
   * record of it; Oculus sends nothing (D-004).
   */
  setNagpraNotice(
    context: unknown,
    id: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraDocumentView>>;
  /** `{ request: { receivedOn, parties, records, support?, sensitive?, notes? } }`. */
  recordNagpraRequest(
    context: unknown,
    id: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraDocumentView>>;
  /** `{ expectedVersion, request: {…} }`: changes one with no step yet. */
  updateNagpraRequest(
    context: unknown,
    id: unknown,
    requestId: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraDocumentView>>;
  /** `{ expectedVersion, step: { kind, outcome?, doneOn, resolvedOn?, text?, lateReason? } }`. */
  recordNagpraStep(
    context: unknown,
    id: unknown,
    requestId: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraDocumentView>>;
  /** `{ expectedVersion, reason }`: takes the last step back; it stays on record. */
  takeBackNagpraStep(
    context: unknown,
    id: unknown,
    requestId: unknown,
    stepId: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraDocumentView>>;
  /**
   * `{ expectedVersion, transfer: { doneOn, number, authorisedBy, method?,
   * text? } }`: the physical transfer (10.9(g)(1)(ii), 10.10(h)(1)(ii)), as
   * an object exit of reason `repatriation` of the request's records.
   */
  recordNagpraTransfer(
    context: unknown,
    id: unknown,
    requestId: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraDocumentView>>;
}

interface Who {
  readonly organizationId: OrganizationId;
  readonly actor: string;
}
interface Reached {
  readonly ok: true;
  readonly doc: StoredNagpraDocument;
  readonly userId: UserId;
  /** Every request of the document's site: they compete across its documents. */
  readonly all: readonly StoredNagpraRequest[];
}

const NO_REQUEST = () =>
  refusal(["requestId"], "unknown_request", "There is no such repatriation request.");
const EXIT_LINE = 200;

/** The document to change, its site's requests locked and read. */
async function reach(tx: Queryable, who: Who, id: unknown): Promise<Reached | ServiceRefusal> {
  const got = await found(tx, who, id, "write");
  if (!got.ok) return got;
  await lockNagpraRequests(tx, who.organizationId, got.doc.siteId);
  // Read again under the lock: the notice's days may have changed meanwhile.
  const doc = await readNagpraDocument(tx, who.organizationId, got.doc.id);
  if (doc === undefined) return refusal(["id"], "unknown_document", "There is no such document.");
  return {
    ok: true,
    doc,
    userId: got.userId,
    all: await readNagpraRequests(tx, who.organizationId, [doc.siteId]),
  };
}

/** One of the document's requests, at the version the person opened. */
async function reachRequest(
  tx: Queryable,
  who: Who,
  id: unknown,
  requestId: unknown,
  request: unknown,
): Promise<(Reached & { readonly target: StoredNagpraRequest }) | ServiceRefusal> {
  const version = own(request, "expectedVersion");
  if (typeof version !== "number" || !Number.isInteger(version)) {
    return refusal(["expectedVersion"], "invalid_version", "Give the version you opened.");
  }
  const got = await reach(tx, who, id);
  if (!got.ok) return got;
  const target = got.all.find((r) => r.id === requestId && r.documentId === got.doc.id);
  if (target === undefined) return NO_REQUEST();
  if (target.version !== version) return STALE();
  return { ...got, target };
}

export function nagpraRequestOperations(run: Runner): NagpraRequestOperations {
  /** Logs a change (its texts never copied) and answers the document as it now is. */
  async function done(
    tx: Queryable,
    who: Who,
    got: Reached,
    action: Parameters<typeof logNagpraDocumentEvent>[3],
    detail: Readonly<Record<string, unknown>>,
    touch = true,
  ): Promise<ServiceResult<NagpraDocumentView>> {
    const org = who.organizationId;
    if (touch) await touchNagpraDocument(tx, org, got.doc.id, got.userId);
    await logNagpraDocumentEvent(tx, org, got.doc.id, action, detail, got.userId);
    const stored = await readNagpraDocument(tx, org, got.doc.id);
    if (stored === undefined) {
      return refusal(["id"], "unknown_document", "There is no such document.");
    }
    return { ok: true, value: await nagpraDocumentView(tx, org, stored, true) };
  }

  /** Its parties are the document's, its records the document's entries still in its site, and it isn't later than today. */
  async function checked(
    tx: Queryable,
    org: OrganizationId,
    got: Reached,
    input: NagpraRequestInput,
    self: string | undefined,
  ): Promise<ServiceRefusal | undefined> {
    if (input.receivedOn > (await organizationToday(tx, org))) {
      return refusal(
        ["request", "receivedOn"],
        "received_later",
        "Record a request once it has been received.",
      );
    }
    const parties = new Set<string>(
      (await readNagpraParties(tx, org, got.doc.id)).map((p) => p.recordId),
    );
    const stranger = input.parties.findIndex((p) => !parties.has(p));
    if (stranger >= 0) {
      return refusal(
        ["request", "parties", stranger],
        "not_a_party",
        "Add them as a consulting party first.",
      );
    }
    const entries = new Set<string>(
      (await readNagpraDocumentItems(tx, org, got.doc.id))
        .filter((e) => e.title !== null)
        .map((e) => e.recordId),
    );
    const unlisted = input.records.findIndex((r) => !entries.has(r));
    if (unlisted >= 0) {
      return refusal(
        ["request", "records", unlisted],
        "not_listed",
        "This record isn't one of the entries here.",
      );
    }
    // 10.9(d)(1), 10.10(f)(1), 10.1(g): a request comes before the statement is sent.
    const wanted = new Set(input.records);
    for (const other of got.all) {
      if (other.id === self || !other.records.some((r) => wanted.has(r))) continue;
      const sent = standingSteps(other).find((s) => s.kind === "statement");
      if (sent !== undefined && input.receivedOn >= sent.doneOn) {
        return refusal(
          ["request", "records"],
          "already_repatriated",
          `A repatriation statement for some of these was sent on ${sent.doneOn}: a request comes before it (43 CFR 10.9(d)(1), 10.10(f)(1)).`,
        );
      }
    }
    return undefined;
  }

  /** Core's word on a step of `target`, on the organization's day. */
  async function stepRefused(
    tx: Queryable,
    org: OrganizationId,
    got: Reached & { readonly target: StoredNagpraRequest },
    step: NagpraStep,
    key: "step" | "transfer",
  ): Promise<ServiceRefusal | undefined> {
    if (got.target.steps.length >= MAX_REQUEST_STEPS) {
      return refusal([], "too_many", `At most ${String(MAX_REQUEST_STEPS)} steps.`);
    }
    const allowed = checkNagpraStep(
      requestContext(got.target, got.all),
      standingSteps(got.target),
      step,
      await organizationToday(tx, org),
    );
    return allowed.ok ? undefined : prefixed(allowed.issues, key);
  }

  async function mayExits(tx: Queryable, who: Who, doc: StoredNagpraDocument): Promise<boolean> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    return (
      access.ok &&
      (access.value.systemManager ||
        (holdsForWholeCatalog(access.value, "donors.view", doc.siteId) &&
          holdsForWholeCatalog(access.value, "donors.edit", doc.siteId)))
    );
  }
  const NO_EXITS = () =>
    refusal(
      [],
      "not_permitted",
      "A transfer is an object exit: it also takes the permission to change donor records on this site.",
    );

  return {
    setNagpraNotice(context, id, request) {
      return run("setNagpraNotice", context, async (tx, who) => {
        if (!hasOnly(request, ["expectedVersion", "notice"])) {
          return refusal(["request"], "invalid_request", "Give { expectedVersion, notice }.");
        }
        const version = own(request, "expectedVersion");
        if (typeof version !== "number" || !Number.isInteger(version)) {
          return refusal(["expectedVersion"], "invalid_version", "Give the version you opened.");
        }
        const got = await reach(tx, who, id);
        if (!got.ok) return got;
        if (got.doc.version !== version) return STALE();
        if (got.doc.kind !== "inventory") {
          return refusal(
            ["notice"],
            "not_an_inventory",
            "Only an inventory has a notice of inventory completion: a summary's notice belongs to each request.",
          );
        }
        const days = validateNagpraNoticeDays(
          own(request, "notice"),
          got.doc.completedOn,
          await organizationToday(tx, who.organizationId),
        );
        if (!days.ok) return prefixed(days.issues, "notice");
        // Its requests' days were counted from the publication (10.10(f)(1), (g)).
        if (
          days.value.publishedOn !== got.doc.noticePublishedOn &&
          got.all.some((r) => r.documentId === got.doc.id && standingSteps(r).length > 0)
        ) {
          return refusal(
            ["notice", "publishedOn"],
            "notice_in_use",
            "A request's steps count from this day: take them back first.",
          );
        }
        await setNagpraNoticeDays(tx, who.organizationId, got.doc.id, days.value, got.userId);
        return done(tx, who, got, "notice_changed", { ...days.value }, false);
      });
    },

    recordNagpraRequest(context, id, request) {
      return run("recordNagpraRequest", context, async (tx, who) => {
        if (!hasOnly(request, ["request"])) {
          return refusal(["request"], "invalid_request", "Give { request }.");
        }
        const input = validateNagpraRequest(own(request, "request"));
        if (!input.ok) return prefixed(input.issues, "request");
        const got = await reach(tx, who, id);
        if (!got.ok) return got;
        if (got.all.filter((r) => r.documentId === got.doc.id).length >= MAX_NAGPRA_REQUESTS) {
          return refusal([], "too_many", `At most ${String(MAX_NAGPRA_REQUESTS)} requests.`);
        }
        const no = await checked(tx, who.organizationId, got, input.value, undefined);
        if (no !== undefined) return no;
        const requestId = await insertNagpraRequest(
          tx,
          who.organizationId,
          got.doc.id,
          input.value,
          got.userId,
        );
        return done(tx, who, got, "request_recorded", {
          requestId,
          receivedOn: input.value.receivedOn,
          parties: input.value.parties.length,
          records: input.value.records.length,
        });
      });
    },

    updateNagpraRequest(context, id, requestId, request) {
      return run("updateNagpraRequest", context, async (tx, who) => {
        if (!hasOnly(request, ["expectedVersion", "request"])) {
          return refusal(["request"], "invalid_request", "Give { expectedVersion, request }.");
        }
        const input = validateNagpraRequest(own(request, "request"));
        if (!input.ok) return prefixed(input.issues, "request");
        const got = await reachRequest(tx, who, id, requestId, request);
        if (!got.ok) return got;
        if (standingSteps(got.target).length > 0) {
          return refusal(
            ["request"],
            "already_answered",
            "It has steps on record, counted from what it says: take them back first.",
          );
        }
        const no = await checked(tx, who.organizationId, got, input.value, got.target.id);
        if (no !== undefined) return no;
        await updateNagpraRequest(tx, who.organizationId, got.target.id, input.value, got.userId);
        return done(tx, who, got, "request_changed", {
          requestId: got.target.id,
          receivedOn: input.value.receivedOn,
          parties: input.value.parties.length,
          records: input.value.records.length,
        });
      });
    },

    recordNagpraStep(context, id, requestId, request) {
      return run("recordNagpraStep", context, async (tx, who) => {
        if (!hasOnly(request, ["expectedVersion", "step"])) {
          return refusal(["request"], "invalid_request", "Give { expectedVersion, step }.");
        }
        const got = await reachRequest(tx, who, id, requestId, request);
        if (!got.ok) return got;
        const step = validateNagpraStep(got.doc.kind, own(request, "step"));
        if (!step.ok) return prefixed(step.issues, "step");
        const no = await stepRefused(tx, who.organizationId, got, step.value, "step");
        if (no !== undefined) return no;
        const stepId = await insertNagpraStep(
          tx,
          who.organizationId,
          got.target.id,
          { ...step.value, exitId: null },
          got.userId,
        );
        await touchNagpraRequest(tx, who.organizationId, got.target.id, got.userId);
        return done(tx, who, got, "request_step_recorded", {
          requestId: got.target.id,
          stepId,
          kind: step.value.kind,
          outcome: step.value.outcome,
          doneOn: step.value.doneOn,
        });
      });
    },

    takeBackNagpraStep(context, id, requestId, stepId, request) {
      return run("takeBackNagpraStep", context, async (tx, who) => {
        if (!hasOnly(request, ["expectedVersion", "reason"])) {
          return refusal(["request"], "invalid_request", "Give { expectedVersion, reason }.");
        }
        const issues: Issue[] = [];
        const reason = nagpraText(
          own(request, "reason"),
          ["reason"],
          MAX_NAGPRA_TEXT,
          issues,
          false,
        );
        if (issues.length > 0) return { ok: false, issues };
        if (reason === "") return refusal(["reason"], "empty", "Say why it is taken back.");
        const org = who.organizationId;
        const got = await reachRequest(tx, who, id, requestId, request);
        if (!got.ok) return got;
        const last = got.target.steps.filter((s) => s.takenBackAt === null).at(-1);
        if (last?.id !== stepId || last === undefined) {
          return refusal(["stepId"], "not_the_last", "Only the last step is taken back.");
        }
        if (last.exitId !== null) {
          if (!(await mayExits(tx, who, got.doc))) return NO_EXITS();
          const stored = await readExit(tx, org, last.exitId);
          const exit = stored === undefined ? undefined : validateExit(stored.definition);
          if (stored === undefined || exit?.ok !== true) {
            return refusal(["stepId"], "unknown_exit", "Its object exit can't be read.");
          }
          if ((exit.value.moves ?? []).length > 0) {
            return refusal(
              ["stepId"],
              "moved",
              "Its objects were already moved out in storage: the transfer stays.",
            );
          }
          const cancelled = validateExit({
            ...Object.fromEntries(Object.entries(exit.value).filter(([k]) => k !== "exitedOn")),
            status: "cancelled",
            notes: cancelledNotes(exit.value.notes),
          });
          if (!cancelled.ok) return prefixed(cancelled.issues, "exit");
          const saved = await updateExit(
            tx,
            cancelled.value,
            exitNumberKey(cancelled.value.number),
            got.userId,
            stored.version,
          );
          if (!saved.ok) {
            return refusal(["stepId"], "retry", "Its object exit was being changed. Try again.");
          }
        }
        if (!(await takeBackNagpraStep(tx, org, got.target.id, last.id, reason, got.userId))) {
          return STALE();
        }
        await touchNagpraRequest(tx, org, got.target.id, got.userId);
        return done(tx, who, got, "request_step_taken_back", {
          requestId: got.target.id,
          stepId: last.id,
          kind: last.kind,
        });
      });
    },

    recordNagpraTransfer(context, id, requestId, request) {
      return run("recordNagpraTransfer", context, async (tx, who) => {
        const given = own(request, "transfer");
        if (
          !hasOnly(request, ["expectedVersion", "transfer"]) ||
          !hasOnly(given, ["doneOn", "number", "authorisedBy", "method", "text"])
        ) {
          return refusal(
            ["request"],
            "invalid_request",
            "Give { expectedVersion, transfer: { doneOn, number, authorisedBy, method?, text? } }.",
          );
        }
        const doneOn = own(given, "doneOn");
        if (!isConsentDay(doneOn)) {
          return refusal(
            ["transfer", "doneOn"],
            "invalid_day",
            "The day it was transferred, as YYYY-MM-DD.",
          );
        }
        const issues: Issue[] = [];
        const text = nagpraText(own(given, "text"), ["text"], MAX_NAGPRA_TEXT, issues, false);
        const by = nagpraText(
          own(given, "authorisedBy"),
          ["authorisedBy"],
          EXIT_LINE,
          issues,
          true,
        );
        if (issues.length > 0) return prefixed(issues, "transfer");
        const org = who.organizationId;
        const got = await reachRequest(tx, who, id, requestId, request);
        if (!got.ok) return got;
        if (!(await mayExits(tx, who, got.doc))) return NO_EXITS();
        const step: NagpraStep = {
          kind: "transfer",
          outcome: null,
          doneOn,
          resolvedOn: null,
          text,
          lateReason: "",
        };
        const no = await stepRefused(tx, org, got, step, "transfer");
        if (no !== undefined) return no;
        if ((await countExits(tx, org)) >= MAX_EXITS) {
          return refusal([], "too_many", `At most ${String(MAX_EXITS)} object exits.`);
        }
        const parties = new Map(
          (await readNagpraParties(tx, org, got.doc.id)).map((p) => [p.recordId as string, p]),
        );
        const names = got.target.parties.map((p) => parties.get(p)?.title ?? "A requestor");
        const entries = new Map(
          (await readNagpraDocumentItems(tx, org, got.doc.id)).map((e) => [
            e.recordId as string,
            e,
          ]),
        );
        const gone = got.target.records.find((r) => (entries.get(r)?.title ?? null) === null);
        if (gone !== undefined) {
          return refusal(
            ["transfer"],
            "record_gone",
            "One of the records asked for was deleted or moved to another site.",
          );
        }
        const method = own(given, "method");
        const exit = validateExit({
          id: newExitId(),
          organizationId: org,
          siteId: got.doc.siteId,
          number: own(given, "number"),
          status: "done",
          exitedOn: doneOn,
          reason: "repatriation",
          ...(method === undefined || method === null || method === "" ? {} : { method }),
          // One requestor by their record; a joint request's by their names.
          recipient:
            got.target.parties.length === 1
              ? { recordId: got.target.parties[0] }
              : { name: line(names.join("; ")) },
          ...(by === "" ? {} : { authorisedBy: { name: by } }),
          objects: got.target.records.map((recordId) => {
            const entry = entries.get(recordId);
            const many = (entry?.individuals ?? 0) + (entry?.objects ?? 0);
            return {
              description: line(entry?.title ?? "A record"),
              ...(many >= 1 && many <= 100_000 ? { count: many } : {}),
              recordId: recordId as RecordId,
            };
          }),
        });
        if (!exit.ok) {
          return prefixed(
            exit.issues.map((i) =>
              ["number", "authorisedBy", "method"].includes(String(i.path[0]))
                ? i
                : { ...i, path: [] },
            ),
            "transfer",
          );
        }
        const saved = await insertExit(
          tx,
          exit.value,
          exitNumberKey(exit.value.number),
          got.userId,
        );
        if (!saved.ok) {
          return saved.code === "duplicate_number"
            ? refusal(
                ["transfer", "number"],
                "duplicate_number",
                "Another exit has this exit number.",
              )
            : refusal(["transfer"], saved.code, "It couldn't be saved. Try again.");
        }
        const stepId = await insertNagpraStep(
          tx,
          org,
          got.target.id,
          { ...step, exitId: exit.value.id },
          got.userId,
        );
        await touchNagpraRequest(tx, org, got.target.id, got.userId);
        return done(tx, who, got, "request_step_recorded", {
          requestId: got.target.id,
          stepId,
          kind: "transfer",
          outcome: null,
          doneOn,
          exitId: exit.value.id,
        });
      });
    },
  };
}

/** A cancelled exit's notes: what staff wrote on it, then why it was cancelled. */
function cancelledNotes(before: string | undefined): string {
  const why = "Cancelled: the transfer was taken back on its NAGPRA request.";
  if (before === undefined) return why;
  const room = MAX_STORAGE_NOTE_LENGTH - why.length - 2;
  return `${before.length <= room ? before : cut(before, room)}\n\n${why}`;
}

/** Text cut to `max` characters with an ellipsis, never through the middle of one. */
function cut(text: string, max: number): string {
  return `${text
    .slice(0, max - 1)
    .replace(/[\uD800-\uDBFF]$/u, "")
    .trimEnd()}…`;
}

/** A title or names as one line an exit holds. */
function line(text: string): string {
  const one = text.replace(/\s+/gu, " ").trim();
  return one.length <= EXIT_LINE ? one : cut(one, EXIT_LINE);
}
