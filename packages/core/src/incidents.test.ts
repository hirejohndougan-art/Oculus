// Damage and loss rules (S-628, D-673): an incident checked with every
// problem named where it is, closed only once everyone listed was told, and
// the description for the police under Object ID's headings. Everything is
// invented.
import { describe, expect, it } from "vitest";
import {
  MAX_INCIDENT_OBJECTS,
  OBJECT_ID_FIELDS,
  OBJECT_ID_KEYS,
  checkIncident,
  checkObjectDescription,
} from "./incidents.js";

const TODAY = "2026-12-23";
const CUP = "11111111-1111-4111-8111-111111111111";
const LOAN = "22222222-2222-4222-8222-222222222222";
const GOOD = {
  kind: "theft",
  summary: " Case forced overnight. ",
  happenedOn: "2026-12-22",
  reportedBy: "Ada Invented",
  objects: [{ recordId: CUP, outcome: "missing" }],
  told: [{ name: "Invented lender", as: "lender", loanId: LOAN }],
};
const problems = (input: Record<string, unknown>) => {
  const r = checkIncident(input, TODAY);
  return r.ok ? [] : r.issues.map((i) => `${i.path.join(".")}:${i.code}`);
};

describe("an incident", () => {
  it("is open until said otherwise, its texts trimmed", () => {
    expect(checkIncident(GOOD, TODAY)).toEqual({
      ok: true,
      value: {
        kind: "theft",
        status: "open",
        summary: "Case forced overnight.",
        happenedOn: "2026-12-22",
        reportedBy: "Ada Invented",
        howFound: "",
        objects: [{ recordId: CUP, outcome: "missing", note: "" }],
        cause: "",
        done: "",
        lessons: "",
        told: [{ name: "Invented lender", as: "lender", loanId: LOAN, toldOn: null, note: "" }],
      },
    });
  });

  it("closes only when everyone listed was told", () => {
    expect(problems({ ...GOOD, status: "closed" })).toEqual(["status:untold"]);
    const told = [{ ...GOOD.told[0], toldOn: "2026-12-23" }];
    expect(problems({ ...GOOD, status: "closed", told })).toEqual([]);
  });

  it("names every problem where it is", () => {
    expect(
      problems({
        kind: "ghosts",
        status: "lost",
        summary: "a\nb",
        happenedOn: "2026-12-24",
        reportedBy: "",
        objects: [{ recordId: "cup", outcome: "gone" }, "cup"],
        told: [
          { as: "friend", loanId: "x", toldOn: "2027-01-01" },
          { name: "A", phone: "1" },
        ],
      }),
    ).toEqual([
      "kind:invalid_choice",
      "status:invalid_choice",
      "summary:line_break",
      "happenedOn:invalid_date",
      "reportedBy:required",
      "objects.0.recordId:invalid_id",
      "objects.0.outcome:invalid_choice",
      "objects.1:invalid_row",
      "told.0.name:required",
      "told.0.loanId:invalid_id",
      "told.0.toldOn:invalid_date",
      "told.0.as:invalid_choice",
      "told.1:invalid_row",
    ]);
    expect(problems({ ...GOOD, objects: [] })).toEqual(["objects:required"]);
    expect(problems({ ...GOOD, objects: [GOOD.objects[0], GOOD.objects[0]] })).toEqual([
      "objects:duplicate",
    ]);
    const many = Array.from({ length: MAX_INCIDENT_OBJECTS + 1 }, () => GOOD.objects[0]);
    expect(problems({ ...GOOD, objects: many })).toEqual(["objects:invalid_list"]);
  });
});

describe("a description for the police", () => {
  it("has every heading, empty when not given", () => {
    const r = checkObjectDescription({ type: " Cup ", materials: "Silver" });
    expect(r.ok && r.value).toMatchObject({ type: "Cup", materials: "Silver", maker: "" });
    expect(r.ok && Object.keys(r.value)).toEqual([...OBJECT_ID_KEYS]);
    expect(checkObjectDescription({ type: 5 }).ok).toBe(false);
    expect(Object.keys(OBJECT_ID_FIELDS)).toEqual(OBJECT_ID_KEYS.filter((k) => k !== "title"));
  });
});
