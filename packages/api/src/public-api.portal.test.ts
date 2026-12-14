// A shared portal across organizations (T-161, D-489): the install's portal
// site answers `GET /portal.json` with the published records of the sites
// organizations put in it, each read through the public reader for its own
// site, linking to that site and naming its organization and site. The
// attacks: a site not put in the portal, a record withdrawn since the index
// was built, another host asking, a person who isn't a system manager, and
// malformed queries. Every record and organization is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId, type OrganizationId, type SiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  publicTermCountsForStaff,
  sql,
  writePublicSearchDocuments,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { publicApiRoutes } from "./public-api.js";
import { publicPages } from "./public-pages.js";
import { checkPublicSites } from "./public-sites.js";
import { buildServer } from "./server.js";
import { actorOf, makeObject, makeWorld, ok, publishAs, type World } from "./staff-api.fixtures.js";

const PUBLIC1 = "http://127.0.0.1";
const PUBLIC2 = "http://[::1]";
const PORTAL = "http://127.0.0.1:8003";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let pagesApp: FastifyInstance;
const ids: Record<string, string> = {};

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const as = (organizationId: OrganizationId, actor = w.root) => ({
  organizationId,
  actor: actorOf(actor),
});

async function index(org: OrganizationId, site: SiteId, origin: string): Promise<void> {
  const counted = await publicTermCountsForStaff(w.db, org, site, {
    baseUrl: `${origin}/records/`,
    terms: ["subject"],
  });
  if (!counted.ok) throw new Error(JSON.stringify(counted.issues));
  await writePublicSearchDocuments(w.db, org, site, counted.value.searchDocuments);
}

interface PortalReply {
  q: string;
  page: number;
  more: boolean;
  results: { id: string; title: string; url: string; organization: string; site: string }[];
}

const portal = (query: string, host = "127.0.0.1:8003") =>
  app.inject({ method: "GET", url: `/portal.json${query}`, headers: { host } });

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t161_reader_${newSiteId().slice(0, 8)}`;
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", readerRole));
  } finally {
    await server.close();
  }
  await w.db.transaction((q) => grantPublicReaderRole(q, readerRole));
  const url = new URL(w.testDb.url);
  url.username = readerRole;
  reader = openDatabase(url.toString(), { max: 2 });
  for (const org of [w.a, w.b]) {
    ok(
      await w.service.saveDublinCoreMapping(
        as(org),
        "t-object",
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
  }
  const publish = async (org: OrganizationId, site: SiteId, key: string, title: string) => {
    const made = await makeObject(w, org, site, title);
    await publishAs(w, org, made.id);
    ids[key] = made.id;
  };
  await publish(w.a, w.a1, "chart", "An invented tide chart");
  await publish(w.b, w.b1, "table", "An invented tide table");
  // The portal site's own record: the portal site isn't in the portal.
  await publish(w.a, w.a2, "gauge", "An invented tide gauge");
  ids.log = (await makeObject(w, w.b, w.b1, "An invented tide log")).id;
  await index(w.a, w.a1, PUBLIC1);
  await index(w.b, w.b1, PUBLIC2);
  await index(w.a, w.a2, PORTAL);
  const sites = await checkPublicSites(w.db, reader, [
    { origin: PUBLIC1, siteId: w.a1 },
    { origin: PUBLIC2, siteId: w.b1 },
    { origin: PORTAL, siteId: w.a2 },
  ]);
  app = await buildServer({
    env: { OCULUS_ORIGINS: `${PUBLIC1},${PUBLIC2},${PORTAL}` },
    logger: false,
    routes: publicApiRoutes({ db: reader, staffDb: w.db, sites, portalSiteId: w.a2 }),
  });
  const pages = publicPages({ db: reader, listDb: w.db, sites, portalSiteId: w.a2 });
  pagesApp = await buildServer({
    env: { OCULUS_ORIGINS: `${PUBLIC1},${PUBLIC2},${PORTAL}` },
    logger: false,
    routes: pages.routes,
    notFoundPage: pages.notFoundPage,
  });
}, 120_000);

afterAll(async () => {
  await app.close();
  await pagesApp.close();
  await reader.close();
  await w.db.close();
  await w.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", readerRole));
  } finally {
    await server.close();
  }
});

describe("the install's portal (T-161)", () => {
  it("lists nothing until an organization puts a site in it", async () => {
    const reply = await portal("?q=tide");
    expect(reply.statusCode).toBe(200);
    expect(reply.json<PortalReply>().results).toEqual([]);
  });

  it("only a system manager puts a site in, and only once confirmed", async () => {
    const refused = await w.service.setPortalSite(as(w.a), w.a1, { inPortal: true });
    expect(refused.ok ? [] : refused.issues.map((i) => i.code)).toEqual(["confirmation_required"]);
    const cataloger = await w.service.setPortalSite(as(w.a, w.cataloger), w.a1, {
      inPortal: true,
      confirm: true,
    });
    expect(cataloger.ok ? [] : cataloger.issues.map((i) => i.code)).toEqual(["not_permitted"]);
    // Another organization's site answers as a missing one.
    const foreign = await w.service.setPortalSite(as(w.a), w.b1, { inPortal: true, confirm: true });
    expect(foreign.ok ? [] : foreign.issues.map((i) => i.code)).toEqual(["unknown_site"]);
    const joined = ok(
      await w.service.setPortalSite(as(w.a), w.a1, { inPortal: true, confirm: true }),
    );
    expect(joined.find((s) => s.siteId === w.a1)?.inPortal).toBe(true);
    ok(await w.service.setPortalSite(as(w.b), w.b1, { inPortal: true, confirm: true }));
  });

  it("finds the members' published records, read for their own sites, linking there", async () => {
    const reply = await portal("?q=tide");
    expect(reply.statusCode).toBe(200);
    const body = reply.json<PortalReply>();
    const byId = new Map(body.results.map((r) => [r.id, r]));
    expect([...byId.keys()].sort()).toEqual([ids.chart, ids.table].sort());
    expect(byId.get(ids.chart ?? "")).toEqual({
      id: ids.chart,
      title: "An invented tide chart",
      url: `${PUBLIC1}/records/${ids.chart ?? ""}`,
      organization: "Invented Archive",
      site: "Invented archive site",
    });
    expect(byId.get(ids.table ?? "")).toMatchObject({
      url: `${PUBLIC2}/records/${ids.table ?? ""}`,
      organization: "Invented Library",
      site: "Invented library site",
    });
    // Never a staff-only value, the draft or the portal site's own record.
    expect(reply.body).not.toContain("Back room");
    expect(reply.body).not.toContain("tide log");
    expect(reply.body).not.toContain("tide gauge");
    // Nothing typed: listed by title.
    const all = (await portal("")).json<PortalReply>();
    expect(all.results.map((r) => r.title)).toEqual([
      "An invented tide chart",
      "An invented tide table",
    ]);
  });

  it("draws the portal's page on the portal's host: a search box and results linking to their own sites (T-161b)", async () => {
    const page = (query: string, host = "127.0.0.1:8003") =>
      pagesApp.inject({
        method: "GET",
        url: `/portal${query}`,
        headers: { host, accept: "text/html" },
      });
    const reply = await page("?q=tide");
    expect(reply.statusCode).toBe(200);
    expect(reply.body).toContain("Search every collection");
    expect(reply.body).toContain(`href="${PUBLIC1}/records/${ids.chart ?? ""}"`);
    expect(reply.body).toContain(`href="${PUBLIC2}/records/${ids.table ?? ""}"`);
    expect(reply.body).toContain("Invented library site, Invented Library");
    expect(reply.body).toContain('value="tide"');
    expect(reply.body).not.toContain("tide gauge");
    // Words typed are drawn as text, never as markup.
    const typed = await page("?q=%3Cscript%3Ealert(1)%3C%2Fscript%3E");
    expect(typed.statusCode).toBe(200);
    expect(typed.body).not.toContain("<script>alert(1)");
    expect(typed.body).toContain("Nothing found.");
    // Not on a member's own host, and not for a non-page request.
    expect((await page("?q=tide", "127.0.0.1")).statusCode).toBe(404);
    expect(
      (
        await pagesApp.inject({
          method: "GET",
          url: "/portal?q=tide",
          headers: { host: "127.0.0.1:8003", accept: "application/json" },
        })
      ).statusCode,
    ).toBe(404);
  });

  it("leaves out a record withdrawn since the index was built, and a site taken out", async () => {
    ok(await w.service.withdraw(as(w.a), ids.chart as never, { expectedVersion: 2 }));
    expect((await portal("?q=tide")).json<PortalReply>().results.map((r) => r.id)).toEqual([
      ids.table,
    ]);
    ok(await w.service.setPortalSite(as(w.b), w.b1, { inPortal: false }));
    expect((await portal("?q=tide")).json<PortalReply>().results).toEqual([]);
  });

  it("answers on the portal's host only, and refuses malformed queries as an unknown path", async () => {
    expect((await portal("?q=tide", "127.0.0.1")).statusCode).toBe(404);
    expect((await portal("?q=tide", "[::1]")).statusCode).toBe(404);
    expect((await portal("?q=%01tide")).statusCode).toBe(404);
    expect((await portal("?q=tide&page=0")).statusCode).toBe(404);
    expect((await portal(`?q=${"a".repeat(201)}`)).statusCode).toBe(404);
    expect((await portal("?q=tide&page=999")).statusCode).toBe(404);
  });
});
