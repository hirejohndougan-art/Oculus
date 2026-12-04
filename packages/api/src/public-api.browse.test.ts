// The browse page on a public host (T-080d1): the records the site shows,
// newest change first, from the stored OAI datestamps (S-041), each read
// again through the public reader so a record that stopped being public
// since the last pass is left out; titles escaped; paging by a point built
// from a listed record only; a page only (JSON requests and the admin's host
// get the unknown path's 404). Every record here is invented.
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
  type Queryable,
  writeOaiStamps,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { actorOf, makeObject, makeWorld, ok, publishAs, type World } from "./staff-api.fixtures.js";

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
  readerRole = `oculus_t080d_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-t080d-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t080d-files-"));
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

describe("the browse page (T-080d1)", () => {
  const stamps = new Map<string, string>();
  const ids: Record<string, string> = {};
  const stampAll = async () => {
    await writeOaiStamps(w.db, w.a, w.a1, stamps);
  };
  const fingerprint = (n: number) => n.toString(16).padStart(64, "0");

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
    ids.shown = (await makeObject(w, w.a, w.a1, "An invented <b>bold</b> lantern")).id;
    await publishAs(w, w.a, ids.shown);
    ids.draft = (await makeObject(w, w.a, w.a1, "An invented secret draft")).id;
    ids.withdrawn = (await makeObject(w, w.a, w.a1, "An invented withdrawn chair")).id;
    await publishAs(w, w.a, ids.withdrawn);
    let n = 1;
    for (const id of [ids.shown, ids.draft, ids.withdrawn]) stamps.set(id, fingerprint(n++));
    await stampAll();
    // Withdrawn after the pass stamped it: the page must not list it.
    ok(
      await w.service.withdraw(
        { organizationId: w.a, actor: actorOf(w.root) },
        ids.withdrawn as never,
        { expectedVersion: 2 },
      ),
    );
  }, 120_000);

  it("lists the records the site shows, as text, and nothing that isn't public now", async () => {
    const r = await get("/browse", BROWSER);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(r.body).toContain(`href="/records/${ids.shown ?? ""}"`);
    expect(r.body).toContain("An invented &lt;b&gt;bold&lt;/b&gt; lantern");
    expect(r.body).not.toContain("<b>bold</b>");
    expect(r.body).not.toContain("secret draft");
    expect(r.body).not.toContain(ids.draft ?? "none");
    expect(r.body).not.toContain("withdrawn chair");
    expect(r.body).not.toMatch(/<script/i);
    expect(r.body).not.toContain('rel="next"');
    expect(r.body).not.toContain('class="page-numbers"');
  });

  it("shows cards and numbered pages, twenty-four a page (S-193)", async () => {
    let n = 100;
    for (let i = 0; i < 25; i++) {
      const id = (await makeObject(w, w.a, w.a1, `An invented object ${String(i)}`)).id;
      await publishAs(w, w.a, id);
      stamps.set(id, fingerprint(n++));
    }
    await stampAll();
    const first = await get("/browse", BROWSER);
    expect(first.statusCode).toBe(200);
    expect(first.body).toContain('class="home-cards"');
    expect(first.body).toContain('<nav class="page-numbers" aria-label="Pages">');
    expect(first.body).toContain('aria-current="page">1<');
    expect(first.body).toContain('href="/browse?page=2" rel="next"');
    const second = await get("/browse?page=2", BROWSER);
    expect(second.statusCode).toBe(200);
    expect(second.body).toContain('aria-current="page">2<');
    expect(second.body).toContain('href="/browse" rel="prev"');
    expect(second.body).not.toContain('rel="next"');
    const links = (body: string) =>
      [...body.matchAll(/href="\/records\/([^"]+)"/g)].map((m) => m[1]);
    const one = links(first.body);
    const two = links(second.body);
    expect(one).toHaveLength(24);
    expect(two.length).toBeGreaterThan(0);
    expect(two.some((id) => one.includes(id))).toBe(false);
    // Past the last page, and old "More records" links.
    expect((await get("/browse?page=3", BROWSER)).statusCode).toBe(404);
    const old = await get(`/browse?before=2026-11-30T00:00:00.000Z_${ids.shown ?? ""}`, BROWSER);
    expect(old.statusCode).toBe(301);
    expect(old.headers.location).toBe("/browse");
  }, 120_000);

  it("is a page only, on a public host only, and refuses a malformed paging point", async () => {
    expect((await get("/browse")).statusCode).toBe(404);
    expect((await get("/browse", "application/json")).statusCode).toBe(404);
    expect((await get("/browse", BROWSER, "localhost")).statusCode).toBe(404);
    for (const bad of ["x", "2026-11-30T00:00:00.000Z_not-an-id", "%27%3Cscript%3E"]) {
      expect((await get(`/browse?before=${bad}`, BROWSER)).statusCode).toBe(404);
    }
    for (const bad of ["0", "01", "-1", "x", "99999", "%27"]) {
      expect((await get(`/browse?page=${bad}`, BROWSER)).statusCode).toBe(404);
    }
  });
});
