// The search page on a public host (T-080d2, D-153): the public search
// index holds the words of each shown record's public output only (never a
// staff-only field, never a draft), filled from the background pass's
// snapshot; every hit is read again through the public reader, so a record
// withdrawn since the last pass is left out; what the visitor typed comes
// back escaped; paging by page number, capped; a page only (JSON requests and
// the admin's host get the unknown path's 404). Every record here is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  sql,
  type Database,
  facetsOfSearch,
  facetChoices,
  facetsOfSite,
  decadesOfSite,
  publicSearchDocument,
  publicTermCountsForStaff,
  searchShownOnSite,
  type Queryable,
  writePublicSearchDocuments,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import {
  actorOf,
  makeAs,
  makeObject,
  makeWorld,
  objectDraft,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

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

const get = (url: string, accept?: string, host = "127.0.0.1") =>
  app.inject({
    method: "GET",
    url,
    headers: { host, ...(accept === undefined ? {} : { accept }) },
  });

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t080d2_reader_${newSiteId().slice(0, 8)}`;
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
  // The site's name, with characters that must be escaped.
  await w.db.execute(sql`UPDATE public.sites SET name = 'Invented <Harbour> & Society'
    WHERE id = ${w.a1}::uuid`);
  dir = mkdtempSync(join(tmpdir(), "oculus-t080d2-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t080d2-files-"));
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
}, 120_000);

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

describe("the search page (T-080d2)", () => {
  const ids: Record<string, string> = {};
  const index = async () => {
    const counted = await publicTermCountsForStaff(w.db, w.a, w.a1, {
      baseUrl: `${PUBLIC}/records/`,
      terms: ["subject"],
    });
    if (!counted.ok) throw new Error(JSON.stringify(counted.issues));
    await writePublicSearchDocuments(w.db, w.a, w.a1, counted.value.searchDocuments);
    return counted.value.searchDocuments;
  };
  const links = (body: string) => [...body.matchAll(/href="\/records\/([^"]+)"/g)].map((m) => m[1]);

  beforeAll(async () => {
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
    const draft = (title: string, note: string, secret: string) =>
      objectDraft(title, {
        rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
        note,
        secret,
      });
    ids.shown = await makeAs(
      w,
      w.a,
      w.a1,
      draft("An invented brass <b>bold</b> lantern", "Found by the harbour wall.", "quokkavault"),
    );
    await publishAs(w, w.a, ids.shown);
    ids.draft = await makeAs(w, w.a, w.a1, draft("An invented brass draft", "Unseen.", "x"));
    ids.withdrawn = await makeAs(w, w.a, w.a1, draft("An invented brass chair", "Oak.", "x"));
    await publishAs(w, w.a, ids.withdrawn);
    await index();
    // Withdrawn after the pass indexed it: the page must not list it.
    ok(
      await w.service.withdraw(
        { organizationId: w.a, actor: actorOf(w.root) },
        ids.withdrawn as never,
        { expectedVersion: 2 },
      ),
    );
  }, 120_000);

  it("finds the records the site shows by their public words, and nothing else", async () => {
    const r = await get("/search?q=brass", BROWSER);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(links(r.body)).toEqual([ids.shown]);
    expect(r.body).toContain("An invented brass &lt;b&gt;bold&lt;/b&gt; lantern");
    expect(r.body).not.toContain("<b>bold</b>");
    expect(r.body).not.toContain("brass draft");
    expect(r.body).not.toContain("brass chair");
    // Only the advanced search's own script (S-196); the page works without it.
    expect(
      r.body.replace(/<script src="\/site\/search\.js\?v=[0-9a-f]{16}"><\/script>/g, ""),
    ).not.toMatch(/<script/i);
    expect(r.body).not.toContain('rel="next"');
    // A public field's words (the note, shown as the description) are found.
    expect(links((await get("/search?q=HARBOUR", BROWSER)).body)).toEqual([ids.shown]);
    // A staff-only field's words are not even in the index.
    const secret = await get("/search?q=quokkavault", BROWSER);
    expect(secret.statusCode).toBe(200);
    expect(links(secret.body)).toEqual([]);
    // S-203: never "0 results" alone; the no-results page offers ways on.
    expect(secret.body).toContain("Nothing matches “quokkavault”");
    expect(secret.body).toContain('href="/browse"');
    expect(
      await searchShownOnSite(w.db, w.a, w.a1, "quokkavault", { limit: 10, offset: 0 }),
    ).toEqual([]);
    // The draft never got a row; the withdrawn one is there until the next pass.
    const rows = await w.db.rows<{ id: string }>(sql`
      SELECT record_id::text AS id FROM public.public_search_documents
      WHERE site_id = ${w.a1}::uuid ORDER BY record_id`);
    expect(rows.map((x) => x.id)).not.toContain(ids.draft);
    expect(rows.map((x) => x.id)).toContain(ids.withdrawn);
  });

  it("drops a record no longer shown at the next pass", async () => {
    await index();
    const rows = await w.db.rows<{ id: string }>(sql`
      SELECT record_id::text AS id FROM public.public_search_documents
      WHERE site_id = ${w.a1}::uuid`);
    expect(rows.map((x) => x.id)).not.toContain(ids.withdrawn);
    expect(rows.map((x) => x.id)).toContain(ids.shown);
  });

  it("finds a name with or without its accents, whichever way it was written (S-1433)", async () => {
    const made: string[] = [];
    for (const [title, note] of [
      ["José Menárd at the Café Zoë", "An invented smile."],
      ["Jose Menard at the wharf", "An invented frown."],
    ] as const) {
      const id = await makeAs(
        w,
        w.a,
        w.a1,
        objectDraft(title, {
          rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
          note,
        }),
      );
      await publishAs(w, w.a, id);
      made.push(id);
    }
    await index();
    const found = async (address: string) =>
      links((await get(`/search?${address}`, BROWSER)).body).sort();
    const both = [...made].sort();
    for (const q of ["jose menard", "José Menárd", "JOSÉ"]) {
      expect(await found(`q=${encodeURIComponent(q)}`), q).toEqual(both);
    }
    expect(await found("q=jose+menard&exact=1&in=title")).toEqual(both);
    expect(await found("q=cafe+zoe")).toEqual([made[0]]);
    expect(await found("q=menard&c1=caf%C3%A9&o1=not")).toEqual([made[1]]);
    for (const id of made) {
      ok(
        await w.service.withdraw({ organizationId: w.a, actor: actorOf(w.root) }, id as never, {
          expectedVersion: 2,
        }),
      );
    }
    await index();
  });

  it("gives back what was typed only escaped, and needs no script", async () => {
    const r = await get(`/search?q=${encodeURIComponent('"><script>x</script>')}`, BROWSER);
    expect(r.statusCode).toBe(200);
    // Only the advanced search's own script (S-196); the page works without it.
    expect(
      r.body.replace(/<script src="\/site\/search\.js\?v=[0-9a-f]{16}"><\/script>/g, ""),
    ).not.toMatch(/<script/i);
    expect(r.body).toContain("&quot;&gt;&lt;script&gt;");
    const form = await get("/search", BROWSER);
    expect(form.statusCode).toBe(200);
    expect(form.body).toContain(
      '<form class="site-search" action="/search" method="get" role="search">',
    );
    expect(form.body).not.toContain("Results for");
    const long = await get(`/search?q=${"a".repeat(201)}`, BROWSER);
    expect(long.statusCode).toBe(200);
    expect(long.body).toContain("That search is too long.");
  });

  it("still answers an S-193 advanced search's address, from the same index", async () => {
    // The whole advanced search is on the page (John, 2026-12-26, S-2103): open
    // before a search, shut over its results, and its script asked for once.
    const panel = (body: string) => /<details\s+id="advanced-search"[^>]*>/.exec(body)?.[0];
    const form = await get("/search", BROWSER);
    expect(panel(form.body)).toMatch(/\sopen\s*>/);
    for (const name of ["all", "phrase", "any", "none", "type", "subject", "decade"]) {
      expect(form.body).toContain(`id="adv-${name}"`);
    }
    expect(form.body.match(/<script src="\/site\/search\.js/g)).toHaveLength(1);
    const found = await get("/search?q=brass", BROWSER);
    expect(panel(found.body)).toBeDefined();
    expect(panel(found.body)).not.toMatch(/\sopen\s*>/);
    // All of these words, an exact phrase, any of, none of.
    expect(links((await get("/search?all=brass+lantern", BROWSER)).body)).toEqual([ids.shown]);
    expect(links((await get("/search?phrase=brass", BROWSER)).body)).toEqual([ids.shown]);
    expect(links((await get("/search?any=quokka+brass", BROWSER)).body)).toEqual([ids.shown]);
    expect(links((await get("/search?all=brass&none=lantern", BROWSER)).body)).toEqual([]);
    // Typed back only escaped, as the box's words.
    const typed = await get(`/search?all=${encodeURIComponent('"><script>x</script>')}`, BROWSER);
    expect(typed.statusCode).toBe(200);
    expect(typed.body).not.toContain("<script>x");
    expect((await get("/search?all=a&all=b", BROWSER)).statusCode).toBe(404);
    expect((await get("/search?none=%01", BROWSER)).statusCode).toBe(404);
  });

  it("pages twenty at a time, by page number", async () => {
    for (let i = 0; i < 21; i++) {
      const id = (await makeObject(w, w.a, w.a1, `An invented widget ${String(i)}`)).id;
      await publishAs(w, w.a, id);
    }
    await index();
    const first = await get("/search?q=widget", BROWSER);
    expect(first.statusCode).toBe(200);
    // Numbered pages (S-203): the count is known, so page 2 of 2.
    expect(first.body).toContain("21 results for “widget”");
    expect(first.body).toContain('href="/search?q=widget&amp;page=2" rel="next"');
    const second = await get("/search?q=widget&page=2", BROWSER);
    expect(second.statusCode).toBe(200);
    expect(second.body).toContain('href="/search?q=widget" rel="prev"');
    expect(second.body).not.toContain('rel="next"');
    const one = links(first.body);
    const two = links(second.body);
    expect(one).toHaveLength(20);
    expect(two).toHaveLength(1);
    expect(two.some((id) => one.includes(id))).toBe(false);
  }, 120_000);

  it("narrows by facets from public values only, and counts them on the first page", async () => {
    // The pass's own documents: every record's public type.
    const docs = new Map(await index());
    // The Research view's sidebar (S-203 part 2); Browse has quick chips.
    const first = await get("/search?q=invented&view=research", BROWSER);
    expect(first.statusCode, first.body).toBe(200);
    expect(first.body).toContain("Narrow the results");
    expect(first.body).toContain(
      `href="/search?q=invented&amp;view=research&amp;type=${encodeURIComponent("http://purl.org/dc/dcmitype/PhysicalObject")}"`,
    );
    expect(first.body).toContain("Physical Object");
    // Facet values a later pass gives one shown record (as if mapped).
    const shown = docs.get(ids.shown ?? "");
    if (shown === undefined) throw new Error("the shown record wasn't indexed");
    docs.set(ids.shown ?? "", {
      ...shown,
      subjects: ["Lanterns & <lamps>"],
      decades: [1950],
    });
    await writePublicSearchDocuments(w.db, w.a, w.a1, docs);
    const bySubject = await get(
      `/search?subject=${encodeURIComponent("Lanterns & <lamps>")}`,
      BROWSER,
    );
    expect(bySubject.statusCode, bySubject.body).toBe(200);
    expect(links(bySubject.body)).toEqual([ids.shown]);
    expect(bySubject.body).toContain("Subject: Lanterns &amp; &lt;lamps&gt;");
    expect(bySubject.body).toContain(
      '<a href="/search" aria-label="Remove Subject: Lanterns &amp; &lt;lamps&gt;"',
    );
    expect(bySubject.body).toContain('<input type="hidden" name="subject"');
    expect(bySubject.body).not.toContain("<lamps>");
    expect(links((await get("/search?q=brass&decade=1950", BROWSER)).body)).toEqual([ids.shown]);
    expect(links((await get("/search?q=brass&decade=1960", BROWSER)).body)).toEqual([]);
    expect(links((await get("/search?q=widget&decade=1950", BROWSER)).body)).toEqual([]);
    const facets = await facetsOfSearch(w.db, w.a, w.a1, "brass");
    expect(facets.subjects).toEqual([{ value: "Lanterns & <lamps>", count: 1 }]);
    expect(facets.decades).toEqual([{ value: "1950", count: 1 }]);
    // The withdrawn record went at the last pass: its type isn't counted.
    expect(facets.types).toEqual([
      { value: "http://purl.org/dc/dcmitype/PhysicalObject", count: 1 },
    ]);
    // The whole site's facets, nothing typed (T-085b): the same public values.
    const site = await facetsOfSite(w.db, w.a, w.a1);
    expect(site.subjects).toEqual([{ value: "Lanterns & <lamps>", count: 1 }]);
    expect(site.decades).toEqual([{ value: "1950", count: 1 }]);
    expect(site.types.map((t) => t.value)).toContain("http://purl.org/dc/dcmitype/PhysicalObject");
    // The decade bar's counts (T-086a): every decade, earliest first.
    expect(await decadesOfSite(w.db, w.a, w.a1)).toEqual([{ value: "1950", count: 1 }]);
    expect(await decadesOfSite(w.db, w.a, w.a2)).toEqual([]);
    await expect(decadesOfSite(w.db, w.a, "not-a-site")).rejects.toThrow(TypeError);
    // The advanced search's type-ahead (S-196): typed in any case, matched.
    const lower = await get(`/search?subject=${encodeURIComponent("lanterns & <LAMPS>")}`, BROWSER);
    expect(links(lower.body)).toEqual([ids.shown]);
    expect(lower.body).toContain("Subject: Lanterns &amp; &lt;lamps&gt;");
    // A subject the site doesn't have is searched for as words.
    expect(links((await get("/search?subject=brass", BROWSER)).body)).toEqual([ids.shown]);
    const choices = await get("/search/choices?facet=subjects&q=lant", "application/json");
    expect(choices.statusCode, choices.body).toBe(200);
    expect(JSON.parse(choices.body)).toEqual({
      choices: [{ value: "Lanterns & <lamps>", label: "Lanterns & <lamps>" }],
    });
    const none = await get("/search/choices?facet=subjects&q=quokka", "application/json");
    expect(JSON.parse(none.body)).toEqual({ choices: [] });
    const decadeChoices = await get("/search/choices?facet=decades", "application/json");
    expect(JSON.parse(decadeChoices.body)).toEqual({
      choices: [{ value: "1950", label: "1950s" }],
    });
    // In the language of the page the list is on (S-466).
    const inSpanish = await get("/search/choices?facet=decades&lang=es", "application/json");
    expect(JSON.parse(inSpanish.body)).toEqual({
      choices: [{ value: "1950", label: "Años 1950" }],
    });
    for (const bad of ["facet=places", "facet=subjects&q=a%00", "facet=subjects&q=a&q=b"]) {
      expect((await get(`/search/choices?${bad}`, "application/json")).statusCode).toBe(404);
    }
    expect(await facetChoices(w.db, w.a, w.a2, "subjects", "")).toEqual([]);
    await expect(facetChoices(w.db, w.a, w.a1, "subjects", "", { limit: 0 })).rejects.toThrow(
      TypeError,
    );
    // Another site's are its own (none here).
    expect(await facetsOfSite(w.db, w.a, w.a2)).toEqual({
      types: [],
      subjects: [],
      decades: [],
      places: [],
      collections: [],
      images: 0,
    });
    await expect(facetsOfSite(w.db, w.a, "not-a-site")).rejects.toThrow(TypeError);
    await expect(facetsOfSite(w.db, w.a, w.a1, { timeLimitMs: 0 })).rejects.toThrow(TypeError);
    for (const bad of [
      "q=a&decade=1955",
      "q=a&decade=01950",
      "q=a&decade=-10",
      "q=a&type=x&type=y",
      "q=a&subject=a%00b",
      `q=a&subject=${"s".repeat(201)}`,
      "subject=%20",
    ]) {
      expect((await get(`/search?${bad}`, BROWSER)).statusCode, bad).toBe(404);
    }
  });

  it("is a page only, on a public host only, and refuses malformed paging", async () => {
    expect((await get("/search?q=brass")).statusCode).toBe(404);
    expect((await get("/search?q=brass", "application/json")).statusCode).toBe(404);
    expect((await get("/search?q=brass", BROWSER, "localhost")).statusCode).toBe(404);
    for (const bad of [
      "page=0",
      "page=01",
      "page=x",
      "page=52",
      "page=1&page=2",
      "q=a&q=b",
      "q=a%00b",
    ]) {
      expect((await get(`/search?${bad}`, BROWSER)).statusCode, bad).toBe(404);
    }
    expect((await get("/search?q=brass&page=51", BROWSER)).statusCode).toBe(200);
  });
});

describe("the public search index's functions (T-080d2)", () => {
  it("refuse malformed arguments", async () => {
    await expect(
      searchShownOnSite(w.db, w.a, w.a1, "a".repeat(201), { limit: 1, offset: 0 }),
    ).rejects.toThrow(TypeError);
    await expect(searchShownOnSite(w.db, w.a, w.a1, "a", { limit: 0, offset: 0 })).rejects.toThrow(
      TypeError,
    );
    await expect(
      searchShownOnSite(w.db, w.a, w.a1, "a", { limit: 1, offset: 1001 }),
    ).rejects.toThrow(TypeError);
    await expect(
      writePublicSearchDocuments(
        w.db,
        w.a,
        w.a1,
        new Map([["not-an-id", publicSearchDocument({})]]),
      ),
    ).rejects.toThrow(TypeError);
  });

  it("take facet values from the public Dublin Core given, within their limits", () => {
    // Found in every language it is held in, sorted by its own title (S-468).
    const both = publicSearchDocument(
      { title: ["Depot"], subject: ["Railroads"] },
      {
        translations: [
          { language: "es", text: "Estación", term: "title", index: 0 },
          { language: "es", text: "Lunes", of: "institution", key: "opening_hours" },
        ],
      },
    );
    expect(both.text).toBe("Depot\nRailroads\nEstación");
    expect([both.parts?.title, both.sortTitle]).toEqual(["Depot\nEstación", "depot"]);
    const doc = publicSearchDocument({
      title: ["An invented title"],
      type: ["Image"],
      subject: ["Boats", "Boats", "x".repeat(201), "", "Ships"],
      date: ["c. 1952-1961", "1999", "12345"],
    });
    expect(doc.types).toEqual(["Image"]);
    expect(doc.subjects).toEqual(["Boats", "Ships"]);
    expect(doc.decades).toEqual([1950, 1960, 1990]);
    expect(doc.text).toContain("An invented title");
    // How "1950s" and "1900s" are written (S-1560), and years before year 0.
    const dated = (...date: string[]) => {
      const { decades, yearFrom, yearTo } = publicSearchDocument({ created: date });
      return [decades, yearFrom, yearTo];
    };
    expect(dated("195X")).toEqual([[1950], 1950, 1959]);
    expect(dated("192X~", "1940/195X")).toEqual([[1920, 1940, 1950], 1920, 1959]);
    expect(dated("19XX")).toEqual([[], 1900, 1999]);
    expect(dated("1985-XX-XX")).toEqual([[1980], 1985, 1985]);
    expect(dated("XXXX-12-25", "-0500", "-0500/-0400")).toEqual([[], undefined, undefined]);
    expect(dated("1909-1912", "1914 -1915")).toEqual([[1900, 1910], 1909, 1915]);
    expect(
      publicSearchDocument({ subject: Array.from({ length: 60 }, (_, i) => `s${String(i)}`) })
        .subjects,
    ).toHaveLength(50);
  });

  it("match nothing for a query with no words in it", async () => {
    expect(await searchShownOnSite(w.db, w.a, w.a1, '"" - ;', { limit: 10, offset: 0 })).toEqual(
      [],
    );
  });
});
