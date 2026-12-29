// OCR (T-117b, T-117e; D-384, D-401, D-402) against a fresh migrated
// database and a throwaway files folder: page images noted as they are
// added; the background pass reading them (with this machine's own
// `tesseract` when it has one, a stand-in otherwise) as machine text that
// never replaces a person's; "Read the text" and a site's OCR languages and
// who may use them; what the pass can't read, marked; the command run
// without a shell or Oculus's environment; page text in staff search, only
// for people who may see the record; and the public side: only pages
// marked public, of files a site serves, through the public reader, on the
// item page as "Text of this page". Every person, record and word is invented.
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId, type UserId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  publicOutputMarker,
  publicTermCountsForStaff,
  queueScan,
  readAuditTrail,
  readPublicPageTexts,
  readSystemSettings,
  recordScanResult,
  sql,
  type Database,
  type Queryable,
  writeSystemSettings,
} from "@oculus/db";
import {
  markWantedFileText,
  releaseWantedFileTexts,
  wantFileText,
  wantedFileTexts,
} from "@oculus/db/on-demand";
import { createService, openFileStore, type FileStore } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { makeGif, pngOf } from "../../service/src/images.fixtures.js";
import { actorOf, grant } from "../../service/src/people.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { LEDGER, SURVEY_TIFF } from "./ocr.fixtures.js";
import {
  findTesseract,
  pagesFromTsv,
  prlimitCommand,
  readPageImage,
  type OcrResult,
} from "./ocr.js";
import { readWantedTexts } from "./ocr-pass.js";
import { DEFAULT_LOOK, itemPage } from "./public-pages.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, FILE_NAME_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  INC,
  fullSession,
  makeAs,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";

let w: World;
let reader: Database;
let readerRole: string;
let filesDir: string;
let tempRoot: string;
let store: FileStore;
let staff: FastifyInstance;
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};
/** This machine's own Tesseract, when it has one with English. */
let realEngine = false;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const assetDraft = (title: string, mediaType = "image/png") => ({
  kind: "digital_asset",
  mediaType,
  title,
  templateKey: "t-asset",
  fields: { rights: { uri: INC } },
});

function send(
  method: string,
  url: string,
  as: string | undefined,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const token = as === undefined ? undefined : tokens[as];
  return staff.inject({
    method: method as "GET",
    url,
    headers: {
      host: "localhost",
      origin: ADMIN,
      ...(token === undefined ? {} : { cookie: `${OCULUS_COOKIES.session}=${token}` }),
      ...(token === undefined || method === "GET"
        ? {}
        : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
}

async function upload(record: string, body: Buffer, name: string): Promise<string> {
  const r = await staff.inject({
    method: "POST",
    url: `/api/records/${record}/files`,
    headers: {
      host: "localhost",
      origin: ADMIN,
      cookie: `${OCULUS_COOKIES.session}=${tokens.root ?? ""}`,
      [CSRF_HEADER]: csrfTokenFor(tokens.root ?? "") ?? "",
      "content-type": "application/octet-stream",
      "if-match": '"v1"',
      [FILE_NAME_HEADER]: encodeURIComponent(name),
    },
    payload: body,
  });
  expect([200, 201], r.body).toContain(r.statusCode);
  return r.json<{ file: { id: string } }>().file.id;
}

const textUrl = (asset: string, file: string) => `/api/records/${asset}/files/${file}/text`;

async function note(fileId: string) {
  const [row] = await w.db.rows<{
    requested_by: string;
    languages: string | null;
    attempts: number;
    problem: string | null;
  }>(sql`SELECT requested_by, languages, attempts, problem FROM public.file_text_wanted
         WHERE file_id = ${fileId}::uuid`);
  return row;
}

async function pageRow(fileId: string) {
  const [row] = await w.db.rows<{
    text: string;
    source: string;
    engine: string | null;
    confidence: number | null;
    public: boolean;
    version: number;
    saved_by: string;
    languages: string;
  }>(sql`SELECT text, source, engine, confidence, public, version, saved_by, languages
         FROM public.file_texts WHERE file_id = ${fileId}::uuid AND page = 1`);
  return row;
}

/** A stand-in engine: answers `answer` for every page, and records what it was asked. */
function standIn(answer: (languages: string) => OcrResult, languages = ["eng", "spa"]) {
  const asked: string[] = [];
  return {
    asked,
    engine: {
      find: () => Promise.resolve({ version: "5.0.0", major: 5, languages }),
      read: (_env: unknown, _path: string, langs: string) => {
        asked.push(langs);
        return Promise.resolve(answer(langs));
      },
    },
  };
}

const pass = (engine?: ReturnType<typeof standIn>["engine"]) =>
  readWantedTexts({
    db: w.db,
    store,
    env: process.env,
    tempRoot,
    perPass: 20,
    ...(engine === undefined ? {} : { engine }),
  });

/** Clears every note but those of `keep`, so a pass reads only what a test means. */
async function onlyNotes(...keep: string[]): Promise<void> {
  await w.db.execute(
    sql`DELETE FROM public.file_text_wanted WHERE NOT (file_id = ANY (${keep}::uuid[]))`,
  );
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t117_reader_${newSiteId().slice(0, 8)}`;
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
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t117-files-"));
  tempRoot = mkdtempSync(join(tmpdir(), "oculus-t117-temp-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: 8 * 1024 * 1024 });
  const service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  staff = await buildServer({
    env: { OCULUS_ORIGINS: ADMIN },
    logger: false,
    routes: staffApiRoutes({
      db: w.db,
      service,
      files: store,
      rateLimits: { write: 10_000, read: 10_000 },
    }),
  });
  const scanner: UserId = await w.member(w.a, "Scanner");
  await grant(w.service, w.root, w.a, { userId: scanner, role: "scanner", siteId: w.a1 });
  for (const [name, user, org] of [
    ["root", w.root, w.a],
    ["manager", w.manager, w.a],
    ["cataloger", w.cataloger, w.a],
    ["reader", w.reader, w.a],
    ["other", w.other, w.a],
    ["stranger", w.stranger, w.b],
    ["scanner", scanner, w.a],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  }
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-asset",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  ids.ledger = await makeAs(w, w.a, w.a1, assetDraft("An invented ferry ledger"));
  const found = await findTesseract(process.env).catch(() => undefined);
  realEngine = found !== undefined && found.major >= 4 && found.languages.includes("eng");
}, 120_000);

afterAll(async () => {
  await staff.close();
  await reader.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(filesDir, { recursive: true, force: true });
  rmSync(tempRoot, { recursive: true, force: true });
});

describe("page images wanting their text (T-117b)", () => {
  it("notes page images and PDFs as they are added, and nothing else", async () => {
    ids.page = await upload(ids.ledger ?? "", LEDGER, "ledger page.png");
    expect(await note(ids.page)).toMatchObject({
      requested_by: "system:ocr",
      languages: null,
      attempts: 0,
      problem: null,
    });
    const textFile = await upload(ids.ledger ?? "", Buffer.from("An invented note."), "n.txt");
    expect(await note(textFile)).toBeUndefined();
    const svg = await upload(
      ids.ledger ?? "",
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>'),
      "drawing.svg",
    );
    expect(await note(svg)).toBeUndefined();
    const listed = await send("GET", textUrl(ids.ledger ?? "", ids.page), "reader");
    expect(listed.statusCode, listed.body).toBe(200);
    expect(listed.json()).toMatchObject({ pages: [], reading: { attempts: 0, problem: null } });
  });

  it("reads a noted page in the background as machine text, staff only, and drops the note", async () => {
    await onlyNotes(ids.page ?? "");
    const stand = standIn(() => ({
      ok: true,
      pages: [{ page: 1, text: "Invented ferry ledger 1921", confidence: 91 }],
    }));
    const done = await pass(realEngine ? undefined : stand.engine);
    expect(done).toMatchObject({ read: 1, available: true });
    const row = await pageRow(ids.page ?? "");
    expect(row).toMatchObject({
      source: "machine",
      public: false,
      version: 1,
      saved_by: "system:ocr",
      languages: "eng",
    });
    expect(row?.text.toLowerCase()).toContain("ferry ledger");
    expect(row?.engine).toMatch(/^tesseract \d/);
    expect(row?.confidence).toBeGreaterThan(0);
    expect(await note(ids.page ?? "")).toBeUndefined();
    const listed = await send("GET", textUrl(ids.ledger ?? "", ids.page ?? ""), "reader");
    expect(listed.json()).toMatchObject({ pages: [{ page: 1, source: "machine" }], reading: null });
    // A pass with nothing to read asks no command anything.
    let asked = false;
    await readWantedTexts({
      db: w.db,
      store,
      env: {},
      engine: {
        find: () => {
          asked = true;
          return Promise.reject(new Error("not asked"));
        },
        read: readPageImage,
      },
    });
    expect(asked).toBe(false);
  });

  it("reads nothing while it is turned off in System settings, and the note waits (S-1002)", async () => {
    const page = ids.page ?? "";
    const start = await readSystemSettings(w.db);
    if (!start.ok) throw new Error("settings");
    const set = async (readPageText: boolean, version: number): Promise<number> => {
      const settings = { ...start.value.settings, readPageText };
      const saved = await writeSystemSettings(w.db, settings, version, w.root);
      if (!saved.ok) throw new Error(JSON.stringify(saved.issues));
      return saved.value.version;
    };
    await onlyNotes();
    await wantFileText(w.db, w.a, page, null, `user:${w.root}`);
    const stand = standIn(() => ({ ok: false, code: "unreadable" }));
    const off = await set(false, start.value.version);
    expect(await pass(stand.engine)).toEqual({ read: 0, marked: 0, available: true });
    expect(stand.asked).toEqual([]);
    expect(await note(page)).toMatchObject({ problem: null, attempts: 0 });
    // Turned on again, the waiting file is read next.
    await set(true, off);
    expect(await pass(stand.engine)).toMatchObject({ marked: 1 });
    expect(stand.asked).toHaveLength(1);
    await onlyNotes();
  });

  it("lets people who may edit the record ask for it to be read again, in languages they name", async () => {
    const url = `${textUrl(ids.ledger ?? "", ids.page ?? "")}/read`;
    expect((await send("POST", url, "reader", { read: {} })).statusCode).toBe(403);
    expect((await send("POST", url, "scanner", { read: {} })).statusCode).toBe(403);
    const hidden = await send("POST", url, "other", { read: {} });
    const stranger = await send("POST", url, "stranger", { read: {} });
    expect(hidden.statusCode).toBe(404);
    expect(stranger.body).toBe(hidden.body);
    expect((await send("POST", url, undefined, { read: {} })).statusCode).toBe(401);
    for (const bad of [
      { read: { languages: "english" } },
      { read: { languages: "eng+eng" } },
      { read: { languages: ["eng", "spa", "fra", "deu", "ita"] } },
      { read: { languages: "eng", engine: "x" } },
    ]) {
      const r = await send("POST", url, "cataloger", bad);
      expect(r.statusCode, JSON.stringify(bad)).toBe(422);
    }
    const asked = await send("POST", url, "cataloger", { read: { languages: "eng+spa" } });
    expect(asked.statusCode, asked.body).toBe(202);
    expect(asked.json()).toMatchObject({ reading: { languages: "eng+spa", problem: null } });
    expect((await note(ids.page ?? ""))?.requested_by).toMatch(/^user:/);
    // A machine's later reading replaces a machine's.
    const stand = standIn(() => ({
      ok: true,
      pages: [{ page: 1, text: "Invented ferry ledger, read again", confidence: 80 }],
    }));
    await pass(stand.engine);
    expect(stand.asked).toEqual(["eng+spa"]);
    expect(await pageRow(ids.page ?? "")).toMatchObject({
      text: "Invented ferry ledger, read again",
      source: "machine",
      languages: "eng+spa",
      version: 2,
    });
  });

  it("never replaces a person's text, and takes a machine's new reading off the public side", async () => {
    const page1 = `${textUrl(ids.ledger ?? "", ids.page ?? "")}/1`;
    const checked = await send(
      "PUT",
      page1,
      "cataloger",
      { text: { text: "Invented ferry ledger, 1921 (checked)", languages: "eng" } },
      { "if-match": '"v2"' },
    );
    expect(checked.statusCode, checked.body).toBe(200);
    await send("POST", `${textUrl(ids.ledger ?? "", ids.page ?? "")}/read`, "cataloger", {
      read: {},
    });
    const stand = standIn(() => ({
      ok: true,
      pages: [{ page: 1, text: "machine words over a person's", confidence: 50 }],
    }));
    await pass(stand.engine);
    expect(await pageRow(ids.page ?? "")).toMatchObject({
      text: "Invented ferry ledger, 1921 (checked)",
      source: "person",
      version: 3,
    });
    expect(await note(ids.page ?? "")).toBeUndefined();

    // Machine text someone published, read again: off the public side.
    ids.second = await upload(ids.ledger ?? "", pngOf(40, 30, new Uint8Array([1])), "second.png");
    await w.db.execute(sql`INSERT INTO public.file_texts
        (organization_id, file_id, page, text, source, languages, engine, confidence, public, saved_by)
      VALUES (${w.a}::uuid, ${ids.second}::uuid, 1, 'old invented words', 'machine', 'eng',
              'tesseract 5.0.0', 70, true, 'system:ocr')`);
    // Noted when it was added: a file with text already (a restored backup's) is left alone.
    await onlyNotes(ids.second);
    const untouched = standIn(() => ({ ok: true, pages: [] }));
    await pass(untouched.engine);
    expect(untouched.asked).toEqual([]);
    expect(await note(ids.second)).toBeUndefined();
    await send("POST", `${textUrl(ids.ledger ?? "", ids.second)}/read`, "cataloger", { read: {} });
    await pass(
      standIn(() => ({
        ok: true,
        pages: [{ page: 1, text: "new invented words", confidence: 75 }],
      })).engine,
    );
    expect(await pageRow(ids.second)).toMatchObject({
      text: "new invented words",
      public: false,
      version: 2,
    });
  });

  it("marks what it can't read, and tries a slow page again only later and a few times", async () => {
    const big = await upload(ids.ledger ?? "", pngOf(20_001, 10, new Uint8Array([2])), "wide.png");
    const slow = await upload(ids.ledger ?? "", pngOf(50, 20, new Uint8Array([3])), "slow.png");
    const unknown = await upload(ids.ledger ?? "", pngOf(51, 20, new Uint8Array([4])), "zz.png");
    await onlyNotes(big, slow, unknown);
    await send("POST", `${textUrl(ids.ledger ?? "", unknown)}/read`, "cataloger", {
      read: { languages: "zzz" },
    });
    const stand = standIn(() => ({ ok: false, code: "timeout" }));
    // The host can't read text: every note waits as it was.
    const none = await readWantedTexts({
      db: w.db,
      store,
      env: {},
      engine: { find: () => Promise.reject(new Error("ENOENT")), read: stand.engine.read },
    });
    expect(none).toEqual({ read: 0, marked: 0, available: false });
    expect(await note(slow)).toMatchObject({ attempts: 0, problem: null });
    await pass(stand.engine);
    expect(await note(big)).toMatchObject({ problem: "too_large", attempts: 1 });
    expect(await note(unknown)).toMatchObject({ problem: "no_language", attempts: 1 });
    expect(await note(slow)).toMatchObject({ problem: "timeout", attempts: 1 });
    // Only the slow page went to the engine, once; not again within the hour.
    expect(stand.asked).toEqual(["eng"]);
    await pass(stand.engine);
    expect(stand.asked).toEqual(["eng"]);
    await w.db.execute(sql`UPDATE public.file_text_wanted
      SET tried_at = clock_timestamp() - interval '2 hours', attempts = 2
      WHERE file_id = ${slow}::uuid`);
    await pass(stand.engine);
    expect(await note(slow)).toMatchObject({ problem: "timeout", attempts: 3 });
    await w.db.execute(sql`UPDATE public.file_text_wanted
      SET tried_at = clock_timestamp() - interval '2 hours' WHERE file_id = ${slow}::uuid`);
    await pass(stand.engine);
    expect(stand.asked).toHaveLength(2);
    // Staff see why.
    const listed = await send("GET", textUrl(ids.ledger ?? "", big), "reader");
    expect(listed.json()).toMatchObject({ reading: { problem: "too_large" } });
    // Asking again starts over.
    await send("POST", `${textUrl(ids.ledger ?? "", slow)}/read`, "cataloger", { read: {} });
    expect(await note(slow)).toMatchObject({ problem: null, attempts: 0 });
    await onlyNotes();
  });

  // Until S-414 GIFs were never read either; now each frame is checked first (below).
  it("never hands a file a scan hasn't found clean to the decoders (independent review)", async () => {
    const flagged = await upload(ids.ledger ?? "", pngOf(53, 20, new Uint8Array([6])), "f.png");
    const waiting = await upload(ids.ledger ?? "", pngOf(54, 20, new Uint8Array([7])), "w.png");
    await onlyNotes(flagged, waiting);
    const shaOf = async (id: string) =>
      (
        await w.db.rows<{ sha256: string }>(
          sql`SELECT sha256 FROM public.stored_files WHERE id = ${id}::uuid`,
        )
      )[0]?.sha256 ?? "";
    await w.db.transaction(async (tx) => {
      const bad = await shaOf(flagged);
      await queueScan(tx, w.a, bad);
      await recordScanResult(
        tx,
        w.a,
        bad,
        { state: "infected", signature: "Oculus.Invented.Marker" },
        "system:virus-scan",
        0,
      );
      await queueScan(tx, w.a, await shaOf(waiting));
    });
    const stand = standIn(() => ({ ok: true, pages: [] }));
    expect(await pass(stand.engine)).toEqual({ read: 0, marked: 0, available: true });
    expect(stand.asked).toEqual([]);
    for (const id of [flagged, waiting]) {
      expect(await note(id)).toMatchObject({ attempts: 0, problem: null });
    }
    await onlyNotes();
  });

  it("reads a GIF only after every frame is found within the limits (S-414)", async () => {
    const gif = await upload(ids.ledger ?? "", makeGif(30, 20), "frames.gif");
    const u16 = (n: number) => [n & 0xff, n >> 8];
    // A 1-by-1 screen with a 15,000-by-15,000 frame (the independent review's GIF).
    const bomb = Buffer.from([
      ...Buffer.from("GIF89a"),
      ...u16(1),
      ...u16(1),
      0x80,
      0,
      0,
      ...[0, 0, 0, 255, 255, 255],
      0x2c,
      ...u16(0),
      ...u16(0),
      ...u16(15_000),
      ...u16(15_000),
      0,
      2,
      ...[2, 0x4c, 0x01, 0],
      0x3b,
    ]);
    const bad = await upload(ids.ledger ?? "", bomb, "bomb.gif");
    await onlyNotes(gif, bad);
    const stand = standIn(() => ({
      ok: true,
      pages: [{ page: 1, text: "An invented frame", confidence: 80 }],
    }));
    expect(await pass(stand.engine)).toMatchObject({ read: 1, marked: 1 });
    expect(stand.asked).toEqual(["eng"]);
    expect((await pageRow(gif))?.text).toBe("An invented frame");
    expect(await note(bad)).toMatchObject({ problem: "too_large", attempts: 1 });
    expect(await pageRow(bad)).toBeUndefined();
    await onlyNotes();
  });

  it("reads a TIFF page by page and saves each page as its own (S-414)", async () => {
    const record = await makeAs(w, w.a, w.a1, assetDraft("An invented survey", "image/tiff"));
    const file = await upload(record, SURVEY_TIFF, "survey.tif");
    await onlyNotes(file);
    // The engine this machine has: its command, else the built-in one (T-117c).
    const done = await readWantedTexts({ db: w.db, store, env: process.env, tempRoot });
    expect(done).toMatchObject({ read: 1, available: true });
    const pages = await w.db.rows<{ page: number; text: string }>(
      sql`SELECT page, text FROM public.file_texts WHERE file_id = ${file}::uuid ORDER BY page`,
    );
    expect(pages.map((p) => p.page)).toEqual([1, 2]);
    expect(pages[0]?.text.toLowerCase()).toContain("river survey");
    expect(pages[1]?.text.toLowerCase()).toContain("harbor census");
    expect(await note(file)).toBeUndefined();
  }, 60_000);

  it("reads a PDF's own text first, and OCR only for its pages without (T-117f)", async () => {
    const { PDFDocument, StandardFonts } = await import("pdf-lib");
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    doc
      .addPage([400, 200])
      .drawText("Invented harbor minutes, 1911", { x: 20, y: 150, size: 14, font });
    doc
      .addPage([520, 70])
      .drawImage(await doc.embedPng(LEDGER), { x: 0, y: 0, width: 520, height: 70 });
    const record = await makeAs(
      w,
      w.a,
      w.a1,
      assetDraft("An invented minute book", "application/pdf"),
    );
    const file = await upload(record, Buffer.from(await doc.save()), "minutes.pdf");
    const blank = await PDFDocument.create();
    blank.addPage([100, 100]);
    const empty = await upload(record, Buffer.from(await blank.save()), "blank.pdf");
    await onlyNotes(file, empty);
    // The engine this machine has: its command, else the built-in one (T-117c).
    const done = await readWantedTexts({ db: w.db, store, env: process.env, tempRoot });
    expect(done).toMatchObject({ read: 1, marked: 1, available: true });
    const pages = await w.db.rows<{
      page: number;
      text: string;
      engine: string;
      confidence: number | null;
    }>(
      sql`SELECT page, text, engine, confidence FROM public.file_texts
          WHERE file_id = ${file}::uuid ORDER BY page`,
    );
    expect(pages.map((p) => p.page)).toEqual([1, 2]);
    expect(pages[0]).toMatchObject({
      text: "Invented harbor minutes, 1911",
      engine: "pdf text layer",
      confidence: null,
    });
    expect(pages[1]?.text.toLowerCase()).toContain("ferry ledger");
    expect(pages[1]?.engine).not.toBe("pdf text layer");
    expect(await note(file)).toBeUndefined();
    // No text layer and no picture: nothing to read.
    expect(await note(empty)).toMatchObject({ problem: "unreadable" });
    await onlyNotes();
  }, 60_000);

  it("goes on with a long scanned book from where the last run got, and keeps its other pages (S-1721, S-1723)", async () => {
    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.create();
    const picture = await doc.embedPng(LEDGER);
    for (let n = 0; n < 5; n++) doc.addPage([520, 70]).drawImage(picture);
    const record = await makeAs(
      w,
      w.a,
      w.a1,
      assetDraft("An invented yearbook", "application/pdf"),
    );
    const file = await upload(record, Buffer.from(await doc.save()), "yearbook.pdf");
    await onlyNotes(file);
    const state = async () => {
      const [row] = await w.db.rows<{
        problem: string | null;
        attempts: number;
        pages_read: number;
        minutes: number | null;
      }>(sql`SELECT problem, attempts, pages_read,
          round(extract(epoch FROM claimed_until - clock_timestamp()) / 60)::integer AS minutes
        FROM public.file_text_wanted WHERE file_id = ${file}::uuid`);
      return row;
    };
    const kept = async () =>
      (
        await w.db.rows<{ page: number; text: string }>(
          sql`SELECT page, text FROM public.file_texts WHERE file_id = ${file}::uuid ORDER BY page`,
        )
      ).map((p) => `${String(p.page)} ${p.text}`);
    /** A run whose engine answers each page in turn. */
    const run = async (
      signal: AbortSignal | undefined,
      ...answers: (() => OcrResult | Promise<OcrResult>)[]
    ) => {
      let asked = 0;
      const done = await readWantedTexts({
        db: w.db,
        store,
        env: process.env,
        tempRoot,
        saveEveryPages: 1,
        ...(signal === undefined ? {} : { signal }),
        engine: {
          find: () => Promise.resolve({ version: "5.0.0", major: 5, languages: ["eng"] }),
          read: async () => (await answers[asked++]?.()) ?? { ok: false, code: "failed" },
        },
      });
      expect(asked).toBe(answers.length);
      return done;
    };
    const words = (text: string) => (): OcrResult => ({
      ok: true,
      pages: [{ page: 1, text, confidence: 80 }],
    });
    const stop = new AbortController();
    await run(
      stop.signal,
      async () => {
        // The run's claim nearly over: saving the page makes it last again.
        await w.db.execute(sql`UPDATE public.file_text_wanted
          SET claimed_until = clock_timestamp() + interval '1 minute' WHERE file_id = ${file}::uuid`);
        return words("one")();
      },
      async () => {
        expect((await state())?.minutes).toBe(30);
        // The host ends the run here.
        stop.abort();
        return words("two")();
      },
    );
    expect(await kept()).toEqual(["1 one", "2 two"]);
    expect(await state()).toEqual({ problem: null, attempts: 0, pages_read: 2, minutes: null });
    // The next run starts at page 3: one too large for the engine, one too slow.
    await run(
      undefined,
      () => ({ ok: false, code: "too_large" }),
      () => ({ ok: false, code: "timeout" }),
    );
    expect(await state()).toMatchObject({ problem: "timeout", attempts: 1, pages_read: 3 });
    await w.db.execute(sql`UPDATE public.file_text_wanted
      SET tried_at = clock_timestamp() - interval '2 hours' WHERE file_id = ${file}::uuid`);
    expect(await run(undefined, words("four"), words("five"))).toMatchObject({ read: 1 });
    expect(await kept()).toEqual(["1 one", "2 two", "4 four", "5 five"]);
    expect(await state()).toBeUndefined();
    // Asked for again, it is read from the first page; asked for once more
    // meanwhile, the reading under way stops there.
    const again = () =>
      send("POST", `${textUrl(record, file)}/read`, "cataloger", { read: { languages: "eng" } });
    await again();
    await run(
      undefined,
      async () => {
        await again();
        return words("replaced")();
      },
      ...["one again", "two", "three", "four", "five"].map(words),
    );
    expect(await kept()).toEqual(["1 one again", "2 two", "3 three", "4 four", "5 five"]);
    expect(await state()).toBeUndefined();
  }, 60_000);

  it("keeps one note's failure from holding up the others", async () => {
    const first = await upload(ids.ledger ?? "", pngOf(55, 20, new Uint8Array([8])), "a.png");
    const second = await upload(ids.ledger ?? "", pngOf(56, 20, new Uint8Array([9])), "b.png");
    await onlyNotes(first, second);
    let calls = 0;
    const stand = standIn(() => {
      calls += 1;
      if (calls === 1) throw new Error("an invented crash");
      return { ok: true, pages: [{ page: 1, text: "Second invented page", confidence: 70 }] };
    });
    await pass(stand.engine);
    expect(await note(first)).toMatchObject({ problem: "failed", attempts: 1 });
    expect(await note(second)).toBeUndefined();
    expect((await pageRow(second))?.text).toBe("Second invented page");
    await onlyNotes();
  });

  it("reads with the built-in engine where the host has no command (T-117c)", async () => {
    const record = await makeAs(w, w.a, w.a1, assetDraft("An invented ferry ledger, copy"));
    const file = await upload(record, LEDGER, "ledger copy.png");
    await onlyNotes(file);
    const done = await readWantedTexts({
      db: w.db,
      store,
      env: { OCULUS_OCR_ENGINE: "built-in" },
      tempRoot,
    });
    expect(done).toMatchObject({ read: 1, available: true });
    const row = await pageRow(file);
    expect(row?.engine).toMatch(/^tesseract\.js-core \d/);
    expect(row?.text.toLowerCase()).toContain("ferry ledger");
    expect(row).toMatchObject({ source: "machine", languages: "eng", public: false });
    expect(await note(file)).toBeUndefined();
  }, 60_000);

  it("asks once more for page images the built-in engine refused, or found no words on, when memory was short (S-1003)", async () => {
    const image = async (n: number, name: string) =>
      upload(ids.ledger ?? "", pngOf(60 + n, 20, new Uint8Array([n])), name);
    const refused = await image(11, "refused.png");
    const asked = await image(12, "asked.png");
    const blank = await image(13, "blank.png");
    const checked = await image(14, "checked.png");
    const byCommand = await image(15, "command.png");
    const cataloger = `user:${w.cataloger}`;
    await onlyNotes(refused, asked);
    // As the old code left them.
    await w.db.execute(sql`UPDATE public.file_text_wanted SET problem = 'unreadable', attempts = 1,
      tried_at = clock_timestamp(),
      requested_by = CASE WHEN file_id = ${asked}::uuid THEN ${cataloger} ELSE requested_by END`);
    const old = async (file: string, source: string, engine: string | null) => {
      await w.db.execute(sql`INSERT INTO public.file_texts
        (organization_id, file_id, page, text, source, languages, engine, saved_by)
        VALUES (${w.a}::uuid, ${file}::uuid, 1, '', ${source}, 'eng', ${engine},
                ${source === "person" ? cataloger : "system:ocr"})`);
    };
    await old(blank, "machine", "tesseract.js-core 7.0.0");
    await old(checked, "person", null);
    await old(byCommand, "machine", "tesseract 5.3.0");

    /** A server just started: a connection of its own, so it looks again. */
    const startedPass = async (engine: "command" | "wasm", answer: OcrResult) => {
      const db = openDatabase(w.testDb.url, { max: 2 });
      let reads = 0;
      try {
        await readWantedTexts({
          db,
          store,
          env: {},
          tempRoot,
          perPass: 20,
          engine: {
            find: () =>
              Promise.resolve({
                version: "5",
                major: 5,
                languages: ["eng"],
                engine,
                engineName: engine === "wasm" ? "tesseract.js-core 7.0.0" : "tesseract 5.3.0",
              }),
            read: () => {
              reads++;
              return Promise.resolve(answer);
            },
          },
        });
      } finally {
        await db.close();
      }
      return reads;
    };
    // The host's own command was never wrong this way: nothing is asked again.
    expect(await startedPass("command", { ok: true, pages: [] })).toBe(0);
    expect(await note(refused)).toMatchObject({ problem: "unreadable", attempts: 1 });

    // Asked once more; the same answer now stands, and no later start asks again.
    expect(await startedPass("wasm", { ok: false, code: "unreadable" })).toBe(3);
    expect(await note(refused)).toMatchObject({
      problem: "unreadable",
      requested_by: "system:ocr",
    });
    expect(await note(asked)).toMatchObject({ problem: "unreadable", requested_by: cataloger });
    expect(await note(blank)).toMatchObject({ problem: "unreadable" });
    expect(await note(checked)).toBeUndefined();
    expect(await note(byCommand)).toBeUndefined();
    expect(await startedPass("wasm", { ok: false, code: "unreadable" })).toBe(0);

    // A page with no words says it was looked at properly, and isn't asked again.
    await onlyNotes();
    expect(await startedPass("wasm", { ok: true, pages: [] })).toBe(1);
    expect(await pageRow(blank)).toMatchObject({
      text: "",
      version: 2,
      engine: "tesseract.js-core 7.0.0, no words found",
    });
    expect(await note(blank)).toBeUndefined();
    expect(await startedPass("wasm", { ok: true, pages: [] })).toBe(0);

    // Words found this time are kept, and a failure for another reason is still tried again.
    const late = await image(16, "late.png");
    await onlyNotes();
    await old(late, "machine", "tesseract.js-core 7.0.0");
    expect(await startedPass("wasm", { ok: false, code: "failed" })).toBe(1);
    expect(await note(late)).toMatchObject({ problem: "failed", attempts: 1 });
    await w.db.execute(sql`UPDATE public.file_text_wanted
      SET tried_at = clock_timestamp() - interval '2 hours' WHERE file_id = ${late}::uuid`);
    const words = { page: 1, text: "Invented ferry times", confidence: 88 };
    expect(await startedPass("wasm", { ok: true, pages: [words] })).toBe(1);
    expect(await pageRow(late)).toMatchObject({
      text: "Invented ferry times",
      engine: "tesseract.js-core 7.0.0",
      public: false,
    });
    expect(await note(late)).toBeUndefined();
  });

  it("keeps each site's OCR languages, set only by people who manage the site", async () => {
    const url = `/api/sites/${w.a1}/ocr-languages`;
    expect((await send("GET", url, "reader")).json()).toEqual({ languages: "eng" });
    expect((await send("PUT", url, "cataloger", { languages: "eng+spa" })).statusCode).toBe(403);
    const other = await send("GET", url, "other");
    const unknown = await send("GET", `/api/sites/${newSiteId()}/ocr-languages`, "cataloger");
    const stranger = await send("GET", url, "stranger");
    expect(other.statusCode).toBe(404);
    expect(unknown.body).toBe(other.body);
    expect(stranger.body).toBe(other.body);
    expect((await send("PUT", url, "manager", { languages: "eng+eng" })).statusCode).toBe(422);
    const set = await send("PUT", url, "manager", { languages: ["spa", "eng"] });
    expect(set.statusCode, set.body).toBe(200);
    expect(set.json()).toEqual({ languages: "spa+eng" });
    expect((await send("GET", url, "cataloger")).json()).toEqual({ languages: "spa+eng" });
    // A page added on the site is read in its languages, as far as the engine has them.
    const page = await upload(ids.ledger ?? "", pngOf(52, 20, new Uint8Array([5])), "es.png");
    await onlyNotes(page);
    const stand = standIn(
      () => ({ ok: true, pages: [{ page: 1, text: "Libro inventado", confidence: 88 }] }),
      ["eng"],
    );
    await pass(stand.engine);
    expect(stand.asked).toEqual(["eng"]);
    expect(await pageRow(page)).toMatchObject({ text: "Libro inventado", languages: "eng" });
  });
});

describe("page text changes in the change log (S-394)", () => {
  it("logs each page read, corrected, published, taken off and removed with its file, with who, scoped by site", async () => {
    const record = await makeAs(w, w.a, w.a1, assetDraft("An invented logged ledger"));
    const file = await upload(record, pngOf(61, 20, new Uint8Array([11])), "logged.png");
    await onlyNotes(file);
    await pass(
      standIn(() => ({
        ok: true,
        pages: [{ page: 1, text: "Invented logged words", confidence: 66 }],
      })).engine,
    );
    const page1 = `${textUrl(record, file)}/1`;
    const put = (as: string, text: Record<string, unknown>, version: number) =>
      send("PUT", page1, as, { text }, { "if-match": `"v${String(version)}"` });
    const corrected = { text: "Invented logged words, checked", languages: "eng" };
    expect((await put("cataloger", corrected, 1)).statusCode).toBe(200);
    expect((await put("root", { ...corrected, public: true }, 2)).statusCode).toBe(200);
    expect((await put("root", { ...corrected, public: false }, 3)).statusCode).toBe(200);
    await w.db.execute(
      sql`DELETE FROM public.stored_files WHERE organization_id = ${w.a}::uuid AND id = ${file}::uuid`,
    );
    const trail = await readAuditTrail(
      w.db,
      w.a,
      { records: [w.a1], people: [] },
      { recordId: record },
    );
    const lines = trail.entries.filter((e) => e.type === "page_text");
    expect(lines.map((e) => [e.kind, e.source, e.public, e.page])).toEqual([
      ["removed_with_file", "person", false, 1],
      ["unpublished", "person", false, 1],
      ["published", "person", true, 1],
      ["replaced", "person", false, 1],
      ["added", "machine", false, 1],
    ]);
    expect(lines.map((e) => e.actor)).toEqual([
      "system:database",
      `user:${w.root}`,
      `user:${w.root}`,
      `user:${w.cataloger}`,
      "system:ocr",
    ]);
    expect(lines[3]).toMatchObject({ recordId: record, fileId: file, length: 30 });
    // Never the text itself.
    expect(JSON.stringify(lines)).not.toContain("Invented logged");
    // Page by page, one line at a time, the same lines in the same order.
    const paged: string[] = [];
    let after: string | undefined;
    for (let i = 0; i < 10; i++) {
      const one = await readAuditTrail(
        w.db,
        w.a,
        { records: [w.a1], people: [] },
        { recordId: record, limit: 1, ...(after === undefined ? {} : { after }) },
      );
      for (const e of one.entries) if (e.type === "page_text") paged.push(e.kind);
      if (one.next === null) break;
      after = one.next;
    }
    expect(paged).toEqual(lines.map((e) => e.kind));
    // Another site's viewer sees none of it.
    const elsewhere = await readAuditTrail(
      w.db,
      w.a,
      { records: [w.a2], people: [] },
      { recordId: record },
    );
    expect(elsewhere.entries.filter((e) => e.type === "page_text")).toEqual([]);
    // Only ever added to, whoever asks.
    await expect(w.db.execute(sql`UPDATE public.file_text_events SET page = 2`)).rejects.toThrow(
      /only ever added to/,
    );
    await expect(w.db.execute(sql`DELETE FROM public.file_text_events`)).rejects.toThrow(
      /only ever added to/,
    );
  });
});

describe("the tesseract command (T-117b)", () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "oculus-t117-cmd-"));
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const script = (name: string, body: string): string => {
    const path = join(dir, name);
    writeFileSync(path, `#!/bin/sh\n${body}\n`);
    chmodSync(path, 0o700);
    return path;
  };

  it("puts a page back together from its TSV, line by line and paragraph by paragraph", () => {
    const row = (
      level: number,
      p: number,
      b: number,
      par: number,
      l: number,
      conf: number,
      t = "",
    ) => [level, p, b, par, l, 1, 0, 0, 1, 1, conf, t].join("\t");
    const tsv = [
      "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
      row(1, 1, 0, 0, 0, -1),
      row(5, 1, 1, 1, 1, 90, "Dear"),
      row(5, 1, 1, 1, 1, 80, "Sir,"),
      row(5, 1, 1, 1, 2, 70, "the\u0007ferry"),
      row(5, 1, 2, 1, 1, 60, "Yours"),
      row(5, 1, 2, 1, 1, -1, " "),
      row(1, 2, 0, 0, 0, -1),
    ].join("\n");
    expect(pagesFromTsv(tsv)).toEqual([
      { page: 1, text: "Dear Sir,\ntheferry\n\nYours", confidence: 75 },
      { page: 2, text: "", confidence: null },
    ]);
    expect(pagesFromTsv("")).toEqual([]);
  });

  it("runs without a shell or Oculus's settings, and is killed past its time limit", async () => {
    const page = join(dir, "page; touch injected");
    writeFileSync(page, "x");
    const echo = script(
      "echo-env",
      'printf "level\\tpage_num\\tb\\tp\\tl\\tw\\tl\\tt\\tw\\th\\tconf\\ttext\\n"\n' +
        'printf "5\\t1\\t1\\t1\\t1\\t1\\t0\\t0\\t1\\t1\\t90\\t[%s][%s][%s]\\n" "$OCULUS_DATABASE_URL" "$OMP_THREAD_LIMIT" "$1"',
    );
    const env = { OCULUS_TESSERACT: echo, OCULUS_DATABASE_URL: "postgresql://invented-secret" };
    const read = await readPageImage(env, page, "eng");
    expect(read).toEqual({
      ok: true,
      pages: [{ page: 1, text: `[][1][${page}]`, confidence: 90 }],
    });
    const slow = script("slow", "sleep 5");
    const started = Date.now();
    expect(
      await readPageImage({ OCULUS_TESSERACT: slow }, page, "eng", { timeoutMs: 300 }),
    ).toEqual({ ok: false, code: "timeout" });
    expect(Date.now() - started).toBeLessThan(4000);
    const refuses = script("refuses", "exit 1");
    expect(await readPageImage({ OCULUS_TESSERACT: refuses }, page, "eng")).toEqual({
      ok: false,
      code: "unreadable",
    });
    expect(await readPageImage({ OCULUS_TESSERACT: echo }, page, "eng; rm")).toEqual({
      ok: false,
      code: "failed",
    });
    expect(await readPageImage({ OCULUS_OCR: "off" }, page, "eng")).toEqual({
      ok: false,
      code: "failed",
    });
  });
});

describe("OCR on more than one server (S-415)", () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "oculus-s415-"));
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const script = (name: string, body: string): string => {
    const path = join(dir, name);
    writeFileSync(path, `#!/bin/sh\n${body}\n`);
    chmodSync(path, 0o700);
    return path;
  };

  it("claims each note for one pass, so a second server passes over it until it is done", async () => {
    const a = await upload(ids.ledger ?? "", pngOf(70, 20, new Uint8Array([21])), "claim-a.png");
    const b = await upload(ids.ledger ?? "", pngOf(71, 20, new Uint8Array([22])), "claim-b.png");
    await onlyNotes(a, b);
    const types = ["image/png"];
    // Two servers asking at the same moment get different notes.
    const [first, second] = await Promise.all([
      wantedFileTexts(w.db, types, 1, 3_600_000),
      wantedFileTexts(w.db, types, 1, 3_600_000),
    ]);
    expect([first[0]?.fileId, second[0]?.fileId].sort()).toEqual([a, b].sort());
    expect(await wantedFileTexts(w.db, types, 10, 3_600_000)).toEqual([]);
    // Released (a pass stopping), a note can be taken again; a lapsed claim too.
    await releaseWantedFileTexts(w.db, first);
    expect((await wantedFileTexts(w.db, types, 10, 3_600_000, 1)).map((x) => x.fileId)).toEqual([
      first[0]?.fileId,
    ]);
    await new Promise((r) => setTimeout(r, 20));
    expect((await wantedFileTexts(w.db, types, 10, 3_600_000)).length).toBe(1);
    // A person's new request clears the claim; marking a note clears it too.
    await send("POST", `${textUrl(ids.ledger ?? "", a)}/read`, "cataloger", { read: {} });
    await send("POST", `${textUrl(ids.ledger ?? "", b)}/read`, "cataloger", { read: {} });
    const again = await wantedFileTexts(w.db, types, 10, 3_600_000);
    expect(again.map((x) => x.fileId).sort()).toEqual([a, b].sort());
    expect(await wantedFileTexts(w.db, types, 10, 3_600_000)).toEqual([]);
    const [one] = again;
    if (one !== undefined) await markWantedFileText(w.db, one, "failed");
    const [row] = await w.db.rows<{ claimed_until: string | null }>(
      sql`SELECT claimed_until FROM public.file_text_wanted WHERE file_id = ${one?.fileId ?? ""}::uuid`,
    );
    expect(row?.claimed_until).toBeNull();
    // The whole pass reads them as before.
    await onlyNotes();
    // Two files being read are enough for one install, whichever run or server asks (S-1721).
    const more: string[] = [];
    for (const n of [23, 24, 25]) {
      more.push(
        await upload(
          ids.ledger ?? "",
          pngOf(50 + n, 20, new Uint8Array([n])),
          `more-${String(n)}.png`,
        ),
      );
    }
    await onlyNotes(...more);
    const reading = [
      ...(await wantedFileTexts(w.db, types, 1, 3_600_000)),
      ...(await wantedFileTexts(w.db, types, 1, 3_600_000)),
    ];
    expect(reading).toHaveLength(2);
    expect(await wantedFileTexts(w.db, types, 1, 3_600_000)).toEqual([]);
    await releaseWantedFileTexts(w.db, reading.slice(0, 1));
    expect(await wantedFileTexts(w.db, types, 1, 3_600_000)).toHaveLength(1);
    await onlyNotes();
  });

  it("looks at only the notes it may read, by its partial index", async () => {
    const plan = await w.db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL enable_seqscan = off`);
      return tx.rows<{ "QUERY PLAN": string }>(sql`EXPLAIN SELECT 1 FROM public.file_text_wanted w
        WHERE (w.problem IS NULL OR w.problem IN ('failed', 'timeout'))
        ORDER BY w.backlog, w.requested_at, w.organization_id, w.file_id LIMIT 4`);
    });
    expect(plan.map((r) => r["QUERY PLAN"]).join("\n")).toContain("file_text_wanted_readable");
  });

  it("caps the command's memory where the host has prlimit, and tells running out from a bad image", async () => {
    const page = join(dir, "capped.png");
    writeFileSync(page, "x");
    const limit = script(
      "limit",
      'printf "level\\tpage_num\\tb\\tp\\tl\\tw\\tl\\tt\\tw\\th\\tconf\\ttext\\n"\nprintf "5\\t1\\t1\\t1\\t1\\t1\\t0\\t0\\t1\\t1\\t90\\t%s\\n" "$(ulimit -v)"',
    );
    const prlimit = prlimitCommand();
    const read = await readPageImage(
      { OCULUS_TESSERACT: limit, OCULUS_OCR_MEMORY_MB: "300" },
      page,
      "eng",
    );
    expect(read.ok && read.pages[0]?.text).toBe(
      prlimit === undefined ? "unlimited" : String(300 * 1024),
    );
    const starved = script(
      "starved",
      'echo "Error in pixCreateNoInit: pixdata_malloc fail for data" >&2\nexit 1',
    );
    if (prlimit !== undefined) {
      expect(await readPageImage({ OCULUS_TESSERACT: starved }, page, "eng")).toEqual({
        ok: false,
        code: "too_large",
      });
    }
    // The command gone since it was found: nothing said about the image (S-1727).
    expect(await readPageImage({ OCULUS_TESSERACT: join(dir, "gone") }, page, "eng")).toEqual({
      ok: false,
      code: "failed",
    });
    // With no cap, the same exit is the image's.
    expect(
      await readPageImage({ OCULUS_TESSERACT: starved }, page, "eng", { prlimit: null }),
    ).toEqual({ ok: false, code: "unreadable" });
    expect(
      await readPageImage({ OCULUS_TESSERACT: limit, OCULUS_OCR_MEMORY_MB: "64" }, page, "eng"),
    ).toEqual({ ok: false, code: "failed" });
  });
});

describe("page text in search and on the public sites (T-117e)", () => {
  it("finds a record by its pages' words, only for people who may see it", async () => {
    const search = async (who: UserId, words: string) =>
      ok(
        await w.service.searchRecords({ organizationId: w.a, actor: actorOf(who) }, words),
      ).hits.map((h) => h.recordId);
    expect(await search(w.cataloger, "checked ferry")).toContain(ids.ledger);
    expect(await search(w.reader, "inventado")).toContain(ids.ledger);
    expect(await search(w.other, "inventado")).not.toContain(ids.ledger);
    expect(await search(w.cataloger, "nowordlikethis")).not.toContain(ids.ledger);
  });

  it("gives the public only pages marked public, of files the site serves, through the public reader", async () => {
    const asset = ids.ledger ?? "";
    const read = () => readPublicPageTexts(reader, w.a, w.a1, asset as never, { maxChars: 1000 });
    // A draft's text: none, even marked public.
    await w.db.execute(sql`UPDATE public.file_texts SET public = true
      WHERE file_id = ${ids.page ?? ""}::uuid`);
    expect(await read()).toEqual([]);
    await publishAs(w, w.a, asset, 1);
    const shown = await read();
    expect(shown.map((t) => [t.fileId, t.machine])).toEqual([[ids.page, false]]);
    expect(shown[0]?.text).toBe("Invented ferry ledger, 1921 (checked)");
    // Machine text marked public shows as machine text; the cut holds.
    await w.db.execute(sql`UPDATE public.file_texts SET public = true
      WHERE file_id = ${ids.second ?? ""}::uuid`);
    const both = await read();
    expect(both.map((t) => t.machine)).toEqual([false, true]);
    const cut = await readPublicPageTexts(reader, w.a, w.a1, asset as never, { maxChars: 10 });
    expect(cut.map((t) => t.text)).toEqual(["Invented f"]);
    // Another site, and a file a scan found infected: nothing.
    expect(
      await readPublicPageTexts(reader, w.a, w.a2, asset as never, { maxChars: 1000 }),
    ).toEqual([]);
    const [{ sha256 } = { sha256: "" }] = await w.db.rows<{ sha256: string }>(
      sql`SELECT sha256 FROM public.stored_files WHERE id = ${ids.second ?? ""}::uuid`,
    );
    await w.db.transaction(async (tx) => {
      await queueScan(tx, w.a, sha256);
      await recordScanResult(
        tx,
        w.a,
        sha256,
        { state: "infected", signature: "Oculus.Invented.Marker" },
        "system:virus-scan",
        0,
      );
    });
    expect((await read()).map((t) => t.fileId)).toEqual([ids.page]);
    // The public reader still reads no page text itself.
    await expect(reader.rows(sql`SELECT text FROM public.file_texts LIMIT 1`)).rejects.toThrow();
    await expect(
      reader.rows(sql`SELECT file_id FROM public.file_text_wanted LIMIT 1`),
    ).rejects.toThrow();
    // The public search index: the published page's words, and never the rest.
    const counted = await publicTermCountsForStaff(w.db, w.a, w.a1, {
      baseUrl: "http://127.0.0.1/records/",
    });
    if (!counted.ok) throw new Error(JSON.stringify(counted.issues));
    const doc = counted.value.searchDocuments.get(asset);
    expect(doc?.text).toContain("1921 (checked)");
    expect(doc?.text).not.toContain("new invented words");
    expect(doc?.text).not.toContain("Libro inventado");
    // Taking a page off the public side changes the marker, so the next
    // background pass rebuilds the public search (independent review).
    const before = await publicOutputMarker(w.db, w.a);
    await w.db.execute(sql`UPDATE public.file_texts SET public = false
      WHERE file_id = ${ids.page ?? ""}::uuid`);
    expect(await publicOutputMarker(w.db, w.a)).not.toBe(before);
  });

  it("shows the item page's text, marked when a machine read it, as plain text", () => {
    const recordId = "0b0e0c4a-1111-4222-8333-444455556666";
    const file = "1b0e0c4a-1111-4222-8333-444455556666";
    const look = { ...DEFAULT_LOOK, siteName: "Invented Society", logo: undefined };
    const body = itemPage(look, {
      id: `https://archive.example.org/records/${recordId}`,
      recordId,
      dublinCore: { title: ["An invented ledger"] },
      files: [
        { id: file, url: `/records/${recordId}/files/${file}`, size: 10, mediaType: "image/png" },
      ],
      pageTexts: [
        {
          fileId: file,
          page: 1,
          text: "Line one <script>alert(1)</script>\nLine two\n\nNext",
          machine: true,
        },
      ],
    }).body;
    expect(body).toContain("Text of this page");
    expect(body).toContain("Read by machine; may contain mistakes.");
    expect(body).not.toContain("<script>alert(1)");
    expect(body).toContain("&lt;script&gt;");
    expect(body).toMatch(/Line one[^<]*<\/?[^>]*>[\s\S]*Line two/);
    const checked = itemPage(look, {
      id: `https://archive.example.org/records/${recordId}`,
      recordId,
      dublinCore: { title: ["An invented ledger"] },
      files: [],
      pageTexts: [{ fileId: file, page: 1, text: "Checked words", machine: false }],
    }).body;
    expect(checked).toContain("Checked words");
    expect(checked).not.toContain("Read by machine");
    const none = itemPage(look, {
      id: `https://archive.example.org/records/${recordId}`,
      recordId,
      dublinCore: { title: ["An invented ledger"] },
      files: [],
    }).body;
    expect(none).not.toContain("Text of this page");
  });
});
