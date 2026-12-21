// A holding institution's visiting details in the public output (S-492):
// the public address, contact line, opening times, access, accessibility and
// holdings a record holds, never a staff field, never a field the site hides,
// trimmed and cut, and nothing for a record whose template lacks them.
// Every record is invented.
import { describe, expect, it } from "vitest";
import {
  MAX_INSTITUTION_CHARS,
  publicOutput,
  type FieldTemplate,
  type PublicOutput,
  type PublicRecord,
  type Validated,
} from "./index.js";
import {
  accessionsFor,
  BASE,
  CHECKERS,
  CNE,
  FIELDS,
  MAPPING,
  field,
  idsOf,
  nowOf,
  record,
  template,
  viewOf,
} from "./public-output.fixtures.js";

const INSTITUTION_TPL: FieldTemplate = template([
  ...FIELDS,
  field({ key: "institution_address", label: "Address", kind: "long_text" }),
  field({ key: "contact_line", label: "Contact", kind: "long_text" }),
  field({ key: "opening_times", label: "Opening times", kind: "long_text" }),
  field({ key: "access_conditions", label: "Access", kind: "long_text" }),
  // Staff only in this template: never shown.
  field({ key: "accessibility", label: "Accessibility", kind: "long_text", visibility: "staff" }),
  field({ key: "holdings", label: "Holdings", kind: "long_text" }),
]);

function out(view: PublicRecord, hiddenFields?: readonly string[]): Validated<PublicOutput> {
  return publicOutput(view, MAPPING, {
    ...nowOf(view),
    baseUrl: BASE,
    accessions: accessionsFor(view),
    published: [view.id],
    checkers: CHECKERS,
    identifiers: idsOf(view),
    ...(hiddenFields === undefined ? {} : { hiddenFields }),
  });
}

function ok(result: Validated<PublicOutput>): PublicOutput {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

const society = record("agent", "An invented county historical society", {
  rights: { uri: CNE },
  institution_address: "  100 Invented Street\nSomewhere, TX 77000  ",
  contact_line: "555-0100",
  opening_times: "",
  access_conditions: "By appointment.",
  accessibility: "Side door code 1234",
  holdings: "Photographs and family papers.",
});

describe("institution", () => {
  it("gives the public details trimmed, and leaves empty and staff fields out", () => {
    const o = ok(out(viewOf([society], society.id, INSTITUTION_TPL)));
    expect(o.institution).toEqual({
      institution_address: "100 Invented Street\nSomewhere, TX 77000",
      contact_line: "555-0100",
      access_conditions: "By appointment.",
      holdings: "Photographs and family papers.",
    });
    expect(JSON.stringify(o)).not.toContain("1234");
  });

  it("leaves out the fields the site hides", () => {
    const o = ok(out(viewOf([society], society.id, INSTITUTION_TPL), ["contact_line", "holdings"]));
    expect(o.institution).toEqual({
      institution_address: "100 Invented Street\nSomewhere, TX 77000",
      access_conditions: "By appointment.",
    });
  });

  it("is absent when everything is hidden, and for a template without these fields", () => {
    const all = ok(
      out(viewOf([society], society.id, INSTITUTION_TPL), [
        "institution_address",
        "contact_line",
        "access_conditions",
        "holdings",
      ]),
    );
    expect("institution" in all).toBe(false);
    const plain = record("agent", "An invented person", { rights: { uri: CNE } });
    expect("institution" in ok(out(viewOf([plain], plain.id)))).toBe(false);
  });

  it("cuts a long value", () => {
    const long = record("agent", "An invented museum", {
      rights: { uri: CNE },
      holdings: "x".repeat(MAX_INSTITUTION_CHARS + 50),
    });
    const o = ok(out(viewOf([long], long.id, INSTITUTION_TPL)));
    expect(o.institution?.holdings).toHaveLength(MAX_INSTITUTION_CHARS);
  });
});
