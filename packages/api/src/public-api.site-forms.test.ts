// Forms on a site's pages, drawn and taken on its public host (T-088h2,
// D-173) through the real admin server: the form drawn without script with
// its fields, labels and seal, every value as text; a post taken once and
// stored for the site's managers; refused (honeypot, too soon, a broken or
// another page's seal, problems by field, per-address count) with nothing
// stored and what was typed kept; a draft's form or a page without one
// never taken; a cross-origin post refused. Every name, address and
// message is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newRecordId, newSiteId } from "@oculus/core";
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
import { FORM_LIMITS } from "./site-form-page.js";
import { actorOf, makeWorld, ok, type World } from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const CONTACT = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const PLAIN = "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;
let now = 1_800_000_000_000;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const get = (url: string) =>
  app.inject({ method: "GET", url, headers: { host: "127.0.0.1", accept: BROWSER } });

/** Posts the form fields to a page's form, as a browser does, from `ip`. */
const post = (
  pageId: string,
  fields: Record<string, string>,
  ip = "198.51.100.7",
  origin = PUBLIC,
) =>
  app.inject({
    method: "POST",
    url: `/site/forms/${pageId}`,
    remoteAddress: ip,
    headers: {
      host: "127.0.0.1",
      origin,
      accept: BROWSER,
      "content-type": "application/x-www-form-urlencoded",
    },
    payload: new URLSearchParams(fields).toString(),
  });

/** The seal drawn on the page at `path`. */
async function sealOf(path: string): Promise<string> {
  const page = await get(path);
  const match = /name="t" value="([^"]+)"/.exec(page.body);
  if (match?.[1] === undefined) throw new Error(`no form on ${path}`);
  return match[1];
}

const GOOD = {
  "f.name": "Invented Visitor",
  "f.email": "visitor@example.org",
  "f.message": "Do you hold the invented mill's ledgers?",
};

async function stored(): Promise<number> {
  const rows = await w.db.rows<{ n: string }>(
    sql`SELECT count(*) AS n FROM public.public_submissions WHERE organization_id = ${w.a}::uuid`,
  );
  return Number(rows[0]?.n ?? 0);
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t088h2_reader_${newSiteId().slice(0, 8)}`;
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
  dir = mkdtempSync(join(tmpdir(), "oculus-t088h2-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t088h2-files-"));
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
    formClock: () => now,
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
            title: "Contact <us>",
            address: "/contact",
            blocks: [
              { type: "heading", level: 2, text: "Write to us" },
              { type: "form", kind: "contact", intro: "We reply within a week & more." },
            ],
          },
          { id: PLAIN, title: "About", address: "/about", blocks: [] },
        ],
      },
      { expectedVersion: draft.pages?.version ?? 0 },
    ),
  );
  ok(await w.service.publishSiteDesign(as, w.a1));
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

describe("a form on a site's page", () => {
  it("is drawn without script: labelled fields, required ones marked, the seal and the honeypot", async () => {
    const page = await get("/contact");
    expect(page.statusCode).toBe(200);
    const body = page.body;
    expect(body).not.toMatch(/<script/i);
    expect(body).toContain(
      `<form class="site-form panel" method="post" action="/site/forms/${CONTACT}">`,
    );
    expect(body).toContain("<p>We reply within a week &amp; more.</p>");
    for (const [id, name] of [
      ["f-name", "f.name"],
      ["f-email", "f.email"],
      ["f-phone", "f.phone"],
      ["f-message", "f.message"],
    ] as const) {
      expect(body).toMatch(new RegExp(`<label for="${id}"\\s*>`));
      expect(body).toContain(`id="${id}"`);
      expect(body).toContain(`name="${name}"`);
    }
    expect(body).toContain('autocomplete="email"');
    expect(body).toContain('<div class="trap" aria-hidden="true">');
    expect(body).toMatch(/name="t" value="[0-9]{13}\.[0-9a-f]{32}\.[A-Za-z0-9_-]{43}"/);
    // A page without a form has none.
    expect((await get("/about")).body).not.toContain("<form");
  });

  it("is taken once, stored for the site's managers, then thanks", async () => {
    const t = await sealOf("/contact");
    now += FORM_LIMITS.minFillSeconds * 1000;
    const before = await stored();
    const sent = await post(CONTACT, { ...GOOD, "f.phone": "", t, website: "" });
    expect(sent.statusCode).toBe(200);
    expect(sent.body).toContain("<h1>Thank you</h1>");
    expect(sent.body).toContain('href="/contact"');
    expect(await stored()).toBe(before + 1);
    const list = ok(
      await w.service.listPublicSubmissions({ organizationId: w.a, actor: actorOf(w.root) }, w.a1),
    );
    expect(list.submissions[0]?.answers).toEqual({
      name: "Invented Visitor",
      email: "visitor@example.org",
      message: "Do you hold the invented mill's ledgers?",
    });
    // The same post again: nothing more stored.
    const again = await post(CONTACT, { ...GOOD, t, website: "" });
    expect(again.statusCode).toBe(200);
    expect(again.body).toContain("already sent");
    expect(await stored()).toBe(before + 1);
  });

  it("is refused with nothing stored, keeping what was typed, for the honeypot, haste and broken seals", async () => {
    const before = await stored();
    const t = await sealOf("/contact");
    // Sent at once: too soon.
    const hasty = await post(CONTACT, { ...GOOD, t, website: "" }, "198.51.100.20");
    expect(hasty.statusCode).toBe(422);
    expect(hasty.body).toContain("Please check what you&#39;ve written");
    expect(hasty.body).toContain('value="Invented Visitor"');
    expect(hasty.body).toContain("Do you hold the invented mill&#39;s ledgers?");
    now += FORM_LIMITS.minFillSeconds * 1000;
    const trapped = await post(
      CONTACT,
      { ...GOOD, t, website: "https://spam.example" },
      "198.51.100.20",
    );
    expect(trapped.statusCode).toBe(422);
    expect(trapped.body).toContain("This form couldn&#39;t be sent.");
    // The last character is changed to a different one: `A` when it isn't
    // already `A`, else `B` (S-143: the old `A` was sometimes no change at all).
    const flipped = `${t.slice(0, -1)}${t.endsWith("A") ? "B" : "A"}`;
    for (const bad of ["", "nonsense", flipped]) {
      const res = await post(CONTACT, { ...GOOD, t: bad }, "198.51.100.20");
      expect([bad, res.statusCode]).toEqual([bad, 422]);
    }
    // Drawn too long ago.
    const old = await sealOf("/contact");
    now += FORM_LIMITS.maxFillHours * 3_600_000 + 1;
    expect((await post(CONTACT, { ...GOOD, t: old }, "198.51.100.20")).body).toContain(
      "opened too long ago",
    );
    expect(await stored()).toBe(before);
  });

  it(`draws the page again whole for at most ${String(FORM_LIMITS.refusedPerAddressPerHour)} refused posts an hour from one address (S-412)`, async () => {
    const statuses: number[] = [];
    for (let n = 0; n < FORM_LIMITS.refusedPerAddressPerHour; n++) {
      statuses.push((await post(CONTACT, { ...GOOD, t: "nonsense" }, "198.51.100.41")).statusCode);
    }
    expect(statuses.every((s) => s === 422)).toBe(true);
    // Past it: 429, the form and what was typed still there, nothing else read.
    const past = await post(CONTACT, { ...GOOD, t: "nonsense" }, "198.51.100.41");
    expect(past.statusCode).toBe(429);
    expect(past.body).toContain('value="Invented Visitor"');
    // Another address is answered as before.
    expect((await post(CONTACT, { ...GOOD, t: "nonsense" }, "198.51.100.42")).statusCode).toBe(422);
  });

  it("shows core's problems by the field, linked to it", async () => {
    const t = await sealOf("/contact");
    now += FORM_LIMITS.minFillSeconds * 1000;
    const before = await stored();
    const res = await post(
      CONTACT,
      { "f.name": "", "f.email": "not an address", "f.message": "<b>Hi</b>", t },
      "198.51.100.30",
    );
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain('<p class="problem" id="f-name-problem">Please fill in');
    expect(res.body).toContain('id="f-email-problem"');
    expect(res.body).toMatch(/id="f-email"[^>]*aria-invalid="true"/);
    expect(res.body).toContain("&lt;b&gt;Hi&lt;/b&gt;");
    expect(res.body).not.toContain("<b>Hi</b>");
    expect(await stored()).toBe(before);
    // A field the form hasn't: refused for the whole form.
    const t2 = await sealOf("/contact");
    now += FORM_LIMITS.minFillSeconds * 1000;
    const extra = await post(CONTACT, { ...GOOD, "f.ssn": "000", t: t2 }, "198.51.100.30");
    expect(extra.statusCode).toBe(422);
    expect(extra.body).toContain('role="alert"');
    expect(await stored()).toBe(before);
  });

  it(`takes at most ${String(FORM_LIMITS.perAddressPerHour)} an hour from one address`, async () => {
    const ip = "203.0.113.9";
    for (let i = 0; i < FORM_LIMITS.perAddressPerHour; i++) {
      const t = await sealOf("/contact");
      now += FORM_LIMITS.minFillSeconds * 1000;
      expect((await post(CONTACT, { ...GOOD, t }, ip)).statusCode).toBe(200);
    }
    const t = await sealOf("/contact");
    now += FORM_LIMITS.minFillSeconds * 1000;
    const over = await post(CONTACT, { ...GOOD, t }, ip);
    expect(over.statusCode).toBe(429);
    expect(over.body).toContain("Too many messages");
    // Another address is still taken; an hour later this one is too.
    expect((await post(CONTACT, { ...GOOD, t }, "203.0.113.10")).statusCode).toBe(200);
    const t3 = await sealOf("/contact");
    now += 3_600_000;
    expect((await post(CONTACT, { ...GOOD, t: t3 }, ip)).statusCode).toBe(200);
  });

  it("is never taken for a page without a form, a draft's form, or from another origin", async () => {
    const t = await sealOf("/contact");
    now += FORM_LIMITS.minFillSeconds * 1000;
    const before = await stored();
    expect((await post(PLAIN, { ...GOOD, t }, "192.0.2.50")).statusCode).toBe(404);
    expect((await post(newRecordId(), { ...GOOD, t }, "192.0.2.50")).statusCode).toBe(404);
    // Another page's seal doesn't fit this one.
    const as = { organizationId: w.a, actor: actorOf(w.root) };
    const draftPage = "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e";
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
              blocks: [{ type: "form", kind: "contact" }],
            },
            {
              id: draftPage,
              title: "Give",
              address: "/give",
              blocks: [{ type: "form", kind: "donation_offer" }],
            },
            // A standard page, once live, always stays (T-205a).
            { id: PLAIN, title: "About", address: "/about", blocks: [] },
          ],
        },
        { expectedVersion: draft.pages?.version ?? 0 },
      ),
    );
    expect(
      (
        await post(
          draftPage,
          { "f.name": "A", "f.email": "a@example.org", "f.items": "Letters.", t },
          "192.0.2.50",
        )
      ).statusCode,
    ).toBe(404);
    ok(await w.service.discardSiteDesignDraft(as, w.a1));
    const cross = await post(CONTACT, { ...GOOD, t }, "192.0.2.50", "https://evil.example");
    expect(cross.statusCode).toBe(403);
    expect(await stored()).toBe(before);
    // On the admin's host there is no form route.
    const onAdmin = await app.inject({
      method: "POST",
      url: `/site/forms/${CONTACT}`,
      headers: {
        host: "localhost",
        origin: ADMIN,
        "content-type": "application/x-www-form-urlencoded",
      },
      payload: new URLSearchParams({ ...GOOD, t }).toString(),
    });
    expect(onAdmin.statusCode).toBe(404);
  });
});

describe("a form in one-request mode (S-177)", () => {
  /** A fresh server as each web request starts one behind index.php. */
  const fresh = () =>
    buildAdminServer({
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
      formClock: () => now,
      servingMode: "one-request",
      housekeeping: false,
    });

  async function once<T>(run: (server: FastifyInstance) => Promise<T>): Promise<T> {
    const server = await fresh();
    try {
      return await run(server);
    } finally {
      await server.close();
    }
  }

  const IP = "203.0.113.50";
  const drawn = () =>
    once(async (server) => {
      const page = await server.inject({
        method: "GET",
        url: "/contact",
        headers: { host: "127.0.0.1", accept: BROWSER },
      });
      const match = /name="t" value="([^"]+)"/.exec(page.body);
      if (match?.[1] === undefined) throw new Error("no form");
      return match[1];
    });
  const sent = (t: string, ip = IP) =>
    once((server) =>
      server.inject({
        method: "POST",
        url: `/site/forms/${CONTACT}`,
        remoteAddress: ip,
        headers: {
          host: "127.0.0.1",
          origin: PUBLIC,
          accept: BROWSER,
          "content-type": "application/x-www-form-urlencoded",
        },
        payload: new URLSearchParams({ ...GOOD, t, website: "" }).toString(),
      }),
    );

  it("takes a form drawn by one request in the next, and counts an address across them", async () => {
    const t = await drawn();
    now += FORM_LIMITS.minFillSeconds * 1000;
    const before = await stored();
    // Before S-177 the seal's key was each process's own: always refused.
    const first = await sent(t);
    expect(first.statusCode).toBe(200);
    expect(await stored()).toBe(before + 1);
    // The address's hourly count holds though every request is a new process.
    const later = async () => {
      const next = await drawn();
      now += FORM_LIMITS.minFillSeconds * 1000;
      return next;
    };
    for (let i = 1; i < FORM_LIMITS.perAddressPerHour; i++) {
      expect((await sent(await later())).statusCode).toBe(200);
    }
    const over = await sent(await later());
    expect(over.statusCode).toBe(429);
    expect(await stored()).toBe(before + FORM_LIMITS.perAddressPerHour);
  }, 120_000);

  it("takes a seal once though each post is its own process (S-399, D-400)", async () => {
    const t = await drawn();
    now += FORM_LIMITS.minFillSeconds * 1000;
    const before = await stored();
    expect((await sent(t, "203.0.113.60")).statusCode).toBe(200);
    // Before S-399 the spent seal was this process's memory alone: taken again.
    const again = await sent(t, "203.0.113.61");
    expect(again.statusCode).toBe(200);
    expect(again.body).toContain("This form was already sent.");
    expect(await stored()).toBe(before + 1);
  }, 60_000);
});
