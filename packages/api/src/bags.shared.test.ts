// Bags of a collection with its finding aid, and of a site with what it
// shows of other sites (S-539): a public bag of a site also holds a record
// its organization shows there from another of its sites, and one shared
// into it by another organization, each with its published scans and files,
// saying whose it is; never one only offered, a draft scan, or a scan of an
// item that isn't there. A collection bag's top unit carries its EAD: the
// public one in a public bag, the staff one in a full bag. Against a fresh
// migrated database; every record and file is invented.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { OrganizationId, RecordId, SiteId } from "@oculus/core";
import { sql } from "@oculus/db";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import { ownBagProblems } from "../../core/src/bagit.validators.fixtures.js";
import {
  INC,
  actorOf,
  makeAs,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ORIGIN = "https://invented-society.example.org";
const LIBRARY = "https://invented-library.example.org";
const rights = { rights: { uri: INC } };

let w: World;
let store: FileStore;
let service: RecordService;
let bagDir: string;
const temp: string[] = [];

const as = (organizationId: OrganizationId = w.a, siteId?: SiteId) => ({
  organizationId,
  actor: actorOf(w.root),
  ...(siteId === undefined ? {} : { siteId }),
});
const origin = (organizationId: string, siteId: string) =>
  organizationId === w.a && siteId === w.a1
    ? ORIGIN
    : organizationId === w.b && siteId === w.b1
      ? LIBRARY
      : undefined;

const object = (title: string) => ({
  kind: "object",
  title,
  templateKey: "t-object",
  fields: { ...rights, note: "Tin.", secret: "Kept in the back room" },
});
const scan = (title: string, represents: string) => ({
  kind: "digital_asset",
  mediaType: "text/plain",
  title,
  templateKey: "t-asset",
  fields: rights,
  represents,
});

/** An item with a scan holding one text file; both published unless said. */
async function itemWithScan(
  org: OrganizationId,
  site: SiteId,
  title: string,
  options: { readonly scanPublished?: boolean } = {},
): Promise<{ item: RecordId; asset: RecordId }> {
  const item = (await makeAs(w, org, site, object(title))) as RecordId;
  await publishAs(w, org, item);
  const asset = (await makeAs(w, org, site, scan(`A scan of ${title}`, item))) as RecordId;
  const received = await store.receive(
    org,
    (async function* () {
      await Promise.resolve();
      yield Buffer.from(`The text of ${title}\n`, "utf8");
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  ok(
    await service.attachFile(as(org), asset, received.file, {
      name: "private name.txt",
      expectedVersion: 1,
    }),
  );
  if (options.scanPublished !== false) {
    const [row] = await w.db.rows<{ version: number }>(
      sql`SELECT version FROM public.records WHERE id = ${asset}::uuid`,
    );
    await publishAs(w, org, asset, row?.version);
  }
  return { item, asset };
}

async function share(item: RecordId, accept: boolean): Promise<void> {
  const offered = ok(
    await service.offerRecord(as(w.b, w.b1), {
      recordId: item,
      targetOrganizationId: w.a,
      targetSiteId: w.a1,
    }),
  );
  if (accept) ok(await service.acceptShare(as(w.a, w.a1), offered.id));
}

/** Asks for a bag, builds it and unpacks it: its folder. */
async function bagOf(input: Record<string, unknown>): Promise<string> {
  const asked = ok(await service.askForBag(as(), input as never, origin));
  for (let pass = 0; pass < 50; pass++) {
    const built = await service.buildBags({ dir: bagDir, siteOrigin: origin, budgetMs: 60_000 });
    if (built.finished + built.failed > 0) break;
  }
  const [row] = await w.db.rows<{ state: string; failure: string | null }>(
    sql`SELECT state, failure FROM public.bag_exports WHERE id = ${asked.id}::uuid`,
  );
  expect(row).toEqual({ state: "done", failure: null });
  const into = mkdtempSync(join(tmpdir(), "oculus-bag-shared-out-"));
  temp.push(into);
  expect(spawnSync("tar", ["-xf", join(bagDir, `${asked.name}.tar`), "-C", into]).status).toBe(0);
  const dir = join(into, asked.name);
  expect(ownBagProblems(dir)).toEqual([]);
  return dir;
}

const read = (dir: string, path: string) => readFileSync(join(dir, path), "utf8");
const holds = (dir: string, id: string) => existsSync(join(dir, "data", id));

beforeAll(async () => {
  w = await makeWorld();
  const filesDir = mkdtempSync(join(tmpdir(), "oculus-bag-shared-files-"));
  bagDir = join(mkdtempSync(join(tmpdir(), "oculus-bag-shared-")), "bags");
  temp.push(filesDir, join(bagDir, ".."));
  store = await openFileStore({ dir: filesDir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  // Without a Dublin Core mapping nothing is public (D-096).
  for (const org of [w.a, w.b]) {
    for (const key of ["t-unit", "t-asset", "t-object"]) {
      ok(
        await service.saveDublinCoreMapping(
          as(org),
          key,
          { entries: [{ field: "rights", term: "rights" }] },
          { expectedVersion: 0 },
        ),
      );
    }
  }
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
  for (const d of temp) rmSync(d, { recursive: true, force: true });
});

describe("a site's public bag", () => {
  it("also holds what the site shows of other sites, with its scans and whose it is", async () => {
    const own = await itemWithScan(w.a, w.a1, "an own lantern");
    const shown = await itemWithScan(w.a, w.a2, "a second-site ledger");
    ok(await service.showOnSite(as(), shown.item, { siteId: w.a1 }));
    const elsewhere = await itemWithScan(w.a, w.a2, "an unshown ledger");
    const shared = await itemWithScan(w.b, w.b1, "a library map");
    await share(shared.item, true);
    const draftScan = await itemWithScan(w.b, w.b1, "a library globe", { scanPublished: false });
    await share(draftScan.item, true);
    const offered = await itemWithScan(w.b, w.b1, "an offered atlas");
    await share(offered.item, false);

    const dir = await bagOf({ scope: "site", contents: "public", siteId: w.a1 });
    expect(readdirSync(join(dir, "data")).sort()).toEqual(
      [
        own.item,
        own.asset,
        shown.item,
        shown.asset,
        shared.item,
        shared.asset,
        draftScan.item,
      ].sort(),
    );
    for (const not of [elsewhere.item, elsewhere.asset, draftScan.asset, offered.item]) {
      expect(holds(dir, not)).toBe(false);
    }
    // The files, from their own organization's store.
    expect(read(dir, `data/${shared.asset}/files/file-1.txt`)).toBe("The text of a library map\n");
    expect(read(dir, `data/${shown.asset}/files/file-1.txt`)).toBe(
      "The text of a second-site ledger\n",
    );
    for (const id of [shared.item, shared.asset]) {
      expect(JSON.parse(read(dir, `data/${id}/shared-from.json`))).toEqual({
        organization: "Invented Library",
        site: "Invented library site",
      });
      // Its public address is its home's.
      expect(read(dir, `data/${id}/dc.xml`)).toContain(`${LIBRARY}/records/${id}`);
    }
    expect(existsSync(join(dir, `data/${own.item}/shared-from.json`))).toBe(false);
    // Its history names its own organization, never a person or the uploaded name.
    const premis = read(dir, `data/${shared.asset}/premis.xml`);
    expect(premis).toContain("Invented Library");
    expect(premis).not.toContain(w.root);
    const all = spawnSync("grep", ["-rlE", "private name|back room", dir]);
    expect(all.stdout.toString()).toBe("");
  }, 120_000);

  it("leaves a shared record out once its share has ended", async () => {
    const shared = await itemWithScan(w.b, w.b1, "a returned map");
    await share(shared.item, true);
    const [row] = await w.db.rows<{ id: string }>(
      sql`SELECT id::text FROM public.record_shares WHERE record_id = ${shared.item}::uuid`,
    );
    const asked = ok(
      await service.askForBag(as(), { scope: "site", contents: "public", siteId: w.a1 }, origin),
    );
    // Listed while shared, then ended before its turn to be written comes.
    const { claimBag, listBagRecords, releaseBag } = await import("@oculus/db/on-demand");
    const bag = await claimBag(w.db);
    if (bag === undefined) throw new Error("no bag");
    await w.db.transaction((tx) => listBagRecords(tx, bag));
    await releaseBag(w.db, bag);
    ok(await service.withdrawShare(as(w.b, w.b1), (row?.id ?? "") as never));
    await service.buildBags({ dir: bagDir, siteOrigin: origin, budgetMs: 60_000 });
    const into = mkdtempSync(join(tmpdir(), "oculus-bag-shared-out-"));
    temp.push(into);
    spawnSync("tar", ["-xf", join(bagDir, `${asked.name}.tar`), "-C", into]);
    const dir = join(into, asked.name);
    expect(ownBagProblems(dir)).toEqual([]);
    expect(holds(dir, shared.item)).toBe(false);
    expect(holds(dir, shared.asset)).toBe(false);
  }, 120_000);
});

describe("a collection's bag", () => {
  let unit: RecordId;
  let hidden: RecordId;

  beforeAll(async () => {
    const unitDraft = (title: string, more: Record<string, unknown>) => ({
      kind: "archival_unit",
      templateKey: "t-unit",
      title,
      fields: rights,
      ...more,
    });
    unit = (await makeAs(
      w,
      w.a,
      w.a1,
      unitDraft("Invented Harbor papers", { level: "collection" }),
    )) as RecordId;
    const file = await makeAs(
      w,
      w.a,
      w.a1,
      unitDraft("Invented letters", { level: "file", parentId: unit }),
    );
    hidden = (await makeAs(
      w,
      w.a,
      w.a1,
      unitDraft("Invented unpublished folder", { level: "file", parentId: unit }),
    )) as RecordId;
    await publishAs(w, w.a, unit);
    await publishAs(w, w.a, file);
  }, 60_000);

  it("holds the public finding aid in a public bag, at the top unit only", async () => {
    const dir = await bagOf({
      scope: "collection",
      recordId: unit,
      contents: "public",
      siteId: w.a1,
    });
    const ead = read(dir, `data/${unit}/ead.xml`);
    expect(ead).toContain("<ead");
    expect(ead).toContain("Invented letters");
    expect(ead).not.toContain("Invented unpublished folder");
    expect(ead).not.toContain('audience="internal"');
    const found = spawnSync("find", [join(dir, "data"), "-name", "ead.*"]).stdout.toString();
    expect(found.trim().split("\n")).toHaveLength(1);
    expect(holds(dir, hidden)).toBe(false);
    // One record alone has no finding aid.
    const alone = await bagOf({
      scope: "record",
      recordId: unit,
      contents: "public",
      siteId: w.a1,
    });
    expect(existsSync(join(alone, `data/${unit}/ead.xml`))).toBe(false);
  }, 120_000);

  it("holds the staff finding aid in a full bag, or says why it couldn't be made", async () => {
    ok(await service.saveBagSettings(as(), { fullBags: true, version: 0 }));
    const dir = await bagOf({ scope: "collection", recordId: unit, contents: "full" });
    expect(read(dir, `data/${unit}/ead.xml`)).toContain("Invented unpublished folder");
    // Asked for by someone who may no longer export it: the bag is made without it.
    const asked = ok(
      await service.askForBag(
        as(),
        { scope: "collection", recordId: unit, contents: "full" },
        origin,
      ),
    );
    await w.db.execute(sql`
      UPDATE public.bag_exports SET asked_by = ${actorOf(w.donor)} WHERE id = ${asked.id}::uuid`);
    await service.buildBags({ dir: bagDir, siteOrigin: origin, budgetMs: 60_000 });
    const into = mkdtempSync(join(tmpdir(), "oculus-bag-shared-out-"));
    temp.push(into);
    spawnSync("tar", ["-xf", join(bagDir, `${asked.name}.tar`), "-C", into]);
    const without = join(into, asked.name);
    expect(ownBagProblems(without)).toEqual([]);
    expect(existsSync(join(without, `data/${unit}/ead.xml`))).toBe(false);
    expect(JSON.parse(read(without, `data/${unit}/ead.json`))).toEqual({
      leftOut: "not_permitted",
    });
  }, 120_000);
});
