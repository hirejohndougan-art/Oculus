// An organization's EAD settings over HTTP (S-071b): system managers read
// and replace them by version (`/api/organization/ead-settings`), every
// change is logged, and every export after a change, staff and public, EAD
// 2002 and EAD3, carries them in its header with how the file was made.
// Every record and person is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId, readEad, type RecordId } from "@oculus/core";
import {
  grantPublicReaderRole,
  insertTemplateVersion,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { CSRF_HEADER } from "./staff-api.js";
import {
  actorOf,
  ageSession,
  field,
  INC,
  fullSession,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const PATH = "/api/organization/ead-settings";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;
let fonds: RecordId;
const tokens: Record<string, string> = {};

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_s071b_reader_${newSiteId().slice(0, 8)}`;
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
    await insertTemplateVersion(w.db, {
      key: "t-dacs",
      organizationId: w.a,
      label: "Archival unit",
      appliesTo: ["archival_unit"],
      fields: [
        field("scope_and_content", "long_text", { label: "Scope and content" }),
        field("rights", "rights"),
      ],
    }),
  );
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-dacs",
      {
        entries: [
          { field: "rights", term: "rights" },
          { field: "scope_and_content", term: "description" },
        ],
      },
      { expectedVersion: 0 },
    ),
  );
  const made = ok(
    await w.service.createRecord(
      { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 },
      {
        kind: "archival_unit",
        level: "fonds",
        title: "Invented fonds",
        templateKey: "t-dacs",
        fields: {
          scope_and_content: "Public scope of the invented fonds.",
          rights: { uri: INC },
        },
      },
    ),
  );
  fonds = made.record.id;
  await publishAs(w, w.a, fonds);

  tokens.root = (await fullSession(w.db, w.root, w.a)).token;
  tokens.manager = (await fullSession(w.db, w.manager, w.a)).token;
  tokens.cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
  tokens.stranger = (await fullSession(w.db, w.stranger, w.b)).token;
  const stale = await fullSession(w.db, w.root, w.a);
  await ageSession(w.db, stale.sessionId, 11 * 60);
  tokens.stale = stale.token;

  dir = mkdtempSync(join(tmpdir(), "oculus-s071b-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-s071b-files-"));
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

async function call(
  method: "GET" | "PUT",
  as: string | undefined,
  options: { body?: unknown; csrf?: boolean; headers?: Record<string, string> } = {},
) {
  const token = as === undefined ? undefined : tokens[as];
  const headers: Record<string, string> = {
    host: "localhost",
    origin: ADMIN,
    ...(options.headers ?? {}),
  };
  if (token !== undefined) {
    headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
    if (method !== "GET" && options.csrf !== false)
      headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  }
  let payload: string | undefined;
  if (options.body !== undefined) {
    payload = JSON.stringify(options.body);
    headers["content-type"] = "application/json";
  }
  const res = await app.inject({
    method,
    url: PATH,
    headers,
    ...(payload === undefined ? {} : { payload }),
  });
  return {
    status: res.statusCode,
    etag: res.headers.etag,
    json: JSON.parse(res.body) as Record<string, unknown>,
  };
}

let clients = 0;
const download = (host: string, url: string, token?: string) =>
  app.inject({
    method: "GET",
    url,
    // A fresh client address each time: EAD exports are braked per address.
    remoteAddress: `10.1.${String(Math.floor(++clients / 250))}.${String(clients % 250)}`,
    headers: {
      host,
      ...(token === undefined ? {} : { cookie: `${OCULUS_COOKIES.session}=${token}` }),
    },
  });

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string; path: unknown[] }[]).map(
    (i) => `${i.path.join(".")}:${i.code}`,
  );

const FULL = {
  agencyCode: "US-TxAuHRH",
  countryCode: "US",
  agencyName: "Invented Historical Society",
  descriptionLanguage: { label: "English", code: "eng", scriptCode: "Latn" },
};
const NEW = { "if-none-match": "*" };

describe("the EAD settings (S-071b)", () => {
  it("before any are set: exports say how they were made, and nothing of an agency", async () => {
    for (const version of ["ead2002", "ead3"]) {
      const staff = await download(
        "localhost",
        `/api/records/${fonds}/ead?version=${version}`,
        tokens.cataloger,
      );
      const open = await download("127.0.0.1", `/records/${fonds}/ead?version=${version}`);
      for (const reply of [staff, open]) {
        expect([version, reply.statusCode]).toEqual([version, 200]);
        expect(reply.body).toMatch(
          /This finding aid was produced by Oculus on \d{4}-\d{2}-\d{2}T[\d:.]+Z\./,
        );
        expect(reply.body).not.toContain("mainagencycode");
        expect(reply.body).not.toContain("<agencycode>");
        const read = readEad(reply.body);
        if (!read.ok) throw new Error(JSON.stringify(read.issues));
        expect(read.value.findingAid.header.creation).toMatch(/^This finding aid was produced/);
      }
    }
  });

  it("are read and changed by system managers only, with CSRF, a recent sign-in and a version", async () => {
    expect((await call("GET", undefined)).status).toBe(401);
    expect((await call("PUT", undefined, { body: { settings: FULL }, headers: NEW })).status).toBe(
      401,
    );
    for (const who of ["manager", "cataloger", "stranger"]) {
      expect([who, (await call("GET", who)).status]).toEqual([who, 403]);
      const refused = await call("PUT", who, { body: { settings: FULL }, headers: NEW });
      expect([who, refused.status]).toEqual([who, 403]);
    }
    const first = await call("GET", "root");
    expect([first.status, first.json, first.etag]).toEqual([
      200,
      { settings: {}, version: 0, changedBy: null, changedAt: null },
      undefined,
    ]);
    expect(
      (await call("PUT", "root", { body: { settings: FULL }, headers: NEW, csrf: false })).status,
    ).toBe(403);
    const stale = await call("PUT", "stale", { body: { settings: FULL }, headers: NEW });
    expect([stale.status, stale.json]).toEqual([403, { error: "reauthentication_required" }]);
    expect((await call("PUT", "root", { body: { settings: FULL } })).status).toBe(428);
    expect((await call("GET", "root")).json.version).toBe(0);
  });

  it("refuses codes no file could carry, by field, and anything but { settings }", async () => {
    const bad = await call("PUT", "root", {
      headers: NEW,
      body: {
        settings: {
          agencyCode: "Texas",
          countryCode: "usa",
          descriptionLanguage: { label: "English", code: "en" },
        },
      },
    });
    expect(bad.status).toBe(422);
    expect(codes(bad)).toEqual([
      "settings.agencyCode:invalid_agency_code",
      "settings.countryCode:invalid_country_code",
      "settings.descriptionLanguage.code:invalid_language_code",
    ]);
    const extra = await call("PUT", "root", {
      headers: NEW,
      body: { settings: FULL, organizationId: w.b },
    });
    expect(extra.status).toBe(422);
    const unknown = await call("PUT", "root", {
      headers: NEW,
      body: { settings: { ...FULL, organizationId: w.b } },
    });
    expect(codes(unknown)).toEqual(["settings.organizationId:unknown_setting"]);
    expect((await call("GET", "root")).json.version).toBe(0);
  });

  it("once saved, every export carries them: staff and public, EAD 2002 and EAD3", async () => {
    const saved = await call("PUT", "root", { body: { settings: FULL }, headers: NEW });
    expect([saved.status, saved.etag]).toEqual([200, '"v1"']);
    expect(saved.json.settings).toEqual(FULL);
    expect(saved.json.changedBy).toBe(w.root);
    const read = await call("GET", "root");
    expect([read.etag, read.json]).toEqual(['"v1"', saved.json]);

    for (const version of ["ead2002", "ead3"]) {
      const staff = await download(
        "localhost",
        `/api/records/${fonds}/ead?version=${version}`,
        tokens.cataloger,
      );
      const open = await download("127.0.0.1", `/records/${fonds}/ead?version=${version}`);
      for (const reply of [staff, open]) {
        expect([version, reply.statusCode]).toEqual([version, 200]);
        const parsed = readEad(reply.body);
        if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
        const h = parsed.value.findingAid.header;
        expect([version, h.agencyCode, h.countryCode, h.publisher]).toEqual([
          version,
          "US-TxAuHRH",
          "US",
          "Invented Historical Society",
        ]);
        expect(h.descriptionLanguage).toEqual(FULL.descriptionLanguage);
        expect(h.creation).toMatch(/^This finding aid was produced by Oculus on /);
      }
      if (version === "ead2002") {
        expect(open.body).toMatch(/<eadid[^>]* countrycode="US"[^>]* mainagencycode="US-TxAuHRH"/);
      } else {
        expect(open.body).toContain("<agencycode>US-TxAuHRH</agencycode>");
        expect(open.body).toContain("<agencyname>Invented Historical Society</agencyname>");
      }
    }
    // The other organization's settings and exports are untouched.
    expect(
      await w.db.rows(sql`SELECT ead_settings_version AS v FROM public.organizations
        WHERE id = ${w.b}::uuid`),
    ).toEqual([{ v: 0 }]);
  });

  it("a change from an old version is refused (412); the next one is taken and logged", async () => {
    const old = await call("PUT", "root", {
      body: { settings: { countryCode: "MX" } },
      headers: NEW,
    });
    expect(old.status).toBe(412);
    const next = await call("PUT", "root", {
      body: { settings: { ...FULL, agencyName: "Invented Society", descriptionLanguage: null } },
      headers: { "if-match": '"v1"' },
    });
    expect([next.status, next.etag]).toEqual([200, '"v2"']);
    expect(next.json.settings).toEqual({
      agencyCode: "US-TxAuHRH",
      countryCode: "US",
      agencyName: "Invented Society",
    });
    const open = await download("127.0.0.1", `/records/${fonds}/ead`);
    expect(open.body).toContain("<publisher>Invented Society</publisher>");
    expect(open.body).not.toContain("langusage");
    expect(
      await w.db.rows(sql`SELECT version, agency_name AS name, language_name AS language,
          changed_by::text AS by
        FROM public.ead_settings_events WHERE organization_id = ${w.a}::uuid ORDER BY version`),
    ).toEqual([
      { version: 1, name: "Invented Historical Society", language: "English", by: w.root },
      { version: 2, name: "Invented Society", language: null, by: w.root },
    ]);
  });
});
