// "Check my setup" (T-189, D-407): system managers only; what the server
// knows about its settings as yes or no, never a value; the number of
// system managers; the test message to the asking system manager's own
// address only, refused without a real mail sender; and the message carries
// fixed words only. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { renderSetupTest, type SetupTestMailInput } from "./mail-messages.js";
import { testKeyring } from "../../db/src/second-factor.fixtures.js";
import { buildServer } from "./server.js";
import type { SetupApiOptions } from "./setup-api.js";
import { signInRoutes } from "./sign-in-api.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
let noMail: FastifyInstance;
const sent: SetupTestMailInput[] = [];
const tokens: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld();
  const routes = (setup: SetupApiOptions) => [
    ...staffApiRoutes({ db: w.db, service: w.service, log: () => undefined, setup }),
    // /api/me, for "setupUnfinished" (T-189b).
    ...signInRoutes({
      db: w.db,
      keys: testKeyring(),
      service: w.service,
      deliverReset: () => Promise.resolve(),
      log: () => undefined,
    }),
  ];
  app = await buildServer({
    env: TEST_ENV,
    routes: routes({
      secretKeySet: true,
      previousSecretKeySet: false,
      publicReaderSet: false,
      mailAvailable: true,
      deliverTest: (message) => {
        sent.push(message);
        return Promise.resolve();
      },
    }),
  });
  noMail = await buildServer({ env: TEST_ENV, routes: routes({}) });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
}, 120_000);

afterAll(async () => {
  await app.close();
  await noMail.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "POST" | "PUT",
  url: string,
  as: string,
  server = app,
  payload = "{}",
) {
  const token = tokens[as] ?? "";
  const res = await server.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: w.a1,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      ...(method === "GET" ? {} : { "content-type": "application/json" }),
    },
    ...(method === "GET" ? {} : { payload }),
  });
  return { status: res.statusCode, body: res.body, json: res.json<Record<string, unknown>>() };
}

describe("check my setup (T-189)", () => {
  it("tells a system manager what the server has set, as yes or no", async () => {
    const r = await call("GET", "/api/system/setup", "root");
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({
      secretKeySet: true,
      previousSecretKeySet: false,
      publicReaderSet: false,
      mailAvailable: true,
    });
    expect(typeof r.json.systemManagers).toBe("number");
    expect(r.json.systemManagers).toBeGreaterThanOrEqual(1);
    // Never a setting's value, nor anyone's address.
    expect(r.body).not.toMatch(/@/);
    expect(Object.keys(r.json).sort()).toEqual(
      [
        "contactAddress",
        "contactEmail",
        "mailAvailable",
        "organizationName",
        "setupFinishedAt",
        "previousSecretKeySet",
        "publicReaderSet",
        "secretKeySet",
        "systemManagers",
      ].sort(),
    );
    expect(r.json).toMatchObject({ contactAddress: null, contactEmail: null });
  });

  it("is for system managers only", async () => {
    for (const who of ["manager", "cataloger"]) {
      expect((await call("GET", "/api/system/setup", who)).status, who).toBe(403);
      expect((await call("POST", "/api/system/setup/test-email", who)).status, who).toBe(403);
    }
    expect(sent).toEqual([]);
  });

  it("sends the test message to the asking system manager's own address only", async () => {
    const r = await call("POST", "/api/system/setup/test-email", "root");
    expect(r.status).toBe(202);
    expect(sent).toHaveLength(1);
    const rows = await w.db.rows<{ email: string }>(
      // The root account's own address.
      (await import("@oculus/db")).sql`SELECT email FROM public.users WHERE id = ${w.root}::uuid`,
    );
    expect(sent[0]?.email).toBe(rows[0]?.email);
  });

  it("sends at most three an hour per person, counted in the database", async () => {
    // One was sent above.
    expect((await call("POST", "/api/system/setup/test-email", "root")).status).toBe(202);
    expect((await call("POST", "/api/system/setup/test-email", "root")).status).toBe(202);
    const fourth = await call("POST", "/api/system/setup/test-email", "root");
    expect(fourth.status).toBe(429);
    expect(sent).toHaveLength(3);
  });

  it("logs each test message sent in the change log: who asked and when, never the address (S-418)", async () => {
    const { sql } = await import("@oculus/db");
    const rows = await w.db.rows<{ actor: string | null; n: string; row: string }>(sql`
      SELECT actor_id::text AS actor, count(*)::text AS n,
             max(to_jsonb(s)::text) AS row
      FROM public.system_events s WHERE kind = 'setup_test_mail' GROUP BY actor_id`);
    // Three were queued above; the refused fourth isn't logged.
    expect(rows.map((r) => [r.actor, r.n])).toEqual([[w.root, "3"]]);
    expect(rows[0]?.row).not.toContain("@");
  });

  it("needs the CSRF token", async () => {
    const token = tokens.root ?? "";
    const res = await app.inject({
      method: "POST",
      url: "/api/system/setup/test-email",
      headers: {
        origin: SAME_ORIGIN.origin,
        [SITE_HEADER]: w.a1,
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        "content-type": "application/json",
      },
      payload: "{}",
    });
    expect(res.statusCode).toBe(403);
  });

  it("refuses the test message without a real mail sender", async () => {
    const r = await call("POST", "/api/system/setup/test-email", "root", noMail);
    expect(r.status).toBe(409);
    expect(r.json.error).toBe("mail_not_set_up");
    const facts = await call("GET", "/api/system/setup", "root", noMail);
    expect(facts.json).toMatchObject({ secretKeySet: false, mailAvailable: false });
  });

  it("writes fixed words only", () => {
    const mail = renderSetupTest(
      { email: "invented.manager@example.test", at: new Date().toISOString() },
      "https://oculus.example.test",
    );
    expect(mail.to).toBe("invented.manager@example.test");
    expect(mail.subject).toBe("Oculus can send email");
    expect(mail.text).toContain("Check my setup");
    expect(mail.text).toContain("https://oculus.example.test/sign-in");
  });
});

describe("the organization's contact details and finishing the setup (T-189b)", () => {
  const put = (as: string, body: unknown) =>
    call("PUT", "/api/system/setup/organization", as, app, JSON.stringify(body));

  it("keeps the postal address and contact email, cleaned, and clears them again", async () => {
    const saved = await put("root", {
      contactAddress: "  Invented Historical Society\r\n\r\n  100 Example Street  \nSpringfield ",
      contactEmail: " Info@Example.TEST ",
    });
    expect(saved.status).toBe(200);
    expect(saved.json).toMatchObject({
      contactAddress: "Invented Historical Society\n100 Example Street\nSpringfield",
      contactEmail: "info@example.test",
    });
    const facts = await call("GET", "/api/system/setup", "root");
    expect(facts.json).toMatchObject({
      contactAddress: "Invented Historical Society\n100 Example Street\nSpringfield",
      contactEmail: "info@example.test",
    });
    const cleared = await put("root", { contactAddress: "", contactEmail: "" });
    expect(cleared.status).toBe(200);
    expect(cleared.json).toMatchObject({ contactAddress: null, contactEmail: null });
  });

  it("refuses an address too long, too many lines, or an email that isn't one", async () => {
    const lines = await put("root", { contactAddress: "a\nb\nc\nd\ne\nf\ng\nh\ni" });
    expect(lines.status).toBe(422);
    expect(lines.body).toContain("bad_address");
    const long = await put("root", { contactAddress: "x".repeat(501) });
    expect(long.status).toBe(422);
    const control = await put("root", { contactAddress: "tab\there" });
    expect(control.status).toBe(422);
    const email = await put("root", { contactEmail: "not an address" });
    expect(email.status).toBe(422);
    expect(email.body).toContain("bad_email");
    const extra = await put("root", { contactEmail: "info@example.test", name: "New name" });
    expect(extra.status).toBe(422);
    // Nothing was kept by a refused change.
    const facts = await call("GET", "/api/system/setup", "root");
    expect(facts.json).toMatchObject({ contactAddress: null, contactEmail: null });
  });

  it("lets only system managers change them or finish", async () => {
    for (const who of ["manager", "cataloger"]) {
      expect((await put(who, { contactEmail: "info@example.test" })).status, who).toBe(403);
      expect((await call("POST", "/api/system/setup/finish", who)).status, who).toBe(403);
    }
  });

  it("offers the check to system managers until one finishes it, and keeps the first finish", async () => {
    const me = async (as: string) => (await call("GET", "/api/me", as)).json;
    expect((await me("root")).setupUnfinished).toBe(true);
    expect((await me("cataloger")).setupUnfinished).toBe(false);
    const first = await call("POST", "/api/system/setup/finish", "root");
    expect(first.status).toBe(200);
    expect(typeof first.json.setupFinishedAt).toBe("string");
    expect((await me("root")).setupUnfinished).toBe(false);
    const again = await call("POST", "/api/system/setup/finish", "root");
    expect(again.json.setupFinishedAt).toBe(first.json.setupFinishedAt);
    expect((await call("POST", "/api/system/setup/finish", "root", app, '{"x":1}')).status).toBe(
      422,
    );
  });
});
