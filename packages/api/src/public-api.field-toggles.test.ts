// A site's field toggles on its public host (T-082b, D-164, D-026),
// through the real admin server: a field the site hides is left out of the
// record's page, its JSON and its JSON-LD (not just hidden by CSS), on that
// site only; a draft changes nothing until it is published; the public
// reader reads the toggles through one function and no table; OAI-PMH's
// reading (siteFieldToggles: false) keeps the organization's mapping.
// Every name and record is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId } from "@oculus/core";
import {
  checkPublicReaderConnection,
  grantPublicReaderRole,
  openDatabase,
  publicOutputMarker,
  readPublicRecord,
  sql,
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
const PUBLIC2 = "http://[::1]";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;
let onA1 = "";
let onA2 = "";

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const get = (url: string, accept: string, host = "127.0.0.1") =>
  app.inject({ method: "GET", url, headers: { host, accept } });

const root = () => ({ organizationId: w.a, actor: actorOf(w.root) });

async function hideOnA1(hidden: Record<string, string[]>, publish = true): Promise<void> {
  ok(await w.service.saveSiteFieldDisplayDraft(root(), w.a1, { hidden }, { expectedVersion: 0 }));
  if (publish) ok(await w.service.publishSiteDesign(root(), w.a1));
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t082b_reader_${newSiteId().slice(0, 8)}`;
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
  ok(
    await w.service.saveDublinCoreMapping(
      root(),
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
  onA1 = (await makeObject(w, w.a, w.a1, "An invented toggled lantern")).id;
  await publishAs(w, w.a, onA1);
  onA2 = (await makeObject(w, w.a, w.a2, "An invented second-site lantern")).id;
  await publishAs(w, w.a, onA2);
  dir = mkdtempSync(join(tmpdir(), "oculus-t082b-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t082b-files-"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC},${PUBLIC2}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1},${PUBLIC2}=${w.a2}`,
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

describe("a site's field toggles on its public pages", () => {
  it("leave a hidden field out of the page, the JSON and the JSON-LD, on that site only", async () => {
    const before = await get(`/records/${onA1}`, BROWSER);
    expect(before.statusCode).toBe(200);
    // The description reads first, in larger type (S-204).
    expect(before.body).toContain('<div class="item-description">');
    expect(before.body).toContain("Tin.");
    const marker = await publicOutputMarker(w.db, w.a);

    await hideOnA1({ "t-object": ["note"] });
    // The pass that keeps the public search is told, so its words leave that too (S-1762).
    expect(await publicOutputMarker(w.db, w.a)).not.toBe(marker);

    const page = await get(`/records/${onA1}`, BROWSER);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("An invented toggled lantern");
    expect(page.body).not.toContain("Tin.");
    expect(page.body).not.toContain('<div class="item-description">');
    // The rights statement always shows (it can't be hidden, D-164).
    expect(page.body).toContain("rightsstatements.org/vocab/InC/1.0/");
    const data = await get(`/records/${onA1}`, "application/json");
    expect(data.statusCode).toBe(200);
    const json = data.json<{ dublinCore: Record<string, unknown>; jsonLd: unknown }>();
    expect(json.dublinCore.description).toBeUndefined();
    expect(JSON.stringify(json)).not.toContain("Tin.");
    // The second site hides nothing: its record still shows the field.
    const other = await get(`/records/${onA2}`, BROWSER, "[::1]");
    expect(other.statusCode).toBe(200);
    expect(other.body).toContain("Tin.");
  });

  it("change nothing while only a draft, and show the field again once that is published", async () => {
    await hideOnA1({ "t-object": ["note"] });
    await hideOnA1({}, false);
    expect((await get(`/records/${onA1}`, BROWSER)).body).not.toContain("Tin.");
    ok(await w.service.publishSiteDesign(root(), w.a1));
    expect((await get(`/records/${onA1}`, BROWSER)).body).toContain("Tin.");
  });

  it("are read by the public reader through one function, which still holds no table privilege", async () => {
    await hideOnA1({ "t-object": ["note"] });
    const [mine] = await reader.rows<{ hidden: unknown }>(sql`
      SELECT public.public_site_hidden_fields(${w.a}::uuid, ${w.a1}::uuid, 't-object') AS hidden`);
    expect(mine?.hidden).toEqual(["note"]);
    for (const [org, site, template] of [
      [w.a, w.a2, "t-object"],
      [w.a, w.a1, "t-asset"],
      [w.b, w.a1, "t-object"],
      [w.a, w.b1, "t-object"],
    ] as const) {
      const [row] = await reader.rows<{ hidden: unknown }>(sql`
        SELECT public.public_site_hidden_fields(${org}::uuid, ${site}::uuid, ${template}) AS hidden`);
      expect([org, site, template, row?.hidden]).toEqual([org, site, template, []]);
    }
    await expect(
      reader.rows(sql`SELECT document FROM public.site_field_displays`),
    ).rejects.toMatchObject({ code: "42501" });
    expect(await checkPublicReaderConnection(reader)).toEqual([]);
  });

  it("are left out of OAI-PMH's reading, which follows the organization's mapping (D-026)", async () => {
    await hideOnA1({ "t-object": ["note"] });
    const site = await readPublicRecord(reader, w.a, w.a1, onA1 as never, {
      baseUrl: `${PUBLIC}/records/`,
    });
    expect(ok(site).dublinCore.description).toBeUndefined();
    expect(ok(site).oaiDcXml).not.toContain("Tin.");
    const feed = await readPublicRecord(reader, w.a, w.a1, onA1 as never, {
      baseUrl: `${PUBLIC}/records/`,
      siteFieldToggles: false,
    });
    expect(ok(feed).dublinCore.description).toEqual(["Tin."]);
    const bad = await readPublicRecord(reader, w.a, w.a1, onA1 as never, {
      baseUrl: `${PUBLIC}/records/`,
      siteFieldToggles: "no" as never,
    });
    expect(bad.ok ? [] : bad.issues.map((i) => i.code)).toEqual(["invalid_options"]);
  });
});
