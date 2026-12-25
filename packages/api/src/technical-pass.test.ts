// Stored files' technical metadata (S-591, D-771): the background pass reads
// each identified content once with Oculus's own readers and the operator's
// programs that are set up, says what it couldn't read, fills older files
// after new ones, reads a file again when a program is added, never reads a
// content its virus scan hasn't found clean, stops at its budget, and drops
// a result when no record file holds the content. Staff who may list the
// file's record read it; nobody else learns of it. Real programs run where
// the test machine has them. Every file and name is invented.
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  openSync,
  rmSync,
  writeFileSync,
  closeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type RecordId } from "@oculus/core";
import { queueScan, sql } from "@oculus/db";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { TECHNICAL_FIXTURES } from "../../core/src/technical-metadata.fixtures.js";
import { actorOf } from "../../service/src/people.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { identifyWaitingFormats } from "./format-pass.js";
import { buildServer } from "./server.js";
import { SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, INC, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";
import {
  describeWaitingContents,
  runTool,
  technicalTools,
  toolAnswer,
  type TechnicalPassOptions,
} from "./technical-pass.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let dir: string;
let store: FileStore;
let service: RecordService;
let app: FastifyInstance;
let asset: RecordId;
let pdf: Buffer;
const tokens: Record<string, string> = {};

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const ctx = () => ({ organizationId: w.a, actor: actorOf(w.root) });
const PHOTO = Buffer.from(TECHNICAL_FIXTURES["photo.jpg"]?.base64 ?? "", "base64");
const TIFF = Buffer.from(TECHNICAL_FIXTURES["three.tif"]?.base64 ?? "", "base64");
/** Lets the pass read every file the test means it to. */
const pass = (options: Partial<TechnicalPassOptions> = {}) =>
  describeWaitingContents({ db: w.db, store, env: {}, budgetMs: 60_000, ...options });

async function version(): Promise<number> {
  const rows = await w.db.rows<{ version: number }>(
    sql`SELECT version FROM public.records WHERE organization_id = ${w.a}::uuid AND id = ${asset}::uuid`,
  );
  return rows[0]?.version ?? 1;
}

async function attach(body: Buffer, name: string): Promise<string> {
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield body;
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  const done = await service.attachFile(ctx(), asset, received.file, {
    name,
    expectedVersion: await version(),
  });
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
  const rows = await w.db.rows<{ id: string }>(
    sql`SELECT id::text AS id FROM public.stored_files WHERE sha256 = ${sha(body)} AND original_name = ${name}`,
  );
  return rows[0]?.id ?? "";
}

/** Attached, with its format known. */
async function stored(body: Buffer, name: string): Promise<string> {
  const id = await attach(body, name);
  await identifyWaitingFormats({ db: w.db, store, env: {}, budgetMs: 60_000 });
  return id;
}

interface Row {
  metadata: Record<string, unknown>;
  readers: string[];
  tried: string[];
}
async function rowOf(body: Uint8Array): Promise<Row | undefined> {
  const rows = await w.db.rows<Row>(sql`
    SELECT metadata, readers, tried FROM public.file_technical_metadata
    WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(body)}`);
  return rows[0];
}

async function technical(fileId: string, as: string) {
  const res = await app.inject({
    method: "GET",
    url: `/api/records/${asset}/files/${fileId}/technical`,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: w.a1,
      cookie: `${OCULUS_COOKIES.session}=${tokens[as] ?? ""}`,
    },
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

beforeAll(async () => {
  w = await makeWorld();
  dir = mkdtempSync(join(tmpdir(), "oculus-technical-"));
  store = await openFileStore({ dir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  asset = (await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/tiff",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
    title: "An invented scan",
  })) as RecordId;
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service, log: () => undefined }),
  });
  tokens.root = (await fullSession(w.db, w.root, w.a)).token;
  tokens.none = (await fullSession(w.db, w.other, w.a)).token;
  const doc = await PDFDocument.create();
  doc.setTitle("Minutes of 1928");
  doc.setAuthor("Invented Secretary");
  for (let i = 0; i < 3; i++) doc.addPage([200, 200]);
  pdf = Buffer.from(await doc.save());
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

describe("the technical metadata pass (S-591)", () => {
  it("reads each content once with Oculus's own readers, a PDF's pages among them", async () => {
    // Not identified yet: it waits for the format pass.
    const early = await attach(PHOTO, "early.jpg");
    expect(await pass()).toEqual({ read: 0, unreadable: 0, dropped: 0 });
    expect((await technical(early, "root")).json).toEqual({ technical: null });
    await stored(PHOTO, "same-photo-again.jpg");
    await stored(pdf, "minutes.pdf");
    await stored(Buffer.from("Invented notes.\n"), "notes.txt");
    expect(await pass()).toEqual({ read: 3, unreadable: 0, dropped: 0 });
    expect(await rowOf(PHOTO)).toMatchObject({
      metadata: { image: { width: 24, height: 16 }, unread: [] },
      readers: ["oculus-technical 1"],
      tried: ["oculus-technical 1"],
    });
    expect((await rowOf(pdf))?.metadata).toMatchObject({
      document: {
        pages: 3,
        version: "1.7",
        title: "Minutes of 1928",
        author: "Invented Secretary",
      },
      unread: [],
    });
    expect((await rowOf(Buffer.from("Invented notes.\n")))?.metadata).toEqual({ unread: [] });
    // Nothing is left.
    expect((await pass()).read).toBe(0);
  });

  it("asks the operator's programs once they are set up, and reads older files again for them", async () => {
    const asked: string[] = [];
    const run: TechnicalPassOptions["run"] = (command, args, fd) => {
      asked.push(`${command} ${String(args.at(-1))}`);
      expect(fd).toBeGreaterThan(2);
      return Promise.resolve(
        JSON.stringify([
          {
            "ExifTool:ExifToolVersion": 12.76,
            "File:MIMEType": asked.length === 1 ? "image/jpeg" : "application/pdf",
            "XMP-dc:Creator": "Bea Invented",
            "PDF:PageCount": 4,
          },
        ]),
      );
    };
    const env = {
      OCULUS_EXIFTOOL: "/opt/invented/exiftool",
      OCULUS_FFPROBE: "/opt/invented/ffprobe",
    };
    expect((await pass({ env, run })).read).toBe(3);
    // The photo and the PDF, never the text file; ffprobe had nothing to read.
    expect(asked).toEqual(["/opt/invented/exiftool -", "/opt/invented/exiftool -"]);
    const row = await rowOf(PHOTO);
    expect(row).toMatchObject({
      metadata: {
        image: { width: 24 },
        embedded: { xmp: { "dc:Creator": "Bea Invented" }, iptc: { City: "Inventedville" } },
      },
      readers: ["oculus-technical 1", "exiftool 12.76"],
      tried: ["oculus-technical 1", "exiftool", "ffprobe"],
    });
    expect((await pass({ env, run })).read).toBe(0);
    // Fewer programs than before is no reason to read again.
    expect((await pass()).read).toBe(0);
  });

  it("keeps its own answer when a program fails, says so, and lets a failing one rest", async () => {
    const files = [1, 2, 3, 4].map((n) => Buffer.concat([TIFF, Buffer.from([n])]));
    for (const [n, body] of files.entries()) await attach(body, `three-${String(n)}.tif`);
    await identifyWaitingFormats({ db: w.db, store, env: {}, budgetMs: 60_000 });
    let runs = 0;
    const env = { OCULUS_EXIFTOOL: "/opt/invented/exiftool" };
    const failing: TechnicalPassOptions["run"] = () => {
      runs++;
      return Promise.reject(new Error("invented failure"));
    };
    expect((await pass({ env, run: failing })).read).toBe(4);
    expect(runs).toBe(3);
    const rows = await Promise.all(files.map(rowOf));
    for (const row of rows) expect(row?.metadata).toMatchObject({ image: { pages: 3 } });
    expect(
      rows.filter((r) => JSON.stringify(r?.metadata.unread).includes("tool_failed")),
    ).toHaveLength(3);
    // The fourth still has its turn to come.
    expect(rows.filter((r) => r?.tried.includes("exiftool") !== true)).toHaveLength(1);
    expect((await pass({ env, run: () => Promise.resolve("[{}]") })).read).toBe(1);
  });

  it("never reads a content its virus scan hasn't found clean, and stops at its budget", async () => {
    const pending = Buffer.concat([PHOTO, Buffer.from("waits for its scan")]);
    await stored(pending, "pending.jpg");
    await w.db.transaction((tx) => queueScan(tx, w.a, sha(pending)));
    expect((await pass()).read).toBe(0);
    expect(await rowOf(pending)).toBeUndefined();
    const late = Buffer.concat([PHOTO, Buffer.from("late")]);
    await stored(late, "late.jpg");
    expect((await pass({ budgetMs: 500 })).read).toBe(0);
    const stop = new AbortController();
    stop.abort();
    expect((await pass({ signal: stop.signal })).read).toBe(0);
    expect((await pass()).read).toBe(1);
  });

  it("waits with a copy it can't read, and says when a PDF is damaged", async () => {
    const gone = Buffer.concat([PHOTO, Buffer.from("gone")]);
    await stored(gone, "gone.jpg");
    rmSync(store.pathFor(w.a, sha(gone)));
    expect(await pass()).toMatchObject({ read: 0, unreadable: 1 });
    expect(await pass()).toMatchObject({ read: 0, unreadable: 0 });
    const broken = Buffer.from("%PDF-1.4\nan invented file with nothing in it\n%%EOF\n");
    await stored(broken, "broken.pdf");
    await pass();
    expect((await rowOf(broken))?.metadata).toEqual({
      document: { version: "1.4" },
      unread: [{ part: "document", why: "damaged" }],
    });
  });

  it("drops what was read once no record file holds the content", async () => {
    const body = Buffer.concat([PHOTO, Buffer.from("to be removed")]);
    const id = await stored(body, "removed.jpg");
    await pass();
    expect(await rowOf(body)).toBeDefined();
    const removed = await service.removeFile(ctx(), asset, id, {
      expectedVersion: await version(),
    });
    expect(removed.ok).toBe(true);
    expect(await pass()).toMatchObject({ dropped: 1 });
    expect(await rowOf(body)).toBeUndefined();
  });
});

describe("reading a file's technical metadata (S-591)", () => {
  it("answers whoever may list the record's files, and nobody else", async () => {
    const rows = await w.db.rows<{ id: string }>(
      sql`SELECT id::text AS id FROM public.stored_files WHERE original_name = 'minutes.pdf'`,
    );
    const id = rows[0]?.id ?? "";
    const found = await technical(id, "root");
    expect(found.status).toBe(200);
    expect(found.json.technical).toMatchObject({ metadata: { document: { version: "1.7" } } });
    expect((await technical(id, "none")).status).toBeGreaterThanOrEqual(403);
    expect((await technical("44444444-4444-4444-8444-444444444444", "root")).status).toBe(404);
  });

  it("counts files read, waiting and read in part on the Formats report", async () => {
    const report = await service.formatReport(ctx());
    expect(report.ok && report.value.technical.read).toBeGreaterThanOrEqual(8);
    expect(report.ok && report.value.technical.waiting).toBe(2);
    expect(report.ok && report.value.technical.incomplete).toBeGreaterThanOrEqual(4);
  });

  it("notes a PDF before reading it, so one that ends the job isn't first again (S-994)", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([120, 120]);
    doc.setSubject("Invented for S-994");
    const body = Buffer.from(await doc.save());
    await stored(body, "noted.pdf");
    const file = sha(body);
    const waits = async () =>
      (
        await w.db.rows(
          sql`SELECT 1 FROM public.file_technical_waits WHERE sha256 = ${file} AND retry_at > clock_timestamp()`,
        )
      ).length;
    let whileRead = -1;
    const watching: FileStore = {
      ...store,
      readContent: async (...args) => {
        if (args[1] === file) whileRead = await waits();
        return store.readContent(...args);
      },
    };
    await pass({ store: watching });
    expect(whileRead).toBe(1);
    expect(await waits()).toBe(0);
  });
});

describe("the operator's programs (S-591)", () => {
  it("takes each only by its full path", () => {
    expect([...technicalTools({})]).toEqual([]);
    expect([
      ...technicalTools({
        OCULUS_EXIFTOOL: " /usr/bin/exiftool ",
        OCULUS_FFPROBE: "ffprobe",
        OCULUS_GHOSTSCRIPT: "off",
      }),
    ]).toEqual([["exiftool", "/usr/bin/exiftool"]]);
  });

  it("runs one with no shell, the file as its input, no secrets, a time limit and an output cap", async () => {
    const script = join(dir, "fake-tool.mjs");
    writeFileSync(
      script,
      `#!${process.execPath}
import { readFileSync } from "node:fs";
const mode = process.argv[2];
if (mode === "hang") setInterval(() => {}, 1000);
else if (mode === "flood") process.stdout.write("x".repeat(3 * 1024 * 1024));
else process.stdout.write(JSON.stringify({ args: process.argv.slice(2), env: Object.keys(process.env), input: readFileSync(0, "utf8") }));
`,
    );
    chmodSync(script, 0o700);
    const input = join(dir, "input.txt");
    writeFileSync(input, "the file");
    const run = async (args: string[], timeoutMs = 20_000) => {
      const fd = openSync(input, "r");
      try {
        return await runTool(
          script,
          args,
          fd,
          { PATH: "/usr/bin:/bin", SECRET: "x" },
          { timeoutMs },
        );
      } finally {
        closeSync(fd);
      }
    };
    const said = JSON.parse(await run(["a file; rm -rf x"])) as { args: string[]; env: string[] };
    expect(said).toMatchObject({ args: ["a file; rm -rf x"], input: "the file" });
    expect(said.env).not.toContain("SECRET");
    await expect(run(["hang"], 300)).rejects.toThrow();
    await expect(run(["flood"])).rejects.toThrow();
  });

  it("reads Ghostscript's count, and nothing else it prints", () => {
    expect(toolAnswer("ghostscript", "pages 12\n")?.found).toEqual({ document: { pages: 12 } });
    expect(toolAnswer("ghostscript", "Error: /undefined in pages")).toBeUndefined();
    expect(toolAnswer("ghostscript", "pages 0\n")).toBeUndefined();
    expect(toolAnswer("exiftool", "not JSON")).toBeUndefined();
  });

  it("gets the same facts from the real programs, where this machine has them", async () => {
    const named = {
      OCULUS_EXIFTOOL: "/usr/bin/exiftool",
      OCULUS_FFPROBE: "/usr/bin/ffprobe",
      OCULUS_GHOSTSCRIPT: "/usr/bin/gs",
    };
    const env = Object.fromEntries(Object.entries(named).filter(([, path]) => existsSync(path)));
    const here = Buffer.concat([PHOTO, Buffer.from("real programs")]);
    await stored(here, "real.jpg");
    // A playlist that names a file on the server: never followed.
    const list = Buffer.from("#EXTM3U\n#EXTINF:1,\nfile:///etc/hostname\n");
    await stored(list, "list.m3u8");
    await pass({ env });
    const row = await rowOf(here);
    expect(row?.metadata).toMatchObject({
      image: { width: 24, height: 16, bitsPerSample: 8 },
      embedded: { iptc: { City: "Inventedville" } },
      unread: [],
    });
    expect(row?.readers).toHaveLength(env.OCULUS_EXIFTOOL === undefined ? 1 : 2);
    if (env.OCULUS_GHOSTSCRIPT !== undefined) {
      // Exiftool set aside, so the pages are Ghostscript's to count.
      await w.db.execute(
        sql`DELETE FROM public.file_technical_metadata WHERE sha256 = ${sha(pdf)}`,
      );
      await pass({ env: { OCULUS_GHOSTSCRIPT: env.OCULUS_GHOSTSCRIPT } });
      expect(await rowOf(pdf)).toMatchObject({
        metadata: { document: { pages: 3 } },
        readers: ["oculus-technical 1", "ghostscript"],
      });
    }
  });
});
