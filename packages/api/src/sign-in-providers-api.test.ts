// The system managers' routes for single sign-on providers (T-156a, D-417):
// only a system manager lists, adds, changes or removes them; the client
// secret is never answered; a change needs the version seen; and a recent
// sign-in. Every name, address and secret is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { testKeyring } from "../../db/src/second-factor.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const SECRET = "an-invented-provider-secret-ABCD";

let w: World;
let staff: FastifyInstance;
let rootToken = "";
let catalogerToken = "";

const PROVIDER = {
  label: "Invented Workspace",
  issuer: "https://accounts.example.org",
  clientId: "invented-client.example.org",
  clientSecret: SECRET,
  emailDomains: ["Example.org", "@example.net"],
  trustUnverifiedEmail: false,
  enabled: true,
};

function call(
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  token: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  return staff.inject({
    method,
    url,
    headers: {
      host: "localhost",
      origin: ADMIN,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
}

beforeAll(async () => {
  w = await makeWorld();
  staff = await buildServer({
    env: { OCULUS_ORIGINS: ADMIN },
    logger: false,
    routes: staffApiRoutes({ db: w.db, service: w.service, assistant: { keyring: testKeyring() } }),
  });
  rootToken = (await fullSession(w.db, w.root, w.a)).token;
  catalogerToken = (await fullSession(w.db, w.cataloger, w.a)).token;
}, 120_000);

afterAll(async () => {
  await staff.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("sign-in providers over HTTP", () => {
  it("lets a system manager add, change and remove one, never answering the secret", async () => {
    const added = await call("POST", "/api/system/sign-in-providers", rootToken, PROVIDER);
    expect(added.statusCode).toBe(201);
    expect(added.body).not.toContain(SECRET);
    const provider = added.json<{ id: string; version: number; emailDomains: string[] }>();
    expect(provider).toMatchObject({
      version: 1,
      secretHint: "ABCD",
      emailDomains: ["example.org", "example.net"],
    });
    expect(added.headers.etag).toBe('"v1"');

    const listed = await call("GET", "/api/system/sign-in-providers", rootToken);
    expect(listed.statusCode).toBe(200);
    expect(listed.body).not.toContain(SECRET);
    expect(listed.json<{ providers: { id: string }[] }>().providers.map((p) => p.id)).toContain(
      provider.id,
    );

    // A change without the secret keeps it; a stale or missing version is refused.
    const withoutSecret = Object.fromEntries(
      Object.entries(PROVIDER).filter(([key]) => key !== "clientSecret"),
    );
    const changed = await call(
      "PUT",
      `/api/system/sign-in-providers/${provider.id}`,
      rootToken,
      { ...withoutSecret, label: "Renamed Workspace" },
      { "if-match": '"v1"' },
    );
    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toMatchObject({
      label: "Renamed Workspace",
      version: 2,
      secretHint: "ABCD",
    });
    const stale = await call(
      "PUT",
      `/api/system/sign-in-providers/${provider.id}`,
      rootToken,
      withoutSecret,
      { "if-match": '"v1"' },
    );
    expect(stale.statusCode).toBe(412);
    expect(
      (await call("PUT", `/api/system/sign-in-providers/${provider.id}`, rootToken, withoutSecret))
        .statusCode,
    ).toBe(428);

    // The change log never holds the secret.
    const events = await w.db.rows<{ text: string }>(sql`
      SELECT row_to_json(e)::text AS text FROM public.sign_in_provider_events e`);
    expect(events.map((e) => e.text).join(" ")).not.toContain(SECRET);

    expect(
      (await call("DELETE", `/api/system/sign-in-providers/${provider.id}`, rootToken)).statusCode,
    ).toBe(204);
    expect(
      (await call("DELETE", `/api/system/sign-in-providers/${provider.id}`, rootToken)).statusCode,
    ).toBe(404);
  });

  it("refuses everyone but a system manager, and bad fields", async () => {
    expect((await call("GET", "/api/system/sign-in-providers", catalogerToken)).statusCode).toBe(
      403,
    );
    expect(
      (await call("POST", "/api/system/sign-in-providers", catalogerToken, PROVIDER)).statusCode,
    ).toBe(403);
    for (const bad of [
      { issuer: "http://accounts.example.org" },
      { issuer: "https://user:pass@accounts.example.org" },
      { emailDomains: [] },
      { emailDomains: ["not a domain"] },
      { label: "" },
      { clientSecret: undefined },
      { enabled: "yes" },
    ]) {
      const response = await call("POST", "/api/system/sign-in-providers", rootToken, {
        ...PROVIDER,
        ...bad,
      });
      expect(response.statusCode).toBe(422);
    }
  });
});
