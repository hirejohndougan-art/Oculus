// The public item page (S-204, D-269; T-204j): the facts beside the picture
// from each starter template's public Dublin Core (DACS, Spectrum, the
// digital asset), no gap where a fact is empty; the description there too, a
// long one's rest folded; the longer parts folded under it, working with
// scripts off, the one an address asks for open; and only the public values
// the page is given. Every value is invented.
import { describe, expect, it } from "vitest";
import {
  DACS_DUBLIN_CORE,
  DIGITAL_ASSET_DUBLIN_CORE,
  SPECTRUM_DUBLIN_CORE,
  type DublinCoreMappingPreset,
} from "@oculus/core";
import { DEFAULT_LOOK, itemPage } from "./public-pages.js";
import { ITEM_TABS, itemNoun, itemTabOf, storyCut, type ItemTab } from "./public-item-parts.js";

const RECORD = "0b0e0c4a-1111-4222-8333-444455556666";
const look = {
  ...DEFAULT_LOOK,
  siteName: "Invented Society",
  logo: undefined,
  menus: { main: [{ label: "Contact us", href: "/contact" }], footer: [] },
};

/** The public Dublin Core a starter template's mapping gives for invented values. */
function dublinCoreOf(preset: DublinCoreMappingPreset): Record<string, string[]> {
  const invented: Record<string, string> = {
    creator: "Invented Photographer <Studio>",
    date: "1912",
    created: "1912-05",
    spatial: "Dickinson",
    description: "An invented view of the depot.",
    identifier: "2026.001",
    rights: "http://rightsstatements.org/vocab/InC/1.0/",
    subject: "Railroads",
    type: "http://purl.org/dc/dcmitype/StillImage",
    extent: "1 print",
  };
  const dc: Record<string, string[]> = { title: ["An invented depot"] };
  for (const entry of preset.entries) {
    const value = invented[entry.term];
    if (value !== undefined) dc[entry.term] = [value];
  }
  return dc;
}

const page = (dublinCore: Record<string, string[]>, tab?: ItemTab) =>
  itemPage(look, {
    id: `http://127.0.0.1/records/${RECORD}`,
    recordId: RECORD,
    dublinCore,
    files: [],
    ...(tab === undefined ? {} : { tab }),
  }).body;

describe("the item page's first facts (S-204)", () => {
  it.each([
    ["DACS", DACS_DUBLIN_CORE],
    ["Spectrum", SPECTRUM_DUBLIN_CORE],
    ["digital asset", DIGITAL_ASSET_DUBLIN_CORE],
  ] as const)("render from the %s starter's public fields", (_name, preset) => {
    const body = page(dublinCoreOf(preset));
    const facts = body.slice(body.indexOf('<dl class="item-facts">'), body.indexOf("</dl>"));
    expect(facts).toContain("<dt>Creator</dt>");
    expect(facts).toContain("Invented Photographer &lt;Studio&gt;");
    expect(facts).toContain(
      `href="/search?q=${encodeURIComponent("Invented Photographer <Studio>")}&amp;in=creator"`,
    );
    expect(facts).toContain("<dt>Date</dt>");
    expect(facts).toMatch(/1912|May 1912/);
    expect(facts).toContain("<dt>Place</dt>");
    expect(facts).toContain('href="/search?place=Dickinson"');
    // No template publishes a donor: "Given by" is left out, leaving no gap.
    expect(facts).not.toContain("Given by");
    expect(body).not.toContain("<dt></dt>");
  });

  it("names the donor only from a published provenance value", () => {
    const body = page({ title: ["An invented chair"], provenance: ["Gift of an invented family"] });
    expect(body).toContain("<dt>Given by</dt>");
    expect(body).toMatch(/<dd>an invented family<\/dd>/);
  });

  it("leaves out the whole block when no fact is published", () => {
    const body = page({ title: ["An invented thing"] });
    expect(body).not.toContain('class="item-facts"');
    expect(body).toContain("<h1>An invented thing</h1>");
  });

  it("labels the item's type and names the About fold after it", () => {
    const body = page({ title: ["x"], type: ["http://purl.org/dc/dcmitype/StillImage"] });
    expect(body).toContain('<p class="item-kind">Still image</p>');
    expect(body).toContain("About this photograph");
    expect(itemNoun({ type: ["letter"] })).toBe("letter");
    expect(itemNoun({ type: ["<b>not a noun</b>"] })).toBe("item");
    expect(itemNoun({})).toBe("item");
    expect(page({ title: ["x"] })).toContain("About this item");
  });
});

describe("every published value (S-204's review)", () => {
  it("is in Technical details, past the few the first block shows", () => {
    const creators = Array.from({ length: 8 }, (_, i) => `Invented maker ${String(i + 1)}`);
    const body = page(
      {
        title: ["x"],
        creator: creators,
        date: ["1952"],
        created: ["1950/1955"],
        type: ["http://purl.org/dc/dcmitype/StillImage", "Postcard"],
        spatial: ["A", "B", "C", "D", "E"],
      },
      "details",
    );
    for (const c of creators) expect(body).toContain(c);
    expect(body).toContain("Date created");
    expect(body).toContain("Postcard");
    expect(body).toContain(">E<");
  });

  it("links a value only when a search can take it", () => {
    const long = "y".repeat(201);
    const body = page({ title: ["x"], spatial: [long] });
    expect(body).not.toContain(`/search?place=${long}`);
    expect(body).toContain(long);
  });
});

describe("the item page's folds (S-204, T-204j)", () => {
  it("open at the first, or the one asked for, all of them in the page, and work with scripts off", () => {
    const values = { title: ["x"], format: ["Glass plate"], language: ["English"] };
    const plain = page(values);
    const fold = (body: string, tab: string) =>
      new RegExp(
        `<details\\s+class="item-fold"\\s+name="item-parts"\\s+id="item-panel-${tab}"[^>]*>`,
      ).exec(body)?.[0];
    for (const tab of ["about", "citations", "details"]) {
      expect(fold(plain, tab)).toBeDefined();
      expect(/\sopen\s*>/.test(fold(plain, tab) ?? "")).toBe(tab === "about");
    }
    expect(plain).toContain("Language");
    expect(plain).toContain("Glass plate");
    // An address made while they were tabs opens its own part, and only that.
    const details = page(values, "details");
    expect(fold(details, "details")).toMatch(/\sopen\s*>/);
    expect(fold(details, "about")).not.toMatch(/\sopen\s*>/);
    expect(details).toContain('id="item-tab"');
    expect(details).toContain(`href="/records/${RECORD}?format=json"`);
    // Only the server's own script, for the address and Copy: the page reads without it.
    for (const body of [plain, details]) {
      expect(
        body.replace(/<script src="\/site\/search\.js\?v=[0-9a-f]{16}"><\/script>/g, ""),
      ).not.toMatch(/<script/i);
    }
    for (const t of ITEM_TABS) expect(itemTabOf(t)).toBe(t);
    expect(itemTabOf("secret")).toBeUndefined();
  });

  it("asks visitors who know more to the contact page, and offers the original", () => {
    const body = page({ title: ["x"], spatial: ["Dickinson"] });
    expect(body).toContain("Do you know more about this item?");
    expect(body).toContain('<a href="/contact">Tell us</a>');
    expect(body).toContain("See the original");
  });

  it("draws five in order, one open at most, and leaves an empty one out (S-625)", () => {
    const full = { title: ["x"], subject: ["Depots"], rights: ["Ask first"] };
    const folds = (body: string) => [...body.matchAll(/data-panel="(\w+)"/g)].map((m) => m[1]);
    const shown = (body: string) =>
      [...body.matchAll(/data-panel="(\w+)"\s*open\s*>/g)].map((m) => m[1]);
    expect(shown(page(full))).toEqual(["about"]);
    // "Seen in" is there only for an item an exhibit uses (public-api.seen-in.test.ts).
    const without = ITEM_TABS.filter((tab) => tab !== "seen");
    for (const tab of without) {
      const body = page(full, tab);
      expect(folds(body)).toEqual(without);
      expect(shown(body)).toEqual([tab]);
    }
    expect(folds(page(full, "seen"))).toEqual(without);
    expect(shown(page(full, "seen"))).toEqual(["about"]);
    // No subject, no rights: no such parts, and an address asking for one opens the first.
    const bare = page({ title: ["x"] }, "rights");
    expect(folds(bare)).toEqual(["about", "citations", "details"]);
    expect(shown(bare)).toEqual(["about"]);
    // Nothing more published and no contact page: About is left out too.
    const alone = itemPage(
      { ...look, menus: { main: [], footer: [] } },
      { id: "x", recordId: RECORD, dublinCore: { title: ["x"] }, files: [] },
    ).body;
    expect(folds(alone)).toEqual(["citations", "details"]);
  });

  it("has the description under the picture and what is beside it, before the tabs (S-2101)", () => {
    const body = page({ title: ["x"], description: ["An invented view."] });
    const at = body.indexOf("An invented view.", body.indexOf("<main"));
    const head = body.slice(
      body.indexOf('class="item-head"'),
      body.indexOf('<div class="item-story"'),
    );
    // Out of the column beside the picture, and of the row both are in.
    expect(head.match(/<\/div>/g)?.length).toBe((head.match(/<div/g)?.length ?? 0) + 2);
    expect(at).toBeLessThan(body.indexOf('id="item-tab"'));
    expect(body).not.toContain("item-more");
  });

  it("folds the rest of a long description, losing no word of it", () => {
    const sentences = Array.from({ length: 40 }, (_, i) => `Invented sentence ${String(i + 1)}.`);
    const body = page({ title: ["x"], description: [sentences.join(" ")] });
    const story = body.slice(body.indexOf('class="item-story"'), body.indexOf('id="item-tab"'));
    for (const sentence of sentences) expect(story).toContain(sentence);
    const more = story.indexOf('<details class="item-more">');
    expect(story.indexOf("Invented sentence 1.")).toBeLessThan(more);
    expect(story.indexOf("Invented sentence 40.")).toBeGreaterThan(more);
    expect(story).toContain("<summary>Read more</summary>");
    // Cut after a paragraph, else a sentence, else a word; a short one, never.
    expect(storyCut("y ".repeat(300))).toBeUndefined();
    expect(storyCut(`${"a".repeat(400)}\n\n${"b ".repeat(400)}`)).toBe(402);
    expect(storyCut(`${"a".repeat(300)}. ${"b".repeat(900)}`)).toBe(302);
    expect(storyCut("ab ".repeat(400))).toBe(600);
    expect(storyCut("y".repeat(2000))).toBeUndefined();
  });

  it("offers the citations, and the form for what visitors know where there is one", () => {
    const drawn = (messages: boolean) => {
      const view = {
        id: `http://127.0.0.1/records/${RECORD}`,
        recordId: RECORD,
        dublinCore: { title: ["x"] },
        files: [],
      };
      const none = [undefined, undefined, undefined, undefined] as const;
      const body = itemPage(look, view, ...none, [], [], { messages }).body;
      const start = body.indexOf('<div class="item-actions">');
      return body.slice(start, body.indexOf("</div>", start));
    };
    expect(drawn(true)).toContain(`/records/${RECORD}?tab=citations#item-panel-citations`);
    expect(drawn(true)).toContain(`<a href="/site/messages/${RECORD}">Tell us more about it</a>`);
    expect(drawn(false)).toContain("Cite this");
    expect(drawn(false)).not.toContain("/site/messages/");
  });

  it("cites the item in APA and MLA from its public values, escaped (S-625)", () => {
    const body = page({ title: ["<b>x</b>"], creator: ["Ng, Ada"] }, "citations");
    expect(body).toContain('id="citation-apa"');
    expect(body).toContain('id="citation-mla"');
    expect(body).toContain("<i>&lt;b&gt;x&lt;/b&gt;</i>");
    expect(body).toContain("Ng, A. (n.d.).");
    expect(body).toContain(`/records/${RECORD}`);
    expect(body).toMatch(/data-w-copy="Copy APA citation"/);
    expect(body).not.toContain("<b>x</b>");
  });
});

describe("the item page's fold labels as a site renames them (S-213)", () => {
  const renamed = (labels: { about?: string; details?: string }, tab?: "about" | "details") =>
    itemPage(
      { ...look, itemTabs: labels },
      {
        id: `http://127.0.0.1/records/${RECORD}`,
        recordId: RECORD,
        dublinCore: { title: ["An invented letter"], type: ["Text"] },
        files: [],
        ...(tab === undefined ? {} : { tab }),
      },
    ).body;

  it("draws the site's labels, {type} as the item's type, escaped", () => {
    const body = renamed({ about: "More on this {type} <b>", details: "Catalog data" });
    const tabs = [...body.matchAll(/<h2 id="item-heading-\w+">([\s\S]*?)<\/h2>/g)]
      .map((m) => m[1])
      .join("|");
    expect(tabs).toContain("More on this ");
    expect(tabs).toContain("&lt;b&gt;");
    expect(tabs).not.toContain("<b>");
    expect(tabs).toContain("Catalog data");
    expect(tabs).not.toContain("{type}");
    expect(tabs).not.toContain("Technical details");
    // The open panel's heading follows the label.
    expect(renamed({ details: "Catalog data" }, "details")).toMatch(
      /id="item-heading-details">\s*Catalog data/,
    );
  });

  it("keeps the default for a label left out", () => {
    const body = renamed({ details: "Catalog data" });
    expect(body).toMatch(/About this \w+/);
  });
});

describe("Download and the rights beside the picture (S-1020)", () => {
  const head = (dublinCore: Record<string, string[]>, files: number) => {
    const { body } = itemPage(look, {
      id: `http://127.0.0.1/records/${RECORD}`,
      recordId: RECORD,
      dublinCore,
      files: Array.from({ length: files }, (_, n) => ({
        id: `file-${String(n)}`,
        url: `/records/${RECORD}/files/file-${String(n)}`,
        size: 10,
        mediaType: "application/pdf",
      })),
    });
    return body.slice(body.indexOf('class="item-head"'), body.indexOf('class="item-folds"'));
  };

  it("downloads the one file, lists several, and offers nothing with none", () => {
    const dc = { title: ["An invented depot"] };
    expect(head(dc, 1)).toContain(
      `<a class="item-download" href="/records/${RECORD}/files/file-0" download>Download</a>`,
    );
    expect(head(dc, 3)).toMatch(
      new RegExp(
        `href="/records/${RECORD}\\?tab=details#item-panel-details"\\s+data-fold="details"`,
      ),
    );
    expect(head(dc, 3)).not.toContain(" download>");
    expect(head(dc, 0)).not.toContain("item-download");
  });

  it("names a standard statement and links it, escapes other words, leaves long ones to the fold", () => {
    const uri = "http://rightsstatements.org/vocab/InC/1.0/";
    const out = head({ title: ["A"], rights: [uri, "Ask <us>", "x".repeat(201)] }, 0);
    const rights = out.slice(out.indexOf("item-rights"));
    expect(rights).toContain("<dt>Rights</dt>");
    expect(rights).toMatch(new RegExp(`<a href="${uri}">[^<]+</a>`));
    expect(rights).toContain("Ask &lt;us&gt;");
    expect(rights).not.toContain("xxx");
    expect(head({ title: ["A"] }, 0)).not.toContain("item-rights");
  });
});
