// Format identification (T-144b1, D-543): the background pass identifies
// every stored content with no result (by the built-in table, or by an
// operator's Siegfried when one is named), once per content however many
// files hold it, never a content a virus scan hasn't found clean, and
// within its time budget; the Formats report counts by format and risk and
// names the contents at risk; "identify again" queues them; only system
// managers see any of it. Every file and name is invented.
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type RecordId } from "@oculus/core";
import { queueScan, sql } from "@oculus/db";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { actorOf } from "../../service/src/people.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import {
  identifyWaitingFormats,
  runSiegfried,
  siegfriedCommand,
  SiegfriedSettingError,
} from "./format-pass.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, INC, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let dir: string;
let tempRoot: string;
let store: FileStore;
let service: RecordService;
let app: FastifyInstance;
let asset: RecordId;
let other: RecordId;
const tokens: Record<string, string> = {};

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const ctx = () => ({ organizationId: w.a, actor: actorOf(w.root) });

async function attach(body: Buffer, name: string, to: RecordId = asset): Promise<void> {
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield body;
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  const version = (
    await w.db.rows<{ version: number }>(
      sql`SELECT version FROM public.records WHERE organization_id = ${w.a}::uuid AND id = ${to}::uuid`,
    )
  )[0]?.version;
  const done = await service.attachFile(ctx(), to, received.file, {
    name,
    expectedVersion: version ?? 1,
  });
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
}

interface Row {
  puid: string | null;
  name: string;
  risk: string;
  identifier: string;
  requested_at: string | null;
}

async function formatOf(body: Buffer): Promise<Row | undefined> {
  const rows = await w.db.rows<Row>(sql`
    SELECT puid, name, risk, identifier, requested_at::text AS requested_at
    FROM public.file_formats WHERE organization_id = ${w.a}::uuid AND sha256 = ${sha(body)}`);
  return rows[0];
}

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from([0, 0, 0, 13]),
  Buffer.from("IHDR"),
  Buffer.alloc(17),
  Buffer.from([0, 0, 0, 4]),
  Buffer.from("iTXt"),
  Buffer.alloc(8),
  Buffer.from("invented png"),
]);
const TIFF = Buffer.concat([Buffer.from("II*\0"), Buffer.from([8, 0, 0, 0]), Buffer.alloc(64, 7)]);
const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic"), Buffer.alloc(40)]);
const NOISE = Buffer.from([0, 1, 2, 3, 0xfe, 0xff, 0, 0, 9, 9, 9, 0x80, 0x81]);

/** A PDF longer than the head the identifier reads, with its PDF/A claim at the end. */
function longPdfA(): Buffer {
  return Buffer.concat([
    Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1"),
    Buffer.alloc(300 * 1024, 0x20),
    Buffer.from(
      '<x xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" pdfaid:part="1" pdfaid:conformance="B"/>\n%%EOF\n',
    ),
  ]);
}

beforeAll(async () => {
  w = await makeWorld();
  dir = mkdtempSync(join(tmpdir(), "oculus-formats-"));
  tempRoot = mkdtempSync(join(tmpdir(), "oculus-formats-tmp-"));
  store = await openFileStore({ dir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  const draft = {
    kind: "digital_asset",
    mediaType: "image/tiff",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  };
  asset = (await makeAs(w, w.a, w.a1, { ...draft, title: "An invented scan" })) as RecordId;
  other = (await makeAs(w, w.a, w.a1, { ...draft, title: "Another one" })) as RecordId;
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service, log: () => undefined }),
  });
  tokens.root = (await fullSession(w.db, w.root, w.a)).token;
  tokens.manager = (await fullSession(w.db, w.manager, w.a)).token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
  rmSync(tempRoot, { recursive: true, force: true });
});

async function call(method: "GET" | "POST", url: string, as: string, body?: unknown) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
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
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

describe("the format pass (T-144b1)", () => {
  it("identifies every content waiting, once per content, by the built-in table", async () => {
    await attach(PNG, "invented.png");
    await attach(PNG, "same-bytes-again.png", other);
    await attach(TIFF, "invented.tif");
    await attach(HEIC, "invented.heic");
    await attach(NOISE, "invented.bin");
    await attach(longPdfA(), "invented.pdf");
    const done = await identifyWaitingFormats({ db: w.db, store, env: {}, tempRoot });
    expect(done).toEqual({ identified: 5, bySiegfried: 0, unreadable: 0 });
    expect(await formatOf(PNG)).toMatchObject({
      puid: "fmt/13",
      risk: "preferred",
      identifier: "oculus-signatures 1",
    });
    expect(await formatOf(TIFF)).toMatchObject({ puid: "fmt/353" });
    expect(await formatOf(HEIC)).toMatchObject({ puid: "fmt/1101", risk: "at_risk" });
    expect(await formatOf(NOISE)).toMatchObject({ puid: null, risk: "unidentified" });
    // Its PDF/A claim was read from the end of the file.
    expect(await formatOf(longPdfA())).toMatchObject({ puid: "fmt/354", risk: "preferred" });
    // Nothing is left: a second pass does nothing.
    expect(await identifyWaitingFormats({ db: w.db, store, env: {} })).toEqual({
      identified: 0,
      bySiegfried: 0,
      unreadable: 0,
    });
  });

  it("stops at its time budget and leaves the rest for the next pass", async () => {
    const extra = [1, 2, 3].map((n) =>
      Buffer.concat([Buffer.from("GIF89a"), Buffer.from([n, 0, 1, 0, 0])]),
    );
    for (const [n, body] of extra.entries()) await attach(body, `budget-${String(n)}.gif`);
    let clock = 0;
    const done = await identifyWaitingFormats({
      db: w.db,
      store,
      env: {},
      budgetMs: 2,
      // Each look at the clock moves it on by one millisecond.
      now: () => clock++,
    });
    expect(done.identified).toBeLessThan(3);
    const rest = await identifyWaitingFormats({ db: w.db, store, env: {} });
    expect(done.identified + rest.identified).toBe(3);
  });

  it("never reads a content its virus scan hasn't found clean", async () => {
    const body = Buffer.concat([Buffer.from("GIF87a"), Buffer.from("waiting for its scan")]);
    await attach(body, "pending.gif");
    // As an upload with scanning on would: queued, pending.
    await w.db.transaction((tx) => queueScan(tx, w.a, sha(body)));
    await identifyWaitingFormats({ db: w.db, store, env: {} });
    expect(await formatOf(body)).toBeUndefined();
  });

  it("skips a copy it can't read, and identifies the others", async () => {
    const gone = Buffer.from("GIF89a copy that went missing");
    const fine = Buffer.from("GIF89a copy that is there");
    await attach(gone, "gone.gif");
    await attach(fine, "fine.gif");
    rmSync(store.pathFor(w.a, sha(gone)));
    const done = await identifyWaitingFormats({ db: w.db, store, env: {} });
    expect(done).toMatchObject({ identified: 1, unreadable: 1 });
    expect(await formatOf(gone)).toBeUndefined();
    expect(await formatOf(fine)).toMatchObject({ puid: "fmt/4" });
    // Not tried again before its time: it never holds up the queue.
    expect(await identifyWaitingFormats({ db: w.db, store, env: {} })).toMatchObject({
      unreadable: 0,
    });
    const waits = await w.db.rows<{ attempts: number; later: boolean }>(sql`
      SELECT attempts, retry_at > clock_timestamp() + interval '50 minutes' AS later
      FROM public.file_format_waits WHERE sha256 = ${sha(gone)}`);
    expect(waits).toEqual([{ attempts: 1, later: true }]);
  });

  it("uses the operator's Siegfried when named, and the built-in answer when it fails", async () => {
    const tif = Buffer.concat([TIFF, Buffer.from("for siegfried")]);
    const odd = Buffer.from("GIF89a siegfried breaks on this one");
    await attach(tif, "siegfried.tif");
    await attach(odd, "odd.gif");
    const seen: string[] = [];
    const done = await identifyWaitingFormats({
      db: w.db,
      store,
      env: { OCULUS_SIEGFRIED: "/opt/invented/sf" },
      tempRoot,
      siegfried: async (command, file) => {
        expect(command).toBe("/opt/invented/sf");
        seen.push(file);
        const { readFileSync } = await import("node:fs");
        const bytes = readFileSync(file);
        if (bytes.equals(odd)) throw new Error("invented failure");
        expect(bytes.equals(tif)).toBe(true);
        return {
          siegfried: "1.11.2",
          signature: "default.sig",
          files: [
            {
              matches: [
                {
                  ns: "pronom",
                  id: "fmt/155",
                  format: "Geographic Tagged Image File Format (GeoTIFF)",
                  version: "",
                  mime: "image/tiff",
                },
              ],
            },
          ],
        };
      },
    });
    expect(done).toMatchObject({ identified: 2, bySiegfried: 1 });
    expect(await formatOf(tif)).toMatchObject({
      puid: "fmt/155",
      risk: "preferred",
      identifier: "siegfried 1.11.2 (default.sig)",
    });
    expect(await formatOf(odd)).toMatchObject({ puid: "fmt/4", identifier: "oculus-signatures 1" });
    // The private copies are gone.
    const { readdirSync } = await import("node:fs");
    expect(seen).toHaveLength(2);
    expect(readdirSync(tempRoot)).toEqual([]);
  });

  it("runs a real program as Siegfried: no shell, a fixed argument list, JSON back", async () => {
    const script = join(tempRoot, "..", `fake-sf-${String(process.pid)}.mjs`);
    writeFileSync(
      script,
      `#!${process.execPath}\nprocess.stdout.write(JSON.stringify({ args: process.argv.slice(2), env: Object.keys(process.env).sort() }));\n`,
    );
    chmodSync(script, 0o700);
    try {
      const out = (await runSiegfried(script, "/tmp/a file; rm -rf x", {
        PATH: "/usr/bin:/bin",
        SECRET: "invented",
      })) as { args: string[]; env: string[] };
      expect(out.args).toEqual(["-json", "/tmp/a file; rm -rf x"]);
      expect(out.env).not.toContain("SECRET");
    } finally {
      rmSync(script, { force: true });
    }
  });

  it("takes OCULUS_SIEGFRIED only as a full path", () => {
    expect(siegfriedCommand({})).toBeUndefined();
    expect(siegfriedCommand({ OCULUS_SIEGFRIED: "off" })).toBeUndefined();
    expect(siegfriedCommand({ OCULUS_SIEGFRIED: " /usr/local/bin/sf " })).toBe("/usr/local/bin/sf");
    expect(() => siegfriedCommand({ OCULUS_SIEGFRIED: "sf" })).toThrow(SiegfriedSettingError);
  });
});

describe("the Formats report (T-144b1)", () => {
  it("counts by format and risk and names the contents at risk, for system managers", async () => {
    const res = await call("GET", "/api/system/preservation/formats", "root");
    expect(res.status).toBe(200);
    const formats = res.json.formats as { puid: string | null; risk: string; contents: number }[];
    // The PNG held by two files counts once.
    expect(formats.find((f) => f.puid === "fmt/13")).toMatchObject({ contents: 1 });
    expect(formats[0]?.risk).toBe("unidentified");
    const atRisk = res.json.atRisk as { fileName: string; risk: string; files: number }[];
    expect(atRisk.map((c) => c.fileName).sort()).toEqual(["invented.bin", "invented.heic"]);
    // The pending upload and the missing copy are still waiting.
    expect(res.json.waiting).toBe(2);
    expect(typeof res.json.lastIdentifiedAt).toBe("string");
  });

  it("refuses everyone else", async () => {
    expect((await call("GET", "/api/system/preservation/formats", "manager")).status).toBe(403);
    expect(
      (await call("POST", "/api/system/preservation/formats/identify-again", "manager", {})).status,
    ).toBe(403);
  });

  it("asks for every content to be identified again, and the pass answers it", async () => {
    const res = await call("POST", "/api/system/preservation/formats/identify-again", "root", {});
    expect(res.status).toBe(200);
    expect(res.json.asked).toBeGreaterThanOrEqual(5);
    expect((await formatOf(PNG))?.requested_at).not.toBeNull();
    await identifyWaitingFormats({ db: w.db, store, env: {}, budgetMs: 60_000 });
    expect((await formatOf(PNG))?.requested_at).toBeNull();
    expect(await formatOf(PNG)).toMatchObject({ puid: "fmt/13" });
  });

  it("identifies again what an older built-in table identified", async () => {
    await w.db.execute(
      sql`UPDATE public.file_formats SET identifier = 'oculus-signatures 0' WHERE sha256 = ${sha(TIFF)}`,
    );
    const done = await identifyWaitingFormats({ db: w.db, store, env: {} });
    expect(done.identified).toBe(1);
    expect(await formatOf(TIFF)).toMatchObject({ identifier: "oculus-signatures 1" });
  });

  it("never lets a result be removed or moved to another content", async () => {
    await expect(
      w.db.execute(sql`DELETE FROM public.file_formats WHERE organization_id = ${w.a}::uuid`),
    ).rejects.toThrow(/never removed/);
    await expect(
      w.db.execute(
        sql`UPDATE public.file_formats SET sha256 = ${"0".repeat(64)} WHERE sha256 = ${sha(PNG)}`,
      ),
    ).rejects.toThrow(/stays with its content/);
  });
});
