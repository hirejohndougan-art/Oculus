import { describe, expect, it } from "vitest";
import {
  aboutPanel,
  detailsPanel,
  itemAside,
  itemStory,
  readableSubjects,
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

describe("Where and Topics (S-431)", () => {
  it("sit in the About tab, Topics after Where, not in the side panel", () => {
    const dc = {
      spatial: ["Dickinson, Texas"],
      subject: ["Churches", "Schools"],
      description: ["A class."],
    };
    const about = String(aboutPanel(dc, "item", "/contact"));
    const where = about.indexOf('id="item-where"');
    const topics = about.indexOf('id="item-shows"');
    expect(where).toBeGreaterThan(-1);
    expect(topics).toBeGreaterThan(where);
    expect(about).toContain(">Topics</h3>");
    expect(about).toContain("/search?subject=Schools");
    expect(about.indexOf("Do you know more")).toBeGreaterThan(topics);
    const aside = String(itemAside(dc, "/contact"));
    expect(aside).not.toContain("item-where");
    expect(aside).not.toContain("item-shows");
    expect(aside).toContain("See the original");
    expect(String(itemStory(dc))).not.toContain("Topics");
  });
});

describe("Topics are words, not web addresses (S-432)", () => {
  it("leaves the headings' Library of Congress addresses out", () => {
    const dc = {
      subject: ["Roads", "http://id.loc.gov/authorities/subjects/sh85114617", "Trees"],
    };
    expect(readableSubjects(dc)).toEqual(["Roads", "Trees"]);
    const about = String(aboutPanel(dc, "item", "/contact"));
    expect(about).toContain(">Roads</a>");
    expect(about).not.toContain("id.loc.gov");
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
    siteName: "An invented archive",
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
    siteName: "An invented archive",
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
