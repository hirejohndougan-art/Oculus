// The Exhibits page (T-207e, D-1060) through the real admin server: every
// published exhibit is listed, one nobody published is named nowhere, and a
// site can hide the page. Every name is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { startingMainPage } from "@oculus/core/blueprint";
import { sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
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
    expect(page.body).toContain("No exhibits have been published here yet.");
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
    expect((await get("/exhibits")).body).toContain("No exhibits have been published here yet.");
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

  it("refuses one there isn't", async () => {
    const other = await w.service.startSiteExhibit(as(), w.a1, "Other", "story");
    expect(other.ok ? [] : other.issues.map((i) => i.path[0])).toEqual(["layout"]);
  });
});

describe("past exhibits (T-207g)", () => {
  /** The day it is in a time zone, this many days from now. */
  const day = (zone: string, days: number) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(
      new Date(Date.now() + days * 86_400_000),
    );
  const zone = (name: string) =>
    w.db.execute(sql`UPDATE public.organizations SET time_zone = ${name} WHERE id = ${w.a}::uuid`);
  /** What is listed as open, and as past, each in order. */
  const listed = async (path = "/exhibits?view=list") => {
    const { body } = await get(path);
    const [open = "", past = ""] = body.split('id="past-exhibits"');
    const names = (html: string) =>
      [...html.matchAll(/<h[23]><a href="\/exhibits\/[^"]+">([^<]*)<\/a>/g)].map((m) => m[1]);
    return { open: names(open), past: names(past) };
  };

  it("move there the day after they close, by the organization's own day, and stay readable", async () => {
    // Days that end 25 hours apart: it is never the same day in both.
    const [east, west] = ["Pacific/Kiritimati", "Pacific/Pago_Pago"];
    await zone(west);
    const today = day(west, 0);
    await exhibit("Closing tonight", { opensOn: "2020-01-01", closesOn: today });
    await exhibit("Closed long ago", { closesOn: "2001-05-06", summary: "Words of old." });
    await exhibit("Closed last week", { closesOn: day(west, -7) });
    await exhibit("Hidden and closed", { closesOn: "2001-05-06" }, false);
    const here = await listed();
    expect(here.open).not.toContain("Closed long ago");
    expect(here.past).toEqual(["Closed last week", "Closed long ago"]);
    expect((await listed("/exhibits?view=list&page=2")).open).toContain("Closing tonight");
    // Where it is already tomorrow, tonight is over.
    await zone(east);
    expect((await listed()).past).toEqual([
      "Closed last week",
      "Closed long ago",
      "Closing tonight",
    ]);
    const old = await get("/exhibits/closed-long-ago");
    expect(old.statusCode).toBe(200);
    expect(old.body).toContain("Words of old.");
    expect((await get("/exhibits/closed-long-ago/first-page")).statusCode).toBe(200);
    // The admin's list says so too.
    const { parts } = ok(
      await w.service.listSitePages(as(), w.a1, { kind: "exhibit", find: "clos" }),
    );
    expect(Object.fromEntries(parts.map((p) => [p.name, p.past]))).toEqual({
      "Closing tonight": true,
      "Closed long ago": true,
      "Closed last week": true,
      "Hidden and closed": true,
    });
    // Its days changed and published, it is back among the open ones.
    const [reopened] = parts.filter((p) => p.name === "Closed last week");
    const now = ok(await w.service.readSiteExhibit(as(), w.a1, reopened?.id));
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        exhibits: [{ ...now.exhibit, closesOn: "2199-01-01" }],
        versions: { [now.id]: now.version },
      }),
    );
    expect((await listed()).past).toContain("Closed last week");
    await publish(now.id);
    expect((await listed()).past).not.toContain("Closed last week");
  }, 30_000);

  it("have pages of their own, and only those there are", async () => {
    for (let n = 1; n <= 50; n += 1)
      await exhibit(`Old case ${String(n)}`, { closesOn: "1999-01-01" });
    const first = await get("/exhibits?view=list");
    expect(first.body).toContain('href="/exhibits?view=list&amp;past=2#past-exhibits"');
    expect(first.body).toContain('aria-label="Pages of past exhibits"');
    expect((await listed("/exhibits?view=list&past=2")).past).toHaveLength(2);
    // Each list keeps the other's place.
    expect((await get("/exhibits?view=list&page=2&past=2")).body).toContain(
      'href="/exhibits?view=list&amp;past=2"',
    );
    for (const asked of ["past=3", "past=0", "past=x", "past=1&past=2"])
      expect([asked, (await get(`/exhibits?view=list&${asked}`)).statusCode]).toEqual([asked, 404]);
  }, 60_000);
});
