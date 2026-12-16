// A public record's TK and BC Labels and Notices in its output (T-173b,
// D-600): their lines after the record's own rights in Dublin Core, the
// JSON-LD and OAI-DC alike; the Labels themselves for the item page; and a
// finding aid's "Conditions governing use" note. Everything here is invented.
import { describe, expect, it } from "vitest";
import {
  findingAidFromUnits,
  publicOutput,
  withCulturalLabels,
  type PublicCulturalLabel,
  type PublicOutput,
  type RecordId,
  type Validated,
} from "./index.js";
import { culturalLabelRightsLines } from "./cultural-labels.js";
import { CULTURAL_LABELS_NOTE_HEAD } from "./ead-export.js";
import {
  accessionsFor,
  BASE,
  CHECKERS,
  CNE,
  MAPPING,
  record,
  nowOf,
  viewOf,
  idsOf,
} from "./public-output.fixtures.js";

function ok<T>(result: Validated<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function plainOutput(): PublicOutput {
  const item = record("object", "Invented basket", { rights: { uri: CNE } });
  const view = viewOf([item], item.id);
  return ok(
    publicOutput(view, MAPPING, {
      ...nowOf(view),
      baseUrl: BASE,
      accessions: accessionsFor(view),
      published: [item.id],
      checkers: CHECKERS,
      identifiers: idsOf(view),
    }),
  );
}

const LABELS: readonly PublicCulturalLabel[] = [
  {
    code: "tk_seasonal",
    name: "TK Seasonal",
    abbreviation: "TK S",
    community: "Invented River People",
    text: "Winter\nonly <b>&</b>.",
    language: "en",
  },
  {
    code: "notice_attribution_incomplete",
    name: "Attribution Incomplete Notice",
    abbreviation: "",
    community: "",
    text: "",
    language: null,
  },
];

describe("withCulturalLabels (T-173b)", () => {
  it("adds the lines after the record's own rights in every form", () => {
    const before = plainOutput();
    const after = ok(withCulturalLabels(before, LABELS, culturalLabelRightsLines(LABELS)));
    const own = before.dublinCore.rights ?? [];
    expect(own.length).toBeGreaterThan(0);
    expect(after.dublinCore.rights).toEqual([
      ...own,
      "TK Seasonal (Invented River People): Winter only <b>&</b>.",
      "Attribution Incomplete Notice",
    ]);
    expect(after.culturalLabels).toEqual(LABELS);
    expect(JSON.parse(after.jsonLdText)).toEqual(after.jsonLd);
    const rights = after.jsonLd["dcterms:rights"] as readonly unknown[];
    expect(rights.slice(-2)).toEqual([
      { "rdfs:label": "TK Seasonal (Invented River People): Winter only <b>&</b>." },
      { "rdfs:label": "Attribution Incomplete Notice" },
    ]);
    // Script-safe and XML-escaped, as every value is.
    expect(after.jsonLdText).not.toContain("<b>");
    expect(after.oaiDcXml).toContain(
      "<dc:rights>TK Seasonal (Invented River People): Winter only &lt;b&gt;&amp;&lt;/b&gt;.</dc:rights>",
    );
    // Everything else is the record's own.
    expect(after.id).toBe(before.id);
    expect(after.dublinCore.title).toEqual(before.dublinCore.title);
  });

  it("changes nothing when the record carries none, and drops control characters", () => {
    const before = plainOutput();
    expect(ok(withCulturalLabels(before, [], []))).toBe(before);
    const after = ok(withCulturalLabels(before, [], ["A\u0007line\u0085here", "\u0001"]));
    expect(after.dublinCore.rights?.slice(-1)).toEqual(["A line here"]);
    expect(after.culturalLabels).toBeUndefined();
  });
});

describe("a finding aid's Labels note (T-173b)", () => {
  it("is a public Conditions governing use note", () => {
    const root = "11111111-1111-4111-8111-111111111111" as RecordId;
    const made = findingAidFromUnits(
      root,
      [
        {
          id: root,
          level: "collection",
          title: "Invented papers",
          fields: [],
          culturalLabelLines: culturalLabelRightsLines(LABELS),
        },
      ],
      { audience: "public" },
    );
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    expect(made.value.findingAid.archdesc.notes).toEqual([
      {
        kind: "userestrict",
        head: CULTURAL_LABELS_NOTE_HEAD,
        paragraphs: [
          "TK Seasonal (Invented River People): Winter only <b>&</b>.",
          "Attribution Incomplete Notice",
        ],
        internal: false,
      },
    ]);
  });
});
