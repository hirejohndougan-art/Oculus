// EAD import routes (T-059c3, D-107, D-142): the dry run and the import as
// raw uploads, with the session, CSRF and Origin rules; the same file again
// refused (409) unless as a new copy; permissions; and the original file as
// a download for those who may edit its top unit. Every person, place and
// record is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import { endSession, sql } from "@oculus/db";
import { createService, openFileStore, type FileScanner } from "@oculus/service";
import { actorOf } from "../../service/src/people.fixtures.js";
import type { FastifyInstance } from "fastify";
import { EAD2002_SAMPLE } from "../../core/src/ead.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, FILE_NAME_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
const FILE = Buffer.from(EAD2002_SAMPLE, "utf8");

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, rateLimits: { import: 1000 } }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("cataloger", w.cataloger, w.a);
  await make("cataloger2", w.cataloger, w.a);
  await make("cataloger3", w.cataloger, w.a);
  await make("reader", w.reader, w.a);
  await make("other", w.other, w.a);
  await make("stranger", w.stranger, w.b);
  await make("root", w.root, w.a);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

interface Call {
  as: string;
  body?: Buffer | Readable;
  query?: string;
  csrf?: boolean;
  origin?: string | null;
  site?: string;
  name?: string;
}

async function call(method: "GET" | "POST" | "DELETE", path: string, c: Call) {
  const token = tokens[c.as] ?? "";
  const headers: Record<string, string> = {
    cookie: `${OCULUS_COOKIES.session}=${token}`,
    [SITE_HEADER]: c.site ?? w.a1,
  };
  if (c.origin !== null) headers.origin = c.origin ?? SAME_ORIGIN.origin;
  if (method === "POST") {
    if (c.csrf !== false) headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
    if (c.body !== undefined) {
      headers["content-type"] = "application/octet-stream";
      headers[FILE_NAME_HEADER] = encodeURIComponent(c.name ?? "example-family.xml");
    }
  }
  if (method === "DELETE") headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  const res = await app.inject({
    method,
    url: `${path}${c.query === undefined ? "" : `?${c.query}`}`,
    headers,
    ...(c.body === undefined ? {} : { payload: c.body }),
  });
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(res.body) as Record<string, unknown>;
  } catch {
    // A download.
  }
  return { status: res.statusCode, json, res };
}

const plan = (c: Partial<Call> = {}) =>
  call("POST", "/api/ead-imports/plan", {
    as: "cataloger",
    body: FILE,
    query: "template=t-unit",
    ...c,
  });
const importIt = (c: Partial<Call> = {}) =>
  call("POST", "/api/ead-imports", { as: "cataloger", body: FILE, query: "template=t-unit", ...c });

const startJob = (c: Partial<Call> = {}) =>
  call("POST", "/api/ead-imports/jobs", {
    as: "cataloger",
    body: FILE,
    query: "template=t-unit",
    ...c,
  });

async function jobEnds(as: string, jobId: string) {
  for (let n = 0; n < 6000; n += 1) {
    const r = await call("GET", `/api/ead-imports/jobs/${jobId}`, { as });
    if (r.status !== 200 || r.json.finishedAt !== null) return r;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("the job did not end");
}

async function units(org: OrganizationId): Promise<number> {
  const [row] = await w.db.rows<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM public.records
    WHERE organization_id = ${org}::uuid AND kind = 'archival_unit'`);
  return row?.n ?? -1;
}

describe("EAD import routes", () => {
  it("the dry run answers the report and writes nothing", async () => {
    const before = await units(w.a);
    const r = await plan();
    expect(r.status).toBe(200);
    const report = r.json.report as { unitCount: number; blocked: boolean };
    expect(report.unitCount).toBe(5);
    expect(report.blocked).toBe(false);
    expect(await units(w.a)).toBe(before);
  });

  it("refuses without CSRF, from another origin, or without a template", async () => {
    expect((await plan({ csrf: false })).status).toBe(403);
    expect((await plan({ origin: "https://evil.example" })).status).toBe(403);
    expect((await plan({ query: "" })).status).toBe(400);
    expect((await plan({ query: "template=t-unit&fillMissing=yes" })).status).toBe(400);
    expect((await plan({ body: Buffer.alloc(0) })).status).toBe(400);
  });

  it("needs the right to make units at the working site", async () => {
    expect((await plan({ as: "reader" })).status).toBe(403);
    expect((await importIt({ as: "reader" })).status).toBe(403);
    // A site they have no role on is answered as one that doesn't exist,
    // as createRecord answers it.
    const elsewhere = await importIt({ as: "other" });
    expect(elsewhere.status).toBe(422);
    expect((elsewhere.json.issues as { code: string }[]).map((i) => i.code)).toEqual([
      "unknown_site",
    ]);
  });

  it("imports, refuses the same file again (409), and imports it as a new copy", async () => {
    const before = await units(w.a);
    const r = await importIt();
    expect(r.status).toBe(201);
    expect(r.json.created).toBe(5);
    expect(r.res.headers.location).toBe(`/api/records/${String(r.json.topRecordId)}`);
    expect(await units(w.a)).toBe(before + 5);
    const again = await importIt();
    expect(again.status).toBe(409);
    expect(again.json.error).toBe("already_imported");
    const dry = await plan();
    expect((dry.json.earlier as unknown[]).length).toBe(1);
    const copy = await importIt({ query: "template=t-unit&asCopy=1" });
    expect(copy.status).toBe(201);
    expect(await units(w.a)).toBe(before + 10);
  });

  it("offers the original file only as a download, to those who may edit its top unit", async () => {
    const [row] = await w.db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.ead_imports WHERE organization_id = ${w.a}::uuid
      ORDER BY created_at LIMIT 1`);
    const id = row?.id ?? "";
    const got = await call("GET", `/api/ead-imports/${id}/original`, { as: "cataloger" });
    expect(got.status).toBe(200);
    expect(got.res.headers["content-type"]).toBe("application/octet-stream");
    expect(String(got.res.headers["content-disposition"])).toMatch(/^attachment/);
    expect(got.res.rawPayload.equals(FILE)).toBe(true);
    // A read-only person, another site's cataloger and another organization:
    // the same 404 as an import that doesn't exist.
    for (const as of ["reader", "other", "stranger"]) {
      const r = await call("GET", `/api/ead-imports/${id}/original`, { as });
      expect(r.status, as).toBe(404);
    }
    const missing = await call(
      "GET",
      "/api/ead-imports/00000000-0000-4000-8000-000000000000/original",
      { as: "cataloger" },
    );
    expect(missing.status).toBe(404);
    expect(
      (await call("GET", "/api/ead-imports/not-an-id/original", { as: "cataloger" })).status,
    ).toBe(404);
  });

  it("counts dry runs and imports in their own small bucket", async () => {
    const tight = await buildServer({
      env: TEST_ENV,
      routes: staffApiRoutes({ db: w.db, service: w.service, rateLimits: { import: 1 } }),
    });
    try {
      const token = tokens.cataloger ?? "";
      const once = () =>
        tight.inject({
          method: "POST",
          url: "/api/ead-imports/plan?template=t-unit",
          headers: {
            cookie: `${OCULUS_COOKIES.session}=${token}`,
            [SITE_HEADER]: w.a1,
            origin: SAME_ORIGIN.origin,
            [CSRF_HEADER]: csrfTokenFor(token) ?? "",
            "content-type": "application/octet-stream",
          },
          payload: FILE,
        });
      expect((await once()).statusCode).toBe(200);
      expect((await once()).statusCode).toBe(429);
    } finally {
      await tight.close();
    }
  });

  // From T-059c3's Stage 2 review (W15, 2026-11-30).
  it("answers a file that can't be imported with what is wrong, and writes nothing", async () => {
    const before = await units(w.a);
    const codesOf = (r: { json: Record<string, unknown> }) =>
      ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);
    const xml = (inner: string) =>
      Buffer.from(
        `<ead xmlns="urn:isbn:1-931666-22-9"><eadheader><eadid>r</eadid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc></eadheader><archdesc level="collection"><did><unittitle>Invented papers</unittitle></did>${inner}</archdesc></ead>`,
      );
    // Not XML, XML with its own entities, XML that isn't EAD, and more units
    // than one import makes: each a 422 naming the problem, for the dry run
    // and the import alike.
    const cases: [Buffer, string][] = [
      [Buffer.from("not xml at all"), "not_well_formed"],
      [Buffer.from('<!DOCTYPE ead [<!ENTITY x "y">]><ead><archdesc/></ead>'), "doctype_subset"],
      [Buffer.from("<html><body/></html>"), "not_ead"],
    ];
    for (const [body, code] of cases) {
      for (const send of [plan, importIt]) {
        const r = await send({ body });
        expect(r.status, code).toBe(422);
        expect(codesOf(r), code).toEqual([code]);
      }
    }
    // More units than one request imports (S-097b): the dry run reads it and
    // says it needs a background import; the import is refused, saying so.
    const big = xml(
      `<dsc>${'<c level="file"><did><unittitle>F</unittitle></did></c>'.repeat(5000)}</dsc>`,
    );
    const dry = await plan({ body: big });
    expect(dry.status).toBe(200);
    expect(dry.json.needsJob).toBe(true);
    const refusedImport = await importIt({ body: big });
    expect(refusedImport.status).toBe(422);
    expect(codesOf(refusedImport)).toEqual(["too_many_units"]);
    expect(await units(w.a)).toBe(before);
  });

  it("says how many of the units made are staff-only in the file", async () => {
    const body = Buffer.from(
      `<ead xmlns="urn:isbn:1-931666-22-9"><eadheader><eadid>s</eadid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc></eadheader><archdesc level="collection"><did><unittitle>Invented papers</unittitle></did><dsc><c level="file" audience="internal"><did><unittitle>Invented donor file</unittitle></did></c></dsc></archdesc></ead>`,
    );
    const r = await importIt({ body });
    expect(r.status).toBe(201);
    expect(r.json.created).toBe(2);
    expect(r.json.staffOnly).toBe(1);
  });

  it("reads nothing of the body until the query is right and the person may import", async () => {
    let pulled = 0;
    const megabyte = Buffer.alloc(2 ** 20, 0x20);
    const stream = (count: number): Readable =>
      Readable.from(
        (function* () {
          for (let n = 0; n < count; n += 1) {
            pulled += megabyte.length;
            yield megabyte;
          }
        })(),
      );
    // It used to take all 20 MiB into memory before answering either.
    const reader = await plan({ as: "reader", body: stream(20) });
    expect(reader.status).toBe(403);
    expect(pulled).toBeLessThan(4 * 2 ** 20);
    pulled = 0;
    const noTemplate = await plan({ body: stream(20), query: "" });
    expect(noTemplate.status).toBe(400);
    expect(pulled).toBeLessThan(4 * 2 ** 20);
  });

  it("makes nothing when the session ends while the file arrives", async () => {
    const before = await units(w.a);
    const half = Math.floor(FILE.length / 2);
    const body = Readable.from(
      (async function* () {
        yield FILE.subarray(0, half);
        await endSession(w.db, tokens.cataloger2 ?? "");
        yield FILE.subarray(half);
      })(),
    );
    // It used to answer 201 with the units made.
    const r = await importIt({ as: "cataloger2", body, query: "template=t-unit&asCopy=1" });
    expect(r.status).toBe(401);
    expect(await units(w.a)).toBe(before);
  });

  it("runs one EAD transfer per session at a time", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started: () => void = () => undefined;
    const reading = new Promise<void>((resolve) => {
      started = resolve;
    });
    const slow = Readable.from(
      (async function* () {
        yield FILE.subarray(0, 10);
        started();
        await held;
        yield FILE.subarray(10);
      })(),
    );
    const first = plan({ as: "cataloger3", body: slow });
    await reading;
    const second = await plan({ as: "cataloger3" });
    expect(second.status).toBe(429);
    expect(second.json.error).toBe("too_many_imports");
    // Another session isn't held up by it.
    expect((await plan()).status).toBe(200);
    release();
    expect((await first).status).toBe(200);
    expect((await plan({ as: "cataloger3" })).status).toBe(200);
  });
  it("answers the original's virus scan with the uploads' codes (S-074)", async () => {
    const verdicts = [
      [{ ok: true, verdict: "infected", signature: "Eicar-Test-Signature" }, 422, "infected_file"],
      [{ ok: false, failure: "timeout" }, 503, "scan_failed"],
    ] as const;
    for (const [verdict, status, error] of verdicts) {
      const scanned = await buildServer({
        env: TEST_ENV,
        routes: staffApiRoutes({
          db: w.db,
          service: createService(w.db, {
            scanner: { maxBytes: 1 << 20, timeoutMs: 1000, scan: () => Promise.resolve(verdict) },
          }),
          rateLimits: { import: 1000 },
        }),
      });
      try {
        const token = tokens.cataloger ?? "";
        const res = await scanned.inject({
          method: "POST",
          url: "/api/ead-imports?template=t-unit&asCopy=1",
          headers: {
            cookie: `${OCULUS_COOKIES.session}=${token}`,
            [SITE_HEADER]: w.a1,
            origin: SAME_ORIGIN.origin,
            [CSRF_HEADER]: csrfTokenFor(token) ?? "",
            "content-type": "application/octet-stream",
            [FILE_NAME_HEADER]: encodeURIComponent("example-family.xml"),
          },
          payload: FILE,
        });
        expect(res.statusCode, error).toBe(status);
        expect((JSON.parse(res.body) as { error: string }).error).toBe(error);
      } finally {
        await scanned.close();
      }
    }
  });
  it("hands out an original kept in the files store only while its scan allows, as any file (S-075)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "oculus-ead-api-"));
    let verdict: Awaited<ReturnType<FileScanner["scan"]>> = { ok: true, verdict: "clean" };
    // The scan before the import answers at once; the queue's waits here
    // until released, so "pending" can be seen.
    let free = 1;
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const store = await openFileStore({ dir });
    const service = createService(w.db, {
      files: store,
      scanner: {
        maxBytes: 1 << 20,
        timeoutMs: 1000,
        scan: async (source) => {
          // Reads it all, as clamd would.
          let read = 0;
          for await (const chunk of source) read += (chunk as Buffer).length;
          expect(read).toBe(FILE.length);
          if (free > 0) free -= 1;
          else await gate;
          return verdict;
        },
      },
    });
    const stored = await buildServer({
      env: TEST_ENV,
      routes: staffApiRoutes({ db: w.db, service, rateLimits: { import: 1000 } }),
    });
    try {
      expect(await service.bindFileStore()).toEqual({ ok: true });
      const token = tokens.cataloger ?? "";
      const headers = {
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [SITE_HEADER]: w.a1,
        origin: SAME_ORIGIN.origin,
      };
      const made = await stored.inject({
        method: "POST",
        url: "/api/ead-imports?template=t-unit&asCopy=1",
        headers: {
          ...headers,
          [CSRF_HEADER]: csrfTokenFor(token) ?? "",
          "content-type": "application/octet-stream",
          [FILE_NAME_HEADER]: encodeURIComponent("example-family.xml"),
        },
        payload: FILE,
      });
      expect(made.statusCode).toBe(201);
      const { importId } = JSON.parse(made.body) as { importId: string };
      const original = async () => {
        const res = await stored.inject({
          method: "GET",
          url: `/api/ead-imports/${importId}/original`,
          headers,
        });
        return res.statusCode === 200
          ? { status: 200, bytes: res.rawPayload.length }
          : { status: res.statusCode, error: (JSON.parse(res.body) as { error: string }).error };
      };
      // Scanned before it was imported (S-074), and queued with it: not
      // handed out until the queue has found it clean too.
      expect(await original()).toEqual({ status: 409, error: "scan_pending" });
      release();
      await service.scanQueuedFiles();
      expect(await original()).toEqual({ status: 200, bytes: FILE.length });
      // Found infected after a signature update: never handed out again.
      const root = { organizationId: w.a, actor: actorOf(w.root) };
      expect((await service.rescanFiles(root)).ok).toBe(true);
      verdict = { ok: true, verdict: "infected", signature: "Eicar-Test-Signature" };
      await service.scanQueuedFiles();
      expect(await original()).toEqual({ status: 423, error: "quarantined" });
      // Someone who may not have the file learns nothing of its scan.
      const reader = await stored.inject({
        method: "GET",
        url: `/api/ead-imports/${importId}/original`,
        headers: { ...headers, cookie: `${OCULUS_COOKIES.session}=${tokens.reader ?? ""}` },
      });
      expect(reader.statusCode).toBe(404);
    } finally {
      release();
      await stored.close();
      await service.stopFileScans();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("EAD import routes: the kept originals (S-097c)", () => {
  it("lets a system manager list imports and remove an original, which is then 410", async () => {
    const made = await importIt({ as: "cataloger", query: "template=t-unit&asCopy=1" });
    expect(made.status).toBe(201);
    const id = made.json.importId as string;
    for (const as of ["cataloger", "reader"]) {
      expect((await call("GET", "/api/ead-imports", { as })).status, as).toBe(403);
      expect((await call("DELETE", `/api/ead-imports/${id}/original`, { as })).status, as).toBe(
        403,
      );
    }
    const listed = await call("GET", "/api/ead-imports", { as: "root" });
    expect(listed.status).toBe(200);
    const first = (listed.json.imports as Record<string, unknown>[])[0];
    expect(first).toMatchObject({ id, originalRemoved: false, byteSize: FILE.byteLength });
    expect(JSON.stringify(listed.json)).not.toContain("<ead");
    const removed = await call("DELETE", `/api/ead-imports/${id}/original`, { as: "root" });
    expect(removed.status).toBe(200);
    expect(removed.json.import).toMatchObject({ id, originalRemoved: true });
    const gone = await call("GET", `/api/ead-imports/${id}/original`, { as: "cataloger" });
    expect([gone.status, gone.json.error]).toEqual([410, "original_removed"]);
    const again = await call("DELETE", `/api/ead-imports/${id}/original`, { as: "root" });
    expect([again.status, again.json.error]).toEqual([410, "original_removed"]);
    const unknown = await call(
      "DELETE",
      "/api/ead-imports/00000000-0000-4000-8000-000000000000/original",
      { as: "root" },
    );
    expect(unknown.status).toBe(404);
  });
});

describe("EAD import as a background job (S-097b, D-197)", () => {
  beforeAll(async () => {
    // Fresh sessions: earlier tests end some of the others.
    tokens.jobber = (await fullSession(w.db, w.cataloger, w.a)).token;
  });

  it("answers 202 with the job, reports its end, and imports what an import does", async () => {
    const before = await units(w.a);
    const started = await startJob({ query: "template=t-unit&asCopy=1" });
    expect(started.status).toBe(202);
    const jobId = started.json.jobId as string;
    expect(started.res.headers.location).toBe(`/api/ead-imports/jobs/${jobId}`);
    const done = await jobEnds("cataloger", jobId);
    expect(done.status).toBe(200);
    expect(done.json.state).toBe("done");
    expect((done.json.result as { created: number }).created).toBe(5);
    expect(done.json.made).toBe(5);
    expect(await units(w.a)).toBe(before + 5);
  });

  it("is refused without CSRF, from another origin, without a template or for a reader", async () => {
    expect((await startJob({ csrf: false })).status).toBe(403);
    expect((await startJob({ origin: "https://evil.example" })).status).toBe(403);
    expect((await startJob({ query: "" })).status).toBe(400);
    expect((await startJob({ as: "reader" })).status).toBe(403);
    expect((await startJob({ body: Buffer.alloc(0) })).status).toBe(400);
  });

  it("is read and stopped only by the person who started it", async () => {
    const started = await startJob({ query: "template=t-unit&asCopy=1" });
    expect(started.status).toBe(202);
    const jobId = started.json.jobId as string;
    for (const who of ["other", "stranger", "reader"]) {
      expect((await call("GET", `/api/ead-imports/jobs/${jobId}`, { as: who })).status).toBe(404);
    }
    expect(
      (await call("POST", `/api/ead-imports/jobs/${jobId}/cancel`, { as: "other" })).status,
    ).toBe(404);
    // Same person on another session: still theirs.
    expect((await call("GET", `/api/ead-imports/jobs/${jobId}`, { as: "jobber" })).status).toBe(
      200,
    );
    // Listed for that person alone, the newest first (S-121).
    const listed = await call("GET", "/api/ead-imports/jobs", { as: "jobber" });
    expect(listed.status).toBe(200);
    expect((listed.json.jobs as { jobId: string }[])[0]?.jobId).toBe(jobId);
    const others = await call("GET", "/api/ead-imports/jobs", { as: "other" });
    expect(others.json).toEqual({ jobs: [] });
    await jobEnds("cataloger", jobId);
    expect(
      (await call("GET", "/api/ead-imports/jobs/no-such-job", { as: "cataloger" })).status,
    ).toBe(404);
  });

  it("refuses a second job while one runs for the organization (409)", async () => {
    const many = Buffer.from(
      `<ead xmlns="urn:isbn:1-931666-22-9"><eadheader><eadid>jobs-many</eadid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc></eadheader><archdesc level="collection"><did><unittitle>Invented papers</unittitle></did><dsc>${'<c level="file"><did><unittitle>F</unittitle></did></c>'.repeat(300)}</dsc></archdesc></ead>`,
    );
    const first = await startJob({ body: many });
    expect(first.status).toBe(202);
    const second = await startJob({ as: "jobber", query: "template=t-unit&asCopy=1" });
    expect(second.status).toBe(409);
    expect(second.json.error).toBe("import_running");
    const stopped = await call(
      "POST",
      `/api/ead-imports/jobs/${first.json.jobId as string}/cancel`,
      {
        as: "cataloger",
      },
    );
    expect(stopped.status).toBe(200);
    const ended = await jobEnds("cataloger", first.json.jobId as string);
    expect(["cancelled", "done"]).toContain(ended.json.state);
  });

  it("stops, making nothing, when the session that started it ends while it runs (MT1)", async () => {
    tokens.ender = (await fullSession(w.db, w.cataloger, w.a)).token;
    const before = await units(w.a);
    const many = Buffer.from(
      `<ead xmlns="urn:isbn:1-931666-22-9"><eadheader><eadid>jobs-ender</eadid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc></eadheader><archdesc level="collection"><did><unittitle>Invented papers</unittitle></did><dsc>${'<c level="file"><did><unittitle>F</unittitle></did></c>'.repeat(1500)}</dsc></archdesc></ead>`,
    );
    const started = await startJob({ as: "ender", body: many });
    expect(started.status).toBe(202);
    const jobId = started.json.jobId as string;
    // Once units are being made, the session that started it ends.
    for (let n = 0; n < 6000; n += 1) {
      const r = await call("GET", `/api/ead-imports/jobs/${jobId}`, { as: "cataloger" });
      if ((r.json.made as number) > 0 || r.json.finishedAt !== null) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await endSession(w.db, tokens.ender);
    const ended = await jobEnds("cataloger", jobId);
    expect(ended.json.state).toBe("failed");
    expect((ended.json.issues as { code: string }[]).map((i) => i.code)).toEqual(["no_session"]);
    expect(await units(w.a)).toBe(before);
  }, 120_000);
});

// T-135b (D-325): one MARC record imported through the EAD import.
describe("MARC import (?from=marc)", () => {
  beforeAll(async () => {
    tokens.marc1 = (await fullSession(w.db, w.cataloger, w.a)).token;
    tokens.marc2 = (await fullSession(w.db, w.cataloger, w.a)).token;
  });

  const MARC = Buffer.from(
    `<?xml version="1.0" encoding="UTF-8"?>
<collection xmlns="http://www.loc.gov/MARC21/slim">
  <record>
    <leader>00000npcaa2200000 c 4500</leader>
    <controlfield tag="001">invented-marc-1</controlfield>
    <datafield tag="099" ind1=" " ind2="9"><subfield code="a">MS-77</subfield></datafield>
    <datafield tag="245" ind1="0" ind2="0"><subfield code="a">Invented lighthouse papers,</subfield><subfield code="f">1890-1920</subfield></datafield>
    <datafield tag="300" ind1=" " ind2=" "><subfield code="a">2 boxes</subfield></datafield>
    <datafield tag="520" ind1="2" ind2=" "><subfield code="a">Logbooks of an invented lighthouse.</subfield></datafield>
    <datafield tag="590" ind1=" " ind2=" "><subfield code="a">Staff only (Appraisal): Invented value notes.</subfield></datafield>
    <datafield tag="024" ind1="7" ind2=" "><subfield code="a">ark:/99999/fk4marc</subfield></datafield>
  </record>
</collection>`,
    "utf8",
  );

  it("plans one record as a unit, keeping a field with no place as a note", async () => {
    const before = await units(w.a);
    const r = await plan({
      body: MARC,
      query: "template=t-unit&from=marc",
      name: "lighthouse.xml",
    });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(JSON.stringify(r.json)).toContain("Invented lighthouse papers");
    expect(JSON.stringify(r.json.marcNotices)).toContain("kept_as_note");
    expect(await units(w.a)).toBe(before);
  });

  it("imports it as a draft, once", async () => {
    const before = await units(w.a);
    const r = await importIt({
      as: "marc1",
      body: MARC,
      query: "template=t-unit&from=marc",
      name: "lighthouse.xml",
    });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(await units(w.a)).toBe(before + 1);
    const [row] = await w.db.rows<{ state: string; fields: string }>(sql`
      SELECT workflow_state AS state, fields::text AS fields FROM public.records
      WHERE organization_id = ${w.a}::uuid AND title = 'Invented lighthouse papers'`);
    expect(row?.state).toBe("draft");
    // The MARC file itself is the original kept (and the one scanned).
    const original = await call("GET", `/api/ead-imports/${String(r.json.importId)}/original`, {
      as: "marc1",
    });
    expect(original.status).toBe(200);
    expect(original.res.rawPayload.equals(MARC)).toBe(true);
    const again = await importIt({
      as: "marc2",
      body: MARC,
      query: "template=t-unit&from=marc",
      name: "lighthouse.xml",
    });
    expect(again.status).toBe(409);
  });

  it("refuses what isn't one MARC record, and an unknown source", async () => {
    const r = await plan({ body: FILE, query: "template=t-unit&from=marc" });
    expect(r.status).toBe(422);
    const two = Buffer.from(
      MARC.toString("utf8").replace("</record>", "</record><record><leader/></record>"),
    );
    const t = await plan({ body: two, query: "template=t-unit&from=marc" });
    expect(t.status).toBe(422);
    expect(JSON.stringify(t.json)).toContain("one_record_only");
    expect((await plan({ body: MARC, query: "template=t-unit&from=dublin" })).status).toBe(400);
  });
});
