// Lessons on a site's public host (T-209d): a page that is a lesson shows its
// facts, goals, activities and records, and has a printable version; the
// Lessons list is narrowed by grade and subject; and nothing of a draft, a
// page taken down or a record that isn't public is ever named. Every name is
// invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  readPublicAccess,
  sql,
  writePublicAccess,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { actorOf, makeObject, makeWorld, ok, publishAs, type World } from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const HTML = "text/html,application/xhtml+xml";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;
let published: string;
let secret: string;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

/** Sets the public site's access (as the service stores it). */
async function setAccess(access: "open" | "password" | "restricted"): Promise<void> {
  const now = await readPublicAccess(w.db, w.a, w.a1);
  const done = await w.db.transaction((tx) =>
    writePublicAccess(tx, w.a, w.a1, access, now?.version ?? 0, w.root),
  );
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t209d_reader_${newSiteId().slice(0, 8)}`;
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
  // The object template's mapping (D-096), so a published record answers.
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-object",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  published = (await makeObject(w, w.a, w.a1, "An invented public lantern")).id;
  await publishAs(w, w.a, published);
  secret = (await makeObject(w, w.a, w.a1, "An invented secret lantern")).id;
  dir = mkdtempSync(join(tmpdir(), "oculus-t209d-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t209d-files-"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1}`,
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

const get = (url: string) =>
  app.inject({ method: "GET", url, headers: { host: "127.0.0.1", accept: HTML } });

const TRAINS = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const BAYOU = "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const WAITING = "2e3d4c5b-6f7a-4b8c-9d0e-1f2a3b4c5d6e";
const as = () => ({ organizationId: w.a, actor: actorOf(w.root) });

const lesson = (from: number, to: number, subject: string, extra: object = {}) => ({
  grades: { from, to },
  subject,
  goals: [],
  activities: [],
  records: [],
  ...extra,
});
const page = (id: string, title: string, address: string, extra: object) => ({
  id,
  title,
  address,
  blocks: [{ type: "text", paragraphs: ["The page's own words."] }],
  ...extra,
});
async function save(changes: object): Promise<void> {
  ok(await w.service.saveSitePageChanges(as(), w.a1, changes));
}
const publish = async () => ok(await w.service.publishSiteDesign(as(), w.a1));

describe("lessons on a public site (T-209d)", () => {
  it("lists none on a site that has none", async () => {
    const none = await get("/lessons");
    expect(none.statusCode).toBe(200);
    expect(none.body).toContain("No lessons yet.");
    expect(none.body).not.toContain('<form class="lesson-filters"');
  });

  it("draws a lesson's parts around the page's own, naming only what is public", async () => {
    await save({
      pages: [
        page(TRAINS, "Trains <on> the bayou", "/trains", {
          lesson: lesson(3, 5, "History", {
            time: "Two classes",
            goals: ["Read an old photograph"],
            activities: [{ title: "Look & tell", text: "In pairs.\n\nThen <all> together." }],
            records: [secret, published],
          }),
        }),
        page(BAYOU, "Life on the bayou", "/bayou", { lesson: lesson(0, 4, "Science") }),
      ],
      versions: { [TRAINS]: 0, [BAYOU]: 0 },
    });
    // A draft: neither the page nor the list has anything of it.
    expect((await get("/trains")).statusCode).toBe(404);
    expect((await get("/lessons")).body).not.toContain("bayou");
    await publish();
    const { statusCode, body } = await get("/trains");
    expect(statusCode).toBe(200);
    const order = [
      "Trains &lt;on&gt; the bayou</h1>",
      "Grades 3 to 5",
      "Read an old photograph",
      "The page&#39;s own words.",
      "Look &amp; tell",
      "Then &lt;all&gt; together.",
      `href="/records/${published}"`,
    ].map((words) => body.indexOf(words));
    expect(order.every((at) => at > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(body).not.toContain(secret);
    expect(body).not.toContain("secret lantern");
    expect(body).toContain('href="/trains?print=1"');
  });

  it("has a printable version, of a lesson only", async () => {
    const print = await get("/trains?print=1");
    expect(print.statusCode).toBe(200);
    expect(print.body).toMatch(/<body class="[^"]* alone">/);
    expect(print.body).toContain(`${PUBLIC}/trains`);
    expect(print.body).not.toContain("?print=1");
    expect(print.body).not.toContain(secret);
    await save({
      pages: [page(WAITING, "Not a lesson", "/plain", {})],
      versions: { [WAITING]: 0 },
    });
    await publish();
    expect((await get("/plain?print=1")).body).toBe((await get("/plain")).body);
  });

  it("is narrowed by grade and subject, and answers odd addresses as page not found", async () => {
    const listed = async (query: string) => {
      const reply = await get(`/lessons${query}`);
      return [reply.body.includes('href="/trains"'), reply.body.includes('href="/bayou"')];
    };
    expect(await listed("")).toEqual([true, true]);
    expect(await listed("?grade=5")).toEqual([true, false]);
    expect(await listed("?grade=0")).toEqual([false, true]);
    expect(await listed("?grade=4&subject=history")).toEqual([true, false]);
    expect(await listed("?grade=&subject=")).toEqual([true, true]);
    const nothing = await get("/lessons?grade=5&subject=Science");
    expect(nothing.statusCode).toBe(200);
    expect(nothing.body).toContain("No lesson matches.");
    for (const odd of ["?grade=13", "?grade=x", "?page=0", "?page=2", "?grade=1&grade=2"]) {
      expect((await get(`/lessons${odd}`)).statusCode, odd).toBe(404);
    }
    const quoted = await get(`/lessons?subject=${encodeURIComponent('"><script>x')}`);
    expect(quoted.body).not.toContain("<script>x");
  });

  it("says nothing of its lessons while the site is closed", async () => {
    for (const access of ["restricted", "password"] as const) {
      await setAccess(access);
      for (const path of ["/lessons", "/lessons?grade=4", "/trains", "/trains?print=1"]) {
        const closed = await get(path);
        expect([access, path, closed.statusCode]).toEqual([access, path, 403]);
        expect(closed.body).not.toMatch(/Trains|History|lantern/);
      }
    }
    await setAccess("open");
    expect((await get("/lessons")).statusCode).toBe(200);
  });

  it("forgets one that is taken off, and the whole list while the site hides it", async () => {
    const read = ok(await w.service.readSitePage(as(), w.a1, BAYOU));
    await save({ remove: [BAYOU], versions: { [BAYOU]: read.version } });
    await publish();
    const after = await get("/lessons");
    expect(after.body).toContain('href="/trains"');
    expect(after.body).not.toContain('href="/bayou"');
    // Its subject goes from the choices too.
    expect(after.body).not.toContain("Science");
    await save({ hide: ["lessons"], versions: {} });
    await publish();
    const hidden = await get("/lessons");
    expect([hidden.statusCode, hidden.body.includes("Trains")]).toEqual([404, false]);
    // The lesson's own page stays.
    expect((await get("/trains")).statusCode).toBe(200);
  });
});
