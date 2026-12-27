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
  siteCss,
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
  files: [
    {
      id: "file-0",
      url: `/records/${RECORD}/files/file-0`,
      size: 10,
      mediaType: "application/pdf",
    },
  ],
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
const MORE = {
  collection: { id: OTHER, title: "Invented album" },
  cards: [{ id: OTHER, title: "Invented bridge" }],
};
const draw = (kind: Kind, entries?: readonly DrawnEntry[], files: number = VIEW.files.length) =>
  itemPage(
    look(entries === undefined ? undefined : { [kind]: entries }),
    {
      ...VIEW,
      files: Array.from({ length: files }, (_, n) => ({
        ...VIEW.files[0],
        id: `file-${String(n)}`,
        url: `/records/${RECORD}/files/file-${String(n)}`,
      })),
    },
    kind === "collection" ? CONTENTS : undefined,
    kind === "entity" ? NAMING : undefined,
    undefined,
    undefined,
    [],
    [],
    {
      messages: true,
      save: true,
      transcribe: true,
      ...(kind === "item" ? { more: MORE } : {}),
    },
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

describe("a picture added to an arranged page (S-1120)", () => {
  const picture = (beside?: "left" | "right"): DrawnEntry => ({
    picture: {
      mediaId: OTHER,
      version: 3,
      width: 1600,
      height: 900,
      description: 'The "invented" quay',
      caption: "Invented <quay>",
    },
    ...(beside === undefined ? {} : { beside }),
  });
  const FIGURE = `src="/site/media/${OTHER}?v=3"`;

  it("has a line of its own between two parts, with its words escaped", () => {
    const parts = usual("item");
    const i = parts.findIndex((e) => "part" in e && e.part === "about");
    const body = draw("item", [...parts.slice(0, i), picture(), ...parts.slice(i)]);
    expect(at(body, FIGURE)).toBeLessThan(at(body, "item-panel-about"));
    expect(body).toContain('alt="The &quot;invented&quot; quay"');
    expect(body).toContain('width="1600"');
    expect(body).toContain("Invented &lt;quay&gt;");
    expect(body).not.toContain("page-beside");
  });

  it.each(["left", "right"] as const)("sits on the %s of what comes next, in its place", (side) => {
    const parts = usual("item");
    const i = parts.findIndex((e) => "part" in e && e.part === "rights");
    const body = draw("item", [...parts.slice(0, i), picture(side), ...parts.slice(i)]);
    expect(main(body)).toMatch(
      new RegExp(
        `page-beside on-${side}">\\s*<figure[^]*</figure>\\s*<div>\\s*<details[^>]*rights`,
      ),
    );
    // The folds are still one group, and nothing else is lost.
    expect(body.match(/class="item-folds"/g)).toHaveLength(1);
    expect(said(body)).toEqual(expect.arrayContaining(said(draw("item"))));
  });

  it("skips a part with nothing to show, and stands alone with nothing or a picture next", () => {
    const heading = { block: { type: "heading", level: 2, text: "Visit us" } } as const;
    const beside = draw("item", [
      picture("left"),
      { part: "labels" },
      heading,
      ...usual("item").filter((e) => !("part" in e && e.part === "labels")),
    ]);
    expect(main(beside)).toMatch(/on-left">\s*<figure[^]*<\/figure>\s*<div>\s*<h2>Visit us/);
    const last = draw("item", [...usual("item"), picture("left"), picture("right")]);
    expect(last).not.toContain("page-beside");
    expect(last.split(FIGURE)).toHaveLength(3);
  });

  it("changes the stylesheet only of a site that has one", () => {
    const plain = siteCss(look());
    expect(siteCss(look({ item: usual("item") }))).toBe(plain);
    expect(siteCss(look({ item: [picture("left")] }))).toContain(".page-beside{");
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

  it("moves Download, the rights beside the picture and others of its collection as parts (S-1020)", () => {
    const rest = usual("item").filter(
      (e) => !("part" in e && ["download", "rights_beside", "more_from"].includes(e.part)),
    );
    const moved = draw("item", [
      { part: "more_from", words: "Also <here>" },
      { part: "rights_beside" },
      ...rest,
      { part: "download" },
    ]);
    expect(moved).toMatch(/<h2 id="item-more-from">\s*Also &lt;here&gt;\s*<\/h2>/);
    expect(at(moved, "item-more-from")).toBeLessThan(at(moved, "item-rights"));
    expect(at(moved, "item-rights")).toBeLessThan(at(moved, "<h1>"));
    expect(at(moved, "item-download")).toBeGreaterThan(at(moved, "/site/messages/"));
    const off = draw("item", [
      ...rest,
      { part: "rights_beside" },
      { part: "download", off: true },
      { part: "more_from", off: true },
    ]);
    expect(off).not.toContain("item-download");
    expect(off).not.toContain("item-more-from");
    expect(off).toContain("item-rights");
    // Side by side with Cite this, in the usual order too.
    expect(at(draw("item"), "item-download")).toBeLessThan(at(draw("item"), "Cite this"));
  });

  it("offers no Download that leads to a list of files the site left off, nor one with no public file", () => {
    const off = put("details", { off: true });
    expect(draw("item", usual("item"), 2)).toContain('data-fold="details"');
    expect(draw("item", off, 2)).not.toContain("item-download");
    // The one file is still its own link.
    expect(draw("item", off, 1)).toContain(`href="/records/${RECORD}/files/file-0" download`);
    expect(draw("item", usual("item"), 0)).not.toContain("item-download");
  });

  it("draws what was added as text, between the parts it was put between", () => {
    const added: DrawnEntry = {
      block: { type: "text", paragraphs: ["Ask us <script>alert(1)</script>"] },
    };
    const list = usual("item");
    const facts = list.findIndex((e) => "part" in e && e.part === "facts");
    const body = draw("item", [...list.slice(0, facts), added, ...list.slice(facts)]);
    expect(body).toContain("Ask us &lt;script&gt;");
    expect(at(body, "Ask us")).toBeGreaterThan(at(body, "<h1>"));
    expect(at(body, "Ask us")).toBeLessThan(at(body, "item-facts"));
    // An empty list of links (every one to something not public) leaves no box behind.
    const none = draw("item", [{ block: { type: "links", links: [] } }, ...list]);
    expect(none).not.toContain("page-added");
  });

  it("keeps the story where a site put it, and under the picture when it is last beside it (S-2101)", () => {
    const body = draw("item", usual("item"));
    const story = body.slice(
      body.indexOf('class="item-head"'),
      body.indexOf('<div class="item-story"'),
    );
    expect(story.match(/<\/div>/g)?.length).toBe((story.match(/<div/g)?.length ?? 0) + 2);
    const early = draw("item", [
      { part: "picture" },
      { part: "description" },
      ...usual("item").filter((e) => !("part" in e && ["picture", "description"].includes(e.part))),
    ]);
    expect(at(early, "item-story")).toBeGreaterThan(at(early, 'class="item-head"'));
    expect(at(early, "item-story")).toBeLessThan(at(early, "<h1>"));
  });

  it("opens the first tab the page still has when a site leaves one off (S-2101)", () => {
    const open = (body: string) =>
      [...body.matchAll(/data-panel="(\w+)"\s*open\s*>/g)].map((m) => m[1]);
    const all = open(draw("item", usual("item")));
    expect(all).toHaveLength(1);
    const without = draw(
      "item",
      usual("item").map((e) => ("part" in e && e.part === all[0] ? { ...e, off: true } : e)),
    );
    expect(open(without)).toHaveLength(1);
    expect(open(without)).not.toEqual(all);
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
    },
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
