// Releasing a false positive (S-040a, D-124) over real HTTP against a fresh
// migrated database, a throwaway files folder and a fake clamd: a system
// manager lists the quarantined files and releases one with a reason and a
// recent sign-in; it is logged, waits for a fresh scan (409 scan_pending,
// not served), and is served once the scanner finds it clean, or
// quarantined again if it still finds something. Nobody else may list or
// release; a stale screen, a file not quarantined, another organization's
// content and a bad reason are refused; without a scanner nothing is
// released. No real virus sample: the fake "finds" an invented marker.
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { queueScan, recordScanResult, sql } from "@oculus/db";
import {
  clamdScanner,
  createService,
  openFileStore,
  type FileStore,
  type RecordService,
} from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, FILE_NAME_HEADER, serviceErrorLogger, staffApiRoutes } from "./staff-api.js";
import {
  INC,
  ageSession,
  fullSession,
  makeAs,
  makeWorld,
  type World,
} from "./staff-api.fixtures.js";
import {
  FAKE_SIGNATURE,
  FAKE_VIRUS_MARKER,
  startFakeClamd,
  type FakeClamd,
} from "../../service/src/clamd.fixtures.js";
import { testKeyring } from "../../db/src/second-factor.fixtures.js";

const ORIGIN = "http://localhost";

let w: World;
let filesDir: string;
let store: FileStore;
let clamd: FakeClamd;
let scanned: { base: Base; service: RecordService; app: FastifyInstance };
let plain: { base: Base; app: FastifyInstance };
const tokens: Record<string, string> = {};
let asset = "";

interface Base {
  host: string;
  port: number;
}

interface Reply {
  status: number;
  body: Buffer;
  json: Record<string, unknown>;
}

function send(
  to: Base,
  path: string,
  s: { as?: string; method?: string; body?: Buffer; headers?: Record<string, string> } = {},
): Promise<Reply> {
  const method = s.method ?? "GET";
  const token = s.as === undefined ? undefined : tokens[s.as];
  const headers: Record<string, string> = { host: "localhost", origin: ORIGIN, ...s.headers };
  if (token !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
  if (method !== "GET" && token !== undefined) headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  if (s.body !== undefined) headers["content-length"] = String(s.body.length);
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: to.host, port: to.port, method, path, headers, agent: false },
      (res) => {
        const parts: Buffer[] = [];
        res.on("data", (c: Buffer) => parts.push(c));
        res.on("end", () => {
          const body = Buffer.concat(parts);
          let json: Record<string, unknown> = {};
          try {
            json = JSON.parse(body.toString("utf8")) as Record<string, unknown>;
          } catch {
            // not JSON
          }
          resolve({ status: res.statusCode ?? 0, body, json });
        });
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end(s.body);
  });
}

async function add(body: Buffer, name: string): Promise<string> {
  const r = await send(scanned.base, `/api/records/${asset}/files`, {
    as: "cataloger",
    method: "POST",
    body,
    headers: {
      "content-type": "application/octet-stream",
      "if-match": '"v1"',
      [FILE_NAME_HEADER]: encodeURIComponent(name),
    },
  });
  expect([200, 201], r.body.toString()).toContain(r.status);
  return (r.json.file as { id: string }).id;
}

const content = (file: string) => `/api/records/${asset}/files/${file}/content`;

interface Quarantined {
  sha256: string;
  signature: string;
  quarantinedAt: string;
  size: number;
  fileCount: number;
  files: { fileId: string; recordId: string; name: string }[];
  deedScanCount: number;
  deedScans: {
    fileId: string;
    accessionId: string;
    accessionNumber: string | null;
    name: string;
  }[];
  otherCount: number;
}

async function quarantined(to: Base = scanned.base, as = "root"): Promise<Quarantined[]> {
  const r = await send(to, "/api/system/file-scans/quarantined", { as });
  expect(r.status, r.body.toString()).toBe(200);
  return r.json.quarantined as Quarantined[];
}

function release(body: Record<string, unknown>, as = "root", to: Base = scanned.base) {
  return send(to, "/api/system/file-scans/release", {
    as,
    method: "POST",
    body: Buffer.from(JSON.stringify(body)),
    headers: { "content-type": "application/json" },
  });
}

async function serve(service: RecordService): Promise<{ base: Base; app: FastifyInstance }> {
  const app = await buildServer({
    env: { OCULUS_ORIGINS: ORIGIN },
    logger: false,
    routes: staffApiRoutes({
      db: w.db,
      service,
      files: store,
      rateLimits: { write: 10_000, read: 10_000, search: 10_000 },
      // For the audit trail (S-072).
      people: { keys: testKeyring() },
    }),
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address() as AddressInfo;
  return { base: { host: address.address, port: address.port }, app };
}

async function events(sha256: string) {
  return w.db.rows<{
    kind: string;
    signature: string | null;
    reason: string | null;
    actor: string;
  }>(
    sql`SELECT kind, signature, reason, actor FROM public.file_scan_events
        WHERE sha256 = ${sha256} ORDER BY occurred_at, id`,
  );
}

beforeAll(async () => {
  w = await makeWorld();
  filesDir = mkdtempSync(join(tmpdir(), "oculus-file-scan-release-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: 8 * 1024 * 1024 });
  expect(await createService(w.db, { files: store }).bindFileStore()).toEqual({ ok: true });
  clamd = await startFakeClamd({ mode: "detect" });
  const service = createService(w.db, {
    onError: serviceErrorLogger(() => undefined),
    files: store,
    scanner: clamdScanner({ address: clamd.address, timeoutMs: 2000, streamMaxBytes: 1024 * 1024 }),
    scanQueue: { concurrency: 1 },
  });
  scanned = { ...(await serve(service)), service };
  plain = await serve(createService(w.db, { files: store }));
  tokens.root = (await fullSession(w.db, w.root, w.a)).token;
  tokens.cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
  tokens.manager = (await fullSession(w.db, w.manager, w.a)).token;
  const stale = await fullSession(w.db, w.root, w.a);
  await ageSession(w.db, stale.sessionId, 11 * 60);
  tokens.stale = stale.token;
  asset = await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "text/plain",
    title: "An invented ledger scan",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  });
}, 120_000);

afterAll(async () => {
  await scanned.service.stopFileScans();
  await scanned.app.close();
  await plain.app.close();
  await clamd.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(filesDir, { recursive: true, force: true });
});

describe("releasing a false positive", () => {
  it("lists the quarantined file, releases it with a reason, rescans it and serves it once clean", async () => {
    clamd.mode = "detect";
    const body = Buffer.concat([
      Buffer.from("An invented ledger page. "),
      Buffer.from(FAKE_VIRUS_MARKER),
    ]);
    const file = await add(body, "ledger.txt");
    await scanned.service.scanQueuedFiles();
    expect((await send(scanned.base, content(file), { as: "cataloger" })).status).toBe(423);

    const list = await quarantined();
    expect(list).toHaveLength(1);
    const [item] = list;
    expect(item).toMatchObject({
      signature: FAKE_SIGNATURE,
      size: body.length,
      fileCount: 1,
      files: [{ fileId: file, recordId: asset, name: "ledger.txt" }],
    });
    expect(item?.quarantinedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const sha256 = item?.sha256 ?? "";

    // The scanner's signatures were fixed: it no longer flags the bytes.
    clamd.mode = "ok";
    const done = await release({
      sha256,
      signature: FAKE_SIGNATURE,
      reason: "  The scanner's vendor confirmed a false positive.  ",
    });
    expect([done.status, done.json]).toEqual([200, { released: true }]);
    // Its fresh scan, which the release sets off, may have ended already.
    const told = await events(sha256);
    expect(told.slice(2).map((e) => e.kind)).toEqual(told.length > 2 ? ["clean"] : []);
    expect(told.slice(0, 2)).toEqual([
      { kind: "infected", signature: FAKE_SIGNATURE, reason: null, actor: "system:virus-scan" },
      {
        kind: "released",
        signature: FAKE_SIGNATURE,
        reason: "The scanner's vendor confirmed a false positive.",
        actor: `user:${w.root}`,
      },
    ]);
    // Not served until its fresh scan; no longer listed as quarantined.
    expect(await quarantined()).toEqual([]);
    const row = await w.db.rows<{ state: string }>(sql`
      SELECT state FROM public.file_scans WHERE sha256 = ${sha256}`);
    expect(["pending", "clean"]).toContain(row[0]?.state);
  });

  it("puts a released file back in quarantine when the fresh scan still finds something", async () => {
    clamd.mode = "detect";
    const body = Buffer.concat([
      Buffer.from("An invented second page. "),
      Buffer.from(FAKE_VIRUS_MARKER),
    ]);
    const file = await add(body, "second.txt");
    await scanned.service.scanQueuedFiles();
    const sha256 = (await quarantined()).find((q) => q.files[0]?.fileId === file)?.sha256 ?? "";
    expect(sha256).not.toBe("");
    const done = await release({
      sha256,
      signature: FAKE_SIGNATURE,
      reason: "Worth a second look.",
    });
    expect(done.status).toBe(200);
    // Never served meanwhile: pending, or already quarantined again by the
    // queue the release kicked.
    const waiting = await send(scanned.base, content(file), { as: "cataloger" });
    expect([409, 423]).toContain(waiting.status);
    await scanned.service.scanQueuedFiles();
    expect((await send(scanned.base, content(file), { as: "cataloger" })).status).toBe(423);
    expect((await events(sha256)).map((e) => e.kind)).toEqual(["infected", "released", "infected"]);
  });

  it("serves a released file once its fresh scan is clean", async () => {
    clamd.mode = "detect";
    const body = Buffer.concat([
      Buffer.from("An invented third page. "),
      Buffer.from(FAKE_VIRUS_MARKER),
    ]);
    const file = await add(body, "third.txt");
    await scanned.service.scanQueuedFiles();
    const sha256 = (await quarantined()).find((q) => q.files[0]?.fileId === file)?.sha256 ?? "";
    clamd.mode = "ok";
    expect(
      (await release({ sha256, signature: FAKE_SIGNATURE, reason: "Checked by hand." })).status,
    ).toBe(200);
    await scanned.service.scanQueuedFiles();
    const served = await send(scanned.base, content(file), { as: "cataloger" });
    expect(served.status).toBe(200);
    expect(served.body.equals(body)).toBe(true);
    clamd.mode = "detect";
  });

  it("is for system managers only, with a recent sign-in", async () => {
    clamd.mode = "detect";
    const file = await add(
      Buffer.concat([Buffer.from("An invented fourth page. "), Buffer.from(FAKE_VIRUS_MARKER)]),
      "fourth.txt",
    );
    await scanned.service.scanQueuedFiles();
    const sha256 = (await quarantined()).find((q) => q.files[0]?.fileId === file)?.sha256 ?? "";
    const ask = { sha256, signature: FAKE_SIGNATURE, reason: "Not mine to release." };
    for (const who of ["manager", "cataloger"]) {
      const list = await send(scanned.base, "/api/system/file-scans/quarantined", { as: who });
      expect([who, list.status]).toEqual([who, 403]);
      expect([who, (await release(ask, who)).status]).toEqual([who, 403]);
    }
    const anonymous = await send(scanned.base, "/api/system/file-scans/quarantined");
    expect(anonymous.status).toBe(401);
    const stale = await release(ask, "stale");
    expect([stale.status, stale.json]).toEqual([403, { error: "reauthentication_required" }]);
    expect((await events(sha256)).map((e) => e.kind)).toEqual(["infected"]);
    // Kept for the next test.
    tokens.sha = sha256;
  });

  it("refuses a stale screen, a file not quarantined, another organization's content and bad input", async () => {
    const sha256 = tokens.sha ?? "";
    const changed = await release({ sha256, signature: "Oculus.Other.Marker", reason: "Stale." });
    expect([changed.status, changed.json]).toEqual([409, { error: "scan_changed" }]);
    const notQuarantined = await release({
      sha256: "c".repeat(64),
      signature: FAKE_SIGNATURE,
      reason: "No such file.",
    });
    expect([notQuarantined.status, notQuarantined.json]).toEqual([
      409,
      { error: "not_quarantined" },
    ]);
    // Another organization's quarantined content: the same answer as none.
    const theirs = "d".repeat(64);
    await w.db.transaction(async (tx) => {
      await queueScan(tx, w.b, theirs);
      await recordScanResult(
        tx,
        w.b,
        theirs,
        { state: "infected", signature: FAKE_SIGNATURE },
        "system:virus-scan",
        0,
      );
    });
    const other = await release({ sha256: theirs, signature: FAKE_SIGNATURE, reason: "Theirs." });
    expect([other.status, other.json]).toEqual([409, { error: "not_quarantined" }]);
    expect(
      (
        await w.db.rows<{ state: string }>(sql`
        SELECT state FROM public.file_scans WHERE organization_id = ${w.b}::uuid`)
      )[0]?.state,
    ).toBe("infected");
    for (const [what, body] of [
      ["no reason", { sha256, signature: FAKE_SIGNATURE }],
      ["blank reason", { sha256, signature: FAKE_SIGNATURE, reason: "   " }],
      ["two lines", { sha256, signature: FAKE_SIGNATURE, reason: "one\ntwo" }],
      ["too long", { sha256, signature: FAKE_SIGNATURE, reason: "x".repeat(1001) }],
      ["not a hash", { sha256: "../../etc", signature: FAKE_SIGNATURE, reason: "Bad." }],
      ["not a signature", { sha256, signature: "has spaces in it", reason: "Bad." }],
      ["a number", { sha256, signature: FAKE_SIGNATURE, reason: 42 }],
    ] as const) {
      const r = await release(body);
      expect([what, r.status, r.json.error]).toEqual([what, 422, "invalid"]);
    }
    const extra = await release({
      sha256,
      signature: FAKE_SIGNATURE,
      reason: "Ok.",
      state: "clean",
    });
    expect([extra.status, extra.json.error]).toEqual([422, "invalid"]);
    expect((await events(sha256)).map((e) => e.kind)).toEqual(["infected"]);
  });

  it("never serves a released file no scan has found clean, also from a server without a scanner", async () => {
    clamd.mode = "detect";
    const body = Buffer.concat([
      Buffer.from("An invented fifth page. "),
      Buffer.from(FAKE_VIRUS_MARKER),
    ]);
    const file = await add(body, "fifth.txt");
    await scanned.service.scanQueuedFiles();
    const sha256 = (await quarantined()).find((q) => q.files[0]?.fileId === file)?.sha256 ?? "";
    expect(sha256).not.toBe("");
    // The scanner goes down: the fresh scan fails.
    clamd.mode = "error";
    expect(
      (await release({ sha256, signature: FAKE_SIGNATURE, reason: "Checked by hand." })).status,
    ).toBe(200);
    await scanned.service.scanQueuedFiles();
    const state = async () =>
      (
        await w.db.rows<{ state: string }>(
          sql`SELECT state FROM public.file_scans WHERE sha256 = ${sha256}`,
        )
      )[0]?.state;
    expect(await state()).toBe("failed");
    // A server with no scanner reads pending and failed files as "not
    // scanned" and serves them (D-113): not this one, flagged and never
    // found clean since.
    for (const to of [plain.base, scanned.base]) {
      const r = await send(to, content(file), { as: "cataloger" });
      expect([r.status, r.json]).toEqual([409, { error: "scan_failed" }]);
    }
    // The list says which server has nothing to scan it with (S-084): only
    // there is asking again later no use.
    for (const [to, stalled] of [
      [plain.base, true],
      [scanned.base, false],
    ] as const) {
      const list = await send(to, `/api/records/${asset}/files`, { as: "cataloger" });
      expect(list.status, list.body.toString()).toBe(200);
      const listed = (list.json.files as { id: string; scan: string; scanStalled: boolean }[]).find(
        (f) => f.id === file,
      );
      expect([listed?.scan, listed?.scanStalled]).toEqual(["failed", stalled]);
    }
    // Scanned again and clean: served by both.
    clamd.mode = "ok";
    const again = await send(scanned.base, "/api/system/file-scans/rescan", {
      as: "root",
      method: "POST",
      body: Buffer.from("{}"),
      headers: { "content-type": "application/json" },
    });
    expect(again.status, again.body.toString()).toBe(200);
    await scanned.service.scanQueuedFiles();
    expect(await state()).toBe("clean");
    for (const to of [plain.base, scanned.base]) {
      expect((await send(to, content(file), { as: "cataloger" })).status).toBe(200);
    }
    const after = await send(plain.base, `/api/records/${asset}/files`, { as: "cataloger" });
    expect(
      (after.json.files as { id: string; scanStalled: boolean }[]).find((f) => f.id === file)
        ?.scanStalled,
    ).toBe(false);
    clamd.mode = "detect";
  });

  it("releases nothing no stored file names, and nothing larger than the scanner takes", async () => {
    // Quarantined, but its last file was removed: never scanned again.
    const orphan = "e".repeat(64);
    const flag = (sha256: string) =>
      w.db.transaction(async (tx) => {
        await queueScan(tx, w.a, sha256);
        await recordScanResult(
          tx,
          w.a,
          sha256,
          { state: "infected", signature: FAKE_SIGNATURE },
          "system:virus-scan",
          0,
        );
      });
    await flag(orphan);
    const none = await release({ sha256: orphan, signature: FAKE_SIGNATURE, reason: "No file." });
    expect([none.status, none.json]).toEqual([409, { error: "not_quarantined" }]);
    // Stored by a server without a scanner, larger than this scanner's
    // megabyte: a release could never end in a clean scan.
    const big = Buffer.alloc(1024 * 1024 + 1, "An invented long page. ");
    const stored = await send(plain.base, `/api/records/${asset}/files`, {
      as: "cataloger",
      method: "POST",
      body: big,
      headers: {
        "content-type": "application/octet-stream",
        "if-match": '"v1"',
        [FILE_NAME_HEADER]: encodeURIComponent("long.txt"),
      },
    });
    expect([200, 201], stored.body.toString()).toContain(stored.status);
    const sha256 = createHash("sha256").update(big).digest("hex");
    await flag(sha256);
    const large = await release({ sha256, signature: FAKE_SIGNATURE, reason: "Too large." });
    expect([large.status, large.json]).toEqual([413, { error: "too_large_to_scan" }]);
    const states = await w.db.rows<{ state: string }>(sql`
      SELECT state FROM public.file_scans
      WHERE organization_id = ${w.a}::uuid AND sha256 IN (${orphan}, ${sha256})`);
    expect(states.map((r) => r.state)).toEqual(["infected", "infected"]);
    expect((await events(sha256)).map((e) => e.kind)).toEqual(["infected"]);
  });

  it("releases nothing without a scanner, and lists the quarantined files still", async () => {
    const sha256 = tokens.sha ?? "";
    expect((await quarantined(plain.base)).map((q) => q.sha256)).toContain(sha256);
    const r = await release(
      { sha256, signature: FAKE_SIGNATURE, reason: "No scanner to check it." },
      "root",
      plain.base,
    );
    expect([r.status, r.json]).toEqual([409, { error: "scanning_off" }]);
    expect((await events(sha256)).map((e) => e.kind)).toEqual(["infected"]);
  });

  // S-072 (D-124): the scan events in the audit trail, for system managers.
  it("shows infected verdicts, rescans and releases with their reasons in the audit trail", async () => {
    const rescan = await send(scanned.base, "/api/system/file-scans/rescan", {
      as: "root",
      method: "POST",
      body: Buffer.from("{}"),
      headers: { "content-type": "application/json" },
    });
    expect(rescan.status).toBe(200);
    // The rescans run first, so no event lands while the trail is paged (review of S-072).
    await scanned.service.scanQueuedFiles();
    const r = await send(scanned.base, "/api/audit?limit=100", { as: "root" });
    expect(r.status, r.body.toString()).toBe(200);
    const scans = (r.json.entries as Record<string, unknown>[]).filter((e) => e.type === "scan");
    // Clean and failed results aren't listed: only the notable ones.
    expect(new Set(scans.map((e) => e.kind))).toEqual(new Set(["infected", "released", "rescan"]));
    const released = scans.find(
      (e) =>
        e.kind === "released" && e.reason === "The scanner's vendor confirmed a false positive.",
    );
    expect(released).toMatchObject({
      actor: `user:${w.root}`,
      signature: FAKE_SIGNATURE,
      fileName: "ledger.txt",
      recordId: asset,
      title: "An invented ledger scan",
      files: 1,
      queued: null,
    });
    expect(released?.actorName).toEqual(expect.any(String));
    const infected = scans.find((e) => e.kind === "infected");
    expect(infected).toMatchObject({
      actor: "system:virus-scan",
      signature: FAKE_SIGNATURE,
      reason: null,
    });
    const all = scans.find((e) => e.kind === "rescan");
    expect(all).toMatchObject({ sha256: null, fileName: null, recordId: null, files: 0 });
    expect(all?.queued).toEqual(expect.any(Number));
    // Pages through them with the cursor.
    const first = await send(scanned.base, "/api/audit?limit=1", { as: "root" });
    const next = first.json.next as string;
    expect(next).toMatch(/_[a-z]/);
    let after: string | null = next;
    let seen = 0;
    while (after !== null && seen < 200) {
      const page = await send(
        scanned.base,
        `/api/audit?limit=50&after=${encodeURIComponent(after)}`,
        {
          as: "root",
        },
      );
      expect(page.status, page.body.toString()).toBe(200);
      seen += (page.json.entries as unknown[]).length;
      after = page.json.next as string | null;
    }
    expect(seen).toBe((r.json.entries as unknown[]).length - 1);
    // A scan line's own cursor goes on to the line after it.
    const listed = r.json.entries as Record<string, unknown>[];
    const at = listed.findIndex((e) => e.type === "scan");
    const upTo = await send(scanned.base, `/api/audit?limit=${String(at + 1)}`, { as: "root" });
    const scanCursor = upTo.json.next as string;
    expect(scanCursor).toMatch(/_v[0-9a-f-]{36}$/);
    const after1 = await send(
      scanned.base,
      `/api/audit?limit=1&after=${encodeURIComponent(scanCursor)}`,
      { as: "root" },
    );
    expect((after1.json.entries as unknown[])[0]).toEqual(listed[at + 1]);
    // A record filter keeps the events of its files' contents, not rescans of every file.
    const one = await send(scanned.base, `/api/audit?limit=100&record=${asset}`, { as: "root" });
    const kinds = (one.json.entries as Record<string, unknown>[])
      .filter((e) => e.type === "scan")
      .map((e) => e.kind);
    expect(kinds).toContain("released");
    expect(kinds).not.toContain("rescan");
    // Filtered by person: the system manager's releases and rescans, not the scanner's verdicts.
    const mine = await send(scanned.base, `/api/audit?limit=100&person=${w.root}`, { as: "root" });
    const mineKinds = (mine.json.entries as Record<string, unknown>[])
      .filter((e) => e.type === "scan")
      .map((e) => e.kind);
    expect(mineKinds).not.toContain("infected");
    expect(mineKinds).toContain("released");
  });

  it("shows no scan events to anyone but a system manager", async () => {
    const r = await send(scanned.base, "/api/audit?limit=100", { as: "manager" });
    expect(r.status, r.body.toString()).toBe(200);
    expect((r.json.entries as Record<string, unknown>[]).some((e) => e.type === "scan")).toBe(
      false,
    );
    // The manager does see the record's other history (the trail isn't simply empty).
    expect((r.json.entries as unknown[]).length).toBeGreaterThan(0);
  });
});

describe("quarantined deed scans (S-111)", () => {
  it("are listed by their accession and released like a catalog file", async () => {
    clamd.mode = "detect";
    const accessionId = randomUUID();
    await w.db.execute(sql`
      INSERT INTO public.accessions (organization_id, id, definition, number_key, created_by,
        updated_by)
      VALUES (${w.a}::uuid, ${accessionId}::uuid, ${JSON.stringify({
        id: accessionId,
        organizationId: w.a,
        number: { type: "accession_number", value: "2026.111" },
        receivedOn: "2026-03-14",
        method: "gift",
        deedStatus: "signed",
        deedSignedOn: "2026-03-20",
        records: [],
      })}::jsonb, '2026.111', ${w.root}::uuid, ${w.root}::uuid)`);
    const body = Buffer.concat([
      Buffer.from("%PDF-1.7\n% an invented deed\n"),
      Buffer.from(FAKE_VIRUS_MARKER),
      Buffer.from("\n%%EOF\n"),
    ]);
    const made = await send(scanned.base, `/api/accessions/${accessionId}/files`, {
      as: "root",
      method: "POST",
      body,
      headers: {
        "content-type": "application/pdf",
        [FILE_NAME_HEADER]: encodeURIComponent("Invented deed, signed.pdf"),
      },
    });
    expect(made.status, made.body.toString()).toBe(201);
    const fileId = (made.json.file as { id: string }).id;
    await scanned.service.scanQueuedFiles();
    const sha256 = createHash("sha256").update(body).digest("hex");

    // Listed, though no catalog file names it, by its accession and number.
    const item = (await quarantined()).find((q) => q.sha256 === sha256);
    expect(item).toMatchObject({
      signature: FAKE_SIGNATURE,
      size: body.length,
      fileCount: 0,
      files: [],
      deedScanCount: 1,
      deedScans: [
        { fileId, accessionId, accessionNumber: "2026.111", name: "Invented deed, signed.pdf" },
      ],
      otherCount: 0,
    });
    // Not for anyone but system managers, as every quarantined file.
    expect(
      (await send(scanned.base, "/api/system/file-scans/quarantined", { as: "manager" })).status,
    ).toBe(403);

    // Released, as a catalog file is: logged, scanned again, no longer listed.
    clamd.mode = "ok";
    const done = await release({
      sha256,
      signature: FAKE_SIGNATURE,
      reason: "The vendor confirmed a false positive in the deed scan.",
    });
    expect([done.status, done.json]).toEqual([200, { released: true }]);
    expect((await events(sha256)).map((e) => e.kind)).toEqual(["infected", "released"]);
    expect((await quarantined()).some((q) => q.sha256 === sha256)).toBe(false);
  });
});
