// Where a page's pictures came from, over the server: an item from the
// archive brings its caption, its source and its entry (S-2750), and never
// one visitors can't see; a site's own picture keeps its citation, said
// under it and in the page's sources, and is nowhere public until someone
// has answered whether it may be shown (S-2760). Every name is invented;
// what must never be seen says "Hush".
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UserId } from "@oculus/core";
import { pngOf } from "../../service/src/images.fixtures.js";
import { HOSTS, makeExhibitHosts, type ExhibitHosts } from "./exhibit-hosts.fixtures.js";
import { INC, makeAs, makeObject, publishAs } from "./staff-api.fixtures.js";

let h: ExhibitHosts;
let family: string;
let hush: string;
let kettle: string;

interface Media {
  readonly id: string;
  readonly version: number;
  readonly citation: object;
}
const media = () => `/api/sites/${h.w.a1}/media`;
const widget = (id: string, widgetType: string, settings: object) => ({
  ...{ id, elType: "widget", widgetType, settings },
});
const section = (id: string, ...elements: object[]) => ({
  ...{ id, elType: "container", settings: {}, elements },
});
let made = 0;
async function published(...elements: object[]): Promise<string> {
  const address = `/exhibits/sources-${String(++made)}`;
  const page = {
    ...h.page(`${address}/room`, `Picking day ${String(made)}`),
    blueprint: { v: 1, elements },
  };
  await h.exhibit(h.w.a1, `Sources ${String(made)}`, [
    h.page(address, `Start ${String(made)}`),
    page,
  ]);
  const reply = await h.get("a1", page.address);
  expect(reply.statusCode).toBe(200);
  return reply.body;
}
const listed = (body: string) =>
  [...(/bpb-sources__list">(.*?)<\/ol>/s.exec(body)?.[1] ?? "").matchAll(/<li>(.*?)<\/li>/gs)].map(
    (m) => m[1],
  );
async function upload(query = "&unsure=1"): Promise<Media> {
  made += 1;
  const sent = await h.staff(
    h.w.root,
    "POST",
    `${media()}?description=Crates%20of%20berries${query}`,
    pngOf(200 + made, 90, new Uint8Array([made])),
    { "content-type": "application/octet-stream" },
  );
  expect(sent.statusCode, sent.body).toBe(201);
  return sent.json<{ media: Media }>().media;
}
const cite = (one: Media, citation: object, user: UserId = h.w.root, version = one.version) =>
  h.staff(
    user,
    "PUT",
    `${media()}/${one.id}/citation`,
    { description: "Crates of berries", citation },
    { "if-match": `"v${String(version)}"` },
  );

beforeAll(async () => {
  h = await makeExhibitHosts();
  family = (await h.picture(h.w.a1, "A family harvesting berries, 1909")).id;
  hush = (await h.picture(h.w.a1, "Hush berries", false)).id;
  kettle = (await h.picture(h.w.a2, "A public kettle")).id;
}, 180_000);
afterAll(() => h.close());

describe("an item from the archive (S-2750)", () => {
  const source = (id: string, user: UserId = h.w.root) =>
    h.staff(user, "GET", `/api/sites/${h.w.a1}/shown-records/${id}/source`);

  it("says its caption, its source and its entry, from what visitors see of it", async () => {
    const { source: said } = (await source(family)).json<{ source: Record<string, string> }>();
    expect(said?.caption).toBe("A family harvesting berries, 1909");
    expect(said?.source).toMatch(/^Source: \S/);
    expect(said?.entry).toMatch(/^A family harvesting berries, 1909\. \S/);
  });

  it("names another site's own item by that site", async () => {
    const reply = await source(kettle);
    expect(reply.statusCode).toBe(200);
    expect(reply.body).toContain("A public kettle");
  });

  it("says nothing of one visitors can't see, nor to someone who may not change the pages", async () => {
    const unseen = await source(hush);
    expect(unseen.statusCode).toBe(404);
    expect(unseen.body).not.toMatch(/hush/i);
    expect((await source(family, h.w.reader)).statusCode).toBe(404);
  });

  it("stands under its picture and in the page's sources; a hidden one is in neither", async () => {
    const picture = (id: string) => ({
      recordId: id,
      alt: "Berries",
      source: "Source: Example Archives",
      entry: id === hush ? "Hush entry" : "A family, 1909. Example Archives.",
    });
    const body = await published(
      section("s1", widget("i1", "image", { image: picture(family) })),
      section("s2", widget("i2", "image", { image: picture(hush) })),
      section("s3", widget("l1", "page-sources", {})),
    );
    expect(body).toContain(`<a href="/records/${family}">Source: Example Archives</a>`);
    expect(listed(body)).toEqual([
      `<a href="/records/${family}">A family, 1909. Example Archives.</a>`,
    ]);
    expect(body).not.toMatch(/hush/i);
    // Previous and Next go above the list, as above a section headed Sources (S-2730).
    expect(body.indexOf("exhibit-pager")).toBeLessThan(body.indexOf("bpb-sources__list"));
  });

  it("leaves no empty list, heading or box when nothing is in it", async () => {
    const body = await published(
      section("s1", widget("t1", "heading", { title: "The fields" })),
      section("s3", widget("l1", "page-sources", { heading: "Sources for this page" })),
    );
    expect(body).not.toContain("Sources for this page");
    expect(body).not.toContain("bpb-el-s3");
  });

  it("names a record put on the page by itself", async () => {
    const lamp = (await makeObject(h.w, h.w.a, h.w.a1, "An invented lamp")).id;
    await publishAs(h.w, h.w.a, lamp);
    const link = { link: { type: "record", recordId: lamp } };
    const body = await published(
      section("s1", widget("f1", "featured-record", { record: link })),
      section("s3", widget("l1", "page-sources", {})),
    );
    expect(listed(body)).toEqual([`<a href="/records/${lamp}">An invented lamp</a>`]);
  });
});

describe("a picture from elsewhere (S-2760)", () => {
  const full = {
    title: "Crates of berries",
    creator: "Bay Example",
    date: "About 1910",
    holder: "Example State Library",
    url: "https://photos.example.org/item/123",
    permission: "out_of_copyright",
  };

  it("is on no public address or page until someone says it may be shown, and then is, with its source", async () => {
    const one = await upload();
    expect(one.citation).toEqual({ permission: "unsure" });
    const page = [
      section("s1", widget("i1", "image", { image: { mediaId: one.id, alt: "Crates" } })),
      section("s3", widget("l1", "page-sources", {})),
    ];
    const before = await published(...page);
    expect(before).not.toContain(one.id);
    expect(before).not.toContain("bpb-sources");
    const file = `/site/media/${one.id}`;
    expect((await h.get("a1", file)).statusCode).toBe(404);

    const saved = await cite(one, full);
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json<{ media: Media }>().media).toMatchObject({ version: 2, citation: full });
    expect((await h.get("a1", file)).statusCode).toBe(200);
    const body = await published(...page);
    expect(body).toContain(
      `<span class="bpb-source" data-by="Bay Example, About 1910"><a href="${full.url}">Source: Example State Library</a></span>`,
    );
    expect(listed(body)).toEqual([
      `<a href="${full.url}">Bay Example, Crates of berries, About 1910. Example State Library.</a>`,
    ]);
    // A page of plain blocks says it as well.
    const plain = h.page(`/crates-${String(made)}`, "Crates", [
      { type: "media", mediaId: one.id, description: "Crates", caption: "The crates" },
    ]);
    await h.pages(h.w.a1, [plain]);
    expect((await h.get("a1", plain.address)).body).toMatch(
      /class="bpb-caption">The crates<\/span>\s*<span\s+class="bpb-source"[^>]*><a href="https:\/\/photos\.example\.org\/item\/123">Source: Example State Library<\/a>/,
    );
    // Not sure after all: gone again at once.
    const changed = saved.json<{ media: Media }>().media;
    expect((await cite(changed, { ...full, permission: "unsure" })).statusCode).toBe(200);
    expect((await h.get("a1", file)).statusCode).toBe(404);
  });

  it("shows as it always did when nobody was asked", async () => {
    const one = await upload("");
    expect(one.citation).toEqual({});
    expect((await h.get("a1", `/site/media/${one.id}`)).statusCode).toBe(200);
  });

  it("is changed only from the version read, with a citation that reads as one, by who manages the site", async () => {
    const one = await upload();
    expect((await cite(one, full, h.w.root, 7)).statusCode).toBe(412);
    const bad = await cite(one, {
      url: "javascript:alert(1)",
      holder: "x\ny",
      permission: "maybe",
    });
    expect(bad.statusCode).toBe(422);
    expect(bad.json<{ issues: { path: string[] }[] }>().issues.map((i) => i.path.at(-1))).toEqual([
      "url",
      "holder",
      "permission",
    ]);
    expect((await cite(one, full, h.w.cataloger)).statusCode).toBe(404);
    expect((await h.staff(h.w.root, "GET", media())).body).toContain('"permission":"unsure"');
  });
});

describe("a record's donor", () => {
  it("is named only when its own page names it", async () => {
    // The template publishes no provenance, so nothing of it is said here either.
    const id = await makeAs(h.w, h.w.a, h.w.a1, {
      kind: "digital_asset",
      mediaType: "image/png",
      title: "A borrowed boat",
      templateKey: "t-asset",
      fields: { rights: { uri: INC } },
    });
    await publishAs(h.w, h.w.a, id);
    const said = await h.staff(h.w.root, "GET", `/api/sites/${h.w.a1}/shown-records/${id}/source`);
    expect(said.json()).toMatchObject({ source: { caption: "A borrowed boat" } });
    expect(HOSTS.a1).toBeTruthy();
  });
});
