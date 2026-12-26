/**
 * What a new exhibit starts with (T-207e, D-1060): a main page and one page
 * under it, each leading to the other. The main page has its introduction
 * and the list of the exhibit's pages as elements of its own, locked
 * (`SitePage.locks`): they can be moved and reworded, not removed. Its title
 * is drawn by the page itself, so it is always there. Pure, and safe in a
 * browser: the admin and the service both start one here.
 */
import type { SiteMenuItem } from "../site-menus.js";
import type { SitePage } from "../site-pages.js";
import type { BlueprintPage, WidgetElement } from "./types.js";

/** The words it starts with, in the language of whoever makes it. */
export interface StartingWords {
  /** The first page's title. */
  readonly firstPage: string;
  /** What the menu calls the main page. */
  readonly start: string;
  /** Where the introduction goes, and the first page's text, for someone to replace. */
  readonly introduction: string;
  readonly firstText: string;
  /** What the two locked elements are called. */
  readonly introductionName: string;
  readonly listName: string;
}

export const STARTING_WORDS: StartingWords = Object.freeze({
  firstPage: "First page",
  start: "Start",
  introduction: "[Say in a few sentences what this exhibit is about.]",
  firstText: "[Begin the story here.]",
  introductionName: "Introduction",
  listName: "List of the exhibit's pages",
});

/** The widget that lists an exhibit's pages, on its main page. */
export const EXHIBIT_PAGES_WIDGET = "exhibit-pages";

const words = (id: string, text: string): WidgetElement => ({
  id,
  elType: "widget",
  widgetType: "text-editor",
  settings: { editor: [{ type: "paragraph", runs: [{ text }] }] },
});

/** One section, as wide as the page's words, as a starter page's is. */
const built = (...elements: readonly WidgetElement[]): BlueprintPage => ({
  v: 1,
  elements: [
    {
      id: "exbody1",
      elType: "section",
      settings: {
        gap: "no",
        padding: { top: "", right: 20, bottom: 32, left: 20, unit: "px", linked: false },
      },
      elements: [
        {
          id: "excolumn",
          elType: "column",
          settings: { _column_size: 100, _inline_size: 100 },
          elements: [...elements],
        },
      ],
    },
  ],
});

/** An exhibit's new main page. */
export function startingMainPage(
  page: { readonly id: string; readonly title: string; readonly address: string },
  said: StartingWords = STARTING_WORDS,
): SitePage {
  return {
    ...page,
    blocks: [],
    blueprint: built(words("exintro", said.introduction), {
      id: "expages",
      elType: "widget",
      widgetType: EXHIBIT_PAGES_WIDGET,
      settings: {},
    }),
    locks: [
      { id: "exintro", name: said.introductionName },
      { id: "expages", name: said.listName },
    ],
  };
}

/** Its first page after that one. */
export function startingFirstPage(
  page: { readonly id: string; readonly address: string },
  said: StartingWords = STARTING_WORDS,
): SitePage {
  return {
    ...page,
    title: said.firstPage,
    blocks: [],
    blueprint: built(words("exfirst", said.firstText)),
  };
}

/** The menu it starts with: its main page, then the first page. */
export function startingMenu(
  mainPageId: string,
  firstPageId: string,
  said: StartingWords = STARTING_WORDS,
): readonly SiteMenuItem[] {
  return [
    { label: said.start, link: { type: "page", pageId: mainPageId } },
    { label: said.firstPage, link: { type: "page", pageId: firstPageId } },
  ];
}

/** The end of an address made from words: small letters, digits and dashes; "" when none are left. */
export function slugOf(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "");
}
