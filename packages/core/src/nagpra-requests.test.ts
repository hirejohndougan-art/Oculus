// NAGPRA repatriation requests (T-171e): the days 43 CFR 10.1(f), 10.9(d) to
// (i) and 10.10(e) to (j) set, the order of the steps, competing requests and
// stays, and what is refused, late or free. Every day and name is invented.
import { describe, expect, it } from "vitest";
import {
  checkNagpraStep,
  draftRepatriationStatement,
  nagpraNoticeDue,
  nagpraRequestState,
  nagpraRivalStanding,
  nagpraStepOutcomes,
  validateNagpraNoticeDays,
  validateNagpraRequest,
  validateNagpraStep,
  type NagpraRequestContext,
  type NagpraRival,
  type NagpraStep,
} from "./nagpra-requests.js";
import { nagpraDeadlineDay } from "./nagpra.js";

const A = "a1111111-1111-4111-8111-111111111111";
const B = "b1111111-1111-4111-8111-111111111111";
const TODAY = "2028-12-29";

const summary = (extra: Partial<NagpraRequestContext> = {}): NagpraRequestContext => ({
  kind: "summary",
  receivedOn: "2026-03-02",
  summaryDeadline: "2025-09-02",
  noticePublishedOn: null,
  rivals: [],
  ...extra,
});
const inventory = (extra: Partial<NagpraRequestContext> = {}): NagpraRequestContext => ({
  kind: "inventory",
  receivedOn: "2026-03-02",
  summaryDeadline: null,
  noticePublishedOn: "2026-02-02",
  rivals: [],
  ...extra,
});
const step = (
  kind: NagpraStep["kind"],
  doneOn: string,
  outcome: string | null = null,
  extra: Partial<NagpraStep> = {},
): NagpraStep => ({
  kind,
  outcome,
  doneOn,
  resolvedOn: null,
  text: "Invented words.",
  lateReason: "",
  ...extra,
});
const rival = (countedOn: string | null, standing: NagpraRival["standing"] = "open") => ({
  id: B,
  countedOn,
  standing,
});

/** Records each step in turn, each checked; throws on a refusal. */
function through(ctx: NagpraRequestContext, steps: readonly NagpraStep[]) {
  const done: NagpraStep[] = [];
  for (const s of steps) {
    const r = checkNagpraStep(ctx, done, s, TODAY);
    if (!r.ok) throw new Error(`${s.kind} ${s.doneOn}: ${JSON.stringify(r.issues)}`);
    done.push(s);
  }
  return nagpraRequestState(ctx, done);
}
function refused(ctx: NagpraRequestContext, steps: readonly NagpraStep[], next: NagpraStep) {
  const r = checkNagpraStep(ctx, steps, next, TODAY);
  return r.ok ? "allowed" : r.issues[0]?.code;
}

describe("a summary's request (10.9)", () => {
  it("is answered within 90 days, counted from the summary's deadline when it came before (10.9(d)(1), (e))", () => {
    expect(nagpraRequestState(summary(), []).due).toEqual({
      step: "answer",
      earliest: null,
      // 31 May 2026 is a Sunday: the Monday (10.1(f)(1)).
      latest: "2026-06-01",
      rule: "10.9(e)",
    });
    const early = nagpraRequestState(summary({ summaryDeadline: "2026-05-01" }), []);
    expect(early.countedOn).toBe("2026-05-01");
    expect(early.due?.latest).toBe("2026-07-30");
    // The deadline's own day, not moved past a weekend.
    expect(nagpraDeadlineDay("summary", "acquired", "2026-02-15")).toBe("2026-08-15");
  });

  it("goes through the answer, the notice, its publication, the statement and the transfer, each on its days", () => {
    const ctx = summary();
    const answer = step("answer", "2026-04-01", "meets");
    expect(through(ctx, [answer])).toMatchObject({
      status: "notice_due",
      due: { step: "notice_submitted", latest: "2026-05-01", rule: "10.9(f)" },
    });
    const sent = step("notice_submitted", "2026-04-20");
    expect(through(ctx, [answer, sent])).toMatchObject({ status: "notice_out", due: null });
    // Returned: sent again within 14 days (10.9(f)(3)).
    const back = step("notice_returned", "2026-05-01");
    expect(through(ctx, [answer, sent, back]).due).toEqual({
      step: "notice_submitted",
      earliest: null,
      latest: "2026-05-15",
      rule: "10.9(f)(3)",
    });
    const again = step("notice_submitted", "2026-05-11");
    const out = step("notice_published", "2026-06-01");
    const published = [answer, sent, back, again, out];
    expect(through(ctx, published)).toMatchObject({
      status: "statement_due",
      due: { step: "statement", earliest: "2026-07-01", latest: "2026-08-31", rule: "10.9(g)" },
    });
    expect(refused(ctx, published, step("statement", "2026-06-30"))).toBe("too_early");
    const statement = step("statement", "2026-07-01");
    expect(through(ctx, [...published, statement])).toMatchObject({
      status: "transfer_due",
      allowed: ["transfer"],
      open: true,
    });
    expect(through(ctx, [...published, statement, step("transfer", "2026-07-15")])).toMatchObject({
      status: "repatriated",
      allowed: [],
      open: false,
    });
  });

  it("keeps a late step only with its reason, and marks it", () => {
    const ctx = summary();
    expect(refused(ctx, [], step("answer", "2026-06-01", "meets"))).toBe("allowed");
    expect(refused(ctx, [], step("answer", "2026-06-02", "meets"))).toBe("late_reason_needed");
    const late = step("answer", "2026-06-02", "meets", { lateReason: "The mail was held." });
    expect(checkNagpraStep(ctx, [], late, TODAY)).toEqual({ ok: true, value: { late: true } });
    expect(through(ctx, [late]).late).toEqual([true]);
  });

  it("refuses a step out of its order, before the one before it, or still to come", () => {
    const ctx = summary();
    expect(refused(ctx, [], step("statement", "2026-04-01"))).toBe("not_now");
    expect(refused(ctx, [], step("notice_submitted", "2026-04-01"))).toBe("not_now");
    expect(refused(ctx, [], step("answer", "2026-03-01", "meets"))).toBe("out_of_order");
    expect(refused(ctx, [], step("answer", "2029-01-01", "meets"))).toBe("done_later");
    // No statement without a published notice.
    const answered = [
      step("answer", "2026-04-01", "meets"),
      step("notice_submitted", "2026-04-02"),
    ];
    expect(refused(ctx, answered, step("statement", "2026-05-10"))).toBe("not_now");
  });

  it("may be answered again after more information, or refused by a right of possession", () => {
    const ctx = summary();
    const no = step("answer", "2026-04-01", "not_met");
    expect(through(ctx, [no])).toMatchObject({ status: "more_information", due: null });
    expect(through(ctx, [no, step("answer", "2026-12-01", "meets")]).due?.latest).toBe(
      "2026-12-31",
    );
    expect(through(ctx, [step("answer", "2026-04-01", "right_of_possession")]).status).toBe(
      "possession_asserted",
    );
    expect(nagpraStepOutcomes("inventory", "answer")).not.toContain("right_of_possession");
  });
});

describe("an inventory's request (10.10)", () => {
  it("waits for the notice's publication, then 30 days (10.10(f)(1), (g))", () => {
    const waiting = inventory({ noticePublishedOn: null });
    expect(nagpraRequestState(waiting, [])).toMatchObject({
      status: "waiting_notice",
      countedOn: null,
      due: null,
    });
    expect(refused(waiting, [], step("answer", "2026-04-01", "meets"))).toBe("notice_first");
    const early = inventory({ noticePublishedOn: "2026-04-01" });
    const state = nagpraRequestState(early, []);
    expect(state.countedOn).toBe("2026-04-01");
    expect(state.due).toEqual({
      step: "answer",
      earliest: "2026-05-01",
      latest: "2026-06-30",
      rule: "10.10(g)",
    });
    expect(refused(early, [], step("answer", "2026-04-30", "meets"))).toBe("too_early");
    expect(refused(early, [], step("answer", "2026-05-01", "meets"))).toBe("allowed");
  });

  it("sends the statement within 90 days of the answer, with no notice of intended repatriation (10.10(h))", () => {
    const state = through(inventory(), [step("answer", "2026-04-01", "meets")]);
    expect(state).toMatchObject({
      status: "statement_due",
      due: { step: "statement", latest: "2026-06-30", rule: "10.10(h)" },
    });
    expect(state.allowed).not.toContain("notice_submitted");
    expect(
      refused(
        inventory(),
        [step("answer", "2026-04-01", "meets")],
        step("statement", "2026-07-01"),
      ),
    ).toBe("late_reason_needed");
  });
});

describe("competing requests (10.9(h), 10.10(i))", () => {
  const answer = step("answer", "2026-04-10", "competing");
  const letter = step("competing_letter", "2026-04-13");

  it("stop the statement until a letter, then a decision within 180 days", () => {
    const ctx = inventory({ rivals: [rival("2026-04-02")] });
    expect(nagpraRequestState(ctx, []).due).toEqual({
      step: "competing_letter",
      earliest: null,
      latest: "2026-04-16",
      rule: "10.10(i)(2)",
    });
    const meets = [step("answer", "2026-04-10", "meets")];
    expect(nagpraRequestState(ctx, meets)).toMatchObject({ status: "competing", competing: [B] });
    expect(refused(ctx, meets, step("statement", "2026-04-20"))).toBe("competing_requests");
    expect(refused(ctx, [answer], step("determination", "2026-05-01", "chosen"))).toBe(
      "letter_first",
    );
    expect(through(ctx, [answer, letter]).due).toEqual({
      step: "determination",
      earliest: null,
      // 10 October 2026 is a Saturday and 12 October Columbus Day.
      latest: "2026-10-13",
      rule: "10.10(i)(3)",
    });
    expect(
      through(ctx, [answer, letter, step("determination", "2026-06-01", "chosen")]),
    ).toMatchObject({
      status: "statement_due",
      competing: [],
      due: { earliest: "2026-07-01", latest: "2026-08-31", rule: "10.10(i)(3)(i)" },
    });
    expect(
      through(ctx, [answer, letter, step("determination", "2026-06-01", "not_chosen")]),
    ).toMatchObject({ status: "not_chosen", open: false, allowed: [] });
  });

  it("give a summary's notice 30 days after the decision, or the statement 30 to 90 when it was already published", () => {
    const before = summary({ rivals: [rival("2026-04-02")] });
    const chosen = step("determination", "2026-06-01", "chosen");
    expect(through(before, [answer, letter, chosen])).toMatchObject({
      status: "notice_due",
      due: { latest: "2026-07-01", rule: "10.9(h)(4)(i)(B)" },
    });
    expect(
      through(before, [
        answer,
        letter,
        chosen,
        step("notice_submitted", "2026-06-05"),
        step("notice_published", "2026-07-01"),
      ]).due,
    ).toMatchObject({ earliest: "2026-07-31", rule: "10.9(h)(4)(i)(C)" });
    // Another request came once the notice was published (10.9(f)(5)).
    const published = [
      step("answer", "2026-04-01", "meets"),
      step("notice_submitted", "2026-04-02"),
      step("notice_published", "2026-05-01"),
    ];
    const after = summary({ rivals: [rival("2026-05-11")] });
    expect(nagpraRequestState(after, published).status).toBe("competing");
    expect(
      through(after, [...published, step("competing_letter", "2026-05-20"), chosen]).due,
    ).toEqual({
      step: "statement",
      earliest: "2026-07-01",
      latest: "2026-08-31",
      rule: "10.9(h)(4)(ii)(B)",
    });
  });

  it("start again for a request that came after the decision", () => {
    const steps = [answer, letter, step("determination", "2026-06-01", "chosen")];
    const ctx = inventory({ rivals: [rival("2026-04-02"), { ...rival("2026-06-10"), id: A }] });
    expect(nagpraRequestState(ctx, steps)).toMatchObject({
      status: "competing",
      competing: [A],
      due: { step: "competing_letter", latest: "2026-06-24" },
    });
  });

  it("need the other request on record, and never choose two or give the same items twice", () => {
    expect(refused(inventory(), [], answer)).toBe("no_competing_request");
    const chosenElsewhere = inventory({ rivals: [rival("2026-04-02", "chosen")] });
    expect(
      refused(chosenElsewhere, [answer, letter], step("determination", "2026-05-01", "chosen")),
    ).toBe("other_chosen");
    const gone = inventory({ rivals: [rival("2026-02-20", "sent")] });
    expect(refused(gone, [], step("answer", "2026-04-01", "meets"))).toBe("already_repatriated");
    expect(
      refused(gone, [step("answer", "2026-04-01", "meets")], step("statement", "2026-04-02")),
    ).toBe("already_repatriated");
  });

  it("compete only while they may still meet the criteria", () => {
    const ctx = inventory();
    expect(nagpraRivalStanding(ctx, [])).toEqual({ countedOn: "2026-03-02", standing: "open" });
    expect(nagpraRivalStanding(ctx, [step("answer", "2026-04-01", "not_met")])).toBeNull();
    expect(nagpraRivalStanding(ctx, [step("withdrawn", "2026-04-01")])).toBeNull();
    const meets = step("answer", "2026-04-01", "meets");
    expect(nagpraRivalStanding(ctx, [meets, step("statement", "2026-04-02")])?.standing).toBe(
      "sent",
    );
    // Once the other is found not to meet them, a request answered "competing" is answered on its own.
    expect(refused(inventory(), [answer], step("answer", "2026-05-01", "meets"))).toBe("allowed");
  });
});

it("a request that came after a step's day didn't compete that day", () => {
  const ctx = inventory({ rivals: [rival("2026-06-10")] });
  const meets = [step("answer", "2026-04-01", "meets")];
  expect(refused(ctx, meets, step("statement", "2026-06-09"))).toBe("allowed");
  expect(refused(ctx, meets, step("statement", "2026-06-10"))).toBe("competing_requests");
});

describe("a stay (10.9(i), 10.10(j))", () => {
  const meets = step("answer", "2026-04-01", "meets");
  const favoured = step("resolution", "2026-09-10", "favoured", { resolvedOn: "2026-09-01" });

  it("by a court stops everything until it is resolved, then runs 30 to 90 days from the letter", () => {
    const stay = step("stay", "2026-04-15", "court");
    const ctx = inventory();
    expect(through(ctx, [meets, stay])).toMatchObject({
      status: "stayed",
      due: null,
      allowed: ["resolution", "withdrawn"],
    });
    expect(refused(ctx, [meets, stay], step("statement", "2026-05-01"))).toBe("stayed");
    expect(refused(ctx, [meets, stay], { ...favoured, doneOn: "2026-09-16" })).toBe(
      "late_reason_needed",
    );
    const steps = [meets, stay, favoured];
    expect(through(ctx, steps).due).toEqual({
      step: "statement",
      earliest: "2026-10-10",
      latest: "2026-12-09",
      rule: "10.10(j)(1)(ii)",
    });
    // Only a court may direct an earlier day, and it is said.
    expect(refused(ctx, steps, step("statement", "2026-09-20"))).toBe("too_early");
    expect(
      refused(ctx, steps, step("statement", "2026-09-20", null, { lateReason: "Court order." })),
    ).toBe("allowed");
    expect(through(ctx, [meets, stay, { ...favoured, outcome: "not_favoured" }]).status).toBe(
      "not_chosen",
    );
  });

  it("follows competing requests nobody can be chosen between, and an agreement ends it", () => {
    const ctx = summary({ rivals: [rival("2026-04-02")] });
    const steps = [
      step("answer", "2026-04-10", "competing"),
      step("competing_letter", "2026-04-13"),
      step("determination", "2026-06-01", "undetermined"),
    ];
    expect(through(ctx, steps).status).toBe("stayed");
    expect(through(ctx, [...steps, favoured])).toMatchObject({
      status: "statement_due",
      due: { earliest: "2026-10-10", rule: "10.9(i)(2)(ii)" },
    });
    // No court, no earlier day.
    expect(
      refused(
        ctx,
        [...steps, favoured],
        step("statement", "2026-09-20", null, { lateReason: "They agreed." }),
      ),
    ).toBe("too_early");
  });

  it("for a study comes before the notice is published and ends with a notice within 30 days", () => {
    const study = step("stay", "2026-04-15", "study");
    const ended = step("resolution", "2026-09-10", "study_ended", { resolvedOn: "2026-09-01" });
    expect(through(summary(), [meets, study, ended])).toMatchObject({
      status: "notice_due",
      due: { latest: "2026-10-01", rule: "10.9(i)(3)(iii)" },
    });
    expect(refused(inventory(), [meets], study)).toBe("study_too_late");
    const unpublished = inventory({ noticePublishedOn: null });
    expect(through(unpublished, [study, ended])).toMatchObject({
      status: "waiting_notice",
      due: { step: "notice_of_completion", latest: "2026-10-01", rule: "10.10(j)(3)(iii)" },
    });
    expect(refused(summary(), [meets, study], favoured)).toBe("wrong_resolution");
  });
});

describe("a notice's last day after a stay or a decision (S-1761)", () => {
  const meets = step("answer", "2026-04-15", "meets");
  const study = step("stay", "2026-04-25", "study");
  const ended = step("resolution", "2026-09-10", "study_ended", { resolvedOn: "2026-09-01" });

  it("counts from the study's end, not from a return before the stay", () => {
    const steps = [
      meets,
      step("notice_submitted", "2026-04-16"),
      step("notice_returned", "2026-04-20"),
      study,
      ended,
    ];
    expect(through(summary(), steps)).toMatchObject({
      status: "notice_due",
      due: { latest: "2026-10-01", rule: "10.9(i)(3)(iii)" },
    });
    expect(refused(summary(), steps, step("notice_submitted", "2026-09-15"))).toBe("allowed");
    // Returned after the study: 14 days from then.
    expect(
      through(summary(), [
        ...steps,
        step("notice_submitted", "2026-09-15"),
        step("notice_returned", "2026-09-21"),
      ]).due,
    ).toMatchObject({ latest: "2026-10-05", rule: "10.9(f)(3)" });
  });

  it("counts from a decision or an answer made after the study ended", () => {
    const ctx = summary({ rivals: [rival("2026-04-02")] });
    expect(
      through(ctx, [
        step("answer", "2026-04-10", "competing"),
        step("competing_letter", "2026-04-13"),
        study,
        ended,
        step("determination", "2026-10-05", "chosen"),
      ]),
    ).toMatchObject({
      status: "notice_due",
      due: { latest: "2026-11-04", rule: "10.9(h)(4)(i)(B)" },
    });
    const late = step("answer", "2026-10-06", "meets", { lateReason: "The study stayed it." });
    expect(through(summary(), [study, ended, late]).due).toMatchObject({
      latest: "2026-11-05",
      rule: "10.9(f)",
    });
  });
});

describe("what is sent is checked", () => {
  it("a request names its day, who asks and what for, each once", () => {
    const good = validateNagpraRequest({
      receivedOn: "2026-03-02",
      parties: [A],
      records: [B],
      support: "  Invented support. ",
    });
    expect(good).toMatchObject({
      ok: true,
      value: { support: "Invented support.", sensitive: "" },
    });
    const codes = (v: unknown) => {
      const r = validateNagpraRequest(v);
      return r.ok ? [] : r.issues.map((i) => i.code);
    };
    expect(codes({ receivedOn: "soon", parties: [], records: [B, B], more: 1 })).toEqual([
      "unknown_field",
      "invalid_day",
      "invalid_parties",
      "invalid_records",
    ]);
    expect(codes("x")).toEqual(["invalid_request"]);
  });

  it("a step gives its outcome, its day, and the words the rule asks for", () => {
    const codes = (kind: "summary" | "inventory", v: unknown) => {
      const r = validateNagpraStep(kind, v);
      return r.ok ? [] : r.issues.map((i) => i.code);
    };
    const day = { doneOn: "2026-04-01" };
    expect(codes("summary", { kind: "answer", outcome: "meets", ...day })).toEqual([]);
    expect(codes("summary", { kind: "answer", outcome: "not_met", ...day })).toEqual(["empty"]);
    expect(
      codes("inventory", { kind: "answer", outcome: "right_of_possession", text: "x", ...day }),
    ).toEqual(["invalid_outcome"]);
    expect(codes("summary", { kind: "transfer", ...day })).toEqual(["invalid_kind"]);
    expect(codes("summary", { kind: "statement", outcome: "meets", ...day })).toEqual([
      "not_needed",
    ]);
    expect(
      codes("summary", { kind: "resolution", outcome: "favoured", text: "x", ...day }),
    ).toEqual(["invalid_day"]);
    expect(
      codes("summary", {
        kind: "resolution",
        outcome: "favoured",
        text: "x",
        resolvedOn: "2026-04-02",
        ...day,
      }),
    ).toEqual(["before_resolution"]);
  });
});

describe("the notice of inventory completion's days (10.10(e))", () => {
  const none = { submittedOn: null, returnedOn: null, publishedOn: null };
  it("is due 6 months after completion, 14 days after a return, and never once sent", () => {
    expect(nagpraNoticeDue(null, none)).toBeNull();
    expect(nagpraNoticeDue("2026-01-05", none)).toBe("2026-07-06");
    expect(nagpraNoticeDue("2026-01-05", { ...none, submittedOn: "2026-02-02" })).toBeNull();
    expect(
      nagpraNoticeDue("2026-01-05", {
        ...none,
        submittedOn: "2026-02-02",
        returnedOn: "2026-02-20",
      }),
    ).toBe("2026-03-06");
  });
  it("keeps its days in order", () => {
    const codes = (v: unknown, completed: string | null = "2026-01-05") => {
      const r = validateNagpraNoticeDays(v, completed, "2026-06-01");
      return r.ok ? [] : r.issues.map((i) => i.code);
    };
    expect(codes({ submittedOn: "2026-02-02", publishedOn: "2026-03-02" })).toEqual([]);
    expect(codes({ publishedOn: "2026-03-02" })).toEqual(["empty"]);
    expect(codes({ submittedOn: "2026-02-02" }, null)).toEqual(["not_completed"]);
    expect(codes({ submittedOn: "2026-01-02" })).toEqual(["out_of_order"]);
    expect(codes({ submittedOn: "2026-02-02", publishedOn: "2026-02-01" })).toEqual([
      "out_of_order",
    ]);
    expect(codes({ submittedOn: "2026-06-02" })).toEqual(["done_later"]);
    expect(
      codes({ submittedOn: "2026-02-02", returnedOn: "2026-02-20", publishedOn: "2026-03-02" }),
    ).toEqual(["sent_again"]);
  });
});

it("drafts the statement to every requestor, with its items and its section", () => {
  const text = draftRepatriationStatement({
    kind: "inventory",
    title: "Invented Valley inventory",
    institution: "Invented Museum",
    contact: "",
    requestors: ["Invented Tribe", "Invented Band"],
    receivedOn: "2026-03-02",
    entries: [{ title: "Invented lot 4", individuals: 1, objects: 2 }],
  });
  expect(text).toContain("To: Invented Tribe; Invented Band");
  expect(text).toContain("43 CFR 10.10(h)");
  expect(text).toContain("- Invented lot 4 (1 individual, 2 associated funerary objects)");
  expect(text).toContain("Manager, National NAGPRA Program");
  expect(text).toContain("CONTACT\n[to be completed by staff]");
});
