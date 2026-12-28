// The links to "How to read our records" (S-426): on the footer and on an
// item's page while the site has that page live, and nowhere otherwise.
// Every name is invented.
import { beforeAll, describe, expect, it } from "vitest";
import { itemPage, lookOf, siteCss } from "./public-pages.js";
import { loadPublicWords } from "./public-words.js";

const RECORD = "0b0e0c4a-1111-4222-8333-4444555566ab";
const PAGE = "7b3c5d2e-4c6e-4f80-9bac-1d2e3f4a5b6c";
const LINK = /<a href="\/how-to-read-our-records">How to read our records<\/a>/g;

const look = (pageAddresses: Record<string, string>) =>
  lookOf(
    {
      siteName: "Invented Archive",
      theme: null,
      adjustments: null,
      logo: null,
      pageAddresses,
    },
    false,
  );
const item = (pageAddresses: Record<string, string>) =>
  itemPage(look(pageAddresses), {
    id: `https://archive.example.org/records/${RECORD}`,
    recordId: RECORD,
    dublinCore: { title: ["[Children on a pier]"] },
    files: [],
  }).body;

describe("links to How to read our records (S-426)", () => {
  beforeAll(async () => {
    await loadPublicWords();
  });

  it("links from the footer and from the item while the page is live", () => {
    const body = item({ [PAGE]: "/how-to-read-our-records" });
    expect(body.match(LINK)).toHaveLength(2);
    expect(body.indexOf("item-reading-link")).toBeLessThan(body.indexOf("</article>"));
    expect(body.slice(body.indexOf("<footer"))).toContain('class="reading-link"');
  });

  it("isn't repeated under a footer that has the link itself (S-2700)", () => {
    const body = itemPage(
      lookOf(
        {
          siteName: "Invented Archive",
          theme: null,
          adjustments: null,
          logo: null,
          pageAddresses: { [PAGE]: "/how-to-read-our-records" },
          menus: { footer: [{ label: "Reading them", link: { type: "page", pageId: PAGE } }] },
        },
        false,
      ),
      {
        id: `https://archive.example.org/records/${RECORD}`,
        recordId: RECORD,
        dublinCore: { title: ["[Children on a pier]"] },
        files: [],
      },
    ).body;
    const footer = body.slice(body.indexOf("<footer"));
    expect(footer.match(/href="\/how-to-read-our-records"/g)).toHaveLength(1);
    expect(footer).toContain("Reading them");
  });

  it("ends the footer with one line: the site's name, then the credit (S-2700)", () => {
    const footer = item({}).split("<footer")[1] ?? "";
    expect(footer.replaceAll(/\s+/g, " ")).toMatch(
      /<div class="footer-end"> <p>Invented Archive<\/p> <p class="powered-by">.*?<\/p> <\/div> <\/footer>/,
    );
  });

  it("shows no link on a site without it", () => {
    expect(item({ [PAGE]: "/about" })).not.toContain("how-to-read-our-records");
    expect(item({})).not.toContain("how-to-read-our-records");
  });
});

describe("a photo's source on a built page (S-2710)", () => {
  it("sits with the caption, with no space of the picture's own between them", () => {
    const css = siteCss(look({}));
    expect(css).toContain(".bpb-widget__inner>.page-image{margin:0}");
    expect(css).toMatch(
      /\.page-image figcaption\)\+\.bpb-widget-text-editor:has\(\.bpb-text>p:only-child>a\)\{margin-top:calc\(/,
    );
  });
});
