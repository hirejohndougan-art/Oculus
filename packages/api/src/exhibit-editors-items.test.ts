// Someone given one exhibit to edit (T-207f) is told of its missing items,
// may use what is public on the organization's other sites in it, and may
// copy its pages (S-1090): and by none of these ways, through the service,
// the API or the Claude connector, reaches another exhibit, a page of the
// site's own, a site or a record visitors can't see. Every name is invented;
// what must never be seen says "Hush".
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SiteId, UserId } from "@oculus/core";
import { setSitePassword, sql, writePublicSearchDocuments } from "@oculus/db";
import { pngOf } from "../../service/src/images.fixtures.js";
import { ASSISTANT_TOOLS } from "./assistant-tools.js";
import {
  HOSTS,
  makeExhibitHosts,
  type ExhibitHosts,
  type SavedPage,
} from "./exhibit-hosts.fixtures.js";
import { actorOf, fullSession, makeObject, ok, publishAs } from "./staff-api.fixtures.js";

let h: ExhibitHosts;
let editor: UserId;
/** What is given to the editor on the first site: its main page and one page. */
let mine: { id: string; main: SavedPage; room: SavedPage };
/** Another exhibit of the same site, one of the second site, and a page of the site's own. */
let theirs: { id: string; main: SavedPage; room: SavedPage };
let away: { id: string; main: SavedPage; room: SavedPage };
let sitePage: SavedPage;
/** An item of the first site shown in all three exhibits, and withdrawn since. */
let bell: string;
/** On the second site: public with a picture, never published, and withdrawn. */
let kettle: { id: string; file: string };
let hushKettle: { id: string; file: string };
let hushBox: string;

const as = (user: UserId) => ({ organizationId: h.w.a, actor: actorOf(user) });
const featured = (recordId: string) => ({ type: "featured", recordId, description: "A picture" });
const withdraw = async (id: string) => {
  const { version } = ok(await h.w.service.readRecord(as(h.w.root), id as never));
  ok(await h.w.service.withdraw(as(h.w.root), id as never, { expectedVersion: version }));
};
async function shown(site: SiteId, name: string, recordId: string) {
  const at = `/exhibits/${name.toLowerCase().replaceAll(" ", "-")}`;
  const main = h.page(at, name);
  const room = h.page(`${at}/room`, `${name} room`, [featured(recordId)]);
  return { id: await h.exhibit(site, name, [main, room]), main, room };
}
const give = async (exhibitId: string, user = editor, site = h.w.a1) => {
  const given = await h.staff(
    h.w.root,
    "POST",
    `/api/sites/${site}/exhibits/${exhibitId}/editors`,
    {
      userId: user,
    },
  );
  expect(given.statusCode, given.body).toBe(200);
};
const get = (url: string, user = editor) => h.staff(user, "GET", url);
const partOf = async (id: string, site: SiteId = h.w.a1) =>
  ok(await h.w.service.readSitePage(as(h.w.root), site, id));
const exhibitOf = async (id: string) =>
  ok(await h.w.service.readSiteExhibit(as(h.w.root), h.w.a1, id));
/** Every site's pages as stored: to prove nothing moved. */
const everything = async () =>
  JSON.stringify(
    await h.w.db.rows(sql`
      SELECT p.id, p.version, p.live, p.draft, p.draft_removed, p.next_address
      FROM public.site_page_parts p ORDER BY p.id`),
  );
const bellOf = async (user: UserId) =>
  ok(await h.w.service.listNotifications(as(user))).notifications.filter(
    (n) => n.kind === "exhibit_items_gone",
  );
/** The editor's page saved with these blocks: what came of it, as codes. */
async function put(blocks: readonly object[]): Promise<readonly string[]> {
  const now = await partOf(mine.room.id);
  const saved = await h.w.service.saveSitePageChanges(as(editor), h.w.a1, {
    pages: [{ ...(now.document as object), blocks }],
    versions: { [mine.room.id]: now.version },
  });
  if (saved.ok) return ["saved"];
  expect(JSON.stringify(saved)).not.toMatch(/hush/i);
  return saved.issues.map((i) => i.code);
}

beforeAll(async () => {
  h = await makeExhibitHosts();
  const { w } = h;
  editor = await w.member(w.a, "Volunteer");
  bell = (await makeObject(w, w.a, w.a1, "Hush bell")).id;
  await publishAs(w, w.a, bell);
  kettle = await h.picture(w.a2, "A public kettle");
  hushKettle = await h.picture(w.a2, "Hush kettle", false);
  hushBox = (await makeObject(w, w.a, w.a2, "Hush box")).id;
  await publishAs(w, w.a, hushBox);
  mine = await shown(w.a1, "Harbour lights", bell);
  theirs = await shown(w.a1, "Hush exhibit", bell);
  away = await shown(w.a2, "Hush elsewhere", hushBox);
  sitePage = h.page("/hush-page", "Hush page", [featured(bell)]);
  await h.pages(w.a1, [sitePage]);
  await withdraw(bell);
  await withdraw(hushBox);
  await give(mine.id);
}, 180_000);
afterAll(() => h.close());

describe("the missing items of the exhibit they were given", () => {
  const at = (id: string, site: SiteId = h.w.a1) => `/api/sites/${site}/exhibits/${id}/gone-items`;

  it("are listed with the page each is on, and no title of a record they may not see", async () => {
    const gone = await get(at(mine.id));
    expect([gone.statusCode, gone.json()]).toMatchObject([
      200,
      {
        items: [
          {
            recordId: bell,
            title: null,
            deleted: false,
            place: { kind: "page", id: mine.room.id, name: "Harbour lights room" },
          },
        ],
      },
    ]);
    expect(gone.body).not.toMatch(/hush/i);
    // A site manager, who may view it, has its title.
    expect((await get(at(mine.id), h.w.manager)).json()).toMatchObject({
      items: [{ recordId: bell, title: "Hush bell" }],
    });
  });

  it("are in their bell, for that exhibit alone", async () => {
    const told = await bellOf(editor);
    expect(told).toMatchObject([
      {
        siteId: h.w.a1,
        name: "Harbour lights",
        count: 1,
        link: `/sites/${h.w.a1}/design/exhibits/${mine.id}/overview`,
      },
    ]);
    expect(told).toHaveLength(1);
    // Both to the site's manager, once each, though one was given to them too.
    await give(mine.id, h.w.manager);
    expect((await bellOf(h.w.manager)).map((n) => n.name).sort()).toEqual([
      "Harbour lights",
      "Hush exhibit",
    ]);
    // Nobody else hears of it by this.
    for (const user of [h.w.cataloger, h.w.reader, h.w.other])
      expect(await bellOf(user)).toEqual([]);
  });

  it("are of no other exhibit, which answers as one there isn't, on this site or another", async () => {
    const none = await get(at(randomUUID()));
    expect(none.statusCode).toBe(404);
    for (const id of [theirs.id, mine.room.id, sitePage.id, "not-an-id"]) {
      const refused = await get(at(id));
      expect([id, refused.statusCode, refused.body]).toEqual([id, 404, none.body]);
    }
    for (const id of [mine.id, away.id, randomUUID()])
      expect(await h.w.service.exhibitGoneItems(as(editor), h.w.a2, id)).toMatchObject({
        ok: false,
        issues: [{ code: "unknown_site" }],
      });
  });

  it("name a draft of theirs, and no other, before a record they look after goes", async () => {
    const { w } = h;
    // A reviewer, who may unpublish the site's records, given the exhibit too.
    const reviewer = await w.member(w.a, "Reviewer");
    const role = { userId: reviewer, role: "reviewer", siteId: w.a1, scope: null } as const;
    ok(await w.service.grantRole(as(w.root), role));
    const lamp = (await makeObject(w, w.a, w.a1, "A signal lamp")).id;
    await publishAs(w, w.a, lamp);
    const before = await h.w.service.recordPageUses(as(reviewer), [lamp]);
    expect(ok(before)).toEqual({ uses: [], unnamed: [] });
    const draft = h.page("/exhibits/draft-one/room", "Draft room", [featured(lamp)]);
    const hush = h.page("/exhibits/draft-two/room", "Hush draft room", [featured(lamp)]);
    const one = await h.exhibit(w.a1, "Draft one", [h.page("/exhibits/draft-one", "One"), draft], {
      publish: false,
    });
    await h.exhibit(w.a1, "Hush two", [h.page("/exhibits/draft-two", "Two"), hush], {
      publish: false,
    });
    const uses = async () => ok(await h.w.service.recordPageUses(as(reviewer), [lamp]));
    expect(await uses()).toEqual({ uses: [], unnamed: [{ recordId: lamp, count: 2 }] });
    await give(one, reviewer);
    const now = await uses();
    expect(now.uses.map((u) => u.name)).toEqual(["Draft room"]);
    expect(now.unnamed).toEqual([{ recordId: lamp, count: 1 }]);
  });
});

describe("items of the organization's other sites", () => {
  const at = () => `/api/sites/${h.w.a1}/other-sites`;

  it("are offered to them as to a site manager: only what is public there", async () => {
    const words = { text: "kettle box", types: [], subjects: [], decades: [] };
    await writePublicSearchDocuments(
      h.w.db,
      h.w.a,
      h.w.a2,
      // The index may lag: it is read again before it is offered.
      new Map([kettle.id, hushKettle.id, hushBox].map((id) => [id, words])),
    );
    const found = await get(`${at()}?q=kettle`);
    expect(found.json()).toMatchObject({
      items: [{ recordId: kettle.id, title: "A public kettle", siteId: h.w.a2 }],
    });
    expect(found.body).not.toMatch(/hush/i);
    expect((await get(`${at()}/${kettle.id}`)).json()).toMatchObject({ item: { picture: true } });
    const picture = await get(`${at()}/${kettle.id}/picture`);
    expect([picture.statusCode, picture.headers["content-type"]]).toEqual([200, "image/png"]);
    const none = await get(`${at()}/${randomUUID()}`);
    for (const id of [hushKettle.id, hushBox, bell]) {
      const refused = await get(`${at()}/${id}`);
      expect([refused.statusCode, refused.body]).toEqual([404, none.body]);
      expect((await get(`${at()}/${id}/picture`)).statusCode).toBe(404);
    }
    // Only on the site they were given an exhibit of; and still nobody else.
    for (const [user, site] of [
      [editor, h.w.a2],
      [editor, h.w.b1],
      [h.w.cataloger, h.w.a1],
      [h.w.reader, h.w.a1],
      [h.w.other, h.w.a1],
    ] as const)
      for (const rest of ["?q=kettle", `/${kettle.id}`, `/${kettle.id}/picture`])
        expect((await get(`/api/sites/${site}/other-sites${rest}`, user)).statusCode).toBe(404);
    // What they may use there opens nothing of that site, or of the record.
    for (const url of [
      `/api/records/${kettle.id}`,
      `/api/records/${kettle.id}/files`,
      `/api/sites/${h.w.a2}/pages`,
      `/api/sites/${h.w.a2}/shown-records?q=kettle`,
    ])
      expect([403, 404]).toContain((await get(url)).statusCode);
  });

  it("can be put on their exhibit's pages, and visitors see them once it is published", async () => {
    expect(
      await put([
        featured(kettle.id),
        {
          type: "links",
          items: [{ label: "The kettle", link: { type: "record", recordId: kettle.id } }],
        },
      ]),
    ).toEqual(["saved"]);
    ok(await h.w.service.publishSiteExhibit(as(h.w.manager), h.w.a1, mine.id));
    const page = await h.get("a1", mine.room.address);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain(`${HOSTS.a2}/records/${kettle.id}`);
    // Taken out of the page, the item that went is dealt with.
    expect(await bellOf(editor)).toEqual([]);
  });

  it("can't be, when visitors don't see them there: unpublished, withdrawn, or the site closed", async () => {
    // Another page, so that nothing here was named in the exhibit before.
    const lamp = (await makeObject(h.w, h.w.a, h.w.a2, "Hush lamp")).id;
    await publishAs(h.w, h.w.a, lamp);
    const stranger = (await makeObject(h.w, h.w.b, h.w.b1, "Hush of another organization")).id;
    await publishAs(h.w, h.w.b, stranger);
    const before = await everything();
    for (const id of [hushKettle.id, hushBox, stranger, randomUUID()])
      expect([id, await put([featured(id)])]).toEqual([id, ["not_public_here"]]);
    for (const access of ["restricted", "password"] as const) {
      await h.access(h.w.a2, access);
      expect([access, await put([featured(lamp)])]).toEqual([access, ["not_public_here"]]);
      expect((await get(`${at()}?q=kettle`)).json()).toEqual({ items: [] });
    }
    // Behind a password that is set, too: only those who have it see the site.
    const root = await fullSession(h.w.db, h.w.root, h.w.a);
    ok(
      await setSitePassword(h.w.db, root.token, {
        organizationId: h.w.a,
        siteId: h.w.a2,
        password: "Invented tide table 1909",
      }),
    );
    expect(await put([featured(lamp)])).toEqual(["not_public_here"]);
    await h.w.db.execute(sql`DELETE FROM public.site_passwords WHERE site_id = ${h.w.a2}::uuid`);
    await h.access(h.w.a2, "open");
    expect(await everything()).toBe(before);
    expect(await put([featured(lamp)])).toEqual(["saved"]);
  });
});

describe("a featured item's picture on the canvas (S-1260)", () => {
  const at = (id: string, site: SiteId = h.w.a1) =>
    `/api/sites/${site}/shown-records/${id}/picture`;
  /** What the canvas asks the server to draw, and the picture it names. */
  const drawn = async (recordId: string) => {
    const reply = await h.staff(editor, "POST", `/api/sites/${h.w.a1}/builder-preview`, {
      part: "page",
      page: mine.room.id,
      inExhibit: true,
      elements: [
        {
          id: "aaaaaa1",
          elType: "container",
          settings: {},
          elements: [
            {
              id: "aaaaaa2",
              elType: "widget",
              widgetType: "featured-record",
              settings: { record: { link: { type: "record", recordId } } },
            },
          ],
        },
      ],
    });
    expect(reply.statusCode, reply.body).toBe(200);
    expect(reply.body).not.toMatch(/hush/i);
    return /\/site\/images\/[\w-]+\/[\w-]+/.exec(reply.body)?.[0];
  };

  it("opens for the exhibit's editor by the site's address, and by no record's", async () => {
    const lamp = await h.picture(h.w.a1, "A public lamp");
    expect(await drawn(lamp.id)).toBe(`/site/images/${lamp.id}/${lamp.file}`);
    const picture = await get(at(lamp.id));
    expect([picture.statusCode, picture.headers["content-type"]]).toEqual([
      200,
      expect.stringMatching(/^image\//),
    ]);
    // The address the canvas asked for before, which showed a broken picture.
    expect((await get(`/api/records/${lamp.id}/files/${lamp.file}/thumbnail`)).statusCode).toBe(
      403,
    );
    // Withdrawn, it is as one that was never there, at once.
    await withdraw(lamp.id);
    expect(await drawn(lamp.id)).toBeUndefined();
    expect((await get(at(lamp.id))).statusCode).toBe(404);
  });

  it("never opens for a record that isn't public, or that is another site's", async () => {
    const draft = await h.picture(h.w.a1, "Hush draft", false);
    const held = await h.picture(h.w.a1, "Hush under a protocol");
    const [protocol] = ok(
      await h.w.service.saveCulturalProtocol(as(h.w.root), h.w.a1, null, {
        name: "Invented and closed",
        access: "group",
      }),
    );
    ok(
      await h.w.service.setRecordProtocol(as(h.w.root), held.id as never, {
        protocolId: protocol?.id ?? "",
      }),
    );
    const none = await get(at(randomUUID()));
    expect(none.statusCode).toBe(404);
    for (const id of [draft.id, held.id, kettle.id, hushKettle.id, hushBox, bell]) {
      const refused = await get(at(id));
      expect([id, refused.statusCode, refused.body]).toEqual([id, 404, none.body]);
    }
    // Nor through the other site's address, nor for anyone not given an exhibit.
    expect((await get(at(kettle.id, h.w.a2))).statusCode).toBe(404);
    const lamp = await h.picture(h.w.a1, "A second public lamp");
    for (const user of [h.w.reader, h.w.cataloger, h.w.other]) {
      expect((await get(at(lamp.id), user)).statusCode).toBe(404);
    }
    expect((await get(at(lamp.id))).statusCode).toBe(200);
  });
});

describe("the site's own pictures on the canvas (S-1311)", () => {
  const at = (image: string, site: SiteId = h.w.a1) => `/api/sites/${site}/shown-images/${image}`;
  const add = async (site: SiteId, bytes: Uint8Array) => {
    const added = await h.staff(
      h.w.root,
      "POST",
      `/api/sites/${site}/media?description=${encodeURIComponent("An invented banner")}`,
      bytes,
      { "content-type": "application/octet-stream" },
    );
    expect(added.statusCode, added.body).toBe(201);
    return added.json<{ media: { id: string } }>().media.id;
  };

  it("open for the exhibit's editor, who still can't manage the site's", async () => {
    const banner = await add(h.w.a1, pngOf(120, 30, new Uint8Array([91])));
    const picture = await get(at(banner));
    expect([picture.statusCode, picture.headers["content-type"]]).toEqual([200, "image/png"]);
    // The addresses the canvas asked for before, which showed broken pictures.
    expect((await get(`/api/sites/${h.w.a1}/media/${banner}/content`)).statusCode).toBe(403);
    expect((await get(`/api/sites/${h.w.a1}/media`)).statusCode).toBe(403);
    expect((await get(at("logo"))).statusCode).toBe(404);
    const set = await h.staff(
      h.w.root,
      "POST",
      `/api/sites/${h.w.a1}/logo?description=${encodeURIComponent("An invented logo")}`,
      pngOf(60, 60, new Uint8Array([92])),
      { "content-type": "application/octet-stream" },
    );
    expect(set.statusCode, set.body).toBeLessThan(300);
    expect((await get(at("logo"))).statusCode).toBe(200);
  });

  it("are never another site's, nor anyone's not given an exhibit", async () => {
    const theirs = await add(h.w.a2, pngOf(40, 40, new Uint8Array([93])));
    for (const image of [theirs, randomUUID(), "logo.png"]) {
      expect([image, (await get(at(image))).statusCode]).toEqual([image, 404]);
    }
    expect((await get(at(theirs, h.w.a2))).statusCode).toBe(404);
    const ours = await add(h.w.a1, pngOf(50, 50, new Uint8Array([94])));
    for (const user of [h.w.reader, h.w.cataloger, h.w.other]) {
      expect((await get(at(ours), user)).statusCode).toBe(404);
    }
  });
});

describe("copying the exhibit's pages", () => {
  const copy = (kind: "pages" | "exhibits", id: string, body: object = {}, site = h.w.a1) =>
    h.staff(editor, "POST", `/api/sites/${site}/${kind}/${id}/copy`, body);

  it("puts a draft of the page in the exhibit, theirs to change", async () => {
    // Its words name an item that has gone since: a site manager put it there.
    const made = await copy("pages", mine.room.id, { title: "Second room" });
    expect([made.statusCode, made.json()]).toMatchObject([
      201,
      {
        copy: {
          title: "Second room",
          address: "/exhibits/harbour-lights/room-copy",
          exhibitId: mine.id,
          pages: 1,
        },
      },
    ]);
    const { copy: page } = made.json<{ copy: { id: string } }>();
    expect((await exhibitOf(mine.id)).exhibit.pageIds).toEqual([mine.room.id, page.id]);
    const read = ok(await h.w.service.readSitePage(as(editor), h.w.a1, page.id));
    expect(read.document).toMatchObject({ draft: true, title: "Second room" });
    ok(
      await h.w.service.saveSitePageChanges(as(editor), h.w.a1, {
        pages: [{ ...(read.document as object), title: "The second room" }],
        versions: { [page.id]: read.version },
      }),
    );
    // Visitors see nothing of it.
    expect((await h.get("a1", "/exhibits/harbour-lights/room-copy")).statusCode).toBe(404);
  });

  it("copies the main page as one more page of it, telling nothing of what else is there", async () => {
    // A page with the address a copy beside the exhibit would have had.
    const hush = h.page("/exhibits/harbour-lights-copy", "Hush copy");
    ok(
      await h.w.service.saveSitePageChanges(as(h.w.root), h.w.a1, {
        pages: [hush],
        versions: { [hush.id]: 0 },
      }),
    );
    const made = await copy("pages", mine.main.id);
    expect(made.json()).toMatchObject({
      copy: { address: "/exhibits/harbour-lights/harbour-lights-copy", exhibitId: mine.id },
    });
    const { exhibit } = await exhibitOf(mine.id);
    expect(exhibit.coverPageId).toBe(mine.main.id);
    expect(exhibit.pageIds).toContain(made.json<{ copy: { id: string } }>().copy.id);
  });

  it("copies no other page and no exhibit, theirs included", async () => {
    const before = await everything();
    const none = await copy("pages", randomUUID());
    expect(none.statusCode).toBe(404);
    for (const id of [
      theirs.room.id,
      theirs.main.id,
      sitePage.id,
      mine.id,
      theirs.id,
      away.room.id,
    ]) {
      const refused = await copy("pages", id);
      expect([id, refused.statusCode, refused.body]).toEqual([id, 404, none.body]);
    }
    for (const id of [mine.id, theirs.id, randomUUID()]) {
      const refused = await copy("exhibits", id);
      expect([id, refused.statusCode]).toEqual([id, 403]);
      expect(refused.body).not.toMatch(/hush/i);
      expect(await h.w.service.copySiteExhibit(as(editor), h.w.a1, id)).toMatchObject({
        ok: false,
        issues: [{ code: "not_permitted" }],
      });
    }
    for (const id of [away.room.id, mine.room.id])
      expect((await copy("pages", id, {}, h.w.a2)).statusCode).toBe(404);
    // The connector's tool is held to the same.
    const tool = ASSISTANT_TOOLS.find((t) => t.name === "copy_site_page");
    for (const input of [
      { pageId: theirs.room.id },
      { pageId: sitePage.id },
      { exhibitId: mine.id },
      { exhibitId: theirs.id },
    ]) {
      const said = await tool?.run(h.w.service, as(editor), { siteId: h.w.a1, ...input }, {});
      expect(said).toMatchObject({ ok: false });
      expect(JSON.stringify(said)).not.toMatch(/hush/i);
    }
    // A title is no way to name a record that isn't public.
    expect((await copy("pages", mine.room.id, { title: hushKettle.id })).statusCode).toBe(422);
    expect(await everything()).toBe(before);
  });

  it("ends, as the rest does, once the exhibit is taken back", async () => {
    const taken = await h.staff(
      h.w.root,
      "DELETE",
      `/api/sites/${h.w.a1}/exhibits/${mine.id}/editors/${editor}`,
    );
    expect(taken.statusCode).toBe(200);
    const s = `/api/sites/${h.w.a1}`;
    for (const url of [
      `${s}/exhibits/${mine.id}/gone-items`,
      `${s}/other-sites?q=kettle`,
      `${s}/other-sites/${kettle.id}`,
      `${s}/other-sites/${kettle.id}/picture`,
    ])
      expect([403, 404]).toContain((await get(url)).statusCode);
    expect([403, 404]).toContain((await copy("pages", mine.room.id)).statusCode);
    expect(await h.w.service.listNotifications(as(editor))).not.toMatchObject({
      value: { notifications: [{ kind: "exhibit_items_gone" }] },
    });
  });
});
