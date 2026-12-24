// Storage health (S-595, D-782): every stored file counted by its good
// copies and by what needs attention, each count the length of the list
// behind it, for system managers only. The numbers are read from what the
// other passes saved; here those are written straight in. Files are invented.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RecordId } from "@oculus/core";
import type { StaffNotification } from "@oculus/core/notifications";
import { sql } from "@oculus/db";
import {
  HEALTH_LISTS,
  HEALTH_PAGE,
  offsiteFileKey,
  saveOffsiteState,
  saveFixityCheck,
  storageHealthFiles,
  sweepFixityDue,
  type HealthList,
} from "@oculus/db/on-demand";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { actorOf } from "../../service/src/people.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, INC, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let dir: string;
let store: FileStore;
let service: RecordService;
let app: FastifyInstance;
let asset: RecordId;
const tokens: Record<string, string> = {};
const second: Record<string, string> = {};
const target = randomUUID();
const file: Record<string, string> = {};

const ctx = () => ({ organizationId: w.a, actor: actorOf(w.root) });

async function attach(name: string, bytes: number): Promise<string> {
  const body = randomBytes(bytes);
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
    name: `${name}.tif`,
    expectedVersion: rows[0]?.version ?? 1,
  });
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
  return createHash("sha256").update(body).digest("hex");
}

async function get(path: string, as: string) {
  const res = await app.inject({
    method: "GET",
    url: `/api/system/preservation/health${path}`,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: w.a1,
      cookie: `${OCULUS_COOKIES.session}=${tokens[as] ?? ""}`,
    },
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

interface Report {
  counts: Record<HealthList, { files: number; bytes: number }>;
  copies: number[];
  lastCheckedAt: string | null;
  secondLocation: boolean;
  offsite: { enabled: boolean; problem: string | null };
}
interface Row {
  name: string | null;
  recordTitle: string | null;
  copies: number;
  outcome: string | null;
  secondOutcome: string | null;
  offsiteAt: string | null;
  risk: string | null;
  scannedAt: string | null;
}
const report = async () => (await get("", "root")).json as unknown as Report;
const filesOf = async (list: string) =>
  (await get(`/files?list=${list}`, "root")).json as unknown as {
    files: Row[];
    next: string | null;
  };
const names = async (list: string) =>
  (await filesOf(list)).files.map((f) => (f.name ?? "").replace(".tif", "")).sort();

beforeAll(async () => {
  w = await makeWorld();
  dir = mkdtempSync(join(tmpdir(), "oculus-health-"));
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
    routes: staffApiRoutes({
      db: w.db,
      service,
      log: () => undefined,
      secondLocationEnv: second,
    }),
  });
  tokens.root = (await fullSession(w.db, w.root, w.a)).token;
  tokens.cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

describe("storage health (S-595)", () => {
  it("counts nothing with no files, and is for system managers only", async () => {
    const empty = await report();
    expect(empty.counts.all).toEqual({ files: 0, bytes: 0 });
    expect(empty).toMatchObject({ copies: [0, 0, 0, 0], lastCheckedAt: null });
    expect((await get("", "cataloger")).status).toBe(403);
    expect((await get("/files?list=all", "cataloger")).status).toBe(403);
    expect((await get("/files?list=everything", "root")).status).toBe(422);
    expect((await get("/files?list=all&after=x", "root")).status).toBe(422);
  });

  it("counts each file by its good copies, its check, its format and its scan", async () => {
    for (const [name, bytes] of [
      ["safe", 1000],
      ["here", 200],
      ["changed", 300],
      ["lost", 40],
      ["fresh", 5],
    ] as const) {
      file[name] = await attach(name, bytes);
    }
    const of = (name: string): string => file[name] ?? "";
    await saveFixityCheck(w.db, w.a, of("safe"), "ok");
    await saveFixityCheck(w.db, w.a, of("safe"), "ok", undefined, "second");
    await saveFixityCheck(w.db, w.a, of("here"), "ok");
    // Changed here, but a good copy off-site.
    await saveFixityCheck(w.db, w.a, of("changed"), "mismatch", { sha256: null, bytes: 1 });
    // Gone here and unreadable there: no good copy.
    await saveFixityCheck(w.db, w.a, of("lost"), "missing");
    await saveFixityCheck(w.db, w.a, of("lost"), "unreadable", undefined, "second");
    await w.db.execute(sql`
      INSERT INTO public.offsite_settings (organization_id, enabled, address, region, key_id,
        secret_sealed, secret_hint, bags, target_id, version, changed_by)
      VALUES (${w.a}::uuid, true, 'https://s3.example.org/invented', 'us-east-1', 'AKIDFAKE01',
        ${randomBytes(60)}, 'abcd', false, ${target}::uuid, 1, ${actorOf(w.root)})`);
    for (const [name, at] of [
      ["safe", target],
      ["changed", target],
      // In storage used before: it doesn't count.
      ["here", randomUUID()],
    ] as const) {
      await w.db.execute(sql`
        INSERT INTO public.offsite_copies (organization_id, target_id, object_key, kind, sha256,
          byte_size, state, copied_at, checked_at)
        VALUES (${w.a}::uuid, ${at}::uuid, ${offsiteFileKey(w.a, of(name))}, 'file', ${of(name)},
          10, 'copied', now(), now())`);
    }
    await w.db.execute(sql`
      INSERT INTO public.file_formats (organization_id, sha256, puid, name, risk, media_type, identifier)
      VALUES (${w.a}::uuid, ${of("safe")}, 'fmt/353', 'Tagged Image File Format', 'preferred',
              'image/tiff', 'oculus 1'),
             (${w.a}::uuid, ${of("here")}, 'fmt/116', 'Windows Bitmap', 'at_risk', 'image/bmp', 'oculus 1')`);
    await w.db.execute(sql`
      INSERT INTO public.file_scans (organization_id, sha256, state)
      VALUES (${w.a}::uuid, ${of("safe")}, 'pending') ON CONFLICT DO NOTHING`);
    await w.db.execute(sql`
      UPDATE public.file_scans SET state = 'clean', scanned_at = now(), next_attempt_at = NULL
      WHERE organization_id = ${w.a}::uuid AND sha256 = ${of("safe")}`);

    // With no second location set, copies recorded there don't count.
    const without = await report();
    expect(without).toMatchObject({
      secondLocation: false,
      offsite: { enabled: true, problem: null },
      copies: [1, 3, 1, 0],
    });
    second.OCULUS_SECOND_COPY_DIR = "/invented/second";
    const all = await report();
    expect(all.secondLocation).toBe(true);
    expect(all.copies).toEqual([1, 3, 0, 1]);
    expect(all.lastCheckedAt).not.toBeNull();
    expect(all.counts).toEqual({
      all: { files: 5, bytes: 1545 },
      no_good_copy: { files: 1, bytes: 40 },
      one_copy: { files: 3, bytes: 505 },
      failing: { files: 2, bytes: 340 },
      never_checked: { files: 1, bytes: 5 },
      overdue: { files: 0, bytes: 0 },
      at_risk: { files: 1, bytes: 200 },
      no_offsite: { files: 3, bytes: 245 },
      never_scanned: { files: 4, bytes: 545 },
    });
    expect(await names("no_good_copy")).toEqual(["lost"]);
    expect(await names("one_copy")).toEqual(["changed", "fresh", "here"]);
    expect(await names("failing")).toEqual(["changed", "lost"]);
    expect(await names("never_checked")).toEqual(["fresh"]);
    expect(await names("at_risk")).toEqual(["here"]);
    expect(await names("no_offsite")).toEqual(["fresh", "here", "lost"]);
    expect(await names("never_scanned")).toEqual(["changed", "fresh", "here", "lost"]);
    for (const list of HEALTH_LISTS) {
      expect((await filesOf(list)).files.length, list).toBe(all.counts[list].files);
    }
    expect((await filesOf("no_good_copy")).files[0]).toMatchObject({
      recordTitle: "An invented scan",
      copies: 0,
      outcome: "missing",
      secondOutcome: "unreadable",
      offsiteAt: null,
      scannedAt: null,
    });
  });

  it("counts a format by the organization's own mark over Oculus's (S-590)", async () => {
    await w.db.execute(sql`
      INSERT INTO public.format_risk_marks (organization_id, format_key, format_name, risk, reason, marked_by)
      VALUES (${w.a}::uuid, 'fmt/353', 'Tagged Image File Format', 'at_risk', 'An invented reason',
              ${actorOf(w.root)})`);
    expect((await report()).counts.at_risk.files).toBe(2);
    expect((await filesOf("at_risk")).files.map((f) => f.risk)).toEqual(["at_risk", "at_risk"]);
  });

  it("tells the bell of files short of copies, off-site trouble and formats at risk (S-847)", async () => {
    const KINDS = ["files_short_copies", "offsite_trouble", "formats_at_risk"];
    const bell = async (as: string) => {
      const res = await app.inject({
        method: "GET",
        url: "/api/notifications",
        headers: {
          origin: SAME_ORIGIN.origin,
          [SITE_HEADER]: w.a1,
          cookie: `${OCULUS_COOKIES.session}=${tokens[as] ?? ""}`,
        },
      });
      const list = res.json<{ notifications: StaffNotification[]; missing: string[] }>();
      expect(list.missing).toEqual([]);
      return KINDS.flatMap((kind) => list.notifications.filter((n) => n.kind === kind));
    };
    const risk = { kind: "formats_at_risk", count: 2, link: "/settings/preservation" };
    // Files stored this week still have time to reach their other places.
    expect(await bell("root")).toMatchObject([risk]);
    await w.db.execute(sql`
      UPDATE public.file_fixity_due SET stored_at = stored_at - interval '8 days'`);
    expect(await bell("root")).toMatchObject([
      {
        kind: "files_short_copies",
        count: 1,
        detail: "none",
        group: "system",
        urgent: false,
        link: "/settings/storage-health",
      },
      risk,
    ]);
    // With its good copy back, the three with only one are told of.
    await saveFixityCheck(w.db, w.a, file.lost ?? "", "ok");
    await saveFixityCheck(w.db, w.a, file.lost ?? "", "ok", undefined, "second");
    const [one] = await bell("root");
    expect(one).toMatchObject({ kind: "files_short_copies", count: 3 });
    expect(one?.detail).toBeUndefined();
    await saveOffsiteState(w.db, w.a, "unreachable");
    expect(await bell("root")).toMatchObject([
      { count: 3 },
      { kind: "offsite_trouble", link: "/settings/offsite" },
      risk,
    ]);
    expect(await bell("cataloger")).toEqual([]);
    // One copy is all there can be when no other place is set.
    delete second.OCULUS_SECOND_COPY_DIR;
    await w.db.execute(sql`UPDATE public.offsite_settings SET enabled = false`);
    expect(await bell("root")).toMatchObject([risk]);
    // As the other tests expect it.
    second.OCULUS_SECOND_COPY_DIR = "/invented/second";
    await saveFixityCheck(w.db, w.a, file.lost ?? "", "missing");
  });

  it("counts a check that is late, never one of a failing file", async () => {
    await w.db.execute(sql`
      UPDATE public.file_fixity_due SET due_at = now() - interval '8 days'
      WHERE location = 'primary'`);
    // As the report reads it, before a sweep puts the rows right again.
    const late = await storageHealthFiles(w.db, w.a, true, "overdue", undefined);
    expect(late.map((f) => f.name).sort()).toEqual(["fresh.tif", "here.tif", "safe.tif"]);
    expect((await report()).counts.overdue.files).toBe(0);
  });

  it("gives a long list a page at a time, each file once", async () => {
    await w.db.execute(sql`
      INSERT INTO public.file_fixity_due (organization_id, sha256, location, byte_size, stored_at, due_at)
      SELECT ${w.a}::uuid, encode(sha256(convert_to('invented ' || i, 'UTF8')), 'hex'), 'primary', 1,
             now(), now() + interval '1 day' FROM generate_series(1, 70) i`);
    const first = await filesOf("all");
    expect(first.files).toHaveLength(HEALTH_PAGE);
    const rest = await filesOf(`all&after=${first.next ?? ""}`);
    expect(rest.files).toHaveLength(75 - HEALTH_PAGE);
    expect(rest.next).toBeNull();
    // One held by another kind of file only has no name.
    expect([...first.files, ...rest.files].filter((f) => f.name === null)).toHaveLength(70);
    await sweepFixityDue(w.db);
    expect((await report()).counts.all.files).toBe(5);
  });
});
