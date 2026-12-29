// The online deed of gift form (T-067c1, T-067c2a, D-150, D-151) on a
// site's public host: an approved, offered template's form, its wording
// escaped and its merge fields filled; a form sent back too soon, with a
// broken or old seal, with the honeypot filled, or past the per-address
// limit is refused with nothing stored and the donor's answers kept; core's
// problems shown beside their fields; a good form stored with its proof and
// thanked; anything not offered is the page-not-found page. Every person
// and answer is invented.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DEED_FORM_LIMITS, newSiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FormSeal } from "./deed-form-page.js";
import { renderDeedCopy, type DeedCopyMailInput } from "./mail-messages.js";
import { checkPublicSites } from "./public-sites.js";
import { publicPages } from "./public-pages.js";
import { buildServer } from "./server.js";
import { actorOf, hideStandardPages, makeWorld, ok, type World } from "./staff-api.fixtures.js";

const PUBLIC = "http://127.0.0.1";
const BROWSER = "text/html,application/xhtml+xml,*/*;q=0.8";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
/** The same site on a server started to show translations' drafts (T-089). */
let drafts: FastifyInstance;
let now = Date.UTC(2026, 10, 30, 12, 0, 0);
let templateId = "";
let unapproved = "";
let spanishId = "";
/** The donor's copies queued (T-067f4b). */
const copies: DeedCopyMailInput[] = [];

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

const page = (url: string, on: FastifyInstance = app) =>
  on.inject({ method: "GET", url, headers: { host: "127.0.0.1", accept: BROWSER } });

function post(
  url: string,
  fields: Record<string, string>,
  ip = "198.51.100.7",
  on: FastifyInstance = app,
) {
  return on.inject({
    method: "POST",
    url,
    remoteAddress: ip,
    headers: {
      host: "127.0.0.1",
      origin: PUBLIC,
      accept: BROWSER,
      "content-type": "application/x-www-form-urlencoded",
      "user-agent": "Invented browser",
    },
    payload: new URLSearchParams(fields).toString(),
  });
}

/** The seal from a form page. */
function sealOf(body: string): string {
  const match = /name="seal" value="([^"]+)"/.exec(body);
  if (match?.[1] === undefined) throw new Error("no seal");
  return match[1];
}

function good(seal: string, over: Record<string, string> = {}): Record<string, string> {
  return {
    seal,
    website: "",
    "a.donor-name": "Invented Ada Example",
    "a.donor-address": "1 Invented Lane",
    "a.items.0.description": "Invented family letters",
    "a.restriction": "none",
    "a.disposal": "return",
    "a.ownership": "yes",
    "a.electronic-signature-consent": "yes",
    "a.donor-signature": "Invented Ada Example",
    ...over,
  };
}

async function submissions(): Promise<number> {
  const rows = await w.db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.deed_submissions`);
  return rows[0]?.n ?? 0;
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t067c_reader_${newSiteId().slice(0, 8)}`;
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
  const donors = { organizationId: w.a, actor: actorOf(w.donor) };
  const made = ok(
    await w.service.createDeedTemplate(donors, { copyOf: { starter: "standard-deed" } }),
  );
  ok(
    await w.service.approveDeedTemplate(donors, made.id, {
      expectedVersion: 1,
      recentlySignedIn: true,
    }),
  );
  const draft = ok(
    await w.service.createDeedTemplate(donors, { copyOf: { starter: "standard-deed" } }),
  );
  ok(
    await w.service.setSiteDeedTemplates({ organizationId: w.a, actor: actorOf(w.root) }, w.a1, {
      templateIds: [made.id],
    }),
  );
  const spanish = ok(await w.service.createDeedTranslation(donors, made.id, { language: "es" }));
  ok(
    await w.service.approveDeedTemplate(donors, spanish.id, {
      expectedVersion: 1,
      recentlySignedIn: true,
    }),
  );
  templateId = made.id;
  spanishId = spanish.id;
  unapproved = draft.id;
  const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
  const pages = publicPages({
    db: reader,
    sites,
    deedForms: w.service,
    deliverDeedCopy: (message) => {
      copies.push(message);
      return Promise.resolve();
    },
    clock: () => now,
    formSeal: new FormSeal(Buffer.alloc(32, 7)),
  });
  app = await buildServer({
    env: { OCULUS_ORIGINS: PUBLIC },
    logger: false,
    routes: pages.routes,
    notFoundPage: pages.notFoundPage,
  });
  const draftPages = publicPages({
    db: reader,
    sites,
    deedForms: w.service,
    clock: () => now,
    formSeal: new FormSeal(Buffer.alloc(32, 7)),
    deedFormDraftWording: true,
  });
  drafts = await buildServer({
    env: { OCULUS_ORIGINS: PUBLIC },
    logger: false,
    routes: draftPages.routes,
    notFoundPage: draftPages.notFoundPage,
  });
}, 120_000);

afterAll(async () => {
  await app.close();
  await drafts.close();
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

describe("the deed of gift form page", () => {
  it("shows an offered, approved form with no inline script, its merge fields filled", async () => {
    const r = await page(`/deed-of-gift/${templateId}`);
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toBe("text/html; charset=utf-8");
    // The one script is the signature pad's, loaded from this server (T-067c2a).
    expect(r.body.match(/<script[^>]*>/gi)).toEqual(['<script src="/deed-of-gift/sign.js">']);
    expect(r.body).toMatch(
      new RegExp(`<form\\s+method="post"\\s+action="/deed-of-gift/${templateId}"`),
    );
    expect(r.body).toContain('name="a.donor-name"');
    expect(r.body).toContain('name="a.donor-signature"');
    expect(r.body).toContain('name="website"');
    expect(r.body.match(/.{0,80}\{\{.{0,40}/g) ?? []).toEqual([]);
    // The receiving organization's signature and staff-only sections never show.
    expect(r.body).not.toMatch(/representative/i);
    expect(sealOf(r.body)).toMatch(/^\d{13}\./);
    // A block shown only for some answers is never `required` in the browser,
    // or the form couldn't be sent when it doesn't apply (core checks it).
    const closedUntil = /<input[^>]*name="a\.closed-until-date"[^>]*>/.exec(r.body)?.[0] ?? "";
    expect(closedUntil).not.toBe("");
    expect(closedUntil).not.toMatch(/\brequired\b/);
    expect(r.body).toMatch(/<input[^>]*name="a\.donor-name"[^>]*\brequired\b/);
  });

  it("loads only the signature pad script of its own, which other pages may not run", async () => {
    const r = await page(`/deed-of-gift/${templateId}`);
    expect(r.body).toContain('<script src="/deed-of-gift/sign.js"></script>');
    expect(r.body).toContain('data-block="donor-signature"');
    expect(r.body).toContain('name="d.donor-signature"');
    expect(String(r.headers["content-security-policy"])).toContain("script-src 'self'");
    const other = await page("/no-such-page");
    expect(String(other.headers["content-security-policy"])).not.toContain("script-src");
    const js = await page("/deed-of-gift/sign.js");
    expect(js.statusCode).toBe(200);
    expect(js.headers["content-type"]).toBe("text/javascript; charset=utf-8");
    expect(js.headers["x-content-type-options"]).toBe("nosniff");
    expect(String(js.headers["content-security-policy"])).toContain("default-src 'none'");
    expect(js.body).toContain("pointerdown");
    // The pad is never wider than a phone's screen.
    expect((await page("/site.css")).body).toMatch(
      /\.sign-pad\{display:block;width:100%;max-width:40rem/,
    );
  });

  it("is a step for each section, and offers its approved translations by their own names", async () => {
    const r = await page(`/deed-of-gift/${templateId}`);
    expect(r.body.match(/class="panel step"/g)?.length).toBeGreaterThan(1);
    expect(r.body).not.toContain("<hr");
    expect(r.body).toContain('<nav class="languages" aria-label="Language">');
    expect(r.body).toMatch(
      new RegExp(`href="/deed-of-gift/${templateId}" lang="en" aria-current="page"\\s*>English<`),
    );
    expect(r.body).toMatch(
      new RegExp(`href="/deed-of-gift/${spanishId}" lang="es" hreflang="es"\\s*>Español<`),
    );
    const es = await page(`/deed-of-gift/${spanishId}`);
    expect(es.statusCode).toBe(200);
    expect(es.body).toContain('<h1 lang="es">');
    expect(es.body).toMatch(new RegExp(`href="/deed-of-gift/${spanishId}" lang="es" aria-current`));
    expect(sealOf(es.body)).toMatch(/^\d{13}\./);
  });

  it("answers anything not offered with the page-not-found page", async () => {
    const unknown = await page("/no-such-page");
    for (const id of [unapproved, "00000000-0000-4000-8000-000000000999", "not-an-id"]) {
      const r = await page(`/deed-of-gift/${id}`);
      expect([id, r.statusCode, r.body]).toEqual([id, 404, unknown.body]);
    }
  });
});

describe("the Deed of gift page (T-205c)", () => {
  it("lists the approved forms the site offers, and nothing not offered", async () => {
    const r = await page("/deed-of-gift");
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain("<h1>Deed of gift</h1>");
    const listed = [...r.body.matchAll(/href="\/deed-of-gift\/([0-9a-f-]{36})"/g)].map((m) => m[1]);
    expect(listed).toEqual([templateId]);
    expect(r.body).not.toContain(unapproved);
    // No Contact page on this site: no link to one.
    expect(r.body).not.toContain('href="/contact"');
    expect(r.body).not.toMatch(/<script/i);
  });
});

describe("the deed form hidden (T-205a)", () => {
  it("is not found and takes nothing, until it is shown again", async () => {
    const seal = sealOf((await page(`/deed-of-gift/${templateId}`)).body);
    const before = await submissions();
    await hideStandardPages(w, ["deed"]);
    const missing = await page("/no-such-page");
    const list = await page("/deed-of-gift");
    expect([list.statusCode, list.body]).toEqual([404, missing.body]);
    const shown = await page(`/deed-of-gift/${templateId}`);
    expect([shown.statusCode, shown.body]).toEqual([404, missing.body]);
    const sent = await post(`/deed-of-gift/${templateId}`, good(seal), "198.51.100.77");
    expect([sent.statusCode, sent.body]).toEqual([404, missing.body]);
    expect(await submissions()).toBe(before);
    await hideStandardPages(w, []);
    expect((await page(`/deed-of-gift/${templateId}`)).statusCode).toBe(200);
  });
});

describe("sending the form", () => {
  it("refuses a form sent too soon, with a broken seal or the honeypot filled, storing nothing", async () => {
    const seal = sealOf((await page(`/deed-of-gift/${templateId}`)).body);
    const before = await submissions();
    const soon = await post(`/deed-of-gift/${templateId}`, good(seal));
    expect(soon.statusCode).toBe(422);
    expect(soon.body).toContain("Please read the form before signing it");
    // What was typed is kept.
    expect(soon.body).toContain('value="Invented Ada Example"');
    now += 20_000;
    const broken = await post(`/deed-of-gift/${templateId}`, good(`${seal.slice(0, -2)}xx`));
    expect(broken.body).toContain("opened too long ago, or on another page");
    const trap = await post(`/deed-of-gift/${templateId}`, good(seal, { website: "spam" }));
    expect(trap.body).toContain("couldn&#39;t be sent");
    const forged = new FormSeal(Buffer.alloc(32, 9)).seal(
      { siteId: w.a1, templateId, version: 1 },
      now - 60_000,
    );
    expect((await post(`/deed-of-gift/${templateId}`, good(forged))).body).toContain(
      "opened too long ago",
    );
    expect(await submissions()).toBe(before);
  });

  it("shows core's problems beside their fields, then takes a good form and thanks the donor", async () => {
    const seal = sealOf((await page(`/deed-of-gift/${templateId}`)).body);
    now += 20_000;
    const missing = await post(
      `/deed-of-gift/${templateId}`,
      good(seal, { "a.donor-signature": "", "a.ownership": "" }),
      "198.51.100.20",
    );
    expect(missing.statusCode).toBe(422);
    expect(missing.body).toContain('id="p-donor-signature"');
    expect(missing.body).toContain('aria-describedby="p-donor-signature" aria-invalid="true"');
    const before = await submissions();
    const taken = await post(`/deed-of-gift/${templateId}`, good(seal), "198.51.100.20");
    expect(taken.statusCode, taken.body).toBe(200);
    expect(taken.body).toContain("Thank you");
    expect(taken.body).toContain("Keep this reference");
    expect(await submissions()).toBe(before + 1);
    const stored = await w.db.rows<{ client_address: string; user_agent: string }>(sql`
      SELECT client_address::text AS client_address, user_agent FROM public.deed_submissions
      ORDER BY signed_at DESC LIMIT 1`);
    expect(stored[0]?.user_agent).toBe("Invented browser");
  });

  it("takes a drawn signature in place of the typed name", async () => {
    const seal = sealOf((await page(`/deed-of-gift/${templateId}`)).body);
    now += 20_000;
    const drawn = JSON.stringify({
      kind: "drawn",
      width: 1000,
      height: 300,
      strokes: [[10, 10, 200, 150, 400, 90]],
    });
    const before = await submissions();
    const taken = await post(
      `/deed-of-gift/${templateId}`,
      good(seal, { "d.donor-signature": drawn }),
      "198.51.100.30",
    );
    expect(taken.statusCode, taken.body).toBe(200);
    expect(await submissions()).toBe(before + 1);
    const broken = await post(
      `/deed-of-gift/${templateId}`,
      good(seal, { "d.donor-signature": "{not json", "a.donor-signature": "" }),
      "198.51.100.31",
    );
    expect(broken.statusCode).toBe(422);
    // A drawing sent with a form shown again comes back with it, to be drawn again.
    const again = await post(
      `/deed-of-gift/${templateId}`,
      good(seal, { "d.donor-signature": drawn, "a.ownership": "" }),
      "198.51.100.32",
    );
    expect(again.statusCode).toBe(422);
    expect(again.body).toContain(`value="${drawn.replaceAll('"', "&quot;")}"`);
    expect(broken.body).toMatch(/name="d\.donor-signature"\s+value=""/);
  });

  it("counts its limits in the shared counts in one-request mode (T-111b)", async () => {
    const asked: string[] = [];
    let allow = true;
    const shared = {
      take: (bucket: string, key: string, limit: number, windowMs: number) => {
        asked.push(`${bucket} ${key.split(":")[0] ?? ""} ${String(limit)} ${String(windowMs)}`);
        return Promise.resolve(allow);
      },
      atLimit: () => Promise.resolve(false),
    };
    const sites = await checkPublicSites(w.db, reader, [{ origin: PUBLIC, siteId: w.a1 }]);
    const sharedPages = publicPages({
      db: reader,
      sites,
      deedForms: w.service,
      clock: () => now,
      formSeal: new FormSeal(Buffer.alloc(32, 7)),
      sharedCounts: shared,
    });
    const server = await buildServer({
      env: { OCULUS_ORIGINS: PUBLIC },
      logger: false,
      routes: sharedPages.routes,
      notFoundPage: sharedPages.notFoundPage,
    });
    try {
      const seal = sealOf((await page(`/deed-of-gift/${templateId}`, server)).body);
      now += 20_000;
      expect(
        (await post(`/deed-of-gift/${templateId}`, good(seal), "203.0.113.77", server)).statusCode,
      ).toBe(200);
      expect(asked).toEqual([
        `deedForm client ${String(DEED_FORM_LIMITS.perAddressPerHour)} 3600000`,
        `deedForm site ${String(DEED_FORM_LIMITS.perSitePerDay)} 86400000`,
      ]);
      allow = false;
      expect(
        (await post(`/deed-of-gift/${templateId}`, good(seal), "203.0.113.77", server)).statusCode,
      ).toBe(429);
    } finally {
      await server.close();
    }
  });

  it("ties each problem to its question, whatever kind it is (S-1753)", async () => {
    const opened = await page(`/deed-of-gift/${templateId}`);
    expect(opened.body).not.toContain("aria-invalid");
    now += 20_000;
    const refused = await post(
      `/deed-of-gift/${templateId}`,
      good(sealOf(opened.body), {
        "a.donor-address": "",
        "a.items.0.description": "",
        "a.restriction": "",
        "a.ownership": "",
      }),
      "203.0.113.78",
    );
    expect(refused.statusCode).toBe(422);
    const tag = (pattern: RegExp) => pattern.exec(refused.body)?.[0] ?? "";
    for (const [id, control] of [
      ["donor-address", tag(/<textarea[^>]*name="a\.donor-address"[^>]*>/)],
      ["ownership", tag(/<input[^>]*name="a\.ownership"[^>]*>/)],
    ] as const) {
      expect(control).toContain(`aria-describedby="p-${id}"`);
      expect(control).toContain('aria-invalid="true"');
    }
    for (const id of ["restriction", "items"]) {
      expect(refused.body).toMatch(new RegExp(`<fieldset[^>]*aria-describedby="p-${id}"`));
      expect(refused.body).toContain(`id="p-${id}"`);
    }
  });

  it("takes at most five forms an hour from one address", async () => {
    // Each form its own opening: a seal signs one form (S-399, D-400).
    const seals: string[] = [];
    for (let i = 0; i < 8; i++)
      seals.push(sealOf((await page(`/deed-of-gift/${templateId}`)).body));
    now += 20_000;
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) {
      codes.push(
        (await post(`/deed-of-gift/${templateId}`, good(seals[i] ?? ""), "203.0.113.9")).statusCode,
      );
    }
    expect(codes).toEqual([200, 200, 200, 200, 200, 429]);
    const last = await post(`/deed-of-gift/${templateId}`, good(seals[6] ?? ""), "203.0.113.9");
    expect(last.body).toContain("Too many forms have been sent from here");
    // Another address is still taken.
    expect(
      (await post(`/deed-of-gift/${templateId}`, good(seals[7] ?? ""), "203.0.113.10")).statusCode,
    ).toBe(200);
  });

  it("signs one form per seal: the same post again is refused, storing nothing (S-399)", async () => {
    const seal = sealOf((await page(`/deed-of-gift/${templateId}`)).body);
    now += 20_000;
    expect((await post(`/deed-of-gift/${templateId}`, good(seal), "203.0.113.30")).statusCode).toBe(
      200,
    );
    const again = await post(`/deed-of-gift/${templateId}`, good(seal), "203.0.113.31");
    expect(again.statusCode).toBe(422);
    expect(again.body).toContain("This form has been signed and sent already.");
  });
});

describe("the donor's emailed copy (T-067f4b)", () => {
  it("is queued after a form with an address is taken, with the fixed PDF, and not without one", async () => {
    const seal = sealOf((await page(`/deed-of-gift/${templateId}`)).body);
    const second = sealOf((await page(`/deed-of-gift/${templateId}`)).body);
    now += 20_000;
    copies.length = 0;
    const taken = await post(
      `/deed-of-gift/${templateId}`,
      good(seal, { "a.donor-email": "Ada.Invented@Example.org" }),
      "198.51.100.40",
    );
    expect(taken.statusCode, taken.body).toBe(200);
    await vi.waitFor(() => {
      expect(copies).toHaveLength(1);
    });
    const copy = copies[0];
    if (copy === undefined) throw new Error("no copy");
    // Normalized as an account's address is (core's stored form).
    expect(copy.email).toBe("ada.invented@example.org");
    expect(copy.organizationName).not.toBe("");
    expect(Buffer.from(copy.pdf).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(copy.fileName).toMatch(/^signed-deed-\d{4}-\d\d-\d\d-[0-9a-f]{8}\.pdf$/);
    const stored = await w.db.rows<{ digest: string }>(sql`
      SELECT digest FROM public.deed_submissions ORDER BY signed_at DESC LIMIT 1`);
    expect(copy.digest).toBe(stored[0]?.digest);
    // The mail message accepts it as it is.
    expect(renderDeedCopy(copy).attachments).toHaveLength(1);
    // No address given: nothing queued.
    const none = await post(`/deed-of-gift/${templateId}`, good(second), "198.51.100.41");
    expect(none.statusCode).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(copies).toHaveLength(1);
  });

  it("can't be asked for by anyone but the public form's job", async () => {
    const rows = await w.db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.deed_submissions LIMIT 1`);
    const id = rows[0]?.id ?? "";
    const asDonorStaff = await w.service.deedCopyForDonor(
      { organizationId: w.a, actor: actorOf(w.donor) },
      id,
    );
    expect(asDonorStaff.ok ? [] : asDonorStaff.issues.map((i) => i.code)).toEqual([
      "not_permitted",
    ]);
  });
});

describe("the form's own wording in the template's language (T-089)", () => {
  it("stays English on a Spanish form until the translation is approved", async () => {
    const r = await page(`/deed-of-gift/${spanishId}`);
    expect(r.statusCode).toBe(200);
    expect(r.body).toMatch(/<html\s+lang="en"\s+dir="ltr"\s*>/);
    expect(r.body).toContain("Sign and send");
    expect(r.body).toContain('<script src="/deed-of-gift/sign.js"></script>');
    // The template's wording is Spanish's; the page's own English says so.
    expect(r.body).toMatch(/<span class="muted" lang="en">\(required\)<\/span>/);
    expect(r.body).not.toContain("Firmar y enviar");
    // The draft's script isn't served either.
    const script = await page("/deed-of-gift/sign.es.js");
    expect(script.statusCode).toBe(404);
  });

  it("words the page, its script and its problems in Spanish where drafts are shown, and leaves the English form alone", async () => {
    const english = await page(`/deed-of-gift/${templateId}`, drafts);
    expect(english.body).toMatch(/<html\s+lang="en"\s+dir="ltr"\s*>/);
    expect(english.body).toContain("Sign and send");
    expect(english.body).toContain('<script src="/deed-of-gift/sign.js"></script>');
    expect(english.body).toMatch(
      /<span class="muted" >\(required\)<\/span>|<span class="muted"\s*>\(required\)<\/span>/,
    );

    const r = await page(`/deed-of-gift/${spanishId}`, drafts);
    expect(r.statusCode).toBe(200);
    expect(r.body).toMatch(/<html\s+lang="es"\s+dir="ltr"\s*>/);
    expect(r.body).toContain("Ir al contenido principal");
    expect(r.body).toContain("Firmar y enviar");
    expect(r.body).toContain("(obligatorio)");
    expect(r.body).toContain("Escriba su nombre completo para firmar.");
    expect(r.body).toContain('aria-label="Idioma"');
    expect(r.body).toContain("Descripción, fila 1");
    expect(r.body).not.toContain("Sign and send");
    expect(r.body).not.toContain("(required)");
    expect(r.body).not.toContain('lang="en">(');
    expect(r.body).toContain('<script src="/deed-of-gift/sign.es.js"></script>');
    // Still no inline script, and the script is this server's own.
    expect(r.body).not.toMatch(/<script(?![^>]*\ssrc=)/);
    expect(r.headers["content-security-policy"]).toBe(english.headers["content-security-policy"]);

    const script = await page("/deed-of-gift/sign.es.js", drafts);
    expect(script.statusCode).toBe(200);
    expect(script.headers["content-type"]).toBe(
      (await page("/deed-of-gift/sign.js", drafts)).headers["content-type"],
    );
    expect(script.body).toContain('"next":"Siguiente"');
    expect(script.body).not.toContain('"next":"Next"');
    expect((await page("/deed-of-gift/sign.fr.js", drafts)).statusCode).toBe(404);

    // Too soon: the whole form's problem, in Spanish, with what was typed kept.
    const seal = sealOf(r.body);
    const before = await submissions();
    const soon = await post(`/deed-of-gift/${spanishId}`, good(seal), "198.51.100.61", drafts);
    expect(soon.statusCode).toBe(422);
    expect(soon.body).toMatch(/<html\s+lang="es"\s+dir="ltr"\s*>/);
    expect(soon.body).toContain("Algunas respuestas deben revisarse antes de poder firmar.");
    expect(soon.body).toContain("Por favor, lea el formulario antes de firmarlo");
    expect(soon.body).toContain('value="Invented Ada Example"');
    now += 20_000;
    // Core's problems beside their fields, by code, with the block's own label.
    const missing = await post(
      `/deed-of-gift/${spanishId}`,
      good(seal, { "a.donor-signature": "", "a.ownership": "", "a.donor-name": "" }),
      "198.51.100.61",
      drafts,
    );
    expect(missing.statusCode).toBe(422);
    expect(missing.body).toMatch(
      /<p class="problem" id="p-donor-signature"\s*>«[^<]+» necesita una respuesta\.<\/p>/,
    );
    expect(missing.body).toMatch(
      /<p class="problem" id="p-ownership"\s*>Debe aceptar «[^<]+»\.<\/p>/,
    );
    expect(missing.body).not.toContain("needs an answer");
    expect(missing.body).not.toContain("must be agreed to");
    expect(await submissions()).toBe(before);
    // A good form is taken and thanked in Spanish.
    const taken = await post(`/deed-of-gift/${spanishId}`, good(seal), "198.51.100.61", drafts);
    expect(taken.statusCode, taken.body).toBe(200);
    expect(taken.body).toMatch(/<html\s+lang="es"\s+dir="ltr"\s*>/);
    expect(taken.body).toContain("<h1>Gracias</h1>");
    expect(taken.body).toContain("Guarde esta referencia:");
    expect(taken.body).toContain("El personal revisará su donación");
    expect(taken.body).not.toContain("Thank you");
    expect(await submissions()).toBe(before + 1);
  });
});
