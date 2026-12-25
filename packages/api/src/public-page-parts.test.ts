// Record pages drawn in the order a site arranged them (T-205f): every part
// moves, none of them loses or gains a value, and what has nothing public
// draws nothing. Every value is invented.
import { beforeAll, describe, expect, it } from "vitest";
import { PAGE_PARTS } from "@oculus/core/page-part-list";
import {
  DEFAULT_LOOK,
  defaultHomePage,
  itemPage,
  loadPageParts,
  notFoundPage,
  passwordPage,
  restrictedPage,
  type HomeContent,
  type Look,
} from "./public-pages.js";
import type { DrawnEntry } from "./public-page-parts.js";

const RECORD = "0b0e0c4a-1111-4222-8333-444455556666";
const OTHER = "0b0e0c4a-1111-4222-8333-444455557777";
type Kind = keyof typeof PAGE_PARTS;

const look = (pageParts?: Look["pageParts"]): Look => ({
  ...DEFAULT_LOOK,
  siteName: "Invented Society",
  logo: undefined,
  ...(pageParts === undefined ? {} : { pageParts }),
});
const VIEW = {
  id: `http://127.0.0.1/records/${RECORD}`,
  recordId: RECORD,
  dublinCore: {
    title: ["An invented depot"],
    description: ["An invented view."],
    creator: ["Invented Photographer"],
    date: ["1912"],
    language: ["en"],
    subject: ["Railroads"],
    rights: ["http://rightsstatements.org/vocab/InC/1.0/"],
    type: ["http://purl.org/dc/dcmitype/StillImage"],
  },
  files: [],
  inPerson: true,
  partOf: { url: `http://127.0.0.1/records/${OTHER}`, title: "Invented album" },
} as const;
const CONTENTS = {
  kind: "list",
  level: "series",
  parts: [{ id: OTHER, title: "Invented folder" }],
  page: 1,
  previous: false,
  next: false,
  cut: false,
} as unknown as Parameters<typeof itemPage>[2];
const NAMING = {
  noun: "person",
  records: [{ id: OTHER, title: "Invented portrait" }],
  page: 1,
  previous: false,
  next: false,
} as unknown as Parameters<typeof itemPage>[3];

const usual = (kind: Kind): DrawnEntry[] => PAGE_PARTS[kind].map((p) => ({ part: p.key }));
const draw = (kind: Kind, entries?: readonly DrawnEntry[]) =>
  itemPage(
    look(entries === undefined ? undefined : { [kind]: entries }),
    VIEW,
    kind === "collection" ? CONTENTS : undefined,
    kind === "entity" ? NAMING : undefined,
    undefined,
    undefined,
    [],
    [],
    { messages: true, save: true, transcribe: true },
    Date.UTC(2026, 11, 25),
  ).body;
const main = (body: string) =>
  body.slice(body.indexOf("<article"), body.indexOf("</article>")).replace(/\s+/g, " ");
/** What a page says, whatever the order: its words and addresses, sorted. */
const said = (body: string) =>
  [...main(body).matchAll(/>([^<>]*[^<>\s][^<>]*)<|(?:href|src|id)="([^"]*)"/g)]
    .map((m) => (m[1] ?? m[2] ?? "").trim())
    .sort();
const at = (body: string, words: string) => {
  const i = main(body).indexOf(words);
  expect(i, words).toBeGreaterThan(-1);
  return i;
};

beforeAll(loadPageParts);

describe.each(["item", "collection", "entity"] as const)("the %s page, arranged", (kind) => {
  it("in its usual order reads as it does unarranged", () => {
    const strip = (body: string) => main(body).replace(/>\s+/g, ">").replace(/\s+</g, "<");
    expect(strip(draw(kind, usual(kind)))).toBe(strip(draw(kind)));
  });

  it("turned round says the same things, none lost, none twice", () => {
    const turned = draw(kind, usual(kind).reverse());
    expect(said(turned)).toEqual(said(draw(kind)));
    expect(at(turned, "item-panel-rights")).toBeLessThan(at(turned, "<h1>"));
    expect(turned.match(/<h1>/g)).toHaveLength(1);
  });

  it("draws a part its list doesn't have at the end, never dropping it", () => {
    const body = draw(
      kind,
      usual(kind).filter((e) => !("part" in e && e.part === "rights")),
    );
    expect(said(body).filter((s) => s !== "item-tab")).toEqual(
      said(draw(kind)).filter((s) => s !== "item-tab"),
    );
    expect(at(body, "item-panel-rights")).toBeGreaterThan(at(body, "/site/messages/"));
  });
});

describe("arranging a record's page", () => {
  const put = (key: string, change: object): DrawnEntry[] =>
    usual("item").map((e) => ("part" in e && e.part === key ? { ...e, ...change } : e));

  it("leaves out what the site left out, and names parts as it does", () => {
    const body = draw("item", put("subjects", { off: true }));
    expect(body).not.toContain("item-panel-subjects");
    expect(body).toContain("item-panel-rights");
    const named = draw("item", put("about", { words: "More on this {type} <b>" }));
    expect(named).toContain("More on this photograph &lt;b&gt;");
    expect(draw("item", put("part_of", { words: "From" }))).toMatch(/class="part-of">\s*From\s*<a/);
    const collection = usual("collection").map((e) =>
      "part" in e && e.part === "contents" ? { ...e, words: "In this box" } : e,
    );
    expect(draw("collection", collection)).toContain('<h2 id="item-contents">In this box</h2>');
  });

  it("offers no Cite button to a page whose citations are left out", () => {
    const off = usual("collection").map((e) =>
      "part" in e && e.part === "citations" ? { ...e, off: true as const } : e,
    );
    expect(draw("collection")).toContain("#item-panel-citations");
    expect(draw("collection", off)).not.toContain("citations");
  });

  it("draws what was added as text, between the parts it was put between", () => {
    const added: DrawnEntry = {
      block: { type: "text", paragraphs: ["Ask us <script>alert(1)</script>"] },
    };
    const list = usual("item");
    const facts = list.findIndex((e) => "part" in e && e.part === "facts");
    const body = draw("item", [...list.slice(0, facts), added, ...list.slice(facts)]);
    expect(body).toContain("Ask us &lt;script&gt;");
    expect(at(body, "Ask us")).toBeGreaterThan(at(body, "item-story"));
    expect(at(body, "Ask us")).toBeLessThan(at(body, "item-facts"));
    // An empty list of links (every one to something not public) leaves no box behind.
    const none = draw("item", [{ block: { type: "links", links: [] } }, ...list]);
    expect(none).not.toContain("page-added");
  });

  it("puts the picture beside what follows it, or beside what comes before when it is last", () => {
    const list = usual("item").filter((e) => !("part" in e && e.part === "picture"));
    const save = list.findIndex((e) => "part" in e && e.part === "save");
    const last = draw("item", [
      ...list.slice(0, save + 1),
      { part: "picture" },
      ...list.slice(save + 1),
    ]);
    expect(last).toContain("item-top has-picture picture-last");
    const second = draw("item", [
      { part: "title" },
      { part: "picture" },
      ...list.filter((e) => !("part" in e && e.part === "title")),
    ]);
    expect(at(second, "<h1>")).toBeLessThan(at(second, 'class="item-images"'));
    expect(second).not.toContain("picture-last");
  });

  it("splits the folds when something is put between them, their address on the first only", () => {
    const list = usual("item");
    const rights = list.findIndex((e) => "part" in e && e.part === "rights");
    const body = draw("item", [
      ...list.slice(0, rights),
      { part: "messages" },
      ...list.slice(rights).filter((e) => !("part" in e && e.part === "messages")),
    ]);
    expect(body.match(/id="item-tab"/g)).toHaveLength(1);
    expect(body.match(/class="item-folds"/g)).toHaveLength(2);
  });
});

describe("Home and the system pages, arranged (T-205g)", () => {
  const HOME: HomeContent = {
    recent: [{ id: OTHER, title: "Invented kettle" }],
    random: [{ id: RECORD, title: "Invented lamp" }],
    facets: {
      types: [{ value: "Letter", count: 2 }],
      subjects: [{ value: "Railroads", count: 1 }],
      decades: [{ value: "1910", count: 3 }],
    } as unknown as NonNullable<HomeContent["facets"]>,
  };
  const pages = {
    home: (l: Look) => defaultHomePage(l, HOME),
    not_found: notFoundPage,
    password: (l: Look) => passwordPage(l, { state: { kind: "wrong" }, returnTo: "/x" }),
    restricted: restrictedPage,
  };
  type Page = keyof typeof pages;
  const body = (page: Page, entries?: readonly DrawnEntry[]) =>
    pages[page](look(entries === undefined ? undefined : { [page]: entries })).body;
  const inMain = (text: string) =>
    text
      .slice(text.indexOf("<main"), text.indexOf("</main>"))
      .replace(/\s+/g, " ")
      .replace(/> /g, ">")
      .replace(/ </g, "<");

  it("read as they do unarranged in their usual order, page not found with its search box", () => {
    const hero = (text: string) =>
      inMain(text)
        .replace('<section class="home-hero" aria-labelledby="home-title">', "<HERO>")
        .replace('<div class="home-hero">', "<HERO>")
        .replace(/<\/p><\/(section|div)><section/, "</p></HERO><section");
    expect(hero(body("home", usual("home")))).toBe(hero(body("home")));
    for (const page of ["password", "restricted"] as const) {
      expect(inMain(body(page, usual(page)))).toBe(inMain(body(page)));
    }
    const search = /<form class="page-search".*?<\/form>/;
    expect(inMain(body("not_found"))).not.toMatch(search);
    const found = inMain(body("not_found", usual("not_found")));
    expect(found).toMatch(search);
    expect(found.replace(search, "")).toBe(inMain(body("not_found")));
  });

  it.each(["home", "not_found", "password", "restricted"] as const)(
    "keep every part of %s when turned round, under one heading",
    (page) => {
      const turned = inMain(body(page, usual(page).reverse()));
      expect(turned.match(/<h1/g)).toHaveLength(1);
      const words = (text: string) => [...text.matchAll(/>([^<>]+)</g)].map((m) => m[1]).sort();
      expect(words(turned)).toEqual(words(inMain(body(page, usual(page)))));
      expect(pages[page](look({ [page]: usual(page) })).status).toBe(
        page === "home" ? 200 : page === "not_found" ? 404 : 403,
      );
    },
  );

  it("say the site's own words, with its name where {site} stands", () => {
    const with_ = (page: Page, key: string, words: string) =>
      body(
        page,
        usual(page).map((e) => ("part" in e && e.part === key ? { ...e, words } : e)),
      );
    expect(with_("restricted", "message", "{site} <is> closed.")).toContain(
      "Invented Society &lt;is&gt; closed.",
    );
    expect(with_("password", "title", "Members only")).toContain("<title>Error: Members only");
    expect(with_("not_found", "home", "Start again")).toContain(">Start again</a>");
    expect(with_("home", "recent", "Just in")).toMatch(/id="home-recent">\s*Just in\s*</);
    // What replaces {site} is text, not a pattern.
    const odd = { ...look({ restricted: [{ part: "message", words: "At {site}" }] }) };
    expect(restrictedPage({ ...odd, siteName: "A $& B" }).body).toContain("At A $&amp; B");
  });

  it("keep what went wrong with the password box", () => {
    const turned = body("password", [...usual("password")].reverse());
    const text = inMain(turned);
    expect(text.indexOf('id="password-error"')).toBeLessThan(text.indexOf("<form"));
    expect(text.indexOf('id="password-error"')).toBeGreaterThan(text.indexOf("Don"));
  });
});
