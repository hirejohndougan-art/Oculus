// Builder pages on the public sites (T-131d, D-247): a page with a layout is
// drawn as sections, columns, boxes and widgets, each widget exactly as the
// simple editor's block is, with its own stylesheet from 'self' and no
// inline styles. Every name here is invented.
import { describe, expect, it } from "vitest";
import { newRecordId, type SitePage } from "@oculus/core";
import { validateSitePage } from "@oculus/core/site-checks";
import {
  DEFAULT_LOOK,
  PAGE_STYLES_PATH,
  pageStyles,
  sitePage,
  type Look,
  loadLayoutEngine,
  readyPage,
} from "./public-pages.js";

// Loaded with a site's first built page (S-551); drawn here without one.
await loadLayoutEngine();

const look: Look = { ...DEFAULT_LOOK, siteName: "Invented Archive", logo: undefined };

function page(input: unknown): SitePage {
  const checked = validateSitePage(input);
  if (!checked.ok) throw new Error(JSON.stringify(checked.issues));
  return checked.value;
}

const globalId = newRecordId();
const built = page({
  id: newRecordId(),
  title: "Visit the depot",
  address: "/visit",
  blocks: [],
  layout: {
    sections: [
      {
        id: "sec001",
        kind: "section",
        style: { desktop: { background: "surface" } },
        children: [
          {
            id: "col001",
            kind: "column",
            span: { desktop: 6 },
            children: [
              {
                id: "wid001",
                kind: "widget",
                widget: "heading",
                settings: { level: 2, text: "Opening <hours>" },
              },
              { id: "wid002", kind: "widget", widget: "search", settings: {} },
            ],
          },
          {
            id: "col002",
            kind: "column",
            span: { desktop: 6 },
            children: [
              {
                id: "box001",
                kind: "box",
                flow: { desktop: "row" },
                children: [
                  { id: "wid003", kind: "widget", widget: "search", settings: { label: "Find" } },
                  { id: "wid004", kind: "widget", widget: "global", settings: { globalId } },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
});

const found = {
  page: built,
  globals: {
    [globalId]: {
      id: globalId,
      name: "Hours note",
      blocks: [{ type: "text", paragraphs: ["Closed on holidays."] }],
    },
  },
  pageAddresses: {},
  publicRecords: [],
};

describe("a builder page on the public site", async () => {
  await readyPage(found);
  const reply = sitePage(look, built, found);

  it("draws its sections, columns, boxes and widgets in reading order, text escaped", () => {
    const body = reply.body;
    expect(body).toContain('<section class="bl bl-sec001">');
    expect(body).toContain('<div class="bl bl-col002">');
    expect(body).toContain('<div class="bl bl-box001">');
    expect(body).toContain("<h2>Opening &lt;hours&gt;</h2>");
    expect(body).toContain("<p>Closed on holidays.</p>");
    // Search boxes are numbered in reading order, as on a simple page.
    expect(body.indexOf('id="page-search-1"')).toBeLessThan(body.indexOf('id="page-search-2"'));
    expect(body).toContain(">Find</label>");
    expect(body).not.toMatch(/\sstyle="/);
  });

  it("links its own stylesheet from the site, versioned by what it holds", () => {
    const { css, version } = pageStyles(built.layout ?? { sections: [] }, look);
    expect(reply.body).toContain(
      `<link rel="stylesheet" href="${PAGE_STYLES_PATH}/${built.id}.css?v=${version}" />`,
    );
    expect(css).toContain(`.bl-sec001{display:grid`);
    expect(css).toContain(`background-color:${look.colors.surface.toLowerCase()}`);
    expect(css).not.toContain("hours");
  });

  it("leaves a simple page as it was, with no stylesheet of its own", () => {
    const simple = page({
      id: newRecordId(),
      title: "About",
      address: "/about",
      blocks: [{ type: "heading", level: 2, text: "Our story" }],
    });
    const reply = sitePage(look, simple, { ...found, page: simple });
    const body = reply.body;
    expect(body).toContain("<h2>Our story</h2>");
    expect(body).not.toContain(PAGE_STYLES_PATH);
    expect(body).not.toContain("builder-page");
    // The edit bar's Edit page opens the simple editor for it, the builder for a builder page (T-131q).
    expect(reply.editInBuilder).toBeUndefined();
    expect(sitePage(look, built, found).editInBuilder).toBe(true);
  });

  it("draws a link with a word in bold as one link (S-1896)", () => {
    const link = { type: "home" };
    const runs = [
      { text: "Read ", link },
      { text: "The Lamp", bold: true, link },
      { text: ".", link },
      { text: " Then rest." },
    ];
    const simple = page({
      id: newRecordId(),
      title: "About",
      address: "/about",
      blocks: [{ type: "richtext", content: [{ type: "paragraph", runs }] }],
    });
    expect(sitePage(look, simple, { ...found, page: simple }).body).toContain(
      '<p><a href="/">Read <strong>The Lamp</strong>.</a> Then rest.</p>',
    );
  });
});
