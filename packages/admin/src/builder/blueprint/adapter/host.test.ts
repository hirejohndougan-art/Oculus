/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../words";
import type { SitePage } from "../../../sitedesign/types";
import { EditorProblem, blueprintHost } from "./host";
import { Pictures } from "./pictures";
import { postOf } from "./config";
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

/** A server that keeps the design draft as Oculus does: versions, If-Match and `only`. */
const blank = (id: string, title: string): SitePage => ({
  id,
  title,
  address: `/${id}`,
  blocks: [],
  blueprint: { v: 1, elements: [] },
});

function server() {
  const state = {
    live: { pages: { pages: [blank("a", "A"), blank("b", "B")] }, version: 1 },
    draft: null as null | {
      pages: { pages: SitePage[] };
      version: number;
      changedAt: string;
      basedOn: number;
    },
    publish: [] as unknown[],
    /** The next publish's refusals, in turn. */
    refusals: [] as { status: number; body: object }[],
  };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetchMock = vi.fn((path: string, init: RequestInit = {}) =>
    Promise.resolve(answer(path, init)),
  );
  const answer = (path: string, init: RequestInit): Response => {
    const headers = new Headers(init.headers);
    const body = typeof init.body === "string" ? (JSON.parse(init.body) as never) : undefined;
    if (path.endsWith("/design") && init.method === "GET")
      return json({ draft: { theme: null, pages: state.draft } });
    if (path.endsWith("/s/pages")) return json(state.live);
    if (path.endsWith("/s/packs")) return json({ packs: PACKS });
    if (path.endsWith("/header-footer") && init.method === "GET")
      return json({ headerFooter: { header: { blocks: [] }, footer: { blocks: [] } }, version: 0 });
    if (path.endsWith("/design/pages")) {
      const version = state.draft?.version ?? 0;
      const match = headers.get("if-none-match") === "*" ? '"v0"' : headers.get("if-match");
      if (match !== `"v${String(version)}"`) return json({ error: "version_conflict" }, 412);
      state.draft = {
        pages: body as never,
        version: version + 1,
        changedAt: "2026-12-21T20:00:00.000Z",
        basedOn: 1,
      };
      return json({ pages: state.draft });
    }
    if (path.endsWith("/design/publish")) {
      state.publish.push({ body, match: headers.get("if-match") });
      const refusal = state.refusals.shift();
      if (refusal) return json(refusal.body, refusal.status);
      if (state.draft) state.live = { pages: state.draft.pages, version: state.live.version + 1 };
      state.draft = null;
      return json({ published: ["pages"] });
    }
    return json({ error: "not_found" }, 404);
  };
  vi.stubGlobal("fetch", fetchMock);
  return state;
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
  const site = await EditedSite.open("s");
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
    expect(headingOf(state.draft?.pages.pages[0])).toContain("First");
    expect(state.draft?.pages.pages[1]).toEqual(state.live.pages.pages[1]);
  });

  it("keeps what someone else saved on another page meanwhile", async () => {
    const one = await opened();
    await one.save("First");
    const two = await opened();
    await two.save("Theirs", { post_id: "b", title: "B" });
    await one.save("Second");
    expect(headingOf(state.draft?.pages.pages[0])).toContain("Second");
    expect(headingOf(state.draft?.pages.pages[1])).toContain("Theirs");
  });

  it("asks before replacing someone else's copy of the same page, with theirs to look at", async () => {
    const one = await opened();
    const two = await opened();
    await two.save("Theirs");
    const refused = await problem(one.save("Mine"));
    expect(refused.code).toBe("bpb_conflict");
    expect(JSON.stringify(refused.data.current)).toContain("Theirs");
    expect(headingOf(state.draft?.pages.pages[0])).toContain("Theirs");
    await one.save("Mine", { force: 1 });
    expect(headingOf(state.draft?.pages.pages[0])).toContain("Mine");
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
    expect(headingOf(state.live.pages.pages[0])).toContain("Live");
  });

  it("makes a page marked as a draft ready by publishing it, and leaves other drafts behind (T-205b)", async () => {
    const draft = (id: string, title: string) => ({ ...blank(id, title), draft: true as const });
    state.live = { pages: { pages: [] }, version: 1 };
    state.draft = {
      pages: { pages: [draft("a", "A"), draft("b", "B")] },
      version: 1,
      changedAt: "2026-12-21T20:00:00.000Z",
      basedOn: 1,
    };
    const { save } = await opened();
    await save("Still writing");
    expect(state.draft.pages.pages.map((p) => p.draft)).toEqual([true, true]);
    // Not asked about page B: it stays a draft whatever is published.
    await save("Done", { status: "publish" });
    expect(state.publish).toHaveLength(1);
    expect(state.live.pages.pages.map((p) => [p.id, p.draft])).toEqual([
      ["a", undefined],
      ["b", true],
    ]);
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
    const ask = {
      status: 409,
      body: {
        error: "confirmation_required",
        issues: [
          {
            path: ["confirm", "contrast", "k"],
            code: "needs_confirmation",
            message: "Low contrast.",
          },
        ],
      },
    };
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
    state.refusals.push({
      status: 422,
      body: {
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
    });
    const refused = await problem(save("Live", { status: "publish" }));
    expect(refused.data).toMatchObject({ blocked: true, issues: [{ id: "h1" }] });
  });

  it("puts the live page back when the draft is discarded, keeping other pages' drafts", async () => {
    const { host, save } = await opened();
    await save("Mine");
    await save("Theirs", { post_id: "b", title: "B" });
    const back = await host.fetch({ path: "/bpb/v1/draft?post_id=a", method: "DELETE" });
    expect(back).toMatchObject({ elements: [], draft: null });
    expect(headingOf(state.draft?.pages.pages[1])).toContain("Theirs");
  });

  it("names a link that goes nowhere", async () => {
    const { save } = await opened();
    const refused = await problem(save("x", { elements: heading("Hi", "nowhere at all") }));
    expect(refused.message).toContain("nowhere at all");
    expect(state.draft).toBeNull();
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
    const saved = JSON.stringify(state.draft?.pages.pages[0]?.blueprint);
    expect(saved).toContain("Plan your visit");
    expect(saved).toContain('"link":{"type":"home"}');
    expect(saved).toContain('"widgetType":"image"');
    expect(saved).not.toContain('"recordId":""');
    expect(saved).not.toContain("visitor-basics");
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
    const state = server();
    const form = { id: "f1", elType: "widget", widgetType: "site-form", settings: {} };
    state.live.pages.pages[0] = own("/contact", words("w1"), form);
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
    const state = server();
    state.live.pages.pages[0] = own("/about", words("w1"), words("w2"));
    const { site } = await opened();
    const copy = () => {
      const now = site.copy("a");
      if (now === undefined) throw new Error("gone");
      return now;
    };
    const lock = { id: "w1", name: "About text" };
    site.mark("a", "w1", "About text");
    await site.save("a", copy());
    expect(state.draft?.pages.pages[0]?.locks).toEqual([lock]);
    expect(state.draft?.pages.pages[1]).not.toHaveProperty("locks");
    expect(site.hasDraft("a")).toBe(true);
    // Taken back while it is only a draft.
    site.mark("a", "w1");
    await site.save("a", copy());
    expect(state.draft?.pages.pages[0]).not.toHaveProperty("locks");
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
    expect(state.live.pages.pages).toMatchObject([{ locks: [lock] }, {}]);
    expect(site.mayUnmark("a", "w1")).toBe(false);
    site.mark("a", "w1");
    expect(site.locks("a")).toEqual([lock]);
  });
});
