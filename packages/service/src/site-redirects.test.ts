// A site's redirects from old links through the service (T-088a, D-167),
// over a fresh database as the writer role: only a site's managers list,
// add, change and remove them; core's checks on every save (never an open
// redirect); the database's own checks; and the public reader reading one
// target and nothing else. Every name here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type Issue,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  grantPublicReaderRole,
  grantWriterRole,
  insertOrganization,
  migrate,
  readPublicSiteRedirect,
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

interface Setup {
  testDb: TestDatabase;
  owner: Database;
  writer: Database;
  reader: Database;
  roles: string[];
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

function as(url: string, role: string): Database {
  const u = new URL(url);
  u.username = role;
  return openDatabase(u.toString(), { max: 4 });
}

async function ready(): Promise<void> {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const suffix = newRecordId().slice(0, 8);
    const roles = [`oculus_t088a_writer_${suffix}`, `oculus_t088a_reader_${suffix}`];
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      for (const role of roles) {
        await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
      }
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction(async (q) => {
      await grantWriterRole(q, roles[0] ?? "");
      await grantPublicReaderRole(q, roles[1] ?? "");
    });
    return {
      testDb,
      owner,
      writer: as(testDb.url, roles[0] ?? ""),
      reader: as(testDb.url, roles[1] ?? ""),
      roles,
    };
  })();
  s = await setup;
  service = createService(s.writer);
  peopleReady ??= (async () => {
    const holding = newOrganizationId();
    ok(await insertOrganization(s.owner, { id: holding, name: "Invented Holding Society" }));
    return people(s.owner, holding);
  })();
  folks = await peopleReady;
}

// Warm the setup before the first test, under the suite's longer hook limit
// (U-008). A failure stays in `setup`, so with no database each test still
// fails on its own when it calls ready().
beforeAll(() => ready().catch(() => undefined));

afterAll(async () => {
  const done = await setup?.catch(() => undefined);
  if (!done) return;
  for (const pool of [done.writer, done.reader, done.owner]) await pool.close();
  await done.testDb.drop();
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

function codes(result: { ok: boolean; issues?: readonly Issue[] }): string[] {
  return result.ok ? [] : (result.issues ?? []).map((i) => i.code);
}

interface World {
  org: OrganizationId;
  site: SiteId;
  otherSite: SiteId;
  manager: UserId;
  cataloger: UserId;
  root: UserId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  const root = folks.root;
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const otherSite = await makeSite(service, root, org, `Invented library ${tag}`);
  const manager = await folks.member(org, `manager-${tag}`);
  await grant(service, root, org, { userId: manager, role: "site_manager", siteId: site });
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: site });
  return { org, site, otherSite, manager, cataloger, root };
}

const as_ = (w: World, user: UserId) => ({ organizationId: w.org, actor: actorOf(user) });

describe("a site's redirects (T-088a, D-167)", () => {
  it("are added, listed, changed and removed by the site's manager", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    const made = ok(
      await service.saveSiteRedirect(
        me,
        w.site,
        { from: "https://old.example.org/s/archive/item/12/", to: "/items/abc" },
        { mode: "create" },
      ),
    );
    expect(made).toMatchObject({
      from: "/s/archive/item/12",
      to: "/items/abc",
      changedBy: w.manager,
    });
    expect(
      codes(
        await service.saveSiteRedirect(
          me,
          w.site,
          { from: "/s/archive/item/12", to: "/x" },
          {
            mode: "create",
          },
        ),
      ),
    ).toEqual(["redirect_exists"]);
    ok(
      await service.saveSiteRedirect(
        me,
        w.site,
        { from: "/a", to: "/pages/a" },
        { mode: "create" },
      ),
    );
    const changed = ok(
      await service.saveSiteRedirect(
        me,
        w.site,
        { from: "/a/", to: "/pages/b" },
        {
          mode: "replace",
        },
      ),
    );
    expect(changed.to).toBe("/pages/b");
    expect(
      codes(
        await service.saveSiteRedirect(
          me,
          w.site,
          { from: "/none", to: "/x" },
          { mode: "replace" },
        ),
      ),
    ).toEqual(["unknown_redirect"]);
    const list = ok(await service.listSiteRedirects(me, w.site));
    expect(list.total).toBe(2);
    expect(list.next).toBeNull();
    expect(list.redirects.map((r) => [r.from, r.to])).toEqual([
      ["/a", "/pages/b"],
      ["/s/archive/item/12", "/items/abc"],
    ]);
    // Another site of the same organization has its own list.
    expect(ok(await service.listSiteRedirects(as_(w, w.root), w.otherSite)).total).toBe(0);

    expect(ok(await service.removeSiteRedirect(me, w.site, "/a"))).toEqual({ removed: true });
    expect(codes(await service.removeSiteRedirect(me, w.site, "/a"))).toEqual(["unknown_redirect"]);
    expect(codes(await service.removeSiteRedirect(me, w.site, 7))).toEqual(["unknown_redirect"]);
    expect(ok(await service.listSiteRedirects(me, w.site)).total).toBe(1);
  });

  it("refuse an open redirect, the home page and a loop, and store nothing", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    for (const [redirect, code] of [
      [{ from: "/old", to: "//evil.example/" }, "invalid_to"],
      [{ from: "/old", to: "/\\evil.example/" }, "invalid_to"],
      [{ from: "/old", to: "https://evil.example/" }, "invalid_to"],
      [{ from: "/old", to: "/a\r\nSet-Cookie: x=1" }, "invalid_to"],
      [{ from: "/", to: "/x" }, "invalid_from"],
      [{ from: "/old", to: "/old?again=1" }, "redirect_loop"],
      [{ from: "/old", to: "/x", site: "other" }, "unknown_field"],
    ] as const) {
      expect(
        codes(await service.saveSiteRedirect(me, w.site, redirect, { mode: "create" })),
        JSON.stringify(redirect),
      ).toEqual([code]);
    }
    expect(ok(await service.listSiteRedirects(me, w.site)).total).toBe(0);
  });

  it("refuse one that others would lead back to where it starts (S-1924)", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    const add = (from: string, to: string, mode: "create" | "replace" = "create") =>
      service.saveSiteRedirect(me, w.site, { from, to }, { mode });
    ok(await add("/a", "/b"));
    ok(await add("/b/", "/c%20d?from=b"));
    // Round two, and round three: a visitor's browser would give up on any of them.
    expect(codes(await add("/c d", "/a"))).toEqual(["redirect_loop"]);
    expect(codes(await add("/b", "/a#top", "replace"))).toEqual(["redirect_loop"]);
    // One after another that ends somewhere is still fine.
    ok(await add("/c d", "/items/abc"));
    ok(await add("/z", "/a"));
    expect(ok(await service.listSiteRedirects(me, w.site)).total).toBe(4);
  });

  it("answer anyone who can't manage the site as if it weren't there", async () => {
    await ready();
    const w = await world();
    const other = await world();
    const add = (who: { organizationId: OrganizationId; actor: string }, site: unknown) =>
      service.saveSiteRedirect(who, site, { from: "/old", to: "/new" }, { mode: "create" });
    // A cataloger of the site, the manager on a site they don't manage, and another organization's manager.
    expect(codes(await add(as_(w, w.cataloger), w.site))).toEqual(["unknown_site"]);
    expect(codes(await add(as_(w, w.manager), w.otherSite))).toEqual(["unknown_site"]);
    expect(codes(await add(as_(other, other.manager), w.site))).toEqual(["unknown_site"]);
    expect(codes(await add(as_(w, w.manager), "not-a-site"))).toEqual(["unknown_site"]);
    expect(codes(await service.listSiteRedirects(as_(w, w.cataloger), w.site))).toEqual([
      "unknown_site",
    ]);
    expect(codes(await service.removeSiteRedirect(as_(w, w.cataloger), w.site, "/old"))).toEqual([
      "unknown_site",
    ]);
    // The system manager may.
    ok(await add(as_(w, w.root), w.site));
  });

  it("page through a long list", async () => {
    await ready();
    const w = await world();
    await s.owner.execute(sql`
      INSERT INTO public.site_redirects (organization_id, site_id, from_path, to_path, changed_by)
      SELECT ${w.org}::uuid, ${w.site}::uuid, '/old/' || lpad(n::text, 4, '0'), '/new', ${w.root}::uuid
      FROM generate_series(1, 250) AS n`);
    const first = ok(await service.listSiteRedirects(as_(w, w.manager), w.site));
    expect(first.redirects).toHaveLength(200);
    expect(first.total).toBe(250);
    expect(first.next).toBe("/old/0200");
    const second = ok(
      await service.listSiteRedirects(as_(w, w.manager), w.site, { after: first.next }),
    );
    expect(second.redirects.map((r) => r.from)[0]).toBe("/old/0201");
    expect(second.redirects).toHaveLength(50);
    expect(second.next).toBeNull();
    expect(codes(await service.listSiteRedirects(as_(w, w.manager), w.site, { after: 5 }))).toEqual(
      ["invalid_request"],
    );
  });

  it("are held to a same-site path by the database too", async () => {
    await ready();
    const w = await world();
    for (const to of [
      "//evil.example",
      "/\\evil.example",
      "https://evil.example",
      "/a b",
      "/x\\y",
    ]) {
      await expect(
        s.owner.execute(sql`
          INSERT INTO public.site_redirects (organization_id, site_id, from_path, to_path, changed_by)
          VALUES (${w.org}::uuid, ${w.site}::uuid, '/old', ${to}, ${w.root}::uuid)`),
        to,
      ).rejects.toThrow(/check constraint/);
    }
    await expect(
      s.owner.execute(sql`
        INSERT INTO public.site_redirects (organization_id, site_id, from_path, to_path, changed_by)
        VALUES (${w.org}::uuid, ${w.site}::uuid, '/', '/x', ${w.root}::uuid)`),
    ).rejects.toThrow(/check constraint/);
  });

  it("are read by the public reader one target at a time, and nothing else", async () => {
    await ready();
    const w = await world();
    ok(
      await service.saveSiteRedirect(
        as_(w, w.manager),
        w.site,
        { from: "/s/archive/item/12", to: "/items/abc" },
        { mode: "create" },
      ),
    );
    expect(await readPublicSiteRedirect(s.reader, w.org, w.site, "/s/archive/item/12")).toBe(
      "/items/abc",
    );
    expect(
      await readPublicSiteRedirect(s.reader, w.org, w.site, "/s/archive/item/13"),
    ).toBeUndefined();
    // Not another site's, nor another organization's.
    expect(
      await readPublicSiteRedirect(s.reader, w.org, w.otherSite, "/s/archive/item/12"),
    ).toBeUndefined();
    expect(
      await readPublicSiteRedirect(s.reader, newOrganizationId(), w.site, "/s/archive/item/12"),
    ).toBeUndefined();
    // The table itself is closed to the public reader (D-080).
    await expect(s.reader.rows(sql`SELECT from_path FROM public.site_redirects`)).rejects.toThrow(
      /permission denied/,
    );
  });
});
