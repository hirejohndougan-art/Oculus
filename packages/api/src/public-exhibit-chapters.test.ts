// The list of an exhibit's pages by chapter (S-2300): grouped by the exhibit's
// own menu on its main page, its touch screen and its preview link, each page
// there once, and one plain list where the menu has no drop-downs to go by.
// Every name is invented; what must never be seen says "Hush".
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeExhibitHosts, type ExhibitHosts } from "./exhibit-hosts.fixtures.js";
import { pt } from "./public-words.js";

let h: ExhibitHosts;
let drafted = "";
let main = "";

const page = async (url: string) => {
  const reply = await h.get("a1", url);
  expect([url, reply.statusCode]).toEqual([url, 200]);
  return reply.body;
};
/** The list on a page, as drawn. */
const listOn = async (url: string) =>
  /<nav class="exhibit-menu"[^>]*>([\s\S]*?)<\/nav>/.exec(await page(url))?.[1] ?? "none";
const linksIn = (body: string) =>
  [...body.matchAll(/<a\s[^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map(([, to, words]) => [
    words,
    to,
  ]);
/** Each chapter's heading, the words that open it, and its links. */
const chaptersOn = async (url: string) =>
  (await listOn(url))
    .split("<h3>")
    .slice(1)
    .map((part) => ({
      heading: part.slice(0, part.indexOf("</h3>")),
      summary: /<summary>([^<]*)<\/summary>/.exec(part)?.[1],
      links: linksIn(part),
    }));

/** An exhibit's pages, and a menu that groups them. */
function harbor(at: string, more = "") {
  const text = (words: string) => [{ type: "text", paragraphs: [words] }];
  const of = (slug: string, name: string) => h.page(`${at}/${slug}`, `${name}${more}`, text(name));
  const main = h.page(at, `Harbor days${more}`, text("Main"));
  const coal = of("coal", "Coal & <steam>");
  const nets = of("nets", "Nets");
  const storm = of("storm", "The storm");
  const lights = of("lights", "Lights");
  const loose = of("loose", "Thanks");
  const hush = { ...of("hush", "Hush, not ready"), draft: true };
  const to = (p: { id: string }) => ({ type: "page", pageId: p.id });
  const item = (label: string, p: { id: string }) => ({ label, link: to(p) });
  return {
    pages: [main, coal, nets, storm, lights, loose, hush],
    menu: [
      item("Overview", main),
      // Leads to its first page, and lists it again under it.
      { ...item("Work & <play>", coal), children: [item("Steam", coal), item("Nets", nets)] },
      // Its own page isn't listed under it; one that isn't ready is.
      { ...item("Weather", storm), children: [item("Lights", lights), item("Hush", hush)] },
      // Every page of this one is in a chapter already.
      { ...item("Again", nets), children: [item("Coal again", coal)] },
      item("Thanks", loose),
    ],
  };
}

beforeAll(async () => {
  h = await makeExhibitHosts();
  const live = harbor("/exhibits/harbor");
  await h.exhibit(h.w.a1, "Harbor days", live.pages, {
    more: { header: "site", menu: live.menu },
  });
  main = live.pages[0]?.id ?? "";
  const later = harbor("/exhibits/later");
  drafted = await h.exhibit(h.w.a1, "Later days", later.pages, {
    publish: false,
    more: { header: "site", menu: later.menu },
  });
  const plain = harbor("/exhibits/plain", " (plain)");
  await h.exhibit(h.w.a1, "Plain days", plain.pages, {
    // One drop-down only: a list of one chapter and the rest would say no more.
    more: { header: "site", menu: [plain.menu[0], plain.menu[1]] },
  });
}, 120_000);
afterAll(() => h.close());

/** What a visitor should find, with the exhibit at `at`. */
const expected = (at: string) => [
  {
    heading: "Work &amp; &lt;play&gt;",
    summary: "Work &amp; &lt;play&gt;",
    links: [
      ["Coal &amp; &lt;steam&gt;", `${at}/coal`],
      ["Nets", `${at}/nets`],
    ],
  },
  {
    heading: "Weather",
    summary: "Weather",
    links: [
      ["The storm", `${at}/storm`],
      ["Lights", `${at}/lights`],
    ],
  },
  { heading: "More pages", summary: "More pages", links: [["Thanks", `${at}/loose`]] },
];

describe("an exhibit's pages by chapter (S-2300)", () => {
  it("follow its menu's drop-downs, each live page once, and those in none last", async () => {
    const at = "/exhibits/harbor";
    expect(await chaptersOn(at)).toEqual(expected(at));
    expect(await listOn(at)).not.toMatch(/Hush|<ol>/);
  });

  it("are the same on its touch screen and its preview link, and lead nowhere else", async () => {
    const touch = "/exhibits/harbor/touch";
    expect(await chaptersOn(touch)).toEqual(expected(touch));
    const made = await h.staff(
      h.w.root,
      "POST",
      `/api/sites/${h.w.a1}/exhibits/${drafted}/preview`,
      { days: 7 },
    );
    const { path } = made.json<{ path: string }>();
    expect(await chaptersOn(path)).toEqual(expected(path));
  });

  it("are what the editor shows too", async () => {
    const elements = [
      {
        id: "aaaaaa1",
        elType: "container",
        settings: {},
        elements: [{ id: "aaaaaa2", elType: "widget", widgetType: "exhibit-pages", settings: {} }],
      },
    ];
    const drawn = await h.staff(h.w.root, "POST", `/api/sites/${h.w.a1}/builder-preview`, {
      part: "page",
      elements,
      page: main,
    });
    expect(drawn.statusCode, drawn.body).toBe(200);
    const { html } = drawn.json<{ html: string }>();
    expect([...html.matchAll(/<h3>([^<]*)<\/h3>/g)].map((m) => m[1])).toEqual([
      "Work &amp; &lt;play&gt;",
      "Weather",
      "More pages",
    ]);
  });

  it("stay one plain list when the menu has fewer than two drop-downs", async () => {
    const at = "/exhibits/plain";
    expect(await chaptersOn(at)).toEqual([]);
    const list = await listOn(at);
    expect(list).toContain("<ol>");
    expect(linksIn(list).map(([words]) => words)).toEqual([
      "Coal &amp; &lt;steam&gt; (plain)",
      "Nets (plain)",
      "The storm (plain)",
      "Lights (plain)",
      "Thanks (plain)",
    ]);
  });

  it("have their words in Spanish too", () => {
    expect(pt("es", "public.exhibit.more_pages")).toBe("Más páginas");
  });
});
