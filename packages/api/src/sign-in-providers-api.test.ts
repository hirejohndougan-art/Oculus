// The system managers' routes for single sign-on providers (T-156a, D-417):
// only a system manager lists, adds, changes or removes them; the client
// secret is never answered; a change needs the version seen; and a recent
// sign-in. Every name, address and secret is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { readPendingSession, resolveSession, sql } from "@oculus/db";
import { beginProviderSession } from "@oculus/db/on-demand";
import type { FastifyInstance } from "fastify";
import { testKeyring } from "../../db/src/second-factor.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { ageSession, fullSession, makeWorld, type World } from "./staff-api.fixtures.js";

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
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      assistant: { keyring: testKeyring() },
      people: { keys: testKeyring() },
    }),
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

    // S-1523: the kept secret is never sent to another issuer, or for another client.
    for (const moved of [
      { issuer: "https://elsewhere.example.net" },
      { clientId: "another-client.example.org" },
    ]) {
      const refused = await call(
        "PUT",
        `/api/system/sign-in-providers/${provider.id}`,
        rootToken,
        { ...withoutSecret, ...moved },
        { "if-match": '"v2"' },
      );
      expect(refused.statusCode).toBe(422);
      expect(refused.json()).toMatchObject({
        issues: [{ path: ["clientSecret"], code: "secret_required" }],
      });
    }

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

describe("a person's accounts at the providers (S-444)", () => {
  /** A provider, and someone signed in with it (waiting for their code). */
  async function tied(name: string, organization = w.a) {
    const added = await call("POST", "/api/system/sign-in-providers", rootToken, {
      ...PROVIDER,
      label: name,
      clientId: `client-${name}`,
      emailDomains: ["example.org"],
    });
    const providerId = added.json<{ id: string }>().id;
    const person = await w.member(organization, name);
    // Signed in with the password too, and an authenticator app.
    const own = await fullSession(w.db, person, organization);
    const [row] = await w.db.rows<{ email: string }>(
      sql`SELECT email FROM public.users WHERE id = ${person}::uuid`,
    );
    const email = row?.email ?? "";
    const signIn = (subject: string) => beginProviderSession(w.db, { providerId, email, subject });
    const begun = await signIn("the-wrong-account");
    if (!begun.ok) throw new Error(begun.code);
    return { providerId, person, signIn, token: begun.token, own };
  }
  const kept = async (token: string) => (await readPendingSession(w.db, token)).ok;

  it("shows the provider and when, never the account's ID there, and unties one: its sessions end and another account can be tied", async () => {
    const { providerId, person, signIn, token, own } = await tied("TiedOne");
    const other = await tied("TiedOther");
    const listed = await call("GET", `/api/people/${person}/sign-in-accounts`, rootToken);
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual({
      accounts: [
        { providerId, label: "TiedOne", enabled: true, linkedAt: expect.any(String) as string },
      ],
    });
    expect(listed.body).not.toContain("the-wrong-account");
    // Their right account is refused while the wrong one is tied.
    expect((await signIn("the-right-account")).ok).toBe(false);
    const untied = await call(
      "POST",
      `/api/people/${person}/sign-in-accounts/${providerId}/untie`,
      rootToken,
      {},
    );
    expect(untied.statusCode, untied.body).toBe(200);
    expect(untied.json()).toEqual({ ended: 1 });
    expect(await kept(token)).toBe(false);
    // A sign-in with the password, and someone else's tie, stay.
    expect((await resolveSession(w.db, own.token)).ok).toBe(true);
    expect(await kept(other.token)).toBe(true);
    expect((await call("GET", `/api/people/${person}/sign-in-accounts`, rootToken)).json()).toEqual(
      { accounts: [] },
    );
    expect((await signIn("the-right-account")).ok).toBe(true);
    expect((await signIn("the-wrong-account")).ok).toBe(false);
    // In both change logs, without the account's ID there.
    const audit = await call("GET", "/api/audit", rootToken);
    expect(
      audit
        .json<{ entries: { kind?: string; subjectId?: string }[] }>()
        .entries.filter((e) => e.kind === "provider_account_untied" && e.subjectId === person),
    ).toHaveLength(1);
    const events = await w.db.rows<{ after: unknown }>(sql`
      SELECT after FROM public.sign_in_provider_events
      WHERE provider_id = ${providerId}::uuid AND kind = 'account_untied'`);
    expect(events).toEqual([{ after: { id: providerId, label: "TiedOne", userId: person } }]);
  });

  it("is a system manager's only, with a recent sign-in, for people of their organization", async () => {
    const { providerId, person, token } = await tied("TiedKept");
    const untie = (who: string, id: string = person, provider = providerId, body: unknown = {}) =>
      call("POST", `/api/people/${id}/sign-in-accounts/${provider}/untie`, who, body);
    const manager = (await fullSession(w.db, w.manager, w.a)).token;
    for (const who of [catalogerToken, manager]) {
      expect((await call("GET", `/api/people/${person}/sign-in-accounts`, who)).statusCode).toBe(
        403,
      );
      expect((await untie(who)).statusCode).toBe(403);
    }
    const none = "00000000-0000-4000-8000-000000000000";
    expect((await untie(rootToken, none)).statusCode).toBe(404);
    expect((await untie(rootToken, w.reader)).statusCode).toBe(404);
    expect((await untie(rootToken, person, none)).statusCode).toBe(404);
    expect((await untie(rootToken, person, "nonsense")).statusCode).toBe(404);
    // Someone of another organization is nobody here.
    expect((await untie(rootToken, w.stranger)).statusCode).toBe(404);
    expect(
      (await call("GET", `/api/people/${w.stranger}/sign-in-accounts`, rootToken)).statusCode,
    ).toBe(404);
    expect((await untie(rootToken, person, providerId, { all: true })).statusCode).toBe(422);
    const old = await fullSession(w.db, w.root, w.a);
    await ageSession(w.db, old.sessionId, 700);
    const stale = await untie(old.token);
    expect(stale.statusCode).toBe(403);
    expect(stale.json()).toMatchObject({ error: "reauthentication_required" });
    expect(await kept(token)).toBe(true);
  });
});
