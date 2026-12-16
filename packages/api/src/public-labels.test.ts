// A public record's TK and BC Labels and Notices on its item page (T-173b,
// D-600): each one's name and short form, its community and the community's
// wording in its own language, as text readable with scripts off, every value
// escaped; nothing when there are none. Every name is invented.
import { describe, expect, it } from "vitest";
import { DEFAULT_LOOK, itemPage } from "./public-pages.js";
import type { PublicItemView } from "./public-api.js";

const RECORD = "0b0e0c4a-1111-4222-8333-4444555566bb";
const look = { ...DEFAULT_LOOK, siteName: "Invented Archive", logo: undefined };

function view(culturalLabels?: PublicItemView["culturalLabels"]): PublicItemView {
  return {
    id: `https://archive.example/records/${RECORD}`,
    recordId: RECORD,
    dublinCore: { title: ["An invented woven basket"] },
    files: [],
    ...(culturalLabels === undefined ? {} : { culturalLabels }),
  };
}

function section(body: string): string {
  return /<section class="item-labels"[\s\S]*?<\/section>/.exec(body)?.[0] ?? "";
}

describe("TK and BC Labels on the item page", () => {
  it("shows each Label's name, community and wording, escaped, with its language", () => {
    const body = itemPage(
      look,
      view([
        {
          code: "tk_seasonal",
          name: "TK Seasonal",
          abbreviation: "TK S",
          community: "Invented <River> People",
          text: "Shown in winter only <script>.",
          language: "haw",
        },
        {
          code: "notice_attribution_incomplete",
          name: "Attribution Incomplete Notice",
          abbreviation: "",
          community: "",
          text: "",
          language: null,
        },
      ]),
    ).body;
    const found = section(body);
    expect(found).toContain("Traditional Knowledge and Biocultural Labels");
    expect(found).toMatch(/<strong>TK Seasonal<\/strong\s*>/);
    expect(found).toContain("(TK S)");
    expect(found).toContain("Applied by Invented &lt;River&gt; People");
    expect(found).toContain('lang="haw"');
    expect(found).toContain("Shown in winter only &lt;script&gt;.");
    expect(found).not.toContain("<script>");
    expect(found).toContain("item-label-notice");
    expect(found).toContain("Attribution Incomplete Notice");
    // A Notice naming no community says nothing of one.
    expect(found.match(/Applied by/g)).toHaveLength(1);
  });

  it("draws nothing for a record without them", () => {
    expect(itemPage(look, view()).body).not.toContain("item-labels");
    expect(itemPage(look, view([])).body).not.toContain("item-labels");
  });
});
