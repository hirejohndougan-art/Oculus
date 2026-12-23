// The Omeka S import's workspace and jobs (T-099a, D-528) over a fresh
// database as the writer role, a file store and an import folder in temporary
// folders (never a real OCULUS_FILES_DIR), and a stand-in reader that writes
// the fixture snapshot (never the Society's Omeka site): system managers
// only; read, default mapping, dry run (nothing written), import with
// progress and a report kept; a stop; a saved mapping checked against the
// template. Invented records.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import { loadOmekaSnapshot, omekaImports, type OmekaImports } from "./omeka-import-jobs.js";
import { importLock } from "./import-lock.js";
import type { OmekaReadOptions, OmekaReadResult } from "./omeka-snapshot-read.js";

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
