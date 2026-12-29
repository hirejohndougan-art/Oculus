// The public search's Browse and Research views (S-203, D-268): both list
// the same records; everything that narrows comes after the search, with
// counts of the public index only (never a draft, a withdrawn record or a
// staff-only field's words); chips, "without" counts, "Look in", Exact
// phrase and conditions; the CSV of a page (public fields only, no formula
// can start a cell); the no-results page's suggestion from public words
// only; the remembered view; help notes that work with scripts off; and
// addresses no page of ours makes answer 404. Every record is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId } from "@oculus/core";
import {
  countSearch,
  grantPublicReaderRole,
  openDatabase,
  publicTermCountsForStaff,
  searchShownOnSite,
  sql,
  wordsOfSite,
  writePublicSearchDocuments,
  type Database,
  type PublicSearchDocument,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import {
  actorOf,
  makeAs,
  makeWorld,
  objectDraft,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const INC = "http://rightsstatements.org/vocab/InC/1.0/";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const get = (url: string, accept: string | null = BROWSER, cookie?: string) =>
  app.inject({
    method: "GET",
    url,
    headers: {
      host: "127.0.0.1",
      ...(accept === null ? {} : { accept }),
      ...(cookie === undefined ? {} : { cookie }),
    },
  });

/** The records a page links to, in order, each once (cards and table rows link a record more than once). */
const links = (body: string) => [
  ...new Set([...body.matchAll(/href="\/records\/([0-9a-f-]{36})"/g)].map((m) => m[1])),
];

const ids: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_s203_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-s203-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-s203-files-"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1}`,
      OCULUS_FILES_DIR: filesDir,
    },
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
  });
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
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
  const make = async (title: string, note: string, publish = true) => {
    const id = await makeAs(
      w,
      w.a,
      w.a1,
      objectDraft(title, { rights: { uri: INC }, note, secret: "zebravault staff only" }),
    );
    if (publish) await publishAs(w, w.a, id);
    return id;
  };
  ids.depot = await make("An invented depot photograph", "Taken near the water tower.");
  ids.station = await make("An invented station ledger", "Kept at the depot office.");
  ids.map = await make("An invented Dickinson map", "Drawn for the railway.");
  ids.formula = await make("=HYPERLINK(1) invented", "A cell that must stay text.");
  ids.draft = await make("An invented depot draft", "Never published.", false);
  // The pass's documents, then values a mapping would give (places, collections, years).
  const counted = await publicTermCountsForStaff(w.db, w.a, w.a1, {
    baseUrl: `${PUBLIC}/records/`,
    terms: ["subject"],
  });
  if (!counted.ok) throw new Error(JSON.stringify(counted.issues));
  const docs = new Map<string, PublicSearchDocument>(counted.value.searchDocuments);
  const extra = (id: string | undefined, more: Partial<PublicSearchDocument>) => {
    const doc = docs.get(id ?? "");
    if (doc === undefined) throw new Error("not indexed");
    docs.set(id ?? "", { ...doc, ...more });
  };
  extra(ids.depot, {
    places: ["Dickinson"],
    collections: ["Railway photographs"],
    decades: [1910],
    yearFrom: 1912,
    yearTo: 1912,
    sortIdentifier: "2026.003",
  });
  extra(ids.station, {
    places: ["League City"],
    decades: [1930],
    yearFrom: 1931,
    yearTo: 1931,
    sortIdentifier: "2026.001",
  });
  extra(ids.map, { places: ["Dickinson"], decades: [1950], yearFrom: 1950, yearTo: 1955 });
  await writePublicSearchDocuments(w.db, w.a, w.a1, docs);
}, 180_000);

afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
  rmSync(filesDir, { recursive: true, force: true });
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

describe("the search page's two views (S-203)", () => {
  it("lists the same records in Browse and Research, and nothing unpublished", async () => {
    const browse = await get("/search?q=invented");
    const research = await get("/search?q=invented&view=research");
    expect(browse.statusCode, browse.body).toBe(200);
    expect(research.statusCode, research.body).toBe(200);
    const a = links(browse.body).sort();
    const b = links(research.body).sort();
    expect(a).toEqual(b);
    expect(a).toEqual([ids.depot, ids.station, ids.map, ids.formula].sort());
    expect(browse.body).not.toContain("depot draft");
    expect(research.body).toContain('<table class="research-table">');
    expect(browse.body).toContain('class="home-cards"');
    expect(browse.body).toContain("4 results for “invented”");
    // The view switch is a link each way (through the address that keeps
    // the choice); the current one is marked.
    expect(browse.body).toContain(
      `href="/site/search-view?view=research&amp;return=${encodeURIComponent("/search?q=invented&view=research")}"`,
    );
    expect(research.body).toContain(
      `href="/site/search-view?view=browse&amp;return=${encodeURIComponent("/search?q=invented&view=browse")}"`,
    );
    expect(research.body).toContain('aria-current="page">Research</span>');
  });

  it("works with scripts off: every control is a link or a GET form, and the only script is our own", async () => {
    const r = await get("/search?q=invented%20depot&view=research");
    expect(
      r.body.replace(/<script src="\/site\/search\.js\?v=[0-9a-f]{16}"><\/script>/g, ""),
    ).not.toMatch(/<script/i);
    for (const form of r.body.matchAll(/<form [^>]*>/g)) {
      expect(form[0]).toContain('action="/search" method="get"');
    }
    // The help notes are disclosures, named for screen readers, reachable by keyboard.
    for (const topic of [
      "Browse and Research views",
      "Date",
      "Look in",
      "Exact phrase",
      "Add a condition",
      "Active limits",
      "Sort",
    ]) {
      if (topic === "Active limits") continue; // shown only with a limit (below)
      expect(r.body).toContain(`<summary aria-label="Help: ${topic}"`);
    }
    const limited = await get("/search?q=invented&type=x&view=research");
    expect(limited.body).toContain('<summary aria-label="Help: Active limits"');
  });

  it("remembers the view chosen, in a first-party cookie, and nothing else", async () => {
    const chose = await get(
      `/site/search-view?view=research&return=${encodeURIComponent("/search?q=invented&view=research")}`,
    );
    expect(chose.statusCode).toBe(303);
    expect(chose.headers.location).toBe("/search?q=invented&view=research");
    const set = chose.headers["set-cookie"];
    const cookie = (Array.isArray(set) ? set : [set ?? ""]).find((c) =>
      c.startsWith("__Host-oculus_search_view="),
    );
    expect(cookie).toBeDefined();
    expect(cookie).toContain("__Host-oculus_search_view=research");
    const back = await get("/search?q=invented", BROWSER, "__Host-oculus_search_view=research");
    expect(back.body).toContain('<table class="research-table">');
    // A search page itself sets no cookie.
    expect((await get("/search?q=invented&view=research")).headers["set-cookie"]).toBeUndefined();
    // Never anywhere but a search on this host, and only the two views.
    const away = await get("/site/search-view?view=browse&return=%2F%2Fevil.example%2F");
    expect(away.headers.location).toBe("/search");
    const other = await get("/site/search-view?view=browse&return=%2Fbrowse");
    expect(other.headers.location).toBe("/search");
    expect((await get("/site/search-view?view=table&return=%2Fsearch")).statusCode).toBe(404);
    // A cookie holding anything else is ignored.
    const odd = await get("/search?q=invented", BROWSER, "__Host-oculus_search_view=table");
    expect(odd.body).not.toContain('<table class="research-table">');
  });
});

describe("narrowing after the search (S-203)", () => {
  it("narrows by place, collection and a span of years, each counted", async () => {
    const research = await get("/search?q=invented&view=research");
    expect(research.body).toContain("Dickinson");
    expect(research.body).toMatch(/>Dickinson<\/a\s*>\s*<span class="muted">\(2\)<\/span>/);
    expect(links((await get("/search?q=invented&place=Dickinson")).body).sort()).toEqual(
      [ids.depot, ids.map].sort(),
    );
    expect(links((await get("/search?q=invented&collection=Railway%20photographs")).body)).toEqual([
      ids.depot,
    ]);
    expect(links((await get("/search?q=invented&from=1930&to=1951")).body).sort()).toEqual(
      [ids.station, ids.map].sort(),
    );
    // Sorted by date, oldest first; by identifier.
    expect(links((await get("/search?q=invented&from=1900&sort=date")).body)).toEqual([
      ids.depot,
      ids.station,
      ids.map,
    ]);
    expect(links((await get("/search?q=invented&from=1900&sort=date_desc")).body)).toEqual([
      ids.map,
      ids.station,
      ids.depot,
    ]);
    expect(links((await get("/search?q=invented&from=1900&sort=identifier")).body)).toEqual([
      ids.station,
      ids.depot,
      ids.map,
    ]);
  });

  it("shows each limit as a chip, with 'without' counts in Research only", async () => {
    const r = await get("/search?q=invented&place=Dickinson&from=1900&view=research");
    expect(r.body).toContain("Place: Dickinson");
    expect(r.body).toContain("Dates: from 1900");
    // Without the place: depot, station and map have years from 1900 on.
    expect(r.body).toMatch(/Place: Dickinson<\/span>\s*<span class="muted">without: 3<\/span>/);
    expect(r.body).toMatch(/Dates: from 1900<\/span>\s*<span class="muted">without: 2<\/span>/);
    expect(r.body).toContain('href="/search?q=invented&amp;view=research&amp;from=1900"');
    expect(r.body).toContain("Clear all");
    const browse = await get("/search?q=invented&place=Dickinson&from=1900&view=browse");
    expect(browse.body).toContain("Place: Dickinson");
    expect(browse.body).not.toContain("without:");
  });

  it("looks in titles only, and says what that did, with Undo", async () => {
    // "depot" is in one title and in another record's description.
    expect(links((await get("/search?q=depot")).body).sort()).toEqual(
      [ids.depot, ids.station].sort(),
    );
    const titles = await get("/search?q=depot&in=title&did=in");
    expect(links(titles.body)).toEqual([ids.depot]);
    expect(titles.body).toContain("Titles only: 1 result (was 2 in all fields).");
    expect(titles.body).toContain('<a href="/search?q=depot">Undo</a>');
    expect(links((await get("/search?q=office&in=description")).body)).toEqual([ids.station]);
    expect(links((await get("/search?q=office&in=title")).body)).toEqual([]);
  });

  it("finds an exact phrase, and joins conditions in order", async () => {
    expect(links((await get("/search?q=tower%20water&exact=1")).body)).toEqual([]);
    expect(links((await get("/search?q=water%20tower&exact=1")).body)).toEqual([ids.depot]);
    // (depot OR railway) AND invented, then NOT ledger.
    const or = await get("/search?q=depot&o1=or&c1=railway&did=cond");
    expect(links(or.body).sort()).toEqual([ids.depot, ids.station, ids.map].sort());
    expect(or.body).toContain("Added OR railway: 3 results (was 2).");
    const not = await get("/search?q=depot&o1=or&c1=railway&o2=not&c2=ledger");
    expect(links(not.body).sort()).toEqual([ids.depot, ids.map].sort());
    // A condition's quotes and dashes are only words.
    const plain = await get(`/search?q=depot&o1=and&c1=${encodeURIComponent('"-photograph"')}`);
    expect(links(plain.body)).toEqual([ids.depot]);
  });

  it("counts only public words: a staff-only field and a draft count for nothing", async () => {
    expect(await countSearch(w.db, w.a, w.a1, "zebravault")).toBe(0);
    expect(await countSearch(w.db, w.a, w.a1, "draft")).toBe(0);
    expect(
      await countSearch(w.db, w.a, w.a1, {
        words: "",
        conditions: [{ op: "and", words: "depot" }],
      }),
    ).toBe(2);
    const words = (await wordsOfSite(w.db, w.a, w.a1)).map((x) => x.value);
    expect(words).toContain("depot");
    expect(words).not.toContain("zebravault");
    expect(words).not.toContain("draft");
    expect(
      await searchShownOnSite(w.db, w.a, w.a1, "zebravault", { limit: 10, offset: 0 }),
    ).toEqual([]);
  });
});

describe("the CSV of a results page (S-203)", () => {
  it("holds the page's public fields only, and no cell can start a formula", async () => {
    const r = await get("/search?q=invented&view=research&format=csv", null);
    expect(r.statusCode, r.body).toBe(200);
    // A download, never shown by the browser.
    expect(r.headers["content-type"]).toBe("application/octet-stream");
    expect(r.headers["content-disposition"]).toContain('attachment; filename="search-results.csv"');
    const lines = r.body.trim().split("\r\n");
    expect(lines[0]).toBe('"Title","Type","Date","Place","Identifier","Collection","Address"');
    expect(lines).toHaveLength(5);
    expect(r.body).toContain(`"${PUBLIC}/records/${ids.depot ?? ""}"`);
    expect(r.body).toContain(`"'=HYPERLINK(1) invented"`);
    expect(r.body).not.toMatch(/(^|,)"=/m);
    expect(r.body).not.toContain("zebravault");
    expect(r.body).not.toContain("draft");
    expect((await get("/search?q=invented&format=xml")).statusCode).toBe(404);
    expect((await get("/search?format=csv", null)).statusCode).toBe(404);
  });
});

describe("the no-results page (S-203)", () => {
  it("suggests a spelling from the site's public words, and never a staff-only one", async () => {
    const r = await get("/search?q=depto");
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain("Nothing matches “depto”");
    expect(r.body).toContain("Did you mean ");
    expect(r.body).toMatch(/href="\/search\?q=depot"\s*>depot<\/a/);
    expect(r.body).not.toContain(">0 results<");
    const staff = await get("/search?q=zebravaul");
    expect(staff.body).not.toContain("zebravault");
    expect(staff.body).not.toContain("Did you mean");
    // The site's decades and places to browse instead, with counts.
    expect(r.body).toContain("Browse by decade");
    expect(r.body).toContain('href="/search?decade=1910"');
    expect(r.body).toContain('href="/browse"');
  });

  it("in one-request mode, scans no words for a suggestion, near subjects or decades (S-412)", async () => {
    const once = await buildAdminServer({
      db: w.db,
      publicDb: reader,
      env: {
        NODE_ENV: "development",
        OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
        OCULUS_ADMIN_ORIGIN: ADMIN,
        OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
        OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1}`,
        OCULUS_FILES_DIR: filesDir,
      },
      adminFiles: loadAdminFiles(dir),
      log: () => undefined,
      servingMode: "one-request",
      housekeeping: false,
    });
    try {
      const r = await once.inject({
        method: "GET",
        url: "/search?q=depto",
        headers: { host: "127.0.0.1", accept: "text/html" },
      });
      expect(r.statusCode).toBe(200);
      expect(r.body).toContain("Nothing matches “depto”");
      expect(r.body).not.toContain("Did you mean");
      expect(r.body).not.toContain("Browse by decade");
      expect(r.body).toContain('href="/browse"');
    } finally {
      await once.close();
    }
  });

  it("counts nothing where nothing readable is shown: a record withdrawn since the last pass", async () => {
    const id = await makeAs(
      w,
      w.a,
      w.a1,
      objectDraft("An invented quillwort letter", { rights: { uri: INC }, note: "x", secret: "y" }),
    );
    await publishAs(w, w.a, id);
    const counted = await publicTermCountsForStaff(w.db, w.a, w.a1, {
      baseUrl: `${PUBLIC}/records/`,
      terms: ["subject"],
    });
    if (!counted.ok) throw new Error("not counted");
    await writePublicSearchDocuments(w.db, w.a, w.a1, counted.value.searchDocuments);
    ok(
      await w.service.withdraw({ organizationId: w.a, actor: actorOf(w.root) }, id as never, {
        expectedVersion: 2,
      }),
    );
    const r = await get("/search?q=quillwort&in=title&did=in&view=research");
    expect(r.statusCode).toBe(200);
    expect(links(r.body)).toEqual([]);
    expect(r.body).toContain("Nothing matches “quillwort”");
    expect(r.body).not.toContain("1 result");
    expect(r.body).not.toContain("without:");
    expect(r.body).not.toContain('class="date-bars"');
    expect(r.body).not.toContain("quillwort letter");
  });

  it("treats an exact phrase of nothing but quotes as no search", async () => {
    const r = await get(`/search?q=${encodeURIComponent('" "')}&exact=1`);
    expect(r.statusCode).toBe(200);
    expect(links(r.body)).toEqual([]);
  });

  it("answers years a visitor mistyped with the search, never a page not found (S-1581)", async () => {
    const turned = await get("/search?q=invented&from=1951&to=1930");
    expect(turned.statusCode).toBe(200);
    expect(links(turned.body).sort()).toEqual(
      links((await get("/search?q=invented&from=1930&to=1951")).body).sort(),
    );
    const odd = await get("/search?q=invented&from=10000&to=1950s");
    expect(odd.statusCode).toBe(200);
    expect(odd.body).toContain("Left out: “10000”, “1950s”.");
    expect(links(odd.body).sort()).toEqual(links((await get("/search?q=invented")).body).sort());
  });

  it("answers what no page of ours makes with 404", async () => {
    for (const bad of [
      "q=a&view=table",
      "q=a&in=secret",
      "q=a&o1=xor&c1=b",
      "q=a&c5=b",
      "q=a&from=1950&from=1960",
      "q=a&from=%01",
      "q=a&sort=random",
      "q=a&exact=yes",
      "q=a&image=2",
      "q=a&did=all",
      "q=a&place=a&place=b",
      "q=a&page=52",
      "q=a&c1=%01",
    ]) {
      expect((await get(`/search?${bad}`)).statusCode, bad).toBe(404);
    }
  });
});
