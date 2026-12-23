// Where a page's words are on its image (T-157a) and searching inside a
// published item with IIIF Content Search (T-157b), against a fresh migrated
// database and a throwaway files folder: Tesseract's TSV boxes kept beside
// the page's text by the background pass (a stand-in engine), used only
// while the text is unchanged; the public search answering only words on
// pages marked public of a published item, each on its canvas; the manifest
// naming the search only where there is text to search. Every record and
// word is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  readPublicWordHits,
  recordsWithPublicWordHits,
  saveFileTextWords,
} from "@oculus/db/on-demand";
import {
  createInProcessRenderer,
  createService,
  openFileStore,
  type FileStore,
} from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { makeJpeg } from "../../service/src/images.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { contentSearchPage } from "./iiif.js";
import { pageWordsFromTsv, withWords, type OcrResult } from "./ocr.js";
import { readWantedTexts } from "./ocr-pass.js";
import { publicApiRoutes, sharedHits, type PublicItemView } from "./public-api.js";
import { DEFAULT_LOOK, itemPage } from "./public-pages.js";
import { checkPublicSites } from "./public-sites.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, FILE_NAME_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  INC,
  actorOf,
  fullSession,
  makeAs,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";

let w: World;
let reader: Database;
let readerRole: string;
let filesDir: string;
let tempRoot: string;
let store: FileStore;
let staff: FastifyInstance;
let app: FastifyInstance;
let token = "";
const ids: Record<string, string> = {};

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const asset = (title: string) => ({
  kind: "digital_asset",
  mediaType: "image/jpeg",
  title,
  templateKey: "t-asset",
  fields: { rights: { uri: INC } },
});

async function upload(record: string, body: Buffer, name: string): Promise<string> {
  const r = await staff.inject({
    method: "POST",
    url: `/api/records/${record}/files`,
    headers: {
      host: "localhost",
      origin: ADMIN,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      "content-type": "application/octet-stream",
      "if-match": '"v1"',
      [FILE_NAME_HEADER]: encodeURIComponent(name),
    },
    payload: body,
  });
  expect([200, 201], r.body).toContain(r.statusCode);
  return r.json<{ file: { id: string } }>().file.id;
}

const get = (url: string) => app.inject({ method: "GET", url, headers: { host: "127.0.0.1" } });

const HEADER =
  "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";
const row = (level: number, page: number, box: readonly number[], text = "", line = 1) =>
  [level, page, 1, 1, line, 1, ...box, level === 5 ? 90 : -1, text].join("\t");

/** A page of 1000 × 500 with three invented words on two lines. */
const LEDGER_TSV = [
  HEADER,
  row(1, 1, [0, 0, 1000, 500]),
  row(5, 1, [100, 50, 120, 30], "Ferry"),
  row(5, 1, [240, 50, 160, 30], "ledger,"),
  row(5, 1, [100, 120, 90, 30], "Galveston", 2),
].join("\n");

/** A stand-in engine reading every page as `tsv`. */
const standIn = (tsv: string) => ({
  find: () => Promise.resolve({ version: "5.0.0", major: 5, languages: ["eng"] }),
  read: (): Promise<OcrResult> =>
    Promise.resolve({
      ok: true,
      pages: withWords([{ page: 1, text: "Ferry ledger,\nGalveston", confidence: 90 }], tsv),
    }),
});

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t157_reader_${newSiteId().slice(0, 8)}`;
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", readerRole));
  } finally {
    await server.close();
  }
  await w.db.transaction((q) => grantPublicReaderRole(q, readerRole));
  const url = new URL(w.testDb.url);
  url.username = readerRole;
  reader = openDatabase(url.toString(), { max: 2 });
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t157-files-"));
  tempRoot = mkdtempSync(join(tmpdir(), "oculus-t157-temp-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: 8 * 1024 * 1024 });
  const service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  staff = await buildServer({
    env: { OCULUS_ORIGINS: ADMIN },
    logger: false,
    routes: staffApiRoutes({ db: w.db, service, files: store }),
  });
  token = (await fullSession(w.db, w.root, w.a)).token;
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-asset",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  ids.ledger = await makeAs(w, w.a, w.a1, asset("An invented ferry ledger"));
  ids.page = await upload(ids.ledger, makeJpeg(1000, 500), "ledger.jpg");
  ids.photo = await makeAs(w, w.a, w.a1, asset("An invented harbour photograph"));
  ids.photoImage = await upload(ids.photo, makeJpeg(400, 300), "harbour.jpg");
  const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
  app = await buildServer({
    env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
    logger: false,
    routes: publicApiRoutes({ db: reader, sites, files: { store } }),
  });
}, 120_000);

afterAll(async () => {
  await staff.close();
  await app.close();
  await reader.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(filesDir, { recursive: true, force: true });
  rmSync(tempRoot, { recursive: true, force: true });
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", readerRole));
  } finally {
    await server.close();
  }
});

describe("word positions from Tesseract's TSV (T-157a)", () => {
  it("keeps each word's box inside its page, in reading order, as plain text", () => {
    const tsv = [
      HEADER,
      row(1, 1, [0, 0, 1000, 500]),
      row(5, 1, [100, 50, 120, 30], "Ferry"),
      row(5, 1, [990, 50, 20, 30], "outside"),
      row(5, 1, [10, 10, 0, 30], "flat"),
      row(5, 1, [10, 10, 5, 5], " "),
      row(5, 1, [20, 20, 30, 10], "ta\u0007b le"),
      // A page with no size keeps no boxes.
      row(5, 2, [0, 0, 5, 5], "lost"),
    ].join("\n");
    const words = pageWordsFromTsv(tsv);
    expect([...words.keys()]).toEqual([1]);
    expect(words.get(1)).toEqual({
      width: 1000,
      height: 500,
      boxes: "100 50 120 30 Ferry\n20 20 30 10 table",
    });
    expect(pageWordsFromTsv("")).toEqual(new Map());
    // Pages read with no boxes stay as they were.
    expect(withWords([{ page: 2, text: "lost", confidence: 90 }], tsv)).toEqual([
      { page: 2, text: "lost", confidence: 90 },
    ]);
  });

  it("saves the boxes beside the page's text in the background, for that text only", async () => {
    await w.db.execute(
      sql`DELETE FROM public.file_text_wanted WHERE file_id <> ${ids.page ?? ""}::uuid`,
    );
    const done = await readWantedTexts({
      db: w.db,
      store,
      env: {},
      tempRoot,
      engine: standIn(LEDGER_TSV),
    });
    expect(done).toMatchObject({ read: 1 });
    const [saved] = await w.db.rows<{
      width: number;
      height: number;
      words: string;
      fits: boolean;
    }>(
      sql`SELECT wd.width, wd.height, wd.words, wd.text_md5 = md5(t.text) AS fits
          FROM public.file_text_words wd
          JOIN public.file_texts t USING (organization_id, file_id, page)
          WHERE wd.file_id = ${ids.page ?? ""}::uuid`,
    );
    expect(saved).toEqual({
      width: 1000,
      height: 500,
      words: "100 50 120 30 Ferry\n240 50 160 30 ledger,\n100 120 90 30 Galveston",
      fits: true,
    });
    // The writer can't name another text: the table sets it.
    await saveFileTextWords(w.db, {
      organizationId: w.a,
      fileId: ids.page ?? "",
      page: 1,
      width: 1000,
      height: 500,
      boxes: "100 50 120 30 Ferry\n240 50 160 30 ledger,\n100 120 90 30 Galveston",
    });
    const [again] = await w.db.rows<{ fits: boolean }>(
      sql`SELECT wd.text_md5 = md5(t.text) AS fits FROM public.file_text_words wd
          JOIN public.file_texts t USING (organization_id, file_id, page)
          WHERE wd.file_id = ${ids.page ?? ""}::uuid`,
    );
    expect(again?.fits).toBe(true);
    // A page with no text has no boxes either.
    await expect(
      saveFileTextWords(w.db, {
        organizationId: w.a,
        fileId: ids.photoImage ?? "",
        page: 1,
        width: 10,
        height: 10,
        boxes: "1 1 2 2 x",
      }),
    ).rejects.toThrow();
    // The public reader reads none of it itself.
    await expect(
      reader.rows(sql`SELECT words FROM public.file_text_words LIMIT 1`),
    ).rejects.toThrow();
  });
});

describe("searching inside a published item (T-157b)", () => {
  const search = (q: string) => get(`/iiif/${ids.ledger ?? ""}/search?q=${encodeURIComponent(q)}`);
  const hits = async (q: string) =>
    (await search(q)).json<{ items: { target: string; body: { value: string } }[] }>().items;

  it("finds nothing of a draft, nor of text not marked public", async () => {
    expect((await search("ferry")).statusCode).toBe(404);
    await publishAs(w, w.a, ids.ledger ?? "");
    const r = await search("ferry");
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ type: "AnnotationPage", items: [] });
    // Nor does the manifest offer a search.
    const manifest = await get(`/iiif/${ids.ledger ?? ""}/manifest`);
    expect(manifest.statusCode, manifest.body).toBe(200);
    expect(manifest.json<Record<string, unknown>>().service).toBeUndefined();
  });

  it("answers each word found on its canvas, folded as the search folds", async () => {
    await w.db.execute(sql`UPDATE public.file_texts SET public = true
      WHERE file_id = ${ids.page ?? ""}::uuid`);
    const r = await search("FERRY galvéston");
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers["content-type"]).toBe("application/ld+json; charset=utf-8");
    expect(r.headers["access-control-allow-origin"]).toBe("*");
    const canvas = `${PUBLIC}/iiif/${ids.ledger ?? ""}/canvas/${ids.page ?? ""}`;
    expect(r.json()).toEqual({
      "@context": "http://iiif.io/api/search/2/context.json",
      id: `${PUBLIC}/iiif/${ids.ledger ?? ""}/search?q=FERRY%20galv%C3%A9ston`,
      type: "AnnotationPage",
      items: [
        {
          id: `${PUBLIC}/iiif/${ids.ledger ?? ""}/search/hit/1`,
          type: "Annotation",
          motivation: "supplementing",
          body: { type: "TextualBody", value: "Ferry", format: "text/plain" },
          target: `${canvas}#xywh=100,50,120,30`,
        },
        {
          id: `${PUBLIC}/iiif/${ids.ledger ?? ""}/search/hit/2`,
          type: "Annotation",
          motivation: "supplementing",
          body: { type: "TextualBody", value: "Galveston", format: "text/plain" },
          target: `${canvas}#xywh=100,120,90,30`,
        },
      ],
    });
    // Punctuation around a word is no part of it; an empty or missing q finds nothing.
    expect((await hits("ledger")).map((h) => h.body.value)).toEqual(["ledger,"]);
    expect(await hits("")).toEqual([]);
    expect((await get(`/iiif/${ids.ledger ?? ""}/search`)).json()).toMatchObject({ items: [] });
    expect(await hits("steamboat")).toEqual([]);
    // The manifest now names the search.
    const manifest = await get(`/iiif/${ids.ledger ?? ""}/manifest`);
    expect(manifest.json<Record<string, unknown>>().service).toEqual([
      { id: `${PUBLIC}/iiif/${ids.ledger ?? ""}/search`, type: "SearchService2" },
    ]);
    // Another site, and an unknown record: nothing.
    expect(
      await readPublicWordHits(reader, w.a, w.a2, ids.ledger as never, "ferry", {
        files: [ids.page ?? ""],
        maxHits: 10,
      }),
    ).toEqual([]);
    expect((await get(`/iiif/${ids.photo ?? ""}/search?q=ferry`)).statusCode).toBe(404);
  });

  it("says which search results have the words on their pages (S-454)", async () => {
    const both = [ids.ledger ?? "", ids.photo ?? "", "not an id"];
    expect([...(await recordsWithPublicWordHits(reader, w.a, w.a1, both, "Ferry"))]).toEqual([
      ids.ledger,
    ]);
    expect((await recordsWithPublicWordHits(reader, w.a, w.a1, both, "steamboat")).size).toBe(0);
    expect((await recordsWithPublicWordHits(reader, w.a, w.a1, both, "  ")).size).toBe(0);
    // Another site's pages: nothing.
    expect((await recordsWithPublicWordHits(reader, w.a, w.a2, both, "ferry")).size).toBe(0);
  });

  it("marks the words looked for on the item page's pictures (T-157c)", async () => {
    let seen: PublicItemView | undefined;
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const pages = await buildServer({
      env: { OCULUS_ORIGINS: `${ADMIN},${PUBLIC}` },
      logger: false,
      routes: publicApiRoutes({
        db: reader,
        sites,
        files: { store, iiif: createInProcessRenderer({ maxQueued: 8, regions: false }) },
        pages: {
          item: (_site, view) => {
            seen = view;
            return Promise.resolve(undefined);
          },
          notFound: () => Promise.resolve(undefined),
        },
      }),
    });
    try {
      const ask = (q?: string) =>
        pages.inject({
          method: "GET",
          url: `/records/${ids.ledger ?? ""}${q === undefined ? "" : `?q=${encodeURIComponent(q)}`}`,
          headers: { host: "127.0.0.1", accept: "text/html" },
        });
      expect((await ask("galveston")).statusCode).toBe(200);
      expect(seen?.wordHits).toEqual({
        query: "galveston",
        hits: [{ fileId: ids.page, box: [0.1, 0.24, 0.09, 0.06], word: "Galveston" }],
      });
      await pages.inject({
        method: "GET",
        url: `/records/${ids.ledger ?? ""}?book=found&q=galveston`,
        headers: { host: "127.0.0.1", accept: "text/html" },
      });
      expect(seen?.book).toBe("found");
      expect(seen?.wordHits?.hits).toHaveLength(1);
      await ask("steamboat");
      expect(seen?.book).toBeUndefined();
      expect(seen?.wordHits).toEqual({ query: "steamboat", hits: [] });
      await ask();
      expect(seen?.wordHits).toBeUndefined();
      // A picture with no text to look in: nothing asked.
      await pages.inject({
        method: "GET",
        url: `/records/${ids.photo ?? ""}?q=ferry`,
        headers: { host: "127.0.0.1", accept: "text/html" },
      });
      expect(seen?.wordHits).toBeUndefined();
    } finally {
      await pages.close();
    }
    const recordId = ids.ledger ?? "";
    const file = ids.page ?? "";
    const view = {
      id: `https://archive.example.org/records/${recordId}`,
      recordId,
      dublinCore: { title: ["An invented ledger"] },
      files: [
        {
          id: file,
          url: `/records/${recordId}/files/${file}`,
          size: 10,
          mediaType: "image/jpeg",
          image: {
            service: `/records/${recordId}/files/${file}/iiif`,
            width: 1000,
            height: 500,
            tileWidth: 512,
            scaleFactors: [1],
            sizes: [{ width: 1000, height: 500 }],
          },
        },
      ],
      pageTexts: [{ fileId: file, page: 1, text: "Ferry ledger", machine: true }],
    };
    const look = { ...DEFAULT_LOOK, siteName: "Invented Society", logo: undefined };
    const plain = itemPage(look, view).body;
    expect(plain).toContain("Find words on the pictures");
    expect(plain).not.toContain("/site/tags.js");
    const marked = itemPage(look, {
      ...view,
      wordHits: {
        query: "<ferry>",
        hits: [{ fileId: file, box: [0.1, 0.25, 1 / 3, 0], word: "Ferry" }],
      },
    }).body;
    expect(marked).toContain("1 place on the pictures for “&lt;ferry&gt;”");
    expect(marked).toMatch(
      new RegExp(`data-file="${file}"\\s+data-box="0\\.100000,0\\.250000,0\\.333333,0"`),
    );
    expect(marked).toContain("Ferry, picture 1");
    expect(marked).toContain("/site/tags.js");
    const none = itemPage(look, { ...view, wordHits: { query: "ferry", hits: [] } }).body;
    expect(none).toContain("No place on the pictures is marked for “ferry”.");
  });

  it("finds words on every picture, whatever a long file stored first holds (S-618)", async () => {
    const pictures = await makeAs(w, w.a, w.a1, asset("An invented ferry album"));
    // Stored first: a long PDF and a busy picture, each with more hits than are answered.
    const insert = async (n: number, mediaType: string): Promise<string> => {
      const [file] = await w.db.rows<{ id: string }>(sql`
        INSERT INTO public.stored_files (id, organization_id, record_id, sha256, byte_size,
                                         media_type, original_name, created_by, created_at)
        SELECT gen_random_uuid(), organization_id, ${pictures}::uuid,
               md5(${`a${String(n)}`}) || md5(${`b${String(n)}`}), byte_size, ${mediaType},
               ${`invented-${String(n)}`}, created_by, created_at + make_interval(secs => ${n})
        FROM public.stored_files WHERE id = ${ids.page ?? ""}::uuid RETURNING id::text`);
      return file?.id ?? "";
    };
    const read = async (file: string, page: number, words: number): Promise<void> => {
      const text = Array.from({ length: words }, () => "Lantern").join(" ");
      await w.db.execute(sql`
        INSERT INTO public.file_texts (organization_id, file_id, page, text, source, languages, engine,
                                       confidence, saved_by, public)
        SELECT organization_id, ${file}::uuid, ${page}, ${text}, 'machine', 'eng', 'tesseract 5',
               90, saved_by, true
        FROM public.file_texts WHERE file_id = ${ids.page ?? ""}::uuid`);
      await saveFileTextWords(w.db, {
        organizationId: w.a,
        fileId: file,
        page,
        width: 1000,
        height: 1000,
        boxes: Array.from({ length: words }, (_, k) => `${String(k % 900)} 5 9 9 Lantern`).join(
          "\n",
        ),
      });
    };
    const pdf = await insert(1, "application/pdf");
    for (let page = 1; page <= 3; page++) await read(pdf, page, 300);
    const busy = await insert(2, "image/jpeg");
    await read(busy, 1, 900);
    // An image of several pages: only the first is a picture.
    await read(busy, 2, 1);
    const last = await insert(3, "image/jpeg");
    await read(last, 1, 2);
    const hitsOf = (files: readonly string[], maxHits = 500) =>
      readPublicWordHits(reader, w.a, w.a1, pictures as never, "lantern", { files, maxHits });
    // A draft: nothing, whoever's files are named.
    expect(await hitsOf([busy, last])).toEqual([]);
    const has = async () =>
      (await recordsWithPublicWordHits(reader, w.a, w.a1, [pictures], "lantern")).has(pictures);
    expect(await has()).toBe(false);
    await publishAs(w, w.a, pictures);
    const found = await hitsOf([busy, last]);
    expect(found.length).toBe(500);
    expect(found.filter((h) => h.fileId === last).length).toBe(2);
    expect(found.every((h) => h.page === 1 && h.fileId !== pdf)).toBe(true);
    // In file and reading order still.
    expect(found.slice(-2).map((h) => h.fileId)).toEqual([last, last]);
    expect((await hitsOf([busy, last], 2)).map((h) => h.fileId)).toEqual([busy, last]);
    expect(await hitsOf([])).toEqual([]);
    // Another record's file named here is never answered.
    expect(await hitsOf([ids.page ?? ""])).toEqual([]);
    // The search's "has the words" looks at pictures too, not at the PDF alone.
    expect(await has()).toBe(true);
    await w.db.execute(sql`UPDATE public.file_texts SET public = false
      WHERE file_id IN (${busy}::uuid, ${last}::uuid)`);
    expect(await hitsOf([busy, last])).toEqual([]);
    expect(await has()).toBe(false);
  });

  it("shares an item's marked words out among its scans (S-618)", () => {
    const hits = ["a", "a", "a", "a", "b", "c", "c"].map((fileId, n) => ({ fileId, n }));
    expect(sharedHits(hits, 10)).toBe(hits);
    expect(sharedHits(hits, 4).map((h) => h.n)).toEqual([0, 1, 4, 5]);
    expect(sharedHits(hits, 2).map((h) => h.n)).toEqual([0, 4]);
  });

  it("uses no boxes once a person has corrected the page's text", async () => {
    await w.db.execute(sql`UPDATE public.file_texts
      SET text = 'Ferry ledger, Galveston (checked)', source = 'person', engine = NULL,
          confidence = NULL, saved_by = ${`user:${w.root}`}
      WHERE file_id = ${ids.page ?? ""}::uuid`);
    expect(await hits("ferry")).toEqual([]);
  });

  it("scales a box from the page image to its canvas", () => {
    const page = contentSearchPage({
      searchUrl: "https://example.org/iiif/r/search",
      canvasBase: "https://example.org/iiif/r/canvas/",
      query: "ferry",
      hits: [
        { fileId: "f", width: 2000, height: 1000, x: 101, y: 51, w: 240, h: 60, word: "Ferry" },
        { fileId: "gone", width: 10, height: 10, x: 1, y: 1, w: 1, h: 1, word: "Ferry" },
      ],
      canvases: new Map([["f", { width: 1000, height: 500 }]]),
    });
    expect(page.items).toEqual([
      expect.objectContaining({
        target: "https://example.org/iiif/r/canvas/f#xywh=50,25,120,30",
      }),
    ]);
  });
});
