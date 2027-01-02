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
import { CARDS_WIDGET } from "./draw-cards.js";
import type { BlueprintPage, SectionElement, WidgetElement } from "./types.js";

/**
 * How a new exhibit's first page can start (T-207p; John, 2026-12-25):
 * plain, or laid out for a kind of story with places to fill in. The main
 * page is the same for all of them, its two locked elements with it, and
 * everything on the first page is an element like any other: to be
 * reworded, moved or taken off.
 */
export const EXHIBIT_LAYOUTS = Object.freeze([
  "plain",
  "photo_essay",
  "timeline",
  "map_tour",
  "one_object",
  "cards",
] as const);
export type ExhibitLayout = (typeof EXHIBIT_LAYOUTS)[number];
export const isExhibitLayout = (value: unknown): value is ExhibitLayout =>
  (EXHIBIT_LAYOUTS as readonly unknown[]).includes(value);

/** What each layout's first page says until someone writes it. */
export interface LayoutWords {
  readonly photo_essay: {
    readonly title: string;
    readonly lead: string;
    /** Beside each picture. */
    readonly picture: string;
  };
  readonly timeline: {
    readonly title: string;
    readonly lead: string;
    readonly date: string;
    readonly event: string;
    readonly text: string;
  };
  readonly map_tour: {
    readonly title: string;
    readonly lead: string;
    readonly map: string;
    readonly stop: string;
    readonly text: string;
  };
  readonly one_object: {
    readonly title: string;
    readonly lead: string;
    /** The table's caption, its two columns, and its rows: what, then where it is written. */
    readonly facts: string;
    readonly columns: readonly [string, string];
    readonly rows: readonly (readonly [string, string])[];
    readonly closer: string;
    readonly detail: string;
    readonly meaning: string;
    readonly story: string;
  };
  /** One item and its story at a time (S-3800). */
  readonly cards: {
    readonly title: string;
    readonly date: string;
    readonly name: string;
    readonly text: string;
  };
}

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
  readonly layouts: LayoutWords;
}

export const STARTING_WORDS: StartingWords = Object.freeze<StartingWords>({
  firstPage: "First page",
  start: "Start",
  introduction: "[Say in a few sentences what this exhibit is about.]",
  firstText: "[Begin the story here.]",
  introductionName: "Introduction",
  listName: "List of the exhibit's pages",
  layouts: {
    photo_essay: {
      title: "Photo essay",
      lead: "[Say what these pictures are of, and why they belong together.]",
      picture: "[Say what this picture shows, who is in it, and when it was taken.]",
    },
    timeline: {
      title: "Timeline",
      lead: "[Say what these years were about.]",
      date: "[Year]",
      event: "[What happened]",
      text: "[A sentence or two about it.]",
    },
    map_tour: {
      title: "Map tour",
      lead: "[Say where the tour goes, then choose its places in the map below.]",
      map: "The stops",
      stop: "[Name of the stop]",
      text: "[Say what happened here, and what is left to see.]",
    },
    one_object: {
      title: "A closer look",
      lead: "[Say what this is, in a sentence anyone would understand.]",
      facts: "The facts",
      columns: ["What", "This one"],
      rows: [
        ["Made in", "[Year or years]"],
        ["Made by", "[Maker]"],
        ["Made of", "[Materials]"],
        ["Size", "[Height and width]"],
      ],
      closer: "Look closer",
      detail: "[Point out one detail: a mark, a repair, a name.]",
      meaning: "What it tells us",
      story: "[Say who used it, and what it says about their lives.]",
    },
    cards: {
      title: "The story",
      date: "[Year]",
      name: "[Name of the item]",
      text: "[Tell its story in a few sentences.]",
    },
  },
});

/**
 * The header it starts with (S-2950; John, 2026-12-27: "don't suggest any,
 * start with a plain color and the user needs to choose the header"): the
 * link back, its name and its menu on the header's own color, no picture.
 */
export const STARTING_HEADER = Object.freeze({
  blocks: Object.freeze([]),
  picture: Object.freeze({ kind: "none" as const }),
});

/** The widget that lists an exhibit's pages, on its main page. */
export const EXHIBIT_PAGES_WIDGET = "exhibit-pages";

const words = (id: string, text: string): WidgetElement => ({
  id,
  elType: "widget",
  widgetType: "text-editor",
  settings: { editor: [{ type: "paragraph", runs: [{ text }] }] },
});

/** One section, as wide as the page's words, as a starter page's is; its columns side by side where there is room. */
const section = (n: number, ...columns: readonly (readonly WidgetElement[])[]): SectionElement => {
  const size = 100 / columns.length;
  return {
    id: `exbody${String(n)}`,
    elType: "section",
    settings: {
      gap: columns.length === 1 ? "no" : "wide",
      padding: { top: "", right: 20, bottom: 32, left: 20, unit: "px", linked: false },
    },
    elements: columns.map((elements, at) => ({
      id: n === 1 && at === 0 ? "excolumn" : `excol${String(n)}${String(at + 1)}`,
      elType: "column",
      settings: { _column_size: size, _inline_size: size },
      elements: [...elements],
    })),
  };
};
const built = (...elements: readonly WidgetElement[]): BlueprintPage => ({
  v: 1,
  elements: [section(1, elements)],
});

const widget = (
  id: string,
  widgetType: string,
  settings: WidgetElement["settings"] = {},
): WidgetElement => ({ id, elType: "widget", widgetType, settings });
const heading = (id: string, title: string) => widget(id, "heading", { title, tag: "h2" });

/** Each layout's first page, but for the plain one's. */
const LAYOUTS: Readonly<{
  [K in keyof LayoutWords]: (said: LayoutWords[K]) => readonly SectionElement[];
}> = {
  // Pictures and words beside each other, changing sides as they go down.
  photo_essay: ({ lead, picture }) => [
    section(1, [words("exlead", lead)]),
    ...[2, 3, 4].map((n) => {
      const shown = [widget(`expic${String(n)}`, "image")];
      const told = [words(`extext${String(n)}`, picture)];
      return n % 2 === 0 ? section(n, shown, told) : section(n, told, shown);
    }),
  ],
  timeline: ({ title, lead, date, event, text }) => [
    section(1, [
      words("exlead", lead),
      widget("exline", "timeline", {
        items: [1, 2, 3].map((n) => ({
          _id: `exevent${String(n)}`,
          date,
          title: event,
          content: [{ type: "paragraph", runs: [{ text }] }],
        })),
        // Right under the page's own title, so each event is a main heading.
        title_tag: "h2",
        aria_label: title,
      }),
    ]),
  ],
  map_tour: ({ lead, map, stop, text }) => [
    section(1, [
      words("exlead", lead),
      widget("exmap", "places-map", { heading: map, tour: "walking" }),
    ]),
    ...[2, 3, 4].map((n) =>
      section(
        n,
        [heading(`exstop${String(n)}`, stop), words(`extext${String(n)}`, text)],
        [widget(`expic${String(n)}`, "image")],
      ),
    ),
  ],
  one_object: ({ lead, facts, columns, rows, closer, detail, meaning, story }) => [
    section(
      1,
      [widget("expic1", "image")],
      [
        words("exlead", lead),
        widget("exfacts", "data-table", {
          header: columns.join(" | "),
          rows: rows.map((cells, n) => ({
            _id: `exfact${String(n + 1)}`,
            cells: cells.join(" | "),
          })),
          row_headers: "yes",
          caption: facts,
        }),
      ],
    ),
    section(
      2,
      [heading("excloser", closer), words("exdetail", detail)],
      [widget("expic2", "image")],
    ),
    section(3, [heading("exmeaning", meaning), words("exstory", story)]),
  ],
  // The cards alone, as wide as the window: one fills it.
  cards: ({ title, date, name, text }) => [
    {
      id: "exbody1",
      elType: "section",
      settings: { gap: "no", content_width: "full" },
      elements: [
        {
          id: "excolumn",
          elType: "column",
          settings: { _column_size: 100, _inline_size: 100 },
          elements: [
            widget("excards", CARDS_WIDGET, {
              label: title,
              cards: [1, 2, 3].map((n) => ({
                _id: `excard${String(n)}`,
                date,
                title: name,
                content: [{ type: "paragraph", runs: [{ text }] }],
              })),
            }),
          ],
        },
      ],
    },
  ],
};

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

/** What the first page is called, which its address and its place in the menu follow. */
export const firstPageTitle = (
  said: StartingWords = STARTING_WORDS,
  layout: ExhibitLayout = "plain",
): string => (layout === "plain" ? said.firstPage : said.layouts[layout].title);

/** Its first page after that one, laid out as asked. */
export function startingFirstPage(
  page: { readonly id: string; readonly address: string },
  said: StartingWords = STARTING_WORDS,
  layout: ExhibitLayout = "plain",
): SitePage {
  return {
    ...page,
    title: firstPageTitle(said, layout),
    blocks: [],
    blueprint:
      layout === "plain"
        ? built(words("exfirst", said.firstText))
        : // The words go with the layout of the same name.
          { v: 1, elements: LAYOUTS[layout](said.layouts[layout] as never) },
  };
}

/** The menu it starts with: its main page, then the first page. */
export function startingMenu(
  mainPageId: string,
  firstPageId: string,
  said: StartingWords = STARTING_WORDS,
  layout: ExhibitLayout = "plain",
): readonly SiteMenuItem[] {
  return [
    { label: said.start, link: { type: "page", pageId: mainPageId } },
    { label: firstPageTitle(said, layout), link: { type: "page", pageId: firstPageId } },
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
