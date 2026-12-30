// A site's own media (T-088e1, D-171, migration 0232) over the staff API
// against a fresh migrated database and a throwaway files folder: added with
// a text description (required), listed, shown inline, described again from
// the version read and removed, each logged; only a PNG, JPEG or WebP within
// its limits; only for people who manage that site's settings (another
// site's or organization's, or an image of another site: 404); its copy
// counted in the quota and kept from the purge while an image names it; and
// 0232's content views still holding every kind of file. Every name
// and byte is invented.
import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { organizationFileBytes, sql, type Database, type Queryable } from "@oculus/db";
import { createService, openFileStore, type FileStore } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, serviceErrorLogger, staffApiRoutes } from "./staff-api.js";
import { actorOf, fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { pageOfPicture, metaTags, pageSays } from "./picture-from-web.js";
import { pngOf, webpHeader } from "../../service/src/images.fixtures.js";

const ORIGIN = "http://localhost";

/** The web, as far as these tests have one: each address and what it answers. */
const web: Record<
  string,
  { status?: number; headers: Record<string, string>; body?: string | Buffer }
> = {};

let w: World;
let filesDir: string;
let store: FileStore;
let app: FastifyInstance;
const tokens: Record<string, string> = {};

const PNG = pngOf(1600, 400, new Uint8Array([1]));
const WEBP = webpHeader(800, 300);

function call(
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  as: string,
  options: {
    body?: Buffer | Record<string, unknown>;
    ifMatch?: string;
    ifNoneMatch?: boolean;
  } = {},
) {
  const token = tokens[as] ?? "";
  const headers: Record<string, string> = {
    host: "localhost",
    origin: ORIGIN,
    cookie: `${OCULUS_COOKIES.session}=${token}`,
  };
  if (method !== "GET") headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  if (options.ifMatch !== undefined) headers["if-match"] = options.ifMatch;
  if (options.ifNoneMatch === true) headers["if-none-match"] = "*";
  let payload: string | Buffer | undefined;
  if (Buffer.isBuffer(options.body)) {
    headers["content-type"] = "application/octet-stream";
    payload = options.body;
  } else if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(options.body);
  }
  return app.inject({ method, url, headers, ...(payload === undefined ? {} : { payload }) });
}

const mediaUrl = (site: string) => `/api/sites/${site}/media`;
const upload = (site: string, body: Buffer, description: string | undefined, as = "root") =>
  call(
    "POST",
    `${mediaUrl(site)}${description === undefined ? "" : `?description=${encodeURIComponent(description)}`}`,
    as,
    { body },
  );
interface Media {
  id: string;
  version: number;
  description: string;
}
const listOf = async (site: string, as = "root") =>
  (await call("GET", mediaUrl(site), as)).json<{ media: Media[] }>().media;

async function events(site: string) {
  return w.db.rows<{ kind: string; sha256: string }>(sql`
    SELECT kind, sha256 FROM public.site_media_events WHERE site_id = ${site}::uuid
    ORDER BY occurred_at, id`);
}

beforeAll(async () => {
  w = await makeWorld();
  filesDir = mkdtempSync(join(tmpdir(), "oculus-site-media-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: 8 * 1024 * 1024 });
  expect(await createService(w.db, { files: store }).bindFileStore()).toEqual({ ok: true });
  const service = createService(w.db, {
    onError: serviceErrorLogger(() => undefined),
    files: store,
  });
  app = await buildServer({
    env: { OCULUS_ORIGINS: ORIGIN },
    logger: false,
    routes: staffApiRoutes({
      db: w.db,
      service,
      files: store,
      rateLimits: { write: 10_000, read: 10_000 },
      pictureGet: (url) => {
        const found = web[url.href];
        if (found === undefined) return Promise.reject(new Error("unreachable"));
        const message = Readable.from([found.body ?? ""].map((b) => Buffer.from(b)));
        return Promise.resolve(
          Object.assign(message, {
            statusCode: found.status ?? 200,
            headers: found.headers,
          }) as unknown as IncomingMessage,
        );
      },
    }),
  });
  for (const [name, user, org] of [
    ["root", w.root, w.a],
    ["manager", w.manager, w.a],
    ["cataloger", w.cataloger, w.a],
    ["stranger", w.stranger, w.b],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  }
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(filesDir, { recursive: true, force: true });
});

describe("a site's media", () => {
  it("is added with its description, listed newest first, and shown inline", async () => {
    expect(await listOf(w.a1)).toEqual([]);
    const before = await organizationFileBytes(w.db, w.a);
    const added = await upload(w.a1, PNG, "  A harbour at dawn, for the home page banner  ");
    expect(added.statusCode, added.body).toBe(201);
    const media = added.json<{ media: Record<string, unknown> }>().media;
    expect(media).toMatchObject({
      mediaType: "image/png",
      width: 1600,
      height: 400,
      size: PNG.length,
      description: "A harbour at dawn, for the home page banner",
      version: 1,
      scan: "not_scanned",
    });
    expect((await upload(w.a1, WEBP, "A second banner")).statusCode).toBe(201);
    const list = await listOf(w.a1);
    expect(list.map((m) => m.description)).toEqual([
      "A second banner",
      "A harbour at dawn, for the home page banner",
    ]);
    const shown = await call("GET", `${mediaUrl(w.a1)}/${String(media.id)}/content`, "root");
    expect(shown.statusCode).toBe(200);
    expect(shown.headers["content-type"]).toBe("image/png");
    expect(shown.headers["content-disposition"]).toMatch(/^inline/);
    expect(shown.rawPayload.equals(PNG)).toBe(true);
    // Counted in the organization's quota; kept from the purge while named.
    expect(await organizationFileBytes(w.db, w.a)).toBe(before + PNG.length + WEBP.length);
    const kept = await w.db.rows<{ kept: boolean }>(sql`
      SELECT public.stored_content_kept(${w.a}::uuid,
        (SELECT sha256 FROM public.site_media WHERE id = ${String(media.id)}::uuid)) AS kept`);
    expect(kept).toEqual([{ kept: true }]);
    expect((await events(w.a1)).map((e) => e.kind)).toEqual([
      "placing",
      "attached",
      "placing",
      "attached",
    ]);
  });

  it("refuses an image without a description, or one that isn't a plain image within its limits", async () => {
    for (const [what, body, description, status] of [
      ["no description", PNG, undefined, 422],
      ["a blank description", PNG, "   ", 422],
      ["two lines", PNG, "one\ntwo", 422],
      ["too long a description", PNG, "x".repeat(251), 422],
      ["text", Buffer.from("not an image at all"), "Text", 422],
      ["SVG", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), "Vector", 422],
      ["too wide", pngOf(8001, 10, new Uint8Array([0])), "Wide", 422],
      ["over 5 MB", Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]), "Huge", 413],
    ] as const) {
      const r = await upload(w.a2, body, description);
      expect([what, r.statusCode]).toEqual([what, status]);
    }
    expect(await listOf(w.a2)).toEqual([]);
  });

  it("is only for people who manage the site's settings; others' sites and images answer 404", async () => {
    expect((await upload(w.a1, WEBP, "A1's manager's image", "manager")).statusCode).toBe(201);
    expect((await upload(w.a2, WEBP, "Not theirs", "manager")).statusCode).toBe(404);
    expect((await call("GET", mediaUrl(w.a2), "manager")).statusCode).toBe(404);
    expect((await upload(w.a1, WEBP, "No", "cataloger")).statusCode).toBe(404);
    expect((await call("GET", mediaUrl(w.a1), "cataloger")).statusCode).toBe(404);
    for (const site of [w.b1, "00000000-0000-4000-8000-000000000999", "not-a-site"]) {
      expect([site, (await call("GET", mediaUrl(site), "root")).statusCode]).toEqual([site, 404]);
      expect([site, (await upload(site, PNG, "x")).statusCode]).toEqual([site, 404]);
    }
    expect((await call("GET", mediaUrl(w.a1), "stranger")).statusCode).toBe(404);
    // A1's image asked for through A2 (which root manages): the same 404 as none.
    const [first] = await listOf(w.a1);
    const id = first?.id ?? "";
    expect((await call("GET", `${mediaUrl(w.a2)}/${id}/content`, "root")).statusCode).toBe(404);
    expect((await call("DELETE", `${mediaUrl(w.a2)}/${id}`, "root")).statusCode).toBe(404);
    expect(
      (
        await call("PUT", `${mediaUrl(w.a2)}/${id}/description`, "root", {
          body: { description: "Moved?" },
          ifMatch: '"v1"',
        })
      ).statusCode,
    ).toBe(404);
    for (const bad of ["not-an-id", "00000000-0000-4000-8000-000000000999"]) {
      expect((await call("GET", `${mediaUrl(w.a1)}/${bad}/content`, "root")).statusCode).toBe(404);
    }
  });

  it("can be the site's own icon only when it is a fitting square of the site's own (S-161)", async () => {
    const SQUARE = pngOf(64, 64, new Uint8Array([2]));
    const square = (await upload(w.a1, SQUARE, "The society's emblem, square")).json<{
      media: { id: string };
    }>().media;
    const wide = (await listOf(w.a1)).find((m) => m.description.startsWith("A harbour"));
    const put = (site: string, favicon: unknown, ifMatch?: string, as = "root") =>
      call("PUT", `/api/sites/${site}/search`, as, {
        body: { indexing: "allow", description: "", favicon },
        ...(ifMatch === undefined ? { ifNoneMatch: true } : { ifMatch }),
      });
    // Not square: refused, naming why; not one of this site's images; not an ID at all.
    const notSquare = await put(w.a1, wide?.id);
    expect([notSquare.statusCode, notSquare.body]).toEqual([
      422,
      expect.stringContaining("unfit_favicon"),
    ]);
    expect(notSquare.body).toContain("1600 by 400");
    const unknown = await put(w.a1, "11111111-1111-4111-8111-111111111111");
    expect([unknown.statusCode, unknown.body]).toEqual([
      422,
      expect.stringContaining("unknown_favicon"),
    ]);
    expect((await put(w.a1, "logo.png")).statusCode).toBe(422);
    // Another site's image is the same as none (its ID is never confirmed).
    expect((await put(w.a2, square.id)).body).toContain("unknown_favicon");
    // A square one saves, and is read back.
    const saved = await put(w.a1, square.id);
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json<{ settings: { favicon?: string } }>().settings.favicon).toBe(square.id);
    const read = await call("GET", `/api/sites/${w.a1}/search`, "root");
    expect(read.json<{ settings: { favicon?: string } }>().settings.favicon).toBe(square.id);
    // The public host reads it too, through public_site_search (0564; train-M3-8).
    const [shown] = await w.db.rows<{ settings: { favicon?: string } | null }>(
      sql`SELECT public.public_site_search(${w.a}::uuid, ${w.a1}::uuid) AS settings`,
    );
    expect(shown?.settings?.favicon).toBe(square.id);
    // Someone who can't manage the site's settings can't choose it.
    expect((await put(w.a1, square.id, '"v1"', "cataloger")).statusCode).toBe(404);
    // Nor can a picture that doesn't fit be put in its place, which every page would load (F44).
    const swap = async (body: Buffer) => {
      const now = (await listOf(w.a1)).find((m) => m.id === square.id);
      return call("POST", `${mediaUrl(w.a1)}/${square.id}/replace`, "root", {
        body,
        ifMatch: `"v${String(now?.version)}"`,
      });
    };
    const unfit = await swap(pngOf(1600, 401, new Uint8Array([3])));
    expect(unfit.statusCode, unfit.body).toBe(422);
    expect(unfit.body).toContain("unfit_favicon");
    expect(unfit.body).toContain("1600 by 401");
    expect((await swap(pngOf(128, 128, new Uint8Array([4])))).statusCode).toBe(200);
    // Back to none: the Oculus icon.
    const cleared = await call("PUT", `/api/sites/${w.a1}/search`, "root", {
      body: { indexing: "allow", description: "" },
      ifMatch: '"v1"',
    });
    expect(cleared.statusCode, cleared.body).toBe(200);
    expect(cleared.json<{ settings: { favicon?: string } }>().settings.favicon).toBeUndefined();
  });

  it("is described again from the version read", async () => {
    const [current] = await listOf(w.a1);
    if (current === undefined) throw new Error("no media");
    const url = `${mediaUrl(w.a1)}/${current.id}/description`;
    const ok = await call("PUT", url, "root", {
      body: { description: "The harbour, cropped" },
      ifMatch: `"v${String(current.version)}"`,
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json<{ media: Media }>().media).toMatchObject({
      version: current.version + 1,
      description: "The harbour, cropped",
    });
    const stale = await call("PUT", url, "root", {
      body: { description: "Stale" },
      ifMatch: `"v${String(current.version)}"`,
    });
    expect(stale.statusCode).toBe(412);
    expect(
      (await call("PUT", url, "root", { body: { description: "No If-Match" } })).statusCode,
    ).toBe(428);
  });

  it("is removed, logged, its copy no longer kept once nothing names it", async () => {
    const list = await listOf(w.a1);
    const webps = await w.db.rows<{ id: string; sha256: string }>(sql`
      SELECT id::text AS id, sha256 FROM public.site_media
      WHERE site_id = ${w.a1}::uuid AND media_type = 'image/webp'`);
    for (const { id } of webps) {
      const r = await call("DELETE", `${mediaUrl(w.a1)}/${id}`, "root");
      expect([r.statusCode, r.json()]).toEqual([200, { removed: true }]);
    }
    expect((await listOf(w.a1)).length).toBe(list.length - webps.length);
    expect((await events(w.a1)).at(-1)?.kind).toBe("removed");
    const kept = await w.db.rows<{ kept: boolean }>(sql`
      SELECT public.stored_content_kept(${w.a}::uuid, ${webps[0]?.sha256 ?? ""}) AS kept`);
    expect(kept).toEqual([{ kept: false }]);
    expect(
      (await call("DELETE", `${mediaUrl(w.a1)}/${webps[0]?.id ?? ""}`, "root")).statusCode,
    ).toBe(404);
  });

  it("is guarded by the database: the image never changes in place, and the log is append-only", async () => {
    expect((await upload(w.a2, PNG, "A2's banner")).statusCode).toBe(201);
    await expect(
      w.db.execute(sql`UPDATE public.site_media SET width = 1, version = version + 1
        WHERE site_id = ${w.a2}::uuid`),
    ).rejects.toThrow(/never changes in place/);
    await expect(
      w.db.execute(sql`UPDATE public.site_media SET description = 'Skipped',
        version = version + 2 WHERE site_id = ${w.a2}::uuid`),
    ).rejects.toThrow(/next version/);
    await expect(
      w.db.execute(sql`UPDATE public.site_media SET media_type = 'image/svg+xml'
        WHERE site_id = ${w.a2}::uuid`),
    ).rejects.toThrow();
    await expect(
      w.db.execute(sql`DELETE FROM public.site_media_events WHERE site_id = ${w.a2}::uuid`),
    ).rejects.toThrow();
  });

  it("leaves the file jobs' views holding every kind of file (0232)", async () => {
    const [views] = await w.db.rows<{ contents: string; events: string; kept: string }>(sql`
      SELECT pg_get_viewdef('public.stored_contents'::regclass) AS contents,
        pg_get_viewdef('public.stored_content_events'::regclass) AS events,
        pg_get_functiondef('public.stored_content_kept(uuid, text)'::regprocedure) AS kept`);
    for (const table of [
      "stored_files",
      "accession_files",
      "site_logos",
      "ead_imports",
      "site_media",
    ]) {
      expect([table, views?.contents.includes(table)]).toEqual([table, true]);
      expect([table, views?.kept.includes(table)]).toEqual([table, true]);
    }
    for (const log of [
      "stored_file_events",
      "accession_file_events",
      "site_logo_events",
      "site_media_events",
    ]) {
      expect([log, views?.events.includes(log)]).toEqual([log, true]);
    }
    expect(views?.kept).toContain("infected");
  });
});

describe("many images", () => {
  it("is listed in as many queries however many there are (S-1447)", async () => {
    let queries = 0;
    const told = {
      ...w.db,
      transaction: (work: (tx: Queryable) => Promise<unknown>, ...rest: []) =>
        w.db.transaction(
          (tx) =>
            work({
              ...tx,
              rows: (statement) => {
                queries += 1;
                return tx.rows(statement);
              },
            }),
          ...rest,
        ),
    } as Database;
    const service = createService(told, { files: store });
    const listed = async (): Promise<number> => {
      queries = 0;
      const list = await service.listSiteMedia(
        { organizationId: w.a, actor: actorOf(w.root) },
        w.a2,
      );
      expect(list.ok).toBe(true);
      return queries;
    };
    expect((await upload(w.a2, pngOf(20, 20, new Uint8Array([9])), "One")).statusCode).toBe(201);
    const one = await listed();
    for (let i = 0; i < 4; i += 1) {
      const body = pngOf(30 + i, 20, new Uint8Array([9]));
      expect((await upload(w.a2, body, "More")).statusCode).toBe(201);
    }
    expect(one).toBeGreaterThan(0);
    expect(await listed()).toBe(one);
  });
});

describe("a picture by its web address (S-2770)", () => {
  const PICTURE = "https://photos.example.org/berry-crates.png";
  const PAGE = "https://photos.example.org/item/123";
  const from = (address: unknown, as = "root", site: string = w.a1) =>
    call("POST", `${mediaUrl(site)}/from-address`, as, { body: { address } });
  const png = (n: number) => pngOf(300 + n, 200, new Uint8Array([n]));
  const page = (tags: string) => ({
    headers: { "content-type": "text/html; charset=utf-8" },
    body: `<!doctype html><html><head><title>Fallback</title>${tags}</head><body></body></html>`,
  });
  const codes = (reply: { json: () => unknown }) =>
    (reply.json() as { issues?: { code: string }[] }).issues?.map((i) => i.code);

  it("keeps its own copy, off every live page, with the address filled in", async () => {
    web[PICTURE] = { headers: { "content-type": "image/png" }, body: png(1) };
    const got = await from(`  ${PICTURE.slice("https://".length)} `);
    expect(got.statusCode, got.body).toBe(201);
    const media = got.json<{ media: Media & { citation: object; width: number } }>().media;
    expect(media).toMatchObject({
      width: 301,
      description: "photos.example.org",
      citation: { url: PICTURE, permission: "unsure" },
    });
    expect((await call("GET", `${mediaUrl(w.a1)}/${media.id}/content`, "root")).rawPayload).toEqual(
      png(1),
    );
  });

  it("reads what the picture's page says of it, as words alone", async () => {
    web[PAGE] = page(
      `<meta property="og:image" content="/berry-2.png">
       <meta name="DC.title" content="Crates of &lt;berries&gt; &amp; a train">
       <meta name="DC.creator" content='Bay Example'>
       <meta name="DCTERMS.created" content="1910">
       <meta property="og:site_name" content="Example State Library">`,
    );
    web["https://photos.example.org/berry-2.png"] = {
      headers: { "content-type": "image/png" },
      body: png(2),
    };
    const got = await from(PAGE);
    expect(got.statusCode, got.body).toBe(201);
    expect(got.json<{ media: object }>().media).toMatchObject({
      description: "Crates of <berries> & a train",
      citation: {
        title: "Crates of <berries> & a train",
        creator: "Bay Example",
        date: "1910",
        holder: "Example State Library",
        url: PAGE,
        permission: "unsure",
      },
    });
  });

  it("finds the page of a picture whose address says whose it is, and does without one", async () => {
    const ark = "https://texashistory.example.org/ark:/67531/metapth1";
    web[`${ark}/m1/1/high_res/`] = { headers: { "content-type": "image/png" }, body: png(3) };
    web[`${ark}/`] = page('<meta name="citation_title" content="A depot">');
    expect((await from(`${ark}/m1/1/high_res/`)).json()).toMatchObject({
      media: { citation: { title: "A depot", url: `${ark}/` } },
    });
    Reflect.deleteProperty(web, `${ark}/`);
    expect((await from(`${ark}/m1/1/high_res/`)).json()).toMatchObject({
      media: { citation: { url: `${ark}/` } },
    });
    expect(
      pageOfPicture(
        "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Depot.jpg/800px-Depot.jpg",
      ),
    ).toBe("https://commons.wikimedia.org/wiki/File:Depot.jpg");
    expect(pageOfPicture("https://example.org/a.jpg")).toBeUndefined();
  });

  it("never reaches a private address, by itself, by a redirect or by a page's picture", async () => {
    const before = (await listOf(w.a1)).length;
    for (const address of [
      "http://127.0.0.1/a.png",
      "http://169.254.169.254/latest",
      "http://localhost/a.png",
      "https://photos.example.org:8443/a.png",
    ])
      expect([address, codes(await from(address))]).toEqual([address, ["not_public"]]);
    for (const address of ["file:///etc/passwd", "https://a:b@example.org/", 5, ""])
      expect([address, codes(await from(address))]).toEqual([address, ["bad_url"]]);
    web["https://example.org/go"] = { status: 302, headers: { location: "http://10.0.0.1/a.png" } };
    expect(codes(await from("https://example.org/go"))).toEqual(["not_public"]);
    web["https://example.org/page"] = page(
      '<meta property="og:image" content="http://[::1]/a.png">',
    );
    expect(codes(await from("https://example.org/page"))).toEqual(["not_public"]);
    expect((await listOf(w.a1)).length).toBe(before);
  });

  it("says what is wrong with an address, and keeps nothing of it", async () => {
    const before = (await listOf(w.a1)).length;
    web["https://example.org/none"] = page("");
    web["https://example.org/gone"] = { status: 404, headers: {} };
    web["https://example.org/big.png"] = {
      headers: { "content-type": "image/png", "content-length": "9000000" },
      body: png(4),
    };
    web["https://example.org/words.png"] = {
      headers: { "content-type": "image/png" },
      body: "<svg onload=alert(1)>",
    };
    for (const [address, code] of [
      ["https://example.org/none", "no_picture_on_page"],
      ["https://example.org/gone", "not_found"],
      ["https://example.org/big.png", "too_large"],
      ["https://example.org/words.png", "not_a_media_image"],
      ["https://nowhere.example.org/", "unreachable"],
    ])
      expect([address, codes(await from(address))]).toEqual([address, [code]]);
    expect((await listOf(w.a1)).length).toBe(before);
  });

  it("is for those who manage the site alone, before anything is fetched", async () => {
    for (const [as, site] of [
      ["cataloger", w.a1],
      ["stranger", w.a1],
      ["manager", w.b1],
    ] as const)
      expect((await from("https://nowhere.example.org/", as, site)).statusCode).toBe(404);
  });

  it("reads a page of any length quickly, and takes no address that runs something", () => {
    const start = performance.now();
    pageSays(`${"<meta ".repeat(80_000)}${"<title ".repeat(20_000)}`, PAGE);
    expect(performance.now() - start).toBeLessThan(2000);
    // Each tag as before: up to its first ">", and none longer than 4,000 inside.
    const long = (n: number) => `<meta ${"x".repeat(n - 1)}>`;
    for (const html of [
      `<META name="a"><meta><metadata><meta <meta b>${long(4000)}${long(4001)}<meta c>`,
      `${long(4001).slice(0, -1)}<meta d>`,
      `${"<meta ".repeat(700)}><meta e>`,
      "<meta",
    ])
      expect([...metaTags(html)]).toEqual(html.match(/<meta\b[^>]{0,4000}>/gi) ?? []);
    expect(pageSays("<title>x</title>", "javascript:alert(1)").citation).toEqual({ title: "x" });
  });
});
