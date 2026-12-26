// Exhibits' cards on public pages (S-1320), through the real admin server and
// the public reader's own role: what is published, and nothing else, on
// words' own plain ground; and what fades several. Every name is invented.
// @vitest-environment node
import { JSDOM } from "jsdom";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { EXHIBIT_CARDS } from "../../core/src/blueprint/oculus-widgets.js";
import { makeExhibitHosts, type ExhibitHosts, type SavedPage } from "./exhibit-hosts.fixtures.js";
import { CARDS_SCRIPT } from "./exhibit-cards-script.js";
import { CARD_LIMITS } from "./public-exhibit-cards.js";
import { actorOf, ok } from "./staff-api.fixtures.js";

let h: ExhibitHosts;
let berries: { id: string; file: string };
let team: { id: string; file: string };
let hidden: { id: string; file: string };
let main: { id: string; file: string };
let town: string;
let depot: string;
let townPage: SavedPage;
let depotPage: SavedPage;
let draftPage: SavedPage;

const as = () => ({ organizationId: h.w.a, actor: actorOf(h.w.root) });
const flat = (body: string) => body.replace(/\s+/g, " ").replace(/\s+>/g, ">");
const words = (said: string) => ({ type: "text", paragraphs: [said] });

/** A page holding one Exhibit Card element. */
const cardPage = (address: string, settings: object): SavedPage => ({
  ...h.page(address, `Front page ${address.slice(1)}`, []),
  blueprint: {
    v: 1,
    elements: [
      {
        id: "box1",
        elType: "container",
        settings: {},
        elements: [{ id: "card1", elType: "widget", widgetType: "exhibit-card", settings }],
      },
    ],
  },
});
const chosen = (...pages: readonly SavedPage[]) => ({
  which: "chosen",
  exhibits: pages.map((p, i) => ({
    _id: `e${String(i)}`,
    exhibit: { link: { type: "page", pageId: p.id } },
  })),
});

/** Changes an exhibit's card and publishes it. */
async function saveCard(id: string, card: object, more: object = {}) {
  const now = ok(await h.w.service.readSiteExhibit(as(), h.w.a1, id));
  const saved = await h.w.service.saveSitePageChanges(as(), h.w.a1, {
    exhibits: [{ ...now.exhibit, ...more, card }],
    versions: { [id]: now.version },
  });
  if (saved.ok) ok(await h.w.service.publishSiteExhibit(as(), h.w.a1, id));
  return saved;
}

beforeAll(async () => {
  h = await makeExhibitHosts();
  const { a1 } = h.w;
  berries = await h.picture(a1, "An invented berry field");
  team = await h.picture(a1, "An invented ball team");
  main = await h.picture(a1, "An invented main street");
  hidden = await h.picture(a1, "An unpublished lantern", false);
  townPage = h.page("/exhibits/town", "Our <town>", [
    words("How it began."),
    { type: "image", recordId: main.id, description: "The main street" },
  ]);
  depotPage = h.page("/exhibits/depot", "The depot", [words("Trains.")]);
  draftPage = h.page("/exhibits/secret", "A secret exhibit", [words("Not yet.")]);
  town = await h.exhibit(
    a1,
    "Our <town>",
    [townPage, h.page("/exhibits/town/one", "More of town", [words("One.")])],
    { more: { summary: "Two centuries & more." } },
  );
  depot = await h.exhibit(a1, "The depot", [
    depotPage,
    h.page("/exhibits/depot/one", "More of depot", [words("One.")]),
  ]);
  await h.exhibit(
    a1,
    "A secret exhibit",
    [draftPage, h.page("/exhibits/secret/one", "More of secret", [words("One.")])],
    { publish: false },
  );
  await h.pages(a1, [
    cardPage("/all", { which: "all" }),
    cardPage("/one", chosen(townPage)),
    cardPage("/some", { ...chosen(depotPage, townPage, draftPage, depotPage), seconds: 12 }),
    cardPage("/none", chosen(draftPage)),
  ]);
}, 180_000);

afterAll(async () => {
  await h.close();
});

const section = (body: string) =>
  /<section class="xcards".*?<\/section>/.exec(flat(body))?.[0] ?? "";

describe("the Exhibit Card element (S-1320)", () => {
  it("has the element's own limits", () => {
    expect(CARD_LIMITS).toEqual(EXHIBIT_CARDS);
  });

  it("makes a card from an exhibit's own words when nothing was chosen for it", async () => {
    const page = await h.get("a1", "/one");
    expect(page.statusCode).toBe(200);
    const card = section(page.body);
    expect(card).toContain('<a class="xcard xcard-top xcard-dark" href="/exhibits/town">');
    expect(card).toContain("Our &lt;town&gt;");
    expect(card).toContain("Two centuries &amp; more.");
    expect(card).toContain("See the exhibit");
    // The first picture on its main page.
    expect(card).toContain(`/site/images/${main.id}/${main.file}`);
    expect(card).toContain('alt="The main street"');
    // One that never moves has nothing to pause, and loads no script.
    expect(card).not.toContain("xcards-bar");
    expect(page.body).not.toContain("exhibit-cards.js");
    expect(page.headers["content-security-policy"]).not.toContain("script-src");
  });

  it("shows every exhibit on view, once each, and never one that isn't published", async () => {
    const page = await h.get("a1", "/all");
    const cards = section(page.body);
    expect(cards.match(/<a class="xcard/g)).toHaveLength(2);
    expect(cards).toContain('href="/exhibits/town"');
    expect(cards).toContain('href="/exhibits/depot"');
    expect(page.body).not.toContain("secret");
    expect(cards).toContain(`data-xcards="7"`);
    expect(page.headers["content-security-policy"]).toContain("script-src 'self'");
    const script = /\/site\/exhibit-cards\.js\?v=[0-9a-f]{16}/.exec(page.body)?.[0] ?? "";
    const served = await h.get("a1", script, "*/*");
    expect([served.statusCode, served.body]).toEqual([200, CARDS_SCRIPT]);
    expect(served.headers["content-type"]).toContain("text/javascript");
    // Chosen ones: in the order chosen, a repeat and an unpublished one left out.
    const some = section((await h.get("a1", "/some")).body);
    expect([...some.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual([
      "/exhibits/depot",
      "/exhibits/town",
    ]);
    expect(some).toContain(`data-xcards="12"`);
    const none = await h.get("a1", "/none");
    expect(none.statusCode).toBe(200);
    expect(none.body).not.toMatch(/secret|xcards/);
  });

  it("shows what its Card tab chose, but no picture that isn't public", async () => {
    const saved = await saveCard(town, {
      photos: [
        { recordId: hidden.id, description: "A lantern" },
        { recordId: berries.id, description: "Picking berries", focus: "top" },
        { recordId: team.id },
      ],
      name: "Town history",
      text: "Berries & bayous",
      button: "Begin",
      style: "side",
      tone: "light",
    });
    expect(saved.ok).toBe(true);
    const page = await h.get("a1", "/one");
    const card = section(page.body);
    expect(card).toContain("xcard-side xcard-light");
    expect(card).toContain("Town history");
    expect(card).toContain("Berries &amp; bayous");
    expect(card).toContain("Begin");
    expect(card).toContain('alt="Picking berries"');
    expect(card).toContain("xcard-top-kept");
    expect(card.match(/<img/g)).toHaveLength(2);
    expect(page.body).not.toMatch(new RegExp(`${hidden.id}|lantern`));
    expect(card).not.toContain(main.id);
    // Several photos move, so there is a way to stop them, but nothing to choose between.
    expect(card).toContain("xcards-play");
    expect(card).not.toContain('xcards-dot"');
  });

  it("refuses a card that isn't one", async () => {
    for (const card of [
      { photos: [{ recordId: "not-an-id" }] },
      { photos: [{ recordId: berries.id, mediaId: berries.id }] },
      { photos: Array.from({ length: 7 }, () => ({ recordId: berries.id })) },
      // Nobody's record, and no such image.
      { photos: [{ recordId: "1b7e2b3c-4d5e-4f60-8a1b-2c3d4e5f6071" }] },
      { photos: [{ mediaId: "1b7e2b3c-4d5e-4f60-8a1b-2c3d4e5f6071" }] },
      { style: "over" },
      { tone: "grey" },
      { colors: "mine" },
      { text: "x".repeat(161) },
      { onclick: "alert(1)" },
      "card",
    ]) {
      expect([JSON.stringify(card), (await saveCard(town, card as object)).ok]).toEqual([
        JSON.stringify(card),
        false,
      ]);
    }
  });

  it("has the exhibit's own colours in a stylesheet of its own, or the site's", async () => {
    const now = ok(await h.w.service.readSiteExhibit(as(), h.w.a1, depot));
    const { header } = now.exhibit;
    const look = {
      colors: { headerBackground: "#17404a", headerText: "#ffffff", headerTitle: "#ffffff" },
      fonts: { heading: "zilla-slab" },
    };
    expect((await saveCard(depot, {}, { header, look })).ok).toBe(true);
    const page = (await h.get("a1", "/some")).body;
    expect(section(page)).toContain(`xcard-${depot}`);
    const own = new RegExp(`/site/exhibit-styles/${depot}-card\\.css\\?v=[0-9a-f]{16}`).exec(page);
    const css = await h.get("a1", own?.[0] ?? "", "text/css");
    expect(css.statusCode).toBe(200);
    expect(css.body).toContain(`.xcard-${depot}.xcard-dark{--xc-ground:#17404a`);
    expect(css.body).toContain("@font-face");
    const site = /\/site\/exhibit-cards\.css\?v=[0-9a-f]{16}/.exec(page);
    const shared = await h.get("a1", site?.[0] ?? "", "text/css");
    expect(shared.statusCode).toBe(200);
    expect(shared.body).not.toContain("#17404a");
    expect((await saveCard(depot, { colors: "site" }, { header, look })).ok).toBe(true);
    expect(section((await h.get("a1", "/some")).body)).not.toContain(`xcard-${depot}`);
    // An exhibit with no colours of its own, and one that isn't published.
    for (const id of [town, draftPage.id])
      expect((await h.get("a1", `/site/exhibit-styles/${id}-card.css`)).statusCode).toBe(404);
  });

  it("is gone from every page once the exhibit is taken down", async () => {
    ok(await h.w.service.unpublishSiteExhibit(as(), h.w.a1, depot));
    const page = (await h.get("a1", "/all")).body;
    expect(section(page).match(/<a class="xcard/g)).toHaveLength(1);
    expect(page).not.toContain("/exhibits/depot");
  });
});

describe("what fades them", () => {
  /** Three cards in a document, the first with two photos, with a clock of its own. */
  function start(calm = false) {
    vi.useFakeTimers();
    const card = (n: number, photos = 1) =>
      `<li class="xcards-item"><a href="/${String(n)}"><span class="xcard-photos">${Array.from({ length: photos }, (_, i) => `<img src="/${String(n)}-${String(i)}.jpg">`).join("")}</span></a></li>`;
    const dom = new JSDOM(
      `<section class="xcards" data-xcards="5"><ul class="xcards-list">${card(0, 2)}${card(1)}${card(2)}</ul><div class="xcards-bar" hidden><button class="xcards-dot"></button><button class="xcards-dot"></button><button class="xcards-dot"></button><button class="xcards-play" data-pause="Pause" data-play="Play">Pause</button></div></section>`,
      { runScripts: "outside-only" },
    );
    const { window } = dom;
    Object.assign(window, {
      matchMedia: () => ({ matches: calm, addEventListener: () => undefined }),
      setTimeout,
      clearTimeout,
    });
    window.eval(CARDS_SCRIPT);
    const all = <T extends Element>(s: string) => [...window.document.querySelectorAll<T>(s)];
    return {
      window,
      shown: () =>
        all(".xcards-item")
          .map((i) => i.classList.contains("is-on"))
          .indexOf(true),
      photo: () =>
        all(".xcards-item:first-child img")
          .map((i) => i.classList.contains("is-on"))
          .indexOf(true),
      hidden: () => all<HTMLElement>(".xcards-item").map((i) => (i as { inert?: boolean }).inert),
      dots: all<HTMLButtonElement>(".xcards-dot"),
      play: all<HTMLButtonElement>(".xcards-play")[0],
      bar: all<HTMLElement>(".xcards-bar")[0],
      list: all<HTMLElement>(".xcards-list")[0],
    };
  }

  it("goes round, the next photo each time, and only the one seen can be reached", () => {
    const s = start();
    expect([s.shown(), s.photo(), s.bar?.hidden]).toEqual([0, 0, false]);
    expect(s.hidden()).toEqual([false, true, true]);
    vi.advanceTimersByTime(5000);
    expect(s.shown()).toBe(1);
    expect(s.hidden()).toEqual([true, false, true]);
    vi.advanceTimersByTime(10_000);
    expect([s.shown(), s.photo()]).toEqual([0, 1]);
    vi.useRealTimers();
  });

  it("asks for a photo only as its turn comes, and again when the server is busy", () => {
    const s = start();
    const asked = () =>
      [...s.window.document.querySelectorAll("img")].map((i) => i.getAttribute("src"));
    expect(asked()).toEqual(["/0-0.jpg", null, null, null]);
    vi.advanceTimersByTime(1500);
    expect(asked()).toEqual(["/0-0.jpg", null, "/1-0.jpg", null]);
    // One chosen is asked for at once.
    s.dots[2]?.click();
    expect(asked()).toEqual(["/0-0.jpg", null, "/1-0.jpg", "/2-0.jpg"]);
    const [first] = s.window.document.querySelectorAll("img");
    let again = 0;
    Object.defineProperty(first, "src", {
      set: () => {
        again += 1;
        first?.dispatchEvent(new s.window.Event("error"));
      },
    });
    first?.dispatchEvent(new s.window.Event("error"));
    vi.advanceTimersByTime(20_000);
    expect(again).toBe(2);
    vi.useRealTimers();
  });

  it("stops when paused, pointed at or in use, and never starts by itself for less motion", () => {
    const s = start();
    s.play?.click();
    expect(s.play?.textContent).toBe("Play");
    vi.advanceTimersByTime(60_000);
    expect(s.shown()).toBe(0);
    s.dots[2]?.click();
    expect(s.shown()).toBe(2);
    expect(s.dots[2]?.getAttribute("aria-current")).toBe("true");
    vi.advanceTimersByTime(60_000);
    expect(s.shown()).toBe(2);
    s.play?.click();
    s.list?.dispatchEvent(new s.window.Event("mouseenter"));
    vi.advanceTimersByTime(60_000);
    expect(s.shown()).toBe(2);
    s.list?.dispatchEvent(new s.window.Event("mouseleave"));
    vi.advanceTimersByTime(5000);
    expect(s.shown()).toBe(0);
    const calm = start(true);
    vi.advanceTimersByTime(60_000);
    expect([calm.shown(), calm.play?.textContent]).toEqual([0, "Play"]);
    vi.useRealTimers();
  });
});
