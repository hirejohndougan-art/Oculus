// The whole Omeka S import rehearsed (T-100): an install set up as a new one
// is, an invented Omeka site served on this machine (omeka-site.fixtures.ts,
// never the Society's), the real reader over HTTP with a key, the dry run's
// report, and the import. What the dry run says must be what the import does,
// nothing private may reach the public, and nothing may go missing unsaid.
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { OrganizationId, SiteId, Validated } from "@oculus/core";
import { migrate, openDatabase, setUpFirstInstall, sql, type Database } from "@oculus/db";
import {
  createService,
  openFileStore,
  type FileStore,
  type RecordService,
  type ServiceContext,
  type ServiceResult,
} from "@oculus/service";
import { freshDatabase, type TestDatabase } from "../../db/src/test-database.fixtures.js";
import { omekaImports, type OmekaDryRun, type OmekaImports } from "./omeka-import-jobs.js";
import {
  OMEKA_SITE_BULK_ITEMS,
  OMEKA_SITE_KEY,
  OMEKA_SITE_OLD_LICENSE,
  startOmekaStandIn,
  type OmekaStandIn,
} from "./omeka-site.fixtures.js";
import { makeZip, type ZipPart } from "./zip.fixtures.js";

let testDb: TestDatabase;
let db: Database;
let service: RecordService;
let store: FileStore;
let omeka: OmekaStandIn;
let context: ServiceContext;
let jobs: OmekaImports;
let root: string;
let dry: OmekaDryRun;
const dirs: string[] = [];

function folder(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), name));
  dirs.push(dir);
  return dir;
}

function ok<T>(result: Validated<T> | ServiceResult<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

const settled = () => jobs.settled(context.organizationId);
const snapshotDir = () => join(root, context.organizationId, "snapshot");
const key = { keyIdentity: OMEKA_SITE_KEY.identity, keyCredential: OMEKA_SITE_KEY.credential };
const read = async (more: Record<string, unknown> = {}) => {
  ok(
    await jobs.startRead(context, {
      address: omeka.address,
      allowPrivate: true,
      pauseMs: 0,
      ...more,
    }),
  );
  await settled();
  return ok(await jobs.status(context));
};
const run = async () => {
  ok(await jobs.startImport(context));
  await settled();
  return ok(await jobs.report(context)).result;
};
/** The record made from an Omeka ID, as staff read it. */
const made = async (omekaId: number) => {
  const [id] = ok(await service.findOmekaRecords(context, omekaId));
  if (id === undefined) throw new Error(`Omeka ${String(omekaId)} was not imported`);
  return ok(await service.readRecord(context, id));
};

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 4 });
  const first = ok(
    await setUpFirstInstall(db, {
      email: "root@example.org",
      displayName: "Invented Root",
      password: "Invented river bend lantern 2026",
      organizationName: "Invented Historical Society",
      siteName: "Invented Archive",
    }),
  );
  const [org] = await db.rows<{ id: OrganizationId }>(sql`SELECT id FROM public.organizations`);
  const [site] = await db.rows<{ id: SiteId }>(sql`SELECT id FROM public.sites`);
  if (org === undefined || site === undefined) throw new Error("setup");
  context = { organizationId: org.id, siteId: site.id, actor: `user:${first.userId}` };
  store = await openFileStore({ dir: folder("oculus-t100-files-") });
  service = createService(db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  omeka = await startOmekaStandIn();
  root = folder("oculus-t100-omeka-");
  jobs = omekaImports({ root, service, files: store });
}, 120_000);

afterAll(async () => {
  await omeka.close();
  await db.close();
  await testDb.drop();
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe("the Omeka S import, rehearsed (T-100)", () => {
  it("without a key sees no private item, and the report says so", async () => {
    expect((await read()).job).toMatchObject({ state: "done" });
    const open = ok(await jobs.dryRun(context)).report;
    expect(open.privateInOmeka).toEqual({ items: 0, itemSets: 0, media: 0 });
    // Items in the private set Omeka doesn't list to the public.
    expect(open.unknownItemSets).toBe(2);
  });

  it("reads it again from the start with the key, using the originals it has", async () => {
    const before = omeka.asked.length;
    const status = await read({ ...key, fresh: true });
    expect(status.job).toMatchObject({ state: "done" });
    expect(status.snapshot?.counts).toMatchObject({ items: 9 + OMEKA_SITE_BULK_ITEMS, media: 10 });
    const files = omeka.asked.slice(before).filter((u) => u.pathname.includes("/files/"));
    // Only what it didn't have: the three that failed, and the private one.
    expect(files).toHaveLength(4);
    expect(files.every((u) => u.search === "")).toBe(true);
    expect(existsSync(join(root, context.organizationId, "earlier"))).toBe(false);
    // The key is in no file of the snapshot.
    for (const name of readdirSync(snapshotDir(), { recursive: true, encoding: "utf8" })) {
      if (name.endsWith(".json")) {
        expect(readFileSync(join(snapshotDir(), name), "utf8")).not.toContain(
          OMEKA_SITE_KEY.credential,
        );
      }
    }
  });

  it("keeps the last whole read when a read from the start is turned away", async () => {
    const elsewhere = await read({ address: `${omeka.address}/not-here`, fresh: true });
    expect(elsewhere.job).toMatchObject({ state: "failed", code: "not_omeka" });
    expect(elsewhere.snapshot).toMatchObject({ source: omeka.address });
    expect(elsewhere.snapshot?.finishedAt).not.toBeNull();
  });

  it("ends the dry run in a report of what didn't map, quoting nothing private", async () => {
    dry = ok(await jobs.dryRun(context));
    const { report } = dry;
    expect(dry).toMatchObject({ source: omeka.address, snapshotFinished: true, short: [] });
    expect(report.templateLacksKinds).toEqual([]);
    expect(report.privateInOmeka).toEqual({ items: 1, itemSets: 1, media: 2 });
    expect(report.notes.map((n) => [n.reason, n.label, n.values])).toEqual([
      ["annotation", "Creator", 1],
      ["private_link", "Creator", 1],
      ["unreadable", "Spatial Coverage", 1],
      ["does_not_fit", "Title", 1],
      ["extra_title", "Title", 1],
      ["private_value", "Title", 1],
      ["private_value", "Donor phone", 1],
    ]);
    expect(report.lostFiles).toEqual([
      { mediaId: 303, itemOmekaId: 203, name: "lost.tif", why: "file_missing" },
      { mediaId: 304, itemOmekaId: 203, name: "changed.png", why: "checksum_mismatch" },
    ]);
    expect(report.unsupportedRights).toEqual([{ omekaId: 205, uri: OMEKA_SITE_OLD_LICENSE }]);
    expect(report.datesRead.values).toBe(13);
    expect(report).toMatchObject({
      orphanMedia: 1,
      reorderedFiles: 1,
      extraItemSetCount: 1,
      ownThumbnails: 1,
      untitled: 2,
      unreadableValues: 0,
      classes: [{ label: "Still Image", resources: 1 }],
      languages: [{ language: "es", values: 1 }],
    });
    const said = JSON.stringify(dry);
    for (const secret of [
      "private person",
      "555-0100",
      "Letter about the depot",
      "stay private",
      "letter.png",
      "quilt.png",
      OMEKA_SITE_KEY.identity,
      OMEKA_SITE_KEY.credential,
    ]) {
      expect(said).not.toContain(secret);
    }
    // Nothing written to the catalog.
    expect(ok(await service.findOmekaRecords(context, 200))).toEqual([]);
  });

  it("finds the same in the read uploaded as an offline export (S-525)", async () => {
    const parts: ZipPart[] = readdirSync(snapshotDir(), {
      recursive: true,
      withFileTypes: true,
    }).flatMap((f) => {
      const path = join(f.parentPath, f.name);
      const name = relative(snapshotDir(), path).replaceAll("\\", "/");
      return f.isFile() ? [{ name, data: readFileSync(path), deflate: true }] : [];
    });
    const other = omekaImports({ root: folder("oculus-t100-upload-"), service, files: store });
    ok(
      await other.startUpload(context, {
        chunks: Readable.from([makeZip(parts)]),
        replace: false,
      }),
    );
    await other.settled(context.organizationId);
    expect(ok(await other.status(context)).job).toMatchObject({ kind: "upload", state: "done" });
    expect(ok(await other.dryRun(context))).toEqual(dry);
  });

  it("imports what the dry run said it would, with nothing failing", async () => {
    const result = await run();
    const { counts } = dry.report;
    expect(result.failures).toEqual([]);
    expect(result).toMatchObject({
      created: counts.items + counts.itemSets + counts.assets,
      filesAttached: counts.assets,
      published: counts.published,
      linked: counts.links,
    });
    const depot = await made(200);
    expect(depot.state).toBe("published");
    expect(depot.record.fields.creator).toEqual(["Invented Studio"]);
    expect(String(depot.record.fields.staff_notes)).toContain("Class in Omeka: Still Image");
    // The file Omeka showed it by is made first, so staff see it first.
    const [front, back] = [await made(301), await made(300)];
    expect(front.record.createdAt < back.record.createdAt).toBe(true);
    const ledger = await made(202);
    expect(ledger.record.fields).toMatchObject({ date: "1910~", omeka_bibo_num_pages: ["212"] });
    const parade = await made(205);
    expect(parade.record.title).toBe("Invented parade, Main Street");
    expect(parade.record.fields.description).toBe("Floats & horses. Rain.");
  });

  it("shows the public nothing Omeka kept private", async () => {
    for (const id of [101, 201, 204, 302, 308]) expect((await made(id)).state).toBe("draft");
    const shown = [];
    for (const id of [100, 200, 206, 207, 208, 300, 301]) {
      const { record, state } = await made(id);
      expect(state).toBe("published");
      // Staff notes and links to drafts are kept from the public by the record's own rules.
      shown.push(record.title, { ...record.fields, staff_notes: "", related_items: [] });
    }
    const words = JSON.stringify(shown);
    for (const secret of ["private person", "555-0100", "Letter about", "stay private"]) {
      expect(words).not.toContain(secret);
    }
  });

  it("changes nothing when it is run again", async () => {
    const again = await run();
    expect(again).toMatchObject({ created: 0, updated: 0, failureCount: 0 });
  });

  it("refuses to import with a template that can't hold it all", async () => {
    const item = ok(await service.readTemplate(context, "item"));
    const fields = item.template.fields.filter((f) => !f.key.startsWith("omeka_"));
    ok(
      await service.saveTemplate(
        context,
        {
          ...item.template,
          key: "objects-only",
          label: "Objects only",
          appliesTo: ["object"],
          fields,
        },
        { expectedVersion: 0 },
      ),
    );
    const mapping = ok(await jobs.readMapping(context));
    ok(await jobs.saveMapping(context, { ...mapping, templateKey: "objects-only" }));
    expect(ok(await jobs.dryRun(context)).report.templateLacksKinds).toEqual([
      "archival_unit",
      "digital_asset",
    ]);
    expect(await jobs.startImport(context)).toMatchObject({
      ok: false,
      issues: [{ code: "template_kinds" }],
    });
  });
});
