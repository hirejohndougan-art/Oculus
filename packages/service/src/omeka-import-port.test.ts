// The Omeka S import's real port (T-093c, D-527) over a fresh database as the
// writer role and a file store in a temporary folder (never a real
// OCULUS_FILES_DIR): the setup adds the template's new fields and the
// `omeka_id` type, records are made and found again by their Omeka ID, the
// original goes through the normal upload with its checksum checked, the
// planned records are published and the old links redirected; a re-run
// makes nothing twice; only system managers may look records up by Omeka
// ID. Invented records.
import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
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
  defaultOmekaMapping,
  omekaPropertyUses,
  parseOmekaItem,
  parseOmekaItemSet,
  parseOmekaMedia,
  parseOmekaProperty,
  parseOmekaSite,
  planOmekaImport,
  type OmekaImportPlan,
  type OmekaItem,
  type OmekaItemSet,
  type OmekaMedia,
  type OmekaSite,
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
import { openFileStore, type FileStore } from "./file-store.js";
import { runOmekaImport } from "./omeka-import.js";
import {
  missingTemplateFields,
  serviceOmekaImportPort,
  snapshotFilePath,
} from "./omeka-import-port.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

interface Setup {
  testDb: TestDatabase;
  owner: Database;
  writer: Database;
  roles: string[];
  filesDir: string;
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
    const roles = [`oculus_t093c_writer_${newRecordId().slice(0, 8)}`];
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
    const filesDir = mkdtempSync(join(tmpdir(), "oculus-t093c-files-"));
    const store = await openFileStore({ dir: filesDir });
    return {
      testDb,
      owner,
      writer: openDatabase(u.toString(), { max: 4 }),
      roles,
      filesDir,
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

const snapshots: string[] = [];

afterAll(async () => {
  for (const dir of snapshots) rmSync(dir, { recursive: true, force: true });
  const done = await setup?.catch(() => undefined);
  if (!done) return;
  for (const pool of [done.writer, done.owner]) await pool.close();
  await done.testDb.drop();
  rmSync(done.filesDir, { recursive: true, force: true });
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

const defined = <T>(x: T | undefined): x is T => x !== undefined;
const items = OMEKA_TEST_ITEMS.map(parseOmekaItem).filter<OmekaItem>(defined);
const itemSets = OMEKA_TEST_ITEM_SETS.map(parseOmekaItemSet).filter<OmekaItemSet>(defined);
const media = OMEKA_TEST_MEDIA.map(parseOmekaMedia).filter<OmekaMedia>(defined);
const sites = OMEKA_TEST_SITES.map(parseOmekaSite).filter<OmekaSite>(defined);
const labels = new Map(
  OMEKA_TEST_PROPERTIES.map(parseOmekaProperty)
    .filter(defined)
    .map((p) => [p.term, p.label] as const),
);
const base = defaultOmekaMapping(
  omekaPropertyUses([...items, ...itemSets, ...media], labels),
  OMEKA_TEST_TEMPLATE,
);
const mapping = {
  ...base,
  rights: {
    ...base.rights,
    statements: { "Free Use": "http://rightsstatements.org/vocab/NoC-OKLR/1.0/" },
  },
};

/** A snapshot folder holding media 31's original, and the plan made with it. */
function snapshot(content: Buffer): { dir: string; plan: OmekaImportPlan } {
  const dir = mkdtempSync(join(tmpdir(), "oculus-t093c-snapshot-"));
  snapshots.push(dir);
  mkdirSync(join(dir, "files"));
  writeFileSync(join(dir, "files", "31"), content);
  const sha256 = createHash("sha256").update(content).digest("hex");
  const plan = planOmekaImport({
    items,
    itemSets,
    media,
    sites,
    labels,
    files: { "31": { bytes: content.length, sha256 } },
    mapping,
    template: OMEKA_TEST_TEMPLATE,
  });
  return { dir, plan };
}

/** A small invented PNG-like file: the PNG signature, then random bytes. */
function invented(): Buffer {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    randomBytes(64),
  ]);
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
  // The organization's template before the import: the plan adds the rest.
  const template: Record<string, unknown> & { fields: typeof OMEKA_TEST_TEMPLATE.fields } = {
    ...OMEKA_TEST_TEMPLATE,
  };
  delete template.organizationId;
  ok(
    await service.saveTemplate(
      me,
      {
        ...template,
        appliesTo: ["object", "archival_unit", "digital_asset"],
        fields: template.fields.filter((f) => f.key !== "location"),
      },
      { expectedVersion: 0 },
    ),
  );
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const manager = await folks.member(org, `manager-${tag}`);
  await grant(service, root, org, { userId: manager, role: "site_manager", siteId: site });
  return { org, site, root, manager };
}

const options = { templateKey: "item", basePath: "/omeka", siteSlugs: ["archive"] };

describe("snapshotFilePath and missingTemplateFields (T-093c)", () => {
  it("keeps a file inside the snapshot", () => {
    expect(snapshotFilePath("/snap", "files/31")).toBe(join("/snap", "files", "31"));
    for (const bad of ["", "../x", "files/../../x", "/etc/passwd", "a\\b", "a\0b", ".."]) {
      expect(snapshotFilePath("/snap", bad)).toBeUndefined();
    }
  });

  it("lists the plan's fields the stored template lacks", () => {
    const { plan } = snapshot(invented());
    const stored = { ...OMEKA_TEST_TEMPLATE, fields: OMEKA_TEST_TEMPLATE.fields.slice(0, 2) };
    const missing = missingTemplateFields(stored, plan.template).map((f) => f.key);
    expect(missing).toContain("subject");
    expect(missing).not.toContain("description");
  });
});

describe("serviceOmekaImportPort (T-093c)", () => {
  it("imports through the service, finds the records again by Omeka ID, and makes nothing twice", async () => {
    await ready();
    const w = await world();
    const context = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const { dir, plan } = snapshot(invented());
    const port = serviceOmekaImportPort({ service, context, files: s.store, snapshotDir: dir });
    const result = await runOmekaImport(plan, port, options);
    expect(result.prepareFailed).toBeUndefined();
    expect(result.failures).toEqual([]);
    expect(result).toMatchObject({ created: 6, filesAttached: 1, linked: 1, published: 2 });

    // The setup: the new field and the identifier type.
    const template = ok(await service.readTemplate(context, "item"));
    expect(template.template.fields.some((f) => f.key === "location")).toBe(true);
    const types = ok(await service.listIdentifierTypes(context));
    expect(types.find((t) => t.type.key === "omeka_id")?.type).toMatchObject({
      label: "Former Omeka ID",
      uniqueness: "all_time",
    });

    // Found again by Omeka ID, filed and linked.
    const find = async (id: number) => {
      const found = await port.findByOmekaId(id);
      if (!found.ok || found.value === undefined) throw new Error(`not found: ${String(id)}`);
      return found.value;
    };
    const set = await find(2);
    const main = await find(10);
    const letter = await find(11);
    const asset = await find(31);
    expect(main.parentId).toBe(set.recordId);
    expect(main.fields.related_items).toEqual([{ recordId: letter.recordId, label: letter.title }]);
    expect(asset.represents).toBe(main.recordId);
    expect(asset.fileId).toBeDefined();
    expect(main.published).toBe(true);
    expect(asset.published).toBe(true);
    expect(letter.published).toBe(false);
    expect(set.published).toBe(false);
    const files = ok(await service.listFiles(context, asset.recordId as never));
    expect(files).toHaveLength(1);
    expect(files[0]?.sha256).toBe(plan.assets[0]?.file.sha256);

    // The old links, on the target site.
    const redirects = ok(await service.listSiteRedirects(context, w.site));
    expect(redirects.redirects.map((r) => [r.from, r.to])).toEqual(
      expect.arrayContaining([
        ["/omeka/item/10", `/records/${main.recordId}`],
        ["/omeka/s/archive/item/10", `/records/${main.recordId}`],
      ]),
    );
    expect(result.redirects).toBe(redirects.total);

    // A second run: nothing new, nothing changed.
    const again = await runOmekaImport(plan, port, options);
    expect(again).toMatchObject({
      created: 0,
      updated: 0,
      unchanged: 6,
      filesAttached: 0,
      published: 0,
      redirects: 0,
    });
    expect(again.failures).toEqual([]);

    // Staff take one off the public site and put another in a collection of
    // their own: a third run leaves both as they are (S-1823).
    ok(await service.withdraw(context, main.recordId as never, { expectedVersion: main.version }));
    const own = ok(
      await service.createRecord(context, {
        kind: "archival_unit",
        level: "series",
        title: "Invented staff series",
        templateKey: "item",
        fields: {},
      }),
    ).record.id;
    const before = ok(await service.readRecord(context, letter.recordId as never));
    ok(
      await service.updateRecord(
        context,
        letter.recordId as never,
        { ...before.record, parentId: own },
        { expectedVersion: before.version },
      ),
    );
    const third = await runOmekaImport(plan, port, options);
    expect(third).toMatchObject({ updated: 0, unchanged: 6, published: 0 });
    expect(third.failures).toEqual([{ omekaId: 10, step: "publish", code: "withdrawn_here" }]);
    expect((await find(10)).published).toBe(false);
    expect((await find(11)).parentId).toBe(own);
  });

  it("refuses an original whose checksum isn't the snapshot's, and goes on", async () => {
    await ready();
    const w = await world();
    const context = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const { dir, plan } = snapshot(invented());
    writeFileSync(join(dir, "files", "31"), invented());
    const port = serviceOmekaImportPort({ service, context, files: s.store, snapshotDir: dir });
    const result = await runOmekaImport(plan, port, options);
    expect(result.failures).toEqual([{ omekaId: 31, step: "attach", code: "checksum_mismatch" }]);
    expect(result).toMatchObject({ created: 6, filesAttached: 0 });
  });

  it("leaves no original open when the disk is too full to take it (S-1571)", async () => {
    await ready();
    const w = await world();
    const context = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const { dir, plan } = snapshot(invented());
    const storeDir = mkdtempSync(join(tmpdir(), "oculus-omeka-full-"));
    try {
      const files = await openFileStore({ dir: storeDir, minFreeBytes: Number.MAX_SAFE_INTEGER });
      const port = serviceOmekaImportPort({ service, context, files, snapshotDir: dir });
      const result = await runOmekaImport(plan, port, options);
      expect(result.failures).toEqual([{ omekaId: 31, step: "attach", code: "disk_full" }]);
      const open = () =>
        !existsSync("/proc/self/fd")
          ? []
          : readdirSync("/proc/self/fd").flatMap((fd) => {
              try {
                const path = readlinkSync(`/proc/self/fd/${fd}`);
                return path.startsWith(dir) ? [path] : [];
              } catch {
                return [];
              }
            });
      await expect.poll(open).toEqual([]);
    } finally {
      rmSync(storeDir, { recursive: true, force: true });
    }
  });

  it("is for system managers only: a site manager's import stops at the setup", async () => {
    await ready();
    const w = await world();
    const context = { organizationId: w.org, actor: actorOf(w.manager), siteId: w.site };
    expect(await service.findOmekaRecords(context, 10)).toMatchObject({
      ok: false,
      issues: [{ code: "not_permitted" }],
    });
    const { dir, plan } = snapshot(invented());
    const port = serviceOmekaImportPort({ service, context, files: s.store, snapshotDir: dir });
    const result = await runOmekaImport(plan, port, options);
    expect(result.prepareFailed).toBe("not_permitted");
    expect(result.created).toBe(0);
    const root = { organizationId: w.org, actor: actorOf(w.root) };
    expect(await service.findOmekaRecords(root, 0)).toMatchObject({
      ok: false,
      issues: [{ code: "invalid_omeka_id" }],
    });
    expect(ok(await service.findOmekaRecords(root, 10))).toEqual([]);
  });
});
