// Public forms posted by a real browser (S-677). A page sent with
// `Referrer-Policy: no-referrer` makes Chromium post its form with
// `Origin: null`, which the Origin check (origin.ts) refuses with 403; the
// other tests set the Origin header themselves, so only a browser shows it.
// Here Chromium (Playwright's) opens the real admin server's public host and
// sends, by clicking, a site page's form, the visitor sign-in's email form
// and a site's password form, each of which must get past the Origin check.
// Every name, address and password is invented.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword, newSiteId } from "@oculus/core";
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
import { createMailer } from "./mail.js";
import { FORM_LIMITS } from "./site-form-page.js";
import { actorOf, makeWorld, ok, type World } from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const CONTACT = "4b6e1f2a-7c3d-4e5f-9a0b-1c2d3e4f5a6b";
const SITE_PASSWORD = "lantern quarry meadow 1911";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance | undefined;
let browser: Browser | undefined;
let dir: string;
let filesDir: string;
let publicOrigin: string;
let shift = 0;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

/**
 * The browser, chosen as the end-to-end tests choose it (playwright.config.ts):
 * OCULUS_E2E_BROWSER if set; else Playwright's own Chromium if downloaded;
 * else a system Chrome or Chromium at a usual path.
 */
function chooseBrowser(): string | undefined {
  const given = process.env.OCULUS_E2E_BROWSER;
  if (given !== undefined && given !== "") return given;
  if (existsSync(chromium.executablePath())) return undefined;
  return ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) =>
    existsSync(p),
  );
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        resolve(typeof address === "object" && address !== null ? address.port : 0);
      });
    });
  });
}

/** A new tab whose every wait gives up after ten seconds. */
async function newPage(): Promise<Page> {
  if (browser === undefined) throw new Error("no browser");
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  return page;
}

/** Clicks `button` and answers the status of the form's POST (after any redirect, the first one). */
async function postedStatus(page: Page, action: string, button: string): Promise<number> {
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(action)),
    page.getByRole("button", { name: button }).click(),
  ]);
  await page.waitForLoadState();
  return response.status();
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_s677_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-s677-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-s677-files-"));
  const port = await freePort();
  publicOrigin = `http://127.0.0.1:${String(port)}`;
  const mailer = createMailer({
    transport: { sender: "smtp", send: () => Promise.resolve() },
    adminOrigin: ADMIN,
    production: false,
    log: () => undefined,
  });
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    mailer,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${publicOrigin}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${publicOrigin}=${w.a1}`,
      OCULUS_FILES_DIR: filesDir,
    },
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
    formClock: () => Date.now() + shift,
  });
  const as = { organizationId: w.a, actor: actorOf(w.root) };
  const draft = ok(await w.service.readSiteDesignDraft(as, w.a1));
  ok(
    await w.service.saveSitePagesDraft(
      as,
      w.a1,
      {
        pages: [
          {
            id: CONTACT,
            title: "Contact",
            address: "/contact",
            blocks: [{ type: "form", kind: "contact", intro: "Write to the invented society." }],
          },
        ],
      },
      { expectedVersion: draft.pages?.version ?? 0 },
    ),
  );
  ok(await w.service.publishSiteDesign(as, w.a1));
  ok(await w.service.setVisitorSignIn(as, w.a1, { on: true }));
  await app.listen({ host: "127.0.0.1", port });
  const executablePath = chooseBrowser();
  browser = await chromium.launch(executablePath === undefined ? {} : { executablePath });
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await app?.close();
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

describe("a public form posted by a real browser", () => {
  it("a site page's form is taken, not refused by the Origin check", async () => {
    const page = await newPage();
    try {
      const shown = await page.goto(`${publicOrigin}/contact`);
      expect(shown?.headers()["referrer-policy"]).toBe("same-origin");
      await page.locator("#f-name").fill("Invented Visitor");
      await page.locator("#f-email").fill("visitor@example.org");
      await page.locator("#f-message").fill("Do you hold the invented mill's ledgers?");
      shift += FORM_LIMITS.minFillSeconds * 1000;
      expect(await postedStatus(page, `/site/forms/${CONTACT}`, "Send")).toBe(200);
      await expect
        .poll(() => page.getByRole("heading", { level: 1, name: "Thank you" }).count())
        .toBe(1);
    } finally {
      await page.close();
    }
  });

  it("the visitor sign-in's email form is taken, not refused", async () => {
    const page = await newPage();
    try {
      const shown = await page.goto(`${publicOrigin}/site/account`);
      expect(shown?.status()).toBe(200);
      expect(shown?.headers()["referrer-policy"]).toBe("same-origin");
      await page.locator("#v-email").fill("reader@invented.example");
      const status = await postedStatus(
        page,
        "/site/account/code",
        await page.locator('form[action="/site/account/code"] button').innerText(),
      );
      expect(status).toBe(303);
      // The page that asks for the emailed code, itself a form that posts.
      await expect.poll(() => page.locator('form[action="/site/account/sign-in"]').count()).toBe(1);
    } finally {
      await page.close();
    }
  });

  it("a site's password form opens the site, not refused", async () => {
    const hash = await hashPassword(SITE_PASSWORD);
    await w.db.execute(sql`
      INSERT INTO public.site_passwords (organization_id, site_id, password_hash, version, set_by)
      VALUES (${w.a}::uuid, ${w.a1}::uuid, ${hash}, 1, ${w.root}::uuid)
      ON CONFLICT (organization_id, site_id) DO UPDATE SET password_hash = EXCLUDED.password_hash`);
    const now = await readPublicAccess(w.db, w.a, w.a1);
    const done = await w.db.transaction((tx) =>
      writePublicAccess(tx, w.a, w.a1, "password", now?.version ?? 0, w.root),
    );
    expect(done.ok).toBe(true);
    const page = await newPage();
    try {
      const shown = await page.goto(`${publicOrigin}/contact`);
      expect(shown?.status()).toBe(403);
      expect(shown?.headers()["referrer-policy"]).toBe("same-origin");
      await page.locator("#site-password").fill(SITE_PASSWORD);
      const status = await postedStatus(
        page,
        "/site/unlock",
        await page.locator('form[action="/site/unlock"] button').innerText(),
      );
      expect(status).toBe(303);
      await expect.poll(() => page.locator('form[action^="/site/forms/"]').count()).toBe(1);
    } finally {
      await page.close();
    }
  });
});
