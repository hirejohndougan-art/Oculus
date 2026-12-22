// The public sites' background pass as the admin server wires it (S-178):
// the stored datestamps the browse page, "recent additions" and the sitemap
// list are written with OAI-PMH off too (before, browse stayed empty on any
// install without OCULUS_OAI_ADMIN_EMAIL), and the shared-hosting cron run
// (one-request mode with housekeeping on) lets a pass finish before it
// closes, however short its stay; and a request there serves the Subjects
// counts that run kept in the database (S-447). Every record here is invented.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
} from "@oculus/db";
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
let counts: Database;
let readerRole: string;
let dir: string;
let filesDir: string;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

/** The site's stored datestamps not marked deleted (what browse lists). */
async function stamped(): Promise<string[]> {
  const rows = await w.db.rows<{ id: string }>(sql`
    SELECT record_id::text AS id FROM public.oai_datestamps
    WHERE organization_id = ${w.a}::uuid AND site_id = ${w.a1}::uuid AND NOT deleted`);
  return rows.map((r) => r.id);
}

function build(extra: Partial<Parameters<typeof buildAdminServer>[0]>) {
  return buildAdminServer({
    db: w.db,
    publicDb: reader,
    countsDb: counts,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1}`,
      OCULUS_FILES_DIR: filesDir,
      // No OCULUS_OAI_ADMIN_EMAIL: OAI-PMH is off.
    },
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
    ...extra,
  });
}

let shown: string;

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_s173_reader_${newSiteId().slice(0, 8)}`;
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
  counts = openDatabase(w.testDb.url, { max: 1 });
  dir = mkdtempSync(join(tmpdir(), "oculus-s173-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-s173-files-"));
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-object",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  shown = (await makeObject(w, w.a, w.a1, "An invented ferry bell")).id;
  await publishAs(w, w.a, shown);
}, 120_000);

afterAll(async () => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(filesDir, { recursive: true, force: true });
  await counts.close();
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

describe("the public pass (S-178)", () => {
  it("the cron run stores the datestamps with OAI-PMH off, finishing its pass before it closes", async () => {
    expect(await stamped()).toEqual([]);
    const cron = await build({
      servingMode: "one-request",
      // The cron run's jobs, the slow ones put off past this test.
      housekeeping: {
        cleanupFirstAfterMs: 600_000,
        noticesEveryMs: 600_000,
        hostCheckFirstAfterMs: 600_000,
      },
    });
    // Closed at once, as a run with a very short stay would be.
    await cron.close();
    expect(await stamped()).toEqual([shown]);
    // S-440d: and the day the record's public page last changed, for the XML sitemap.
    const days = await w.db.rows<{ id: string }>(sql`
      SELECT item_id::text AS id FROM public.sitemap_days
      WHERE organization_id = ${w.a}::uuid AND site_id = ${w.a1}::uuid AND item_kind = 'record'`);
    expect(days.map((d) => d.id)).toEqual([shown]);
  }, 60_000);

  it("then the browse page lists the record", async () => {
    // A page request in one-request mode: no housekeeping, reads the stamps.
    const page = await build({ servingMode: "one-request", housekeeping: false });
    try {
      const r = await page.inject({
        method: "GET",
        url: "/browse",
        headers: { host: "127.0.0.1", accept: BROWSER },
      });
      expect(r.statusCode, r.body).toBe(200);
      expect(r.body).toContain(`href="/records/${shown}"`);
      expect(r.body).toContain("An invented ferry bell");
    } finally {
      await page.close();
    }
  }, 60_000);

  it("and the Subjects counts the cron run kept answer a request (S-447)", async () => {
    // Before, they lived only in the cron run's memory: every request was 503 not_ready.
    const page = await build({ servingMode: "one-request", housekeeping: false });
    try {
      const r = await page.inject({
        method: "GET",
        url: "/subjects",
        headers: { host: "127.0.0.1" },
      });
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json<{ recordsCounted: number }>().recordsCounted).toBe(1);
    } finally {
      await page.close();
    }
  }, 60_000);

  it("/people is the staff screen on the admin's host and the site's list on the site's", async () => {
    const server = await build({ servingMode: "one-request", housekeeping: false });
    try {
      const get = (host: string) =>
        server.inject({ method: "GET", url: "/people", headers: { host, accept: BROWSER } });
      const staff = await get("localhost");
      expect(staff.statusCode, staff.body).toBe(200);
      expect(staff.body).toBe(readFileSync(join(dir, "index.html"), "utf8"));
      const site = await get("127.0.0.1");
      expect(site.statusCode, site.body).toBe(200);
      expect(site.body).toContain("People, families and organizations");
    } finally {
      await server.close();
    }
  }, 60_000);
});
