// Where the parts of exhibits built apart meet (T-207e to T-209d): an item's
// page has Download, its rights, others of its collection and "Seen in"
// together; a lesson in an exhibit may show another site's item; and an
// exhibit that isn't published is named nowhere: not in the list of
// exhibits, "Seen in", the touch screen, a sign's code, the lessons or the
// list of broken links. Everything is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, writeOaiStamps } from "@oculus/db";
import { sweepSiteLinks } from "@oculus/db/link-checks";
import { pngOf } from "../../service/src/images.fixtures.js";
import { HOSTS, makeExhibitHosts, type ExhibitHosts } from "./exhibit-hosts.fixtures.js";
import { FILE_NAME_HEADER } from "./staff-api.js";
import { INC, actorOf, makeAs, ok, publishAs } from "./staff-api.fixtures.js";

let h: ExhibitHosts;
beforeAll(async () => {
  h = await makeExhibitHosts();
}, 120_000);
afterAll(() => h.close());

const root = () => ({ organizationId: h.w.a, actor: actorOf(h.w.root) });
const featured = (recordId: string) => ({
  type: "featured",
  recordId,
  description: "An invented picture",
});
const link = (recordId: string, label: string) => ({
  type: "links",
  items: [{ label, link: { type: "record", recordId } }],
});
const flat = (markup: string) => markup.replaceAll(/\s+/g, " ").replaceAll(/ (?=>)/g, "");
const body = async (url: string) => flat((await h.get("a1", url)).body);
/** The marks in the order the page has them; one it hasn't is left out. */
const order = (page: string, ...marks: readonly string[]) =>
  marks.filter((m) => page.includes(m)).sort((a, b) => page.indexOf(a) - page.indexOf(b));

describe("an item's page with everything built for it", () => {
  const PARTS = ['"item-download"', "item-rights", 'id="item-more-from"', 'id="item-panel-seen"'];
  let item = { id: "", file: "" };

  beforeAll(async () => {
    const { w } = h;
    ok(
      await w.service.saveDublinCoreMapping(
        root(),
        "t-unit",
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
    const collection = await makeAs(w, w.a, w.a1, {
      kind: "archival_unit",
      level: "collection",
      title: "Invented station things",
      templateKey: "t-unit",
      fields: { rights: { uri: INC } },
    });
    await publishAs(w, w.a, collection);
    const filed = async (title: string, width: number) => {
      const id = await makeAs(w, w.a, w.a1, {
        kind: "object",
        title,
        templateKey: "t-object",
        parentId: collection,
        fields: { rights: { uri: INC } },
      });
      // Its picture is a scan of it.
      const scan = await makeAs(w, w.a, w.a1, {
        kind: "digital_asset",
        mediaType: "image/png",
        represents: id,
        title: `${title}, scanned`,
        templateKey: "t-asset",
        fields: { rights: { uri: INC } },
      });
      const sent = await h.staff(
        w.root,
        "POST",
        `/api/records/${scan}/files`,
        pngOf(width, 20, new Uint8Array([9])),
        {
          "content-type": "application/octet-stream",
          "if-match": '"v1"',
          [FILE_NAME_HEADER]: "private-name.png",
        },
      );
      expect([200, 201], sent.body).toContain(sent.statusCode);
      await publishAs(w, w.a, id);
      await publishAs(w, w.a, scan);
      return { id, file: sent.json<{ file: { id: string } }>().file.id };
    };
    item = await filed("An invented ticket punch", 90);
    const other = await filed("An invented guard's flag", 91);
    await writeOaiStamps(
      w.db,
      w.a,
      w.a1,
      new Map([collection, item.id, other.id].map((id) => [id, "f".repeat(64)])),
    );
    await h.exhibit(w.a1, "Station life", [
      h.page("/exhibits/station", "Station life", [featured(item.id), link(item.id, "The punch")]),
      h.page("/exhibits/station/two", "Second of station life"),
    ]);
  }, 60_000);

  it("draws Download, the rights, Seen in and others of its collection, each once", async () => {
    const page = await body(`/records/${item.id}`);
    expect(order(page, ...PARTS)).toEqual([
      '"item-download"',
      "item-rights",
      'id="item-panel-seen"',
      'id="item-more-from"',
    ]);
    for (const part of ['"item-download"', 'id="item-panel-seen"', 'id="item-more-from"'])
      expect([part, page.split(part)]).toEqual([part, expect.objectContaining({ length: 2 })]);
    expect(page).toContain('<a href="/exhibits/station">Station life</a>');
    expect(page).toContain("An invented guard&#39;s flag");
  });

  it("draws them in the order the site saved, one saved before any of them was there too", async () => {
    const { w } = h;
    const { PAGE_PARTS } = await import("@oculus/core/page-part-list");
    const arrange = async (keys: readonly string[]) => {
      const now = ok(await w.service.readSiteDesignDraft(root(), w.a1)).headerFooter;
      ok(
        await w.service.saveSiteHeaderFooterDraft(
          root(),
          w.a1,
          {
            header: { blocks: [] },
            footer: { blocks: [] },
            pageParts: { item: keys.map((part) => ({ part })) },
          },
          { expectedVersion: now?.version ?? 0 },
        ),
      );
      ok(await w.service.publishSiteDesign(root(), w.a1));
      return body(`/records/${item.id}`);
    };
    const usual = PAGE_PARTS.item.map((p) => p.key);
    const four = ["more_from", "seen", "rights_beside", "download"];
    const rest = usual.filter((key) => !four.includes(key));
    expect(order(await arrange([...four, ...rest]), ...PARTS)).toEqual([
      'id="item-more-from"',
      'id="item-panel-seen"',
      "item-rights",
      '"item-download"',
    ]);
    // A site's order from before these four: each is where it usually goes.
    await w.db.execute(sql`
      UPDATE public.site_header_footers
      SET document = jsonb_set(document, '{pageParts,item}',
        (SELECT jsonb_agg(p) FROM jsonb_array_elements(document #> '{pageParts,item}') AS p
         WHERE NOT p ->> 'part' = ANY (${four}::text[]))), version = version + 1, changed_at = clock_timestamp()
      WHERE organization_id = ${w.a}::uuid AND site_id = ${w.a1}::uuid`);
    expect(order(await body(`/records/${item.id}`), ...PARTS)).toEqual([
      '"item-download"',
      "item-rights",
      'id="item-panel-seen"',
      'id="item-more-from"',
    ]);
  });

  it("leaves out of the touch screen what leads away or needs a visitor's own device", async () => {
    const page = await body(`/exhibits/station/touch/items/${item.id}`);
    expect(page).toContain("An invented ticket punch");
    expect(page).toContain("item-rights");
    expect(page).not.toMatch(
      /item-download|item-seen|item-panel-seen|item-more-from|guard&#39;s flag/,
    );
  });
});

describe("a lesson in an exhibit, with another site's item (T-207j, T-209d)", () => {
  it("shows it from its own site, and is named nowhere while the exhibit isn't published", async () => {
    const { w } = h;
    const theirs = await h.picture(w.a2, "An invented library globe");
    const never = await h.picture(w.a2, "A secret library globe", false);
    const missing = await h.picture(w.a1, "A secret archive globe", false);
    const lesson = {
      grades: { from: 3, to: 5 },
      subject: "Geography",
      goals: ["Read a globe"],
      activities: [],
      records: [theirs.id, never.id],
    };
    const cover = {
      ...h.page("/exhibits/globes", "Whole worlds", [
        link(theirs.id, "The library's globe"),
        link(missing.id, "A broken link of ours"),
      ]),
      lesson,
    };
    const id = await h.exhibit(
      w.a1,
      "Whole worlds",
      [cover, h.page("/exhibits/globes/two", "Second of worlds", [featured(theirs.id)])],
      { publish: false },
    );
    const away = (await h.picture(w.a1, "An invented atlas")).id;
    const listed = async () => {
      ok(await w.service.checkSiteLinks(root(), w.a1));
      while (await sweepSiteLinks(w.db));
      return ok(await w.service.siteBrokenLinks(root(), w.a1)).links.map((l) => l.target);
    };
    const nowhere = async () => {
      const code = await h.get("a1", `/r/${id}`);
      const unknown = await h.get("a1", `/r/${randomUUID()}`);
      expect(code.statusCode).toBe(unknown.statusCode);
      expect(code.headers.location ?? "").not.toContain("globes");
      for (const url of ["/exhibits/globes", "/exhibits/globes?print=1", "/exhibits/globes/touch"])
        expect([url, (await h.get("a1", url)).statusCode]).toEqual([url, 404]);
      for (const url of ["/lessons", "/exhibits", "/sitemap.xml", `/records/${away}`])
        expect([url, /worlds|globe/i.exec(await body(url))?.[0]]).toEqual([url, undefined]);
      const seen = flat((await h.get("a2", `/records/${theirs.id}`)).body);
      expect(seen).not.toMatch(/worlds|item-seen/i);
      expect(await listed()).toEqual([]);
    };
    await nowhere();

    ok(await w.service.publishSiteExhibit(root(), w.a1, id));
    const page = await body("/exhibits/globes");
    const there = `${HOSTS.a2}/records/${theirs.id}`;
    const cards = /<section class="lesson-records">.*?<\/section>/.exec(page)?.[0] ?? "";
    expect(cards).toContain(`<a href="${there}"`);
    expect(cards).toContain(
      `src="/site/images/${theirs.id}/${theirs.file}?size=card&amp;from=${w.a2}"`,
    );
    expect(cards).toContain('class="from-site muted"');
    expect(page).not.toContain(`href="/records/${theirs.id}"`);
    expect(page).not.toMatch(/secret/i);
    expect(page).toContain('href="/exhibits/globes?print=1"');
    const print = await body("/exhibits/globes?print=1");
    expect(print).toContain("From our other sites");
    expect(print).not.toContain("?print=1");
    // Its touch screen has the lesson, no link to print it, and none away from the exhibit.
    for (const url of ["/exhibits/globes/touch", "/exhibits/globes/touch?print=1"]) {
      const touch = await body(url);
      expect(touch).toContain("Read a globe");
      expect(touch).toContain("An invented library globe");
      expect(touch).toContain('id="touch-idle"');
      expect(touch).not.toMatch(/lesson-print|print=1/);
      expect(touch).not.toContain(`href="${there}"`);
    }
    expect(await body("/lessons")).toContain('<a href="/exhibits/globes">Whole worlds</a>');
    expect(await body("/exhibits")).toContain("Whole worlds");
    expect(flat((await h.get("a2", `/records/${theirs.id}`)).body)).toContain("Whole worlds");
    // The other site's item shows there, so its link isn't broken; the unpublished one's is.
    expect(await listed()).toEqual([missing.id]);
    // Closed to visitors, that site's item shows nowhere here.
    await h.access(w.a2, "restricted");
    expect(await listed()).toEqual(expect.arrayContaining([missing.id, theirs.id]));
    await h.access(w.a2, "open");
    // On a page of the site's own it never shows, so there it is.
    await h.pages(w.a1, [h.page("/globes", "Our globes", [link(theirs.id, "Not shown here")])]);
    expect(
      ok(await w.service.siteBrokenLinks(root(), w.a1)).links.length,
      "read at the next check",
    ).toBe(1);
    expect((await listed()).sort()).toEqual([missing.id, theirs.id].sort());
    const { parts } = ok(await w.service.listSitePages(root(), w.a1, { kind: "page", limit: 100 }));
    const own = parts.find((p) => p.address === "/globes");
    if (own === undefined) throw new Error("no such page");
    ok(
      await w.service.saveSitePageChanges(root(), w.a1, {
        remove: [own.id],
        versions: { [own.id]: own.version },
      }),
    );
    ok(await w.service.publishSiteDesign(root(), w.a1));

    ok(await w.service.unpublishSiteExhibit(root(), w.a1, id));
    await nowhere();
  });
});

describe("an exhibit with everything of its own (T-207h, T-207n, T-207q, T-209a, T-209b)", () => {
  const HEADER = {
    blocks: [],
    homePicture: { kind: "color", color: "accent" },
    sticky: true,
  };
  const LOOK = { colors: { accent: "#7a1f3d", onAccent: "#ffffff" } };
  const more = { header: HEADER, look: LOOK, touchMinutes: 5 };

  it("has its own colors on its touch screen too, from under that address", async () => {
    const { w } = h;
    const id = await h.exhibit(
      w.a1,
      "Red rooms",
      [h.page("/exhibits/red", "Red rooms"), h.page("/exhibits/red/two", "Second of red rooms")],
      { more },
    );
    const sheets = (page: string) =>
      [...page.matchAll(/href="([^"]*exhibit-styles[^"]*)"/g)].map((m) =>
        (m[1] ?? "").replaceAll("&amp;", "&"),
      );
    const page = await body("/exhibits/red");
    const touch = await body("/exhibits/red/touch");
    expect(sheets(page).length).toBeGreaterThan(0);
    expect(sheets(touch)).toEqual(sheets(page).map((url) => `/exhibits/red/touch${url}`));
    expect(sheets(page)[0]).toContain(id);
    for (const url of [...sheets(page), ...sheets(touch)]) {
      const sheet = await h.get("a1", url, "text/css");
      expect([url, sheet.statusCode]).toEqual([url, 200]);
    }
    expect((await h.get("a1", sheets(touch)[0] ?? "", "text/css")).body).toContain("#7a1f3d");
    // The main page's own picture is on both, and it waits as long as the exhibit says.
    for (const one of [page, touch]) expect(one).toContain("home-banner");
    expect(touch).toContain('data-idle="300"');
  });

  it("keeps all of it in a copy, and its colors when an earlier header comes back", async () => {
    const { w } = h;
    const id = await h.exhibit(
      w.a1,
      "Blue rooms",
      [h.page("/exhibits/blue", "Blue rooms"), h.page("/exhibits/blue/two", "Second of blue")],
      { more },
    );
    const copy = ok(await w.service.copySiteExhibit(root(), w.a1, id));
    const copied = ok(await w.service.readSiteExhibit(root(), w.a1, copy.id));
    expect(copied.exhibit).toMatchObject(more);
    expect(copied.live).toBe(false);
    expect(await body("/exhibits")).not.toContain(copied.exhibit.title);

    const now = ok(await w.service.readSiteExhibit(root(), w.a1, id));
    ok(
      await w.service.saveSitePageChanges(root(), w.a1, {
        exhibits: [
          {
            ...now.exhibit,
            header: { blocks: [] },
            look: { colors: { accent: "#5a1f7a", onAccent: "#ffffff" } },
          },
        ],
        versions: { [id]: now.version },
      }),
    );
    ok(await w.service.publishSiteExhibit(root(), w.a1, id));
    const { tag } = ok(await w.service.readSiteExhibit(root(), w.a1, id));
    ok(
      await w.service.restoreSiteHeaderVersion(root(), w.a1, 1, {
        exhibitId: id,
        expectedDraft: tag,
      }),
    );
    // Its header as it was, its colors and its touch screen as they are now.
    expect(ok(await w.service.readSiteExhibit(root(), w.a1, id)).exhibit).toMatchObject({
      header: HEADER,
      look: { colors: { accent: "#5a1f7a", onAccent: "#ffffff" } },
      touchMinutes: 5,
    });
  });
});
