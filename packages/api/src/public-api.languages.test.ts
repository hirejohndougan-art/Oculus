// A public site's languages and the visitor's choice (T-139a4b, D-611): the
// page's `lang` and `dir` and its words follow `?lang=`, else the language
// the switcher kept in its cookie, else the browser's best, else the site's
// default, among the languages the site offers that have a reviewed catalog
// (Spanish, still a draft, only with OCULUS_PUBLIC_DRAFT_LANGUAGES=on, the
// reviewer's test install). The switcher is drawn only with two or more;
// its address keeps the choice and sends the visitor back on this host
// only. Item pages (drawn by the record route's hook) follow too. Every
// record is invented.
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
import { OCULUS_COOKIES } from "./cookies.js";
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
const OTHER = "http://127.0.0.1:4002";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const INC = "http://rightsstatements.org/vocab/InC/1.0/";
const COOKIE = OCULUS_COOKIES.language;

let w: World;
let reader: Database;
let readerRole: string;
let drafts: FastifyInstance;
let reviewed: FastifyInstance;
let dir: string;
let filesDir: string;
let recordId: string;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const get = (
  url: string,
  c: { app?: FastifyInstance; host?: string; cookie?: string; language?: string } = {},
) =>
  (c.app ?? drafts).inject({
    method: "GET",
    url,
    headers: {
      host: c.host ?? "127.0.0.1",
      accept: BROWSER,
      ...(c.cookie === undefined ? {} : { cookie: c.cookie }),
      ...(c.language === undefined ? {} : { "accept-language": c.language }),
    },
  });

const langOf = (body: string) => /<html\s+lang="([^"]+)"\s+dir="([^"]+)"/.exec(body)?.slice(1);

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_lang_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-lang-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-lang-files-"));
  const build = (draft: boolean) =>
    buildAdminServer({
      db: w.db,
      publicDb: reader,
      env: {
        NODE_ENV: "development",
        OCULUS_ORIGINS: `${ADMIN},${PUBLIC},${OTHER}`,
        OCULUS_ADMIN_ORIGIN: ADMIN,
        OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
        OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1},${OTHER}=${w.a2}`,
        OCULUS_FILES_DIR: filesDir,
        ...(draft ? { OCULUS_PUBLIC_DRAFT_LANGUAGES: "on" } : {}),
      },
      adminFiles: loadAdminFiles(dir),
      log: () => undefined,
    });
  drafts = await build(true);
  reviewed = await build(false);
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-object",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  recordId = await makeAs(
    w,
    w.a,
    w.a1,
    objectDraft("An invented depot photograph", { rights: { uri: INC } }),
  );
  await publishAs(w, w.a, recordId);
  ok(
    await w.service.saveSiteLanguages(
      { organizationId: w.a, actor: actorOf(w.root) },
      w.a1,
      { offered: ["en", "es"], default: "en" },
      { expectedVersion: 0 },
    ),
  );
}, 180_000);

afterAll(async () => {
  await drafts.close();
  await reviewed.close();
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

describe("a public site's languages (T-139a4b)", () => {
  it("shows the site's default, else the browser's best it offers", async () => {
    const plain = await get("/");
    expect(plain.statusCode, plain.body).toBe(200);
    expect(langOf(plain.body)).toEqual(["en", "ltr"]);
    expect(plain.body).toContain("Skip to the main content");
    const spanish = await get("/", { language: "es-MX,en;q=0.5" });
    expect(langOf(spanish.body)).toEqual(["es", "ltr"]);
    expect(spanish.body).toContain("Saltar al contenido principal");
    // A language the site doesn't offer: its default.
    expect(langOf((await get("/", { language: "fr" })).body)).toEqual(["en", "ltr"]);
  });

  it("follows ?lang= first, then the switcher's cookie", async () => {
    expect(langOf((await get("/browse?lang=es")).body)).toEqual(["es", "ltr"]);
    expect(langOf((await get("/?lang=fr", { language: "es" })).body)).toEqual(["es", "ltr"]);
    const kept = `${COOKIE}=es`;
    expect(langOf((await get("/", { cookie: kept })).body)).toEqual(["es", "ltr"]);
    expect(langOf((await get("/?lang=en", { cookie: kept, language: "es" })).body)).toEqual([
      "en",
      "ltr",
    ]);
    // A cookie for a language the site doesn't offer is passed over.
    expect(langOf((await get("/", { cookie: `${COOKIE}=fr` })).body)).toEqual(["en", "ltr"]);
    // Two `lang`s decide nothing.
    expect(langOf((await get("/?lang=es&lang=es")).body)).toEqual(["en", "ltr"]);
  });

  it("draws the switcher, each language in its own words, the one shown marked", async () => {
    const page = await get("/browse?page=1&lang=es");
    const back = encodeURIComponent("/browse?page=1");
    const flat = page.body.replace(/\s+/g, " ");
    expect(flat).toContain('<nav class="site-nav site-languages" aria-label="Idioma" >');
    const links = [...flat.matchAll(/<a href="\/site\/language([^"]*)"([^>]*)>([^<]*)<\/a/g)].map(
      (m) => [m[1], m[2]?.trim(), m[3]?.trim()],
    );
    expect(links).toEqual([
      [`?lang=en&amp;return=${back}`, 'hreflang="en" lang="en"', "English"],
      [`?lang=es&amp;return=${back}`, 'hreflang="es" lang="es" aria-current="true"', "Español"],
    ]);
  });

  it("keeps the choice in a small cookie and sends the visitor back on this host only", async () => {
    const chose = await get(
      `/site/language?lang=es&return=${encodeURIComponent("/browse?page=2")}`,
    );
    expect(chose.statusCode).toBe(303);
    expect(chose.headers.location).toBe("/browse?page=2");
    const set = String(chose.headers["set-cookie"]);
    expect(set).toContain(`${COOKIE}=es`);
    expect(set).toContain("Max-Age=31536000");
    expect(set).toContain("Secure");
    expect(set).toContain("HttpOnly");
    const away = await get("/site/language?lang=en&return=%2F%2Fevil.example%2F");
    expect([away.statusCode, away.headers.location]).toEqual([303, "/"]);
    for (const bad of [
      "/site/language?lang=fr&return=%2F",
      "/site/language?lang=ES&return=%2F",
      "/site/language?return=%2F",
      "/site/language?lang=es&lang=en&return=%2F",
    ]) {
      const refused = await get(bad);
      expect([bad, refused.statusCode, refused.headers["set-cookie"]]).toEqual([
        bad,
        404,
        undefined,
      ]);
    }
  });

  it("shows an item page in the visitor's language", async () => {
    const item = await get(`/records/${recordId}`, { cookie: `${COOKIE}=es` });
    expect(item.statusCode, item.body).toBe(200);
    expect(langOf(item.body)).toEqual(["es", "ltr"]);
    expect(item.body).toContain("Español");
  });

  it("a site that never chose offers English alone, with no switcher", async () => {
    const other = await get("/", {
      host: "127.0.0.1:4002",
      language: "es",
      cookie: `${COOKIE}=es`,
    });
    expect(other.statusCode, other.body).toBe(200);
    expect(langOf(other.body)).toEqual(["en", "ltr"]);
    expect(other.body).not.toContain("site-languages");
    expect(
      (await get("/site/language?lang=es&return=%2F", { host: "127.0.0.1:4002" })).statusCode,
    ).toBe(404);
  });

  it("never offers a draft catalog without the reviewer's setting", async () => {
    const page = await get("/?lang=es", { app: reviewed, language: "es", cookie: `${COOKIE}=es` });
    expect(page.statusCode, page.body).toBe(200);
    expect(langOf(page.body)).toEqual(["en", "ltr"]);
    expect(page.body).not.toContain("site-languages");
    expect((await get("/site/language?lang=es&return=%2F", { app: reviewed })).statusCode).toBe(
      404,
    );
  });
  it("tells search engines about the page in each language, and says which it is in (S-448)", async () => {
    const page = await get(`/records/${recordId}?lang=es`);
    expect(page.statusCode, page.body).toBe(200);
    expect(page.headers["content-language"]).toBe("es");
    const alternates = [
      ...page.body.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g),
    ].map((m) => [m[1], m[2]]);
    const own = `${PUBLIC}/records/${recordId}`;
    expect(alternates).toEqual([
      ["en", `${own}?lang=en`],
      ["es", `${own}?lang=es`],
      ["x-default", own],
    ]);
    // A site with one language: neither.
    const other = await get("/", { host: "127.0.0.1:4002" });
    expect(other.headers["content-language"]).toBeUndefined();
    expect(other.body).not.toContain('rel="alternate" hreflang');
  });

  it("keeps the visitor's language on a form sent by POST, after its body is read (S-448)", async () => {
    const sent = await drafts.inject({
      method: "POST",
      url: `/site/messages/${recordId}`,
      headers: {
        host: "127.0.0.1",
        origin: PUBLIC,
        accept: BROWSER,
        cookie: `${COOKIE}=es`,
        "content-type": "application/x-www-form-urlencoded",
      },
      payload: new URLSearchParams({ name: "Invented Visitor" }).toString(),
    });
    expect(sent.headers["content-type"], sent.body).toMatch(/^text\/html/);
    expect(langOf(sent.body)).toEqual(["es", "ltr"]);
  });
});

describe("a record's values in several languages (S-468)", () => {
  it("shows each in the visitor's language, else the site's, on its page and in lists", async () => {
    const me = { organizationId: w.a, actor: actorOf(w.root) };
    const field = (key: string, extra: object = {}) => ({
      key,
      label: key.replace(/_/g, " "),
      kind: "text",
      required: false,
      repeatable: false,
      visibility: "public",
      inherited: false,
      ...extra,
    });
    const inSpanish = (of: string) => ({ translationOf: { field: of, language: "es" } });
    ok(
      await w.service.saveTemplate(
        me,
        {
          key: "t-translated",
          label: "Translated",
          appliesTo: ["object"],
          fields: [
            field("rights", { kind: "rights" }),
            field("title_es", inSpanish("@title")),
            field("about"),
            field("about_es", inSpanish("about")),
            field("medium"),
            field("medium_es", inSpanish("medium")),
            field("secret", { visibility: "staff" }),
            field("secret_es", { visibility: "staff", ...inSpanish("secret") }),
          ],
        },
        { expectedVersion: 0 },
      ),
    );
    ok(
      await w.service.saveDublinCoreMapping(
        me,
        "t-translated",
        {
          entries: [
            { field: "rights", term: "rights" },
            { field: "about", term: "description" },
            { field: "medium", term: "medium" },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
    const id = await makeAs(w, w.a, w.a1, {
      kind: "object",
      templateKey: "t-translated",
      title: "An invented bell",
      fields: {
        rights: { uri: INC },
        title_es: "Una campana inventada",
        about: "Rung at noon.",
        about_es: "Sonaba al mediodía.",
        medium: "Bronze",
        secret: "Kept in room 2.",
        secret_es: "Guardada en la sala 2.",
      },
    });
    await publishAs(w, w.a, id);
    const spanish = (await get(`/records/${id}?lang=es`)).body;
    expect(spanish).toMatch(/<h1[^>]*>\s*Una campana inventada/);
    expect(spanish).toContain("Sonaba al mediodía.");
    expect(spanish).not.toContain("Rung at noon.");
    // Not translated: as it is.
    expect(spanish).toContain("Bronze");
    const english = (await get(`/records/${id}`)).body;
    expect(english).toMatch(/<h1[^>]*>\s*An invented bell/);
    expect(english).toContain("Rung at noon.");
    expect(english).not.toContain("Sonaba");
    // Listed once the background pass has seen it.
    await writeOaiStamps(w.db, w.a, w.a1, new Map([[id, "0".repeat(64)]]));
    expect((await get("/browse?lang=es")).body).toContain("Una campana inventada");
    expect((await get("/browse")).body).toContain("An invented bell");
    // The data has both, each with its language, and never the staff ones.
    const data = await drafts.inject({
      method: "GET",
      url: `/records/${id}`,
      headers: { host: "127.0.0.1", accept: "application/json" },
    });
    const { dublinCore, jsonLd } = data.json<{
      dublinCore: Record<string, string[]>;
      jsonLd: Record<string, unknown>;
    }>();
    expect(dublinCore.title).toEqual(["An invented bell"]);
    expect(jsonLd["dcterms:title"]).toEqual([
      "An invented bell",
      { "@value": "Una campana inventada", "@language": "es" },
    ]);
    expect(spanish + english + data.body).not.toMatch(/Guardada|Kept in room/);
  });
});
