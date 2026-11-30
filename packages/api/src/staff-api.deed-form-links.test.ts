// Donors' deed form links over HTTP, the admin side (T-067d2, on T-067d1's
// D-160): a link's whole address on the site's own host for staff to copy
// or open on a tablet, and emailing it to the donor from that address only
// when mail is set up and the site is public here (refused before anything
// is made otherwise); a link whose mail can't be handed over is withdrawn.
// Every name and address here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { renderDeedFormLink, type DeedFormLinkMailInput } from "./mail-messages.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, serviceErrorLogger, staffApiRoutes, type ApiLogRecord } from "./staff-api.js";
import { actorOf, fullSession, makeWorld, ok, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const SITE_ORIGIN = "https://archive.invented.example";

let w: World;
let app: FastifyInstance;
let templateId = "";
const logged: ApiLogRecord[] = [];
const tokens: Record<string, string> = {};
const sent: DeedFormLinkMailInput[] = [];
let mailWorks: boolean | undefined = true;
let publicSite: string | undefined;

beforeAll(async () => {
  w = await makeWorld({ onError: serviceErrorLogger((r) => logged.push(r)) });
  publicSite = w.a1;
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: (r) => logged.push(r),
      deedFormLinks: {
        siteOrigin: (siteId) => (siteId === publicSite ? SITE_ORIGIN : undefined),
        deliver: (message) => {
          if (mailWorks === undefined) return Promise.reject(new Error("no mail here"));
          if (!mailWorks) return Promise.reject(new Error("refused"));
          sent.push(message);
          return Promise.resolve();
        },
      },
    }),
  });
  tokens.donor = (await fullSession(w.db, w.donor, w.a)).token;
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
  templateId = made.id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

interface Call {
  as?: string;
  body?: unknown;
  csrf?: boolean;
  headers?: Record<string, string>;
}

async function call(method: string, url: string, c: Call = {}) {
  const token = c.as === undefined ? undefined : tokens[c.as];
  const headers: Record<string, string> = { origin: SAME_ORIGIN.origin, ...c.headers };
  if (token !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
  if ((c.csrf ?? method !== "GET") && token !== undefined) {
    headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  }
  let payload: string | undefined;
  if (c.body !== undefined) {
    payload = JSON.stringify(c.body);
    headers["content-type"] = "application/json";
  }
  const res = await app.inject({
    method: method as "GET",
    url,
    headers,
    ...(payload === undefined ? {} : { payload }),
  });
  let json: unknown;
  try {
    json = JSON.parse(res.body);
  } catch {
    json = undefined;
  }
  return { status: res.statusCode, json: json as Record<string, unknown>, res };
}

function shape(r: Awaited<ReturnType<typeof call>>) {
  const headers = { ...r.res.headers };
  delete headers.date;
  return { status: r.status, body: r.res.body, headers };
}

const linkCount = async () =>
  ((await call("GET", "/api/deed-form-links", { as: "donor" })).json.links as unknown[]).length;

describe("donors' deed form links, the admin side (T-067d2)", () => {
  it("give the link's whole address on the site's host, and only the path when the site isn't public here", async () => {
    const made = await call("POST", "/api/deed-form-links", {
      as: "donor",
      body: { siteId: w.a1, templateId },
    });
    expect(made.status, made.res.body).toBe(201);
    const path = made.json.path as string;
    expect(path).toMatch(/^\/deed-of-gift\/link\?t=[A-Za-z0-9_-]{43}$/);
    expect(made.json.url).toBe(`${SITE_ORIGIN}${path}`);
    expect(made.json.emailed).toBe(false);
    const other = await call("POST", "/api/deed-form-links", {
      as: "donor",
      body: { siteId: w.a2, templateId },
    });
    if (other.status === 201) expect(other.json.url).toBeUndefined();
  });

  it("email the link from the site's address, and refuse before making anything when they can't", async () => {
    const before = await linkCount();
    const bad = await call("POST", "/api/deed-form-links", {
      as: "donor",
      body: { siteId: w.a1, templateId, emailTo: "not an email" },
    });
    expect(bad.status).toBe(422);
    publicSite = undefined;
    const notPublic = await call("POST", "/api/deed-form-links", {
      as: "donor",
      body: { siteId: w.a1, templateId, emailTo: "ada@example.org" },
    });
    expect([notPublic.status, notPublic.json]).toEqual([409, { error: "site_not_public" }]);
    publicSite = w.a1;
    expect(await linkCount()).toBe(before);
    const emailed = await call("POST", "/api/deed-form-links", {
      as: "donor",
      body: { siteId: w.a1, templateId, note: "Invented note", emailTo: "Ada@Example.org" },
    });
    expect(emailed.status, emailed.res.body).toBe(201);
    expect(emailed.json.emailed).toBe(true);
    const message = sent.at(-1);
    expect(message).toMatchObject({
      email: "ada@example.org",
      siteOrigin: SITE_ORIGIN,
      organizationName: "Invented Archive",
      siteName: "Invented archive site",
    });
    expect(`${SITE_ORIGIN}/deed-of-gift/link?t=${message?.token ?? ""}`).toBe(emailed.json.url);
  });

  it("withdraw a link whose mail couldn't be handed over", async () => {
    mailWorks = false;
    const failed = await call("POST", "/api/deed-form-links", {
      as: "donor",
      body: { siteId: w.a1, templateId, emailTo: "ada@example.org" },
    });
    mailWorks = true;
    expect([failed.status, failed.json]).toEqual([502, { error: "mail_failed" }]);
    const links = (await call("GET", "/api/deed-form-links", { as: "donor" })).json.links as {
      revokedAt: string | null;
    }[];
    expect(links[0]?.revokedAt).not.toBeNull();
  });
});

describe("the deed form link email (T-067d2)", () => {
  const input = {
    email: "ada@example.org",
    token: "a".repeat(43),
    siteOrigin: SITE_ORIGIN,
    organizationName: "Invented <Archive> & Co",
    siteName: "Invented archive site",
    expiresAt: "2026-12-14T10:00:00.000Z",
  };

  it("links to the site's own address with the secret, names escaped, the secret marked", () => {
    const mail = renderDeedFormLink(input, true);
    expect(mail.kind).toBe("deed_form_link");
    expect(mail.text).toContain(`${SITE_ORIGIN}/deed-of-gift/link?t=${"a".repeat(43)}`);
    expect(mail.html).toContain("Invented &lt;Archive&gt; &amp; Co");
    expect(mail.html).not.toContain("<Archive>");
    expect(mail.secrets).toEqual(["a".repeat(43)]);
  });

  it("refuses a site address that isn't https in production, and a malformed secret", () => {
    expect(() =>
      renderDeedFormLink({ ...input, siteOrigin: "http://archive.invented.example" }, true),
    ).toThrow();
    expect(() => renderDeedFormLink({ ...input, token: "short" }, true)).toThrow();
  });

  it("is refused before a link is made when no mail is set up", async () => {
    const plain = await buildServer({
      env: TEST_ENV,
      routes: staffApiRoutes({
        db: w.db,
        service: w.service,
        deedFormLinks: { siteOrigin: () => SITE_ORIGIN },
      }),
    });
    try {
      const before = await linkCount();
      const r = await plain.inject({
        method: "POST",
        url: "/api/deed-form-links",
        headers: {
          origin: SAME_ORIGIN.origin,
          cookie: `${OCULUS_COOKIES.session}=${tokens.donor ?? ""}`,
          [CSRF_HEADER]: csrfTokenFor(tokens.donor ?? "") ?? "",
          "content-type": "application/json",
        },
        payload: JSON.stringify({ siteId: w.a1, templateId, emailTo: "ada@example.org" }),
      });
      expect([r.statusCode, r.json()]).toEqual([409, { error: "mail_not_set_up" }]);
      expect(await linkCount()).toBe(before);
    } finally {
      await plain.close();
    }
  });
});
