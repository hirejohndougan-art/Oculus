// The newspaper batch import (T-118b2, D-614) over a fresh database as the
// writer role, a file store and an import folder in temporary folders (never
// a real OCULUS_FILES_DIR or OCULUS_NEWSPAPER_DIR). The batches are written
// here in the NDNP and CCS shapes; the paper, its LCCN and its text are
// invented. Titles and issues made as drafts with their fields, the
// templates from their presets, pages in order with their ALTO text as
// machine text and word boxes (OCR's note dropped), a run again passing
// over, an issue stopped part way finished, files outside the batch
// refused, and who may run it.
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  grantWriterRole,
  insertOrganization,
  migrate,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import { claimImportJob } from "@oculus/db/on-demand";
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
import { OMEKA_TEST_TEMPLATE } from "../../core/src/omeka.fixtures.js";
import {
  actorOf,
  grant,
  makeSite,
  people,
  type People,
} from "../../service/src/people.fixtures.js";
import { editionOf, issueKey, runNewspaperImport, titleNameFromLabel } from "./newspaper-import.js";
import { importLock } from "./import-lock.js";
import { runImportPart } from "./import-job-runner.js";
import { importQueue } from "./import-queue.js";
import { newspaperImportApiRoutes, newspaperImports } from "./newspaper-import-api.js";
import { NEWSPAPER_IMPORT_ROUTES } from "./staff-api.js";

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
    const roles = [`oculus_t118b2_writer_${newRecordId().slice(0, 8)}`];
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
    const filesDir = mkdtempSync(join(tmpdir(), "oculus-t118b2-files-"));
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

// ---------------------------------------------------------------------------
// The batches.

const LCCN = "sn99999999";

/** A tiny TIFF's bytes, different for each page. */
function tiff(tag: string): Buffer {
  return Buffer.concat([
    Buffer.from([0x49, 0x49, 0x2a, 0x00]),
    Buffer.from(`invented page ${tag}`),
  ]);
}

function issueMets(date: string, edition: number, pages: readonly string[]): string {
  const groups = pages
    .map(
      (p, i) => `
    <fileGrp ID="pageFileGrp${String(i + 1)}">
      <file ID="masterFile${String(i + 1)}" USE="master"><FLocat LOCTYPE="OTHER" xlink:href="./${p}.tif"/></file>
      <file ID="ocrFile${String(i + 1)}" USE="ocr"><FLocat LOCTYPE="OTHER" xlink:href="./${p}.xml"/></file>
    </fileGrp>`,
    )
    .join("");
  const divs = pages
    .map(
      (_p, i) =>
        `<div TYPE="np:page" ORDER="${String(i + 1)}"><fptr FILEID="masterFile${String(i + 1)}"/><fptr FILEID="ocrFile${String(i + 1)}"/></div>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<mets xmlns="http://www.loc.gov/METS/" xmlns:mods="http://www.loc.gov/mods/v3"
      xmlns:xlink="http://www.w3.org/1999/xlink"
      LABEL="The Invented Gazette (Dickinson, Tex.), ${date}, ed. ${String(edition)}">
  <dmdSec ID="issueModsBib">
    <mdWrap MDTYPE="MODS"><xmlData><mods:mods>
      <mods:relatedItem type="host">
        <mods:identifier type="lccn">${LCCN}</mods:identifier>
        <mods:part>
          <mods:detail type="volume"><mods:number>12</mods:number></mods:detail>
          <mods:detail type="issue"><mods:number>30</mods:number></mods:detail>
          <mods:detail type="edition"><mods:number>${String(edition)}</mods:number></mods:detail>
        </mods:part>
      </mods:relatedItem>
      <mods:originInfo><mods:dateIssued encoding="iso8601">${date}</mods:dateIssued></mods:originInfo>
    </mods:mods></xmlData></mdWrap>
  </dmdSec>
  <fileSec>${groups}
  </fileSec>
  <structMap><div TYPE="np:issue" DMDID="issueModsBib">${divs}</div></structMap>
</mets>`;
}

function alto(words: string): string {
  const strings = words
    .split(" ")
    .map(
      (w, i) =>
        `<String CONTENT="${w}" HPOS="${String(100 + i * 1000)}" VPOS="200" WIDTH="900" HEIGHT="150"/>`,
    )
    .join("<SP/>");
  return `<?xml version="1.0" encoding="UTF-8"?>
<alto xmlns="http://www.loc.gov/standards/alto/ns-v2#">
  <Layout><Page ID="P1" WIDTH="21000" HEIGHT="27000">
    <PrintSpace><TextBlock ID="B1"><TextLine>${strings}</TextLine></TextBlock></PrintSpace>
  </Page></Layout>
</alto>`;
}

interface IssueSpec {
  readonly date: string;
  readonly edition?: number;
  readonly pages: readonly string[];
}

/** Writes an NDNP batch (with `batch.xml`) or a CCS one (METS files only) into `dir`. */
function writeBatch(dir: string, issues: readonly IssueSpec[], ndnp = true): void {
  mkdirSync(dir, { recursive: true });
  const listed: string[] = [];
  for (const issue of issues) {
    const edition = issue.edition ?? 1;
    const folder = `${LCCN}/reel1/${issue.date.replace(/-/g, "")}0${String(edition)}`;
    mkdirSync(join(dir, folder), { recursive: true });
    const metsName = ndnp ? `${issue.date.replace(/-/g, "")}.xml` : "issue_mets.xml";
    writeFileSync(join(dir, folder, metsName), issueMets(issue.date, edition, issue.pages));
    for (const p of issue.pages) {
      writeFileSync(join(dir, folder, `${p}.tif`), tiff(`${issue.date} ${p}`));
      writeFileSync(join(dir, folder, `${p}.xml`), alto(`Invented words on ${p}`));
    }
    listed.push(
      `<issue lccn="${LCCN}" issueDate="${issue.date}" editionOrder="0${String(edition)}">./${folder}/${metsName}</issue>`,
    );
  }
  if (ndnp) {
    writeFileSync(
      join(dir, "batch.xml"),
      `<?xml version="1.0" encoding="UTF-8"?>
<batch xmlns="http://www.loc.gov/ndnp" name="batch_invented">${listed.join("\n")}</batch>`,
    );
  }
}

// ---------------------------------------------------------------------------
// The organization.

interface World {
  org: OrganizationId;
  site: SiteId;
  root: UserId;
  manager: UserId;
  cataloger: UserId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  const root = folks.root;
  const me = { organizationId: org, actor: actorOf(root) };
  const template: Record<string, unknown> = { ...OMEKA_TEST_TEMPLATE };
  delete template.organizationId;
  ok(
    await service.saveTemplate(
      me,
      { ...template, key: "item", appliesTo: ["object", "archival_unit", "digital_asset"] },
      { expectedVersion: 0 },
    ),
  );
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const manager = await folks.member(org, `manager-${tag}`);
  await grant(service, root, org, { userId: manager, role: "site_manager", siteId: site });
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: site });
  return { org, site, root, manager, cataloger };
}

function folder(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), `oculus-t118b2-${name}-`));
  s.dirs.push(dir);
  return dir;
}

/** The files under `dir` this process still has open (Linux). */
function openIn(dir: string): string[] {
  if (!existsSync("/proc/self/fd")) return [];
  return readdirSync("/proc/self/fd").flatMap((fd) => {
    try {
      const path = readlinkSync(`/proc/self/fd/${fd}`);
      return path.startsWith(dir) ? [path] : [];
    } catch {
      return [];
    }
  });
}

async function children(org: OrganizationId, parent: RecordId) {
  return s.owner.rows<{ id: string; title: string; fields: Record<string, string> }>(sql`
    SELECT id::text AS id, title, fields FROM public.records
    WHERE organization_id = ${org}::uuid AND parent_id = ${parent}::uuid ORDER BY fields ->> 'issue_date', title`);
}

async function scanOf(org: OrganizationId, issue: string) {
  const [scan] = await s.owner.rows<{ id: string }>(sql`
    SELECT id::text AS id FROM public.records
    WHERE organization_id = ${org}::uuid AND represents_id = ${issue}::uuid`);
  if (scan === undefined) throw new Error("no scan");
  const files = await s.owner.rows<{ id: string; name: string }>(sql`
    SELECT id::text AS id, original_name AS name FROM public.stored_files
    WHERE organization_id = ${org}::uuid AND record_id = ${scan.id}::uuid
    ORDER BY created_at, id`);
  return { id: scan.id as RecordId, files };
}

describe("newspaper import helpers (T-118b2)", () => {
  it("names titles, editions and the key issues are compared by", () => {
    expect(
      titleNameFromLabel("The Invented Gazette (Dickinson, Tex.), 1925-03-14, ed. 1", LCCN),
    ).toBe("The Invented Gazette (Dickinson, Tex.)");
    expect(titleNameFromLabel(undefined, LCCN)).toBe(`Newspaper ${LCCN}`);
    expect(editionOf({ edition: " Evening ", editionOrder: 2 })).toBe("Evening");
    expect(editionOf({ editionOrder: 2 })).toBe("Edition 2");
    expect(editionOf({ editionOrder: 1 })).toBe("");
    expect(issueKey("1925-03-14", "Evening  Edition")).toBe(
      issueKey("1925-03-14", "evening edition"),
    );
  });
});

describe("runNewspaperImport (T-118b2)", () => {
  it("imports an NDNP batch as drafts, pages in order with their ALTO text; again passes over", async () => {
    await ready();
    const w = await world();
    const context = { organizationId: w.org, actor: actorOf(w.manager), siteId: w.site };
    const batchDir = folder("ndnp");
    writeBatch(batchDir, [
      { date: "1925-03-14", pages: ["0001", "0002"] },
      { date: "1925-03-14", edition: 2, pages: ["0001"] },
      { date: "1925-03-21", pages: ["0001", "0002", "0003"] },
    ]);
    // A site manager may not add the templates: a system manager adds them first.
    const refused = await runNewspaperImport({
      service,
      context,
      files: s.store,
      batchDir,
      languages: "eng",
    });
    expect(refused.prepareFailed).toBe("templates_missing");

    const asRoot = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const progress: number[] = [];
    const first = await runNewspaperImport({
      service,
      context: asRoot,
      files: s.store,
      batchDir,
      languages: "eng",
      onProgress: (done) => progress.push(done),
    });
    expect(first).toMatchObject({
      issuesFound: 3,
      titlesMade: 1,
      issuesMade: 3,
      issuesFailed: 0,
      pagesAdded: 6,
      pagesWithText: 6,
      stopped: false,
    });
    expect(first.problems).toEqual([]);
    expect(progress).toEqual([0, 1, 2, 3]);

    const titles = ok(await service.findNewspaperTitles(asRoot, w.site, LCCN));
    expect(titles).toHaveLength(1);
    const titleId = titles[0];
    if (titleId === undefined) throw new Error("no title");
    const title = ok(await service.readRecord(asRoot, titleId));
    expect(title.state).toBe("draft");
    expect(title.record).toMatchObject({
      title: "The Invented Gazette (Dickinson, Tex.)",
      templateKey: "newspaper-title",
      fields: { lccn: LCCN },
    });
    const issues = await children(w.org, titleId);
    expect(issues.map((i) => [i.fields.issue_date, i.fields.edition ?? ""])).toEqual([
      ["1925-03-14", ""],
      ["1925-03-14", "Edition 2"],
      ["1925-03-21", ""],
    ]);
    expect(issues[0]?.fields).toMatchObject({ volume: "12", issue_number: "30" });

    // The third issue's pages, in order, each with its ALTO as machine text and boxes.
    const third = issues[2];
    if (third === undefined) throw new Error("no issue");
    const scan = await scanOf(w.org, third.id);
    expect(scan.files.map((f) => f.name)).toEqual(["0001.tif", "0002.tif", "0003.tif"]);
    const file = scan.files[1];
    if (file === undefined) throw new Error("no file");
    const text = ok(await service.fileText(asRoot, scan.id, file.id, 1));
    expect(text).toMatchObject({
      text: "Invented words on 0002",
      source: "machine",
      engine: "ALTO",
      public: false,
    });
    const [words] = await s.owner.rows<{ words: string; width: number }>(sql`
      SELECT words, width FROM public.file_text_words
      WHERE organization_id = ${w.org}::uuid AND file_id = ${file.id}::uuid AND page = 1`);
    expect(words?.width).toBe(21000);
    expect(words?.words.split("\n")[0]).toBe("100 200 900 150 Invented");
    // OCR won't read the page over the batch's text.
    const wanted = await s.owner.rows(sql`
      SELECT 1 FROM public.file_text_wanted
      WHERE organization_id = ${w.org}::uuid AND file_id = ${file.id}::uuid`);
    expect(wanted).toEqual([]);

    // The import's text operation: boxes checked; the same text only gains its boxes;
    // a person's text is never replaced.
    const save = (input: Record<string, unknown>) =>
      service.saveImportedPageText(asRoot, scan.id, file.id, 1, {
        text: "Invented words on 0002",
        languages: "eng",
        engine: "ALTO",
        ...input,
      });
    expect(await save({ words: { width: 10, height: 10, boxes: "not a box" } })).toMatchObject({
      ok: false,
      issues: [{ code: "invalid_words" }],
    });
    expect(ok(await save({ words: { width: 10, height: 10, boxes: "1 1 2 2 Invented" } }))).toEqual(
      { saved: "words" },
    );
    ok(
      await service.saveFileText(
        asRoot,
        scan.id,
        file.id,
        1,
        { text: "Invented words on page two", languages: "eng" },
        { expectedVersion: text.version },
      ),
    );
    expect(await save({ text: "Invented machine words" })).toMatchObject({
      ok: false,
      issues: [{ code: "person_kept" }],
    });

    // Run again: everything passed over, nothing added.
    const again = await runNewspaperImport({
      service,
      context: asRoot,
      files: s.store,
      batchDir,
      languages: "eng",
    });
    expect(again).toMatchObject({
      titlesMade: 0,
      issuesMade: 0,
      issuesPassedOver: 3,
      pagesAdded: 0,
    });

    // A site manager now imports into the existing title: a later issue is added.
    const later = folder("later");
    writeBatch(later, [{ date: "1925-03-28", pages: ["0001"] }]);
    const managed = await runNewspaperImport({
      service,
      context,
      files: s.store,
      batchDir: later,
      languages: "eng",
    });
    expect(managed).toMatchObject({ titlesMade: 0, issuesMade: 1, pagesAdded: 1 });
    expect(await children(w.org, titleId)).toHaveLength(4);
  });

  it("finishes an issue stopped part way, reads a CCS batch, and keeps to the batch folder", async () => {
    await ready();
    const w = await world();
    const asRoot = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const small = folder("ccs-small");
    writeBatch(small, [{ date: "1930-01-04", pages: ["0001"] }], false);
    const one = await runNewspaperImport({
      service,
      context: asRoot,
      files: s.store,
      batchDir: small,
      languages: "eng+spa",
    });
    expect(one).toMatchObject({ issuesFound: 1, issuesMade: 1, pagesAdded: 1 });

    // The same issue with all three pages: the two missing are added after the first.
    const whole = folder("ccs-whole");
    writeBatch(whole, [{ date: "1930-01-04", pages: ["0001", "0002", "0003"] }], false);
    const resumed = await runNewspaperImport({
      service,
      context: asRoot,
      files: s.store,
      batchDir: whole,
      languages: "eng",
    });
    expect(resumed).toMatchObject({ issuesResumed: 1, issuesMade: 0, pagesAdded: 2 });
    const titleId = ok(await service.findNewspaperTitles(asRoot, w.site, LCCN))[0];
    if (titleId === undefined) throw new Error("no title");
    const [issue] = await children(w.org, titleId);
    if (issue === undefined) throw new Error("no issue");
    expect((await scanOf(w.org, issue.id)).files.map((f) => f.name)).toEqual([
      "0001.tif",
      "0002.tif",
      "0003.tif",
    ]);

    // A page that is a link out of the batch is refused; the issue is reported.
    const outside = folder("outside");
    writeFileSync(join(outside, "secret.tif"), tiff("secret"));
    const linked = folder("linked");
    writeBatch(linked, [{ date: "1930-01-11", pages: ["0001"] }]);
    const pageDir = join(linked, LCCN, "reel1", "1930011101");
    rmSync(join(pageDir, "0001.tif"));
    symlinkSync(join(outside, "secret.tif"), join(pageDir, "0001.tif"));
    const refused = await runNewspaperImport({
      service,
      context: asRoot,
      files: s.store,
      batchDir: linked,
      languages: "eng",
    });
    expect(refused).toMatchObject({ issuesMade: 1, issuesFailed: 1, pagesAdded: 0 });
    expect(refused.problems).toContainEqual(
      expect.objectContaining({ code: "missing_file", page: 1 }),
    );
  });

  it("finishes an issue whose scan was never made", async () => {
    await ready();
    const w = await world();
    const asRoot = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const dir = folder("no-scan");
    writeBatch(dir, [{ date: "1931-05-02", pages: ["0001", "0002"] }]);
    // A first run that made the title, and the issue by hand without its scan.
    for (const key of ["newspaper-title", "newspaper-issue"]) {
      ok(await service.createTemplateFromPreset(asRoot, { preset: key, key }));
    }
    const title = ok(
      await service.createRecord(asRoot, {
        kind: "archival_unit",
        title: "The Invented Gazette",
        templateKey: "newspaper-title",
        level: "collection",
        fields: { lccn: LCCN },
      }),
    );
    ok(
      await service.createRecord(asRoot, {
        kind: "archival_unit",
        title: "The Invented Gazette, 1931-05-02",
        templateKey: "newspaper-issue",
        level: "file",
        parentId: title.record.id,
        fields: { issue_date: "1931-05-02" },
      }),
    );
    const result = await runNewspaperImport({
      service,
      context: asRoot,
      files: s.store,
      batchDir: dir,
      languages: "eng",
    });
    expect(result).toMatchObject({ issuesMade: 0, issuesResumed: 1, pagesAdded: 2 });
    const [issue] = await children(w.org, title.record.id);
    if (issue === undefined) throw new Error("no issue");
    expect((await scanOf(w.org, issue.id)).files.map((f) => f.name)).toEqual([
      "0001.tif",
      "0002.tif",
    ]);
  });

  it("leaves no page's file open when the disk is too full to take it (S-1571)", async () => {
    await ready();
    const w = await world();
    const dir = folder("disk-full");
    writeBatch(dir, [
      { date: "1932-05-01", pages: ["0001"] },
      { date: "1932-05-02", pages: ["0001"] },
      { date: "1932-05-03", pages: ["0001"] },
    ]);
    const full = await openFileStore({
      dir: folder("full-store"),
      minFreeBytes: Number.MAX_SAFE_INTEGER,
    });
    const result = await runNewspaperImport({
      service,
      context: { organizationId: w.org, actor: actorOf(w.root), siteId: w.site },
      files: full,
      batchDir: dir,
      languages: "eng",
    });
    expect(result.problemCounts).toEqual({ disk_full: 3 });
    await expect.poll(() => openIn(dir)).toEqual([]);
  });

  it("is refused to someone who may not make records there", async () => {
    await ready();
    const w = await world();
    const asRoot = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    // Templates made by the system manager first, so only the records are in question.
    for (const key of ["newspaper-title", "newspaper-issue"]) {
      ok(await service.createTemplateFromPreset(asRoot, { preset: key, key }));
    }
    const other = await folks.member(w.org, `reader-${String(count)}`);
    await grant(service, w.root, w.org, { userId: other, role: "read_only", siteId: w.site });
    const dir = folder("refused");
    writeBatch(dir, [{ date: "1925-03-14", pages: ["0001"] }]);
    const result = await runNewspaperImport({
      service,
      context: { organizationId: w.org, actor: actorOf(other), siteId: w.site },
      files: s.store,
      batchDir: dir,
      languages: "eng",
    });
    expect(result).toMatchObject({ issuesMade: 0, issuesFailed: 1, titlesMade: 0 });
    expect(result.problems[0]?.code).toBe("not_permitted");
  });
});

describe("newspaperImports (T-118b2)", () => {
  it("lists the same routes as its module", async () => {
    await ready();
    const loaded = newspaperImportApiRoutes({
      service,
      log: () => undefined,
      signedIn: () => () => Promise.resolve(undefined),
      newspaperDir: undefined,
    });
    expect(loaded.map((r) => `${r.method} ${r.path}`).sort()).toEqual(
      NEWSPAPER_IMPORT_ROUTES.map((r) => `${r.method} ${r.path}`).sort(),
    );
  });

  it("lists batches, runs one as a job with a report, and is for managers only", async () => {
    await ready();
    const w = await world();
    const root = folder("workspace");
    const jobs = newspaperImports({ root, service, files: s.store });
    const asRoot = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const asCataloger = { organizationId: w.org, actor: actorOf(w.cataloger), siteId: w.site };
    expect(await jobs.status(asCataloger)).toEqual({
      ok: false,
      status: 403,
      code: "not_permitted",
    });
    const unset = newspaperImports({ root: undefined, service, files: s.store });
    expect(await unset.status(asRoot)).toMatchObject({ ok: true, value: { configured: false } });

    writeBatch(join(root, w.org, "batch_invented_ver01"), [
      { date: "1925-03-14", pages: ["0001"] },
    ]);
    const before = await jobs.status(asRoot);
    expect(before).toMatchObject({
      ok: true,
      value: { configured: true, batches: [{ name: "batch_invented_ver01", reportKept: false }] },
    });
    expect(await jobs.start(asRoot, { batch: "../etc" })).toMatchObject({
      ok: false,
      code: "unknown_batch",
    });
    expect(await jobs.start(asRoot, { batch: "missing" })).toMatchObject({
      ok: false,
      code: "unknown_batch",
    });
    expect(
      await jobs.start(asRoot, { batch: "batch_invented_ver01", languages: "x" }),
    ).toMatchObject({ ok: false, code: "invalid_languages" });
    expect(await jobs.start(asRoot, { batch: "batch_invented_ver01" })).toMatchObject({ ok: true });
    await jobs.settled(w.org);
    const after = await jobs.status(asRoot);
    expect(after).toMatchObject({
      ok: true,
      value: {
        batches: [{ name: "batch_invented_ver01", reportKept: true }],
        job: { batch: "batch_invented_ver01", state: "done", done: 1, total: 1 },
      },
    });
    const report = await jobs.report(asRoot, "batch_invented_ver01");
    expect(report).toMatchObject({
      ok: true,
      value: {
        format: "oculus-newspaper-import-report",
        result: { issuesMade: 1, pagesAdded: 1 },
      },
    });
    expect(await jobs.report(asRoot, "../x")).toMatchObject({ ok: false, code: "no_report" });
    expect(await jobs.stop(asRoot)).toMatchObject({ ok: false, code: "no_job" });

    // A manager of another site of the organization sees neither this import nor its report.
    const other = await makeSite(service, w.root, w.org, `Invented other site ${String(count)}`);
    const otherManager = await folks.member(w.org, `other-manager-${String(count)}`);
    await grant(service, w.root, w.org, {
      userId: otherManager,
      role: "site_manager",
      siteId: other,
    });
    const asOther = { organizationId: w.org, actor: actorOf(otherManager), siteId: other };
    expect(await jobs.status(asOther)).toMatchObject({
      ok: true,
      value: { job: null, batches: [{ name: "batch_invented_ver01", reportKept: false }] },
    });
    expect(await jobs.report(asOther, "batch_invented_ver01")).toMatchObject({
      ok: false,
      code: "no_report",
    });
    // The other site's manager may not import into this site from there either.
    expect(await jobs.status({ ...asOther, siteId: w.site })).toMatchObject({
      ok: false,
      code: "not_permitted",
    });

    // This site's manager starts one; the other site's manager can't stop it.
    writeBatch(join(root, w.org, "batch_invented_ver02"), [
      { date: "1926-01-02", pages: ["0001"] },
      { date: "1926-01-09", pages: ["0001"] },
    ]);
    const asManager = { organizationId: w.org, actor: actorOf(w.manager), siteId: w.site };
    expect(await jobs.start(asManager, { batch: "batch_invented_ver02" })).toMatchObject({
      ok: true,
      value: { job: { batch: "batch_invented_ver02", state: "running" } },
    });
    expect(await jobs.stop(asOther)).toMatchObject({ ok: false, code: "no_job" });
    expect(await jobs.stop(asManager)).toMatchObject({ ok: true });
    await jobs.settled(w.org);
    const stopped = await jobs.status(asManager);
    expect(stopped).toMatchObject({
      ok: true,
      value: { job: { state: "stopped", issuesFailed: 0 } },
    });
  });

  it("imports on one server at a time, and never makes an issue twice (S-602)", async () => {
    await ready();
    const w = await world();
    const root = folder("two-servers");
    const context = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const server = () =>
      newspaperImports({ root, service, files: s.store, hold: importLock(s.writer) });
    const [one, two] = [server(), server()];
    writeBatch(join(root, w.org, "batch_invented_ver01"), [
      { date: "1925-03-14", pages: ["0001"] },
    ]);
    const batch = "batch_invented_ver01";
    const answers = await Promise.all([
      one.start(context, { batch }),
      two.start(context, { batch }),
    ]);
    expect(answers.map((a) => (a.ok ? "started" : a.code)).sort()).toEqual([
      "running_elsewhere",
      "started",
    ]);
    await Promise.all([one.settled(w.org), two.settled(w.org)]);
    const again = answers[0].ok ? two : one;
    expect(await again.start(context, { batch })).toMatchObject({ ok: true });
    await again.settled(w.org);
    expect(await again.report(context, batch)).toMatchObject({
      ok: true,
      value: { result: { issuesMade: 0, pagesAdded: 0 } },
    });
  });

  it("is done by the background job, a part at a time, as if it were never stopped (S-1468)", async () => {
    await ready();
    const w = await world();
    const root = folder("later");
    const context = { organizationId: w.org, actor: actorOf(w.manager), siteId: w.site };
    const batch = "batch_invented_ver01";
    for (const key of ["newspaper-title", "newspaper-issue"]) {
      const me = { organizationId: w.org, actor: actorOf(w.root) };
      ok(await service.createTemplateFromPreset(me, { preset: key, key }));
    }
    writeBatch(
      join(root, w.org, batch),
      ["1925-03-14", "1925-03-21", "1925-03-28"].map((date) => ({
        date,
        pages: ["0001", "0002", "0003"],
      })),
    );
    // What one request does: it ends with its answer, so each has its own.
    const request = () =>
      newspaperImports({
        root,
        service,
        files: s.store,
        hold: importLock(s.writer),
        queue: importQueue(s.writer, { later: true }),
      });
    const part = (partMs = 0) =>
      runImportPart({
        db: s.writer,
        service,
        files: s.store,
        keyring: undefined,
        omekaDir: undefined,
        newspaperDir: root,
        log: (record) => problems.push(record),
        partMs,
        noteMs: 1,
      });
    const problems: unknown[] = [];
    const jobNow = async () => {
      const now = await request().status(context);
      return now.ok ? now.value.job : undefined;
    };
    expect(await request().start(context, { batch })).toMatchObject({
      ok: true,
      value: { job: { batch, state: "running", background: true, done: 0 } },
    });
    // Nor by a server that stays up, meanwhile.
    expect(await request().start(context, { batch })).toMatchObject({ code: "job_running" });
    const upServer = newspaperImports({
      root,
      service,
      files: s.store,
      hold: importLock(s.writer),
      queue: importQueue(s.writer, { later: false }),
    });
    expect(await upServer.start(context, { batch })).toMatchObject({ code: "job_running" });
    // A part cut off by the host, holding the import: nobody else takes it until its hold ends.
    expect(await claimImportJob(s.writer, randomUUID())).toMatchObject({ what: "newspaper" });
    expect(await part()).toBeUndefined();
    await s.owner.execute(sql`
      UPDATE public.import_jobs SET claimed_until = clock_timestamp() WHERE finished_at IS NULL`);
    let parts = 0;
    while ((await jobNow())?.state === "running" && parts < 50) {
      await part();
      parts += 1;
    }
    expect(problems).toEqual([]);
    expect(parts).toBeGreaterThan(2);
    expect(await jobNow()).toMatchObject({ state: "done", code: null, done: 3, total: 3 });
    const report = await request().report(context, batch);
    expect(report).toMatchObject({
      ok: true,
      value: {
        result: {
          issuesFound: 3,
          titlesMade: 1,
          issuesMade: 3,
          issuesResumed: 0,
          issuesPassedOver: 0,
          issuesFailed: 0,
          pagesAdded: 9,
          pagesWithText: 9,
          problems: [],
          stopped: false,
        },
      },
    });
    // Each issue once, its pages once and in order.
    const issues = await s.owner.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.records
      WHERE organization_id = ${w.org}::uuid AND template_key = 'newspaper-issue'`);
    expect(issues).toHaveLength(3);
    for (const { id } of issues) {
      expect((await scanOf(w.org, id)).files.map((f) => f.name)).toEqual([
        "0001.tif",
        "0002.tif",
        "0003.tif",
      ]);
    }

    // Asked to stop: at once before it began, else by the next look.
    expect(await request().start(context, { batch })).toMatchObject({ ok: true });
    expect(await request().stop(context)).toMatchObject({ value: { job: { state: "stopped" } } });
    expect(await part()).toBeUndefined();
    writeBatch(join(root, w.org, "batch_two"), [{ date: "1926-01-02", pages: ["0001", "0002"] }]);
    expect(await request().start(context, { batch: "batch_two" })).toMatchObject({ ok: true });
    await part();
    expect(await request().stop(context)).toMatchObject({
      value: { job: { state: "running", stopping: true } },
    });
    await part(60_000);
    expect(await jobNow()).toMatchObject({ state: "stopped", batch: "batch_two" });

    // Ended by the host each time before it got anywhere: given up, and said.
    expect(await request().start(context, { batch: "batch_two" })).toMatchObject({ ok: true });
    for (let i = 0; i < 3; i++) {
      expect(await claimImportJob(s.writer, randomUUID())).toBeDefined();
      await s.owner.execute(sql`
        UPDATE public.import_jobs SET claimed_until = clock_timestamp() WHERE finished_at IS NULL`);
    }
    await part(60_000);
    expect(await jobNow()).toMatchObject({ state: "failed", code: "cut_off" });
  });

  it("does it as the person who asked, with their rights as they are then (S-1468)", async () => {
    await ready();
    const w = await world();
    const root = folder("later-rights");
    const context = { organizationId: w.org, actor: actorOf(w.manager), siteId: w.site };
    writeBatch(join(root, w.org, "batch_one"), [{ date: "1925-03-14", pages: ["0001"] }]);
    const imports = newspaperImports({
      root,
      service,
      files: s.store,
      queue: importQueue(s.writer, { later: true }),
    });
    expect(await imports.start(context, { batch: "batch_one" })).toMatchObject({ ok: true });
    await s.owner.execute(sql`
      DELETE FROM public.role_assignments WHERE user_id = ${w.manager}::uuid`);
    await runImportPart({
      db: s.writer,
      service,
      files: s.store,
      keyring: undefined,
      omekaDir: undefined,
      newspaperDir: root,
      log: () => undefined,
    });
    const now = await imports.status({ ...context, actor: actorOf(w.root) });
    expect(now).toMatchObject({ value: { job: { state: "failed", code: "not_permitted" } } });
    const made = await s.owner.rows(sql`
      SELECT 1 FROM public.records WHERE organization_id = ${w.org}::uuid`);
    expect(made).toEqual([]);
  });

  it("says when its folder is in the files folder (S-602)", async () => {
    await ready();
    const w = await world();
    const jobs = newspaperImports({
      root: undefined,
      folderProblem: "in_files",
      service,
      files: s.store,
    });
    const context = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    expect(await jobs.status(context)).toMatchObject({
      ok: true,
      value: { configured: false, folderProblem: "in_files" },
    });
  });
});
