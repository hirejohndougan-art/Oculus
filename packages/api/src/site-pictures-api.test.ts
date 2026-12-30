// The media browser over the staff API (S-2810, migration 1430): folders,
// the archive's pictures kept beside the site's own, where each picture is
// used, and one put in another's place wherever it is used; only for those
// who manage the site, and never naming a record someone may not view. Every
// name is invented; what must never be seen says "Hush".
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "@oculus/db";
import type { UserId } from "@oculus/core";
import { pngOf } from "../../service/src/images.fixtures.js";
import { makeExhibitHosts, type ExhibitHosts } from "./exhibit-hosts.fixtures.js";

let h: ExhibitHosts;
let family: string;
let depot: string;
let n = 0;

interface Media {
  readonly id: string;
  readonly version: number;
  readonly folderId: string | null;
  readonly width: number;
}
interface Pictures {
  readonly folders: { id: string; name: string }[];
  readonly archive: { recordId: string; title: string; folderId: string | null; kept: boolean }[];
  readonly uses: Record<string, { kind: string; name?: string; live: boolean; exhibit?: object }[]>;
}
const at = (rest: string, site: string = h.w.a1) => `/api/sites/${site}/${rest}`;
const call = (
  method: "GET" | "POST" | "PUT" | "DELETE",
  rest: string,
  body?: unknown,
  user: UserId = h.w.root,
) => h.staff(user, method, at(rest), body);
const all = async (user?: UserId) => {
  const reply = await call("GET", "pictures", undefined, user);
  expect(reply.statusCode, reply.body).toBe(200);
  return reply.json<Pictures>();
};
const png = () => pngOf(100 + ++n, 50, new Uint8Array([n]));
const upload = async (description: string): Promise<Media> => {
  const sent = await h.staff(
    h.w.root,
    "POST",
    at(`media?description=${encodeURIComponent(description)}`),
    png(),
    { "content-type": "application/octet-stream" },
  );
  expect(sent.statusCode, sent.body).toBe(201);
  return sent.json<{ media: Media }>().media;
};
const media = async (id: string) =>
  (await call("GET", "media")).json<{ media: Media[] }>().media.find((m) => m.id === id);
const codes = (reply: { json: () => unknown }) =>
  (reply.json() as { issues?: { code: string }[] }).issues?.map((i) => i.code);
const folder = async (name: string) => {
  const made = await call("POST", "picture-folders", { name });
  expect(made.statusCode, made.body).toBe(201);
  return made.json<{ id: string; name: string }>();
};

beforeAll(async () => {
  h = await makeExhibitHosts();
  family = (await h.picture(h.w.a1, "An invented family")).id;
  depot = (await h.picture(h.w.a1, "An invented depot")).id;
}, 180_000);
afterAll(() => h.close());

describe("folders (S-2810)", () => {
  it("are made, renamed and taken away, with what is in them left in none", async () => {
    const headers = await folder("  Headers ");
    expect(headers.name).toBe("Headers");
    expect(codes(await call("POST", "picture-folders", { name: "headers" }))).toEqual([
      "name_taken",
    ]);
    for (const name of ["", " ", "x".repeat(61), 5, "a\u0007b"])
      expect(codes(await call("POST", "picture-folders", { name }))).toEqual(["invalid_name"]);
    const news = await folder("News");
    expect(codes(await call("PUT", `picture-folders/${news.id}`, { name: "HEADERS" }))).toEqual([
      "name_taken",
    ]);
    expect((await call("PUT", `picture-folders/${news.id}`, { name: "news" })).json()).toEqual({
      id: news.id,
      name: "news",
    });
    const lamp = await upload("A lamp");
    expect(lamp.folderId).toBeNull();
    expect((await call("PUT", `media/${lamp.id}/folder`, { folderId: news.id })).statusCode).toBe(
      200,
    );
    await call("PUT", `pictures/archive/${depot}`, { folderId: news.id });
    expect((await media(lamp.id))?.folderId).toBe(news.id);
    expect((await call("DELETE", `picture-folders/${news.id}`)).statusCode).toBe(200);
    expect((await media(lamp.id))?.folderId).toBeNull();
    const now = await all();
    expect(now.folders).toEqual([headers]);
    expect(now.archive).toEqual([
      { recordId: depot, title: "An invented depot", folderId: null, kept: true },
    ]);
    expect((await call("DELETE", `picture-folders/${news.id}`)).statusCode).toBe(422);
    expect(codes(await call("PUT", `media/${lamp.id}/folder`, { folderId: news.id }))).toEqual([
      "unknown_folder",
    ]);
    expect((await call("DELETE", `pictures/archive/${depot}`)).statusCode).toBe(200);
  });

  it("are the site's alone, and only for those who manage it", async () => {
    const mine = await folder("Exhibits");
    const lamp = await upload("Another lamp");
    const other = await h.staff(h.w.root, "PUT", at(`picture-folders/${mine.id}`, h.w.a2), {
      name: "Taken",
    });
    expect(codes(other)).toEqual(["unknown_folder"]);
    for (const [method, rest, body] of [
      ["GET", "pictures", undefined],
      ["POST", "picture-folders", { name: "Mine" }],
      ["PUT", `picture-folders/${mine.id}`, { name: "Mine" }],
      ["DELETE", `picture-folders/${mine.id}`, undefined],
      ["PUT", `media/${lamp.id}/folder`, { folderId: mine.id }],
      ["PUT", `pictures/archive/${family}`, { folderId: null }],
      ["DELETE", `pictures/archive/${family}`, undefined],
    ] as const)
      expect([rest, (await call(method, rest, body, h.w.cataloger)).statusCode]).toEqual([
        rest,
        404,
      ]);
    expect((await all()).folders.map((f) => f.name)).toContain("Exhibits");
  });
});

describe("where a picture is used (S-2810)", () => {
  it("is named for the site's own and the archive's, live or drafted, wherever it is", async () => {
    const lamp = await upload("A lamp on a page");
    const unused = await upload("A lamp nobody uses");
    const image = (id: string, picture: object) => ({
      ...{ id, elType: "widget", widgetType: "image", settings: { image: picture } },
    });
    const page = {
      ...h.page("/exhibits/farms/fields", "Farms page"),
      blueprint: {
        v: 1,
        elements: [
          {
            ...{ id: "s1", elType: "container", settings: {} },
            elements: [
              image("i1", { mediaId: lamp.id, alt: "A lamp" }),
              image("i2", { recordId: family, alt: "A family" }),
              // A link to a record is no picture of it.
              {
                ...{ id: "h1", elType: "widget", widgetType: "heading" },
                settings: {
                  title: "The depot",
                  link: { link: { type: "record", recordId: depot } },
                },
              },
            ],
          },
        ],
      },
    };
    await h.exhibit(h.w.a1, "Farms", [h.page("/exhibits/farms", "Farms start"), page]);
    await h.exhibit(
      h.w.a1,
      "Drafted",
      [
        h.page("/exhibits/drafted", "Drafted start", [
          { type: "media", mediaId: lamp.id, description: "A lamp" },
        ]),
        h.page("/exhibits/drafted/next", "Drafted next"),
      ],
      { publish: false },
    );
    const { archive, uses } = await all();
    expect(archive).toEqual([
      { recordId: family, title: "An invented family", folderId: null, kept: false },
    ]);
    expect(uses[family]).toMatchObject([
      { kind: "page", name: "Farms page", live: true, exhibit: { name: "Farms" } },
    ]);
    expect(uses[lamp.id]?.map((u) => [u.name, u.live]).sort()).toEqual([
      ["Drafted start", false],
      ["Farms page", true],
    ]);
    expect(uses[unused.id]).toBeUndefined();
  });

  it("counts the site's own settings and its people", async () => {
    const face = await upload("A face");
    await h.w.db.execute(sql`
      INSERT INTO public.site_search_settings (organization_id, site_id, document, version, changed_by)
      VALUES (${h.w.a}::uuid, ${h.w.a1}::uuid,
        ${JSON.stringify({ icon: { mediaId: face.id } })}::jsonb, 1, ${h.w.root}::uuid)`);
    expect((await all()).uses[face.id]).toEqual([{ kind: "search", live: true }]);
    await h.w.db.execute(
      sql`DELETE FROM public.site_search_settings WHERE site_id = ${h.w.a1}::uuid`,
    );
    // A news post's picture (S-2850): live from its day, and not while it waits.
    const post = (title: string, dated: string, state: string) =>
      h.w.db.execute(sql`
        INSERT INTO public.site_news_posts
          (organization_id, site_id, id, slug, dated, state, document, version, changed_by)
        VALUES (${h.w.a}::uuid, ${h.w.a1}::uuid, ${randomUUID()}::uuid, ${title}, ${dated}::date,
          ${state}, ${JSON.stringify({ title, mediaId: face.id })}::jsonb, 1, ${h.w.root}::uuid)`);
    await post("a-shown", "2020-01-02", "published");
    await post("b-waits", "2199-01-02", "published");
    await post("c-draft", "2020-01-02", "draft");
    expect((await all()).uses[face.id]).toEqual([
      { kind: "news", name: "a-shown", live: true },
      { kind: "news", name: "b-waits", live: false },
      { kind: "news", name: "c-draft", live: false },
    ]);
    await h.w.db.execute(sql`DELETE FROM public.site_news_posts WHERE site_id = ${h.w.a1}::uuid`);
    // Its day begins where the organization is, as the site has it, not where the server is (S-2048).
    const zone = (name: string) =>
      h.w.db.execute(
        sql`UPDATE public.organizations SET time_zone = ${name} WHERE id = ${h.w.a}::uuid`,
      );
    const [org] = await h.w.db.rows<{ was: string }>(
      sql`SELECT time_zone AS was FROM public.organizations WHERE id = ${h.w.a}::uuid`,
    );
    for (const there of ["Pacific/Pago_Pago", "Pacific/Kiritimati"]) {
      await zone(there);
      const [day] = await h.w.db.rows<{ today: string; next: string }>(sql`
        SELECT (now() AT TIME ZONE ${there})::date::text AS today,
          ((now() AT TIME ZONE ${there})::date + 1)::text AS next`);
      await post("d-today", day?.today ?? "", "published");
      await post("e-tomorrow", day?.next ?? "", "published");
      expect((await all()).uses[face.id]).toEqual([
        { kind: "news", name: "d-today", live: true },
        { kind: "news", name: "e-tomorrow", live: false },
      ]);
      await h.w.db.execute(sql`DELETE FROM public.site_news_posts WHERE site_id = ${h.w.a1}::uuid`);
    }
    await zone(org?.was ?? "UTC");
  });
});

describe("the archive's pictures (S-2810)", () => {
  it("are kept by their record alone, and go when it does", async () => {
    const hush = (await h.picture(h.w.a1, "Hush berries", false)).id;
    const headers = (await all()).folders[0];
    expect(
      (await call("PUT", `pictures/archive/${hush}`, { folderId: headers?.id })).statusCode,
    ).toBe(200);
    expect((await all()).archive[0]).toEqual({
      ...{ recordId: hush, title: "Hush berries", folderId: headers?.id, kept: true },
    });
    // Keeping it shows nobody anything: its record is still a draft.
    expect((await h.get("a1", `/records/${hush}`)).statusCode).toBe(404);
    const record = `/api/records/${hush}`;
    const asked = await h.staff(h.w.root, "GET", `${record}/deletion`);
    const { seen } = asked.json<{ seen: unknown }>();
    const version = (await h.staff(h.w.root, "GET", record)).json<{ version: number }>().version;
    const gone = await h.staff(
      h.w.root,
      "DELETE",
      record,
      { files: "delete", seen },
      { "if-match": `"v${String(version)}"` },
    );
    expect(gone.statusCode, gone.body).toBe(200);
    expect((await all()).archive.map((a) => a.recordId)).not.toContain(hush);
  });

  it("are refused for a record there isn't, or isn't theirs to see", async () => {
    for (const id of ["nothing", "7b0e1a52-6a3a-4f0f-9a37-0f4f2f0c9a11"])
      expect((await call("PUT", `pictures/archive/${id}`, { folderId: null })).statusCode).toBe(
        404,
      );
  });
});

describe("one picture in another's place (S-2810)", () => {
  const replace = (id: string, body: Buffer, version: number, user: UserId = h.w.root) =>
    h.staff(user, "POST", at(`media/${id}/replace`), body, {
      "content-type": "application/octet-stream",
      "if-match": `"v${String(version)}"`,
    });

  it("keeps its ID, words and folder, and is what visitors get everywhere at once", async () => {
    const lamp = await upload("A lamp to replace");
    const bytes = png();
    const page = h.page("/lamp", "The lamp", [
      { type: "media", mediaId: lamp.id, description: "A lamp" },
    ]);
    await h.pages(h.w.a1, [page]);
    const done = await replace(lamp.id, bytes, lamp.version);
    expect(done.statusCode, done.body).toBe(200);
    expect(done.json<{ media: Media }>().media).toMatchObject({
      id: lamp.id,
      version: 2,
      description: "A lamp to replace",
      width: 100 + n,
    });
    expect((await h.get("a1", `/site/media/${lamp.id}`)).rawPayload).toEqual(bytes);
    expect((await h.get("a1", "/lamp")).body).toContain(`/site/media/${lamp.id}?v=2`);
    // The copy it had is let go, and the new one is kept from the purge.
    const events = await h.w.db.rows<{ kind: string }>(sql`
      SELECT kind FROM public.site_media_events WHERE media_id = ${lamp.id}::uuid
      ORDER BY occurred_at, id`);
    expect(events.map((e) => e.kind)).toEqual([
      ...["placing", "attached", "placing", "attached", "removed"],
    ]);
  });

  it("is refused from an old version, for what isn't a picture, and for who may not", async () => {
    const lamp = await upload("A lamp to keep");
    expect((await replace(lamp.id, png(), 9)).statusCode).toBe(412);
    expect(codes(await replace(lamp.id, Buffer.from("<svg/>"), 1))).toEqual(["not_a_media_image"]);
    expect((await replace(lamp.id, png(), 1, h.w.cataloger)).statusCode).toBe(404);
    expect((await replace("7b0e1a52-6a3a-4f0f-9a37-0f4f2f0c9a11", png(), 1)).statusCode).toBe(404);
    expect(await media(lamp.id)).toMatchObject({ version: 1 });
  });
});
