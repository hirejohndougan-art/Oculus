// Newspapers on a public site (T-118, D-444): a title made from the
// `newspaper-title` preset with issues filed under it made from
// `newspaper-issue`. The title's page lists the years of its published
// issues; `/newspapers/:id` lists them too, and `?year=` one year's issues
// by month and day, each linking to the issue's page as a book. Dates come
// from the public index only (a draft issue, an issue of another template,
// another title's issues never show). Every record is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  NEWSPAPER_ISSUE_DUBLIN_CORE,
  NEWSPAPER_ISSUE_PRESET,
  NEWSPAPER_TITLE_DUBLIN_CORE,
  NEWSPAPER_TITLE_PRESET,
  newSiteId,
} from "@oculus/core";
import {
  grantPublicReaderRole,
  insertTemplateVersion,
  openDatabase,
  publicTermCountsForStaff,
  sql,
  writePublicSearchDocuments,
  type Database,
  type Queryable,
} from "@oculus/db";
import { listNewspaperIssues, newspaperIssueYears } from "@oculus/db/newspapers";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import {
  actorOf,
  makeAs,
  hideStandardPages,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const NOC = "http://rightsstatements.org/vocab/NoC-US/1.0/";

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

const get = (url: string, accept: string | null = BROWSER) =>
  app.inject({
    method: "GET",
    url,
    headers: { host: "127.0.0.1", ...(accept === null ? {} : { accept }) },
  });

/** The server's settings, once its files folder is made. */
const env = () => ({
  NODE_ENV: "development",
  OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
  OCULUS_ADMIN_ORIGIN: ADMIN,
  OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
  OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1}`,
  // Hidden pages are looked for as soon as they are published.
  OCULUS_PUBLIC_LOOK_CACHE_MS: "0",
  OCULUS_FILES_DIR: filesDir,
});

const ids: Record<string, string> = {};
const id = (key: string): string => {
  const value = ids[key];
  if (value === undefined) throw new Error(`no ${key}`);
  return value;
};

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t118_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-t118-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t118-files-"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: env(),
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
  });
  // The organization's templates and mappings, made from the presets.
  for (const [preset, mapping] of [
    [NEWSPAPER_TITLE_PRESET, NEWSPAPER_TITLE_DUBLIN_CORE],
    [NEWSPAPER_ISSUE_PRESET, NEWSPAPER_ISSUE_DUBLIN_CORE],
  ] as const) {
    ok(await insertTemplateVersion(w.db, { ...preset, organizationId: w.a }));
    ok(
      await w.service.saveDublinCoreMapping(
        { organizationId: w.a, actor: actorOf(w.root) },
        preset.key,
        { entries: mapping.entries.map((e) => ({ field: e.field, term: e.term })) },
        { expectedVersion: 0 },
      ),
    );
  }
  const title = async (name: string, publish = true) => {
    const made = await makeAs(w, w.a, w.a1, {
      kind: "archival_unit",
      level: "collection",
      title: name,
      templateKey: "newspaper-title",
      fields: { rights: { uri: NOC }, frequency: "Weekly" },
    });
    if (publish) await publishAs(w, w.a, made);
    return made;
  };
  const issue = async (parentId: string, date: string | undefined, publish = true) => {
    const made = await makeAs(w, w.a, w.a1, {
      kind: "archival_unit",
      level: "file",
      parentId,
      title: `Invented issue ${date ?? "undated"}`,
      templateKey: "newspaper-issue",
      fields: {
        rights: { uri: NOC },
        ...(date === undefined ? {} : { issue_date: date }),
        volume: "Vol. 3",
      },
    });
    if (publish) await publishAs(w, w.a, made);
    return made;
  };
  ids.title = await title("The Invented Gazette");
  ids.mar14 = await issue(id("title"), "1925-03-14");
  ids.mar7 = await issue(id("title"), "1925-03-07");
  ids.jan3 = await issue(id("title"), "1925-01-03");
  ids.y1926 = await issue(id("title"), "1926-06-05");
  ids.y1898 = await issue(id("title"), "1898-12-31");
  ids.draft = await issue(id("title"), "1925-03-21", false);
  // A plain unit under the title (another template) is no issue.
  ids.plain = await makeAs(w, w.a, w.a1, {
    kind: "archival_unit",
    level: "file",
    parentId: id("title"),
    title: "Invented loose clipping",
    templateKey: "t-unit",
    fields: { rights: { uri: NOC } },
  });
  ids.other = await title("The Invented Courier");
  ids.otherIssue = await issue(id("other"), "1925-04-01");
  ids.hidden = await title("The Invented Unpublished Paper", false);
  // A plain collection is no newspaper title.
  ids.collection = await makeAs(w, w.a, w.a1, {
    kind: "archival_unit",
    level: "collection",
    title: "Invented plain collection",
    templateKey: "t-unit",
    fields: { rights: { uri: NOC } },
  });
  await publishAs(w, w.a, id("collection"));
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

describe("a title's issues in the index (T-118)", () => {
  it("counts the published issues by year, oldest first", async () => {
    expect(await newspaperIssueYears(w.db, w.a, w.a1, id("title"))).toEqual({
      years: [
        { year: 1898, issues: 1 },
        { year: 1925, issues: 3 },
        { year: 1926, issues: 1 },
      ],
      undated: 0,
    });
    expect(await newspaperIssueYears(w.db, w.a, w.a1, id("other"))).toEqual({
      years: [{ year: 1925, issues: 1 }],
      undated: 0,
    });
  });

  it("lists one year's issues by date", async () => {
    expect(await listNewspaperIssues(w.db, w.a, w.a1, id("title"), 1925)).toEqual({
      issues: [
        { id: id("jan3"), key: 19250103 },
        { id: id("mar7"), key: 19250307 },
        { id: id("mar14"), key: 19250314 },
      ],
      more: false,
    });
    expect(await listNewspaperIssues(w.db, w.a, w.a1, id("title"), 1930)).toEqual({
      issues: [],
      more: false,
    });
  });

  it("answers nothing for a record the site doesn't show as a newspaper title", async () => {
    for (const key of ["hidden", "collection", "mar14"]) {
      expect(await newspaperIssueYears(w.db, w.a, w.a1, id(key)), key).toBeUndefined();
      expect(await listNewspaperIssues(w.db, w.a, w.a1, id(key), 1925), key).toBeUndefined();
    }
    // Another site of the organization shows none of them.
    expect(await newspaperIssueYears(w.db, w.a, w.a2, id("title"))).toBeUndefined();
  });

  it("refuses malformed arguments", async () => {
    await expect(newspaperIssueYears(w.db, w.a, w.a1, "nope")).rejects.toThrow(TypeError);
    await expect(listNewspaperIssues(w.db, w.a, w.a1, id("title"), 0)).rejects.toThrow(TypeError);
    await expect(listNewspaperIssues(w.db, w.a, w.a1, id("title"), 1925.5)).rejects.toThrow(
      TypeError,
    );
  });
});

describe("a title's public pages (T-118)", () => {
  it("the title's own page links its years of issues", async () => {
    const res = await get(`/records/${id("title")}`);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("Issues by year");
    expect(res.body).toContain(`href="/newspapers/${id("title")}?year=1925"`);
    expect(res.body).toContain(`href="/newspapers/${id("title")}?year=1898"`);
    expect(res.body).toContain(`href="/newspapers/${id("title")}"`);
    // Another title's page lists its own years only.
    const other = await get(`/records/${id("other")}`);
    expect(other.statusCode).toBe(200);
    expect(other.body).toContain(`href="/newspapers/${id("other")}?year=1925"`);
    expect(other.body).not.toContain("year=1898");
    // An issue's page (a unit with no issues under it) has no such list.
    const issue = await get(`/records/${id("mar14")}`);
    expect(issue.statusCode).toBe(200);
    expect(issue.body).not.toContain("Issues by year");
  });

  it("lists the years, with a search of every issue's text", async () => {
    const res = await get(`/newspapers/${id("title")}`);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("The Invented Gazette: issues");
    expect(res.body).toContain("3 issues");
    expect(res.body).toContain(`href="/records/${id("title")}"`);
    expect(res.body).toContain('name="collection" value="The Invented Gazette"');
    expect(res.body).not.toContain(`/records/${id("mar14")}`);
  });

  it("lists one year's issues by month and day, each opening as a book", async () => {
    const res = await get(`/newspapers/${id("title")}?year=1925`);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("The Invented Gazette, 1925");
    expect(res.body).toContain("January 1925");
    expect(res.body).toContain("March 1925");
    expect(res.body).toContain("Saturday, March 14");
    const order = [...res.body.matchAll(/href="\/records\/([0-9a-f-]{36})\?book=1"/g)].map(
      (m) => m[1],
    );
    expect(order).toEqual([id("jan3"), id("mar7"), id("mar14")]);
    expect(res.body).not.toContain(id("draft"));
    expect(res.body).not.toContain(id("otherIssue"));
    expect(res.body).toContain(`href="/newspapers/${id("title")}?year=1898"`);
    expect(res.body).toContain(`href="/newspapers/${id("title")}?year=1926"`);
  });

  it("answers 404 for a year without issues, a bad year, or what isn't a shown title", async () => {
    for (const url of [
      `/newspapers/${id("title")}?year=1930`,
      `/newspapers/${id("title")}?year=01925`,
      `/newspapers/${id("title")}?year=19255`,
      `/newspapers/${id("title")}?year=x`,
      `/newspapers/${id("title")}?year=1925&year=1926`,
      `/newspapers/${id("hidden")}`,
      `/newspapers/${id("collection")}`,
      `/newspapers/${id("mar14")}`,
      "/newspapers/not-an-id",
    ]) {
      expect((await get(url)).statusCode, url).toBe(404);
    }
  });
});

describe("the Newspapers page (T-205c)", () => {
  it("lists the titles the site shows, by their public titles, and nothing else", async () => {
    const res = await get("/newspapers");
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("<h1>Newspapers</h1>");
    const listed = [...res.body.matchAll(/href="\/newspapers\/([0-9a-f-]{36})"/g)].map((m) => m[1]);
    expect([...listed].sort()).toEqual([id("title"), id("other")].sort());
    expect(res.body).not.toContain(id("hidden"));
    expect(res.body).not.toMatch(/<script/i);
    expect((await get("/newspapers?page=1")).statusCode).toBe(200);
    for (const url of ["/newspapers?page=2", "/newspapers?page=0", "/newspapers?page=1&page=1"]) {
      expect((await get(url)).statusCode, url).toBe(404);
    }
  });
});

describe("Newspapers hidden (T-205a)", () => {
  it("takes the title's list of issues with it, and no page links there", async () => {
    await hideStandardPages(w, ["newspapers"]);
    const missing = await get("/no-such-page");
    const list = await get("/newspapers");
    expect([list.statusCode, list.body]).toEqual([404, missing.body]);
    for (const url of [`/newspapers/${id("title")}`, `/newspapers/${id("title")}?year=1925`]) {
      const r = await get(url);
      expect([url, r.statusCode, r.body.includes("Gazette")]).toEqual([url, 404, false]);
    }
    const title = await get(`/records/${id("title")}`);
    expect(title.statusCode).toBe(200);
    expect(title.body).not.toContain("/newspapers");
    expect(title.body).not.toContain("Issues by year");
    await hideStandardPages(w, []);
    expect((await get(`/newspapers/${id("title")}`)).statusCode).toBe(200);
  });
});

describe("a newspaper's page in a language still being checked (S-1597)", () => {
  it("shows in it where the site's other pages do", async () => {
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    ok(
      await w.service.saveSiteLanguages(
        as,
        w.a1,
        { offered: ["en", "es"], default: "en" },
        { expectedVersion: 0 },
      ),
    );
    const drafts = await buildAdminServer({
      db: w.db,
      publicDb: reader,
      env: { ...env(), OCULUS_PUBLIC_DRAFT_LANGUAGES: "on" },
      adminFiles: loadAdminFiles(dir),
      log: () => undefined,
    });
    try {
      for (const url of ["/browse", `/newspapers/${id("title")}`]) {
        const { body } = await drafts.inject({
          method: "GET",
          url: `${url}?lang=es`,
          headers: { host: "127.0.0.1", accept: BROWSER },
        });
        expect([url, /<html\s+lang="([a-z]+)"/.exec(body)?.[1]]).toEqual([url, "es"]);
      }
    } finally {
      await drafts.close();
    }
  });
});
