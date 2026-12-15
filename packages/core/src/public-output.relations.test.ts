// A public record link's relationship type in the public output (T-155b3b,
// D-524): kept beside the values for the item page, only for links the output
// already writes (D-045), never in Dublin Core, JSON-LD or OAI-DC. Attack
// tests: a relation on a link to an unpublished record puts nothing out.
// Everything here is invented.
import { describe, expect, it } from "vitest";
import {
  effectiveRecord,
  publicOutput,
  publicView,
  type CatalogRecord,
  type FieldDefinition,
  type PublicOutput,
  type RecordId,
  type Validated,
} from "./index.js";
import {
  accessionsFor,
  BASE,
  CHECKERS,
  CNE,
  FIELDS,
  field,
  linkChecker,
  record,
  template,
  ORG,
  nowOf,
} from "./public-output.fixtures.js";
import { registryOf } from "./template-registry.fixtures.js";

function ok<T>(result: Validated<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

const TPL = template(
  [
    ...FIELDS.filter((f) => f.key !== "creator"),
    field({ key: "creator", label: "Creator", kind: "record_link", recordKinds: ["agent"] }),
    field({ key: "related", label: "Related", kind: "record_link", repeatable: true }),
  ] satisfies readonly FieldDefinition[],
  "links",
);
const MAPPING = {
  organizationId: ORG,
  template: "links",
  entries: [
    { field: "rights", term: "rights" },
    { field: "creator", term: "creator" },
    { field: "related", term: "relation" },
  ],
};
const withKey = (r: CatalogRecord): CatalogRecord => ({ ...r, templateKey: "links" });

function outputOf(
  links: Record<string, unknown>,
  others: readonly CatalogRecord[],
  published: (item: CatalogRecord) => readonly RecordId[],
): { out: PublicOutput; item: CatalogRecord } {
  const item = withKey(record("object", "Invented postcard", { rights: { uri: CNE }, ...links }));
  const all = [...others, item];
  const made = linkChecker(all);
  const checkers = { ...CHECKERS, record_link: made, place: made };
  const effective = ok(effectiveRecord(item.id, all, registryOf(TPL), { checkers }));
  const view = publicView(effective);
  if (view === undefined) throw new Error("no view");
  const out = ok(
    publicOutput(view, MAPPING, {
      ...nowOf(view),
      baseUrl: BASE,
      accessions: accessionsFor(view),
      published: published(item),
      checkers,
    }),
  );
  return { out, item };
}

describe("a public link's relationship type (T-155b3b)", () => {
  const photographer = withKey(record("agent", "Invented photographer", {}));
  const storm = withKey(record("event", "Invented storm", {}));
  const hidden = withKey(record("event", "SECRET-event", {}));

  it("is kept beside the value it belongs to, by term and place, with the link's URL", () => {
    const { out } = outputOf(
      {
        creator: {
          recordId: photographer.id,
          label: "Invented photographer",
          relation: "photographed",
        },
        related: [
          { recordId: hidden.id, label: "SECRET-label", relation: "secret_relation" },
          { recordId: storm.id, label: "Invented storm" },
          { recordId: photographer.id, label: "Invented photographer", relation: "printed" },
        ],
      },
      [photographer, storm, hidden],
      (item) => [item.id, photographer.id, storm.id],
    );
    expect(out.dublinCore.relation).toEqual(["Invented storm", "Invented photographer"]);
    expect(out.relations).toEqual([
      { term: "creator", index: 0, relation: "photographed", url: BASE + photographer.id },
      { term: "relation", index: 1, relation: "printed", url: BASE + photographer.id },
    ]);
    // Nothing of the unpublished link, not even its relation's key.
    const all = JSON.stringify(out);
    expect(all).not.toContain("secret_relation");
    expect(all).not.toContain(hidden.id);
    expect(all).not.toContain("SECRET");
  });

  it("never changes the three forms, so exports don't move", () => {
    const links = (relation?: string) => ({
      creator: {
        recordId: photographer.id,
        label: "Invented photographer",
        ...(relation === undefined ? {} : { relation }),
      },
    });
    const a = outputOf(links("photographed"), [photographer], (item) => [item.id, photographer.id]);
    const b = outputOf(links(), [photographer], (item) => [item.id, photographer.id]);
    const strip = (o: PublicOutput, itemId: string) =>
      JSON.stringify([o.dublinCore, o.jsonLd, o.oaiDcXml]).replaceAll(itemId, "ITEM");
    expect(strip(a.out, a.item.id)).toBe(strip(b.out, b.item.id));
    expect(a.out.oaiDcXml).not.toContain("photographed");
    expect(a.out.jsonLdText).not.toContain("photographed");
    expect(b.out.relations).toBeUndefined();
  });

  it("is refused with the record when it isn't a key's shape, and nothing for a hidden link", () => {
    // The record check refuses a malformed relation before any output.
    expect(() =>
      outputOf(
        {
          creator: {
            recordId: photographer.id,
            label: "Invented photographer",
            relation: "Not a key",
          },
        },
        [photographer],
        (item) => [item.id, photographer.id],
      ),
    ).toThrow(/does_not_fit_field/);
    const none = outputOf(
      {
        creator: {
          recordId: photographer.id,
          label: "Invented photographer",
          relation: "photographed",
        },
      },
      [photographer],
      (item) => [item.id],
    );
    expect(none.out.dublinCore.creator).toBeUndefined();
    expect(none.out.relations).toBeUndefined();
    expect(JSON.stringify(none.out)).not.toContain("photographed");
  });
});
