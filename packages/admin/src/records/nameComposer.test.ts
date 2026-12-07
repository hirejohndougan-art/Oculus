// The browser's name composer gives what core's gives (T-138b2, D-295).
import { describe, expect, it } from "vitest";
import { composeAuthorizedName } from "@oculus/core";
import { EMPTY_NAME_PARTS, composeName, type NameParts } from "./nameComposer";

const CASES: readonly [string, Partial<NameParts>][] = [
  ["person", { name: "Cadell", forenames: "T.", fullerForm: "Thomas", dates: "1742-1802" }],
  ["person", { name: "Haworth", forenames: "Kent MacLean", dates: "1946/.." }],
  ["person", { name: "Plato" }],
  ["person", { name: " Example ", forenames: " Jane  Q. ", title: "Jr.", dates: "1880/1950" }],
  ["family", { name: "Smith" }],
  ["family", { name: "Smith", dates: "1850/1950", place: "Dickinson, Tex." }],
  ["family", { name: "Example", prominentMember: "Example, Jane, 1880-1950" }],
  ["organization", { name: "Invented Historical Society", place: "Dickinson, Tex." }],
  [
    "organization",
    { name: "Invented County", subordinate: "Office of the Clerk\n\nRecords Division" },
  ],
  ["organization", { name: "Example Co.", subordinate: "Archives", dates: "1901/1950" }],
];

describe("composeName", () => {
  it.each(CASES)("a %s name matches core's", (type, given) => {
    const parts = { ...EMPTY_NAME_PARTS, ...given };
    const core = composeAuthorizedName({
      type,
      name: parts.name,
      ...(type === "person"
        ? { forenames: parts.forenames, fullerForm: parts.fullerForm, title: parts.title }
        : {}),
      ...(type === "family" ? { place: parts.place, prominentMember: parts.prominentMember } : {}),
      ...(type === "organization"
        ? { place: parts.place, subordinate: parts.subordinate.split("\n") }
        : {}),
      dates: parts.dates,
    });
    if (!core.ok) throw new Error(JSON.stringify(core.issues));
    expect(composeName(type, parts)).toBe(core.value);
  });

  it("is empty while there is no name", () => {
    expect(composeName("person", { ...EMPTY_NAME_PARTS, forenames: "Jane" })).toBe("");
  });
});
