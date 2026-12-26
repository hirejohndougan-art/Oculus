// The Exhibits page (T-207e, D-1060) through the real admin server: every
// published exhibit is listed, one nobody published is named nowhere, and a
// site can hide the page. Every name is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId } from "@oculus/core";
import { startingMainPage } from "@oculus/core/blueprint";
import {
  grantPublicReaderRole,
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
import { actorOf, makeWorld, ok, type World } from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;

async function onServer(statement: string): Promise<void> {
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction(async (q: Queryable) => {
      await q.rows(sql`SELECT set_config('oculus_test.role', ${readerRole}, true),
                              set_config('oculus_test.statement', ${statement}, true)`);
      await q.execute(sql`DO $$ BEGIN
        EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
      END $$`);
    });
  } finally {
    await server.close();
  }
}

const get = (url: string, accept = BROWSER) =>
  app.inject({ method: "GET", url, headers: { host: "127.0.0.1", accept } });
const as = () => ({ organizationId: w.a, actor: actorOf(w.root) });

/** Publishes one, saying yes to what Oculus warns of (each new one has a "First page"). */
async function publish(id: string): Promise<void> {
  const asked = await w.service.publishSiteExhibit(as(), w.a1, id);
  if (asked.ok) return;
  const confirm = asked.issues.map((i) => ({ code: i.path[1], key: i.path[2] }));
  ok(await w.service.publishSiteExhibit(as(), w.a1, id, { confirm }));
}

/** Starts an exhibit, gives it these words, and publishes it if asked to. */
async function exhibit(title: string, more: object = {}, live = true): Promise<string> {
  const made = ok(await w.service.startSiteExhibit(as(), w.a1, title));
  if (Object.keys(more).length > 0) {
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        exhibits: [{ ...made.exhibit, ...more }],
        versions: { [made.id]: made.version },
      }),
    );
  }
  if (live) await publish(made.id);
  return made.id;
}

/** Hides or shows the page, and publishes that. */
async function hide(what: "hide" | "show"): Promise<void> {
  ok(await w.service.saveSitePageChanges(as(), w.a1, { [what]: ["exhibits"], versions: {} }));
  ok(await w.service.publishSiteDesign(as(), w.a1));
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t207e_reader_${newSiteId().slice(0, 8)}`;
  await onServer("CREATE ROLE %I LOGIN");
  await w.db.transaction((q) => grantPublicReaderRole(q, readerRole));
  const url = new URL(w.testDb.url);
  url.username = readerRole;
  reader = openDatabase(url.toString(), { max: 2 });
  dir = mkdtempSync(join(tmpdir(), "oculus-t207e-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t207e-files-"));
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
  await onServer("DROP ROLE IF EXISTS %I");
});

describe("the Exhibits page (T-207e)", () => {
  it("says there are none, and answers only a browser", async () => {
    const page = await get("/exhibits");
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("<h1>Exhibits</h1>");
    expect(page.body).toContain("No exhibits have been published here yet.");
    expect((await get("/exhibits", "application/json")).statusCode).toBe(404);
  });

  it("lists what is published, as text, and never what isn't", async () => {
    const rails = await exhibit("Rails <b> & depots", {
      summary: "How the <i>railroad</i> came.",
      opensOn: "2026-03-01",
      closesOn: "2199-06-30",
    });
    await exhibit("The unseen show", { summary: "Nobody may know." }, false);
    const { body } = await get("/exhibits/");
    expect(body.replaceAll(/\s+/g, " ")).toContain(
      '<a href="/exhibits/rails-b-depots">Rails &lt;b&gt; &amp; depots</a>',
    );
    expect(body).toContain("How the &lt;i&gt;railroad&lt;/i&gt; came.");
    expect(body).toContain("On view 1 March 2026 to 30 June 2199");
    expect(body).not.toMatch(/unseen|nobody may/i);
    // What the draft of a published one says stays unseen too.
    const now = ok(await w.service.readSiteExhibit(as(), w.a1, rails));
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        exhibits: [{ ...now.exhibit, title: "Renamed in secret" }],
        versions: { [rails]: now.version },
      }),
    );
    expect((await get("/exhibits")).body).not.toContain("Renamed in secret");
    // Taken down, it leaves the list.
    ok(await w.service.unpublishSiteExhibit(as(), w.a1, rails));
    expect((await get("/exhibits")).body).toContain("No exhibits have been published here yet.");
    ok(await w.service.publishSiteExhibit(as(), w.a1, rails));
    expect((await get("/exhibits")).body).toContain("Renamed in secret");
  });

  it("is hidden when the site hides it, the exhibits themselves staying where they are", async () => {
    await hide("hide");
    const nowhere = await get("/no-such-place");
    const answer = await get("/exhibits");
    expect(answer.statusCode).toBe(404);
    expect(answer.body).toBe(nowhere.body);
    expect((await get("/exhibits/rails-b-depots")).statusCode).toBe(200);
    await hide("show");
    expect((await get("/exhibits")).statusCode).toBe(200);
  });

  it("has a page for each fifty, and none past the last", async () => {
    for (let n = 1; n <= 50; n += 1) await exhibit(`Case ${String(n)}`);
    const first = (await get("/exhibits")).body;
    expect(first).toContain('href="/exhibits?page=2"');
    expect(first).not.toContain(">Case 50<");
    const second = await get("/exhibits?page=2");
    expect(second.body).toContain(">Case 50<");
    for (const past of ["3", "0", "01", "x", "1&page=2"])
      expect([past, (await get(`/exhibits?page=${past}`)).statusCode]).toEqual([past, 404]);
  }, 60_000);
});

describe("an exhibit's main page as Oculus starts it (T-207e)", () => {
  it("lists its pages where the element is, once, and keeps the element", async () => {
    const id = await exhibit("Lamps of the harbour");
    const flat = (body: string) => body.replaceAll(/\s+/g, " ");
    const { exhibit: now } = ok(await w.service.readSiteExhibit(as(), w.a1, id));
    const page = flat((await get("/exhibits/lamps-of-the-harbour")).body);
    expect(page.match(/In this exhibit/g)).toHaveLength(1);
    expect(page).toContain('<a href="/exhibits/lamps-of-the-harbour/first-page">First page</a>');
    const main = ok(await w.service.readSitePage(as(), w.a1, now.coverPageId));
    const document = main.document as ReturnType<typeof startingMainPage>;
    const [section] = document.blueprint?.elements ?? [];
    const column = section?.elements[0] as { readonly elements: readonly object[] };
    const [intro, list] = column.elements;
    const save = (elements: readonly unknown[]) =>
      w.service.saveSitePageChanges(as(), w.a1, {
        pages: [
          {
            ...document,
            blueprint: { v: 1, elements: [{ ...section, elements: [{ ...column, elements }] }] },
          },
        ],
        versions: { [document.id]: main.version },
      });
    const refused = await save([intro]);
    expect(refused.ok ? [] : refused.issues.map((i) => i.code)).toContain("locked_element");
    // Moved first, with words of its own: it is drawn there.
    ok(await save([{ ...list, settings: { heading: "Rooms <1>" } }, intro]));
    await publish(id);
    const moved = flat((await get("/exhibits/lamps-of-the-harbour")).body);
    expect(moved).toContain("<h2>Rooms &lt;1&gt;</h2>");
    expect(moved).not.toContain("In this exhibit");
    expect(moved.indexOf("Rooms &lt;1")).toBeLessThan(moved.indexOf("[Say in a few"));
    // On any other page the element shows nothing.
    const first = flat((await get("/exhibits/lamps-of-the-harbour/first-page")).body);
    expect(first).not.toContain("Rooms");
  });

  it("gives two of one name addresses of their own, and refuses one with no name", async () => {
    await exhibit("Lamps of the harbour");
    expect((await get("/exhibits/lamps-of-the-harbour-2")).statusCode).toBe(200);
    const none = await w.service.startSiteExhibit(as(), w.a1, "  ");
    expect(none.ok).toBe(false);
  });
});
