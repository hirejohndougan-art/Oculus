// Which copies are made from each format (S-592, D-772): a system manager's
// rule makes a TIFF, a PDF/A, a JPEG or a WebP from every file of the format,
// in the background job only, each with a PREMIS event naming the program,
// its version and the copy's checksum; a copy that needs a program the
// server hasn't got waits until it has; a rule changed replaces the copy; a
// program's failure is said and tried again later; the original never
// changes. Ghostscript and LibreOffice are stand-ins here. Every file and
// name is invented.
import { createHash } from "node:crypto";
import {
  existsSync,
  fstatSync,
  mkdtempSync,
  readFileSync,
  readSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import jpeg from "jpeg-js";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type RecordId } from "@oculus/core";
import type { ConversionTools } from "@oculus/core/normalization";
import { sql } from "@oculus/db";
import { fileHistory } from "@oculus/db/on-demand";
import {
  createService,
  createThumbnailRenderer,
  openFileStore,
  type FileStore,
  type RecordService,
  type ThumbnailRenderer,
} from "@oculus/service";
import { runOperatorTool } from "@oculus/service/operator-tool";
import type { FastifyInstance } from "fastify";
import { LZW_PATTERN, TECHNICAL_FIXTURES } from "../../core/src/technical-metadata.fixtures.js";
import { actorOf } from "../../service/src/people.fixtures.js";
import { THUMBNAIL_LIMITS, decodeImage } from "../../service/src/thumbnail-worker.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { identifyWaitingFormats } from "./format-pass.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, INC, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let dir: string;
let store: FileStore;
let renderer: ThumbnailRenderer;
let service: RecordService;
let app: FastifyInstance;
let asset: RecordId;
let pdf: Buffer;
const tokens: Record<string, string> = {};
const files: Record<string, string> = {};

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const ctx = () => ({ organizationId: w.a, actor: actorOf(w.root) });
const fixture = (name: string) => Buffer.from(TECHNICAL_FIXTURES[name]?.base64 ?? "", "base64");
const PHOTO = fixture("photo.jpg");
const DEEP = fixture("deep.png");
const TIFF = Buffer.from(LZW_PATTERN, "base64");
const RTF = Buffer.from("{\\rtf1 Invented minutes.}");
const CLAIM =
  '<x xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" pdfaid:part="2" pdfaid:conformance="B"/>';
const PDFA = Buffer.from(`%PDF-1.7\n${CLAIM}\n%%EOF\n`);

async function attach(body: Buffer, name: string): Promise<string> {
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield body;
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  const rows = await w.db.rows<{ version: number }>(
    sql`SELECT version FROM public.records WHERE organization_id = ${w.a}::uuid AND id = ${asset}::uuid`,
  );
  const done = await service.attachFile(ctx(), asset, received.file, {
    name,
    expectedVersion: rows[0]?.version ?? 1,
  });
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
  const found = await w.db.rows<{ id: string }>(
    sql`SELECT id::text AS id FROM public.stored_files WHERE original_name = ${name}`,
  );
  return found[0]?.id ?? "";
}

interface Copy {
  role: string;
  sha256: string;
  media_type: string;
  width: number | null;
  height: number | null;
  made_with: string;
}
const copiesOf = (body: Uint8Array): Promise<readonly Copy[]> =>
  w.db.rows<Copy>(sql`
    SELECT role, sha256, media_type, width, height, made_with FROM public.preservation_copies
    WHERE organization_id = ${w.a}::uuid AND source_sha256 = ${sha(body)} ORDER BY role`);
const waitsOf = (body: Uint8Array) =>
  w.db.rows<{ role: string; target: string; reason: string; again: boolean }>(sql`
    SELECT role, target, reason, retry_at < 'infinity' AS again
    FROM public.preservation_copy_waits
    WHERE organization_id = ${w.a}::uuid AND source_sha256 = ${sha(body)} ORDER BY role`);
const bytesOf = (copy: Copy | undefined): Buffer =>
  readFileSync(store.pathFor(w.a, copy?.sha256 ?? ""));

async function call(method: "GET" | "POST", url: string, as: string, body?: unknown) {
  const token = tokens[as] ?? "";
  return app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: w.a1,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "POST"
        ? { [CSRF_HEADER]: csrfTokenFor(token) ?? "", "content-type": "application/json" }
        : {}),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
}
const RULES = "/api/system/preservation/formats/rules";
const rule = async (key: string, master: string | null, access: string | null) => {
  expect((await call("POST", RULES, "root", { key, master, access })).statusCode).toBe(200);
};

/** A stand-in for the operator's programs: writes `out` where the program was told to. */
function programs(out: Buffer, seen: string[][] = []) {
  return (async (command, args, _env, input) => {
    seen.push([command, ...args]);
    if (args[0] === "--version") return "Invented 10.02.1 (2026)";
    const named = args.find((a) => a.startsWith("-sOutputFile="));
    const folder = args[args.indexOf("--outdir") + 1] ?? "";
    // LibreOffice is given a file with no name of its own, in a private folder.
    if (named === undefined) expect(readFileSync(join(folder, "original"))).toEqual(RTF);
    else expect(input.fd).toBeGreaterThan(2);
    await Promise.resolve();
    writeFileSync(named?.slice("-sOutputFile=".length) ?? join(folder, "original.pdf"), out);
    return "";
  }) satisfies typeof runOperatorTool;
}
const TOOLS: ConversionTools = {
  ghostscript: "/opt/invented/gs",
  libreoffice: "/opt/invented/soffice",
};
const LONG = { budgetMs: 60_000 };

beforeAll(async () => {
  w = await makeWorld();
  dir = mkdtempSync(join(tmpdir(), "oculus-normalize-"));
  store = await openFileStore({ dir });
  renderer = createThumbnailRenderer();
  service = createService(w.db, { files: store, thumbnails: renderer });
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
    routes: staffApiRoutes({
      db: w.db,
      service,
      log: () => undefined,
      secondLocationEnv: { OCULUS_GHOSTSCRIPT: "/opt/invented/gs", OCULUS_CWEBP: "cwebp" },
    }),
  });
  tokens.root = (await fullSession(w.db, w.root, w.a)).token;
  tokens.manager = (await fullSession(w.db, w.manager, w.a)).token;
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  pdf = Buffer.from(await doc.save());
  files.photo = await attach(PHOTO, "photo.jpg");
  files.deep = await attach(DEEP, "deep.png");
  files.tiff = await attach(TIFF, "master.tif");
  files.pdf = await attach(pdf, "minutes.pdf");
  files.rtf = await attach(RTF, "minutes.rtf");
  await identifyWaitingFormats({ db: w.db, store, env: {}, budgetMs: 60_000 });
}, 120_000);

afterAll(async () => {
  await app.close();
  await renderer.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

describe("normalization rules (S-592)", () => {
  it("makes nothing of formats that aren't at risk until a rule asks for it", async () => {
    expect(await service.makePreservationCopies(LONG)).toEqual({
      made: 0,
      waiting: 0,
      released: 0,
    });
  });

  it("shows each format's copies and what may be chosen, and the programs the server has", async () => {
    const res = await call("GET", "/api/system/preservation/formats/registry", "root");
    const { formats, tools } = res.json<{
      formats: { key: string; master: string; masters: string[]; masterTool: string | null }[];
      tools: string[];
    }>();
    // A bare name isn't a program set up.
    expect(tools).toEqual(["ghostscript"]);
    const of = (key: string) => formats.find((f) => f.key === key);
    expect(of("fmt/116")).toMatchObject({ master: "tiff", access: "none", ruled: false });
    expect(of("fmt/276")).toMatchObject({
      master: "none",
      masters: ["none", "pdfa"],
      masterTool: "ghostscript",
    });
    expect(of("fmt/134")).toMatchObject({ masters: ["none"], accessKinds: ["none"] });
  });

  it("takes a rule only from a system manager, and only one that can be done", async () => {
    const good = { key: "fmt/276", master: "pdfa", access: "none" };
    expect((await call("POST", RULES, "manager", good)).statusCode).toBe(403);
    for (const bad of [
      { ...good, master: "tiff" },
      { ...good, access: "jpeg" },
      { ...good, key: "fmt/353", master: "tiff" },
      { ...good, key: "fmt/99999" },
      { ...good, key: "PDF" },
      { ...good, master: null },
      { key: "fmt/276" },
    ]) {
      expect((await call("POST", RULES, "root", bad)).statusCode).toBe(422);
    }
  });

  it("makes a TIFF to keep and a JPEG to look at from a photo, each in its history", async () => {
    const formats = await w.db.rows<{ puid: string }>(
      sql`SELECT puid FROM public.file_formats WHERE sha256 = ${sha(PHOTO)}`,
    );
    await rule(formats[0]?.puid ?? "", "tiff", "jpeg");
    expect(await service.makePreservationCopies(LONG)).toMatchObject({ made: 2, waiting: 0 });
    const [access, master] = await copiesOf(PHOTO);
    expect(access).toMatchObject({
      role: "access",
      media_type: "image/jpeg",
      width: 24,
      height: 16,
      made_with: "oculus-jpeg 1",
    });
    expect(master).toMatchObject({ role: "preservation", media_type: "image/tiff", width: 24 });
    expect(bytesOf(access).subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    expect(bytesOf(master).subarray(0, 4)).toEqual(Buffer.from([0x49, 0x49, 42, 0]));
    // The original's 300 pixels an inch are kept in the TIFF.
    expect(bytesOf(master).includes(Buffer.from([0x30, 0x75, 0, 0, 100, 0, 0, 0]))).toBe(true);
    expect(sha(readFileSync(store.pathFor(w.a, sha(PHOTO))))).toBe(sha(PHOTO));
    const history = await fileHistory(w.db, w.a, asset, files.photo ?? "");
    const events = history?.events.filter((e) => e.type === "migration") ?? [];
    expect(events.map((e) => [e.agent, e.relatedSha256]).sort()).toEqual([
      ["oculus-jpeg 1", access?.sha256],
      ["oculus-tiff 1", master?.sha256],
    ]);
    const kept = events.find((e) => e.agent === "oculus-tiff 1")?.note;
    expect(kept).toMatch(/from the JPEG original\. Not in the copy: what is written inside/);
    expect(history?.accessCopy).toMatchObject({ mediaType: "image/jpeg", width: 24 });
    // Nothing left to do.
    expect((await service.makePreservationCopies(LONG)).made).toBe(0);
  });

  it("downloads each copy by its own name", async () => {
    const base = `/api/records/${asset}/files/${files.photo ?? ""}`;
    const access = await call("GET", `${base}/access-copy`, "root");
    expect(access.statusCode).toBe(200);
    expect(access.headers["content-disposition"]).toContain("photo.access.jpg");
    expect(sha(access.rawPayload)).toBe((await copiesOf(PHOTO))[0]?.sha256);
    const none = await call(
      "GET",
      `/api/records/${asset}/files/${files.rtf ?? ""}/access-copy`,
      "root",
    );
    expect(none.statusCode).toBe(404);
  });

  it("reads a master TIFF for its access copy, and refuses a TIFF that would lose something", async () => {
    await rule("fmt/353", "none", "jpeg");
    await rule("fmt/11", "tiff", "none");
    await rule("fmt/12", "tiff", "none");
    await rule("fmt/13", "tiff", "none");
    expect(await service.makePreservationCopies(LONG)).toMatchObject({ made: 1, waiting: 1 });
    expect(await copiesOf(TIFF)).toMatchObject([{ role: "access", width: 48, height: 32 }]);
    // 16 bits a colour don't fit a baseline TIFF: never cut down in silence.
    expect(await waitsOf(DEEP)).toMatchObject([{ reason: "unsupported", again: false }]);
  });

  it("waits for a program the server hasn't got, and makes the copy once it has", async () => {
    await rule("fmt/276", "pdfa", "none");
    await rule("application/rtf", "pdfa", "none");
    expect(await service.makePreservationCopies(LONG)).toMatchObject({ made: 0, waiting: 2 });
    expect(await waitsOf(pdf)).toMatchObject([{ target: "pdfa", reason: "no_tool", again: false }]);
    // Asked again only when the server's programs change.
    expect((await service.makePreservationCopies(LONG)).waiting).toBe(0);
    const seen: string[][] = [];
    const made = await service.makePreservationCopies({
      ...LONG,
      tools: TOOLS,
      run: programs(PDFA, seen),
    });
    expect(made.made).toBe(2);
    expect(await copiesOf(pdf)).toMatchObject([
      { media_type: "application/pdf", width: null, made_with: "ghostscript 10.02.1" },
    ]);
    expect(await waitsOf(pdf)).toEqual([]);
    const gs = seen.find((c) => c[0] === TOOLS.ghostscript && c.includes("-dPDFA=2"));
    expect(gs).toContain("-dSAFER");
    expect(seen.find((c) => c.includes("--headless"))?.join(" ")).toMatch(
      /-env:UserInstallation=file:\/\/\/.* --convert-to pdf --outdir /,
    );
    expect(await copiesOf(RTF)).toMatchObject([{ made_with: "libreoffice 10.02.1" }]);
    const history = await fileHistory(w.db, w.a, asset, files.pdf ?? "");
    expect(history?.events.find((e) => e.type === "migration")?.note).toMatch(
      /^PDF\/A-2b, as the file says of itself; not checked/,
    );
    const res = await call(
      "GET",
      `/api/records/${asset}/files/${files.pdf ?? ""}/preservation-copy`,
      "root",
    );
    expect(res.headers["content-disposition"]).toContain("minutes.preservation.pdf");
    // Nothing of it is left in the temporary folder.
    expect(readdirSync(tmpdir()).filter((n) => n.startsWith("oculus-copy-"))).toEqual([]);
  });

  it("keeps only what says it is PDF/A, and tries a failure again later", async () => {
    const other = Buffer.from("{\\rtf1 More invented minutes.}");
    await attach(other, "more.rtf");
    await identifyWaitingFormats({ db: w.db, store, env: {}, budgetMs: 60_000 });
    const plain: typeof runOperatorTool = async (_command, args) => {
      if (args[0] === "--version") return "";
      const folder = args[args.indexOf("--outdir") + 1] ?? "";
      await Promise.resolve();
      writeFileSync(join(folder, "original.pdf"), "%PDF-1.7\n%%EOF\n");
      return "";
    };
    expect(
      await service.makePreservationCopies({ ...LONG, tools: TOOLS, run: plain }),
    ).toMatchObject({ made: 0, waiting: 1 });
    expect(await waitsOf(other)).toMatchObject([{ reason: "tool_failed", again: true }]);
    expect(await copiesOf(other)).toEqual([]);
    await w.db.execute(sql`DELETE FROM public.preservation_copy_waits`);
    // Closing in the middle says nothing of the file.
    const stop = new AbortController();
    const closing: typeof runOperatorTool = () => {
      stop.abort();
      return Promise.reject(new Error("killed"));
    };
    await service.makePreservationCopies({
      ...LONG,
      tools: TOOLS,
      run: closing,
      signal: stop.signal,
    });
    expect(await waitsOf(other)).toEqual([]);
  });

  it("replaces the access copy when the rule asks for another kind, and logs the old one's going", async () => {
    const [before] = await copiesOf(TIFF);
    await rule("fmt/353", "none", "webp");
    const real = existsSync("/usr/bin/cwebp");
    const webp: typeof runOperatorTool = real
      ? runOperatorTool
      : (_command, args) => {
          if (args[0] === "-version") return Promise.resolve("1.3.2\n");
          writeFileSync(args[args.indexOf("-o") + 1] ?? "", fixture("pic.webp"));
          return Promise.resolve("");
        };
    // The copy stays until the new one is there.
    await service.makePreservationCopies(LONG);
    expect((await copiesOf(TIFF))[0]?.sha256).toBe(before?.sha256);
    const tools = { cwebp: "/usr/bin/cwebp" };
    await service.makePreservationCopies({ ...LONG, tools, run: webp });
    const after = await copiesOf(TIFF);
    expect(after).toMatchObject([{ role: "access", media_type: "image/webp", width: 48 }]);
    expect(after[0]?.made_with).toMatch(/^cwebp [0-9.]+$/);
    expect(bytesOf(after[0]).subarray(8, 12).toString()).toBe("WEBP");
    const events = await w.db.rows<{ kind: string }>(sql`
      SELECT kind FROM public.preservation_copy_events
      WHERE sha256 = ${before?.sha256 ?? ""} ORDER BY occurred_at DESC LIMIT 1`);
    expect(events).toEqual([{ kind: "removed" }]);
  });

  it("keeps the copies made when a rule goes, and counts each kind on the report", async () => {
    await rule("fmt/353", null, null);
    await service.makePreservationCopies(LONG);
    expect(await copiesOf(TIFF)).toHaveLength(1);
    const report = await service.formatReport(ctx());
    expect(report.ok && report.value.copies).toMatchObject({ copies: 1, documents: 2, access: 2 });
  });

  it("turns a photo stored on its side the right way up, whatever copy it is (S-1664)", async () => {
    // Red on the left and blue on the right as stored; EXIF says a quarter turn clockwise.
    const data = Buffer.alloc(24 * 16 * 4, 255);
    for (let i = 0; i < 24 * 16; i++) {
      data.set(i % 24 < 12 ? [255, 0, 0] : [0, 0, 255], i * 4);
    }
    const plain = jpeg.encode({ width: 24, height: 16, data }, 95).data;
    const exif = Buffer.from(
      "ffe100224578696600004d4d002a00000008000101120003000000010006000000000000",
      "hex",
    );
    const photo = Buffer.concat([plain.subarray(0, 2), exif, plain.subarray(2)]);
    await attach(photo, "phone.jpg");
    await identifyWaitingFormats({ db: w.db, store, env: {}, budgetMs: 60_000 });
    const [format] = await w.db.rows<{ puid: string }>(
      sql`SELECT puid FROM public.file_formats WHERE sha256 = ${sha(photo)}`,
    );
    const key = format?.puid ?? "";
    /** Upright: 16 wide and 24 high, red above blue. */
    const upright = (picture: { width: number; height: number; data: Uint8Array }) => {
      expect([picture.width, picture.height]).toEqual([16, 24]);
      const at = (x: number, y: number) => [...picture.data.subarray((y * 16 + x) * 4)].slice(0, 3);
      const [red, , notBlue] = at(8, 3);
      const [notRed, , blue] = at(8, 20);
      expect(red).toBeGreaterThan(200);
      expect(notBlue).toBeLessThan(60);
      expect(blue).toBeGreaterThan(200);
      expect(notRed).toBeLessThan(60);
    };

    await rule(key, "tiff", "jpeg");
    await service.makePreservationCopies(LONG);
    const [access, master] = await copiesOf(photo);
    expect(access).toMatchObject({ media_type: "image/jpeg", width: 16, height: 24 });
    upright(jpeg.decode(bytesOf(access)));
    // The master keeps the pixels as they were taken, and says how to turn them (tag 274: 6).
    expect(master).toMatchObject({ media_type: "image/tiff", width: 24, height: 16 });
    expect(bytesOf(master).includes(Buffer.from([0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0]))).toBe(
      true,
    );
    // A TIFF that says so is turned for its own access copy.
    const scan = Buffer.concat([bytesOf(master), Buffer.from([0])]);
    await attach(scan, "phone.tif");
    await identifyWaitingFormats({ db: w.db, store, env: {}, budgetMs: 60_000 });
    await rule("fmt/353", "none", "jpeg");
    await service.makePreservationCopies(LONG);
    const [ofScan] = await copiesOf(scan);
    expect(ofScan).toMatchObject({ media_type: "image/jpeg", width: 16, height: 24 });
    upright(jpeg.decode(bytesOf(ofScan)));

    // cwebp turns nothing itself: it is given the picture turned. It keeps only the colours' profile.
    const given: { args: readonly string[]; input: Buffer }[] = [];
    const real = existsSync("/usr/bin/cwebp");
    const webp: typeof runOperatorTool = async (command, args, env, input, limits) => {
      if (args[0] === "-version") return "1.3.2";
      if (input.fd !== undefined) {
        const whole = Buffer.alloc(fstatSync(input.fd).size);
        readSync(input.fd, whole, 0, whole.length, 0);
        given.push({ args, input: whole });
      }
      if (real) return runOperatorTool(command, args, env, input, limits);
      writeFileSync(args[args.indexOf("-o") + 1] ?? "", fixture("pic.webp"));
      return "";
    };
    await rule(key, "tiff", "webp");
    const tools = { cwebp: "/usr/bin/cwebp" };
    await service.makePreservationCopies({ ...LONG, tools, run: webp });
    const turned = (await copiesOf(photo)).find((c) => c.role === "access");
    expect(turned).toMatchObject({ media_type: "image/webp", width: 16, height: 24 });
    const last = given.filter((g) => g.input.subarray(1, 4).toString() === "PNG").at(-1);
    expect(last?.args.join(" ")).toContain("-metadata icc");
    if (real) upright(decodeImage("image/png", last?.input ?? Buffer.alloc(0), THUMBNAIL_LIMITS));
    await rule(key, null, null);
  });
});

describe("runOperatorTool (S-592)", () => {
  it("kills what a program started, too, when its time is up", async () => {
    const mark = join(dir, "grandchild.txt");
    const started = Date.now();
    await expect(
      runOperatorTool(
        "/bin/sh",
        ["-c", `(sleep 2; echo alive > "$1") & sleep 30`, "sh", mark],
        {},
        {},
        { timeoutMs: 300 },
      ),
    ).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(5_000);
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    expect(existsSync(mark)).toBe(false);
  });

  it("takes an exit code it was told counts", async () => {
    const run = (alsoOk?: number[]) =>
      runOperatorTool(
        "/bin/sh",
        ["-c", "echo said; exit 3"],
        {},
        alsoOk === undefined ? {} : { alsoOk },
        { timeoutMs: 5_000 },
      );
    await expect(run()).rejects.toThrow();
    expect(await run([3])).toBe("said\n");
  });
});
