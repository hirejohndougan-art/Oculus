// T-171c2: reminders ahead of NAGPRA deadlines, and the drafted notices staff edit.
import { describe, expect, it } from "vitest";
import {
  NAGPRA_DRAFT_GAP,
  daysFrom,
  draftNoticeOfIntendedRepatriation,
  draftNoticeOfInventoryCompletion,
  nagpraReminder,
  type NagpraNoticeSource,
} from "./nagpra.js";

describe("daysFrom", () => {
  it("counts calendar days across months and leap years", () => {
    expect(daysFrom("2028-02-28", "2028-03-01")).toBe(2);
    expect(daysFrom("2027-02-28", "2027-03-01")).toBe(1);
    expect(daysFrom("2026-12-21", "2026-12-20")).toBe(-1);
    expect(daysFrom("2026-03-07", "2026-03-09")).toBe(2);
  });

  it("refuses what is not a day", () => {
    expect(() => daysFrom("2026-13-01", "2026-12-01")).toThrow(TypeError);
  });
});

describe("nagpraReminder", () => {
  const today = "2026-12-21";
  it("is overdue once the deadline has passed", () => {
    expect(nagpraReminder("2026-12-20", today)).toBe("overdue");
  });
  it("reminds within 30 days, the deadline day included", () => {
    expect(nagpraReminder(today, today)).toBe("within_30_days");
    expect(nagpraReminder("2027-01-20", today)).toBe("within_30_days");
  });
  it("reminds within 90 days, then not at all", () => {
    expect(nagpraReminder("2027-01-21", today)).toBe("within_90_days");
    expect(nagpraReminder("2027-03-21", today)).toBe("within_90_days");
    expect(nagpraReminder("2027-03-22", today)).toBeNull();
  });
  it("has none once the deadline is met", () => {
    expect(nagpraReminder("2026-01-01", today, true)).toBeNull();
  });
});

const INVENTORY: NagpraNoticeSource = {
  kind: "inventory",
  title: "Brazos River survey, 1938",
  description: "",
  location: "Brazoria County, Texas",
  acquisition: "Donated by the excavator's family in 1971.",
  hazards: "",
  entries: [
    { title: "Burial 1", individuals: 1, objects: 3, determination: "reasonably_identified" },
    { title: null, individuals: 2, objects: 0, determination: null },
  ],
  institution: "Dickinson Historical Society",
  contact: "",
};

describe("draftNoticeOfInventoryCompletion", () => {
  const text = draftNoticeOfInventoryCompletion(INVENTORY);
  it("names the institution, the abstract and the totals", () => {
    expect(text.split("\n")[0]).toBe(
      "Notice of Inventory Completion: Dickinson Historical Society",
    );
    expect(text).toContain("Where they were removed: Brazoria County, Texas");
    expect(text).toContain(
      "In all: 3 individuals of Native American ancestry and 3 associated funerary objects.",
    );
  });
  it("lists each determination, and marks what staff still write", () => {
    expect(text).toContain(
      "- Burial 1 (1 individual, 3 associated funerary objects): cultural affiliation is reasonably identified.",
    );
    expect(text).toContain(`no determination made yet ${NAGPRA_DRAFT_GAP}`);
    expect(text).toContain(
      `Hazardous substances known to have been used to treat them: ${NAGPRA_DRAFT_GAP}`,
    );
    expect(text.trimEnd().endsWith(NAGPRA_DRAFT_GAP)).toBe(true);
  });
});

describe("draftNoticeOfIntendedRepatriation", () => {
  it("counts a summary's cultural items, with no individuals", () => {
    const text = draftNoticeOfIntendedRepatriation({
      ...INVENTORY,
      kind: "summary",
      description: "About 40 objects.",
      contact: "Registrar, PO Box 1, Dickinson, TX",
      entries: [{ title: "Pipe", individuals: null, objects: 1, determination: null }],
    });
    expect(text).toContain("intends to repatriate 1 cultural item (unassociated");
    expect(text).toContain("- Pipe (1 object):");
    expect(text).not.toContain("individual");
    expect(text).toContain("About 40 objects.");
    expect(text.trimEnd().endsWith("Registrar, PO Box 1, Dickinson, TX")).toBe(true);
  });
  it("still drafts with no entries yet", () => {
    const text = draftNoticeOfIntendedRepatriation({ ...INVENTORY, entries: [] });
    expect(text).toContain(`DETERMINATIONS\n- ${NAGPRA_DRAFT_GAP}`);
    expect(text).toContain("0 individuals");
  });
});
