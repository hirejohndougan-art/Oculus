/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../words";
import { pagesStore, type WholePages } from "../../../sitedesign/pages.fixtures";
import type { SitePage } from "../../../sitedesign/types";
import { fakeServer, type Reply } from "../../../testing.fixtures";
import { EditorProblem, blueprintHost } from "./host";
import type { OwnWidgets } from "./own";
import { Pictures } from "./pictures";
import { menuOptions, postOf } from "./config";
import { EditedSite } from "./site";

const widget = (name: string, settings: object) => ({
  id: "ownwidget",
  kind: "widget",
  widget: name,
  settings,
});
/** What a site offers from its packs (S-520), and one it doesn't. */
const PACKS = [
  {
    key: "visitor-basics",
    name: "Visitor basics",
    offered: true,
    presets: [
      {
        key: "plan",
        name: "Plan a visit",
        description: "A button.",
        kind: "widget",
        node: widget("button", { label: "Plan your visit", link: { type: "home" } }),
      },
      {
        key: "front",
        name: "The front door",
        kind: "widget",
        node: widget("image", { recordId: "", description: "A placeholder" }),
      },
      {
        key: "film",
        name: "A film",
        kind: "widget",
        node: widget("video", { provider: "vimeo", videoId: "", title: "A film" }),
      },
    ],
  },
  { key: "schools", name: "School visits", offered: false, presets: [] },
];

const blank = (id: string, title: string): SitePage => ({
  id,
  title,
  address: `/${id}`,
  blocks: [],
  blueprint: { v: 1, elements: [] },
});

function server(
  live: WholePages = { pages: [blank("a", "A"), blank("b", "B")] },
  draft?: WholePages,
) {
  const store = pagesStore("s", live, draft);
  const publish: unknown[] = [];
  /** The next publish's refusals, in turn. */
  const refusals: Reply[] = [];
  const sent = fakeServer({
    ...store.routes,
    "GET /api/sites/s/packs": [200, { packs: PACKS }],
    "GET /api/sites/s/header-footer": [
      200,
      { headerFooter: { header: { blocks: [] }, footer: { blocks: [] } }, version: 0 },
    ],
    "POST /api/sites/s/design/publish": (request) => {
      publish.push({ body: request.body, match: request.headers["if-match"] });
      const refusal = refusals.shift();
      if (refusal !== undefined) return refusal;
      store.publish();
      return [200, { published: ["pages"] }];
    },
  });
  /** A page as the draft has it, and as visitors see it. */
  const page = (id: string) => store.whole().pages.find((p) => p.id === id) as SitePage | undefined;
  const shown = (id: string) => store.live().find((p) => p.id === id) as SitePage | undefined;
  return { store, publish, refusals, sent, page, shown };
}

const heading = (title: string, link?: string) => [
  {
    id: "b1",
    elType: "container",
    settings: {},
    elements: [
      {
        id: "h1",
        elType: "widget",
        widgetType: "heading",
        settings: { title, ...(link === undefined ? {} : { link: { url: link } }) },
        elements: [],
      },
    ],
  },
];

async function opened() {
  const site = await EditedSite.open("s", "a");
  const host = blueprintHost({
    site,
    pictures: new Pictures("s"),
    media: () => Promise.resolve([]),
  });
  const save = (title: string, extra: object = {}) =>
    host.fetch({
      path: "/bpb/v1/save",
      method: "POST",
      data: { post_id: "a", title: "A", elements: heading(title), target: "draft", ...extra },
    });
  return { site, host, save };
}

const problem = async (work: Promise<unknown>): Promise<EditorProblem> => {
  try {
    await work;
  } catch (error) {
    if (error instanceof EditorProblem) return error;
    throw error;
  }
  throw new Error("nothing was refused");
};

const headingOf = (page: SitePage | undefined) => JSON.stringify(page?.blueprint ?? null);

describe("saving from the editor", () => {
  let state: ReturnType<typeof server>;
  beforeEach(() => {
    state = server();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("puts one page in the draft and leaves the others", async () => {
    const { save } = await opened();
    const reply = await save("First");
    expect(reply).toMatchObject({ status: "publish", target: "draft" });
    expect(headingOf(state.page("a"))).toContain("First");
    expect(state.page("b")).toEqual(state.shown("b"));
  });

  it("keeps what someone else saved on another page meanwhile", async () => {
    const one = await opened();
    await one.save("First");
    const two = await opened();
    await two.save("Theirs", { post_id: "b", title: "B" });
    await one.save("Second");
    expect(headingOf(state.page("a"))).toContain("Second");
    expect(headingOf(state.page("b"))).toContain("Theirs");
  });

  it("asks before replacing someone else's copy of the same page, with theirs to look at", async () => {
    const one = await opened();
    const two = await opened();
    await two.save("Theirs");
    const refused = await problem(one.save("Mine"));
    expect(refused.code).toBe("bpb_conflict");
    expect(JSON.stringify(refused.data.current)).toContain("Theirs");
    expect(headingOf(state.page("a"))).toContain("Theirs");
    await one.save("Mine", { force: 1 });
    expect(headingOf(state.page("a"))).toContain("Mine");
  });

  it("asks too when the page was published by someone else since", async () => {
    const one = await opened();
    const two = await opened();
    await two.save("Theirs", { status: "publish" });
    expect((await problem(one.save("Mine"))).code).toBe("bpb_conflict");
  });

  it("publishes only the pages, exactly the draft it saved", async () => {
    const { save } = await opened();
    await save("Live", { status: "publish" });
    expect(state.publish).toEqual([{ body: { only: ["pages"] }, match: '"d-pages.1"' }]);
    expect(headingOf(state.shown("a"))).toContain("Live");
  });

  it("makes a page marked as a draft ready by publishing it, and leaves other drafts behind (T-205b)", async () => {
    const draft = (id: string, title: string) => ({ ...blank(id, title), draft: true as const });
    state = server({}, { pages: [draft("a", "A"), draft("b", "B")] });
    const { save } = await opened();
    await save("Still writing");
    expect([state.page("a")?.draft, state.page("b")?.draft]).toEqual([true, true]);
    // Not asked about page B: it stays a draft whatever is published.
    await save("Done", { status: "publish" });
    expect(state.publish).toHaveLength(1);
    expect(state.shown("a")?.draft).toBeUndefined();
    expect([state.shown("a")?.id, state.shown("b")]).toEqual(["a", undefined]);
    expect(state.page("b")?.draft).toBe(true);
  });

  it("says which other pages' saved changes would be published too, once", async () => {
    const { save } = await opened();
    await save("Theirs", { post_id: "b", title: "B" });
    const asked = await problem(save("Live", { status: "publish" }));
    expect(asked).toMatchObject({ code: "bpb_publish_blocked", data: { blocked: false } });
    expect(JSON.stringify(asked.data.issues)).toContain('"B"');
    expect(state.publish).toEqual([]);
    await save("Live", { status: "publish" });
    expect(state.publish).toHaveLength(1);
  });

  it("shows the server's warnings, and sends them back only for the page they were about", async () => {
    const { save } = await opened();
    const ask: Reply = [
      409,
      {
        error: "confirmation_required",
        issues: [
          {
            path: ["confirm", "contrast", "k"],
            code: "needs_confirmation",
            message: "Low contrast.",
          },
        ],
      },
    ];
    state.refusals.push(ask, ask);
    const first = await problem(save("Live", { status: "publish" }));
    expect(first.data).toMatchObject({ blocked: false, issues: [{ msg: "Low contrast." }] });
    // Changed since: asked again, nothing confirmed.
    await problem(save("Changed", { status: "publish" }));
    expect(state.publish.at(-1)).toMatchObject({ body: { only: ["pages"] } });
    expect(state.publish.at(-1)).not.toHaveProperty("body.confirm");
    await save("Changed", { status: "publish" });
    expect(state.publish.at(-1)).toHaveProperty("body.confirm", [{ code: "contrast", key: "k" }]);
  });

  it("points a problem that stops publishing at its element", async () => {
    const { save } = await opened();
    state.refusals.push([
      422,
      {
        error: "invalid",
        issues: [
          {
            path: [
              "pages",
              "pages",
              0,
              "blueprint",
              "elements",
              0,
              "elements",
              0,
              "settings",
              "title",
            ],
            code: "empty_heading",
            message: "This heading is empty.",
          },
        ],
      },
    ]);
    const refused = await problem(save("Live", { status: "publish" }));
    expect(refused.data).toMatchObject({ blocked: true, issues: [{ id: "h1" }] });
  });

  it("puts the live page back when the draft is discarded, keeping other pages' drafts", async () => {
    const { host, save } = await opened();
    await save("Mine");
    await save("Theirs", { post_id: "b", title: "B" });
    const back = await host.fetch({ path: "/bpb/v1/draft?post_id=a", method: "DELETE" });
    expect(back).toMatchObject({ elements: [], draft: null });
    expect(headingOf(state.page("b"))).toContain("Theirs");
  });

  it("reads one page whole, however many the site has, and of the others only the names it needs (T-208c)", async () => {
    const many = Array.from({ length: 300 }, (_, n) => blank(`p${String(n)}`, `Page ${String(n)}`));
    state = server({ pages: [blank("a", "A"), ...many] });
    const { save, host } = await opened();
    await save("Hi", { elements: heading("Hi", "/p250") });
    expect(headingOf(state.page("a"))).toContain('"link":{"type":"page","pageId":"p250"}');
    // Drawn as the address typed, whatever the page it goes to is called.
    const drawn = (await host.fetch({
      path: "/bpb/v1/render",
      method: "POST",
      data: { post_id: "a", elements: heading("Hi", "/p250") },
    })) as { html: string };
    expect(drawn.html).toContain('href="/p250"');
    const found = await host.fetch({ path: "/wp/v2/search?search=Page%2012" });
    expect(found).toHaveLength(5);
    // Each opens in the builder from the command palette (S-1910).
    expect(found).toMatchObject([
      { id: "p12", editUrl: "/sites/s/design/pages/p12/builder" },
      {},
      {},
      {},
      {},
    ]);
    const read = state.sent.filter((x) => x.method === "GET" && x.path.includes("/pages"));
    expect(new Set(read.filter((x) => !x.path.includes("?")).map((x) => x.path))).toEqual(
      new Set(["/api/sites/s/pages/a"]),
    );
    expect(read.filter((x) => x.path.includes("addresses=")).length).toBe(1);
  });

  it("names the first of many pages a publish would take with it, and how many more (T-208c)", async () => {
    const many = Array.from({ length: 30 }, (_, n) => blank(`p${String(n)}`, `Page ${String(n)}`));
    state = server(
      { pages: [blank("a", "A"), ...many] },
      { pages: [blank("a", "A"), ...many.map((p) => ({ ...p, title: `${p.title}!` }))] },
    );
    const { save } = await opened();
    const asked = await problem(save("Live", { status: "publish" }));
    expect(JSON.stringify(asked.data.issues)).toMatch(/Page 0!, .*Page \d+! \(and 10 more\)/);
  });

  it("names a link that goes nowhere", async () => {
    const { save } = await opened();
    const refused = await problem(save("x", { elements: heading("Hi", "nowhere at all") }));
    expect(refused.message).toContain("nowhere at all");
    expect(state.store.draftView()).toBeNull();
  });
});

describe("drawing for the canvas", () => {
  beforeEach(() => {
    server();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("draws the page with its styles by element, even with a link half typed", async () => {
    const { host } = await opened();
    const reply = (await host.fetch({
      path: "/bpb/v1/render",
      method: "POST",
      data: { elements: heading("Hi", "nowh"), parts: 1 },
    })) as { html: string; css_parts: { order: string[] } };
    expect(reply.html).toContain("Hi");
    expect(reply.html).not.toContain("nowh");
    expect(reply.css_parts.order).toEqual(["b1", "h1"]);
  });

  it("asks for Oculus's own widgets once when several change together (F41)", async () => {
    const { sent } = server();
    const site = await EditedSite.open("s", "a");
    const know = vi.fn(() => Promise.resolve());
    const host = blueprintHost({
      site,
      pictures: new Pictures("s"),
      media: () => Promise.resolve([]),
      own: { know, html: () => "<p>Lamps</p>" } as unknown as OwnWidgets,
    });
    const recent = (id: string, count: number) => ({
      element: { id, elType: "widget", widgetType: "recently-added", settings: { count } },
    });
    const { items } = (await host.fetch({
      path: "/bpb/v1/render-elements",
      method: "POST",
      data: { post_id: "a", items: [recent("r1", 3), recent("r2", 6)] },
    })) as { items: { id: string; html: string }[] };
    expect(know).toHaveBeenCalledTimes(1);
    expect(items.map((i) => [i.id, i.html.includes("Lamps")])).toEqual([
      ["r1", true],
      ["r2", true],
    ]);
    expect(sent.some((s) => s.path.endsWith("/builder-preview"))).toBe(false);
  });

  it("sends no markup back when only the look changed", async () => {
    const { host } = await opened();
    const [element] = heading("Hi")[0]?.elements ?? [];
    const colored = { ...element, settings: { title: "Hi", title_color: "#112233" } };
    const draw = async (previous: unknown) =>
      (await host.fetch({
        path: "/bpb/v1/render-elements",
        method: "POST",
        data: { items: [{ element: colored, previous }] },
      })) as { items: { html: string | null }[] };
    expect((await draw(element)).items[0]?.html).toBeNull();
    expect(JSON.stringify(await draw(element))).toContain("#112233");
    expect((await draw(undefined)).items[0]?.html).toContain("Hi");
  });

  it("refuses by name what Oculus doesn't have", async () => {
    const { host } = await opened();
    expect((await problem(host.fetch({ path: "/bpb/v1/kit", method: "POST" }))).code).toBe(
      "not_here",
    );
  });
});

describe("the site's header, opened from a page (F41)", () => {
  const built = (title: string) => ({
    blocks: [],
    blueprint: { v: 1, elements: heading(title) },
  });

  it("comes with what a header always keeps", async () => {
    server();
    const { host } = await opened();
    const doc = await host.fetch({ path: "/bpb/v1/document/header" });
    expect(doc).toMatchObject({ templateType: "header", kept: [{ mainMenu: true }] });
    expect(doc).not.toHaveProperty("post");
  });

  it("names the footer in words when its changes would be published too", async () => {
    const headerFooter = { header: built("Top"), footer: built("Changed below") };
    fakeServer({
      ...pagesStore("s", { pages: [blank("a", "A")] }).routes,
      "GET /api/sites/s/header-footer": [
        200,
        { headerFooter: { header: built("Top"), footer: built("Below") }, version: 1 },
      ],
      "GET /api/sites/s/design": [
        200,
        {
          draft: { headerFooter: { headerFooter, version: 2, changedAt: "2026-12-29T10:00:00Z" } },
        },
      ],
    });
    const site = await EditedSite.open("s", "header");
    expect(await site.alsoPublished("header")).toEqual({ names: ["The site's footer"], more: 0 });
  });
});

describe("the packs a site offers (S-520)", () => {
  let state: ReturnType<typeof server>;
  beforeEach(() => {
    state = server();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("come as presets under their pack, saying what is left to choose", async () => {
    const { host } = await opened();
    const presets = (await host.fetch({ path: "/bpb/v1/library/blocks" })) as {
      id: string;
      category: string;
      note: string;
      elements: readonly object[];
    }[];
    expect(presets.map((p) => [p.id, p.category, p.note])).toEqual([
      [
        "visitor-basics/plan",
        "Visitor basics",
        "A button. Its link goes to the home page until you change it.",
      ],
      ["visitor-basics/front", "Visitor basics", "Choose its picture after inserting it."],
      ["visitor-basics/film", "Visitor basics", "Choose its video after inserting it."],
    ]);

    // Inserted, each saves with the page as an ordinary part of it.
    await host.fetch({
      path: "/bpb/v1/save",
      method: "POST",
      data: {
        post_id: "a",
        title: "A",
        elements: presets.flatMap((p) => p.elements),
        target: "draft",
      },
    });
    const saved = JSON.stringify(state.page("a")?.blueprint);
    expect(saved).toContain("Plan your visit");
    expect(saved).toContain('"link":{"type":"home"}');
    expect(saved).toContain('"widgetType":"image"');
    expect(saved).not.toContain('"recordId":""');
    expect(saved).not.toContain("visitor-basics");
  });
});

describe("an exhibit's own header (T-207d)", () => {
  const PICTURE = { kind: "color", color: "accent" } as const;
  // What Design sets of it (T-206b, T-209a).
  const SET = { picture: PICTURE, homePicture: { kind: "icons", height: 300 }, sticky: true };
  const SHOW = {
    id: "e",
    title: "Lamps",
    coverPageId: "a",
    pageIds: [],
    header: { blocks: [], ...SET },
    menu: [{ label: "Start", link: { type: "page", pageId: "a" } }],
    more: [{ id: "mabcdefgh123", name: "Wicks", items: [] }],
  };
  const LIVE: WholePages = { pages: [blank("a", "A"), blank("b", "B")], exhibits: [SHOW] };

  it("a Menu element in it offers only the exhibit's own menus (S-2230)", async () => {
    const siteMenus = vi.fn(() => Promise.resolve([{ id: "msitemenu1234", name: "Visit" }]));
    const noHeader = { ...SHOW, id: "p", title: "Plain", coverPageId: "b", header: undefined };
    server({
      pages: [blank("a", "A"), blank("b", "B"), blank("c", "C")],
      exhibits: [
        { ...SHOW, pageIds: ["a"] },
        { ...noHeader, pageIds: ["b"] },
      ],
    });
    const offered = async (site: EditedSite, id: string, elements: object[] = []) =>
      menuOptions(await site.menuChoices(id, siteMenus), elements);
    const own = { main: "This exhibit's main menu", mabcdefgh123: "Wicks" };
    expect(await offered(await EditedSite.open("s", "header", "e"), "header")).toEqual(own);
    expect(await offered(await EditedSite.open("s", "a"), "a")).toEqual(own);
    // One without a header of its own is drawn with the site's main menu.
    expect(await offered(await EditedSite.open("s", "b"), "b")).toEqual({ main: "Main menu" });
    expect(siteMenus).not.toHaveBeenCalled();
    // One chosen before stays as it was, and says it isn't the exhibit's.
    const old = [
      { widgetType: "nav-menu", settings: { menu: "footer" } },
      { widgetType: "nav-menu", settings: { menu: "msitemenu1234" } },
    ];
    expect(await offered(await EditedSite.open("s", "a"), "a", old)).toEqual({
      ...own,
      footer: "The site's footer menu (not part of this exhibit)",
      msitemenu1234: "A menu that isn't in this exhibit",
    });
    // The site's own pages and header offer the site's.
    expect(await offered(await EditedSite.open("s", "c"), "c")).toEqual({
      main: "Main menu",
      footer: "Footer menu",
      msitemenu1234: "Visit",
    });
  });

  it("opens, saves and publishes only the exhibit, and keeps its picture and link back", async () => {
    const { sent, store, publish } = server(LIVE);
    const site = await EditedSite.open("s", "header", "e");
    expect([site.exhibitName, site.exhibitMenus]).toEqual([
      "Lamps",
      [{ id: "mabcdefgh123", name: "Wicks" }],
    ]);
    expect(postOf(site, "header")).toMatchObject({
      title: "The header of Lamps",
      listUrl: "/sites/s/design/exhibits/e/header",
      templateType: "header",
      kept: [{ mainMenu: true }, { siteLink: true }],
    });
    const copy = site.copy("header");
    const words = JSON.stringify(copy?.page);
    expect(words).toContain('"site-link"');
    expect(words).toContain('"menu":"main"');
    const next = {
      ...(copy?.page ?? { v: 1 as const, elements: [] }),
      elements: [...(copy?.page.elements ?? []), ...(heading("New") as never[])],
    };
    await site.save("header", { title: "header", page: next });
    expect(store.whole().exhibits).toEqual([
      { ...SHOW, header: { blocks: [], blueprint: next, ...SET } },
    ]);
    expect(site.hasDraft("header")).toBe(true);
    // The site's own header was never written.
    expect(sent.some((s) => s.method === "PUT" && s.path.endsWith("/header-footer"))).toBe(false);
    await site.publish("header", []);
    expect(publish).toEqual([]);
    expect(sent.filter((s) => s.method === "POST").map((s) => s.path)).toEqual([
      "/api/sites/s/exhibits/e/publish",
    ]);
    expect(site.hasDraft("header")).toBe(false);
  });

  it("is never written over once someone else changed it", async () => {
    const { store } = server(LIVE);
    const site = await EditedSite.open("s", "header", "e");
    const copy = site.copy("header");
    if (copy === undefined) throw new Error("no header");
    const other = await EditedSite.open("s", "header", "e");
    const theirs = { v: 1 as const, elements: heading("Theirs") as never[] };
    await other.save("header", { title: "header", page: theirs });
    await expect(site.save("header", copy)).rejects.toThrow("version_conflict");
    expect(JSON.stringify(store.whole().exhibits)).toContain("Theirs");
    await site.save("header", copy, true);
    expect(JSON.stringify(store.whole().exhibits)).not.toContain("Theirs");
  });
});

describe("what a standard page the site made itself keeps (S-1030)", () => {
  const words = (id: string) => ({ id, elType: "widget", widgetType: "text-editor", settings: {} });
  const own = (address: string, ...elements: object[]) =>
    ({
      ...blank("a", "A"),
      address,
      blueprint: { v: 1, elements },
    }) as SitePage;
  interface Post {
    readonly kept: readonly { id: string; why: string; undo?: string }[];
    readonly toKeep: readonly { name: string; label: string }[];
  }
  const post = (site: EditedSite) =>
    postOf(site, "a", site.copy("a")?.page.elements ?? []) as unknown as Post;

  it("shows what is certain as kept, and offers only the names no element has", async () => {
    const form = { id: "f1", elType: "widget", widgetType: "site-form", settings: {} };
    server({ pages: [own("/contact", words("w1"), form), blank("b", "B")] });
    const { site } = await opened();
    expect(post(site).kept).toEqual([
      { id: "f1", why: expect.stringContaining("Contact form") as string },
    ]);
    expect(post(site).toKeep).toEqual([{ name: "Contact details", label: "Contact details" }]);
    site.mark("a", "w1", "Contact details");
    expect(post(site).kept.map((k) => [k.id, k.undo !== undefined])).toEqual([
      ["w1", true],
      ["f1", false],
    ]);
    expect(post(site).toKeep).toEqual([]);
    // An ordinary page is asked about nothing.
    expect(postOf(site, "b", [])).toMatchObject({ kept: [], toKeep: [] });
  });

  it("saves a mark with the page, publishes it alone, and lets it go only before that", async () => {
    const state = server({ pages: [own("/about", words("w1"), words("w2")), blank("b", "B")] });
    const { site } = await opened();
    const copy = () => {
      const now = site.copy("a");
      if (now === undefined) throw new Error("gone");
      return now;
    };
    const lock = { id: "w1", name: "About text" };
    site.mark("a", "w1", "About text");
    await site.save("a", copy());
    expect(state.page("a")?.locks).toEqual([lock]);
    expect(state.page("b")).not.toHaveProperty("locks");
    expect(site.hasDraft("a")).toBe(true);
    // Taken back while it is only a draft.
    site.mark("a", "w1");
    await site.save("a", copy());
    expect(state.page("a")).not.toHaveProperty("locks");
    expect(site.hasDraft("a")).toBe(false);
    // Marked again, thrown away with the draft, marked again and published.
    site.mark("a", "w1", "About text");
    await site.save("a", copy());
    await site.discard("a");
    expect(site.locks("a")).toEqual([]);
    expect(site.hasDraft("a")).toBe(false);
    site.mark("a", "w1", "About text");
    await site.save("a", copy());
    await site.publish("a", []);
    expect(state.shown("a")?.locks).toEqual([lock]);
    expect(state.shown("b")).not.toHaveProperty("locks");
    expect(site.mayUnmark("a", "w1")).toBe(false);
    site.mark("a", "w1");
    expect(site.locks("a")).toEqual([lock]);
  });
});

describe("items from the organization's other sites (T-207j)", () => {
  const LAMP = { recordId: "lamp", title: "A lamp", siteId: "other", siteName: "Invented library" };
  const answers = {
    "GET /api/sites/s/header-footer": [
      200,
      { headerFooter: { header: { blocks: [] }, footer: { blocks: [] } }, version: 0 },
    ] as Reply,
    "GET /api/records?*": [200, { records: [] }] as Reply,
    "GET /api/sites/s/other-sites?*": [200, { items: [LAMP] }] as Reply,
    "GET /api/records/lamp/files": [404, { error: "not_found" }] as Reply,
    "GET /api/records/dark/files": [404, { error: "not_found" }] as Reply,
    "GET /api/sites/s/other-sites/lamp": [200, { item: { ...LAMP, picture: true } }] as Reply,
    "GET /api/sites/s/other-sites/dark": [404, { error: "not_found" }] as Reply,
  };
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("are offered as links and pictures on an exhibit's page only", async () => {
    const store = pagesStore("s", { pages: [blank("a", "A")] });
    const sent = fakeServer({ ...store.routes, ...answers });
    const search = async (inExhibit: boolean) =>
      blueprintHost({
        site: await EditedSite.open("s", "a"),
        pictures: new Pictures("s", inExhibit),
        media: () => Promise.resolve([]),
      }).fetch({ path: "/wp/v2/search?search=lamp" });
    expect(await search(false)).toEqual([]);
    expect(sent.some((r) => r.path.includes("other-sites"))).toBe(false);
    expect(await search(true)).toMatchObject([
      { title: "A lamp (Invented library)", url: "record:lamp", subtype: "record" },
    ]);

    const [here, away] = [new Pictures("s"), new Pictures("s", true)];
    for (const pictures of [here, away])
      await pictures.know([{ recordId: "lamp" }, { recordId: "dark" }]);
    expect(here.url({ recordId: "lamp" })).toBe("");
    expect(away.url({ recordId: "lamp" })).toBe("/api/sites/s/other-sites/lamp/picture");
    expect(away.url({ recordId: "dark" })).toBe("");
  });

  it("are offered to someone who may edit only the exhibit, who opens no record (S-1090)", async () => {
    const store = pagesStore("s", { pages: [blank("a", "A")] });
    const sent = fakeServer({
      ...store.routes,
      ...answers,
      "GET /api/sites/s/shown-records?*": [200, { records: [] }] as Reply,
      "HEAD /api/sites/s/shown-records/lamp/picture": [404, {}] as Reply,
      "HEAD /api/sites/s/shown-records/dark/picture": [404, {}] as Reply,
      "HEAD /api/sites/s/shown-records/ours/picture": [200, {}] as Reply,
    });
    const pictures = new Pictures("s", true, true);
    const host = blueprintHost({
      site: await EditedSite.open("s", "a", undefined, true),
      pictures,
      media: () => Promise.resolve([]),
    });
    expect(await host.fetch({ path: "/wp/v2/search?search=lamp" })).toMatchObject([
      { title: "A lamp (Invented library)", url: "record:lamp" },
    ]);
    await pictures.know([{ recordId: "lamp" }, { recordId: "dark" }, { recordId: "ours" }]);
    expect(pictures.url({ recordId: "lamp" })).toBe("/api/sites/s/other-sites/lamp/picture");
    expect(pictures.url({ recordId: "dark" })).toBe("");
    expect(pictures.url({ recordId: "ours" })).toBe("/api/sites/s/shown-records/ours/picture");
    // The site's own pictures too, which only those who manage the site may open (S-1311).
    expect(pictures.url({ mediaId: "m1" })).toBe("/api/sites/s/shown-images/m1");
    expect(new Pictures("s").url({ mediaId: "m1" })).toBe("/api/sites/s/media/m1/content");
    expect(sent.some((r) => r.path.startsWith("/api/records"))).toBe(false);
  });
});
