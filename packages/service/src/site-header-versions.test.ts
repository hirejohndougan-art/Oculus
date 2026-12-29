// The versions of a header and its menus (T-209b, D-1093): one is kept each
// time what visitors see of them changes, and any of them comes back as a
// draft, without what the site no longer has. Every name is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { newOrganizationId, type Issue, type OrganizationId, type SiteId } from "@oculus/core";
import { PAGE_PARTS } from "@oculus/core/page-part-list";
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
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

let testDb: TestDatabase;
let owner: Database;
let writer: Database;
let service: RecordService;
let folks: People;
const role = `oculus_t209b_writer_${randomUUID().slice(0, 8)}`;

async function withRole(q: Queryable, statement: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

async function onServer(statement: string): Promise<void> {
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, statement));
  } finally {
    await server.close();
  }
}

function ok<T>(result: ServiceResult<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}
const issuesOf = (result: ServiceResult<unknown>): readonly Issue[] =>
  result.ok ? [] : result.issues;
const codes = (result: ServiceResult<unknown>) => issuesOf(result).map((i) => i.code);

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  await onServer("CREATE ROLE %I LOGIN");
  owner = openDatabase(testDb.url, { max: 4 });
  await owner.transaction((q) => grantWriterRole(q, role));
  const url = new URL(testDb.url);
  url.username = role;
  writer = openDatabase(url.toString(), { max: 4 });
  service = createService(writer);
  const holding = newOrganizationId();
  await insertOrganization(owner, { id: holding, name: "Invented Holding Society" });
  folks = await people(owner, holding);
}, 120_000);

afterAll(async () => {
  await writer.close();
  await owner.close();
  await testDb.drop();
  await onServer("DROP ROLE IF EXISTS %I");
});

let org: OrganizationId;
let site: SiteId;
let as: { organizationId: OrganizationId; actor: string };
let count = 0;

beforeEach(async () => {
  count += 1;
  org = newOrganizationId();
  await insertOrganization(owner, { id: org, name: `Invented Society ${String(count)}` });
  site = await makeSite(service, folks.root, org, `Invented archive ${String(count)}`);
  const manager = await folks.member(org, `headers-${String(count)}`);
  await grant(service, folks.root, org, { userId: manager, role: "site_manager", siteId: site });
  as = { organizationId: org, actor: actorOf(manager) };
});

const page = (address: string, more: object = {}) => ({
  id: randomUUID() as string,
  title: `At ${address}`,
  address,
  blocks: [{ type: "text", paragraphs: [`Words at ${address}.`] }],
  ...more,
});
const publish = () => service.publishSiteDesign(as, site);
const link = (label: string, pageId?: string) => ({
  label,
  link: pageId === undefined ? { type: "home" } : { type: "page", pageId },
});
const words = (text: string) => ({ type: "text", paragraphs: [text] });

/** The version of the site's draft of a part, 0 without one. */
const design = async () => ok(await service.readSiteDesign(as, site));
async function drafts(
  header: object | undefined,
  menus: object | undefined,
  footer: object[] = [],
) {
  const now = await design();
  if (header !== undefined)
    ok(
      await service.saveSiteHeaderFooterDraft(
        as,
        site,
        { header, footer: { blocks: footer } },
        { expectedVersion: now.headerFooter?.version ?? 0 },
      ),
    );
  if (menus !== undefined)
    ok(
      await service.saveSiteMenusDraft(as, site, menus, {
        expectedVersion: now.menus?.version ?? 0,
      }),
    );
}
const list = async (options?: object) =>
  ok(await service.listSiteHeaderVersions(as, site, options));
const restore = (version: unknown, options?: object) =>
  service.restoreSiteHeaderVersion(as, site, version, options);

describe("the site's own (T-209b)", () => {
  it("are kept when what is published differs, and never by a draft", async () => {
    expect(await list()).toEqual({ versions: [], total: 0 });
    await drafts({ blocks: [words("First")] }, { main: [link("Home")], footer: [] });
    expect((await list()).total).toBe(0);
    ok(await publish());
    // Both parts published together are one version.
    expect(await list()).toMatchObject({
      versions: [{ version: 1, live: true, publishedByName: expect.any(String) as string }],
      total: 1,
    });
    // The footer's own words aren't the header's.
    await drafts({ blocks: [words("First")] }, undefined, [words("Below")]);
    ok(await publish());
    expect((await list()).total).toBe(1);
    await drafts(undefined, { main: [link("Start")], footer: [] });
    ok(await publish());
    expect((await list()).versions.map((v) => [v.version, v.live])).toEqual([
      [2, true],
      [1, false],
    ]);
    expect((await list({ before: 2 })).versions.map((v) => [v.version, v.live])).toEqual([
      [1, false],
    ]);
    expect(codes(await service.listSiteHeaderVersions(as, site, { before: "x" }))).toHaveLength(1);
  });

  it("come back as a draft, with the footer and notice as they are now", async () => {
    await drafts({ blocks: [words("First")] }, { main: [link("Home")], footer: [] });
    ok(await publish());
    await drafts({ blocks: [words("Second")] }, { main: [link("Start")], footer: [link("End")] }, [
      words("Below"),
    ]);
    ok(await publish());
    const live = ok(await service.readSiteHeaderFooter(as, site));
    expect(ok(await restore(1))).toEqual({ leftOut: 0 });
    const now = await design();
    expect(now.headerFooter?.headerFooter).toMatchObject({
      header: { blocks: [words("First")] },
      footer: { blocks: [words("Below")] },
    });
    expect(now.menus?.menus).toMatchObject({ main: [link("Home")], footer: [] });
    // Visitors see what they did, and nothing is added until it is published.
    expect(ok(await service.readSiteHeaderFooter(as, site))).toEqual(live);
    expect((await list()).total).toBe(2);
    ok(await publish());
    expect((await list()).versions.map((v) => v.version)).toEqual([3, 2, 1]);
    // The two before it are as they were.
    ok(await restore(2));
    expect((await design()).menus?.menus).toMatchObject({ main: [link("Start")] });
  });

  it("come back on a site whose pages were arranged before a page had all its parts (F44)", async () => {
    await drafts({ blocks: [words("First")] }, undefined);
    ok(await publish());
    const parts = PAGE_PARTS.news.map((p) => ({ part: p.key })).reverse();
    ok(
      await service.saveSiteHeaderFooterDraft(
        as,
        site,
        {
          header: { blocks: [words("Second")] },
          footer: { blocks: [] },
          pageParts: { news: parts },
        },
        { expectedVersion: 0 },
      ),
    );
    ok(await publish());
    // As an earlier Oculus stored it: without a part added to the page since.
    await owner.execute(sql`
      UPDATE public.site_header_footers SET document = document #- '{pageParts,news,0}',
        version = version + 1, changed_at = clock_timestamp()
      WHERE site_id = ${site}::uuid`);
    ok(await restore(1));
    const now = (await design()).headerFooter?.headerFooter;
    expect(now).toMatchObject({ header: { blocks: [words("First")] } });
    expect(now?.pageParts?.news).toHaveLength(parts.length);
  });

  it("don't write over a draft someone else changed", async () => {
    await drafts({ blocks: [words("First")] }, undefined);
    ok(await publish());
    await drafts({ blocks: [words("Mine")] }, undefined);
    const seen = (await design()).tag;
    await drafts({ blocks: [words("Someone else's")] }, undefined);
    expect(codes(await restore(1, { expectedDraft: seen }))).toEqual(["version_conflict"]);
    ok(await restore(1, { expectedDraft: (await design()).tag }));
  });

  it("leave out what the site no longer has, and say how much that is", async () => {
    const [kept, gone] = [page("/kept"), page("/gone")];
    ok(
      await service.saveSitePageChanges(as, site, {
        pages: [kept, gone],
        versions: { [kept.id]: 0, [gone.id]: 0 },
      }),
    );
    const mediaId = randomUUID();
    await owner.execute(sql`INSERT INTO public.site_media
      (organization_id, site_id, id, sha256, byte_size, media_type, width, height, description,
       set_by)
      VALUES (${org}::uuid, ${site}::uuid, ${mediaId}::uuid, ${"a".repeat(64)}, 10, 'image/png',
              10, 10, 'An invented quay', ${as.actor})`);
    await drafts(
      {
        blocks: [words("First"), { type: "links", items: [link("Gone", gone.id)] }],
        picture: { kind: "image", mediaId, decorative: true },
      },
      {
        main: [
          { label: "Older", children: [link("Gone", gone.id)] },
          { ...link("Gone", gone.id), children: [link("Kept", kept.id)] },
          link("Home"),
        ],
        footer: [],
      },
    );
    ok(await publish());
    await drafts({ blocks: [] }, { main: [link("Home")], footer: [] });
    ok(await publish());
    ok(
      await service.saveSitePageChanges(as, site, {
        remove: [gone.id],
        versions: { [gone.id]: 1 },
      }),
    );
    ok(await publish());
    await owner.execute(sql`DELETE FROM public.site_media WHERE id = ${mediaId}::uuid`);
    // The header's link, its picture, the link under "Older" and the one above "Kept".
    expect(ok(await restore(1))).toEqual({ leftOut: 4 });
    const now = await design();
    expect(now.headerFooter?.headerFooter.header).toEqual({
      blocks: [words("First")],
      picture: { kind: "none" },
    });
    expect(now.menus?.menus).toMatchObject({ main: [link("Kept", kept.id), link("Home")] });
    ok(await publish());
  });

  it("come back when a full menu's heading page is gone: its links stay under its words (S-1923)", async () => {
    const gone = page("/gone");
    ok(await service.saveSitePageChanges(as, site, { pages: [gone], versions: { [gone.id]: 0 } }));
    const under = [link("One"), link("Two"), link("Three")];
    const others = Array.from({ length: 29 }, (_, i) => link(`Link ${String(i)}`));
    await drafts(undefined, {
      main: [{ ...link("History", gone.id), children: under }, ...others],
      footer: [],
    });
    ok(await publish());
    await drafts(undefined, { main: [link("Home")], footer: [] });
    ok(await publish());
    ok(
      await service.saveSitePageChanges(as, site, {
        remove: [gone.id],
        versions: { [gone.id]: 1 },
      }),
    );
    ok(await publish());
    // 32 links side by side would be more than a menu holds.
    expect(ok(await restore(1))).toEqual({ leftOut: 1 });
    expect((await design()).menus?.menus).toMatchObject({
      main: [{ label: "History", children: under }, ...others],
    });
  });

  it("come back when a box, or the builder before this one, leads to what is gone (S-1452)", async () => {
    const gone = page("/gone");
    const to = { type: "page", pageId: gone.id };
    ok(await service.saveSitePageChanges(as, site, { pages: [gone], versions: { [gone.id]: 0 } }));
    const heading = (id: string) => ({
      ...{ id, elType: "widget", widgetType: "heading" },
      settings: { title: "Kept words" },
    });
    const boxed = {
      blocks: [],
      blueprint: {
        v: 1,
        elements: [
          {
            ...{ id: "box1", elType: "container" },
            settings: { link: { link: to } },
            elements: [heading("h1")],
          },
        ],
      },
    };
    const older = {
      blocks: [],
      layout: {
        sections: [
          {
            ...{ id: "sect01", kind: "section" },
            children: [
              {
                ...{ id: "colm01", kind: "column", span: { desktop: 12 } },
                children: [
                  {
                    ...{ id: "widg01", kind: "widget", widget: "links" },
                    settings: { items: [{ label: "Gone", link: to }] },
                  },
                  {
                    ...{ id: "widg02", kind: "widget", widget: "text" },
                    settings: { paragraphs: ["Kept words"] },
                  },
                ],
              },
            ],
          },
        ],
      },
    };
    for (const header of [boxed, older, { blocks: [] }]) {
      await drafts(header, undefined);
      ok(await publish());
    }
    const [now] = ok(await service.listSitePages(as, site, { ids: [gone.id] })).parts;
    ok(
      await service.saveSitePageChanges(as, site, {
        remove: [gone.id],
        versions: { [gone.id]: now?.version },
      }),
    );
    ok(await publish());
    for (const version of [1, 2]) {
      expect(ok(await restore(version))).toEqual({ leftOut: 1 });
      const text = JSON.stringify((await design()).headerFooter?.headerFooter.header);
      expect(text).toContain("Kept words");
      expect(text).not.toContain(gone.id);
    }
    ok(await publish());
  });

  it("are nobody else's to see or bring back", async () => {
    await drafts({ blocks: [words("First")] }, undefined);
    ok(await publish());
    for (const n of [0, 2, -1, 1.5, "1", 3_000_000_000, undefined])
      expect((await restore(n)).ok).toBe(false);
    const cataloger = await folks.member(org, `cataloger-${String(count)}`);
    await grant(service, folks.root, org, { userId: cataloger, role: "cataloger", siteId: site });
    const other = newOrganizationId();
    await insertOrganization(owner, { id: other, name: `Other Society ${String(count)}` });
    for (const who of [
      { organizationId: org, actor: actorOf(cataloger) },
      { organizationId: other, actor: actorOf(folks.root) },
      { organizationId: other, actor: as.actor },
    ]) {
      expect((await service.listSiteHeaderVersions(who, site)).ok).toBe(false);
      expect((await service.restoreSiteHeaderVersion(who, site, 1)).ok).toBe(false);
    }
    expect((await design()).headerFooter).toBeNull();
  });
});

describe("an exhibit's own (T-209b)", () => {
  const now = async (id: string) => ok(await service.readSiteExhibit(as, site, id));
  async function change(id: string, own: object) {
    const { exhibit, version } = await now(id);
    ok(
      await service.saveSitePageChanges(as, site, {
        exhibits: [{ ...exhibit, ...own }],
        versions: { [id]: version },
      }),
    );
  }

  it("are kept when it is published, apart from the site's, and come back into its draft", async () => {
    const [main, depot] = [page("/rail"), page("/rail/depot")];
    const rail = {
      id: randomUUID() as string,
      title: "Railroads",
      coverPageId: main.id,
      pageIds: [depot.id],
    };
    ok(
      await service.saveSitePageChanges(as, site, {
        pages: [main, depot],
        exhibits: [rail],
        versions: { [main.id]: 0, [depot.id]: 0, [rail.id]: 0 },
      }),
    );
    const own = { exhibitId: rail.id };
    await change(rail.id, {
      header: { blocks: [words("Trains")], back: "To the museum" },
      menu: [link("Start", main.id), link("Depot", depot.id)],
    });
    expect((await list(own)).total).toBe(0);
    ok(await service.publishSiteExhibit(as, site, rail.id));
    expect((await list()).total).toBe(0);
    // Only its title: the same header.
    await change(rail.id, { title: "Railroads here" });
    ok(await service.publishSiteExhibit(as, site, rail.id));
    expect((await list(own)).versions.map((v) => [v.version, v.live])).toEqual([[1, true]]);
    await change(rail.id, { header: { blocks: [] }, menu: [link("Start", main.id)] });
    ok(await service.publishSiteExhibit(as, site, rail.id));

    const seen = (await now(rail.id)).tag;
    await change(rail.id, { summary: "Someone else's words." });
    expect(codes(await restore(1, { ...own, expectedDraft: seen }))).toEqual(["version_conflict"]);
    expect(ok(await restore(1, { ...own, expectedDraft: (await now(rail.id)).tag }))).toEqual({
      leftOut: 0,
    });
    expect((await now(rail.id)).exhibit).toMatchObject({
      title: "Railroads here",
      summary: "Someone else's words.",
      header: { blocks: [words("Trains")], back: "To the museum" },
      menu: [link("Start", main.id), link("Depot", depot.id)],
    });
    expect((await design()).headerFooter).toBeNull();
    // Taken down, nothing of it is live, and its versions stay.
    ok(await service.unpublishSiteExhibit(as, site, rail.id));
    expect((await list(own)).versions.map((v) => [v.version, v.live])).toEqual([
      [2, false],
      [1, false],
    ]);
    for (const id of [main.id, randomUUID(), "x"])
      expect((await service.listSiteHeaderVersions(as, site, { exhibitId: id })).ok).toBe(false);
  });
});
