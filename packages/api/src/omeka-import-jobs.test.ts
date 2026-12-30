// The Omeka S import's workspace and jobs (T-099a, D-528) over a fresh
// database as the writer role, a file store and an import folder in temporary
// folders (never a real OCULUS_FILES_DIR), and a stand-in reader that writes
// the fixture snapshot (never the Society's Omeka site): system managers
// only; read, default mapping, dry run (nothing written), import with
// progress and a report kept; a stop; a saved mapping checked against the
// template. Invented records.
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  OMEKA_MANIFEST_FILE,
  newOmekaManifest,
  omekaPageFile,
  type OmekaResource,
} from "@oculus/core/omeka";
import {
  grantWriterRole,
  insertOrganization,
  loadSecretKeyring,
  migrate,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  createService,
  openFileStore,
  type FileStore,
  type RecordService,
  type ServiceResult,
} from "@oculus/service";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import {
  OMEKA_TEST_ITEMS,
  OMEKA_TEST_ITEM_SETS,
  OMEKA_TEST_MEDIA,
  OMEKA_TEST_PROPERTIES,
  OMEKA_TEST_SITES,
  OMEKA_TEST_TEMPLATE,
} from "../../core/src/omeka.fixtures.js";
import {
  actorOf,
  grant,
  makeSite,
  people,
  type People,
} from "../../service/src/people.fixtures.js";
import {
  loadOmekaSnapshot,
  omekaImports,
  type OmekaImports,
  type OmekaImportsOptions,
} from "./omeka-import-jobs.js";
import { importLock } from "./import-lock.js";
import { runImportPart } from "./import-job-runner.js";
import { importQueue } from "./import-queue.js";
import type { OmekaReadOptions, OmekaReadResult } from "./omeka-snapshot-read.js";
import { SNAPSHOT_ZIP_LIMITS } from "./omeka-snapshot-zip.js";
import { makeZip, type ZipPart } from "./zip.fixtures.js";

interface Setup {
  testDb: TestDatabase;
  owner: Database;
  writer: Database;
  roles: string[];
  dirs: string[];
  store: FileStore;
}

let setup: Promise<Setup> | undefined;
let s: Setup;
let service: RecordService;
let folks: People;
let peopleReady: Promise<People> | undefined;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

async function ready(): Promise<void> {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const roles = [`oculus_t099a_writer_${newRecordId().slice(0, 8)}`];
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", roles[0] ?? ""));
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction((q) => grantWriterRole(q, roles[0] ?? ""));
    const u = new URL(testDb.url);
    u.username = roles[0] ?? "";
    const filesDir = mkdtempSync(join(tmpdir(), "oculus-t099a-files-"));
    const store = await openFileStore({ dir: filesDir });
    return {
      testDb,
      owner,
      writer: openDatabase(u.toString(), { max: 4 }),
      roles,
      dirs: [filesDir],
      store,
    };
  })();
  s = await setup;
  service = createService(s.writer, { files: s.store });
  peopleReady ??= (async () => {
    expect(await service.bindFileStore()).toEqual({ ok: true });
    const holding = newOrganizationId();
    ok(await insertOrganization(s.owner, { id: holding, name: "Invented Holding Society" }));
    return people(s.owner, holding);
  })();
  folks = await peopleReady;
}

beforeAll(() => ready().catch(() => undefined));

afterAll(async () => {
  const done = await setup?.catch(() => undefined);
  if (!done) return;
  for (const pool of [done.writer, done.owner]) await pool.close();
  await done.testDb.drop();
  for (const dir of done.dirs) rmSync(dir, { recursive: true, force: true });
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    for (const role of done.roles) {
      await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", role));
    }
  } finally {
    await server.close();
  }
});

function ok<T>(result: Validated<T> | ServiceResult<T> | undefined): T {
  if (result === undefined) throw new Error("not found");
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

const original = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("an invented scan of a postcard"),
]);

/** A stand-in reader: writes the fixture snapshot, or waits for a stop. */
function fixtureReader(log: OmekaReadOptions[], wait = false) {
  return async (options: OmekaReadOptions): Promise<OmekaReadResult> => {
    log.push(options);
    if (wait) {
      await new Promise<void>((resolve) => {
        options.signal?.addEventListener(
          "abort",
          () => {
            resolve();
          },
          { once: true },
        );
      });
      return { ok: false, code: "stopped" };
    }
    const pages: Partial<Record<OmekaResource, readonly unknown[]>> = {
      vocabularies: [],
      properties: OMEKA_TEST_PROPERTIES,
      resource_classes: [],
      resource_templates: [],
      sites: OMEKA_TEST_SITES,
      item_sets: OMEKA_TEST_ITEM_SETS,
      items: OMEKA_TEST_ITEMS,
      media: OMEKA_TEST_MEDIA,
    };
    const base = newOmekaManifest("https://omeka.invalid/omeka", "2026-12-14T10:00:00.000Z");
    const resources = { ...base.resources };
    for (const [resource, entries] of Object.entries(pages) as [OmekaResource, unknown[]][]) {
      mkdirSync(join(options.dir, resource), { recursive: true });
      writeFileSync(join(options.dir, omekaPageFile(resource, 1)), JSON.stringify(entries));
      resources[resource] = { pages: 1, count: entries.length, done: true };
      options.onProgress?.({ resource, pages: 1, count: entries.length });
    }
    mkdirSync(join(options.dir, "files"), { recursive: true });
    writeFileSync(join(options.dir, "files", "31"), original);
    const manifest = {
      ...base,
      resources,
      files: {
        "31": {
          bytes: original.length,
          sha256: createHash("sha256").update(original).digest("hex"),
        },
      },
      filesDone: true,
      finishedAt: "2026-12-14T10:01:00.000Z",
    };
    writeFileSync(join(options.dir, OMEKA_MANIFEST_FILE), JSON.stringify(manifest));
    return { ok: true, manifest };
  };
}

interface World {
  org: OrganizationId;
  site: SiteId;
  root: UserId;
  manager: UserId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  const root = folks.root;
  const me = { organizationId: org, actor: actorOf(root) };
  const template: Record<string, unknown> & { fields: typeof OMEKA_TEST_TEMPLATE.fields } = {
    ...OMEKA_TEST_TEMPLATE,
  };
  delete template.organizationId;
  ok(
    await service.saveTemplate(
      me,
      { ...template, appliesTo: ["object", "archival_unit", "digital_asset"] },
      { expectedVersion: 0 },
    ),
  );
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const manager = await folks.member(org, `manager-${tag}`);
  await grant(service, root, org, { userId: manager, role: "site_manager", siteId: site });
  return { org, site, root, manager };
}

function imports(read: ReturnType<typeof fixtureReader>): OmekaImports {
  const root = mkdtempSync(join(tmpdir(), "oculus-t099a-imports-"));
  s.dirs.push(root);
  return omekaImports({ root, service, files: s.store, read });
}

describe("omekaImports (T-099a)", () => {
  it("reads, maps, dry-runs and imports with a report kept; the key is never kept", async () => {
    await ready();
    const w = await world();
    const context = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const log: OmekaReadOptions[] = [];
    const jobs = imports(fixtureReader(log));
    const before = ok(await jobs.status(context));
    expect(before).toMatchObject({ configured: true, snapshot: null, job: null });
    expect(await jobs.dryRun(context)).toMatchObject({
      ok: false,
      issues: [{ code: "no_snapshot" }],
    });

    ok(
      await jobs.startRead(context, {
        address: "https://omeka.invalid/omeka/api",
        keyIdentity: "inventedIdentity",
        keyCredential: "inventedCredential",
      }),
    );
    await jobs.settled(w.org);
    expect(log[0]).toMatchObject({ keyIdentity: "inventedIdentity" });
    const read = ok(await jobs.status(context));
    expect(read.job).toMatchObject({ kind: "read", state: "done" });
    expect(read.snapshot).toMatchObject({ source: "https://omeka.invalid/omeka", files: 1 });
    expect(JSON.stringify(read)).not.toContain("inventedCredential");

    const mapping = ok(await jobs.readMapping(context));
    expect(mapping.templateKey).toBe("item");
    const dry = ok(await jobs.dryRun(context));
    expect(dry.report.counts).toMatchObject({ items: 3, itemSets: 2, assets: 1 });
    expect(dry.snapshotFinished).toBe(true);
    // The dry run wrote nothing.
    expect(ok(await service.findOmekaRecords(context, 10))).toEqual([]);

    ok(await jobs.startImport(context));
    await jobs.settled(w.org);
    const after = ok(await jobs.status(context));
    expect(after.job).toMatchObject({ kind: "import", state: "done", done: 6, total: 6 });
    expect(after.reportKept).toBe(true);
    const report = ok(await jobs.report(context));
    expect(report).toMatchObject({
      format: "oculus-omeka-import-report",
      source: "https://omeka.invalid/omeka",
      result: { created: 6, filesAttached: 1, failureCount: 0 },
    });
    expect(JSON.stringify(report)).not.toContain("inventedCredential");
    expect(ok(await service.findOmekaRecords(context, 10))).toHaveLength(1);

    // Running again makes nothing twice: the mapping used was kept.
    expect(after.mappingSaved).toBe(true);
    ok(await jobs.startImport(context));
    await jobs.settled(w.org);
    expect(ok(await jobs.report(context)).result).toMatchObject({ created: 0, unchanged: 6 });
  });

  it("is done by the background job, a part at a time, its key sealed until then (S-1468)", async () => {
    await ready();
    const w = await world();
    const context = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const root = mkdtempSync(join(tmpdir(), "oculus-s1468-imports-"));
    s.dirs.push(root);
    const keyring = loadSecretKeyring({ OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY });
    const log: OmekaReadOptions[] = [];
    const read = fixtureReader(log);
    const problems: unknown[] = [];
    const request = (key: typeof keyring | null = keyring) =>
      omekaImports({
        root,
        service,
        files: s.store,
        read,
        hold: importLock(s.writer),
        queue: importQueue(s.writer, { later: true, keyring: key ?? undefined }),
      });
    const part = () =>
      runImportPart({
        db: s.writer,
        service,
        files: s.store,
        keyring,
        omekaDir: root,
        newspaperDir: undefined,
        log: (record) => problems.push(record),
        partMs: 0,
        noteMs: 1,
        read,
      });
    const jobNow = async () => ok(await request().status(context)).job;
    const asked = {
      address: "https://omeka.invalid/omeka/api",
      keyIdentity: "inventedIdentity",
      keyCredential: "inventedCredential",
      fresh: true,
    };
    // Never kept in the open: without a secret key it is refused.
    expect(await request(null).startRead(context, asked)).toMatchObject({
      issues: [{ code: "no_secret_key" }],
    });
    expect(ok(await request().startRead(context, asked)).job).toMatchObject({
      kind: "read",
      state: "running",
      background: true,
    });
    expect(log).toEqual([]);
    const kept = async () =>
      s.owner.rows<{ row: string; sealed: boolean }>(sql`
        SELECT to_jsonb(j)::text AS row, sealed IS NOT NULL AS sealed FROM public.import_jobs j
        WHERE organization_id = ${w.org}::uuid ORDER BY created_at DESC`);
    expect((await kept())[0]).toMatchObject({ sealed: true });
    expect(JSON.stringify(await kept())).not.toMatch(/inventedIdentity|inventedCredential/);
    expect(ok(await request().status(context)).job?.state).toBe("running");
    await part();
    expect(log[0]).toMatchObject({
      address: asked.address,
      keyIdentity: "inventedIdentity",
      keyCredential: "inventedCredential",
    });
    expect(await jobNow()).toMatchObject({ kind: "read", state: "done", background: true });
    expect((await kept())[0]).toMatchObject({ sealed: false });

    // The import: one or a few records a part, and the report as if it were one.
    ok(await request().startImport(context));
    expect(await request().saveMapping(context, {})).toMatchObject({
      issues: [{ code: "job_running" }],
    });
    let parts = 0;
    while ((await jobNow())?.state === "running" && parts < 50) {
      await part();
      parts += 1;
    }
    expect(problems).toEqual([]);
    expect(parts).toBeGreaterThan(2);
    expect(await jobNow()).toMatchObject({ kind: "import", state: "done", code: null });
    const { result } = ok(await request().report(context));
    expect(result).toMatchObject({
      created: 6,
      updated: 0,
      unchanged: 0,
      filesAttached: 1,
      failureCount: 0,
      stopped: false,
    });
    const [made] = await s.owner.rows<{ n: number }>(sql`
      SELECT count(*)::integer AS n FROM public.records WHERE organization_id = ${w.org}::uuid`);
    expect(made?.n).toBe(6);
  });

  it("goes on saying it is at work after the database failed it once (S-2043)", async () => {
    await ready();
    const w = await world();
    const context = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const root = mkdtempSync(join(tmpdir(), "oculus-s2043-imports-"));
    s.dirs.push(root);
    const keyring = loadSecretKeyring({ OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY });
    let failing = false;
    let failed = 0;
    // The database as it is, but for one moment.
    const flaky: Database = {
      ...s.writer,
      rows: (query) => {
        if (failing) {
          failing = false;
          failed += 1;
          return Promise.reject(new Error("the connection was lost"));
        }
        return s.writer.rows(query);
      },
      execute: (query) => s.writer.execute(query),
      transaction: (work) => s.writer.transaction(work),
      close: () => s.writer.close(),
    };
    const heldUntil = async () =>
      (
        await s.owner.rows<{ until: string }>(sql`
          SELECT claimed_until::text AS until FROM public.import_jobs
          WHERE organization_id = ${w.org}::uuid`)
      )[0]?.until;
    const fixture = fixtureReader([]);
    let heldOn = false;
    const read: OmekaImportsOptions["read"] = async (options) => {
      failing = true;
      for (let i = 0; i < 100 && failed === 0; i += 1) await wait(5);
      const before = await heldUntil();
      for (let i = 0; i < 100 && !heldOn; i += 1) {
        await wait(5);
        heldOn = (await heldUntil()) !== before;
      }
      return fixture(options);
    };
    const queue = importQueue(s.writer, { later: true, keyring });
    const jobs = omekaImports({ root, service, files: s.store, read, queue });
    ok(
      await jobs.startRead(context, {
        address: "https://omeka.invalid/omeka",
        keyIdentity: "inventedIdentity",
        keyCredential: "inventedCredential",
      }),
    );
    const problems: unknown[] = [];
    await runImportPart({
      db: flaky,
      service,
      files: s.store,
      keyring,
      omekaDir: root,
      newspaperDir: undefined,
      log: (record) => problems.push(record),
      noteMs: 5,
      read,
    });
    expect(failed).toBe(1);
    expect(heldOn).toBe(true);
    expect(problems).toHaveLength(1);
    expect(ok(await jobs.status(context)).job).toMatchObject({ kind: "read", state: "done" });
  });

  it("keeps a read begun again when the next try's address or key is mistyped (S-1832)", async () => {
    await ready();
    const w = await world();
    const context = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const root = mkdtempSync(join(tmpdir(), "oculus-s1832-imports-"));
    s.dirs.push(root);
    const dir = join(root, w.org);
    mkdirSync(join(dir, "earlier"), { recursive: true });
    mkdirSync(join(dir, "snapshot"));
    const partly = (source: string) =>
      JSON.stringify(newOmekaManifest(source, "2026-12-14T10:00:00.000Z"));
    writeFileSync(join(dir, "earlier", "snapshot.json"), partly("https://omeka.invalid/earlier"));
    writeFileSync(join(dir, "snapshot", "snapshot.json"), partly("https://omeka.invalid/omeka"));
    const jobs = omekaImports({
      root,
      service,
      files: s.store,
      read: () => Promise.resolve({ ok: false, code: "key_incomplete" }),
    });
    ok(await jobs.startRead(context, { address: "https://omeka.invalid/omeka" }));
    await jobs.settled(w.org);
    expect(ok(await jobs.status(context))).toMatchObject({
      snapshot: { source: "https://omeka.invalid/omeka" },
      job: { state: "failed", code: "key_incomplete" },
    });
    // Refused as it started over, the earlier one is put back.
    ok(await jobs.startRead(context, { address: "https://omeka.invalid/omeka", fresh: true }));
    await jobs.settled(w.org);
    expect(ok(await jobs.status(context)).snapshot?.source).toBe("https://omeka.invalid/earlier");
  });

  it("asks about records copied by hand before, and never adds them again (S-1005)", async () => {
    await ready();
    const w = await world();
    const context = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const byHand = async (title: string, note: string) =>
      ok(
        await service.createRecord(context, {
          kind: "object",
          title,
          templateKey: "item",
          fields: { staff_notes: note },
        }),
      ).record.id;
    const same = await byHand("Main Street, as staff call it", "Copied from Omeka S item #10.");
    const other = await byHand("A different street", "Filed with the one from Omeka item 10");
    const letter = await byHand("Invented letter", "Copied from Omeka S item #11 on 2026-12-04.");
    await byHand("Not from Omeka", "Omeka item #12 shows the same street.");
    // The one scan it has is the very file Omeka has.
    const scan = ok(
      await service.createRecord(context, {
        kind: "digital_asset",
        mediaType: "image/png",
        title: "Its scan",
        templateKey: "item",
        represents: same,
        fields: {},
      }),
    ).record.id;
    const received = await s.store.receive(
      w.org,
      (async function* () {
        await Promise.resolve();
        yield original;
      })(),
    );
    if (!received.ok) throw new Error(received.code);
    ok(
      await service.attachFile(context, scan, received.file, {
        name: "by hand.png",
        expectedVersion: 1,
      }),
    );

    const jobs = imports(fixtureReader([]));
    ok(await jobs.startRead(context, { address: "https://omeka.invalid/omeka" }));
    await jobs.settled(w.org);
    const { copies } = ok(await jobs.dryRun(context));
    const pairs = copies.map((c) => [c.omekaId, c.recordId, c.same]);
    expect(pairs).toHaveLength(3);
    expect(pairs).toEqual(
      expect.arrayContaining([
        [10, same, null],
        [10, other, null],
        [11, letter, null],
      ]),
    );
    expect(copies.find((c) => c.recordId === same)).toMatchObject({
      kind: "item",
      recordTitle: "Main Street, as staff call it",
      siteId: w.site,
      filesHere: 1,
      filesNew: 0,
    });

    // Nothing is matched, and nothing imported, until a person has said.
    const waiting = { ok: false, issues: [{ code: "copies_unanswered" }] };
    expect(await jobs.startImport(context)).toMatchObject(waiting);
    const say = (...answers: [number, string, boolean][]) =>
      jobs.saveCopies(
        context,
        answers.map(([omekaId, recordId, yes]) => ({ omekaId, recordId, same: yes })),
      );
    expect(await say([10, same, true], [10, other, true])).toMatchObject({
      issues: [{ code: "matched_twice" }],
    });
    expect(await say([12, same, true])).toMatchObject({ issues: [{ code: "unknown_match" }] });
    expect(await jobs.saveCopies(context, [{ omekaId: 10, recordId: same }])).toMatchObject({
      issues: [{ code: "invalid_answers" }],
    });
    ok(await say([10, same, true]));
    expect(await jobs.startImport(context)).toMatchObject(waiting);
    ok(await say([11, letter, false]));
    const answered = ok(await jobs.dryRun(context)).copies;
    expect(Object.fromEntries(answered.map((c) => [c.recordId, c.same]))).toEqual({
      [same]: true,
      [other]: false,
      [letter]: false,
    });

    const before = ok(await service.readRecord(context, same));
    ok(await jobs.startImport(context));
    await jobs.settled(w.org);
    // Two sets and two items made; the item copied by hand and its scan left alone.
    expect(ok(await jobs.report(context)).result).toMatchObject({
      created: 4,
      alreadyHere: 2,
      filesAttached: 0,
      failureCount: 0,
    });
    expect(ok(await service.readRecord(context, same))).toEqual(before);
    expect(ok(await service.findOmekaRecords(context, 10))).toEqual([]);
    expect(ok(await service.findOmekaRecords(context, 11))).toHaveLength(1);

    // Its note taken out since: still the same record when it is run again.
    ok(
      await service.updateRecord(
        context,
        same,
        { ...before.record, fields: {} },
        { expectedVersion: before.version },
      ),
    );
    ok(await jobs.startImport(context));
    await jobs.settled(w.org);
    expect(ok(await jobs.report(context)).result).toMatchObject({ created: 0, alreadyHere: 2 });

    // Answers are a system manager's to give.
    const manager = { ...context, actor: actorOf(w.manager) };
    expect(
      await jobs.saveCopies(manager, [{ omekaId: 10, recordId: same, same: false }]),
    ).toMatchObject({ issues: [{ code: "not_permitted" }] });
    expect(await service.findOmekaCopies(manager)).toMatchObject({
      issues: [{ code: "not_permitted" }],
    });
  });

  it("is for system managers only, and needs the folder set up and a site to import into", async () => {
    await ready();
    const w = await world();
    const jobs = imports(fixtureReader([]));
    const manager = { organizationId: w.org, actor: actorOf(w.manager), siteId: w.site };
    for (const answer of [
      await jobs.status(manager),
      await jobs.startRead(manager, { address: "https://omeka.invalid" }),
      await jobs.dryRun(manager),
      await jobs.startImport(manager),
      await jobs.report(manager),
    ]) {
      expect(answer).toMatchObject({ ok: false, issues: [{ code: "not_permitted" }] });
    }
    const root = { organizationId: w.org, actor: actorOf(w.root) };
    const none = omekaImports({ root: undefined, service, files: s.store });
    expect(ok(await none.status(root))).toMatchObject({ configured: false });
    expect(await none.dryRun(root)).toMatchObject({
      ok: false,
      issues: [{ code: "not_configured" }],
    });
    ok(await jobs.startRead(root, { address: "https://omeka.invalid" }));
    await jobs.settled(w.org);
    expect(await jobs.startImport(root)).toMatchObject({
      ok: false,
      issues: [{ code: "site_required" }],
    });
    expect(await jobs.report(root)).toMatchObject({ ok: false, issues: [{ code: "no_report" }] });
  });

  it("stops a running read, refuses a second job meanwhile, and checks a saved mapping", async () => {
    await ready();
    const w = await world();
    const context = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const jobs = imports(fixtureReader([], true));
    ok(await jobs.startRead(context, { address: "https://omeka.invalid" }));
    expect(await jobs.startRead(context, { address: "https://omeka.invalid" })).toMatchObject({
      ok: false,
      issues: [{ code: "job_running" }],
    });
    expect(ok(await jobs.stop(context)).job).toMatchObject({ kind: "read" });
    await jobs.settled(w.org);
    expect(ok(await jobs.status(context)).job).toMatchObject({ state: "stopped", code: "stopped" });
    expect(await jobs.stop(context)).toMatchObject({ ok: false, issues: [{ code: "no_job" }] });

    const real = imports(fixtureReader([]));
    ok(await real.startRead(context, { address: "https://omeka.invalid" }));
    await real.settled(w.org);
    const mapping = ok(await real.readMapping(context));
    expect(await real.saveMapping(context, { ...mapping, staffNotesField: "date" })).toMatchObject({
      ok: false,
    });
    ok(await real.saveMapping(context, mapping));
    expect(ok(await real.status(context)).mappingSaved).toBe(true);
  });

  it("runs one job at a time across servers, and gives the turn back however it ends (S-602)", async () => {
    await ready();
    const w = await world();
    const context = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const root = mkdtempSync(join(tmpdir(), "oculus-s602-imports-"));
    s.dirs.push(root);
    // Two servers: jobs of their own, one database and one import folder.
    const server = (read: ReturnType<typeof fixtureReader>) =>
      omekaImports({ root, service, files: s.store, read, hold: importLock(s.writer) });
    const slow = server(fixtureReader([], true));
    const second = server(fixtureReader([]));
    // Turned away with nothing to import: the turn isn't kept.
    expect(await second.startImport(context)).toMatchObject({ issues: [{ code: "no_snapshot" }] });
    ok(await slow.startRead(context, { address: "https://omeka.invalid" }));
    for (const answer of [
      await second.startRead(context, { address: "https://omeka.invalid" }),
      await second.startImport(context),
    ]) {
      expect(answer).toMatchObject({ ok: false, issues: [{ code: "running_elsewhere" }] });
    }
    ok(await slow.stop(context));
    await slow.settled(w.org);
    ok(await second.startRead(context, { address: "https://omeka.invalid" }));
    await second.settled(w.org);
    ok(await second.startImport(context));
    await second.settled(w.org);
    expect(ok(await second.status(context)).job).toMatchObject({ kind: "import", state: "done" });
    // The other server finds everything made, and makes nothing twice.
    ok(await slow.startImport(context));
    await slow.settled(w.org);
    expect(ok(await slow.report(context)).result).toMatchObject({ created: 0 });
  });

  it("says when its folder is in the files folder (S-602)", async () => {
    await ready();
    const w = await world();
    const jobs = omekaImports({
      root: undefined,
      folderProblem: "in_files",
      service,
      files: s.store,
    });
    expect(ok(await jobs.status({ organizationId: w.org, actor: actorOf(w.root) }))).toMatchObject({
      configured: false,
      folderProblem: "in_files",
    });
  });
});

describe("loadOmekaSnapshot (T-099a)", () => {
  it("refuses a missing or broken snapshot", async () => {
    const dir = mkdtempSync(join(tmpdir(), "oculus-t099a-load-"));
    try {
      expect(await loadOmekaSnapshot(dir)).toEqual({ ok: false, code: "no_snapshot" });
      writeFileSync(join(dir, OMEKA_MANIFEST_FILE), "{");
      expect(await loadOmekaSnapshot(dir)).toEqual({ ok: false, code: "unreadable_snapshot" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// S-525 (D-842): an offline export uploaded in place of a read.
describe("uploading an offline export", () => {
  /** The fixture snapshot's files, as someone would zip them. */
  async function exported(change: (parts: ZipPart[]) => ZipPart[] = (p) => p): Promise<Buffer> {
    const dir = mkdtempSync(join(tmpdir(), "oculus-s525-export-"));
    s.dirs.push(dir);
    await fixtureReader([])({ address: "https://omeka.invalid", dir });
    const parts = readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => {
        const path = join(e.parentPath, e.name);
        return {
          name: `snapshot/${path.slice(dir.length + 1)}`,
          data: readFileSync(path),
          deflate: true,
        };
      });
    return makeZip(change(parts));
  }
  async function* chunksOf(bytes: Uint8Array, size = 1000): AsyncGenerator<Uint8Array> {
    for (let at = 0; at < bytes.length; at += size) {
      await Promise.resolve();
      yield bytes.subarray(at, at + size);
    }
  }
  function workspace(upload: OmekaImportsOptions["upload"] = {}, read = fixtureReader([])) {
    const root = mkdtempSync(join(tmpdir(), "oculus-s525-imports-"));
    s.dirs.push(root);
    return { root, jobs: omekaImports({ root, service, files: s.store, read, upload }) };
  }
  const contextOf = (w: World, user = w.root) => ({
    organizationId: w.org,
    actor: actorOf(user),
    siteId: w.site,
  });

  it("becomes the snapshot, which is then mapped, planned and imported as one that was read", async () => {
    await ready();
    const w = await world();
    const { root, jobs } = workspace();
    const context = contextOf(w);
    const zip = await exported();
    const started = ok(
      await jobs.startUpload(context, {
        chunks: chunksOf(zip),
        declaredBytes: zip.length,
        replace: false,
      }),
    );
    expect(started.job).toMatchObject({ kind: "upload" });
    await jobs.settled(w.org);
    const after = ok(await jobs.status(context));
    expect(after.job).toMatchObject({
      kind: "upload",
      state: "done",
      code: null,
      done: 9,
      total: 9,
    });
    expect(after.snapshot).toMatchObject({ source: "https://omeka.invalid/omeka", files: 1 });
    // Only the snapshot stays.
    expect(readdirSync(join(root, w.org))).toEqual(["snapshot"]);
    expect(ok(await jobs.dryRun(context)).snapshotFinished).toBe(true);
    ok(await jobs.startImport(context));
    await jobs.settled(w.org);
    expect(ok(await jobs.report(context)).result).toMatchObject({ created: 6, filesAttached: 1 });
  });

  it("is kept as it came and unpacked by the background job where nothing else can (S-1468)", async () => {
    await ready();
    const w = await world();
    const context = contextOf(w);
    const root = mkdtempSync(join(tmpdir(), "oculus-s1468-upload-"));
    s.dirs.push(root);
    const jobs = omekaImports({
      root,
      service,
      files: s.store,
      hold: importLock(s.writer),
      queue: importQueue(s.writer, { later: true }),
    });
    const zip = await exported();
    const send = () =>
      jobs.startUpload(context, {
        chunks: chunksOf(zip),
        declaredBytes: zip.length,
        replace: true,
      });
    expect(ok(await send()).job).toMatchObject({ kind: "upload", state: "running" });
    // Stopped before it was begun: not left on the disk.
    expect(readdirSync(join(root, w.org))).toHaveLength(1);
    expect(ok(await jobs.stop(context)).job).toMatchObject({ state: "stopped" });
    expect(readdirSync(join(root, w.org))).toEqual([]);
    ok(await send());
    await runImportPart({
      db: s.writer,
      service,
      files: s.store,
      keyring: undefined,
      omekaDir: root,
      newspaperDir: undefined,
      log: () => undefined,
    });
    const after = ok(await jobs.status(context));
    expect(after.job).toMatchObject({ kind: "upload", state: "done", code: null });
    expect(after.snapshot).toMatchObject({ source: "https://omeka.invalid/omeka", files: 1 });
    expect(readdirSync(join(root, w.org))).toEqual(["snapshot"]);
  });

  it("never reaches another organization's workspace", async () => {
    await ready();
    const [one, other] = [await world(), await world()];
    const { root, jobs } = workspace();
    const zip = await exported();
    // Meanwhile names that point at the other organization's folder are refused.
    const aimed = await exported((parts) => [
      ...parts,
      { name: `../${other.org}/snapshot/snapshot.json`, data: Buffer.from("{}") },
    ]);
    ok(await jobs.startUpload(contextOf(other), { chunks: chunksOf(zip), replace: false }));
    await jobs.settled(other.org);
    const kept = readFileSync(join(root, other.org, "snapshot", OMEKA_MANIFEST_FILE), "utf8");

    ok(await jobs.startUpload(contextOf(one), { chunks: chunksOf(aimed), replace: true }));
    await jobs.settled(one.org);
    expect(ok(await jobs.status(contextOf(one)))).toMatchObject({
      snapshot: null,
      job: { state: "failed", code: "unsafe_zip" },
    });
    expect(readdirSync(join(root, one.org))).toEqual([]);
    expect(readdirSync(root).sort()).toEqual([one.org, other.org].sort());

    // One's own upload, replacing, is one's own only, and nobody sees or stops the other's.
    ok(await jobs.startUpload(contextOf(one), { chunks: chunksOf(zip), replace: true }));
    expect(ok(await jobs.status(contextOf(other))).job).toMatchObject({ state: "done" });
    expect(await jobs.stop(contextOf(other))).toMatchObject({ issues: [{ code: "no_job" }] });
    await jobs.settled(one.org);
    expect(readFileSync(join(root, other.org, "snapshot", OMEKA_MANIFEST_FILE), "utf8")).toBe(kept);
    // A site manager, whatever their organization, uploads nothing.
    expect(
      await jobs.startUpload(contextOf(one, one.manager), { chunks: chunksOf(zip), replace: true }),
    ).toMatchObject({ ok: false, issues: [{ code: "not_permitted" }] });
  });

  it("takes the place of a snapshot only when asked to, and only when it is right", async () => {
    await ready();
    const w = await world();
    const context = contextOf(w);
    const { root, jobs } = workspace();
    ok(await jobs.startRead(context, { address: "https://omeka.invalid" }));
    await jobs.settled(w.org);
    const marker = join(root, w.org, "snapshot", "read-before");
    writeFileSync(marker, "");
    const zip = await exported();
    expect(
      await jobs.startUpload(context, { chunks: chunksOf(zip), replace: false }),
    ).toMatchObject({ ok: false, issues: [{ code: "snapshot_exists" }] });
    await jobs.settled(w.org);
    // Not whole: the one there stays.
    const short = await exported((parts) => parts.filter((p) => !p.name.endsWith("/files/31")));
    ok(await jobs.startUpload(context, { chunks: chunksOf(short), replace: true }));
    await jobs.settled(w.org);
    expect(ok(await jobs.status(context)).job).toMatchObject({ code: "incomplete_snapshot" });
    expect(existsSync(marker)).toBe(true);
    // Whole: it takes its place.
    ok(await jobs.startUpload(context, { chunks: chunksOf(zip), replace: true }));
    await jobs.settled(w.org);
    expect(ok(await jobs.status(context)).job).toMatchObject({ state: "done" });
    expect(existsSync(marker)).toBe(false);
    expect(readdirSync(join(root, w.org))).toEqual(["snapshot"]);
  });

  it("keeps nothing of one too large, cut off or for a full disk", async () => {
    await ready();
    const w = await world();
    const context = contextOf(w);
    const zip = await exported();
    const tried = async (
      upload: OmekaImportsOptions["upload"],
      chunks: AsyncIterable<Uint8Array> = chunksOf(zip),
      declaredBytes?: number,
    ) => {
      const { root, jobs } = workspace(upload);
      const result = await jobs.startUpload(context, { chunks, declaredBytes, replace: false });
      await jobs.settled(w.org);
      expect(readdirSync(join(root, w.org))).toEqual([]);
      return result.ok
        ? ok(await jobs.status(context)).job?.code
        : result.issues.map((i) => i.code)[0];
    };
    expect(await tried({ maxBytes: 100 })).toBe("file_too_large");
    expect(await tried({ maxBytes: 100 }, chunksOf(zip), zip.length)).toBe("file_too_large");
    expect(await tried({ freeBytes: () => Promise.resolve(10) })).toBe("disk_full");
    expect(await tried({ limits: { ...SNAPSHOT_ZIP_LIMITS, maxEntries: 3 } })).toBe(
      "too_many_files",
    );
    async function* cutOff(): AsyncGenerator<Uint8Array> {
      await Promise.resolve();
      yield zip.subarray(0, 500);
      throw new Error("the connection closed");
    }
    expect(await tried({}, cutOff())).toBe("upload_failed");
  });

  it("holds the organization's place while it arrives, and can be stopped", async () => {
    await ready();
    const w = await world();
    const context = contextOf(w);
    const { root, jobs } = workspace();
    async function* endless(): AsyncGenerator<Uint8Array> {
      yield new Uint8Array(10);
      await new Promise(() => undefined);
    }
    const waiting = jobs.startUpload(context, { chunks: endless(), replace: false });
    await expect.poll(async () => ok(await jobs.status(context)).job?.state).toBe("running");
    for (const second of [
      jobs.startUpload(context, { chunks: endless(), replace: false }),
      jobs.startRead(context, { address: "https://omeka.invalid" }),
      jobs.startImport(context),
    ]) {
      expect(await second).toMatchObject({ ok: false, issues: [{ code: "job_running" }] });
    }
    ok(await jobs.stop(context));
    expect(await waiting).toMatchObject({ ok: false, issues: [{ code: "stopped" }] });
    await jobs.settled(w.org);
    expect(ok(await jobs.status(context)).job).toMatchObject({ state: "stopped" });
    expect(readdirSync(join(root, w.org))).toEqual([]);
  });

  it("clears what a stopped server left, and puts back a snapshot that was moved aside", async () => {
    await ready();
    const w = await world();
    const context = contextOf(w);
    const { root, jobs } = workspace();
    const dir = join(root, w.org);
    mkdirSync(join(dir, "incoming-0123456789abcdef"), { recursive: true });
    writeFileSync(join(dir, "upload-0123456789abcdef.zip"), "x");
    await fixtureReader([])({
      address: "https://omeka.invalid",
      dir: join(dir, "replaced-0123456789abcdef"),
    });
    const zip = await exported();
    expect(
      await jobs.startUpload(context, { chunks: chunksOf(zip), replace: false }),
    ).toMatchObject({ ok: false, issues: [{ code: "snapshot_exists" }] });
    await jobs.settled(w.org);
    expect(readdirSync(dir)).toEqual(["snapshot"]);
    expect(ok(await jobs.status(context)).snapshot?.files).toBe(1);
  });
});
