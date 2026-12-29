// "Read the text of every file not read yet" (S-619, D-721) over HTTP, on a
// fresh database: only page images and PDFs with no text are noted, oldest
// first and after every other note; never a page a person wrote, a file a
// scan hasn't found clean, or one already waiting; stopped files only when
// asked; one site or all; logged; system managers only. No file is opened.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  csrfTokenFor,
  newRecordId,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import { queueScan, readAuditTrail, recordScanResult, sql } from "@oculus/db";
import {
  MAX_TEXT_BACKLOG,
  READABLE_TEXT_TYPES,
  markWantedFileText,
  saveFileText,
  wantFileText,
  wantedFileTexts,
} from "@oculus/db/on-demand";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { OCR_PER_PASS, OCR_TYPES } from "./ocr-pass.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { actorOf, fullSession, makeAs, makeWorld, ok, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let one: RecordId;
let two: RecordId;

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      toolSetting: { servingMode: "one-request" },
      secondLocationEnv: { OCULUS_CRON_EVERY_MINUTES: "15" },
    }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("manager", w.manager, w.a);
  const asset = (site: SiteId) =>
    makeAs(w, w.a, site, {
      kind: "digital_asset",
      title: "Invented pages",
      mediaType: "image/jpeg",
      templateKey: "t-asset",
      fields: {},
    });
  one = (await asset(w.a1)) as RecordId;
  two = (await asset(w.a2)) as RecordId;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

beforeEach(async () => {
  await w.db.execute(sql`DELETE FROM public.stored_files`);
});

async function call(method: "GET" | "POST", path: string, body?: object, as = "root") {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url: path,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "POST" ? { [CSRF_HEADER]: csrfTokenFor(token) ?? "" } : {}),
    },
    ...(body === undefined ? {} : { payload: body }),
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

let files = 0;
/** A stored file, each a second newer than the one before. */
async function addFile(record: RecordId, mediaType = "image/jpeg"): Promise<string> {
  files += 1;
  const id = newRecordId();
  await w.db.execute(sql`
    INSERT INTO public.stored_files (organization_id, id, record_id, sha256, byte_size,
      media_type, original_name, created_by, created_at)
    VALUES (${w.a}::uuid, ${id}::uuid, ${record}::uuid, ${files.toString(16).padStart(64, "0")}, 5,
      ${mediaType}, ${`page-${String(files)}`}, ${actorOf(w.root)},
      '2026-11-01T00:00:00Z'::timestamptz + ${files}::integer * interval '1 second')`);
  // As files stored before the trigger were: with no note.
  await w.db.execute(sql`DELETE FROM public.file_text_wanted WHERE file_id = ${id}::uuid`);
  return id;
}
async function addText(fileId: string, source: "machine" | "person"): Promise<void> {
  const saved = await saveFileText(
    w.db,
    {
      organizationId: w.a,
      fileId,
      page: 1,
      text: "Invented words",
      source,
      languages: "eng",
      engine: source === "machine" ? "invented 1" : null,
      confidence: null,
      public: false,
      savedBy: source === "machine" ? "system:ocr" : actorOf(w.root),
    },
    0,
  );
  expect(saved.ok).toBe(true);
}
/** Marks a file as one whose reading stopped. */
async function stop(fileId: string, problem: "too_large" | "failed", times = 1): Promise<void> {
  const note = await wantFileText(w.db, w.a, fileId, null, "system:ocr");
  if (note === undefined) throw new Error("not noted");
  for (let i = 0; i < times; i++) {
    const want = { organizationId: w.a, fileId, requestedAt: note.requestedAt };
    await markWantedFileText(w.db, want, problem);
  }
}
const noted = async (): Promise<string[]> =>
  (await wantedFileTexts(w.db, OCR_TYPES, 100, 0, 1)).map((n) => n.fileId);

describe("Read the text of every file not read yet (S-619)", () => {
  it("counts and notes the types the pass reads, and no other", () => {
    expect(READABLE_TEXT_TYPES).toEqual(OCR_TYPES);
    expect(MAX_TEXT_BACKLOG).toBeGreaterThan(1000);
  });

  it("notes only unread page images and PDFs, oldest first, and nothing twice", async () => {
    const jpeg = await addFile(one);
    const pdf = await addFile(two, "application/pdf");
    await addFile(one, "image/svg+xml");
    await addFile(one, "audio/mpeg");
    const checked = await addFile(one);
    await addText(checked, "person");
    const read = await addFile(one);
    await addText(read, "machine");
    const waiting = await addFile(one);
    ok(
      await w.service.readFileTextAgain(
        { organizationId: w.a, actor: actorOf(w.root) },
        one,
        waiting,
        { languages: "spa" },
      ),
    );
    const before = await call("GET", "/api/system/page-text");
    expect(before.status).toBe(200);
    expect(before.json).toEqual({
      read: 2,
      waiting: 1,
      unread: 2,
      notClean: 0,
      stopped: {},
      stoppedFiles: [],
      pace: { files: OCR_PER_PASS, minutes: 15 },
    });
    const asked = await call("POST", "/api/system/page-text/read", {});
    expect(asked.status).toBe(202);
    expect(asked.json).toMatchObject({ queued: 2, waiting: 3, unread: 0, read: 2 });
    // The one a person asked for by itself is read first, in its own languages.
    const notes = await wantedFileTexts(w.db, OCR_TYPES, 100, 0, 1);
    expect(notes.map((n) => [n.fileId, n.languages])).toEqual([
      [waiting, "spa"],
      [jpeg, "eng"],
      [pdf, "eng"],
    ]);
    expect(notes[1]?.requestedBy).toBe(actorOf(w.root));
    // Pressed again: nothing twice, and nothing logged.
    expect((await call("POST", "/api/system/page-text/read", {})).json.queued).toBe(0);
    const trail = await readAuditTrail(w.db, w.a, { records: "all", people: [] }, {});
    const lines = trail.entries.filter((e) => e.type === "page_text_all");
    expect(lines).toEqual([
      expect.objectContaining({ all: true, site: null, files: 2, stopped: false }),
    ]);
  });

  it("puts a page added later, or one asked for by itself, before the backlog", async () => {
    const old = await addFile(one);
    const older = await addFile(one);
    await call("POST", "/api/system/page-text/read", {});
    const added = await addFile(one);
    await wantFileText(w.db, w.a, added, null, "system:ocr");
    expect(await noted()).toEqual([added, old, older]);
    await wantFileText(w.db, w.a, older, null, actorOf(w.root));
    expect(await noted()).toEqual([added, older, old]);
  });

  it("leaves out files a scan hasn't found clean", async () => {
    const infected = await addFile(one);
    const pending = await addFile(one);
    const clean = await addFile(one);
    for (const [id, state] of [
      [infected, "infected"],
      [pending, "pending"],
      [clean, "clean"],
    ] as const) {
      const [row] = await w.db.rows<{ sha256: string }>(
        sql`SELECT sha256 FROM public.stored_files WHERE id = ${id}::uuid`,
      );
      const sha256 = row?.sha256 ?? "";
      await w.db.transaction(async (tx) => {
        await queueScan(tx, w.a, sha256);
        if (state === "pending") return;
        const result =
          state === "clean"
            ? ({ state } as const)
            : ({ state, signature: "Oculus.Invented.Marker" } as const);
        await recordScanResult(tx, w.a, sha256, result, "system:virus-scan", 0);
      });
    }
    expect((await call("GET", "/api/system/page-text")).json).toMatchObject({
      unread: 1,
      notClean: 2,
    });
    expect((await call("POST", "/api/system/page-text/read", {})).json.queued).toBe(1);
    expect(await noted()).toEqual([clean]);
  });

  it("asks again for files that stopped only when told, never one a person checked", async () => {
    const large = await addFile(one);
    await stop(large, "too_large");
    const failed = await addFile(one);
    await stop(failed, "failed", 3);
    const trying = await addFile(one);
    await stop(trying, "failed", 1);
    const checked = await addFile(one);
    await addText(checked, "person");
    await stop(checked, "too_large");
    const now = (await call("GET", "/api/system/page-text")).json;
    expect(now).toMatchObject({ waiting: 1, unread: 0, stopped: { too_large: 2, failed: 1 } });
    expect(now.stoppedFiles).toHaveLength(3);
    expect(now.stoppedFiles).toContainEqual({
      recordId: one,
      siteId: w.a1,
      fileName: expect.stringMatching(/^page-/) as string,
      problem: "failed",
    });
    expect((await call("POST", "/api/system/page-text/read", {})).json.queued).toBe(0);
    const asked = await call("POST", "/api/system/page-text/read", { stopped: true });
    expect(asked.json).toMatchObject({ queued: 2, stopped: { too_large: 1 } });
    // The one still being tried keeps its place.
    expect(await noted()).toEqual([trying, large, failed]);
  });

  it("does one site's files when told which", async () => {
    await addFile(one);
    const other = await addFile(two);
    const path = `/api/system/page-text?site=${w.a2}`;
    expect((await call("GET", path)).json).toMatchObject({ unread: 1 });
    const asked = await call("POST", "/api/system/page-text/read", { siteId: w.a2 });
    expect(asked.json).toMatchObject({ queued: 1, unread: 0 });
    expect(await noted()).toEqual([other]);
    const trail = await readAuditTrail(w.db, w.a, { records: "all", people: [] }, {});
    expect(trail.entries.find((e) => e.type === "page_text_all")).toMatchObject({
      all: false,
      site: "Invented second site",
      files: 1,
    });
  });

  it("leaves the change log readable past its own line (S-1950)", async () => {
    await addFile(one);
    await call("POST", "/api/system/page-text/read", {});
    const root = { organizationId: w.a, actor: actorOf(w.root) };
    const whole = ok(await w.service.auditTrail(root, { limit: 100 })).entries;
    const at = whole.findIndex((e) => e.type === "page_text_all");
    expect(at).toBeGreaterThanOrEqual(0);
    expect(whole.length).toBeGreaterThan(at + 1);
    // A page that ends at that line, and the one after it.
    const page = ok(await w.service.auditTrail(root, { limit: at + 1 }));
    expect(page.entries.at(-1)?.type).toBe("page_text_all");
    const next = ok(await w.service.auditTrail(root, { limit: 1, after: page.next }));
    expect(next.entries).toEqual([whole[at + 1]]);
  });

  it("is for system managers, and refuses what it doesn't know", async () => {
    await addFile(one);
    expect((await call("GET", "/api/system/page-text", undefined, "manager")).status).toBe(403);
    expect((await call("POST", "/api/system/page-text/read", {}, "manager")).status).toBe(403);
    expect((await call("GET", `/api/system/page-text?site=${w.b1}`)).status).toBe(404);
    for (const body of [{ stopped: "yes" }, { other: 1 }]) {
      expect((await call("POST", "/api/system/page-text/read", body)).status).toBe(422);
    }
    expect(await noted()).toEqual([]);
    // The log is never changed.
    await expect(
      w.db.execute(sql`UPDATE public.file_text_requests SET files = 9`),
    ).rejects.toThrow();
  });
});
