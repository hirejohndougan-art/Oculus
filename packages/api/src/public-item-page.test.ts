// The public item page's first facts and tabs (S-204, D-269): the four facts
// from each starter template's public Dublin Core (DACS, Spectrum, the
// digital asset), no gap where a fact is empty, tabs that are links and work
// with scripts off, and only the public values the page is given. Every
// value is invented.
import { describe, expect, it } from "vitest";
import {
  DACS_DUBLIN_CORE,
  DIGITAL_ASSET_DUBLIN_CORE,
  SPECTRUM_DUBLIN_CORE,
  type DublinCoreMappingPreset,
} from "@oculus/core";
import { DEFAULT_LOOK, itemPage } from "./public-pages.js";
import { ITEM_TABS, itemNoun, itemTabOf, type ItemTab } from "./public-item-parts.js";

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

  it("labels the item's type and names the About tab after it", () => {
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

describe("the item page's tabs (S-204)", () => {
  it("are links that work with scripts off, the open one marked; both panels are drawn", () => {
    const about = page({ title: ["x"], format: ["Glass plate"], language: ["English"] });
    const tab = (t: string, href: string, current: boolean) =>
      new RegExp(
        `<a\\s+href="${href.replace(/[?]/g, "\\?")}"\\s+data-tab="${t}"\\s+aria-controls="item-panel-${t}"${current ? '\\s+aria-current="page"' : ""}\\s*>`,
      );
    expect(about).toMatch(tab("about", `/records/${RECORD}#item-tab`, true));
    expect(about).toMatch(tab("details", `/records/${RECORD}?tab=details#item-tab`, false));
    expect(about).toContain("Language");
    // The other tab's panel is in the page, hidden, for switching without a reload (John, 2026-12-07).
    expect(about).toContain("Glass plate");
    expect(about).toMatch(
      /id="item-panel-about"[^>]*data-panel="about"[^>]*aria-labelledby="item-heading-about"\s*>/,
    );
    expect(about).toMatch(/id="item-panel-details"[^>]*\shidden\s*>/);
    const details = page(
      { title: ["x"], format: ["Glass plate"], language: ["English"] },
      "details",
    );
    expect(details).toMatch(tab("details", `/records/${RECORD}?tab=details#item-tab`, true));
    expect(details).toMatch(/id="item-panel-about"[^>]*\shidden\s*>/);
    expect(details).toContain("Glass plate");
    expect(details).toContain(`href="/records/${RECORD}?format=json"`);
    // Only the server's own script, for the tabs and Copy: the page reads without it.
    for (const body of [about, details]) {
      expect(
        body.replace(/<script src="\/site\/search\.js\?v=[0-9a-f]{16}"><\/script>/g, ""),
      ).not.toMatch(/<script/i);
    }
    for (const t of ITEM_TABS) expect(itemTabOf(t)).toBe(t);
    expect(itemTabOf("secret")).toBe("about");
  });

  it("asks visitors who know more to the contact page, and offers the original", () => {
    const body = page({ title: ["x"], spatial: ["Dickinson"] });
    expect(body).toContain("Do you know more about this item?");
    expect(body).toContain('<a href="/contact">Tell us</a>');
    expect(body).toContain("See the original");
  });

  it("draws five tabs in order, one panel open, and leaves an empty one out (S-625)", () => {
    const full = { title: ["x"], subject: ["Depots"], rights: ["Ask first"] };
    const tabs = (body: string) => [...body.matchAll(/data-tab="(\w+)"/g)].map((m) => m[1]);
    const shown = (body: string) =>
      [...body.matchAll(/data-panel="(\w+)"\s+aria-labelledby="[\w-]+"\s*(hidden)?\s*>/g)]
        .filter((m) => m[2] === undefined)
        .map((m) => m[1]);
    for (const tab of ITEM_TABS) {
      const body = page(full, tab);
      expect(tabs(body)).toEqual([...ITEM_TABS]);
      expect(shown(body)).toEqual([tab]);
      expect(body.match(/aria-current="page"/g)?.length).toBe(1);
    }
    // No subject, no rights: no such tabs, and an address asking for one opens About.
    const bare = page({ title: ["x"] }, "rights");
    expect(tabs(bare)).toEqual(["about", "citations", "details"]);
    expect(shown(bare)).toEqual(["about"]);
  });

  it("has the description in About, not beside the picture (S-625)", () => {
    const body = page({ title: ["x"], description: ["An invented view."] });
    expect(body.indexOf("An invented view.", body.indexOf("<main"))).toBeGreaterThan(
      body.indexOf('id="item-panel-about"'),
    );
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

describe("the item page's tab labels as a site renames them (S-213)", () => {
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
    const tabs = body.slice(
      body.indexOf('<nav class="item-tabs"'),
      body.indexOf("</nav>", body.indexOf('<nav class="item-tabs"')),
    );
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
