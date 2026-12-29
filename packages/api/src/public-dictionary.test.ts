// A site's public dictionary (T-175b) on its public host: the dictionary
// entries the site shows (the dictionary-entry template), A to Z, by
// language, each with its part of speech, pronunciation, translations and
// other spellings from its public output, never a staff-only value or an
// unpublished word, every value escaped; the first letters as plain links;
// the word lists holding them; a recording played by the browser's own
// player; a page only. Every word here is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PARTS_OF_SPEECH, newSiteId } from "@oculus/core";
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
import { dictionaryHref, dictionaryPage, byLanguage } from "./public-dictionary.js";
import { lookOf } from "./public-pages.js";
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
  readerRole = `oculus_t175b_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-t175b-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t175b-files-"));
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

describe("a site's dictionary (T-175b)", () => {
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    ok(
      await insertTemplateVersion(w.db, {
        key: "dictionary-entry",
        organizationId: w.a,
        label: "Word or phrase",
        appliesTo: ["archival_unit"],
        fields: [
          field("rights", "rights"),
          field("language", "text"),
          field("part_of_speech", "list", { options: PARTS_OF_SPEECH }),
          field("pronunciation", "text"),
          field("translations", "text", { repeatable: true }),
          field("variants", "text", { repeatable: true }),
          field("staff_notes", "text", { visibility: "staff" }),
        ],
      }),
    );
    ok(
      await insertTemplateVersion(w.db, {
        key: "word-list",
        organizationId: w.a,
        label: "Word list",
        appliesTo: ["archival_unit"],
        fields: [field("rights", "rights")],
      }),
    );
    for (const key of ["dictionary-entry", "word-list"]) {
      ok(
        await w.service.saveDublinCoreMapping(
          { organizationId: w.a, actor: actorOf(w.root) },
          key,
          {
            entries: [
              { field: "rights", term: "rights" },
              ...(key === "word-list" ? [] : [{ field: "language", term: "language" as const }]),
            ],
          },
          { expectedVersion: 0 },
        ),
      );
    }
    const unit = async (
      title: string,
      templateKey: string,
      fields: Record<string, unknown>,
      parentId?: string,
      publish = true,
    ) => {
      const id = await makeAs(w, w.a, w.a1, {
        kind: "archival_unit",
        level: templateKey === "word-list" ? "series" : "item",
        title,
        templateKey,
        ...(parentId === undefined ? {} : { parentId }),
        fields: { rights: { uri: INC }, ...fields },
      });
      if (publish) await publishAs(w, w.a, id);
      return id;
    };
    ids.list = await unit("Invented <kitchen> words", "word-list", {});
    ids.abuela = await unit(
      "abuela",
      "dictionary-entry",
      {
        language: "Spanish",
        part_of_speech: "noun",
        pronunciation: "aˈβwe.la",
        translations: ["English: grandmother <dear>"],
        variants: ["agüela"],
        staff_notes: "Ask about the secret spelling",
      },
      ids.list,
    );
    ids.babicka = await unit(
      "babička",
      "dictionary-entry",
      { language: "Czech", part_of_speech: "noun", translations: ["English: grandmother"] },
      ids.list,
    );
    ids.brot = await unit("Brot", "dictionary-entry", {
      language: "German",
      translations: ["English: bread"],
    });
    ids.draft = await unit(
      "Arbeit",
      "dictionary-entry",
      { language: "German", translations: ["English: work, a draft"] },
      undefined,
      false,
    );
    const stamps = new Map<string, string>();
    let n = 1;
    // Its capital is two characters: its letter stays as it is written (S-1563).
    ids.caron = await unit("ǰaku", "dictionary-entry", { language: "Invented" });
    for (const key of ["list", "abuela", "babicka", "brot", "caron"]) {
      const id = ids[key];
      if (id !== undefined) stamps.set(id, (n++).toString(16).padStart(64, "0"));
    }
    await writeOaiStamps(w.db, w.a, w.a1, stamps);
  });

  it("lists the words by language with their public parts, escaped, and the word lists", async () => {
    const page = await get("/dictionary", BROWSER);
    expect(page.statusCode).toBe(200);
    const body = page.body;
    expect(body).not.toMatch(/<script/i);
    // Languages A to Z, each with its words.
    const czech = body.indexOf("<h2>Czech</h2>");
    const german = body.indexOf("<h2>German</h2>");
    const spanish = body.indexOf("<h2>Spanish</h2>");
    expect(czech).toBeGreaterThan(0);
    expect(german).toBeGreaterThan(czech);
    expect(spanish).toBeGreaterThan(german);
    expect(body.indexOf("babička")).toBeGreaterThan(czech);
    expect(body).toContain(`<a href="/records/${ids.abuela ?? ""}">abuela</a>`);
    expect(body).toContain("Noun · aˈβwe.la");
    expect(body).toContain("English: grandmother &lt;dear&gt;");
    expect(body).toContain("Also written: agüela");
    // Never a staff-only value or an unpublished word.
    expect(body).not.toContain("secret spelling");
    expect(body).not.toContain("Arbeit");
    // The word list that holds them.
    expect(body).toContain(
      `<a href="/records/${ids.list ?? ""}">Invented &lt;kitchen&gt; words</a>`,
    );
    // The first letters as plain links, All marked as the page shown.
    expect(body).toMatch(/<a href="\/dictionary"\s+aria-current="page"\s*>All<\/a/u);
    for (const l of ["A", "B"]) {
      expect(body).toMatch(new RegExp(`<a href="/dictionary\\?letter=${l}"\\s*>${l}</a>`, "u"));
    }
  });

  it("shows one letter's words, and nothing for a letter without any", async () => {
    const b = await get("/dictionary?letter=b", BROWSER);
    expect(b.statusCode).toBe(200);
    expect(b.body).toContain("Dictionary: B");
    expect(b.body).toContain("babička");
    expect(b.body).toContain("Brot");
    expect(b.body).not.toContain(">abuela<");
    expect(b.body).toMatch(/<a href="\/dictionary\?letter=B"\s+aria-current="page"\s*>B<\/a>/u);
    const z = await get("/dictionary?letter=Z", BROWSER);
    expect(z.statusCode).toBe(200);
    expect(z.body).toContain("No words start with Z.");
    // Every letter the page links to answers with its words.
    const all = (await get("/dictionary", BROWSER)).body;
    expect(all).toContain(`<a href="/dictionary?letter=${encodeURIComponent("ǰ")}"`);
    const caron = await get(`/dictionary?letter=${encodeURIComponent("ǰ")}`, BROWSER);
    expect(caron.statusCode).toBe(200);
    expect(caron.body).toContain("ǰaku");
  });

  it("refuses what isn't a page, a bad letter or a page past the last", async () => {
    expect((await get("/dictionary")).statusCode).toBe(404);
    expect((await get("/dictionary?letter=ab", BROWSER)).statusCode).toBe(404);
    expect((await get("/dictionary?letter=%20", BROWSER)).statusCode).toBe(404);
    expect((await get("/dictionary?letter=a&letter=b", BROWSER)).statusCode).toBe(404);
    expect((await get("/dictionary?page=2", BROWSER)).statusCode).toBe(404);
    expect((await get("/dictionary?page=x", BROWSER)).statusCode).toBe(404);
  });
});

describe("the dictionary page, drawn (T-175b)", () => {
  const look = lookOf(
    { siteName: "Invented Society", theme: null, adjustments: null, logo: null },
    false,
    0,
  );

  it("plays a word's recording with the browser's player, and keeps the letter in page links", () => {
    const words = Array.from({ length: 2 }, (_, n) => ({
      id: `00000000-0000-4000-8000-00000000000${String(n + 1)}`,
      title: n === 0 ? "kuchen" : "<kaffee>",
      language: "German",
      ...(n === 0
        ? { recording: { fileId: "00000000-0000-4000-8000-0000000000f1", mediaType: "audio/mpeg" } }
        : {}),
    }));
    const page = dictionaryPage(look, words, {
      page: 2,
      pages: 3,
      letter: "K",
      letters: ["K"],
      lists: [],
    });
    const squashed = page.body.replace(/\s+/gu, " ");
    expect(squashed).toContain(
      '<audio controls preload="none" src="/records/00000000-0000-4000-8000-000000000001/files/00000000-0000-4000-8000-0000000000f1/play" aria-label="Listen to kuchen" >',
    );
    expect(page.body).toContain("&lt;kaffee&gt;");
    expect(page.body).toContain("Dictionary: K, page 2");
    expect(page.body).toContain('href="/dictionary?letter=K&amp;page=3"');
    expect(page.body).not.toMatch(/<script/i);
  });

  it("makes addresses and groups words by language, unnamed last", () => {
    expect(dictionaryHref(undefined)).toBe("/dictionary");
    expect(dictionaryHref("Č", 2)).toBe("/dictionary?letter=%C4%8C&page=2");
    const groups = byLanguage([
      { id: "1", title: "a" },
      { id: "2", title: "b", language: "Spanish" },
      { id: "3", title: "c", language: "Czech" },
      { id: "4", title: "d", language: "Spanish" },
    ]);
    expect(groups.map(([name, list]) => [name, list.map((w) => w.id)])).toEqual([
      ["Czech", ["3"]],
      ["Spanish", ["2", "4"]],
      [undefined, ["1"]],
    ]);
  });
});

describe("the Dictionary hidden (T-205a)", () => {
  it("answers as page not found, and comes back when it is shown again", async () => {
    const missing = await get("/no-such-page", BROWSER);
    await hideStandardPages(w, ["dictionary"]);
    for (const url of ["/dictionary", "/dictionary?letter=A"]) {
      const r = await get(url, BROWSER);
      expect([url, r.statusCode, r.body]).toEqual([url, 404, missing.body]);
    }
    await hideStandardPages(w, []);
    expect((await get("/dictionary", BROWSER)).statusCode).toBe(200);
  });
});
