/**
 * NAGPRA repatriation requests (T-171e, D-655): what happens to one request,
 * step by step, and the days 43 CFR Part 10 sets for each step. Pure: the
 * service stores the steps (migration 0655) and asks here before each one.
 *
 * Checked against the eCFR's text of 10.1, 10.9 and 10.10 (up to date as of
 * October 2026). Not legal advice: Oculus keeps the record and works out the
 * days; the museum's staff and the consulting parties decide.
 *
 * **How the days are kept.** A step recorded before the rule allows it is
 * refused ("no earlier than"). A step recorded after its last day is a fact
 * that happened, so it is kept, but only with a reason, and shown as late.
 * Last days move past a weekend or Federal holiday (10.1(f)(1)); first days
 * don't. Days count from the day sent (10.1(f)(2)). A day the Federal
 * government was closed for another reason (also 10.1(f)(1)) can't be worked
 * out: staff say so in the late reason.
 *
 * | Step | Summary (10.9) | Inventory (10.10) |
 * | --- | --- | --- |
 * | A request's date | (d)(1): the summary's deadline, if it came before | (f)(1): the notice's publication, if it came before |
 * | Answer | (e): within 90 days | (g): 30 days after publication or later, within 90 days of the request |
 * | Notice of intended repatriation | (f): within 30 days of an answer that meets the criteria | none: the notice of inventory completion, (e) |
 * | Notice returned | (f)(3): sent again within 14 days | (e)(3): the same |
 * | Statement | (g): 30 to 90 days after publication | (h): within 90 days of the answer |
 * | Competing requests: letter | (h)(3): within 14 days | (i)(2): within 14 days |
 * | Competing requests: decision | (h)(4): within 180 days of the letter | (i)(3): the same |
 * | After the decision | (h)(4)(i): notice within 30 days; (ii): statement 30 to 90 days after | (i)(3)(i): statement 30 to 90 days after |
 * | Stay resolved | (i)(1), (i)(2): letter within 14 days, statement 30 to 90 days after | (j)(1), (j)(2): the same |
 * | Study ended | (i)(3)(iii): notice within 30 days | (j)(3)(iii): notice of inventory completion within 30 days |
 *
 * STAFF ONLY: nothing here is ever public.
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import {
  MAX_NAGPRA_TEXT,
  NAGPRA_DRAFT_GAP,
  addDays,
  addMonths,
  isConsentDay,
  nagpraText,
  nextFederalBusinessDay,
  type NagpraDocumentKind,
} from "./nagpra.js";

/** An answer to a request: 90 days (10.9(e), 10.10(g)). */
export const NAGPRA_ANSWER_DAYS = 90;
/** Nothing goes ahead sooner than 30 days after a notice's publication (10.9(g), 10.10(g)). */
export const NAGPRA_WAIT_DAYS = 30;
/** A statement: 90 days (10.9(g), 10.10(h)). */
export const NAGPRA_STATEMENT_DAYS = 90;
/** A notice of intended repatriation: 30 days (10.9(f), 10.9(h)(4)(i)(B), 10.9(i)(3)(iii)). */
export const NAGPRA_NOTICE_DAYS = 30;
/** A returned notice sent again: 14 days (10.9(f)(3), 10.10(e)(3)). */
export const NAGPRA_RESUBMIT_DAYS = 14;
/** The letter telling requestors of competing requests, and the one on a stay's end: 14 days (10.9(h)(3), (i); 10.10(i)(2), (j)). */
export const NAGPRA_LETTER_DAYS = 14;
/** The decision between competing requests: 180 days after that letter (10.9(h)(4), 10.10(i)(3)). */
export const NAGPRA_DECISION_DAYS = 180;

/** At most this many requestors in one (joint) request. */
export const MAX_REQUEST_PARTIES = 50;
/** At most this many records in one request: as an object exit holds, so its transfer fits one. */
export const MAX_REQUEST_RECORDS = 500;
/** At most this many steps in one request, those taken back counted. */
export const MAX_REQUEST_STEPS = 200;

export const NAGPRA_STEP_KINDS = [
  "answer",
  "competing_letter",
  "determination",
  "notice_submitted",
  "notice_returned",
  "notice_published",
  "stay",
  "resolution",
  "statement",
  "transfer",
  "withdrawn",
] as const;
export type NagpraStepKind = (typeof NAGPRA_STEP_KINDS)[number];

/**
 * The outcomes each step may have (none: the step has no outcome).
 * - `answer` (10.9(e)(1) to (4), 10.10(g)(1)): only a summary's request may be
 *   refused by a right of possession.
 * - `determination` (10.9(h)(4), 10.10(i)(3)): this requestor, another, or
 *   none can be determined (repatriation is then stayed).
 * - `stay` (10.9(i), 10.10(j)): a court, or a scientific study the Assistant
 *   Secretary concurred in.
 * - `resolution`: the stay's end.
 */
export const NAGPRA_STEP_OUTCOMES: Readonly<Partial<Record<NagpraStepKind, readonly string[]>>> =
  Object.freeze({
    answer: Object.freeze(["meets", "not_met", "right_of_possession", "competing"]),
    determination: Object.freeze(["chosen", "not_chosen", "undetermined"]),
    stay: Object.freeze(["court", "study"]),
    resolution: Object.freeze(["favoured", "not_favoured", "study_ended"]),
  });

export function nagpraStepOutcomes(
  kind: NagpraDocumentKind,
  step: NagpraStepKind,
): readonly string[] {
  const all = NAGPRA_STEP_OUTCOMES[step] ?? [];
  // 10.10 gives no right of possession in human remains and associated funerary objects.
  return kind === "inventory" ? all.filter((o) => o !== "right_of_possession") : all;
}

export interface NagpraStep {
  readonly kind: NagpraStepKind;
  readonly outcome: string | null;
  /** The day it was sent, received or done. */
  readonly doneOn: string;
  /** A resolution's own day: the court's or agreement's, or the study's completion. */
  readonly resolvedOn: string | null;
  readonly text: string;
  /** Why it was done after its last day (or, a court directing it, before its first). */
  readonly lateReason: string;
}

export interface NagpraRequestInput {
  readonly receivedOn: string;
  /** Consulting parties of the document; more than one is a joint request (10.9(d)(2), 10.10(f)(2)). */
  readonly parties: readonly string[];
  /** Records the document lists. */
  readonly records: readonly string[];
  /** The information given in support (10.9(d)(3), 10.10(f)(3)). */
  readonly support: string;
  /** What the requestor asked to keep from the public (10.9(g)(1)(iii), 10.10(h)(1)(iii)). */
  readonly sensitive: string;
  readonly notes: string;
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

function onlyKnown(value: Record<string, unknown>, keys: readonly string[], issues: Issue[]): void {
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) {
      issues.push(issue([key], "unknown_field", `Only ${keys.join(", ")} are given.`));
    }
  }
}

function idList(value: unknown, key: string, max: number, message: string, issues: Issue[]) {
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > max ||
    !value.every((id) => typeof id === "string" && UUID_V4.test(id)) ||
    new Set(value).size !== value.length
  ) {
    issues.push(issue([key], `invalid_${key}`, message));
    return Object.freeze([]);
  }
  return Object.freeze([...(value as string[])]);
}

/** A request as sent (untrusted): `{ receivedOn, parties, records, support?, sensitive?, notes? }`. */
export function validateNagpraRequest(value: unknown): Validated<NagpraRequestInput> {
  if (!isPlainObject(value)) {
    return {
      ok: false,
      issues: [issue([], "invalid_request", "Give receivedOn, parties and records at least.")],
    };
  }
  const issues: Issue[] = [];
  onlyKnown(value, ["receivedOn", "parties", "records", "support", "sensitive", "notes"], issues);
  if (!isConsentDay(value.receivedOn)) {
    issues.push(issue(["receivedOn"], "invalid_day", "The day it was received, as YYYY-MM-DD."));
  }
  const parties = idList(
    value.parties,
    "parties",
    MAX_REQUEST_PARTIES,
    `Name who asks: 1 to ${String(MAX_REQUEST_PARTIES)} of the consulting parties, each once.`,
    issues,
  );
  const records = idList(
    value.records,
    "records",
    MAX_REQUEST_RECORDS,
    `Choose what is asked for: 1 to ${String(MAX_REQUEST_RECORDS)} of the entries, each once.`,
    issues,
  );
  const support = nagpraText(value.support, ["support"], MAX_NAGPRA_TEXT, issues, false);
  const sensitive = nagpraText(value.sensitive, ["sensitive"], MAX_NAGPRA_TEXT, issues, false);
  const notes = nagpraText(value.notes, ["notes"], MAX_NAGPRA_TEXT, issues, false);
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      receivedOn: value.receivedOn as string,
      parties,
      records,
      support,
      sensitive,
      notes,
    }),
  };
}

/** The outcomes that need words, and what the words are. */
function wordsNeeded(kind: NagpraStepKind, outcome: string | null): string | undefined {
  if (kind === "answer" && outcome === "not_met") {
    return "Give the detailed explanation the answer gave (43 CFR 10.9(e)(2), 10.10(g)(1)(ii)).";
  }
  if (kind === "answer" && outcome === "right_of_possession") {
    return "Give the information that proves the right of possession (43 CFR 10.9(e)(3)).";
  }
  if (kind === "determination") {
    return "Say what was considered and how it was decided (43 CFR 10.9(h)(4), 10.10(i)(3)).";
  }
  if (kind === "stay") return "Say which court or study stays it (43 CFR 10.9(i), 10.10(j)).";
  if (kind === "resolution") return "Say how it was resolved (43 CFR 10.9(i), 10.10(j)).";
  return undefined;
}

/**
 * A step as sent (untrusted): `{ kind, outcome?, doneOn, resolvedOn?, text?,
 * lateReason? }`. A `transfer` isn't sent this way: it makes an object exit.
 */
export function validateNagpraStep(
  documentKind: NagpraDocumentKind,
  value: unknown,
): Validated<NagpraStep> {
  if (!isPlainObject(value)) {
    return { ok: false, issues: [issue([], "invalid_step", "Give the step's kind and doneOn.")] };
  }
  const issues: Issue[] = [];
  onlyKnown(value, ["kind", "outcome", "doneOn", "resolvedOn", "text", "lateReason"], issues);
  const kind = NAGPRA_STEP_KINDS.find((k) => k === value.kind);
  if (kind === undefined || kind === "transfer") {
    issues.push(
      issue(
        ["kind"],
        "invalid_kind",
        `The step is one of: ${NAGPRA_STEP_KINDS.filter((k) => k !== "transfer").join(", ")}.`,
      ),
    );
    return { ok: false, issues };
  }
  const outcomes = nagpraStepOutcomes(documentKind, kind);
  let outcome: string | null = null;
  if (outcomes.length === 0) {
    if (value.outcome !== undefined && value.outcome !== null) {
      issues.push(issue(["outcome"], "not_needed", "This step has no outcome."));
    }
  } else if (typeof value.outcome !== "string" || !outcomes.includes(value.outcome)) {
    issues.push(
      issue(["outcome"], "invalid_outcome", `The outcome is one of: ${outcomes.join(", ")}.`),
    );
  } else outcome = value.outcome;
  if (!isConsentDay(value.doneOn)) {
    issues.push(issue(["doneOn"], "invalid_day", "The day it was done or sent, as YYYY-MM-DD."));
  }
  let resolvedOn: string | null = null;
  if (kind === "resolution") {
    if (!isConsentDay(value.resolvedOn)) {
      issues.push(issue(["resolvedOn"], "invalid_day", "The day it was resolved, as YYYY-MM-DD."));
    } else {
      resolvedOn = value.resolvedOn;
      if (isConsentDay(value.doneOn) && value.doneOn < resolvedOn) {
        issues.push(
          issue(["doneOn"], "before_resolution", "The letter goes out once it is resolved."),
        );
      }
    }
  } else if (value.resolvedOn !== undefined && value.resolvedOn !== null) {
    issues.push(issue(["resolvedOn"], "not_needed", "Only a resolution has this day."));
  }
  const before = issues.length;
  const text = nagpraText(value.text, ["text"], MAX_NAGPRA_TEXT, issues, false);
  const words = wordsNeeded(kind, outcome);
  if (issues.length === before && text === "" && words !== undefined) {
    issues.push(issue(["text"], "empty", words));
  }
  const lateReason = nagpraText(value.lateReason, ["lateReason"], MAX_NAGPRA_TEXT, issues, false);
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      kind,
      outcome,
      doneOn: value.doneOn as string,
      resolvedOn,
      text,
      lateReason,
    }),
  };
}

/** Another request for some of the same records, as `nagpraRequestState` weighs it. */
export interface NagpraRival {
  readonly id: string;
  /** Its date under the rule (`countedOn`), or null while its inventory's notice isn't published. */
  readonly countedOn: string | null;
  /**
   * `open`: it competes. `chosen`: it was determined or found for. `sent`: its
   * repatriation statement was sent, so the items are no longer the museum's.
   */
  readonly standing: "open" | "chosen" | "sent";
}

export interface NagpraRequestContext {
  readonly kind: NagpraDocumentKind;
  readonly receivedOn: string;
  /** A summary's own deadline (`nagpraDeadlineDay`), or null for an inventory. */
  readonly summaryDeadline: string | null;
  /** The day the inventory's notice of inventory completion was published, or null. */
  readonly noticePublishedOn: string | null;
  /** The requests competing with it: `nagpraRivalStanding` says which do. */
  readonly rivals: readonly NagpraRival[];
}

export type NagpraRequestStatus =
  | "waiting_notice"
  | "answer_due"
  | "more_information"
  | "possession_asserted"
  | "competing"
  | "stayed"
  | "notice_due"
  | "notice_out"
  | "statement_due"
  | "transfer_due"
  | "repatriated"
  | "not_chosen"
  | "withdrawn";

/** The days a step may be done between, and the rule that says so. */
export interface NagpraWindow {
  readonly step: NagpraStepKind | "notice_of_completion";
  /** The first day allowed, or null for none. */
  readonly earliest: string | null;
  /** The last day, or null for none. */
  readonly latest: string | null;
  /** The section of 43 CFR it comes from. */
  readonly rule: string;
}

export interface NagpraRequestState {
  readonly status: NagpraRequestStatus;
  /** The request's date under 10.9(d)(1) or 10.10(f)(1); null while an inventory's notice isn't published. */
  readonly countedOn: string | null;
  /** What the museum does next, with its days; null when nothing is due from it. */
  readonly due: NagpraWindow | null;
  /** The steps that may be recorded now. */
  readonly allowed: readonly NagpraStepKind[];
  /** The other requests that must be weighed against this one before a statement. */
  readonly competing: readonly string[];
  /** Whether each step was late, in order. */
  readonly late: readonly boolean[];
  /** Whether it may still end in a repatriation. */
  readonly open: boolean;
}

interface Machine {
  readonly countedOn: string | null;
  answer: { readonly outcome: string; readonly on: string } | null;
  letterOn: string | null;
  picked: {
    readonly on: string;
    readonly by: "determination" | "resolution";
    /** Whether the notice of intended repatriation was already published (10.9(h)(4)(ii)). */
    readonly afterNotice: boolean;
  } | null;
  stay: "court" | "study" | "competing" | null;
  /** Whether a court's resolution set the statement's days: a court may direct others (10.9(i)(1)(ii), 10.10(j)(1)(ii)). */
  court: boolean;
  noticeOut: boolean;
  returnedOn: string | null;
  publishedOn: string | null;
  studyEndedOn: string | null;
  statementOn: string | null;
  transferOn: string | null;
  ended: "not_chosen" | "withdrawn" | null;
}

const later = (day: string, days: number) => nextFederalBusinessDay(addDays(day, days));

function start(ctx: NagpraRequestContext): Machine {
  // 10.9(d)(1), 10.10(f)(1): one that comes early is dated the deadline or the publication.
  const from = ctx.kind === "summary" ? ctx.summaryDeadline : ctx.noticePublishedOn;
  const countedOn =
    from === null
      ? ctx.kind === "summary"
        ? ctx.receivedOn
        : null
      : from > ctx.receivedOn
        ? from
        : ctx.receivedOn;
  return {
    countedOn,
    answer: null,
    letterOn: null,
    picked: null,
    stay: null,
    court: false,
    noticeOut: false,
    returnedOn: null,
    publishedOn: null,
    studyEndedOn: null,
    statementOn: null,
    transferOn: null,
    ended: null,
  };
}

function take(m: Machine, step: NagpraStep): void {
  switch (step.kind) {
    case "answer":
      m.answer = { outcome: step.outcome ?? "", on: step.doneOn };
      break;
    case "competing_letter":
      m.letterOn = step.doneOn;
      break;
    case "determination":
      if (step.outcome === "chosen") {
        m.picked = {
          on: step.doneOn,
          by: "determination",
          afterNotice: m.publishedOn !== null,
        };
        m.court = false;
      } else if (step.outcome === "undetermined") m.stay = "competing";
      else m.ended = "not_chosen";
      break;
    case "notice_submitted":
      m.noticeOut = true;
      m.returnedOn = null;
      break;
    case "notice_returned":
      m.noticeOut = false;
      m.returnedOn = step.doneOn;
      break;
    case "notice_published":
      m.noticeOut = false;
      m.publishedOn = step.doneOn;
      break;
    case "stay":
      m.stay = step.outcome === "study" ? "study" : "court";
      break;
    case "resolution":
      if (step.outcome === "favoured") {
        m.picked = { on: step.doneOn, by: "resolution", afterNotice: m.publishedOn !== null };
        m.court = m.stay === "court";
      } else if (step.outcome === "not_favoured") m.ended = "not_chosen";
      else m.studyEndedOn = step.resolvedOn;
      m.stay = null;
      break;
    case "statement":
      m.statementOn = step.doneOn;
      break;
    case "transfer":
      m.transferOn = step.doneOn;
      break;
    case "withdrawn":
      m.ended = "withdrawn";
      break;
  }
}

/** The rivals not settled by the last determination or resolution: one that came after it competes again (10.9(f)(5), 10.10(g)(2)). */
function unsettled(m: Machine, rivals: readonly NagpraRival[]): readonly NagpraRival[] {
  const picked = m.picked;
  if (picked === null) return rivals;
  return rivals.filter((r) => r.standing === "sent" || (r.countedOn ?? "9999") > picked.on);
}

/** When the letter on competing requests goes out: 14 days after the later of the two came (10.9(h)(3), 10.10(i)(2)). */
function letterDue(m: Machine, rivals: readonly NagpraRival[]): string | null {
  if (m.countedOn === null) return null;
  let soonest: string | null = null;
  for (const r of rivals) {
    // One already repatriated isn't weighed any more.
    if (r.countedOn === null || r.standing === "sent") continue;
    const both = r.countedOn > m.countedOn ? r.countedOn : m.countedOn;
    // Already told of this one.
    if (m.letterOn !== null && both <= m.letterOn) continue;
    if (soonest === null || both < soonest) soonest = both;
  }
  return soonest === null ? null : later(soonest, NAGPRA_LETTER_DAYS);
}

/** The days the statement may be sent between, or null while a notice must be published first. */
function statementWindow(ctx: NagpraRequestContext, m: Machine): NagpraWindow | null {
  const summary = ctx.kind === "summary";
  const between = (day: string, rule: string): NagpraWindow => ({
    step: "statement",
    earliest: addDays(day, NAGPRA_WAIT_DAYS),
    latest: later(day, NAGPRA_STATEMENT_DAYS),
    rule,
  });
  if (m.picked?.by === "resolution") {
    const paragraph = m.court ? "(1)(ii)" : "(2)(ii)";
    return between(m.picked.on, summary ? `10.9(i)${paragraph}` : `10.10(j)${paragraph}`);
  }
  if (summary) {
    if (m.picked?.afterNotice === true) return between(m.picked.on, "10.9(h)(4)(ii)(B)");
    if (m.publishedOn === null) return null;
    return between(m.publishedOn, m.picked === null ? "10.9(g)" : "10.9(h)(4)(i)(C)");
  }
  if (m.picked !== null) return between(m.picked.on, "10.10(i)(3)(i)");
  return {
    step: "statement",
    earliest:
      ctx.noticePublishedOn === null ? null : addDays(ctx.noticePublishedOn, NAGPRA_WAIT_DAYS),
    latest: later(m.answer?.on ?? ctx.receivedOn, NAGPRA_STATEMENT_DAYS),
    rule: "10.10(h)",
  };
}

/** When a notice of intended repatriation is submitted by. */
function noticeWindow(m: Machine): NagpraWindow {
  const by = (day: string, days: number, rule: string): NagpraWindow => ({
    step: "notice_submitted",
    earliest: null,
    latest: later(day, days),
    rule,
  });
  // Whichever came last sets the days (S-1761): a notice returned before a
  // stay is not late because of the stay, nor a decision made after a study.
  let last = by(m.answer?.on ?? "2024-01-12", NAGPRA_NOTICE_DAYS, "10.9(f)");
  let on = m.answer?.on ?? "";
  const then = (day: string | undefined | null, days: number, rule: string): void => {
    if (day === undefined || day === null || day < on) return;
    last = by(day, days, rule);
    on = day;
  };
  then(m.picked?.on, NAGPRA_NOTICE_DAYS, "10.9(h)(4)(i)(B)");
  then(m.studyEndedOn, NAGPRA_NOTICE_DAYS, "10.9(i)(3)(iii)");
  then(m.returnedOn, NAGPRA_RESUBMIT_DAYS, "10.9(f)(3)");
  return last;
}

/** The window a step has now, or null when the rule gives it no day. */
function windowOf(
  ctx: NagpraRequestContext,
  m: Machine,
  kind: NagpraStepKind,
  step?: NagpraStep,
): NagpraWindow | null {
  const summary = ctx.kind === "summary";
  switch (kind) {
    case "answer":
      // Another answer, once more information came, has no day of its own.
      if (m.answer !== null || m.countedOn === null) return null;
      return {
        step: "answer",
        earliest:
          summary || ctx.noticePublishedOn === null
            ? null
            : addDays(ctx.noticePublishedOn, NAGPRA_WAIT_DAYS),
        latest: later(m.countedOn, NAGPRA_ANSWER_DAYS),
        rule: summary ? "10.9(e)" : "10.10(g)",
      };
    case "competing_letter": {
      const latest = letterDue(m, unsettled(m, ctx.rivals));
      return latest === null
        ? null
        : {
            step: "competing_letter",
            earliest: null,
            latest,
            rule: summary ? "10.9(h)(3)" : "10.10(i)(2)",
          };
    }
    case "determination":
      return m.letterOn === null
        ? null
        : {
            step: "determination",
            earliest: null,
            latest: later(m.letterOn, NAGPRA_DECISION_DAYS),
            rule: summary ? "10.9(h)(4)" : "10.10(i)(3)",
          };
    case "notice_submitted":
      return noticeWindow(m);
    case "resolution":
      if (step === undefined || step.outcome === "study_ended" || step.resolvedOn === null) {
        return null;
      }
      return {
        step: "resolution",
        earliest: null,
        latest: later(step.resolvedOn, NAGPRA_LETTER_DAYS),
        rule: `${summary ? "10.9(i)" : "10.10(j)"}${m.stay === "court" ? "(1)(i)" : "(2)(i)"}`,
      };
    case "statement":
      return statementWindow(ctx, m);
    default:
      return null;
  }
}

/** Whether the request may be repatriated on, competing requests aside. */
const cleared = (m: Machine) => m.answer?.outcome === "meets" || m.picked !== null;

function statusOf(ctx: NagpraRequestContext, m: Machine): NagpraRequestStatus {
  if (m.transferOn !== null) return "repatriated";
  if (m.statementOn !== null) return "transfer_due";
  if (m.ended !== null) return m.ended;
  if (m.stay !== null) return "stayed";
  if (!cleared(m)) {
    if (m.answer === null) return m.countedOn === null ? "waiting_notice" : "answer_due";
    if (m.answer.outcome === "not_met") return "more_information";
    if (m.answer.outcome === "right_of_possession") return "possession_asserted";
    return "competing";
  }
  if (unsettled(m, ctx.rivals).length > 0) return "competing";
  if (statementWindow(ctx, m) !== null) return "statement_due";
  return m.noticeOut ? "notice_out" : "notice_due";
}

function allowedOf(ctx: NagpraRequestContext, m: Machine): readonly NagpraStepKind[] {
  const status = statusOf(ctx, m);
  if (status === "repatriated" || m.ended !== null) return Object.freeze([]);
  if (status === "transfer_due") return Object.freeze(["transfer"]);
  const rivals = unsettled(m, ctx.rivals);
  const out: NagpraStepKind[] = [];
  if (status === "stayed") out.push("resolution");
  else {
    if (
      status === "answer_due" ||
      status === "more_information" ||
      status === "possession_asserted" ||
      // The competing request went: this one is answered on its own.
      (status === "competing" && !cleared(m) && rivals.length === 0)
    ) {
      out.push("answer");
    }
    if (rivals.length > 0 && m.countedOn !== null) out.push("competing_letter");
    // The written answer comes first (10.9(e)(4), 10.10(g)(1)(iii)), then the letter.
    if (status === "competing" && letterCovers(m, rivals)) out.push("determination");
    if (ctx.kind === "summary" && status === "notice_due") out.push("notice_submitted");
    if (status === "statement_due") out.push("statement");
    out.push("stay");
  }
  // The Federal Register answers whatever else happened meanwhile.
  if (m.noticeOut) out.push("notice_returned", "notice_published");
  out.push("withdrawn");
  return Object.freeze(out);
}

/** The letter was sent, and told of every request competing now. */
function letterCovers(m: Machine, rivals: readonly NagpraRival[]): boolean {
  return m.letterOn !== null && letterDue(m, rivals) === null;
}

function dueOf(ctx: NagpraRequestContext, m: Machine): NagpraWindow | null {
  const status = statusOf(ctx, m);
  switch (status) {
    case "waiting_notice":
      return m.studyEndedOn === null
        ? null
        : {
            step: "notice_of_completion",
            earliest: null,
            latest: later(m.studyEndedOn, NAGPRA_NOTICE_DAYS),
            rule: "10.10(j)(3)(iii)",
          };
    case "answer_due": {
      // The letter on competing requests can come due before the answer.
      const answer = windowOf(ctx, m, "answer");
      const letter = windowOf(ctx, m, "competing_letter");
      return letter !== null && (answer?.latest ?? "9999") > (letter.latest ?? "9999")
        ? letter
        : answer;
    }
    case "competing":
      return windowOf(ctx, m, "competing_letter") ?? windowOf(ctx, m, "determination");
    case "notice_due":
      return noticeWindow(m);
    case "statement_due":
      return statementWindow(ctx, m);
    default:
      return null;
  }
}

function isLate(window: NagpraWindow | null, day: string): boolean {
  return window !== null && window.latest !== null && day > window.latest;
}

function replay(
  ctx: NagpraRequestContext,
  steps: readonly NagpraStep[],
): { readonly m: Machine; readonly late: readonly boolean[] } {
  const m = start(ctx);
  const late: boolean[] = [];
  for (const step of steps) {
    // Which others competed then isn't replayed: a letter with a reason was late.
    late.push(
      step.kind === "competing_letter"
        ? step.lateReason !== ""
        : isLate(windowOf(ctx, m, step.kind, step), step.doneOn),
    );
    take(m, step);
  }
  return { m, late: Object.freeze(late) };
}

/** Where a request stands after its steps (those taken back left out). */
export function nagpraRequestState(
  ctx: NagpraRequestContext,
  steps: readonly NagpraStep[],
): NagpraRequestState {
  const { m, late } = replay(ctx, steps);
  const status = statusOf(ctx, m);
  const open = m.ended === null && m.transferOn === null;
  return Object.freeze({
    status,
    countedOn: m.countedOn,
    due: dueOf(ctx, m),
    allowed: allowedOf(ctx, m),
    competing: Object.freeze(
      open && m.statementOn === null ? unsettled(m, ctx.rivals).map((r) => r.id) : [],
    ),
    late,
    open,
  });
}

/**
 * How a request stands against another for the same records, or null when it
 * doesn't compete: it was withdrawn, another was chosen, or it doesn't meet
 * the criteria (only requests that do compete: 10.9(h), 10.10(i)). One not
 * answered yet may still meet them, so it does.
 */
export function nagpraRivalStanding(
  ctx: Omit<NagpraRequestContext, "rivals">,
  steps: readonly NagpraStep[],
): Omit<NagpraRival, "id"> | null {
  const { m } = replay({ ...ctx, rivals: [] }, steps);
  if (m.statementOn !== null) return { countedOn: m.countedOn, standing: "sent" };
  if (m.ended !== null) return null;
  if (m.picked !== null) return { countedOn: m.countedOn, standing: "chosen" };
  if (m.answer?.outcome === "not_met" || m.answer?.outcome === "right_of_possession") return null;
  return { countedOn: m.countedOn, standing: "open" };
}

function refuse(path: string, code: string, message: string): Validated<never> {
  return { ok: false, issues: [issue([path], code, message)] };
}

/**
 * Whether `step` may be recorded after `steps` on `today` (the
 * organization's), and whether it is late. The order, the first days and who
 * else asks are enforced; a late step needs its reason.
 */
export function checkNagpraStep(
  given: NagpraRequestContext,
  steps: readonly NagpraStep[],
  step: NagpraStep,
  today: string,
): Validated<{ readonly late: boolean }> {
  // A request that came after the step's day didn't compete that day.
  const ctx: NagpraRequestContext = {
    ...given,
    rivals: given.rivals.filter(
      (r) => r.standing === "sent" || r.countedOn === null || r.countedOn <= step.doneOn,
    ),
  };
  const { m } = replay(ctx, steps);
  const rivals = unsettled(m, ctx.rivals);
  if (step.doneOn > today) {
    return refuse("doneOn", "done_later", "Record a step once it has been done.");
  }
  if (rivals.some((r) => r.standing === "sent") && step.kind !== "withdrawn") {
    // 10.1(g): a request not made before a repatriation is waived once it has occurred.
    if (step.kind === "statement" || (step.kind === "answer" && step.outcome === "meets")) {
      return refuse(
        "kind",
        "already_repatriated",
        "A repatriation statement for some of these items was already sent to another requestor (43 CFR 10.1(g)).",
      );
    }
  }
  if (!allowedOf(ctx, m).includes(step.kind)) {
    if (step.kind === "answer" && m.countedOn === null) {
      return refuse(
        "kind",
        "notice_first",
        "Record the publication of the notice of inventory completion first: requests are answered after it (43 CFR 10.10(f), (g)).",
      );
    }
    if (step.kind === "statement" && statusOf(ctx, m) === "competing") {
      return refuse(
        "kind",
        "competing_requests",
        "Another request asks for some of the same items: decide between them first (43 CFR 10.9(h), 10.10(i)).",
      );
    }
    if (step.kind === "statement" && m.stay !== null) {
      return refuse(
        "kind",
        "stayed",
        "Repatriation is stayed: record how the stay ended first (43 CFR 10.9(i), 10.10(j)).",
      );
    }
    if (step.kind === "determination" && !letterCovers(m, rivals)) {
      return refuse(
        "kind",
        "letter_first",
        "Record the letter telling every requestor of the competing requests first (43 CFR 10.9(h)(3), 10.10(i)(2)).",
      );
    }
    return refuse("kind", "not_now", "This step doesn't come now: open the request again.");
  }
  const last = steps.at(-1)?.doneOn ?? ctx.receivedOn;
  if (step.doneOn < last) {
    return refuse(
      "doneOn",
      "out_of_order",
      `It comes on or after the request and the step before it (${last}).`,
    );
  }
  if (step.kind === "answer" && step.outcome === "competing" && rivals.length === 0) {
    return refuse(
      "outcome",
      "no_competing_request",
      "Record the other request for the same items first.",
    );
  }
  if (step.kind === "determination" && step.outcome === "chosen") {
    if (rivals.some((r) => r.standing === "chosen")) {
      return refuse(
        "outcome",
        "other_chosen",
        "Another requestor was already determined for some of these items.",
      );
    }
  }
  if (step.kind === "resolution" && (step.outcome === "study_ended") !== (m.stay === "study")) {
    return refuse(
      "outcome",
      "wrong_resolution",
      "A study's stay ends when the study is completed; a court's or a competing request's by a decision.",
    );
  }
  if (step.kind === "stay" && step.outcome === "study") {
    // The concurrence comes before the notice is published (10.9(i)(3), 10.10(j)(3)).
    const published = ctx.kind === "summary" ? m.publishedOn : ctx.noticePublishedOn;
    if (published !== null) {
      return refuse(
        "outcome",
        "study_too_late",
        "A study stays a repatriation only when its concurrence came before the notice was published (43 CFR 10.9(i)(3), 10.10(j)(3)).",
      );
    }
  }
  const window = windowOf(ctx, m, step.kind, step);
  if (window !== null) {
    const { earliest, latest, rule } = window;
    if (earliest !== null && step.doneOn < earliest) {
      // Only a court may direct otherwise (10.9(i)(1)(ii), 10.10(j)(1)(ii)).
      if (!(step.kind === "statement" && m.court && step.lateReason !== "")) {
        return refuse("doneOn", "too_early", `No earlier than ${earliest} (43 CFR ${rule}).`);
      }
    }
    if (latest !== null && step.doneOn > latest && step.lateReason === "") {
      return refuse(
        "lateReason",
        "late_reason_needed",
        `It was due by ${latest} (43 CFR ${rule}): say why it was late.`,
      );
    }
  }
  return { ok: true, value: Object.freeze({ late: isLate(window, step.doneOn) }) };
}

// ---------------------------------------------------------------------------
// The notice of inventory completion's days (10.10(e)), kept with the inventory

export interface NagpraNoticeDays {
  readonly submittedOn: string | null;
  readonly returnedOn: string | null;
  readonly publishedOn: string | null;
}

/**
 * When the notice of inventory completion is due: 6 months after the
 * inventory is completed (10.10(e)); one returned is sent again within 14
 * days (10.10(e)(3)). Null once it is with the National NAGPRA Program or
 * published, or before the inventory is completed.
 */
export function nagpraNoticeDue(completedOn: string | null, days: NagpraNoticeDays): string | null {
  if (completedOn === null || days.publishedOn !== null) return null;
  if (days.returnedOn !== null) return later(days.returnedOn, NAGPRA_RESUBMIT_DAYS);
  if (days.submittedOn !== null) return null;
  return nextFederalBusinessDay(addMonths(completedOn, 6));
}

/** The notice's days as sent (untrusted): `{ submittedOn?, returnedOn?, publishedOn? }`, each a day or null, in order, none to come. */
export function validateNagpraNoticeDays(
  value: unknown,
  completedOn: string | null,
  today: string,
): Validated<NagpraNoticeDays> {
  if (!isPlainObject(value)) {
    return {
      ok: false,
      issues: [issue([], "invalid_notice", "Give submittedOn, returnedOn and publishedOn.")],
    };
  }
  const issues: Issue[] = [];
  const keys = ["submittedOn", "returnedOn", "publishedOn"] as const;
  onlyKnown(value, keys, issues);
  const day = (key: (typeof keys)[number]): string | null => {
    const v = value[key];
    if (v === undefined || v === null) return null;
    if (!isConsentDay(v)) {
      issues.push(issue([key], "invalid_day", "A day, as YYYY-MM-DD, or null."));
      return null;
    }
    if (v > today) issues.push(issue([key], "done_later", "Record it once it has happened."));
    return v;
  };
  const submittedOn = day("submittedOn");
  const returnedOn = day("returnedOn");
  const publishedOn = day("publishedOn");
  if (issues.length > 0) return { ok: false, issues };
  if (submittedOn === null) {
    if (returnedOn !== null || publishedOn !== null) {
      issues.push(issue(["submittedOn"], "empty", "Give the day it was submitted first."));
    }
  } else {
    if (completedOn === null) {
      issues.push(
        issue(
          ["submittedOn"],
          "not_completed",
          "Record the day the inventory was completed first.",
        ),
      );
    } else if (submittedOn < completedOn) {
      issues.push(
        issue(["submittedOn"], "out_of_order", "It is submitted once the inventory is completed."),
      );
    }
    if (returnedOn !== null && returnedOn < submittedOn) {
      issues.push(issue(["returnedOn"], "out_of_order", "It is returned after it is submitted."));
    }
    if (publishedOn !== null && publishedOn < submittedOn) {
      issues.push(issue(["publishedOn"], "out_of_order", "It is published after it is submitted."));
    }
    if (returnedOn !== null && publishedOn !== null) {
      issues.push(
        issue(
          ["returnedOn"],
          "sent_again",
          "One that was returned is sent again before it is published: give the day it was sent again and leave this empty.",
        ),
      );
    }
  }
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: Object.freeze({ submittedOn, returnedOn, publishedOn }) };
}

// ---------------------------------------------------------------------------
// The drafted repatriation statement

export interface NagpraStatementSource {
  readonly kind: NagpraDocumentKind;
  readonly title: string;
  readonly institution: string;
  readonly contact: string;
  readonly requestors: readonly string[];
  readonly receivedOn: string;
  readonly entries: readonly {
    readonly title: string | null;
    readonly individuals: number | null;
    readonly objects: number;
  }[];
}

/**
 * A draft of the repatriation statement (43 CFR 10.9(g), 10.10(h)) for staff
 * to edit: it gives up possession or control to every requestor, and a copy
 * goes to the Manager, National NAGPRA Program. Plain text; Oculus sends
 * nothing (D-004).
 */
export function draftRepatriationStatement(source: NagpraStatementSource): string {
  const or = (text: string) => (text.trim() === "" ? NAGPRA_DRAFT_GAP : text.trim());
  const who = or(source.requestors.map((r) => r.trim()).join("; "));
  const count = (n: number, one: string, many: string) =>
    `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
  const lines = source.entries.map((e) => {
    const name = or(e.title ?? "");
    return source.kind === "inventory"
      ? `- ${name} (${count(e.individuals ?? 0, "individual", "individuals")}, ${count(e.objects, "associated funerary object", "associated funerary objects")})`
      : `- ${name} (${count(e.objects, "object", "objects")})`;
  });
  return [
    `Repatriation Statement: ${or(source.institution)}`,
    "",
    `To: ${who}`,
    "Copy: Manager, National NAGPRA Program",
    `Date: ${NAGPRA_DRAFT_GAP}`,
    "",
    `Under 43 CFR ${source.kind === "inventory" ? "10.10(h)" : "10.9(g)"}, and in answer to the request for repatriation received on ${source.receivedOn}, ${or(source.institution)} relinquishes possession or control of the following to ${who}:`,
    ...(lines.length === 0 ? [`- ${NAGPRA_DRAFT_GAP}`] : lines),
    "",
    `They are listed in "${or(source.title)}".`,
    "",
    "We will consult with you on custody and on the physical transfer, and will document it. Information you identify as sensitive will be kept from public disclosure to the extent the law allows.",
    "",
    "CONTACT",
    or(source.contact),
  ].join("\n");
}
