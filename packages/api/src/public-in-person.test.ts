// "Available to view in person" (T-132c, D-404): the placeholder the public
// pages draw where a hidden asset's picture would be: the words as text and
// nothing else, decoration hidden from screen readers, the same scatter for
// a record on every visit, fixed colours on every site, and only where the
// page is told a hidden asset stands for the record. Every record invented.
import { describe, expect, it } from "vitest";
import { isArtifactIconId } from "@oculus/core";
import { EN_BASE as EN } from "@oculus/core/i18n";
import {
  IN_PERSON_HREF,
  IN_PERSON_ICONS,
  IN_PERSON_SCATTER,
  IN_PERSON_STYLE,
  inPersonCss,
  inPersonHtml,
} from "./public-item-parts.js";
import {
  DEFAULT_LOOK,
  browsePage,
  collectionCardsHtml,
  itemPage,
  siteCss,
} from "./public-pages.js";
import { staticMarkOf } from "./static-cache.js";

const A = "0b0e0c4a-1111-4222-8333-444455556666";
const B = "7c1d2e3f-4444-4555-8666-777788889999";
const look = { ...DEFAULT_LOOK, siteName: "Invented Society", logo: undefined };

const text = (value: unknown) => String(value);
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

const IN_PERSON_WORDS = EN["public.in_person"] ?? "";

describe("the placeholder (T-132c)", () => {
  it("says only the catalog's words, from icons that exist, never the padlock among them", () => {
    expect(IN_PERSON_WORDS).toBe("Available to view in person");
    for (const id of [...IN_PERSON_ICONS, "padlock"])
      expect([id, isArtifactIconId(id)]).toEqual([id, true]);
    expect(IN_PERSON_ICONS).not.toContain("padlock");
    expect(new Set(IN_PERSON_ICONS).size).toBe(IN_PERSON_ICONS.length);
  });

  it("is text for screen readers, its pictures decoration, the same for a record on every visit", () => {
    const one = text(inPersonHtml(A, "page"));
    expect(one).toBe(text(inPersonHtml(A, "page")));
    expect(count(one, IN_PERSON_WORDS)).toBe(1);
    // Every picture has empty alt text; the scatter is hidden from screen readers.
    expect(count(one, "<img")).toBe(IN_PERSON_SCATTER + 1);
    expect(count(one, 'alt=""')).toBe(IN_PERSON_SCATTER + 1);
    expect(one).toContain('class="in-person-icons" aria-hidden="true"');
    expect(one).toContain("/site/artifact-icons/padlock.svg");
    expect(one).not.toMatch(/style=|<script|role="img"|aria-label/);
    // Another record, another scatter (icons or their arrangement).
    expect(text(inPersonHtml(B, "page"))).not.toBe(one);
    expect(text(inPersonHtml(A, "card"))).toContain("in-person-small");
  });

  it("in a search result's small cell, the padlock and the words for screen readers only", () => {
    const thumb = text(inPersonHtml(A, "thumb"));
    expect(thumb).toContain(`<span class="visually-hidden">${IN_PERSON_WORDS}</span>`);
    expect(count(thumb, "<img")).toBe(1);
  });

  it("keeps the sign-in screen's colours, whatever the site's theme, with Roboto 700 for its words", () => {
    const css = inPersonCss("/site/fonts/x.woff2").join("\n");
    for (const colour of ["#f3f5f9", "#1d3461", "#f28c28", "#ffffff"])
      expect(css).toContain(colour);
    expect(css).toContain('font-family:"Oculus In Person"');
    expect(css).not.toMatch(/animation|transition/);
    expect(IN_PERSON_STYLE).toMatch(
      /@font-face\{font-family:"Oculus In Person";[^}]*\/site\/fonts\/roboto-latin-700-normal\.woff2/,
    );
    // Its own stylesheet, linked where it is drawn; the site's stays the theme's.
    expect(IN_PERSON_HREF).toMatch(/^\/site\/in-person\.css\?v=[0-9a-f]{16}$/);
    expect(text(inPersonHtml(A, "card"))).toContain(
      `<link rel="stylesheet" href="${IN_PERSON_HREF}" />`,
    );
    expect(text(inPersonHtml(A, "thumb"))).toContain(IN_PERSON_HREF);
    expect(siteCss(look)).not.toContain("in-person-card");
    expect(
      staticMarkOf({
        method: "GET",
        url: IN_PERSON_HREF,
        status: 200,
        headers: {},
        body: Buffer.from(IN_PERSON_STYLE, "utf8"),
      }),
    ).toBe("versioned");
  });
});

describe("where the public pages draw it (T-132c)", () => {
  const view = {
    id: `http://127.0.0.1/records/${A}`,
    recordId: A,
    dublinCore: { title: ["An invented log"] },
    files: [],
  };

  it("on an item's page with no picture, only when a hidden asset stands for it", () => {
    expect(itemPage(look, { ...view, inPerson: true }).body).toContain("in-person-page");
    expect(itemPage(look, view).body).not.toContain("in-person");
  });

  it("on Browse cards and collection cards with no picture", () => {
    const browse = browsePage(
      look,
      [
        { id: A, title: "An invented log", inPerson: true },
        { id: B, title: "An invented map" },
      ],
      1,
      1,
    ).body;
    expect(count(browse, IN_PERSON_WORDS)).toBe(1);
    expect(browse).toContain("home-card-empty");
    const cards = text(
      collectionCardsHtml(undefined, [{ id: A, title: "Invented papers", inPerson: true }]),
    );
    expect(cards).toContain(IN_PERSON_WORDS);
    // A card with a picture shows the picture, never the placeholder.
    const pictured = browsePage(
      look,
      [{ id: A, title: "An invented log", fileId: B, inPerson: true }],
      1,
      1,
    ).body;
    expect(pictured).not.toContain(IN_PERSON_WORDS);
  });
});
