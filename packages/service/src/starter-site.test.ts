// A new site's starter page set through the service (S-195, D-303), over a
// fresh database as the writer role: asked for, the pages, menus and footer
// are saved as the site's design drafts (nothing live), readable in Site
// Design and published like any draft; left out, a site starts empty.
// Every name here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newOrganizationId, newRecordId, type Validated } from "@oculus/core";
import {
  grantWriterRole,
  insertOrganization,
  migrate,
  openDatabase,
  readSiteMenus,
  readSitePages,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { actorOf, people, type People } from "./people.fixtures.js";

interface Setup {
  testDb: TestDatabase;
  owner: Database;
  writer: Database;
  role: string;
}

let setup: Promise<Setup> | undefined;
let s: Setup;
let service: RecordService;
let folks: People;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

beforeAll(async () => {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const role = `oculus_s195_writer_${newRecordId().slice(0, 8)}`;
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction((q) => grantWriterRole(q, role));
    const u = new URL(testDb.url);
    u.username = role;
    return { testDb, owner, writer: openDatabase(u.toString(), { max: 4 }), role };
  })();
  s = await setup;
  service = createService(s.writer);
  const holding = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: holding, name: "Invented Holding Society" }));
  folks = await people(s.owner, holding);
});

afterAll(async () => {
  const done = await setup?.catch(() => undefined);
  if (!done) return;
  for (const pool of [done.writer, done.owner]) await pool.close();
  await done.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", done.role));
  } finally {
    await server.close();
  }
});

function ok<T>(result: Validated<T> | ServiceResult<T> | undefined): T {
  if (result === undefined) throw new Error("not found");
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

async function org() {
  const id = newOrganizationId();
  ok(await insertOrganization(s.owner, { id, name: "Invented Society" }));
  return { id, as: { organizationId: id, actor: actorOf(folks.root) } };
}

describe("createSite with the starter page set (S-195)", () => {
  it("saves the pages, menus and footer as drafts, nothing live", async () => {
    const o = await org();
    const site = ok(
      await service.createSite(o.as, { name: "Invented archive" }, { starter: true }),
    );
    const draft = ok(await service.readSiteDesignDraft(o.as, site.id));
    expect(draft.pages?.pages.pages.map((p) => p.address)).toEqual([
      "/about",
      "/our-collections",
      "/research",
      "/timeline",
      "/archivists",
      "/resources",
      "/donate-materials",
      "/contact",
      "/how-to-read-our-records",
    ]);
    expect(draft.menus?.menus.main.map((i) => i.label)).toContain("Our Collections");
    expect(draft.headerFooter?.headerFooter.footer.blocks).toHaveLength(1);
    // Nothing public until a manager publishes.
    expect((await readSitePages(s.owner, o.id, site.id)).version).toBe(0);
    expect((await readSiteMenus(s.owner, o.id, site.id)).version).toBe(0);
  });

  it("publishes like any other draft", async () => {
    const o = await org();
    const site = ok(await service.createSite(o.as, { name: "Invented museum" }, { starter: true }));
    const published = await service.publishSiteDesign(o.as, site.id);
    expect(published.ok, JSON.stringify(published)).toBe(true);
    const live = await readSitePages(s.owner, o.id, site.id);
    expect(live.version).toBe(1);
    expect((await readSiteMenus(s.owner, o.id, site.id)).version).toBe(1);
  });

  it("gives each site its own page IDs", async () => {
    const o = await org();
    const a = ok(await service.createSite(o.as, { name: "Invented one" }, { starter: true }));
    const b = ok(await service.createSite(o.as, { name: "Invented two" }, { starter: true }));
    const ids = async (siteId: typeof a.id) =>
      ok(await service.readSiteDesignDraft(o.as, siteId)).pages?.pages.pages.map((p) => p.id) ?? [];
    const first = new Set(await ids(a.id));
    expect((await ids(b.id)).some((id) => first.has(id))).toBe(false);
  });

  it("starts a site empty when not asked for", async () => {
    const o = await org();
    const site = ok(await service.createSite(o.as, { name: "Invented plain site" }));
    const draft = ok(await service.readSiteDesignDraft(o.as, site.id));
    expect(draft.pages).toBeNull();
    expect(draft.menus).toBeNull();
  });
});
