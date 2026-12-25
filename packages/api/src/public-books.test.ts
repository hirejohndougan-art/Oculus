// A site's public "Books" page (T-149e2) on its public host: the library
// books the site shows (the library-book template), by title, each with its
// public call number, copy and shelf, every value escaped; a search by title
// or the start of a call number that never finds a book by a staff-only
// value; a page only. Every record here is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  insertTemplateVersion,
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
import {
  actorOf,
  field,
  makeAs,
  hideStandardPages,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";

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
  readerRole = `oculus_t149e2_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-t149e2-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t149e2-files-"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1}`,
      // Hidden pages are looked for as soon as they are published.
      OCULUS_PUBLIC_LOOK_CACHE_MS: "0",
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

const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const INC = "http://rightsstatements.org/vocab/InC/1.0/";

describe("a site's Books page (T-149e2)", () => {
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    ok(
      await insertTemplateVersion(w.db, {
        key: "library-book",
        organizationId: w.a,
        label: "Library book",
        appliesTo: ["object"],
        fields: [
          field("rights", "rights"),
          field("authors", "text"),
          field("local_call_number", "text"),
          field("lc_call_number", "text"),
          field("shelf_location", "text"),
          field("copy_number", "text"),
          field("dewey_number", "text", { visibility: "staff" }),
        ],
      }),
    );
    ok(
      await w.service.saveDublinCoreMapping(
        { organizationId: w.a, actor: actorOf(w.root) },
        "library-book",
        {
          entries: [
            { field: "rights", term: "rights" },
            { field: "authors", term: "creator" },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
    const book = async (title: string, fields: Record<string, unknown>) => {
      const id = await makeAs(w, w.a, w.a1, {
        kind: "object",
        title,
        templateKey: "library-book",
        fields: { rights: { uri: INC }, ...fields },
      });
      await publishAs(w, w.a, id);
      return id;
    };
    ids.history = await book("An invented county <history>", {
      authors: "Invented Author",
      local_call_number: "976.4 SMI",
      shelf_location: "Research room <shelf 4>",
      copy_number: "c. 2",
    });
    ids.atlas = await book("An invented atlas", { lc_call_number: "G1371 .A5 1998" });
    ids.secret = await book("An invented almanac", { dewey_number: "031.02" });
    const stamps = new Map<string, string>();
    let n = 1;
    for (const id of Object.values(ids)) stamps.set(id, (n++).toString(16).padStart(64, "0"));
    await writeOaiStamps(w.db, w.a, w.a1, stamps);
  });

  it("lists the books by title with their call number, copy and shelf, escaped", async () => {
    const page = await get("/books", BROWSER);
    expect(page.statusCode).toBe(200);
    const body = page.body;
    expect(body).not.toMatch(/<script/i);
    const order = [
      "An invented almanac",
      "An invented atlas",
      "An invented county &lt;history&gt;",
    ].map((t) => body.indexOf(t));
    expect(order.every((at) => at > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(body).toContain(`<a href="/records/${ids.history ?? ""}">`);
    expect(body).toContain("976.4 SMI");
    expect(body).toContain("Research room &lt;shelf 4&gt;");
    expect(body).not.toContain("<shelf 4>");
    expect(body).toContain("c. 2");
    expect(body).toContain("Invented Author");
    expect(body).toContain("Call number (Library of Congress)");
    // A staff-only call number is never shown.
    expect(body).not.toContain("031.02");
  });

  it("finds books by the start of a public call number or by title, never by a staff-only one", async () => {
    const byCall = await get(`/books?q=${encodeURIComponent("976.4")}`, BROWSER);
    expect(byCall.statusCode).toBe(200);
    expect(byCall.body).toContain("An invented county &lt;history&gt;");
    expect(byCall.body).not.toContain("An invented atlas");
    const byLc = await get("/books?q=g1371", BROWSER);
    expect(byLc.body).toContain("An invented atlas");
    const byTitle = await get("/books?q=ATLAS", BROWSER);
    expect(byTitle.body).toContain("An invented atlas");
    const hidden = await get("/books?q=031", BROWSER);
    expect(hidden.statusCode).toBe(200);
    expect(hidden.body).not.toContain("An invented almanac");
    expect(hidden.body).toContain("No books match");
    // Wildcards are matched as themselves.
    expect((await get("/books?q=%25", BROWSER)).body).toContain("No books match");
  });

  it("answers 404 for a bad page, a search past page 1, and JSON", async () => {
    expect((await get("/books?page=0", BROWSER)).statusCode).toBe(404);
    expect((await get("/books?page=9", BROWSER)).statusCode).toBe(404);
    expect((await get("/books?q=atlas&page=2", BROWSER)).statusCode).toBe(404);
    expect((await get(`/books?q=${"x".repeat(101)}`, BROWSER)).statusCode).toBe(404);
    expect((await get("/books", "application/json")).statusCode).toBe(404);
  });
});

describe("the Books page hidden (T-205a)", () => {
  it("answers as page not found, and comes back when it is shown again", async () => {
    const missing = await get("/no-such-page", BROWSER);
    await hideStandardPages(w, ["books"]);
    for (const url of ["/books", "/books?q=atlas", "/books?page=1"]) {
      const r = await get(url, BROWSER);
      expect([url, r.statusCode, r.body]).toEqual([url, 404, missing.body]);
    }
    await hideStandardPages(w, []);
    expect((await get("/books", BROWSER)).statusCode).toBe(200);
  });
});
