// A book's "Where to find it" in the public output (T-149e): the public
// call numbers, copy and shelf a record holds, never a staff field, never a
// field the site hides, trimmed and cut, and nothing at all for a record
// whose template lacks them. Every record is invented.
import { describe, expect, it } from "vitest";
import {
  MAX_BOOK_PLACE_CHARS,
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

const BOOK_TPL: FieldTemplate = template([
  ...FIELDS,
  field({ key: "lc_call_number", label: "LC call number" }),
  field({ key: "dewey_number", label: "Dewey number" }),
  field({ key: "local_call_number", label: "Local call number" }),
  field({ key: "copy_number", label: "Copy" }),
  // Staff only in this template: never shown.
  field({ key: "shelf_location", label: "Shelf location", visibility: "staff" }),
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

const book = record("object", "An invented county history", {
  rights: { uri: CNE },
  lc_call_number: "F392.G2 S65 1998",
  dewey_number: "976.4139",
  local_call_number: "",
  copy_number: "c. 2",
  shelf_location: "Back room, shelf 4",
});

describe("bookPlace", () => {
  it("gives the public call numbers and copy, and leaves empty and staff fields out", () => {
    const o = ok(out(viewOf([book], book.id, BOOK_TPL)));
    expect(o.bookPlace).toEqual({
      lc_call_number: "F392.G2 S65 1998",
      dewey_number: "976.4139",
      copy_number: "c. 2",
    });
    expect(JSON.stringify(o)).not.toContain("Back room");
  });

  it("leaves out the fields the site hides", () => {
    const o = ok(out(viewOf([book], book.id, BOOK_TPL), ["dewey_number", "copy_number"]));
    expect(o.bookPlace).toEqual({ lc_call_number: "F392.G2 S65 1998" });
  });

  it("is absent when everything is hidden, and for a template without these fields", () => {
    const all = ok(
      out(viewOf([book], book.id, BOOK_TPL), ["lc_call_number", "dewey_number", "copy_number"]),
    );
    expect("bookPlace" in all).toBe(false);
    const plain = record("object", "An invented postcard", { rights: { uri: CNE } });
    expect("bookPlace" in ok(out(viewOf([plain], plain.id)))).toBe(false);
  });

  it("cuts a long value", () => {
    const long = record("object", "An invented atlas", {
      rights: { uri: CNE },
      copy_number: "x".repeat(MAX_BOOK_PLACE_CHARS + 50),
    });
    const o = ok(out(viewOf([long], long.id, BOOK_TPL)));
    expect(o.bookPlace?.copy_number).toHaveLength(MAX_BOOK_PLACE_CHARS);
  });

  it("refuses a hiddenFields option that isn't a list of keys", () => {
    const view = viewOf([book], book.id, BOOK_TPL);
    for (const bad of ["dewey_number", [1], new Proxy([], {})]) {
      const result = out(view, bad as never);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.issues.map((i) => i.code)).toEqual(["invalid_options"]);
    }
  });
});
