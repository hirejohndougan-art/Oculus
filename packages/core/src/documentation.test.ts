// Documentation plans, collections reviews and audits (S-633, D-680): the
// pure rules. Everything is invented.
import { describe, expect, it } from "vitest";
import {
  BACKLOG_MEASURES,
  DOCUMENTATION_PROCEDURES,
  checkAudit,
  checkPlan,
  checkProject,
  checkReview,
  checkReviewResult,
  isDocumentationDay,
  mayCheck,
  projectPercent,
} from "./documentation.js";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const codes = (r: {
  ok: boolean;
  issues?: readonly { code: string; path: readonly unknown[] }[];
}) => (r.issues ?? []).map((i) => `${i.path.join(".")}:${i.code}`);

describe("a documentation plan", () => {
  it("trims and keeps a good one, and finds every problem of a bad one", () => {
    expect(
      checkPlan({ title: " Backlog 2027 ", objectives: "a\r\nb", startsOn: "2027-01-01" }),
    ).toEqual({
      ok: true,
      value: {
        title: "Backlog 2027",
        objectives: "a\nb",
        startsOn: "2027-01-01",
        endsOn: null,
        closed: false,
      },
    });
    expect(
      codes(checkPlan({ title: "a\nb", startsOn: "2027-02-30", endsOn: "soon", closed: 1 })),
    ).toEqual([
      "title:line_break",
      "startsOn:invalid_date",
      "endsOn:invalid_date",
      "closed:invalid_choice",
    ]);
    expect(codes(checkPlan({ title: "", startsOn: "2027-02-02", endsOn: "2027-02-01" }))).toEqual([
      "title:required",
      "endsOn:before_start",
    ]);
    expect(isDocumentationDay("2028-02-29")).toBe(true);
    expect(isDocumentationDay("2027-02-29")).toBe(false);
  });

  it("checks a project, and refuses a typed count for a counted backlog", () => {
    expect(
      checkProject({
        title: "Find places",
        procedure: "location",
        measure: "no_place",
        target: 10,
      }),
    ).toMatchObject({ ok: true, value: { doneCount: 0, state: "planned", ownerId: null } });
    expect(
      codes(
        checkProject({
          title: "x",
          procedure: "dusting",
          measure: "no_place",
          target: -1,
          doneCount: 4,
          ownerId: "me",
          dueOn: "2027",
          state: "maybe",
        }),
      ),
    ).toEqual([
      "procedure:invalid_choice",
      "target:invalid_number",
      "doneCount:counted",
      "ownerId:invalid_user",
      "dueOn:invalid_date",
      "state:invalid_choice",
    ]);
    expect(codes(checkProject({ title: "x", procedure: "other", measure: "toString" }))).toEqual([
      "measure:invalid_choice",
    ]);
  });

  it("gives every counted backlog one of the procedures", () => {
    for (const p of Object.values(BACKLOG_MEASURES)) expect(DOCUMENTATION_PROCEDURES).toContain(p);
  });

  it("reads progress from the backlog's fall, or from the number done", () => {
    const counted = { measure: "no_place" as const, target: 10, doneCount: 0 };
    expect(projectPercent(counted, 110, 60)).toBe(50);
    expect(projectPercent(counted, 110, 10)).toBe(100);
    expect(projectPercent(counted, 110, 200)).toBe(0);
    expect(projectPercent(counted, 5, 12)).toBe(0);
    expect(projectPercent(counted, 110, undefined)).toBeNull();
    const typed = { measure: null, target: 40, doneCount: 10 };
    expect(projectPercent(typed, 0, undefined)).toBe(25);
    expect(projectPercent({ ...typed, doneCount: 90 }, 0, undefined)).toBe(100);
    expect(projectPercent({ ...typed, target: 0 }, 0, undefined)).toBeNull();
  });
});

describe("a collections review", () => {
  const criteria = [
    { label: "Relevance", max: 5 },
    { label: "Condition", max: 3 },
  ];
  it("needs a method and criteria, each named once with a highest score", () => {
    const good = checkReview({
      title: "Toys",
      method: "Score each toy.",
      criteria,
      startsOn: "2027-01-01",
    });
    expect(good).toMatchObject({ ok: true, value: { criteria, recommendations: "" } });
    expect(
      codes(
        checkReview({
          title: "Toys",
          method: "",
          startsOn: "2027-01-01",
          criteria: [{ label: "A", max: 5 }, { label: "a", max: 0 }, "x"],
        }),
      ),
    ).toEqual([
      "method:required",
      "criteria.1.max:invalid_number",
      "criteria.1.label:repeated",
      "criteria.2.label:required",
      "criteria.2.max:invalid_number",
    ]);
    expect(
      codes(checkReview({ title: "T", method: "m", startsOn: "2027-01-01", criteria: [] })),
    ).toEqual(["criteria:invalid_list"]);
  });

  it("scores a record within each criterion's range, today or earlier", () => {
    const result = {
      recordId: A,
      scores: [5, 0],
      recommendation: "keep",
      reviewedOn: "2027-01-02",
    };
    expect(checkReviewResult(result, criteria, "2027-01-02")).toMatchObject({ ok: true });
    for (const scores of [[6, 0], [5], [5, 0, 1], [5, 0.5], [-1, 0], "50"]) {
      expect(codes(checkReviewResult({ ...result, scores }, criteria, "2027-01-02"))).toEqual([
        "scores:invalid_scores",
      ]);
    }
    expect(
      codes(checkReviewResult({ ...result, recommendation: "sell" }, criteria, "2027-01-01")),
    ).toEqual(["recommendation:invalid_choice", "reviewedOn:in_future"]);
  });
});

describe("an audit", () => {
  it("says what is checked and its scope", () => {
    expect(checkAudit({ title: "Vault", area: "location", scope: "The vault" }).ok).toBe(true);
    expect(codes(checkAudit({ title: "", area: "all", scope: " " }))).toEqual([
      "title:required",
      "scope:required",
      "area:invalid_choice",
    ]);
  });

  it("is never checked by someone whose work it is", () => {
    expect(mayCheck(A, [B])).toBe(true);
    expect(mayCheck(A, [B, A])).toBe(false);
    expect(mayCheck(A, [])).toBe(true);
  });
});
