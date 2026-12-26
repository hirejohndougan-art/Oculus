// Items from the organization's other sites in an exhibit (T-207j, D-1070):
// one public on its own site shows in an exhibit of another, saying where it
// is from and linking to its page there; one that isn't public there now, by
// that site's own rules, is left out and never named, whatever names it, and
// so is every one on a page that isn't in a published exhibit. The page
// builder offers only what is public there. Everything is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkPublicReaderConnection, writePublicSearchDocuments } from "@oculus/db";
import { HOSTS, makeExhibitHosts, type ExhibitHosts } from "./exhibit-hosts.fixtures.js";
import { actorOf, makeAs, makeObject, ok, publishAs } from "./staff-api.fixtures.js";

let h: ExhibitHosts;
beforeAll(async () => {
  h = await makeExhibitHosts();
}, 120_000);
afterAll(() => h.close());

const featured = (recordId: string, description = "An invented picture") => ({
  type: "featured",
  recordId,
  description,
});
const link = (recordId: string, label: string) => ({
  type: "links",
  items: [{ label, link: { type: "record", recordId } }],
});
const root = () => ({ organizationId: h.w.a, actor: actorOf(h.w.root) });
const withdraw = async (id: string) => {
  const { version } = ok(await h.w.service.readRecord(root(), id as never));
  ok(await h.w.service.withdraw(root(), id as never, { expectedVersion: version }));
};
/** Markup on one line: where a tag wraps means nothing. */
const flat = (markup: string) => markup.replaceAll(/\s+/g, " ").replaceAll(/ (?=>)/g, "");
const body = async (host: "a1" | "a2" | "b1", url: string) => flat((await h.get(host, url)).body);

describe("an exhibit's items from the organization's other sites (T-207j)", () => {
  it("shows one public there, with its site's name and a link to its page there", async () => {
    expect(await checkPublicReaderConnection(h.reader)).toEqual([]);
    const { w } = h;
    const theirs = await h.picture(w.a2, "An invented library lamp");
    const ours = await h.picture(w.a1, "An invented archive lamp");
    const cover = h.page("/exhibits/lamps", "Lamps", [
      featured(theirs.id),
      featured(ours.id),
      { type: "image", recordId: theirs.id, description: "A lamp close up" },
      {
        type: "postcard",
        recordId: theirs.id,
        description: "Its card",
        message: "Wish you were here",
      },
      { type: "filmstrip", frames: [{ recordId: theirs.id }, { recordId: ours.id }] },
      link(theirs.id, "Read about the library's lamp"),
    ]);
    const second = h.page("/exhibits/lamps/more", "More lamps", [featured(ours.id)]);
    await h.exhibit(w.a1, "Lamps", [cover, second]);

    const reply = await h.get("a1", "/exhibits/lamps");
    expect(reply.statusCode).toBe(200);
    const page = { body: flat(reply.body) };
    const there = `${HOSTS.a2}/records/${theirs.id}`;
    const here = `/site/images/${theirs.id}/${theirs.file}`;
    expect(page.body).toContain(`<a href="${there}">An invented library lamp</a>`);
    expect(page.body).toContain(`<a href="${there}">Read about the library&#39;s lamp</a>`);
    expect(page.body).not.toContain(`href="/records/${theirs.id}"`);
    expect(page.body).toContain(`src="${here}?from=${w.a2}" alt="A lamp close up"`);
    expect(page.body).toContain(`src="${here}?size=card&amp;from=${w.a2}"`);
    // Beside each card, and in the list at the end.
    const site = ok(await w.service.listMySites(root())).find((s) => s.siteId === w.a2)?.siteName;
    expect(site).toBeTruthy();
    expect(page.body.split(`<span class="from-site muted">From ${site ?? ""}</span>`)).toHaveLength(
      5,
    );
    expect(page.body).toContain("<h2>From our other sites</h2>");
    // The site's own item is as it always was.
    expect(page.body).toContain(`<a href="/records/${ours.id}">An invented archive lamp</a>`);
    expect(page.body).toContain(`src="/site/images/${ours.id}/${ours.file}"`);
    // A page of the exhibit with none has no such list.
    expect(await body("a1", "/exhibits/lamps/more")).not.toContain("our other sites");

    // This host serves its picture, and nothing else of it.
    const picture = await h.get("a1", `${here}?from=${w.a2}`, "image/*");
    expect(picture.statusCode).toBe(200);
    expect(picture.headers["content-type"]).toBe("image/png");
    expect((await h.get("a1", `/records/${theirs.id}`)).statusCode).toBe(404);
    expect(
      (await h.get("a1", `/records/${theirs.id}/files/${theirs.file}`, "image/*")).statusCode,
    ).toBe(404);
    expect(await body("a1", "/sitemap.xml")).not.toContain(theirs.id);

    // Withdrawn there, it is gone from here at the next visit.
    await withdraw(theirs.id);
    const after = await body("a1", "/exhibits/lamps");
    expect(after).not.toMatch(/library lamp|library&#39;s lamp|other sites|wish you were/i);
    expect(after).not.toContain(theirs.id);
    expect((await h.get("a1", here, "image/*")).statusCode).toBe(404);
    expect(after).toContain("An invented archive lamp");
  });

  it("draws it on a page made in the page builder, its background pictures too", async () => {
    const { w } = h;
    const theirs = await h.picture(w.a2, "An invented library quilt");
    const never = await h.picture(w.a2, "An invented secret quilt", false);
    const widget = (id: string, widgetType: string, settings: object) => ({
      id,
      elType: "widget",
      widgetType,
      settings,
    });
    const record = (recordId: string) => ({ link: { type: "record", recordId } });
    const box = (recordId: string, id: string, elements: object[]) => ({
      id,
      elType: "container",
      settings: { background: { type: "classic", image: { recordId, alt: "" } } },
      elements,
    });
    const cover = {
      ...h.page("/exhibits/quilts", "Quilts"),
      blueprint: {
        v: 1,
        elements: [
          box(theirs.id, "box1", [
            widget("w1", "image", { image: { recordId: theirs.id, alt: "A quilt" } }),
            widget("w2", "featured-record", { record: record(theirs.id) }),
            widget("w3", "featured-record", { record: record(never.id) }),
            widget("w4", "heading", { title: "The quilt there", link: record(theirs.id) }),
          ]),
          box(never.id, "box2", [
            widget("w5", "image", { image: { recordId: never.id, alt: "Nobody sees this" } }),
          ]),
        ],
      },
    };
    await h.exhibit(w.a1, "Quilts", [cover, h.page("/exhibits/quilts/two", "Second of quilts")]);
    const page = await body("a1", "/exhibits/quilts");
    expect(page).toContain(`src="/site/images/${theirs.id}/${theirs.file}?from=${w.a2}"`);
    expect(page).toContain(`href="${HOSTS.a2}/records/${theirs.id}"`);
    expect(page).toContain("The quilt there");
    const css = /href="(\/site\/pages\/[^"]+\.css[^"]*)"|href="([^"]*-?page[^"]*\.css[^"]*)"/.exec(
      page,
    );
    const sheet = await body("a1", (css?.[1] ?? css?.[2] ?? "").replaceAll("&amp;", "&"));
    expect(sheet).toContain(`/site/images/${theirs.id}/${theirs.file}`);
    for (const said of [page, sheet]) {
      expect(said).not.toContain(never.id);
      expect(said).not.toMatch(/secret quilt|nobody sees/i);
    }
  });

  it("never shows one that isn't public on its own site, or whose site is closed", async () => {
    const { w } = h;
    const draft = await h.picture(w.a2, "A secret unpublished ledger", false);
    const gone = await h.picture(w.a2, "A secret withdrawn ledger");
    await withdraw(gone.id);
    const shown = await h.picture(w.a2, "An invented public ledger");
    const nowhere = randomUUID();
    const cover = h.page("/exhibits/ledgers", "Ledgers", [
      ...[draft.id, gone.id].flatMap((id) => [
        featured(id, "A secret description"),
        { type: "image", recordId: id, description: "A secret description" },
        link(id, "A secret label"),
      ]),
      featured(shown.id),
    ]);
    await h.exhibit(w.a1, "Ledgers", [cover, h.page("/exhibits/ledgers/two", "Second of ledgers")]);
    const page = await body("a1", "/exhibits/ledgers");
    expect(page).toContain("An invented public ledger");
    expect(page).not.toMatch(/secret/i);
    for (const { id, file } of [draft, gone]) {
      expect(page).not.toContain(id);
      expect((await h.get("a1", `/site/images/${id}/${file}`, "image/*")).statusCode).toBe(404);
    }
    expect((await h.get("a1", `/site/images/${nowhere}/${nowhere}`, "image/*")).statusCode).toBe(
      404,
    );
    // The other site closed to visitors: nothing of it is told here either.
    for (const access of ["restricted", "password"] as const) {
      await h.access(w.a2, access);
      const closed = await body("a1", "/exhibits/ledgers");
      expect(closed).not.toContain(shown.id);
      expect(closed).not.toMatch(/public ledger|our other sites/i);
      expect(
        (await h.get("a1", `/site/images/${shown.id}/${shown.file}`, "image/*")).statusCode,
      ).toBe(404);
    }
    await h.access(w.a2, "open");
    expect(await body("a1", "/exhibits/ledgers")).toContain("An invented public ledger");
  });

  it("only in a published exhibit: not on the site's own pages, nor before it is published", async () => {
    const { w } = h;
    const theirs = await h.picture(w.a2, "An invented roaming clock");
    const blocks = [featured(theirs.id), link(theirs.id, "The roaming clock")];
    await h.pages(w.a1, [h.page("/clocks", "Clocks", blocks)]);
    const waiting = h.page("/exhibits/clocks", "Clock exhibit", blocks);
    const id = await h.exhibit(
      w.a1,
      "Clock exhibit",
      [waiting, h.page("/clocks-two", "Second of clocks")],
      {
        publish: false,
      },
    );
    const image = `/site/images/${theirs.id}/${theirs.file}`;
    const own = await body("a1", "/clocks");
    expect(own).toContain("<h1>Clocks</h1>");
    expect(own).not.toMatch(/roaming/);
    expect(own).not.toContain(theirs.id);
    expect((await h.get("a1", image, "image/*")).statusCode).toBe(404);
    // Another organization's host never serves it, named or not.
    expect((await h.get("b1", image, "image/*")).statusCode).toBe(404);
    ok(await w.service.publishSiteExhibit(root(), w.a1, id));
    expect(await body("a1", "/exhibits/clocks")).toContain("An invented roaming clock");
    expect(await body("a1", "/clocks")).not.toContain("roaming");
    expect((await h.get("a1", image, "image/*")).statusCode).toBe(200);
    // Taken down, its picture isn't served here any more.
    ok(await w.service.unpublishSiteExhibit(root(), w.a1, id));
    expect((await h.get("a1", image, "image/*")).statusCode).toBe(404);
  });

  it("refuses another organization's records, and leaves out what can't be drawn from afar", async () => {
    const { w } = h;
    const stranger = await makeAs(w, w.b, w.b1, {
      kind: "digital_asset",
      mediaType: "image/png",
      title: "Another organization's lamp",
      templateKey: "t-asset",
      fields: {},
    });
    const saved = await w.service.saveSitePageChanges(root(), w.a1, {
      pages: [h.page("/strangers", "Strangers", [featured(stranger)])],
      versions: {},
    });
    expect(saved.ok).toBe(false);
    // A contents list needs the unit's parts, which live there: left out, but said where it is.
    const unit = await makeAs(w, w.a, w.a2, {
      kind: "archival_unit",
      level: "collection",
      title: "An invented faraway collection",
      templateKey: "t-unit",
      fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
    });
    ok(
      await w.service.saveDublinCoreMapping(
        root(),
        "t-unit",
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
    await publishAs(w, w.a, unit);
    await h.exhibit(w.a1, "Afar", [
      h.page("/exhibits/afar", "Afar", [{ type: "tree", recordId: unit }]),
      h.page("/exhibits/afar/two", "Second of afar"),
    ]);
    const page = await body("a1", "/exhibits/afar");
    expect(page).not.toContain("page-tree");
    expect(page).toContain(
      `<a href="${HOSTS.a2}/records/${unit}">An invented faraway collection</a>`,
    );
  });
});

describe("what the page builder offers of other sites (T-207j)", () => {
  it("only what is public there, to those who may change this site's design", async () => {
    const { w } = h;
    const kettle = await h.picture(w.a2, "An invented public kettle");
    const secret = await h.picture(w.a2, "An invented secret kettle", false);
    const own = (await makeObject(w, w.a, w.a1, "An invented home kettle")).id;
    await publishAs(w, w.a, own);
    const words = { text: "kettle", types: [], subjects: [], decades: [] };
    await writePublicSearchDocuments(
      w.db,
      w.a,
      w.a2,
      // As if the last pass had seen the secret one public: it is read again before it is offered.
      new Map([kettle.id, secret.id].map((id) => [id, words])),
    );
    const at = `/api/sites/${w.a1}/other-sites`;
    // A1's manager has no part in A2, and needs none for what is public there.
    const found = await h.staff(w.manager, "GET", `${at}?q=kettle`);
    expect(found.json()).toMatchObject({
      items: [{ recordId: kettle.id, title: "An invented public kettle", siteId: w.a2 }],
    });
    expect(found.body).not.toContain("secret");
    expect((await h.staff(w.manager, "GET", `${at}/${kettle.id}`)).json()).toMatchObject({
      item: { recordId: kettle.id, picture: true },
    });
    const picture = await h.staff(w.manager, "GET", `${at}/${kettle.id}/picture`);
    expect([picture.statusCode, picture.headers["content-type"]]).toEqual([200, "image/png"]);
    for (const id of [secret.id, own, randomUUID()]) {
      expect((await h.staff(w.manager, "GET", `${at}/${id}`)).statusCode).toBe(404);
      expect((await h.staff(w.manager, "GET", `${at}/${id}/picture`)).statusCode).toBe(404);
    }
    for (const user of [w.cataloger, w.reader, w.other])
      for (const url of [`${at}?q=kettle`, `${at}/${kettle.id}`, `${at}/${kettle.id}/picture`])
        expect((await h.staff(user, "GET", url)).statusCode).toBe(404);
    expect((await h.staff(w.manager, "GET", at)).statusCode).toBe(400);
    // Closed to visitors, it offers nothing.
    await h.access(w.a2, "restricted");
    expect((await h.staff(w.manager, "GET", `${at}?q=kettle`)).json()).toEqual({ items: [] });
    expect((await h.staff(w.manager, "GET", `${at}/${kettle.id}/picture`)).statusCode).toBe(404);
    await h.access(w.a2, "open");

    // The canvas draws it for an exhibit's page, and for no other.
    const preview = async (inExhibit: boolean) =>
      (
        await h.staff(w.manager, "POST", `/api/sites/${w.a1}/builder-preview`, {
          part: "page",
          inExhibit,
          elements: [
            {
              id: "own",
              elType: "container",
              settings: {},
              elements: [kettle.id, secret.id].map((recordId, n) => ({
                id: `own${String(n)}`,
                elType: "widget",
                widgetType: "featured-record",
                settings: { record: { link: { type: "record", recordId } } },
              })),
            },
          ],
        })
      ).body;
    expect(await preview(true)).toContain("An invented public kettle");
    expect(await preview(true)).not.toContain("secret");
    expect(await preview(false)).not.toContain("kettle");
  });
});
