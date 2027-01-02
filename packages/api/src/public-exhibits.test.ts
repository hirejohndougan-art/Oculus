// The Exhibits page (T-207e, D-1060) through the real admin server: every
// published exhibit is listed, one nobody published is named nowhere, and a
// site can hide the page. Every name is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { startingMainPage } from "@oculus/core/blueprint";
import { sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { moveEndedExhibits } from "./exhibit-dates.js";
import { servePublicSite, type PublicServer } from "./public-server.fixtures.js";
import { actorOf, makeWorld, ok, type World } from "./staff-api.fixtures.js";

const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

let w: World;
let server: PublicServer;
let app: FastifyInstance;

const get = (url: string, accept = BROWSER) =>
  app.inject({ method: "GET", url, headers: { host: "127.0.0.1", accept } });
const as = () => ({ organizationId: w.a, actor: actorOf(w.root) });

/** Publishes one, saying yes to what Oculus warns of (each new one has a "First page"). */
async function publish(id: string): Promise<void> {
  const asked = await w.service.publishSiteExhibit(as(), w.a1, id);
  if (asked.ok) return;
  const confirm = asked.issues.map((i) => ({ code: i.path[1], key: i.path[2] }));
  ok(await w.service.publishSiteExhibit(as(), w.a1, id, { confirm }));
}

/** Starts an exhibit, gives it these words, and publishes it if asked to. */
async function exhibit(title: string, more: object = {}, live = true): Promise<string> {
  const made = ok(await w.service.startSiteExhibit(as(), w.a1, title));
  if (Object.keys(more).length > 0) {
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        exhibits: [{ ...made.exhibit, ...more }],
        versions: { [made.id]: made.version },
      }),
    );
  }
  if (live) await publish(made.id);
  return made.id;
}

/** Hides or shows the page, and publishes that. */
async function hide(what: "hide" | "show"): Promise<void> {
  ok(await w.service.saveSitePageChanges(as(), w.a1, { [what]: ["exhibits"], versions: {} }));
  ok(await w.service.publishSiteDesign(as(), w.a1));
}

beforeAll(async () => {
  w = await makeWorld();
  server = await servePublicSite(w);
  app = server.app;
}, 120_000);

afterAll(async () => {
  await server.close();
});

describe("the Exhibits page (T-207e)", () => {
  it("says there are none, and answers only a browser", async () => {
    const page = await get("/exhibits");
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("<h1>Exhibits</h1>");
    expect(page.body).toContain("No exhibits are on view right now.");
    expect((await get("/exhibits", "application/json")).statusCode).toBe(404);
  });

  it("lists what is published, as text, and never what isn't", async () => {
    const rails = await exhibit("Rails <b> & depots", {
      summary: "How the <i>railroad</i> came.",
      opensOn: "2026-03-01",
      closesOn: "2199-06-30",
    });
    await exhibit("The unseen show", { summary: "Nobody may know." }, false);
    const { body } = await get("/exhibits/");
    // As its card, and as a line of the list (S-2480).
    expect(body).toMatch(/<a class="xcard xcard-top[^"]*" href="\/exhibits\/rails-b-depots"/);
    expect(body).toContain('<span class="xcard-name">Rails &lt;b&gt; &amp; depots</span>');
    expect((await get("/exhibits?view=list")).body.replaceAll(/\s+/g, " ")).toContain(
      '<a href="/exhibits/rails-b-depots">Rails &lt;b&gt; &amp; depots</a>',
    );
    // One exhibit: nothing to search or choose between.
    expect(body).not.toContain('class="list-tools"');
    expect(body).toContain("How the &lt;i&gt;railroad&lt;/i&gt; came.");
    expect(body).toContain("On view 1 March 2026 to 30 June 2199");
    expect(body).not.toMatch(/unseen|nobody may/i);
    // What the draft of a published one says stays unseen too.
    const now = ok(await w.service.readSiteExhibit(as(), w.a1, rails));
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        exhibits: [{ ...now.exhibit, title: "Renamed in secret" }],
        versions: { [rails]: now.version },
      }),
    );
    expect((await get("/exhibits")).body).not.toContain("Renamed in secret");
    // Taken down, it leaves the list.
    ok(await w.service.unpublishSiteExhibit(as(), w.a1, rails));
    expect((await get("/exhibits")).body).toContain("No exhibits are on view right now.");
    ok(await w.service.publishSiteExhibit(as(), w.a1, rails));
    expect((await get("/exhibits")).body).toContain("Renamed in secret");
  });

  it("is hidden when the site hides it, the exhibits themselves staying where they are", async () => {
    await hide("hide");
    const nowhere = await get("/no-such-place");
    const answer = await get("/exhibits");
    expect(answer.statusCode).toBe(404);
    expect(answer.body).toBe(nowhere.body);
    expect((await get("/exhibits/rails-b-depots")).statusCode).toBe(200);
    await hide("show");
    expect((await get("/exhibits")).statusCode).toBe(200);
  });

  it("has a page for each twelve cards or fifty lines, and none past the last", async () => {
    for (let n = 1; n <= 50; n += 1) await exhibit(`Case ${String(n)}`);
    const first = (await get("/exhibits")).body;
    expect(first.match(/<a class="xcard /g)).toHaveLength(12);
    expect(first).toContain('href="/exhibits?page=2"');
    expect((await get("/exhibits?page=5")).body).toContain(">Case 50<");
    for (const past of ["6", "0", "01", "x", "1&page=2"])
      expect([past, (await get(`/exhibits?page=${past}`)).statusCode]).toEqual([past, 404]);
    const lines = (await get("/exhibits?view=list")).body;
    expect(lines).toContain('href="/exhibits?view=list&amp;page=2"');
    expect((await get("/exhibits?view=list&page=2")).body).toContain("Renamed in secret");
    expect((await get("/exhibits?view=list&page=3")).statusCode).toBe(404);
  }, 60_000);

  it("lists them from A to Z, without the The in front, when asked to (S-2480)", async () => {
    const { body } = await get("/exhibits?view=list");
    const names = [...body.matchAll(/<h2><a href="\/exhibits\/[^"]+">([^<]*)<\/a>/g)].map(
      (m) => m[1],
    );
    // By number, not letter by letter.
    expect(names.slice(0, 3)).toEqual(["Case 1", "Case 2", "Case 3"]);
    expect(body.replaceAll(/\s+/g, " ")).toMatch(
      /<a href="\/exhibits\?view=list" aria-current="true"/,
    );
    await exhibit("The Banjo makers", { summary: "Strings, José's and others'." });
    const again = (await get("/exhibits?view=list")).body;
    expect(again.indexOf("The Banjo makers")).toBeLessThan(again.indexOf(">Case 1<"));
  });

  it("finds exhibits by words of their names and summaries, and nothing unpublished (S-2480)", async () => {
    const found = async (q: string, more = "") =>
      [
        ...(await get(`/exhibits?q=${encodeURIComponent(q)}${more}`)).body.matchAll(
          /class="xcard-name">([^<]*)</g,
        ),
      ].map((m) => m[1]);
    expect(await found("JOSE strings")).toEqual(["The Banjo makers"]);
    expect(await found("unseen")).toEqual([]);
    expect(await found("secret")).toEqual(["Renamed in secret"]);
    expect(await found("case 1 2")).toEqual(["Case 12", "Case 21"]);
    const none = (await get("/exhibits?q=%22%3E%3Cb%3Ezebra")).body;
    expect(none).toContain("No exhibit has all of those words.");
    expect(none).toContain('value="&quot;&gt;&lt;b&gt;zebra"');
    expect(none).not.toContain("<b>zebra");
    // The words stay when changing to the list, and the list when searching.
    expect((await get("/exhibits?q=banjo")).body).toContain(
      'href="/exhibits?view=list&amp;q=banjo"',
    );
    expect((await get("/exhibits?view=list&q=banjo")).body).toMatch(/name="view" value="list"/);
  });
});

describe("an exhibit's main page as Oculus starts it (T-207e)", () => {
  it("lists its pages where the element is, once, and keeps the element", async () => {
    const id = await exhibit("Lamps of the harbour");
    const flat = (body: string) => body.replaceAll(/\s+/g, " ");
    const { exhibit: now } = ok(await w.service.readSiteExhibit(as(), w.a1, id));
    const page = flat((await get("/exhibits/lamps-of-the-harbour")).body);
    expect(page.match(/In this exhibit/g)).toHaveLength(1);
    expect(page).toContain('<a href="/exhibits/lamps-of-the-harbour/first-page">First page</a>');
    const main = ok(await w.service.readSitePage(as(), w.a1, now.coverPageId));
    const document = main.document as ReturnType<typeof startingMainPage>;
    const [section] = document.blueprint?.elements ?? [];
    const column = section?.elements[0] as { readonly elements: readonly object[] };
    const [intro, list] = column.elements;
    const save = (elements: readonly unknown[]) =>
      w.service.saveSitePageChanges(as(), w.a1, {
        pages: [
          {
            ...document,
            blueprint: { v: 1, elements: [{ ...section, elements: [{ ...column, elements }] }] },
          },
        ],
        versions: { [document.id]: main.version },
      });
    const refused = await save([intro]);
    expect(refused.ok ? [] : refused.issues.map((i) => i.code)).toContain("locked_element");
    // Moved first, with words of its own: it is drawn there.
    ok(await save([{ ...list, settings: { heading: "Rooms <1>" } }, intro]));
    await publish(id);
    const moved = flat((await get("/exhibits/lamps-of-the-harbour")).body);
    expect(moved).toContain("<h2>Rooms &lt;1&gt;</h2>");
    expect(moved).not.toContain("In this exhibit");
    expect(moved.indexOf("Rooms &lt;1")).toBeLessThan(moved.indexOf("[Say in a few"));
    // On any other page the element shows nothing.
    const first = flat((await get("/exhibits/lamps-of-the-harbour/first-page")).body);
    expect(first).not.toContain("Rooms");
  });

  it("gives two of one name addresses of their own, and refuses one with no name", async () => {
    await exhibit("Lamps of the harbour");
    expect((await get("/exhibits/lamps-of-the-harbour-2")).statusCode).toBe(200);
    const none = await w.service.startSiteExhibit(as(), w.a1, "  ");
    expect(none.ok).toBe(false);
  });
});

describe("the ways an exhibit's first page can start (T-207p)", () => {
  it.each([
    ["photo_essay", "photo-essay", /\[Say what this picture shows/],
    ["timeline", "timeline", /bpb-timeline.*\[What happened\]/],
    ["map_tour", "map-tour", /<h2[^>]*>\[Name of the stop\]<\/h2>/],
    ["one_object", "a-closer-look", /The facts.*<th[^>]*>Made of<\/th>.*\[Materials\]/],
    ["cards", "the-story", /<li id="card-excards-excard1".*\[Name of the item\].* data-cards-next/],
  ])(
    "%s publishes at its own address, the main page's list and introduction kept",
    async (layout, end, shown) => {
      const title = `Invented ${layout.replace("_", " ")}`;
      const made = ok(await w.service.startSiteExhibit(as(), w.a1, title, layout));
      ok(await w.service.publishSiteExhibit(as(), w.a1, made.id));
      const flat = (body: string) => body.replaceAll(/\s+/g, " ");
      const main = flat((await get(made.address)).body);
      expect(main).toContain(`<a href="${made.address}/${end}">`);
      expect(main).toContain("[Say in a few sentences what this exhibit is about.]");
      const page = await get(`${made.address}/${end}`);
      expect(page.statusCode).toBe(200);
      expect(flat(page.body)).toMatch(shown);
      // A picture or a map with nothing chosen shows nothing at all.
      expect(page.body).not.toMatch(/bpb-empty-widget|class="map"|bpb-widget-image/);
    },
  );

  it("cards bring what makes them a deck, on the touch screen too, and no other page does (S-3800)", async () => {
    // The one published above: two pages of one title would ask first.
    const made = { address: "/exhibits/invented-cards" };
    const script = /src="([^"]*\/site\/cards\.js\?v=[0-9a-f]{16})"/;
    const body = async (end: string) => (await get(`${made.address}${end}`)).body;
    expect(await body("")).not.toMatch(script);
    const web = script.exec(await body("/the-story"))?.[1] ?? "";
    expect(web).toMatch(/^\/site\/cards\.js/);
    const served = await get(web);
    expect([served.statusCode, served.headers["content-type"]]).toEqual([
      200,
      expect.stringContaining("javascript"),
    ]);
    const touch = await body("/touch/the-story");
    expect(script.exec(touch)?.[1]).toContain(`${made.address}/touch/site/cards.js`);
    expect(touch).toContain("bpb-cards__side--next");
    expect((await get(script.exec(touch)?.[1] ?? "")).statusCode).toBe(200);
  });

  it("refuses one there isn't", async () => {
    const other = await w.service.startSiteExhibit(as(), w.a1, "Other", "story");
    expect(other.ok ? [] : other.issues.map((i) => i.path[0])).toEqual(["layout"]);
  });
});

describe("an exhibit that has closed (S-2940, in place of T-207g)", () => {
  /** The day it is in a time zone, this many days from now. */
  const day = (zone: string, days: number) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(
      new Date(Date.now() + days * 86_400_000),
    );
  const zone = (name: string) =>
    w.db.execute(sql`UPDATE public.organizations SET time_zone = ${name} WHERE id = ${w.a}::uuid`);
  const listed = async () =>
    [...(await get("/exhibits?q=lantern&view=list")).body.matchAll(/<h2><a [^>]*>([^<]*)</g)].map(
      (m) => m[1],
    );
  const job = () => moveEndedExhibits({ db: w.db, env: {}, log: () => undefined });
  const placeOf = async (id: string) =>
    ok(await w.service.readSiteExhibit(as(), w.a1, id)).away?.place;

  it("leaves the site the day after, by the organization's own day, and its old links say so", async () => {
    // Days that end 25 hours apart: it is never the same day in both.
    const [east, west] = ["Pacific/Kiritimati", "Pacific/Pago_Pago"];
    await zone(west);
    const tonight = await exhibit("Lantern night", {
      closesOn: day(west, 0),
      summary: "Invented lamps.",
    });
    const open = await exhibit("Lantern days", { closesOn: "2199-01-01" });
    expect(await job()).toEqual({ closed: 0, erased: 0 });
    expect(await listed()).toEqual(["Lantern days", "Lantern night"]);
    expect((await get("/exhibits/lantern-night/first-page")).statusCode).toBe(200);
    // Where it is already tomorrow, tonight is over: off the list at once, and its pages with the job.
    await zone(east);
    expect(await listed()).toEqual(["Lantern days"]);
    expect(await job()).toEqual({ closed: 1, erased: 0 });
    expect(await job()).toEqual({ closed: 0, erased: 0 });
    expect(await placeOf(tonight)).toBe("past");
    expect(await placeOf(open)).toBeUndefined();
    const bodies: string[] = [];
    for (const at of ["", "/first-page", "/touch"]) {
      const page = await get(`/exhibits/lantern-night${at}`);
      expect([at, page.statusCode]).toEqual([at, 404]);
      expect(page.body).toContain("<h1>This exhibit has closed</h1>");
      expect(page.body).toContain('<a href="/exhibits">See the exhibits on view</a>');
      expect(page.body).not.toMatch(/night|invented lamps/i);
      bodies.push(page.body);
    }
    // The same for every page of every one: nothing tells them apart.
    expect(new Set(bodies).size).toBe(1);
    expect((await get("/exhibits/lantern-night/no-such-page")).body).not.toContain("has closed");
    // Data, not a page: as anything that isn't there.
    expect((await get("/exhibits/lantern-night", "application/json")).body).toBe(
      (await get("/no-such-place", "application/json")).body,
    );
  }, 30_000);

  it("goes back on the site without the day that is over, and only by that", async () => {
    const id = await exhibit("Lantern repairs", { closesOn: "2199-01-01" });
    const now = ok(await w.service.readSiteExhibit(as(), w.a1, id));
    ok(await w.service.putSiteExhibitAway(as(), w.a1, id, "past"));
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        exhibits: [{ ...now.exhibit, closesOn: "2020-01-01" }],
        versions: { [id]: ok(await w.service.readSiteExhibit(as(), w.a1, id)).version },
      }),
    );
    // Published as it is, it would close again at once.
    const early = await w.service.publishSiteExhibit(as(), w.a1, id);
    expect(early.ok ? [] : early.issues.map((i) => i.code)).toEqual(["closed_already"]);
    const asked = await w.service.putSiteExhibitBack(as(), w.a1, id);
    const confirm = asked.ok ? [] : asked.issues.map((i) => ({ code: i.path[1], key: i.path[2] }));
    const back = asked.ok ? asked : await w.service.putSiteExhibitBack(as(), w.a1, id, { confirm });
    expect(ok(back)).toMatchObject({ live: true });
    expect(ok(back)?.exhibit.closesOn).toBeUndefined();
    expect(ok(back)?.away).toBeUndefined();
    expect((await get("/exhibits/lantern-repairs")).statusCode).toBe(200);
  });

  it("in the Trash is as if it had never been, and shows by no preview link", async () => {
    const id = await exhibit("Lantern thefts");
    const link = ok(await w.service.makeSiteExhibitPreview(as(), w.a1, id, 7));
    const preview = `/preview/${link.secret}`;
    expect((await get(preview)).statusCode).toBe(200);
    // Past, it can still be looked through by a link.
    ok(await w.service.putSiteExhibitAway(as(), w.a1, id, "past"));
    expect((await get("/exhibits/lantern-thefts")).body).toContain("has closed");
    expect((await get(preview)).statusCode).toBe(200);
    ok(await w.service.putSiteExhibitAway(as(), w.a1, id, "trash"));
    const nowhere = await get("/no-such-place");
    for (const url of ["/exhibits/lantern-thefts", "/exhibits/lantern-thefts/first-page"]) {
      const page = await get(url);
      expect([page.statusCode, page.body]).toEqual([404, nowhere.body]);
    }
    expect((await get(preview)).body).not.toContain("Lantern thefts");
    // Out of the Trash it is past again, and its old links say so.
    ok(await w.service.putSiteExhibitBack(as(), w.a1, id));
    expect((await get("/exhibits/lantern-thefts")).body).toContain("has closed");
  });

  it("says nothing where another page has its old address since, or the list is hidden", async () => {
    const id = await exhibit("Lantern moves");
    ok(await w.service.putSiteExhibitAway(as(), w.a1, id, "past"));
    await hide("hide");
    const page = await get("/exhibits/lantern-moves");
    expect(page.body).toContain("has closed");
    expect(page.body).not.toContain('href="/exhibits"');
    await hide("show");
    // The draft's main page moves on, and a page of the site's takes its place.
    const now = ok(await w.service.readSiteExhibit(as(), w.a1, id));
    const main = ok(await w.service.readSitePage(as(), w.a1, now.exhibit.coverPageId));
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        pages: [{ ...(main.document as object), address: "/exhibits/lantern-moves-2" }],
        versions: { [main.id]: main.version },
      }),
    );
    const own = "5b1f3c52-7a0e-4d5e-9b1c-0a1b2c3d4e5f";
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        pages: [
          {
            id: own,
            title: "Lantern walk",
            address: "/exhibits/lantern-moves",
            blocks: [{ type: "text", paragraphs: ["A page of the site's own."] }],
          },
        ],
        versions: { [own]: 0 },
      }),
    );
    ok(await w.service.publishSiteDesign(as(), w.a1));
    const after = await get("/exhibits/lantern-moves");
    expect([after.statusCode, after.body.includes("has closed")]).toEqual([200, false]);
  });
});
