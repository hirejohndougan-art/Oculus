// Embed pages (T-167, D-493): a site's search, a set, its newest records
// and a single item, shown in a frame on another website. Off until the
// site's managers list the website (404 before), framed only by the site
// and those websites (`frame-ancestors`), no script, links leaving the
// frame for the site's own pages, and every card a record the public reader
// answers for now. The attacks: a site that lists no website, another
// organization's record, a draft, a record withdrawn while its list is
// kept, malformed addresses, and a stored list holding something that isn't
// an https origin. Every record and website is invented.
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
  writeOaiStamps,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { embedDescription, embedOrigins, embedSearchOf } from "./public-embed.js";
import { publicPages } from "./public-pages.js";
import { checkPublicSites } from "./public-sites.js";
import { buildServer } from "./server.js";
import { actorOf, makeObject, makeWorld, ok, publishAs, type World } from "./staff-api.fixtures.js";

const PUBLIC1 = "http://127.0.0.1";
const PUBLIC2 = "http://[::1]";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const HOST_SITE = "https://wp.example.org";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let time = 1_000_000;
let searchVersion = 0;
const ids = { chart: "", bell: "", table: "", draft: "" };

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const as = (organizationId: OrganizationId) => ({ organizationId, actor: actorOf(w.root) });

async function index(org: OrganizationId, site: SiteId, origin: string): Promise<void> {
  const counted = await publicTermCountsForStaff(w.db, org, site, {
    baseUrl: `${origin}/records/`,
    terms: ["subject"],
  });
  if (!counted.ok) throw new Error(JSON.stringify(counted.issues));
  await writePublicSearchDocuments(w.db, org, site, counted.value.searchDocuments);
}

const get = (path: string, host = "127.0.0.1") =>
  app.inject({ method: "GET", url: path, headers: { host, accept: BROWSER } });

/** Saves the site's embed list and lets the kept reads (a minute) run out. */
async function letEmbed(origins: readonly string[]): Promise<void> {
  const saved = ok(
    await w.service.saveSiteSearch(
      as(w.a),
      w.a1,
      { indexing: "allow", description: "", embedOrigins: origins },
      { expectedVersion: searchVersion },
    ),
  );
  searchVersion = saved.version;
  time += 61_000;
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t167_reader_${newSiteId().slice(0, 8)}`;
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
        {
          entries: [
            { field: "rights", term: "rights" },
            { field: "note", term: "description" },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
  }
  const publish = async (
    org: OrganizationId,
    site: SiteId,
    key: keyof typeof ids,
    title: string,
  ) => {
    const made = await makeObject(w, org, site, title);
    await publishAs(w, org, made.id);
    ids[key] = made.id;
  };
  await publish(w.a, w.a1, "chart", "An invented <tide> chart");
  await publish(w.a, w.a1, "bell", "An invented harbour bell");
  await publish(w.b, w.b1, "table", "An invented tide table");
  ids.draft = (await makeObject(w, w.a, w.a1, "An invented tide log")).id;
  await index(w.a, w.a1, PUBLIC1);
  await index(w.b, w.b1, PUBLIC2);
  // The pass's stamps the browse lists (S-041), the draft's included: the
  // embed pages must read each listed record again and leave it out.
  const stamp = (n: number) => n.toString(16).padStart(64, "0");
  await writeOaiStamps(
    w.db,
    w.a,
    w.a1,
    new Map([
      [ids.chart, stamp(1)],
      [ids.bell, stamp(2)],
      [ids.draft, stamp(3)],
    ]),
  );
  await writeOaiStamps(w.db, w.b, w.b1, new Map([[ids.table, stamp(4)]]));
  const sites = await checkPublicSites(w.db, reader, [
    { origin: PUBLIC1, siteId: w.a1 },
    { origin: PUBLIC2, siteId: w.b1 },
  ]);
  const pages = publicPages({ db: reader, listDb: w.db, sites, clock: () => time });
  app = await buildServer({
    env: { OCULUS_ORIGINS: `${PUBLIC1},${PUBLIC2}` },
    logger: false,
    routes: pages.routes,
    notFoundPage: pages.notFoundPage,
  });
}, 120_000);

afterAll(async () => {
  await app.close();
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

describe("embed pages (T-167)", () => {
  it("answer 404 everywhere until the site lists a website", async () => {
    for (const path of ["/embed/search?q=tide", "/embed/browse", `/embed/records/${ids.chart}`]) {
      expect((await get(path)).statusCode, path).toBe(404);
    }
  });

  it("are framed only by the site and the websites it lists, and run no script", async () => {
    await letEmbed([HOST_SITE, "https://www.example.org/"]);
    const page = await get("/embed/browse");
    expect(page.statusCode).toBe(200);
    expect(page.headers["content-security-policy"]).toContain(
      `frame-ancestors 'self' ${HOST_SITE} https://www.example.org;`,
    );
    expect(page.headers["content-security-policy"]).not.toContain("script-src");
    expect(page.headers["cache-control"]).toBe("no-store");
    expect(page.body).not.toContain("<script");
    expect(page.body).toContain('<body class="embed">');
    expect(page.body).toContain('<meta name="robots" content="noindex" />');
    expect(page.body).toContain("An invented &lt;tide&gt; chart");
    expect(page.body).toContain(
      `<a href="${PUBLIC1}/records/${ids.chart}" target="_blank" rel="noopener">`,
    );
    expect(page.body).toContain("Links open on its own site in a new tab.");
    // Another organization's record and a draft are never listed.
    expect(page.body).not.toContain("An invented tide table");
    expect(page.body).not.toContain("An invented tide log");
    // The site's own pages still can't be framed by anyone.
    const own = await get("/browse");
    expect(own.statusCode).toBe(200);
    expect(own.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  });

  it("search the site's records, keep a set's choice in the form, and refuse malformed addresses", async () => {
    const box = await get("/embed/search");
    expect(box.statusCode).toBe(200);
    expect(box.body).toContain('action="/embed/search"');
    expect(box.body).toContain("Type a word or a name to search.");
    const found = await get("/embed/search?q=bell");
    expect(found.statusCode).toBe(200);
    expect(found.body).toContain("An invented harbour bell");
    expect(found.body).not.toContain("An invented &lt;tide&gt; chart");
    const set = await get("/embed/search?collection=Invented%20harbour%20papers");
    expect(set.statusCode).toBe(200);
    expect(set.body).toContain(
      '<input type="hidden" name="collection" value="Invented harbour papers" />',
    );
    expect(set.body).toContain("Nothing found.");
    for (const bad of [
      "/embed/search?page=0",
      "/embed/search?q=bell&page=51",
      `/embed/search?q=${"x".repeat(201)}`,
      "/embed/search?q=a%01b",
      "/embed/search?q=a&q=b",
      "/embed/browse?page=x",
      "/embed/records/not-an-id",
    ]) {
      expect((await get(bad)).statusCode, bad).toBe(404);
    }
  });

  it("show one item with the start of its description, and nothing that isn't public here", async () => {
    const item = await get(`/embed/records/${ids.bell}`);
    expect(item.statusCode).toBe(200);
    expect(item.body).toContain("<h1>An invented harbour bell</h1>");
    expect(item.body).toContain("<p>Tin.</p>");
    expect(item.body).not.toContain("Back room.");
    expect(item.body).toContain(`href="${PUBLIC1}/records/${ids.bell}" target="_blank"`);
    expect(item.headers["content-security-policy"]).toContain(
      `frame-ancestors 'self' ${HOST_SITE}`,
    );
    expect((await get(`/embed/records/${ids.draft}`)).statusCode).toBe(404);
    expect((await get(`/embed/records/${ids.table}`)).statusCode).toBe(404);
    // The other site lists no website: its embed pages stay off.
    expect((await get(`/embed/records/${ids.table}`, "[::1]")).statusCode).toBe(404);
  });

  it("leave out at once a record withdrawn while its list is kept", async () => {
    expect((await get("/embed/browse")).body).toContain("An invented harbour bell");
    ok(await w.service.withdraw(as(w.a), ids.bell as never, { expectedVersion: 2 }));
    const after = await get("/embed/browse");
    expect(after.statusCode).toBe(200);
    expect(after.body).not.toContain("An invented harbour bell");
    expect((await get(`/embed/records/${ids.bell}`)).statusCode).toBe(404);
  });

  it("turn off again when the site empties its list", async () => {
    await letEmbed([]);
    expect((await get("/embed/browse")).statusCode).toBe(404);
  });
});

describe("the embed module's checks (T-167)", () => {
  it("keeps only https origins from a stored list, each once", () => {
    expect(
      embedOrigins([
        "https://a.example.org",
        "https://A.example.org/",
        "http://b.example.org",
        "https://c.example.org; script-src *",
        "*",
        42,
      ]),
    ).toEqual(["https://a.example.org"]);
    expect(embedOrigins("https://a.example.org")).toEqual([]);
    expect(embedOrigins(null)).toEqual([]);
  });

  it("reads a search and its set, and refuses what no page makes", () => {
    expect(embedSearchOf({ q: "  bell ", page: "2" })).toEqual({ q: "bell", page: 2 });
    expect(embedSearchOf({ type: "Photograph" })).toEqual({ q: "", type: "Photograph", page: 1 });
    expect(embedSearchOf({ q: ["a", "b"] })).toBeUndefined();
    expect(embedSearchOf({ page: "007" })).toBeUndefined();
  });

  it("cuts a long description at a word", () => {
    const long = `${"word ".repeat(120)}end`;
    const cut = embedDescription(long);
    expect(cut.endsWith("word…")).toBe(true);
    expect(Array.from(cut).length).toBeLessThanOrEqual(401);
    expect(embedDescription("  Short\n text. ")).toBe("Short text.");
  });
});
