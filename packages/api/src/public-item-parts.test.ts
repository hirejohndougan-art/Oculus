import { describe, expect, it } from "vitest";
import { itemAside, itemStory } from "./public-item-parts.js";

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

describe("the side panel (S-430)", () => {
  it("puts Topics last, after Where, and the description has no Topics line", () => {
    const dc = {
      spatial: ["Dickinson, Texas"],
      subject: ["Churches", "Schools"],
      description: ["A class."],
    };
    const aside = String(itemAside(dc, "/contact"));
    const where = aside.indexOf('id="item-where"');
    const shows = aside.indexOf('id="item-shows"');
    expect(where).toBeGreaterThan(-1);
    expect(shows).toBeGreaterThan(aside.indexOf('id="item-related"'));
    expect(shows).toBeGreaterThan(where);
    expect(aside).toContain("/search?subject=Schools");
    expect(String(itemStory(dc))).not.toContain("Topics");
    expect(aside).toContain(">Topics</h2>");
  });
});
