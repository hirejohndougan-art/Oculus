// Relationship types (T-155b1, D-318): the organization's two-way kinds of
// link, and a record link's `relation` checked against them.
import { describe, expect, it } from "vitest";
import {
  checkRecordAgainstTemplate,
  indexRelationshipTypes,
  makeRecordLinkChecker,
  validateRelationshipType,
  type CatalogRecord,
  type Validated,
} from "./index.js";
import { CHECKERS, CNE, ORG, field, record, template } from "./public-output.fixtures.js";

function ok<T>(result: Validated<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

const PHOTOGRAPHED = {
  organizationId: ORG,
  key: "photographed",
  label: "photographed",
  inverseLabel: "photographed by",
  fromKinds: ["agent"],
  toKinds: ["object", "digital_asset"],
};

describe("relationship types", () => {
  it("accepts a two-way type and refuses bad keys, labels and kinds", () => {
    expect(ok(validateRelationshipType(PHOTOGRAPHED)).inverseLabel).toBe("photographed by");
    const codes = (input: unknown) => {
      const r = validateRelationshipType(input);
      return r.ok ? [] : r.issues.map((i) => i.code);
    };
    expect(codes({ ...PHOTOGRAPHED, key: "Photo graphed" })).toEqual(["invalid_key"]);
    expect(codes({ ...PHOTOGRAPHED, inverseLabel: "" })).toEqual(["required"]);
    expect(codes({ ...PHOTOGRAPHED, label: "a\nb" })).toEqual(["invalid_label"]);
    expect(codes({ ...PHOTOGRAPHED, toKinds: ["object", "object"] })).toEqual(["invalid_kinds"]);
    expect(codes({ ...PHOTOGRAPHED, fromKinds: ["person"] })).toEqual(["invalid_kinds"]);
    expect(codes({ ...PHOTOGRAPHED, extra: 1 })).toEqual(["unknown_property"]);
  });

  it("indexes the organization's types, keys unique", () => {
    expect(ok(indexRelationshipTypes([PHOTOGRAPHED])).get("photographed")?.label).toBe(
      "photographed",
    );
    const twice = indexRelationshipTypes([PHOTOGRAPHED, PHOTOGRAPHED]);
    expect(twice.ok ? [] : twice.issues.map((i) => i.code)).toEqual(["duplicate_key"]);
  });
});

describe("a link's relation", () => {
  const TPL = template(
    [
      field({ key: "rights", kind: "rights" }),
      field({ key: "related", kind: "record_link", repeatable: true }),
    ],
    "t-link",
  );
  const agent = { ...record("agent", "Invented photographer", {}), templateKey: "t-link" };
  const linked = (relation: unknown): CatalogRecord =>
    ({
      ...record("object", "Invented print", {
        rights: { uri: CNE },
        related: [{ recordId: agent.id, label: "Invented photographer", relation }],
      }),
      templateKey: "t-link",
    }) as CatalogRecord;

  function codes(r: CatalogRecord, withTypes: boolean): string[] {
    const links = ok(
      makeRecordLinkChecker(
        [agent, r],
        ORG,
        withTypes ? ok(indexRelationshipTypes([PHOTOGRAPHED])) : undefined,
      ),
    );
    return checkRecordAgainstTemplate(r, TPL, {
      checkers: { ...CHECKERS, record_link: links, place: links },
    }).map((i) => i.code);
  }

  it("checks the name and the kinds at both ends", () => {
    // An object linking to an agent "photographed": the type runs agent → object.
    expect(codes(linked("photographed"), true)).toEqual(["wrong_relation_kinds"]);
    expect(codes(linked("painted"), true)).toEqual(["unknown_relation"]);
    expect(codes(linked("Not a key"), true)).toEqual(["invalid_relation"]);
    // A checker without the types can't vouch for a relation.
    expect(codes(linked("photographed"), false)).toEqual(["relation_unchecked"]);
  });

  it("accepts a link with no relation, and one whose kinds fit", () => {
    const fits = ok(
      indexRelationshipTypes([{ ...PHOTOGRAPHED, fromKinds: ["object"], toKinds: ["agent"] }]),
    );
    const r = linked("photographed");
    const links = ok(makeRecordLinkChecker([agent, r], ORG, fits));
    expect(
      checkRecordAgainstTemplate(r, TPL, {
        checkers: { ...CHECKERS, record_link: links, place: links },
      }),
    ).toEqual([]);
    const plain = {
      ...r,
      fields: { ...r.fields, related: [{ recordId: agent.id, label: "Invented photographer" }] },
    } as CatalogRecord;
    expect(codes(plain, false)).toEqual([]);
  });
});
