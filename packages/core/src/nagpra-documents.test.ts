// Federal business days and the NAGPRA summaries' and inventories' deadlines
// and checks (T-171c1, D-607). Everything here is invented.
import { describe, expect, it } from "vitest";
import {
  NAGPRA_DOCUMENT_CATEGORIES,
  addDays,
  addMonths,
  federalHolidays,
  isFederalNonBusinessDay,
  nagpraDueDay,
  nextFederalBusinessDay,
  noticeOfCompletionDue,
  validateNagpraDocument,
  validateNagpraDocumentItem,
  validateNagpraExtension,
} from "./nagpra.js";

const codes = (r: { ok: boolean; issues?: readonly { code: string }[] }) =>
  r.ok ? [] : (r.issues ?? []).map((i) => i.code);

describe("Federal holidays (5 U.S.C. 6103)", () => {
  it("lists 2026's observed days", () => {
    expect(federalHolidays(2026)).toEqual([
      "2026-01-01",
      "2026-01-19",
      "2026-02-16",
      "2026-05-25",
      "2026-06-19",
      "2026-07-03",
      "2026-09-07",
      "2026-10-12",
      "2026-11-11",
      "2026-11-26",
      "2026-12-25",
    ]);
  });

  it("moves Saturday's holidays to Friday and Sunday's to Monday", () => {
    const y2027 = federalHolidays(2027);
    expect(y2027).toContain("2027-06-18"); // Juneteenth on a Saturday
    expect(y2027).toContain("2027-07-05"); // Independence Day on a Sunday
    expect(y2027).toContain("2027-12-24"); // Christmas on a Saturday
    // 1 January 2028 is a Saturday: observed on 31 December 2027.
    expect(y2027).toContain("2027-12-31");
    expect(federalHolidays(2028)).not.toContain("2027-12-31");
    expect(federalHolidays(2028)[0]).toBe("2028-01-17");
  });

  it("keeps each rule's first year", () => {
    expect(federalHolidays(2020).some((d) => d.endsWith("-06-19"))).toBe(false);
    expect(federalHolidays(2021)).toContain("2021-06-18");
    expect(federalHolidays(1985)).toHaveLength(9);
    expect(federalHolidays(1986)).toContain("1986-01-20");
  });

  it("works out each Monday and Thursday holiday on its weekday", () => {
    for (let year = 2024; year <= 2035; year += 1) {
      const days = federalHolidays(year).map((d) => new Date(`${d}T00:00:00Z`).getUTCDay());
      for (const wd of days) expect(wd).toBeGreaterThanOrEqual(1);
      for (const wd of days) expect(wd).toBeLessThanOrEqual(5);
      // A Saturday 1 January moves into the year before (2028, 2033).
      const expected = [2027, 2032].includes(year) ? 12 : [2028, 2033].includes(year) ? 10 : 11;
      expect(federalHolidays(year)).toHaveLength(expected);
    }
  });

  it("rolls a deadline past weekends and holidays", () => {
    expect(isFederalNonBusinessDay("2026-12-19")).toBe(true);
    expect(isFederalNonBusinessDay("2026-12-25")).toBe(true);
    expect(isFederalNonBusinessDay("2026-12-16")).toBe(false);
    expect(nextFederalBusinessDay("2026-12-16")).toBe("2026-12-16");
    expect(nextFederalBusinessDay("2026-07-03")).toBe("2026-07-06");
    expect(nextFederalBusinessDay("2027-12-24")).toBe("2027-12-27");
    expect(nextFederalBusinessDay("2027-12-31")).toBe("2028-01-03");
    expect(() => nextFederalBusinessDay("2026-02-30")).toThrow();
  });

  it("adds days and months", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(addMonths("2026-08-31", 6)).toBe("2027-02-28");
    expect(addMonths("2027-08-31", 6)).toBe("2028-02-29");
    expect(addMonths("2024-02-29", 12)).toBe("2025-02-28");
    expect(addMonths("2026-11-15", 24)).toBe("2028-11-15");
    expect(() => addMonths("9999-01-01", 60)).toThrow();
    expect(() => addDays("9999-12-31", 1)).toThrow();
  });
});

describe("deadlines (10.9(c), 10.10(d))", () => {
  it("gives a summary 6 months or 3 years", () => {
    expect(nagpraDueDay("summary", "acquired", "2026-03-02")).toBe("2026-09-02");
    expect(nagpraDueDay("summary", "located", "2026-01-04")).toBe("2026-07-06"); // 4 July, a Saturday, observed Friday 3; 4 Jan + 6 months = Sat 4 Jul → Mon 6
    expect(nagpraDueDay("summary", "federal_funds", "2026-12-16")).toBe("2029-12-17"); // a Sunday
  });

  it("gives an inventory 2 years, 5 years, or 10 January 2029", () => {
    expect(nagpraDueDay("inventory", "acquired", "2026-11-11")).toBe("2028-11-13"); // Veterans Day on a Saturday is observed Friday the 10th; the 11th is a Saturday
    expect(nagpraDueDay("inventory", "federal_funds", "2026-12-16")).toBe("2031-12-16");
    expect(nagpraDueDay("inventory", "submitted_before_2024", null)).toBe("2029-01-10");
    expect(() => nagpraDueDay("summary", "submitted_before_2024", null)).toThrow();
  });

  it("gives the notice of inventory completion 6 months", () => {
    expect(noticeOfCompletionDue("2026-06-25")).toBe("2026-12-28"); // Christmas Friday, then a weekend
  });

  it("lists each kind's mark categories", () => {
    expect(NAGPRA_DOCUMENT_CATEGORIES.inventory).toContain("human_remains");
    expect(NAGPRA_DOCUMENT_CATEGORIES.inventory).not.toContain("sacred_object");
    expect(NAGPRA_DOCUMENT_CATEGORIES.summary).toContain("cultural_patrimony");
    expect(NAGPRA_DOCUMENT_CATEGORIES.summary).not.toContain("human_remains");
  });
});

describe("checks", () => {
  it("checks a document's fields", () => {
    const ok = validateNagpraDocument("summary", {
      title: "  Invented Valley holdings ",
      situation: "acquired",
      situationOn: "2026-03-02",
      description: "About 40 objects.\r\nBaskets.",
    });
    expect(ok.ok && ok.value).toMatchObject({
      title: "Invented Valley holdings",
      description: "About 40 objects.\nBaskets.",
      hazards: "",
    });
    expect(
      codes(validateNagpraDocument("summary", { title: "x", situation: "submitted_before_2024" })),
    ).toContain("invalid_situation");
    expect(
      codes(
        validateNagpraDocument("inventory", { title: "x", situation: "submitted_before_2024" }),
      ),
    ).toEqual([]);
    expect(
      codes(
        validateNagpraDocument("inventory", {
          title: "x",
          situation: "submitted_before_2024",
          situationOn: "2020-01-01",
        }),
      ),
    ).toEqual(["not_needed"]);
    expect(
      codes(validateNagpraDocument("inventory", { title: "", situation: "acquired" })),
    ).toEqual(["empty", "invalid_day"]);
    expect(
      codes(
        validateNagpraDocument("summary", {
          title: "a\nb",
          situation: "located",
          situationOn: "2026-01-01",
        }),
      ),
    ).toEqual(["invalid_text"]);
    expect(
      codes(
        validateNagpraDocument("summary", {
          title: "x",
          situation: "located",
          situationOn: "2026-01-01",
          kind: "x",
        }),
      ),
    ).toEqual(["unknown_field"]);
    expect(codes(validateNagpraDocument("summary", null))).toEqual(["invalid_document"]);
  });

  it("checks an entry for its kind", () => {
    const inv = validateNagpraDocumentItem("inventory", {
      individuals: 2,
      objects: 5,
      determination: "reasonably_identified",
    });
    expect(inv.ok && inv.value).toEqual({
      individuals: 2,
      objects: 5,
      determination: "reasonably_identified",
      note: "",
    });
    const sum = validateNagpraDocumentItem("summary", { objects: 3 });
    expect(sum.ok && sum.value).toEqual({
      individuals: null,
      objects: 3,
      determination: null,
      note: "",
    });
    expect(codes(validateNagpraDocumentItem("summary", { individuals: 1 }))).toEqual([
      "unknown_field",
    ]);
    expect(codes(validateNagpraDocumentItem("inventory", { individuals: -1 }))).toEqual([
      "invalid_count",
    ]);
    expect(codes(validateNagpraDocumentItem("inventory", { objects: 1.5 }))).toEqual([
      "invalid_count",
    ]);
    expect(codes(validateNagpraDocumentItem("inventory", { determination: "maybe" }))).toEqual([
      "invalid_determination",
    ]);
  });

  it("checks an extension", () => {
    const ext = validateNagpraExtension({
      requestedOn: "2028-10-01",
      agreedBy: ["Invented Tribe A", " Invented Tribe B "],
      plan: "Finish the inventory by spring.",
    });
    expect(ext.ok && ext.value).toEqual({
      requestedOn: "2028-10-01",
      agreedBy: ["Invented Tribe A", "Invented Tribe B"],
      plan: "Finish the inventory by spring.",
      funding: "",
    });
    expect(
      codes(validateNagpraExtension({ requestedOn: "2028-10-01", agreedBy: [], plan: "x" })),
    ).toEqual(["invalid_parties"]);
    expect(
      codes(validateNagpraExtension({ requestedOn: "2028-10-01", agreedBy: ["A", "a"], plan: "" })),
    ).toEqual(["duplicate", "empty"]);
    expect(
      codes(validateNagpraExtension({ requestedOn: "x", agreedBy: ["A"], plan: "p" })),
    ).toEqual(["invalid_day"]);
  });
});
