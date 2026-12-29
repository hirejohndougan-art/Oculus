// The record editor's model (T-046): form values to drafts and back, issue
// paths to fields, the workflow moves offered per ability, and the only two
// places a link is built from data (http/https web addresses and record IDs).
import { describe, expect, it } from "vitest";
import {
  differenceLabel,
  draftDifferences,
  draftOf,
  formValueOf,
  issueTarget,
  issuesByTarget,
  issuesIn,
  newDraft,
  onlyHoldsNumbers,
  offeredMoves,
  recordDraft,
  recordPath,
  safeHref,
  sameDraft,
  shortWhenText,
  storedValueOf,
  valueText,
  type FieldDefinition,
  type FieldTemplate,
  type StoredRecord,
} from "./model";

const field = (
  key: string,
  kind: FieldDefinition["kind"],
  extra: Partial<FieldDefinition> = {},
): FieldDefinition => ({
  key,
  label: key,
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});

const TEMPLATE: FieldTemplate = {
  key: "t-object",
  label: "Object",
  appliesTo: ["object"],
  fields: [
    field("note", "text"),
    field("story", "long_text"),
    field("subjects", "controlled_term", { repeatable: true }),
    field("rights", "rights"),
  ],
};

const RECORD: StoredRecord = {
  id: "11111111-1111-4111-8111-111111111111",
  organizationId: "00000000-0000-4000-8000-00000000000a",
  kind: "object",
  title: "An invented lantern",
  templateKey: "t-object",
  createdAt: "2026-11-24T10:00:00.000Z",
  updatedAt: "2026-11-24T10:00:00.000Z",
  fields: {
    note: "Tin.",
    subjects: [{ label: "Lanterns", vocabulary: "lcsh" }],
    leftover: "From an older template.",
  },
};

describe("form values", () => {
  it("reads stored values into the form and writes back only what holds something", () => {
    const draft = draftOf(RECORD, TEMPLATE);
    expect(draft.fields.note).toBe("Tin.");
    expect(draft.fields.subjects).toEqual([{ label: "Lanterns", uri: "", vocabulary: "lcsh" }]);
    expect(draft.fields.rights).toEqual({ uri: "", note: "" });
    expect(recordDraft(draft, TEMPLATE, RECORD)).toEqual({
      kind: "object",
      title: "An invented lantern",
      templateKey: "t-object",
      fields: {
        // Kept unchanged so a save never drops it silently.
        leftover: "From an older template.",
        note: "Tin.",
        subjects: [{ label: "Lanterns", vocabulary: "lcsh" }],
      },
    });
    expect(sameDraft(draft, draftOf(RECORD, TEMPLATE), TEMPLATE)).toBe(true);
    expect(sameDraft({ ...draft, title: "Changed" }, draft, TEMPLATE)).toBe(false);
  });

  it("drops empty entries of a repeatable field and trims one-line text", () => {
    const f = field("subjects", "controlled_term", { repeatable: true });
    expect(
      storedValueOf(f, [
        { label: " Lanterns ", uri: "", vocabulary: "" },
        { label: "", uri: "", vocabulary: "" },
      ]),
    ).toEqual([{ label: "Lanterns" }]);
    expect(storedValueOf(f, [{ label: "", uri: "", vocabulary: "" }])).toBeUndefined();
    expect(storedValueOf(field("note", "text"), "  ")).toBeUndefined();
    expect(storedValueOf(field("story", "long_text"), "Line one\n")).toBe("Line one\n");
    expect(formValueOf(f, undefined)).toEqual([{ label: "", uri: "", vocabulary: "" }]);
  });

  it("makes a new record's form and the kind's own properties", () => {
    const unit = newDraft("archival_unit", { ...TEMPLATE, appliesTo: ["archival_unit"] });
    expect(unit.level).toBe("fonds");
    expect(recordDraft({ ...unit, title: " A fonds ", parentId: "" }, TEMPLATE)).toEqual({
      kind: "archival_unit",
      title: "A fonds",
      templateKey: "t-object",
      level: "fonds",
      fields: {},
    });
    // An item keeps the collection it is filed in through every save (S-373, D-373).
    const item = newDraft("object", TEMPLATE);
    expect(
      recordDraft(
        { ...item, title: "A lantern", parentId: " 3f1c2a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c " },
        TEMPLATE,
      ).parentId,
    ).toBe("3f1c2a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c");
    expect(recordDraft({ ...item, title: "A lantern" }, TEMPLATE).parentId).toBeUndefined();
    const place = newDraft("place", TEMPLATE);
    expect(recordDraft({ ...place, lat: "29.46", lng: "-95.05" }, TEMPLATE).coordinates).toEqual({
      lat: 29.46,
      lng: -95.05,
    });
  });
});

describe("issues", () => {
  it("asks to delete with the numbers only when they are the one reason (S-717)", () => {
    const numbers = { path: ["recordId"], code: "holds_identifiers", message: "m" };
    const child = { path: ["recordId"], code: "has_children", message: "m" };
    expect(onlyHoldsNumbers([numbers])).toBe(true);
    expect(onlyHoldsNumbers([numbers, child])).toBe(false);
    expect(onlyHoldsNumbers([child])).toBe(false);
    expect(onlyHoldsNumbers([])).toBe(false);
  });
  const keys = new Set(["note", "subjects"]);
  it("puts each issue beside its field, or on the form", () => {
    expect(issueTarget({ path: ["fields", "note"], code: "x", message: "m" }, keys)).toBe(
      "fields.note",
    );
    expect(
      issueTarget({ path: ["fields", "subjects", 0, "label"], code: "x", message: "m" }, keys),
    ).toBe("fields.subjects");
    expect(issueTarget({ path: ["title"], code: "x", message: "m" }, keys)).toBe("title");
    expect(issueTarget({ path: ["fields", "gone"], code: "x", message: "m" }, keys)).toBe("form");
    expect(issueTarget({ path: [], code: "x", message: "m" }, keys)).toBe("form");
    const grouped = issuesByTarget(
      [
        { path: ["title"], code: "a", message: "One." },
        { path: ["title"], code: "b", message: "One." },
        { path: ["title"], code: "c", message: "Two." },
      ],
      keys,
    );
    expect(grouped.get("title")).toEqual(["One.", "Two."]);
  });

  it("reads only well-formed issues from a reply", () => {
    expect(
      issuesIn({
        issues: [{ path: ["title"], code: "c", message: "m" }, { path: "x" }, null, "text"],
      }),
    ).toEqual([{ path: ["title"], code: "c", message: "m" }]);
    expect(issuesIn(null)).toEqual([]);
    expect(issuesIn({ issues: "no" })).toEqual([]);
  });
});

describe("workflow moves offered (the server still decides)", () => {
  const none = { edit: false, history: false, publish: false, delete: false };
  it("offers edit moves for editors and publishing only to publishers", () => {
    expect(offeredMoves("draft", { ...none, edit: true })).toEqual(["submit-for-review"]);
    expect(offeredMoves("draft", { ...none, edit: true, publish: true })).toEqual([
      "submit-for-review",
      "publish",
    ]);
    expect(offeredMoves("ready_for_review", { ...none, edit: true })).toEqual(["return-to-draft"]);
    expect(offeredMoves("published", { ...none, edit: true })).toEqual([]);
    expect(offeredMoves("published", { ...none, publish: true })).toEqual(["withdraw"]);
    expect(offeredMoves("withdrawn", none)).toEqual([]);
  });

  it("leaves Publish out while the approval step is on, except from ready for review (S-085b)", () => {
    const all = { ...none, edit: true, publish: true };
    const on = { approvalRequired: true };
    expect(offeredMoves("draft", all, on)).toEqual(["submit-for-review"]);
    expect(offeredMoves("withdrawn", all, on)).toEqual(["submit-for-review", "return-to-draft"]);
    expect(offeredMoves("ready_for_review", all, on)).toEqual(["return-to-draft", "publish"]);
    expect(offeredMoves("published", all, on)).toEqual(["withdraw"]);
    expect(offeredMoves("draft", all, { approvalRequired: false })).toContain("publish");
  });
});

describe("links built from data", () => {
  it("allows only http and https web addresses", () => {
    expect(safeHref("https://example.org/a?b=c")).toBe("https://example.org/a?b=c");
    expect(safeHref("http://example.org")).toBe("http://example.org/");
    for (const bad of [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      " javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:x",
      "file:///etc/passwd",
      "//example.org",
      "/relative",
      "https://user:pass@example.org/",
      "",
    ]) {
      expect([bad, safeHref(bad)]).toEqual([bad, undefined]);
    }
  });

  it("builds a record's route only from well-formed IDs", () => {
    const site = "00000000-0000-4000-8000-000000000001";
    expect(recordPath(site, RECORD.id)).toBe(`/sites/${site}/records/${RECORD.id}`);
    expect(recordPath(site, "../../admin")).toBeUndefined();
    expect(recordPath(site, "javascript:alert(1)")).toBeUndefined();
    expect(recordPath("x", RECORD.id)).toBeUndefined();
  });

  it("shows any stored value as plain text", () => {
    expect(valueText({ label: "Lanterns", uri: "http://id.loc.gov/x" })).toBe(
      "Lanterns · uri: http://id.loc.gov/x",
    );
    expect(valueText(["a", { value: "b" }])).toBe("a; b");
    expect(valueText("<img src=x onerror=alert(1)>")).toBe("<img src=x onerror=alert(1)>");
    expect(valueText(undefined)).toBe("");
  });
});

describe("what a proposed draft would change (S-098a)", () => {
  const now: StoredRecord = {
    id: "11111111-1111-4111-8111-111111111111",
    organizationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    siteId: "site-1",
    kind: "object",
    title: "An invented lantern",
    templateKey: "t-object",
    createdAt: "2026-11-24T10:00:00.000Z",
    updatedAt: "2026-11-24T11:00:00.000Z",
    fields: { note: "Tin.", maker: { label: "Invented maker", uri: "https://example.org/m" } },
  };

  it("names added, removed and changed fields and properties, sorted, and nothing that stays", () => {
    const draft = {
      // A draft carries no id, organization or clock, and may leave the kind out.
      siteId: "site-1",
      title: "An invented brass lantern",
      templateKey: "t-object",
      // The same value with its properties in another order is no change.
      fields: { maker: { uri: "https://example.org/m", label: "Invented maker" }, place: "Dock" },
    };
    expect(draftDifferences(now, draft)).toEqual([
      { name: "fields.note", change: "removed", before: "Tin." },
      { name: "fields.place", change: "added", after: "Dock" },
      {
        name: "title",
        change: "changed",
        before: "An invented lantern",
        after: "An invented brass lantern",
      },
    ]);
  });

  it("finds a change inside a list or a structured value", () => {
    const listed = { ...now, fields: { tags: ["a", "b"], maker: { label: "A" } } };
    const draft = { ...listed, fields: { tags: ["b", "a"], maker: { label: "A", uri: "u" } } };
    expect(draftDifferences(listed, draft)?.map((d) => [d.name, d.change])).toEqual([
      ["fields.maker", "changed"],
      ["fields.tags", "changed"],
    ]);
  });

  it("says nothing changes for the record itself, and can't compare what isn't a record", () => {
    expect(draftDifferences(now, now)).toEqual([]);
    expect(draftDifferences(now, { ...now, kind: undefined, parentId: null })).toEqual([]);
    for (const not of [undefined, null, "text", 3, ["a"]]) {
      expect(draftDifferences(now, not)).toBeUndefined();
    }
    // A draft without fields removes them all rather than failing.
    expect(draftDifferences(now, { title: now.title })?.map((d) => d.name)).toEqual([
      "fields.maker",
      "fields.note",
      "siteId",
      "templateKey",
    ]);
  });

  it("labels a difference by the template's label, a property's name, or the key", () => {
    const template: FieldTemplate = {
      key: "t",
      label: "T",
      appliesTo: ["object"],
      fields: [field("note", "text", { label: "Note" })],
    };
    expect(differenceLabel("fields.note", template)).toBe("Note");
    expect(differenceLabel("fields.other", template)).toBe("other");
    expect(differenceLabel("fields.note", undefined)).toBe("note");
    expect(differenceLabel("parentId", template)).toBe("Filed under");
    expect(differenceLabel("identifiers.accession", template)).toBe("ID numbers (accession)");
    expect(differenceLabel("unknownProperty", template)).toBe("unknownProperty");
  });
});

describe("the new field kinds' form values (T-192b, D-335)", () => {
  const roundTrip = (kind: FieldDefinition["kind"], stored: unknown) =>
    storedValueOf(field("f", kind), formValueOf(field("f", kind), stored));

  it("reads each stored shape into the form and writes the same value back", () => {
    expect(formValueOf(field("n", "number"), 3.5)).toBe("3.5");
    expect(formValueOf(field("m", "measurement"), { dimensions: [8, 10], unit: "in" })).toEqual({
      d1: "8",
      d2: "10",
      d3: "",
      unit: "in",
    });
    expect(formValueOf(field("y", "yes_no"), false)).toBe("no");
    expect(formValueOf(field("d", "duration"), "PT1H30M")).toEqual({
      hours: "1",
      minutes: "30",
      seconds: "",
    });
    for (const [kind, stored] of [
      ["number", -12.25],
      ["measurement", { dimensions: [20.3, 25.4, 2], unit: "cm" }],
      ["money", { amount: 1250.5, currency: "USD" }],
      ["yes_no", true],
      ["yes_no", false],
      ["duration", "PT45S"],
      ["coordinates", { lat: 29.46, lon: -95.05 }],
      ["email", "curator@example.org"],
      ["phone", "+1 281 555 0100"],
    ] as const) {
      expect(roundTrip(kind, stored), kind).toEqual(stored);
    }
  });

  it("turns what is typed into numbers, and leaves anything else as typed for the server to refuse", () => {
    const num = field("n", "number");
    expect(storedValueOf(num, "1,250")).toBe(1250);
    expect(storedValueOf(num, " 12 ")).toBe(12);
    expect(storedValueOf(num, "about 12")).toBe("about 12");
    expect(storedValueOf(num, "")).toBeUndefined();
    expect(storedValueOf(field("m", "money"), { amount: "12.5", currency: "usd" })).toEqual({
      amount: 12.5,
      currency: "USD",
    });
    expect(storedValueOf(field("d", "duration"), { hours: "", minutes: "90", seconds: "x" })).toBe(
      "PT90MxS",
    );
    expect(storedValueOf(field("d", "duration"), { hours: "", minutes: "", seconds: "" })).toBe(
      undefined,
    );
    expect(storedValueOf(field("y", "yes_no"), "")).toBeUndefined();
  });

  it("shows a stored value of another shape as text rather than losing it", () => {
    expect(formValueOf(field("n", "number"), "twelve")).toBe("twelve");
    expect(formValueOf(field("y", "yes_no"), "maybe")).toBe("maybe");
  });
});

describe("numbers and places as they are typed (full review F20)", () => {
  it("never takes a comma for thousands where it can't be one (S-1692)", () => {
    const num = field("n", "number");
    expect(storedValueOf(num, "12,5")).toBe("12,5");
    expect(storedValueOf(num, "1,25")).toBe("1,25");
    expect(storedValueOf(num, "1,234,567.5")).toBe(1234567.5);
    expect(storedValueOf(num, "-1,250")).toBe(-1250);
    expect(storedValueOf(field("m", "money"), { amount: "12,50", currency: "usd" })).toEqual({
      amount: "12,50",
      currency: "USD",
    });
    expect(storedValueOf(field("c", "coordinates"), { lat: "9,5", lon: "-95" })).toEqual({
      lat: "9,5",
      lon: -95,
    });
  });

  it("leaves out half of a place's position rather than calling it 0 (S-1691)", () => {
    const place = { ...newDraft("place", { ...TEMPLATE, fields: [] }), lat: "29.46" };
    expect(recordDraft(place, undefined).coordinates).toEqual({ lat: 29.46 });
    expect(recordDraft({ ...place, lat: " ", lng: "-95" }, undefined).coordinates).toEqual({
      lng: -95,
    });
    expect(recordDraft({ ...place, lat: "0", lng: "0" }, undefined).coordinates).toEqual({
      lat: 0,
      lng: 0,
    });
    expect(recordDraft({ ...place, lat: "" }, undefined)).not.toHaveProperty("coordinates");
  });
});

describe("a value from before its field was changed (S-1693)", () => {
  it("keeps its words, in sight, when the field takes values with parts now", () => {
    const words = (kind: FieldDefinition["kind"], stored: unknown) =>
      Object.entries(formValueOf(field("f", kind), stored)).filter(([, v]) => v !== "");
    expect(words("controlled_term", "Lanterns")).toEqual([["label", "Lanterns"]]);
    expect(words("link", "https://example.org/")).toEqual([["url", "https://example.org/"]]);
    expect(words("identifier", "AB 12")).toEqual([["value", "AB 12"]]);
    expect(words("rights", "Ask first")).toEqual([["note", "Ask first"]]);
    expect(words("measurement", "12 cm")).toEqual([["d1", "12 cm"]]);
    expect(words("duration", "an hour")).toEqual([["hours", "an hour"]]);
    // A value of the right shape is read as before, and nothing stays nothing.
    expect(words("controlled_term", { label: "Tin", uri: "urn:x" })).toEqual([
      ["label", "Tin"],
      ["uri", "urn:x"],
    ]);
    expect(words("controlled_term", undefined)).toEqual([]);
  });

  it("is itself, not a program's list of it, when the field stopped repeating", () => {
    expect(formValueOf(field("f", "text"), ["Brass"])).toBe("Brass");
    expect(formValueOf(field("f", "text"), ["Brass", "Tin"])).toBe("Brass; Tin");
    expect(formValueOf(field("f", "text"), [])).toBe("");
    expect(formValueOf(field("f", "controlled_term"), [{ label: "Tin" }])).toEqual({
      label: "Tin",
      uri: "",
      vocabulary: "",
    });
    expect(formValueOf(field("f", "text"), { label: "Brass" })).toBe("Brass");
  });
});

describe("shortWhenText (S-544)", () => {
  const now = new Date(2026, 11, 15, 12, 0);
  it("leaves out this year", () => {
    const text = shortWhenText(new Date(2026, 11, 14, 9, 15).toISOString(), now);
    expect(text).not.toMatch(/2026/);
    expect(text).toMatch(/14/);
    expect(text).toMatch(/9:15/);
  });
  it("gives the year of another year", () => {
    expect(shortWhenText(new Date(2025, 2, 3, 16, 5).toISOString(), now)).toMatch(/2025/);
  });
  it("gives back what isn't a date", () => {
    expect(shortWhenText("not a date", now)).toBe("not a date");
  });
});
