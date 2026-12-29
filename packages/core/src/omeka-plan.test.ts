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
          "Brought over from Omeka S (item 10). Made in Omeka: 2021-03-04T05:06:07.000Z. Last changed in Omeka: 2022-01-02T03:04:05.000Z.\nMedia 30, Title: Back of the postcard\nIdentifier: old box 4",
      },
      omekaPublic: true,
      publish: false,
      links: [{ field: "related_items", omekaId: 11 }],
      collectionOmekaId: 2,
      siteSlugs: ["archive"],
    });
  });

  it("keeps private items private, extra titles and a date's own words in the staff notes, and rights addresses as statements", () => {
    expect(item(11)).toMatchObject({
      title: "Letter",
      omekaPublic: false,
      publish: false,
      fields: {
        rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
        staff_notes:
          "Brought over from Omeka S (item 11).\nTitle: A letter home\nDate, as written in Omeka: circa 1910",
      },
    });
    expect(item(11)?.fields.date).toBe("1910~");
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
    expect(r.lostFiles).toEqual([{ mediaId: 30, itemOmekaId: 10, name: "main-street-back.jpg" }]);
    expect(r.extraItemSets).toEqual([{ omekaId: 10, itemSetIds: [3] }]);
    expect(r.cannotPublish.map((c) => c.omekaId)).toEqual([2, 10, 12, 31]);
    expect(r.rightsNotes).toBe(1);
    expect(r.untitled).toBe(1);
    expect(r.notes).toEqual([
      {
        reason: "private_value",
        term: "dcterms:identifier",
        label: "Identifier",
        values: 1,
        examples: [],
      },
      // Item 11 is private: counted, not quoted.
      { reason: "extra_title", term: "dcterms:title", label: "Title", values: 1, examples: [] },
      // Media 30's file is lost, so its title is kept with its item (S-1815).
      {
        reason: "no_field",
        term: "dcterms:title",
        label: "Title",
        values: 1,
        examples: [{ omekaId: 10, text: "Back of the postcard" }],
      },
    ]);
    expect(r.datesRead).toEqual({ values: 1, examples: [] });
    expect(r.rightsTexts).toEqual([{ text: "Free Use", values: 1 }]);
    expect(r.privateInOmeka).toEqual({ items: 1, itemSets: 1, media: 1 });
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
    expect(p.report.unmappedProperties).toEqual([
      { term: "bibo:numPages", label: "number of pages", values: 1 },
    ]);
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

  const one = (raw: Record<string, unknown>): OmekaItem => {
    const read = parseOmekaItem({ "o:id": 60, ...raw });
    if (read === undefined) throw new Error("fixture");
    return read;
  };
  const words = (value: string, more: Record<string, unknown> = {}) => [
    { type: "literal", "@value": value, ...more },
  ];
  const IN_COPYRIGHT = [{ type: "uri", "@id": "http://rightsstatements.org/vocab/InC/1.0/" }];

  it("never shows a private title: not as the title, not in the report, not published (T-100)", () => {
    const secret = one({
      "o:is_public": true,
      "o:title": "Gift of  a private person",
      "dcterms:title": words("Gift of a private person", { is_public: false }),
      "dcterms:rights": IN_COPYRIGHT,
    });
    const p = planOmekaImport(input({ items: [secret], itemSets: [], media: [] }));
    expect(p.items[0]).toMatchObject({ title: "Untitled (Omeka item 60)", publish: false });
    expect(p.items[0]?.fields.staff_notes).toContain("Title: Gift of a private person");
    expect(p.report.cannotPublish).toEqual([
      { omekaId: 60, title: "Untitled (Omeka item 60)", reason: "private_title" },
    ]);
    expect(JSON.stringify(p.report)).not.toContain("private person");
    // Omeka may show an item by another property its template names.
    const other = one({
      "o:title": "A private nickname",
      "foaf:nick": words("A private nickname", { is_public: false }),
    });
    expect(planOmekaImport(input({ items: [other], media: [] })).items[0]?.title).toBe(
      "Untitled (Omeka item 60)",
    );
  });

  it("links only to a kind its field takes, and never names a private item instead (T-100)", () => {
    const link = (id: number, name: string) => ({
      type: "resource:item",
      value_resource_id: id,
      display_title: name,
    });
    const linking = one({
      "o:title": "Linking",
      "dcterms:creator": [link(10, "Main Street, looking north"), link(11, "Letter")],
    });
    const p = planOmekaImport(
      input({
        items: [...items, linking],
        mapping: {
          ...mapping,
          properties: {
            ...mapping.properties,
            "dcterms:creator": { to: "field", field: "creator", resourceField: "creator_agent" },
          },
        },
      }),
    );
    const planned = p.items.find((i) => i.omekaId === 60);
    expect(planned?.links).toEqual([]);
    expect(planned?.fields.creator).toEqual(["Main Street, looking north"]);
    expect(planned?.fields.staff_notes).toContain("dcterms:creator: Letter");
    expect(p.report.linksAsText).toBe(1);
    expect(p.report.notes).toContainEqual({
      reason: "private_link",
      term: "dcterms:creator",
      label: "dcterms:creator",
      values: 1,
      examples: [],
    });
  });

  it("puts a title on one line, and keeps one too long whole in the staff notes (T-100)", () => {
    const long = "Minutes of the board ".repeat(60).trim();
    const p = planOmekaImport(
      input({
        items: [
          one({ "dcterms:title": words("Parade,\r\nMain\tStreet") }),
          one({ "o:id": 61, "dcterms:title": words(long) }),
        ],
        media: [],
      }),
    );
    expect(p.items[0]?.title).toBe("Parade, Main Street");
    expect(p.items[1]?.title).toHaveLength(1000);
    expect(p.items[1]?.fields.staff_notes).toContain(long);
  });

  it("reads dates in words but guesses none (T-100)", () => {
    const dated = (id: number, date: string) => one({ "o:id": id, "dcterms:date": words(date) });
    const p = planOmekaImport(
      input({ items: [dated(61, "May 4, 1912"), dated(62, "5/4/1912")], media: [] }),
    );
    expect(p.items.map((i) => i.fields.date)).toEqual(["1912-05-04", undefined]);
    expect(p.report.datesRead).toEqual({
      values: 1,
      examples: [{ omekaId: 61, text: "May 4, 1912", read: "1912-05-04" }],
    });
    expect(p.report.notes).toContainEqual({
      reason: "does_not_fit",
      term: "dcterms:date",
      label: "Date",
      values: 1,
      examples: [{ omekaId: 62, text: "5/4/1912" }],
    });
  });

  it("puts the media Omeka shows an item by first (T-100)", () => {
    const files = { "30": { bytes: 1, sha256: SHA }, "31": { bytes: 2, sha256: SHA } };
    const order = (list: readonly OmekaItem[]) =>
      planOmekaImport(input({ items: list, files })).assets.map((a) => [a.omekaId, a.order]);
    expect(order(items)).toEqual([
      [31, 0],
      [30, 1],
    ]);
    expect(order(items.map((i) => (i.id === 10 ? { ...i, primaryMediaId: 30 } : i)))).toEqual([
      [30, 0],
      [31, 1],
    ]);
  });

  it("says when the template can't hold an import, or requires what isn't there (T-100)", () => {
    const p = planOmekaImport(
      input({
        template: {
          ...OMEKA_TEST_TEMPLATE,
          fields: OMEKA_TEST_TEMPLATE.fields.map((f) =>
            f.key === "creator" ? { ...f, required: true } : f,
          ),
        },
        maxFileBytes: 1000,
      }),
    );
    expect(p.report.templateLacksKinds).toEqual(["archival_unit", "digital_asset"]);
    // Three items, two collections and one file, none with a creator.
    expect(p.report.missingRequired).toEqual([{ field: "creator", label: "Creator", records: 6 }]);
    expect(p.report.tooLargeFiles).toEqual([{ mediaId: 31, bytes: 1234 }]);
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
    expect(
      omekaHtmlText("<p>Floats&nbsp;&amp; <b>horses</b>.</p><p>It&rsquo;s &#233;t&#xe9;</p>"),
    ).toBe("Floats & horses. It\u2019s \u00e9t\u00e9");
    // Read once: what was written as text stays text.
    expect(omekaHtmlText("&amp;lt;b&amp;gt;")).toBe("&lt;b&gt;");
    expect(omekaHtmlText("a < b <SCRIPT>x<b></script >c<!-- > --> d <!-- e")).toBe(
      "a < b c d <!-- e",
    );
  });

  it("reads the old Windows characters and capital letters as a browser does (S-1829)", () => {
    expect(omekaHtmlText("1900&#150;1910, &#147;&Ntilde;&#x94; &pound;5 &Eacute;t&eacute;")).toBe(
      "1900\u20131910, \u201c\u00d1\u201d \u00a35 \u00c9t\u00e9",
    );
  });

  it("takes no longer over marks never closed than over any other text (S-1829)", () => {
    const from = performance.now();
    for (const mark of ["<", "<!--", "<!-->", "<script>", "<style>"]) {
      omekaHtmlText(mark.repeat(200_000));
    }
    expect(performance.now() - from).toBeLessThan(3_000);
  });
});

describe("media with no file of their own (S-1815)", () => {
  it("keep what Omeka says of them in the item's staff notes, private words as private", () => {
    const [video] = media.filter((m) => m.ingester === "youtube");
    if (video === undefined) throw new Error("fixture");
    const said = {
      ...video,
      altText: "A parade.",
      values: {
        "dcterms:title": [{ kind: "literal" as const, public: true, text: "Parade film" }],
        "dcterms:description": [
          { kind: "literal" as const, public: true, text: "The 1950 parade." },
          { kind: "literal" as const, public: false, text: "Lent by a neighbor." },
        ],
      },
    };
    const plan = planOmekaImport(input({ media: media.map((m) => (m === video ? said : m)) }));
    const fields = plan.items.find((i) => i.omekaId === video.itemId)?.fields;
    expect(fields?.staff_notes).toContain("Description: The 1950 parade.");
    expect(fields?.staff_notes).toContain("Description: Lent by a neighbor.");
    expect(fields?.staff_notes).toContain("A parade.");
    expect(JSON.stringify(fields?.omeka_media)).not.toContain("neighbor");
    expect(JSON.stringify(plan.report)).not.toContain("neighbor");
  });

  it("and one whose file is lost keeps its words too", () => {
    const lost = media.find((m) => m.id === 31);
    if (lost === undefined) throw new Error("fixture");
    const plan = planOmekaImport(input({ files: {} }));
    expect(plan.items.find((i) => i.omekaId === 10)?.fields.staff_notes).toContain(
      lost.altText ?? "?",
    );
  });
});
