// Sorting the public search by a template's sortable date field (S-214,
// D-304): the sort keys come from the site's public output only (a public,
// mapped, shown field; never a staff-only or unmapped one, never a draft),
// the Research view's Sort and the Browse view offer "<label>, oldest first"
// and "newest first", records without the date come last, and an address
// naming a malformed field answers 404. Every record is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  insertTemplateVersion,
  openDatabase,
  publicTermCountsForStaff,
  searchShownOnSite,
  sortableFieldsOf,
  sql,
  writePublicSearchDocuments,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import {
  OBJECT_FIELDS,
  actorOf,
  field,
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
  readerRole = `oculus_s214_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-s214-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-s214-files-"));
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
  // The object template gains a sortable date (mapped), a sortable date the
  // mapping leaves out, and a staff-only date.
  ok(
    await insertTemplateVersion(w.db, {
      key: "t-object",
      organizationId: w.a,
      label: "Object",
      appliesTo: ["object"],
      fields: [
        ...OBJECT_FIELDS,
        field("made_on", "date", { label: "Date made", sortable: true }),
        field("found_on", "date", { label: "Date found", sortable: true }),
        field("kept_on", "date", { visibility: "staff" }),
      ],
    }),
  );
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-object",
      {
        entries: [
          { field: "rights", term: "rights" },
          { field: "note", term: "description" },
          { field: "made_on", term: "date" },
        ],
      },
      { expectedVersion: 0 },
    ),
  );
  const make = async (title: string, more: Record<string, unknown>, publish = true) => {
    const id = await makeAs(
      w,
      w.a,
      w.a1,
      objectDraft(title, { rights: { uri: INC }, note: "Invented.", ...more }),
    );
    if (publish) await publishAs(w, w.a, id);
    return id;
  };
  ids.middle = await make("An invented mill ledger", { made_on: "1920~", found_on: "1801" });
  ids.oldest = await make("An invented mill map", { made_on: "1890-04", kept_on: "1700" });
  ids.newest = await make("An invented mill photograph", { made_on: "1950/1955" });
  ids.none = await make("An invented mill sign", {});
  ids.draft = await make("An invented mill draft", { made_on: "1800" }, false);
  const counted = await publicTermCountsForStaff(w.db, w.a, w.a1, {
    baseUrl: `${PUBLIC}/records/`,
    terms: ["subject"],
  });
  if (!counted.ok) throw new Error(JSON.stringify(counted.issues));
  await writePublicSearchDocuments(w.db, w.a, w.a1, counted.value.searchDocuments);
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

describe("sort keys in the public index (S-214)", () => {
  it("keeps only the shown sortable field's earliest day, from published records", async () => {
    const rows = await w.db.rows<{ id: string; sort_fields: unknown }>(sql`
      SELECT record_id::text AS id, sort_fields FROM public.public_search_documents
      WHERE organization_id = ${w.a}::uuid AND site_id = ${w.a1}::uuid`);
    const by = new Map(rows.map((r) => [r.id, r.sort_fields]));
    expect(by.get(ids.oldest ?? "")).toEqual({ made_on: 18900401 });
    expect(by.get(ids.middle ?? "")).toEqual({ made_on: 19200101 });
    expect(by.get(ids.newest ?? "")).toEqual({ made_on: 19500101 });
    expect(by.get(ids.none ?? "")).toEqual({});
    expect(by.has(ids.draft ?? "")).toBe(false);
    // Neither the unmapped sortable field nor the staff-only date went in.
    expect(JSON.stringify(rows)).not.toMatch(/found_on|kept_on|17000101|18010101/);
  });

  it("orders hits by the field either way, records without it last", async () => {
    const asc = await searchShownOnSite(w.db, w.a, w.a1, "mill", {
      limit: 10,
      offset: 0,
      fieldSort: { field: "made_on", descending: false },
    });
    expect(asc).toEqual([ids.oldest, ids.middle, ids.newest, ids.none]);
    const desc = await searchShownOnSite(w.db, w.a, w.a1, "mill", {
      limit: 10,
      offset: 0,
      fieldSort: { field: "made_on", descending: true },
    });
    expect(desc).toEqual([ids.newest, ids.middle, ids.oldest, ids.none]);
    await expect(
      searchShownOnSite(w.db, w.a, w.a1, "mill", {
        limit: 10,
        offset: 0,
        fieldSort: { field: "made_on'; --", descending: false },
      }),
    ).rejects.toThrow(TypeError);
  });

  it("offers only public sortable fields, by key and label", async () => {
    // found_on is sortable but the site's mapping doesn't show it: not offered.
    expect(await sortableFieldsOf(w.db, w.a, w.a1)).toEqual([
      { key: "made_on", label: "Date made" },
    ]);
    expect(await sortableFieldsOf(w.db, w.a, w.a2)).toEqual([]);
    expect(await sortableFieldsOf(w.db, w.b, w.b1)).toEqual([]);
  });
});

describe("the search page's Sort (S-214)", () => {
  it("offers the field in the Research view and sorts by it", async () => {
    const page = await get("/search?q=mill&view=research&sort=f.made_on.desc");
    expect(page.statusCode, page.body).toBe(200);
    expect(page.body).toContain('<option value="f.made_on" >Date made, oldest first</option>');
    expect(page.body).toMatch(/<option value="f\.made_on\.desc" selected>Date made, newest first/);
    expect(links(page.body)).toEqual([ids.newest, ids.middle, ids.oldest, ids.none]);
    expect(page.body).not.toContain("kept_on");
    expect(page.body).not.toContain("Date found");
    expect(page.body).not.toContain("mill draft");
  });

  it("offers it on the Browse view too, and keeps it in the page links", async () => {
    const page = await get("/search?q=mill&view=browse&sort=f.made_on");
    expect(page.statusCode, page.body).toBe(200);
    expect(page.body).toContain('class="sort-form"');
    expect(links(page.body)).toEqual([ids.oldest, ids.middle, ids.newest, ids.none]);
  });

  it("answers 404 for a sort no page of ours makes", async () => {
    for (const sort of [
      "f.",
      "f.Made",
      "f.made_on.up",
      "f.constructor",
      "field.made_on",
      "f.found_on",
      "f.kept_on",
      "f.nothing",
    ]) {
      const page = await get(`/search?q=mill&sort=${encodeURIComponent(sort)}`);
      expect(page.statusCode, sort).toBe(404);
    }
  });
});

describe("range filters on a sortable field (T-192c)", () => {
  it("keeps the hits whose key is inside the bounds and drops those without one", async () => {
    const hits = (ranges: Record<string, unknown>) =>
      searchShownOnSite(w.db, w.a, w.a1, "mill", {
        limit: 10,
        offset: 0,
        filters: { ranges } as never,
        fieldSort: { field: "made_on", descending: false },
      });
    expect(await hits({ made_on: { unit: "date", min: 19000000 } })).toEqual([
      ids.middle,
      ids.newest,
    ]);
    expect(await hits({ made_on: { unit: "date", max: 19209999 } })).toEqual([
      ids.oldest,
      ids.middle,
    ]);
    expect(await hits({ made_on: { unit: "date", min: 19000000, max: 19209999 } })).toEqual([
      ids.middle,
    ]);
    for (const bad of [
      {},
      { made_on: { unit: "date" } },
      { made_on: { unit: "date", min: 5, max: 4 } },
      { made_on: { unit: "date", min: 1.5 } },
      { made_on: { unit: "feet", min: 1 } },
      { "made_on'; --": { unit: "date", min: 1 } },
    ]) {
      await expect(hits(bad)).rejects.toThrow(TypeError);
    }
  });

  it("filters the page by an address and shows a chip, a form and the count", async () => {
    const page = await get("/search?q=mill&view=research&yr.made_on.min=1900&yr.made_on.max=1920");
    expect(page.statusCode, page.body).toBe(200);
    expect(links(page.body)).toEqual([ids.middle]);
    expect(page.body).toContain("Date made: 1900 to 1920");
    expect(page.body).toContain('name="yr.made_on.min"');
    const only = await get("/search?view=research&yr.made_on.max=1900");
    expect(only.statusCode, only.body).toBe(200);
    expect(links(only.body)).toEqual([ids.oldest]);
  });

  it("answers 404 for a range on a field the site does not offer or in the wrong unit", async () => {
    for (const q of [
      "yr.found_on.min=1800",
      "yr.kept_on.min=1800",
      "yr.nothing.min=1800",
      "num.made_on.min=1800",
      "dur.made_on.max=5",
    ]) {
      const page = await get(`/search?q=mill&${q}`);
      expect(page.statusCode, q).toBe(404);
    }
  });
});
