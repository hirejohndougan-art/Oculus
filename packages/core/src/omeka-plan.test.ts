import { describe, expect, it } from "vitest";
import {
  OMEKA_TEST_ITEMS,
  OMEKA_TEST_ITEM_SETS,
  OMEKA_TEST_MEDIA,
  OMEKA_TEST_PROPERTIES,
  OMEKA_TEST_SITES,
  OMEKA_TEST_TEMPLATE,
} from "./omeka.fixtures.js";
import { defaultOmekaMapping, omekaPropertyUses, type OmekaMapping } from "./omeka-mapping.js";
import { planOmekaImport, type OmekaPlanInput } from "./omeka-plan.js";
import {
  omekaHtmlText,
  parseOmekaItem,
  parseOmekaItemSet,
  parseOmekaMedia,
  parseOmekaProperty,
  parseOmekaSite,
  type OmekaItem,
  type OmekaItemSet,
  type OmekaMedia,
  type OmekaSite,
} from "./omeka-resources.js";

const defined = <T>(x: T | undefined): x is T => x !== undefined;
const items = OMEKA_TEST_ITEMS.map(parseOmekaItem).filter<OmekaItem>(defined);
const itemSets = OMEKA_TEST_ITEM_SETS.map(parseOmekaItemSet).filter<OmekaItemSet>(defined);
const media = OMEKA_TEST_MEDIA.map(parseOmekaMedia).filter<OmekaMedia>(defined);
const sites = OMEKA_TEST_SITES.map(parseOmekaSite).filter<OmekaSite>(defined);
const labels = new Map(
  OMEKA_TEST_PROPERTIES.map(parseOmekaProperty)
    .filter(defined)
    .map((p) => [p.term, p.label] as const),
);
const mapping = defaultOmekaMapping(
  omekaPropertyUses([...items, ...itemSets, ...media], labels),
  OMEKA_TEST_TEMPLATE,
);
const SHA = "b".repeat(64);

function input(change: Partial<OmekaPlanInput> = {}): OmekaPlanInput {
  return {
    items,
    itemSets,
    media,
    sites,
    labels,
    files: { "31": { bytes: 1234, sha256: SHA } },
    mapping,
    template: OMEKA_TEST_TEMPLATE,
    ...change,
  };
}

describe("planOmekaImport", () => {
  const plan = planOmekaImport(input());
  const item = (id: number) => plan.items.find((i) => i.omekaId === id);

  it("maps an item's values to its record, nothing dropped", () => {
    expect(item(10)).toEqual({
      omekaId: 10,
      title: "Main Street, looking north",
      fields: {
        description: "A postcard of Main Street.",
        date: "1909",
        subject: ["Streets"],
        subject_uri: [
          { url: "http://id.loc.gov/authorities/subjects/sh00000001", label: "Streets--Texas" },
        ],
        omeka_rights: ["Free Use"],
        identifier: plan.template.fields.find((f) => f.key === "identifier")?.repeatable
          ? ["DS-0001"]
          : "DS-0001",
        omeka_bibo_num_pages: ["2"],
        staff_notes:
          "Brought over from Omeka S (item 10). Made in Omeka: 2021-03-04T05:06:07.000Z. Last changed in Omeka: 2022-01-02T03:04:05.000Z.\nIdentifier: old box 4",
      },
      omekaPublic: true,
      publish: false,
      links: [{ field: "related_items", omekaId: 11 }],
      collectionOmekaId: 2,
      siteSlugs: ["archive"],
    });
  });

  it("keeps private items private, extra titles and dates that aren't EDTF in the staff notes, and rights addresses as statements", () => {
    expect(item(11)).toMatchObject({
      title: "Letter",
      omekaPublic: false,
      publish: false,
      fields: {
        rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
        staff_notes: "Brought over from Omeka S (item 11).\nTitle: A letter home\nDate: circa 1910",
      },
    });
    expect(item(11)?.fields.date).toBeUndefined();
    expect(item(11)?.collectionOmekaId).toBeUndefined();
  });

  it("names an untitled item, and keeps link and HTML media as lines (HTML as words, never run)", () => {
    expect(item(12)).toMatchObject({
      title: "Untitled (Omeka item 12)",
      fields: {
        omeka_media: ["Video: https://www.youtube.com/watch?v=fakevideo1"],
        staff_notes:
          "Brought over from Omeka S (item 12).\nPrivate media: Text: Transcript of the tape.",
      },
    });
    expect(JSON.stringify(plan)).not.toContain("<script>");
  });

  it("makes item sets collections and media with kept originals assets, in the item's order", () => {
    expect(plan.collections.map((c) => [c.omekaId, c.title, c.omekaPublic])).toEqual([
      [2, "Postcards", true],
      [3, "Unsorted donations", false],
    ]);
    expect(plan.collections[0]?.fields.description).toBe("Picture postcards of the town.");
    expect(plan.assets).toHaveLength(1);
    expect(plan.assets[0]).toMatchObject({
      omekaId: 31,
      itemOmekaId: 10,
      order: 0,
      title: "main-street-front.jpg",
      fields: { description: "A street of shops with a streetcar." },
      file: {
        path: "files/31",
        sha256: SHA,
        bytes: 1234,
        mediaType: "image/jpeg",
        name: "main-street-front.jpg",
        omekaFilename: "def456.jpg",
      },
    });
  });

  it("reports what it did and what it couldn't", () => {
    const r = plan.report;
    expect(r.counts).toEqual({
      items: 3,
      itemSets: 2,
      media: 4,
      assets: 1,
      mediaAsText: 2,
      published: 0,
      drafts: 6,
      links: 1,
    });
    expect(r.lostFiles).toEqual([{ mediaId: 30, itemOmekaId: 10 }]);
    expect(r.extraItemSets).toEqual([{ omekaId: 10, itemSetIds: [3] }]);
    expect(r.cannotPublish.map((c) => c.omekaId)).toEqual([2, 10, 12, 31]);
    expect(r.rightsNotes).toBe(1);
    expect(r.untitled).toBe(1);
    expect(r.notes).toEqual([
      { reason: "does_not_fit", term: "dcterms:date", values: 1 },
      { reason: "private_value", term: "dcterms:identifier", values: 1 },
      { reason: "extra_title", term: "dcterms:title", values: 1 },
    ]);
    expect(r.unmappedProperties).toEqual([]);
  });

  it("publishes what Omeka shows once rights map to a statement; assets take their item's rights", () => {
    const withStatement: OmekaMapping = {
      ...mapping,
      rights: {
        ...mapping.rights,
        statements: { "Free Use": "http://rightsstatements.org/vocab/NoC-OKLR/1.0/" },
      },
    };
    const p = planOmekaImport(input({ mapping: withStatement }));
    const main = p.items.find((i) => i.omekaId === 10);
    expect(main?.fields.rights).toEqual({
      uri: "http://rightsstatements.org/vocab/NoC-OKLR/1.0/",
      note: "Free Use",
    });
    expect(main?.fields.omeka_rights).toBeUndefined();
    expect(main?.publish).toBe(true);
    expect(p.assets[0]?.fields.rights).toEqual(main?.fields.rights);
    expect(p.assets[0]?.publish).toBe(true);
    expect(p.report.rightsNotes).toBe(0);
  });

  it("sends an unmapped property's values to the staff notes and lists it", () => {
    const rest = Object.fromEntries(
      Object.entries(mapping.properties).filter(([term]) => term !== "bibo:numPages"),
    );
    const p = planOmekaImport(input({ mapping: { ...mapping, properties: rest } }));
    expect(p.items.find((i) => i.omekaId === 10)?.fields.staff_notes).toContain(
      "number of pages: 2",
    );
    expect(p.report.unmappedProperties).toEqual([{ term: "bibo:numPages", values: 1 }]);
  });

  it("reports CC 3.0 and other addresses Oculus doesn't take, keeping them as a note", () => {
    const odd = parseOmekaItem({
      "o:id": 50,
      "dcterms:title": [{ type: "literal", "@value": "Old license" }],
      "dcterms:rights": [{ type: "uri", "@id": "https://creativecommons.org/licenses/by/3.0/us/" }],
    });
    if (odd === undefined) throw new Error("fixture");
    const p = planOmekaImport(input({ items: [odd], media: [] }));
    expect(p.report.unsupportedRights).toEqual([
      { omekaId: 50, uri: "https://creativecommons.org/licenses/by/3.0/us/" },
    ]);
    expect(p.items[0]?.fields.omeka_rights).toEqual([
      "https://creativecommons.org/licenses/by/3.0/us/",
    ]);
    expect(p.items[0]?.fields.rights).toBeUndefined();
  });

  it("refuses an archive past the limits", () => {
    const many = Array.from(
      { length: 5001 },
      (_, i) => ({ ...itemSets[0], id: i + 1 }) as OmekaItemSet,
    );
    const p = planOmekaImport(input({ itemSets: many }));
    expect(p.report.tooMany).toBe("item_sets");
    expect(p.items).toEqual([]);
  });
});

describe("omekaHtmlText", () => {
  it("keeps the words only", () => {
    expect(
      omekaHtmlText(
        '<p onclick="x()">A &amp; B</p><style>p{}</style><!-- c --><img src=x onerror=y>',
      ),
    ).toBe("A & B");
  });
});
