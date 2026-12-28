// The list pages and Search as a site arranges them (T-205e): the same words
// and links whatever the order, the locked parts always there, a site's own
// wording, and the Research view's filters beside its results. Subjects has a
// page at last. Every value is invented.
import { beforeAll, describe, expect, it } from "vitest";
import { PAGE_PARTS, type ArrangedPageKey } from "@oculus/core/page-part-list";
import { html, isPageReply } from "./pages.js";
import { booksPage } from "./public-books.js";
import { browseFilters, browseHref, filterWords } from "./public-browse-filters.js";
import { dictionaryPage } from "./public-dictionary.js";
import { namesPage } from "./public-name-lists.js";
import type { DrawnEntry } from "./public-page-parts.js";
import {
  DEFAULT_LOOK,
  arrangedPage,
  browsePage,
  eventsListPage,
  loadPageParts,
  newsListPage,
  type Look,
} from "./public-pages.js";
import { searchResultsPage, type SearchResults, type SearchState } from "./public-search-page.js";
import { deedFormsPage, newspapersPage, subjectsPage } from "./public-standard-lists.js";

beforeAll(loadPageParts);

type Key = Exclude<
  ArrangedPageKey,
  "home" | "item" | "collection" | "entity" | "not_found" | "password" | "restricted"
>;
const look = (key: Key, entries?: readonly DrawnEntry[]): Look => ({
  ...DEFAULT_LOOK,
  siteName: "Invented Archive",
  logo: undefined,
  ...(entries === undefined ? {} : { pageParts: { [key]: entries } }),
});
const usual = (key: Key): DrawnEntry[] => PAGE_PARTS[key].map((p) => ({ part: p.key }));

const cards = [{ id: "r1", title: "An invented <lantern>", marked: false }] as never;
/** The names list as its two addresses draw it (S-2900). */
const names = (list: "people" | "places") => (l: Look) =>
  namesPage(
    l,
    { list, typed: "", page: 1 },
    {
      counts: { people: 100, families: 0, organizations: 1, places: 100 },
      letters: ["A", "B"],
      letter: "A",
      total: 100,
    },
    [{ id: "r1", list, records: 2, title: "An invented <lantern>, 1901-1950" }],
  ).body;
const PHOTOGRAPH = "http://purl.org/dc/dcmitype/StillImage";
const STATE: SearchState = {
  q: "old lamp",
  part: "title",
  exact: true,
  conditions: [{ op: "not", words: "train" }],
  sort: "relevance",
  page: 1,
  filters: { type: PHOTOGRAPH, decade: 1920 },
  did: "in",
};
const results = (view: "browse" | "research"): SearchResults => ({
  state: STATE,
  view,
  entries: [{ id: "r1", title: "An invented <lantern>", type: PHOTOGRAPH, date: "1921-03" }],
  total: 60,
  before: 12,
  more: true,
  facets: {
    types: [{ value: PHOTOGRAPH, count: 3 }],
    subjects: [{ value: "Bridges", count: 2 }],
    decades: [{ value: "1920", count: 2 }],
    places: [{ value: "Dickinson", count: 1 }],
    collections: [{ value: "Photos", count: 1 }],
    images: 2,
  },
  chipCounts: new Map([["type", 4]]),
  sortFields: [{ key: "taken", label: "Taken" }],
});
const NARROWED = {
  ids: ["r1"],
  total: 60,
  types: [{ value: PHOTOGRAPH, count: 3 }],
  decades: [{ value: "1920", count: 60 }],
  subjects: [{ value: "Boats & <b>", count: 2 }],
};
const search = (view: "browse" | "research" | "form") => (l: Look) =>
  searchResultsPage(
    {
      layout: (page) =>
        html`<!doctype html><title>t</title>
          <main id="main" tabindex="-1">${page.main}</main>`,
      cards: () => html`<ul class="cards"></ul>`,
      pageNumbers: () => html`<nav class="page-numbers">1 2</nav>`,
      scriptSrc: "/site/search.js",
      arranged: arrangedPage(l, "search"),
    },
    view === "form" ? { ...STATE, q: "" } : STATE,
    view === "form" ? "browse" : view,
    view === "form" ? undefined : results(view),
  ).body;

const PAGES: readonly (readonly [string, Key, (l: Look) => string])[] = [
  ["browse", "browse", (l) => browsePage(l, cards, 2, 3).body],
  [
    "browse, narrowed",
    "browse",
    (l) =>
      browsePage(l, cards, 1, 3, {
        filters: browseFilters({ decade: 1920 }, NARROWED, undefined),
        words: filterWords({ decade: 1920 }),
        href: (n) => browseHref({ decade: 1920 }, n),
      }).body,
  ],
  ["people", "people", names("people")],
  ["places", "places", names("places")],
  [
    "subjects",
    "subjects",
    (l) => subjectsPage(l, [{ label: "Boats & <b>", records: 2 }], undefined)?.body ?? "",
  ],
  [
    "news",
    "news",
    (l) =>
      newsListPage(l, {
        posts: [{ slug: "one", title: "One", date: "2026-12-01", paragraphs: ["Words"] }] as never,
        page: 2,
        more: true,
      }).body,
  ],
  [
    "events",
    "events",
    (l) => eventsListPage(l, { events: [], page: 2, more: true, timeZone: "UTC" }).body,
  ],
  ["books", "books", (l) => booksPage(l, [], { page: 1, pages: 2, q: "" }).body],
  [
    "newspapers",
    "newspapers",
    (l) =>
      newspapersPage(l, [{ id: "n1", title: "The Invented Times" }], { page: 1, pages: 2 }).body,
  ],
  [
    "dictionary",
    "dictionary",
    (l) =>
      dictionaryPage(l, [], {
        page: 1,
        pages: 2,
        letters: ["A", "B"],
        lists: [{ id: "w1", title: "Boat words" }] as never,
      }).body,
  ],
  [
    "deed",
    "deed",
    (l) => deedFormsPage(l, [{ templateId: "d1", title: "Our deed", language: "en" }], true).body,
  ],
  ["search form", "search", search("form")],
  ["search, Browse view", "search", search("browse")],
  ["search, Research view", "search", search("research")],
];

const main = (body: string) =>
  body.slice(body.indexOf('<main id="main"'), body.indexOf("</main>")).replace(/\s+/g, " ");
/** What a page says, whatever the order: its words and addresses, sorted. */
const said = (body: string) =>
  [...main(body).matchAll(/>([^<>]*[^<>\s][^<>]*)<|(?:href|src|id|name|class)="([^"]*)"/g)]
    .map((m) => (m[1] ?? m[2] ?? "").trim())
    .filter((s) => !s.startsWith("research"))
    .sort();

describe.each(PAGES)("the %s page, arranged (T-205e)", (_name, key, draw) => {
  it("says the same in its usual order and turned round, none lost, none twice", () => {
    const plain = draw(look(key));
    expect(plain).toMatch(/<h1>[^<]/);
    const same = draw(look(key, usual(key)));
    expect(said(same)).toEqual(said(plain));
    if (key !== "search") {
      const strip = (body: string) => main(body).replace(/>\s+/g, ">").replace(/\s+</g, "<");
      expect(strip(same)).toBe(strip(plain));
    }
    const turned = draw(look(key, usual(key).reverse()));
    expect(said(turned)).toEqual(said(plain));
    expect(turned.match(/<h1>/g)).toHaveLength(1);
    const last = PAGE_PARTS[key].findIndex((p) => p.key === "title");
    expect(last).toBe(0);
    expect(main(turned).trimEnd()).not.toMatch(/^<main[^>]*> ?<h1>/);
  });

  it("has the site's own title, on the page and its tab, and what it added, as text", () => {
    const entries: DrawnEntry[] = [
      { block: { type: "text", paragraphs: ["Come & <see>"] } },
      ...usual(key).map((e) =>
        "part" in e && e.part === "title" ? { ...e, words: "Look <up>" } : e,
      ),
    ];
    const body = draw(look(key, entries));
    expect(body).toContain("<h1>Look &lt;up&gt;</h1>");
    expect(main(body)).toMatch(/<div class="page-added">.*Come &amp; &lt;see&gt;.*<h1>/);
    if (key !== "search") expect(body).toMatch(/<title>Look &lt;up&gt;/);
  });
});

describe("arranging the lists", () => {
  it("locks what the plan says each keeps", () => {
    const locked = (key: Key) => PAGE_PARTS[key].filter((p) => p.locked === true).map((p) => p.key);
    // Browse keeps its filters too (S-1060).
    expect(locked("browse")).toEqual(["title", "filters", "list", "page_numbers"]);
    for (const key of ["subjects", "people", "places"] as const) {
      expect(locked(key)).toEqual(["title", "list", "page_numbers"]);
    }
    expect(locked("search")).toEqual(
      expect.arrayContaining(["search", "advanced", "filters", "sort", "results", "page_numbers"]),
    );
    for (const key of ["news", "events", "books", "newspapers", "dictionary", "deed"] as const) {
      expect(locked(key)).toEqual(expect.arrayContaining(["title", "list"]));
    }
  });

  it("keeps a search's or a letter's own title, whatever the page is called", () => {
    const named = usual("books").map((e) =>
      "part" in e && e.part === "title" ? { ...e, words: "Reading room" } : e,
    );
    const found = booksPage(look("books", named), [], { page: 1, pages: 1, q: "boats" }).body;
    expect(found).not.toContain("Reading room");
    expect(found).toMatch(/<h1>[^<]*boats/);
  });

  it("puts the Research view's filters beside its results, on the side the site chose, or above", () => {
    const at = (body: string, words: string) => main(body).indexOf(words);
    const order = (...first: string[]): DrawnEntry[] => [
      ...first.map((part) => ({ part })),
      ...usual("search").filter((e) => "part" in e && !first.includes(e.part)),
    ];
    const draw = (entries: readonly DrawnEntry[]) => search("research")(look("search", entries));
    const beside = draw(usual("search"));
    expect(at(beside, '<div class="research">')).toBeGreaterThan(-1);
    const after = draw(order("title", "search", "results", "page_numbers", "filters"));
    expect(at(after, '<div class="research research-after">')).toBeGreaterThan(-1);
    const apart = draw(order("title", "filters", "search", "results"));
    expect(main(apart)).not.toMatch(/<div class="research[ "]/);
    expect(said(apart)).toEqual(said(beside));
  });
});

describe("the Subjects page (T-205e)", () => {
  const subjects = Array.from({ length: 130 }, (_, i) => ({
    label: `Subject ${String(i).padStart(3, "0")}`,
    records: i + 1,
  })).reverse();
  it("lists the subjects by name, each to its records, a hundred a page", () => {
    const first = subjectsPage(look("subjects"), subjects, undefined);
    expect(first?.status).toBe(200);
    expect(first?.body).toMatch(/Subject 000<\/a\s*>\s*<span class="muted"\s*>1 record</);
    expect(first?.body).toContain('href="/search?subject=Subject%20099"');
    expect(first?.body).not.toContain("Subject 100");
    expect(first?.body).toContain('href="/subjects?page=2"');
    expect(subjectsPage(look("subjects"), subjects, "2")?.body).toContain("Subject 129");
  });
  it("has no page past its last, and says when the list isn't ready", () => {
    for (const page of ["3", "0", "x", ["1"], "1e3"]) {
      expect(subjectsPage(look("subjects"), subjects, page)).toBeUndefined();
    }
    const waiting = subjectsPage(look("subjects"), null, undefined);
    expect(isPageReply(waiting)).toBe(true);
    expect([waiting?.status, waiting?.body.includes("being put together")]).toEqual([503, true]);
  });
});
