import { describe, expect, it } from "vitest";
import {
  aboutPanel,
  apaCitation,
  detailsPanel,
  itemFacts,
  itemStory,
  readableSubjects,
  rightsPanel,
  subjectsPanel,
} from "./public-item-parts.js";

describe("itemStory's description (S-428)", () => {
  it("keeps paragraphs and line breaks, and shows Label: paragraphs as facts", () => {
    const out = String(
      itemStory({
        description: [
          "The club's work.\n\nDates: 1955-2011.\n\nExtent: 78 items.\n\nCite as: [Item title], Weed 'N Wish.\n\nA closing <b>note</b>\nwith a second line.",
        ],
      }),
    );
    expect(out).toContain("<p>The club&#39;s work.</p>");
    expect(out).toMatch(/<dt>Dates<\/dt>\s*<dd>1955-2011\.<\/dd>/);
    expect(out).toMatch(/<dt>Cite as<\/dt>/);
    expect(out).toContain("&lt;b&gt;note&lt;/b&gt;");
    expect(out).toMatch(/A closing &lt;b&gt;note&lt;\/b&gt;\s*<br \/>with a second line\./);
    expect(out.match(/<dl class="item-facts description-facts">/g)?.length).toBe(1);
  });

  it("leaves a one-paragraph description as one paragraph", () => {
    const out = String(itemStory({ description: ["Just a photograph of a house."] }));
    expect(out).toContain("<p>Just a photograph of a house.</p>");
    expect(out).not.toContain("<dl");
  });
});

describe("where each public field sits (S-431, S-625)", () => {
  it("puts places in About, subjects in their own tab, the original in Technical details", () => {
    const dc = {
      spatial: ["Dickinson, Texas"],
      subject: ["Churches", "Schools"],
      description: ["A class."],
    };
    const about = String(aboutPanel(dc, "item", "/contact"));
    const where = about.indexOf('id="item-where"');
    expect(where).toBeGreaterThan(-1);
    // The description is beside the picture, not said again here (T-204j).
    expect(about).not.toContain("A class.");
    expect(String(itemStory(dc))).toContain("A class.");
    expect(about.indexOf("Do you know more")).toBeGreaterThan(where);
    expect(about).not.toContain("Schools");
    expect(about).not.toContain("See the original");
    const subjects = String(subjectsPanel(dc));
    expect(subjects).toContain('<a href="/search?subject=Churches">Churches</a>');
    expect(subjects).toContain("/search?subject=Schools");
    const details = {
      dc,
      recordId: "00000000-0000-4000-8000-000000000001",
      files: [],
      manifest: false,
      ead: false,
    };
    const shown = String(detailsPanel({ ...details, contact: "/contact" }));
    expect(shown).toContain("See the original");
    expect(shown).toContain('<a href="/contact">');
    expect(shown).not.toContain("Schools");
    expect(String(detailsPanel(details))).not.toContain("See the original");
  });

  it("names a standard rights statement, and has nothing to show without rights or subjects", () => {
    const rights = String(
      rightsPanel({
        rights: ["http://rightsstatements.org/vocab/InC/1.0/", "Ask <first>"],
        rightsHolder: ["Invented holder"],
        provenance: ["Gift of an invented family"],
      }),
    );
    expect(rights).toContain(
      '<a href="http://rightsstatements.org/vocab/InC/1.0/">In Copyright</a>',
    );
    expect(rights).toContain("Ask &lt;first&gt;");
    expect(rights).toContain("Invented holder");
    expect(rights).toContain("Credit line");
    expect(rightsPanel({ title: ["x"] })).toBe("");
    expect(subjectsPanel({ subject: ["http://id.loc.gov/authorities/subjects/sh1"] })).toBe("");
  });

  it("shows a linked subject's relationship on its own value", () => {
    const out = String(
      subjectsPanel(
        { subject: ["http://id.loc.gov/x", "Depots", "Ada"] },
        new Map([["subject#2", "shows <b>"]]),
      ),
    );
    expect(out).toMatch(/<li><a href="[^"]+">Depots<\/a><\/li>/);
    expect(out).toMatch(/shows &lt;b&gt;:<\/span>\s*<a href="[^"]+">Ada<\/a>/);
  });
});

describe("Topics are words, not web addresses (S-432)", () => {
  it("leaves the headings' Library of Congress addresses out", () => {
    const dc = {
      subject: ["Roads", "http://id.loc.gov/authorities/subjects/sh85114617", "Trees"],
    };
    expect(readableSubjects(dc)).toEqual(["Roads", "Trees"]);
    const subjects = String(subjectsPanel(dc));
    expect(subjects).toContain(">Roads</a>");
    expect(subjects).not.toContain("id.loc.gov");
  });

  it("shows a heading's label once when a local subject has the same words (D-413)", () => {
    const dc = { subject: ["Portraits", "Railroads--History", "portraits", " Portraits "] };
    expect(readableSubjects(dc)).toEqual(["Portraits", "Railroads--History"]);
  });
});

describe('"Download MARC" beside "Download EAD" (S-237)', () => {
  const base = {
    dc: { title: ["An invented fonds"] },
    recordId: "00000000-0000-4000-8000-000000000001",
    files: [],
    manifest: false,
  };
  it("is shown for a unit's finding aid, in the page's words, and never without the EAD link", () => {
    const unit = String(detailsPanel({ ...base, ead: true, marcLabel: "MARC <record>" }));
    expect(unit).toContain(
      '<li><a href="/records/00000000-0000-4000-8000-000000000001/marc">MARC &lt;record&gt;</a></li>',
    );
    expect(unit.indexOf("/ead")).toBeLessThan(unit.indexOf("/marc"));
    expect(String(detailsPanel({ ...base, ead: false, marcLabel: "MARC" }))).not.toContain("/marc");
    expect(String(detailsPanel({ ...base, ead: true }))).not.toContain("/marc");
  });
});

describe('"Print this finding aid" (T-152d)', () => {
  const base = {
    dc: { title: ["An invented fonds"] },
    recordId: "00000000-0000-4000-8000-000000000001",
    files: [],
    manifest: false,
  };
  it("links a unit's page to its finding aid's PDF, in the page's words, and nothing else's", () => {
    const unit = String(detailsPanel({ ...base, ead: true, printLabel: "Print <this>" }));
    expect(unit).toContain(
      '<a download href="/records/00000000-0000-4000-8000-000000000001/finding-aid.pdf">Print &lt;this&gt;</a>',
    );
    expect(String(detailsPanel({ ...base, ead: false, printLabel: "Print" }))).not.toContain(
      "finding-aid.pdf",
    );
  });
});

describe("what the full review found (S-1584)", () => {
  it("keeps the paragraphs and facts of text whose lines end as Windows ends them", () => {
    const out = String(
      itemStory({ description: ["The first.\r\n\r\nDates: 1955.\r\n\r\nThe last\r\nline."] }),
    );
    expect(out).toContain("<p>The first.</p>");
    expect(out).toMatch(/<dt>Dates<\/dt>\s*<dd>1955\.<\/dd>/);
    expect(out).toMatch(/<p>The last\s*<br \/>line\.<\/p>/);
  });

  it("names a creator written and linked alike once", () => {
    const out = String(itemFacts({ creator: ["Ng, Ada", "Ng, Ada", "Ruiz, Bo"] }));
    expect(out.match(/>Ng, Ada</g)?.length).toBe(1);
    expect(out).toContain(">Ruiz, Bo<");
  });

  it("cites every initial of a name written J.A.", () => {
    const cite = (name: string) =>
      String(
        apaCitation({
          title: "An invented depot",
          creators: [name],
          siteName: "Invented Archives",
          accessed: "2026-12-29",
        }),
      );
    expect(cite("Smith, J.A.")).toMatch(/^Smith, J\. A\. /);
    expect(cite("Smith, J. A.")).toMatch(/^Smith, J\. A\. /);
    expect(cite("Smith, Jean-Paul")).toMatch(/^Smith, J\.-P\. /);
  });
});
