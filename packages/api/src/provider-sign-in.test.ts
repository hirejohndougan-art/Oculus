// Single sign-on over HTTP (T-156a, D-417): a fake OpenID Connect provider
// (its own signing key, discovery, token endpoint and key set) signs people
// in; the session that comes back waits for Oculus's own second step. The
// attack cases: another browser (no verifier cookie), a reused state, a
// token signed by another key or by `none`, for another client, expired,
// with another nonce, an unverified address, an address outside the
// provider's domains or of no account, the provider turned off, and the
// desktop. Every person, address and secret is invented.
import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type UserId } from "@oculus/core";
import { resolveSession, sql } from "@oculus/db";
import { PROVIDER_STARTS_PER_MINUTE, writeSignInProvider } from "@oculus/db/on-demand";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import {
  giveTestFactor,
  testKeyring,
  type TestFactor,
} from "../../db/src/second-factor.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { PROVIDER_CALLBACK_PATH, providerSignInRoutes } from "./provider-sign-in.js";
import { buildServer } from "./server.js";
import { PROVIDER_ROUTE_SHAPES, signInRoutes } from "./sign-in-api.js";
import type { ApiLogRecord } from "./staff-api.js";
import { makeWorld, type World } from "./staff-api.fixtures.js";
import { TEST_PASSWORD } from "../../service/src/people.fixtures.js";
import { CSRF_HEADER } from "./staff-api.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const keys = testKeyring();
const ISSUER = "https://idp.example.org";
const CLIENT_ID = "invented-oculus-client";
const CLIENT_SECRET = "an-invented-client-secret-QRST";

let w: World;
let server: FastifyInstance;
let desktop: FastifyInstance;
let providerId: string;
const logged: ApiLogRecord[] = [];

const signing = generateKeyPairSync("rsa", { modulusLength: 2048 });
const stranger = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicJwk = { ...signing.publicKey.export({ format: "jwk" }), kid: "k1", use: "sig" };

/** What the fake token endpoint answers next: claims to sign, or a whole token. */
let nextClaims: (base: Record<string, unknown>) => Record<string, unknown> | string = (b) => b;
/** What the token endpoint last received. */
let lastTokenRequest: { form: URLSearchParams; authorization: string | null } | undefined;
let nonceSent = "";
let verifierSent = "";

function b64(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function jwt(claims: Record<string, unknown>, key: KeyObject = signing.privateKey, kid = "k1") {
  const head = b64({ alg: "RS256", typ: "JWT", kid });
  const body = b64(claims);
  const signature = sign("sha256", Buffer.from(`${head}.${body}`), key).toString("base64url");
  return `${head}.${body}.${signature}`;
}

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

/** The fake provider: discovery, the token endpoint and the key set. */
const fakeFetch: typeof fetch = (input, init) => Promise.resolve(fakeAnswer(input, init));
/** Every address fetched from the provider. */
const fetched: string[] = [];
/** The keys the provider publishes now. */
let published: unknown[] = [publicJwk];

function fakeAnswer(input: Parameters<typeof fetch>[0], init: RequestInit | undefined): Response {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  fetched.push(url.slice(ISSUER.length));
  if (url === `${ISSUER}/.well-known/openid-configuration`) {
    return json({
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/authorize`,
      token_endpoint: `${ISSUER}/token`,
      jwks_uri: `${ISSUER}/jwks`,
    });
  }
  if (url === `${ISSUER}/jwks`) return json({ keys: published });
  if (url === `${ISSUER}/token` && init?.method === "POST") {
    const form = new URLSearchParams(init.body as string);
    const headers = new Headers(init.headers);
    lastTokenRequest = { form, authorization: headers.get("authorization") };
    // The provider checks PKCE: the verifier must match the challenge it was sent.
    const challenge = createHash("sha256")
      .update(form.get("code_verifier") ?? "")
      .digest("base64url");
    if (form.get("code") !== "a-good-code" || challenge !== verifierSent) {
      return json({ error: "invalid_grant" }, 400);
    }
    const now = Math.floor(Date.now() / 1000);
    const made = nextClaims({
      iss: ISSUER,
      aud: CLIENT_ID,
      sub: `subject-${currentEmail.toLowerCase()}`,
      iat: now,
      exp: now + 300,
      nonce: nonceSent,
      email: currentEmail,
      email_verified: true,
    });
    return json({ id_token: typeof made === "string" ? made : jwt(made), token_type: "Bearer" });
  }
  return new Response("not found", { status: 404 });
}
let currentEmail = "";

let nextAddress = 0;
function address(): string {
  nextAddress += 1;
  return `198.51.100.${String(1 + (nextAddress % 250))}`;
}

function cookiesOf(response: LightMyRequestResponse): Record<string, string> {
  const header = response.headers["set-cookie"];
  const list = Array.isArray(header) ? header : header === undefined ? [] : [header];
  const out: Record<string, string> = {};
  for (const line of list) {
    const m = /^([^=]+)=([^;]*);/.exec(line);
    if (m?.[1] !== undefined) out[m[1]] = m[2] ?? "";
  }
  return out;
}

async function emailOf(userId: UserId): Promise<string> {
  const rows = await w.db.rows<{ email: string }>(
    sql`SELECT email FROM public.users WHERE id = ${userId}::uuid`,
  );
  return rows[0]?.email ?? "";
}

/** Starts a sign-in with the provider; gives the verifier cookie and the state sent. */
async function start(on = server, id = providerId) {
  const response = await on.inject({
    method: "POST",
    url: `/api/sign-in/providers/${id}/start`,
    headers: { "content-type": "application/json", origin: SAME_ORIGIN.origin },
    payload: "{}",
    remoteAddress: address(),
  });
  if (response.statusCode !== 200) return { response, verifier: "", state: "" };
  const url = new URL(response.json<{ url: string }>().url);
  nonceSent = url.searchParams.get("nonce") ?? "";
  verifierSent = url.searchParams.get("code_challenge") ?? "";
  return {
    response,
    url,
    verifier: cookiesOf(response)[OCULUS_COOKIES.provider] ?? "",
    state: url.searchParams.get("state") ?? "",
  };
}

/** The provider sends the browser back. */
function callback(query: Record<string, string>, verifier?: string) {
  const params = new URLSearchParams(query);
  return server.inject({
    method: "GET",
    url: `${PROVIDER_CALLBACK_PATH}?${params.toString()}`,
    headers: verifier === undefined ? {} : { cookie: `${OCULUS_COOKIES.provider}=${verifier}` },
    remoteAddress: address(),
  });
}

/** A whole sign-in for `email`; the callback's reply. */
async function signInAs(email: string) {
  currentEmail = email;
  const started = await start();
  expect(started.response.statusCode).toBe(200);
  return callback({ code: "a-good-code", state: started.state }, started.verifier);
}

function failedRedirect(response: LightMyRequestResponse): void {
  expect(response.statusCode).toBe(303);
  expect(response.headers.location).toBe("/sign-in?provider=failed");
  expect(cookiesOf(response)[OCULUS_COOKIES.session]).toBeUndefined();
}

beforeAll(async () => {
  w = await makeWorld();
  const written = await w.db.transaction((tx) =>
    writeSignInProvider(
      tx,
      {
        fields: {
          label: "Invented Workspace",
          issuer: ISSUER,
          clientId: CLIENT_ID,
          emailDomains: ["example.org"],
          trustUnverifiedEmail: false,
          enabled: true,
        },
        secret: { value: CLIENT_SECRET, keyring: keys },
      },
      w.root,
    ),
  );
  if (!written.ok) throw new Error(written.code);
  providerId = written.provider.id;
  const routes = (onDesktop: boolean) =>
    signInRoutes({
      db: w.db,
      keys,
      service: w.service,
      deliverReset: () => Promise.resolve(),
      log: (record) => logged.push(record),
      providerSignIn: { adminOrigin: SAME_ORIGIN.origin, fetch: fakeFetch },
      ...(onDesktop ? { desktop: true } : {}),
    });
  server = await buildServer({ env: TEST_ENV, routes: routes(false) });
  desktop = await buildServer({ env: TEST_ENV, routes: routes(true) });
}, 120_000);

afterAll(async () => {
  await server.close();
  await desktop.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("single sign-on over HTTP", () => {
  it("stands in for every provider route with the same method, path and body kind (loaded on first use)", () => {
    const real = providerSignInRoutes({
      db: w.db,
      keys,
      options: undefined,
      sourceOf: () => "",
      limitAddress: () => Promise.resolve(),
      log: () => undefined,
      onError: () => () => undefined,
      emptyBody: () => undefined,
      fullSessionToken: () => Promise.resolve(""),
    }).map((r) => ({ method: r.method, path: r.path, credentials: r.credentials === true }));
    const shapes = PROVIDER_ROUTE_SHAPES.map((r) => ({
      method: r.method,
      path: r.path,
      credentials: r.credentials === true,
    }));
    expect(shapes).toEqual(real);
    expect(shapes.map((r) => r.path)).toContain(PROVIDER_CALLBACK_PATH);
  });

  it("lists the providers that are on, and none on the desktop", async () => {
    const listed = await server.inject({
      method: "GET",
      url: "/api/sign-in/providers",
      remoteAddress: address(),
    });
    expect(listed.json()).toEqual({ providers: [{ id: providerId, label: "Invented Workspace" }] });
    const none = await desktop.inject({
      method: "GET",
      url: "/api/sign-in/providers",
      remoteAddress: address(),
    });
    expect(none.json()).toEqual({ providers: [] });
    expect((await start(desktop)).response.statusCode).toBe(404);
  });

  it("starts with PKCE, a state and a nonce, and the verifier only in this browser's cookie", async () => {
    const started = await start();
    expect(started.url?.origin).toBe(ISSUER);
    expect(Object.fromEntries(started.url?.searchParams ?? [])).toMatchObject({
      response_type: "code",
      client_id: CLIENT_ID,
      redirect_uri: `${SAME_ORIGIN.origin}${PROVIDER_CALLBACK_PATH}`,
      scope: "openid email",
      code_challenge_method: "S256",
    });
    expect(started.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(started.response.body).not.toContain(started.verifier);
    const setCookie = String(started.response.headers["set-cookie"]);
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/Max-Age=600/);
    // The database keeps neither the state nor the verifier.
    const rows = await w.db.rows<{ text: string }>(
      sql`SELECT row_to_json(s)::text AS text FROM public.sign_in_provider_states s`,
    );
    expect(rows.map((r) => r.text).join(" ")).not.toContain(started.verifier);
    expect(rows.map((r) => r.text).join(" ")).not.toContain(started.state);
    // An unknown provider, or a start from another site, is refused.
    expect((await start(server, "00000000-0000-4000-8000-000000000000")).response.statusCode).toBe(
      404,
    );
    const crossSite = await server.inject({
      method: "POST",
      url: `/api/sign-in/providers/${providerId}/start`,
      headers: { "content-type": "application/json", origin: "https://evil.example.net" },
      payload: "{}",
      remoteAddress: address(),
    });
    expect(crossSite.statusCode).toBe(403);
  });

  it("signs a person with a set-up in to the code screen, never past Oculus's own second step", async () => {
    const person = await w.member(w.a, "Provider");
    await giveTestFactor(w.db, keys, person, 2);
    const response = await signInAs((await emailOf(person)).toUpperCase());
    expect(response.statusCode).toBe(303);
    expect(response.headers.location).toBe("/sign-in/code");
    const token = cookiesOf(response)[OCULUS_COOKIES.session];
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    // The secret went to the token endpoint by HTTP Basic; the verifier with it.
    expect(lastTokenRequest?.authorization).toBe(
      `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64")}`,
    );
    expect(lastTokenRequest?.form.get("client_secret")).toBeNull();
    // A session waiting for its code: the code screen reads it, nothing else does.
    const pending = await server.inject({
      method: "GET",
      url: "/api/sign-in/pending",
      headers: { cookie: `${OCULUS_COOKIES.session}=${token ?? ""}` },
      remoteAddress: address(),
    });
    expect(pending.statusCode).toBe(200);
    expect(pending.json()).toMatchObject({ next: "code" });
    const [row] = await w.db.rows<{ stage: string; user_id: string }>(sql`
      SELECT stage, user_id::text AS user_id FROM public.sessions
      WHERE user_id = ${person}::uuid ORDER BY created_at DESC LIMIT 1`);
    expect(row).toEqual({ stage: "second_step", user_id: person });
  });

  it("refuses a person without an authenticator app (the provider's mailbox isn't a second step)", async () => {
    const person = await w.member(w.a, "ProviderFresh");
    failedRedirect(await signInAs(await emailOf(person)));
  });

  it("refuses another browser, a reused state, a provider's error and a wrong code", async () => {
    const person = await w.member(w.a, "ProviderState");
    await giveTestFactor(w.db, keys, person, 1);
    currentEmail = await emailOf(person);
    const a = await start();
    // Without the verifier cookie (another browser), or with another one.
    failedRedirect(await callback({ code: "a-good-code", state: a.state }));
    const b = await start();
    failedRedirect(
      await callback({ code: "a-good-code", state: b.state }, a.verifier.replace(/^./, "Z")),
    );
    // Neither spent it: with its own verifier it works, once.
    expect(
      (await callback({ code: "a-good-code", state: b.state }, b.verifier)).headers.location,
    ).toBe("/sign-in/code");
    failedRedirect(await callback({ code: "a-good-code", state: b.state }, b.verifier));
    const c = await start();
    // A stranger's error answer without this browser's verifier ends nothing.
    failedRedirect(await callback({ error: "access_denied", state: c.state }));
    failedRedirect(await callback({ error: "access_denied", state: c.state }, c.verifier));
    // A wrong code spends the state too.
    const d = await start();
    failedRedirect(await callback({ code: "a-wrong-code", state: d.state }, d.verifier));
    failedRedirect(await callback({ code: "a-good-code", state: d.state }, d.verifier));
  });

  it("refuses ID tokens that aren't right", async () => {
    const person = await w.member(w.a, "ProviderToken");
    await giveTestFactor(w.db, keys, person, 1);
    const email = await emailOf(person);
    const cases: ((b: Record<string, unknown>) => Record<string, unknown> | string)[] = [
      (b) => jwt(b, stranger.privateKey), // another key, same kid
      (b) => jwt(b, signing.privateKey, "another-kid"),
      (b) => `${b64({ alg: "none" })}.${b64(b)}.`,
      (b) => `${b64({ alg: "HS256", kid: "k1" })}.${b64(b)}.c2lnbmF0dXJl`,
      (b) => ({ ...b, iss: "https://idp.example.net" }),
      (b) => ({ ...b, aud: "another-client" }),
      (b) => ({ ...b, aud: [CLIENT_ID, "another-client"] }),
      (b) => ({ ...b, exp: Math.floor(Date.now() / 1000) - 3600 }),
      (b) => ({ ...b, nonce: "another-nonce" }),
      (b) => ({ ...b, email_verified: false }),
      (b) => ({ ...b, email: undefined }),
      (b) => Object.fromEntries(Object.entries(b).filter(([key]) => key !== "sub")),
      (b) => ({ ...b, iat: undefined }),
      (b) => ({ ...b, email: String(b.email).replace(/^p/, "\u212a") }),
    ];
    for (const make of cases) {
      nextClaims = make;
      failedRedirect(await signInAs(email));
    }
    nextClaims = (b) => b;
    expect((await signInAs(email)).headers.location).toBe("/sign-in/code");
    const reasons = new Set(logged.map((r) => r.code));
    for (const reason of [
      "token_signature",
      "token_key_unknown",
      "token_algorithm",
      "token_issuer",
      "token_audience",
      "token_expired",
      "token_nonce",
      "email_unverified",
      "email_missing",
      "token_subject",
    ]) {
      expect(reasons).toContain(reason);
    }
  });

  it("refuses an address outside the domains, of no account, or a disabled one", async () => {
    failedRedirect(await signInAs("someone@example.net"));
    failedRedirect(await signInAs("nobody-here@example.org"));
    const person = await w.member(w.a, "ProviderOff");
    await giveTestFactor(w.db, keys, person, 1);
    await w.db.execute(sql`
      UPDATE public.users SET disabled_at = clock_timestamp() WHERE id = ${person}::uuid`);
    failedRedirect(await signInAs(await emailOf(person)));
  });

  describe("confirming it's you with the provider (S-442)", () => {
    const now = () => Math.floor(Date.now() / 1000);
    const fresh = (b: Record<string, unknown>) => ({ ...b, auth_time: now() });

    function post(url: string, token: string, body: unknown, csrf = csrfTokenFor(token) ?? "") {
      return server.inject({
        method: "POST",
        url,
        headers: {
          "content-type": "application/json",
          origin: SAME_ORIGIN.origin,
          cookie: `${OCULUS_COOKIES.session}=${token}`,
          [CSRF_HEADER]: csrf,
        },
        payload: JSON.stringify(body),
        remoteAddress: address(),
      });
    }

    /** Signs someone in with the provider and their code: a full session. */
    async function fullSession(name: string) {
      const person = await w.member(w.a, name);
      const factor = await giveTestFactor(w.db, keys, person, 20);
      const email = await emailOf(person);
      const token = await signInFully(email, factor);
      return { person, factor, email, token };
    }
    async function signInFully(email: string, factor: TestFactor): Promise<string> {
      nextClaims = (b) => b;
      const pending = cookiesOf(await signInAs(email))[OCULUS_COOKIES.session] ?? "";
      const done = await post("/api/sign-in/code", pending, { recoveryCode: factor.codes.pop() });
      expect(done.statusCode, done.body).toBe(200);
      return cookiesOf(done)[OCULUS_COOKIES.session] ?? "";
    }
    /** Presses the button; gives the state and this browser's cookies. */
    async function ask(token: string) {
      const response = await post("/api/reauthenticate/provider/start", token, {});
      expect(response.statusCode, response.body).toBe(200);
      const url = new URL(response.json<{ url: string }>().url);
      nonceSent = url.searchParams.get("nonce") ?? "";
      verifierSent = url.searchParams.get("code_challenge") ?? "";
      return {
        url,
        state: url.searchParams.get("state") ?? "",
        verifier: cookiesOf(response)[OCULUS_COOKIES.provider] ?? "",
      };
    }
    async function comeBack(state: string, verifier: string, token: string | undefined) {
      const session = token === undefined ? "" : `; ${OCULUS_COOKIES.session}=${token}`;
      const response = await server.inject({
        method: "GET",
        url: `${PROVIDER_CALLBACK_PATH}?code=a-good-code&state=${state}`,
        headers: { cookie: `${OCULUS_COOKIES.provider}=${verifier}${session}` },
        remoteAddress: address(),
      });
      // Whatever happens, it never gives or changes a session.
      expect(cookiesOf(response)[OCULUS_COOKIES.session]).toBeUndefined();
      expect(response.statusCode).toBe(303);
      return response.headers.location;
    }
    async function recent(token: string): Promise<boolean> {
      const session = await resolveSession(w.db, token);
      if (!session.ok) throw new Error(session.code);
      return session.session.recentlyAuthenticated;
    }
    const YES = "/sign-in?provider=confirmed";
    const NO = "/sign-in?provider=not_confirmed";

    it("doesn't count a provider's sign-in as a password just entered, and confirms with a fresh one and Oculus's own code", async () => {
      const { factor, email, token } = await fullSession("ReentryGood");
      expect(await recent(token)).toBe(false);
      const offered = await server.inject({
        method: "GET",
        url: "/api/reauthenticate/provider",
        headers: { cookie: `${OCULUS_COOKIES.session}=${token}` },
        remoteAddress: address(),
      });
      expect(offered.json()).toEqual({
        provider: { id: providerId, label: "Invented Workspace" },
      });
      // Before going there, and before its answer, the code alone does nothing.
      const code = factor.codes[0];
      const early = await post("/api/reauthenticate", token, {
        with: "provider",
        recoveryCode: code,
      });
      expect(early.statusCode).toBe(409);
      expect(early.json()).toMatchObject({ error: "provider_not_confirmed" });
      const asked = await ask(token);
      expect(Object.fromEntries(asked.url.searchParams)).toMatchObject({
        prompt: "login",
        max_age: "0",
        claims: '{"id_token":{"auth_time":{"essential":true}}}',
      });
      currentEmail = email;
      nextClaims = fresh;
      expect(await comeBack(asked.state, asked.verifier, token)).toBe(YES);
      // The provider alone isn't enough: Oculus's own code is always asked for.
      expect(await recent(token)).toBe(false);
      expect((await post("/api/reauthenticate", token, { with: "provider" })).statusCode).toBe(409);
      const wrong = await post("/api/reauthenticate", token, { with: "provider", code: "000000" });
      expect(wrong.statusCode).toBe(422);
      expect(await recent(token)).toBe(false);
      const done = await post("/api/reauthenticate", token, {
        with: "provider",
        recoveryCode: code,
      });
      expect(done.statusCode, done.body).toBe(200);
      const next = cookiesOf(done)[OCULUS_COOKIES.session] ?? "";
      expect(next).not.toBe(token);
      expect(await recent(next)).toBe(true);
      expect((await resolveSession(w.db, token)).ok).toBe(false);
      // Used once.
      const again = await post("/api/reauthenticate", next, {
        with: "provider",
        recoveryCode: factor.codes[1],
      });
      expect(again.json()).toMatchObject({ error: "provider_not_confirmed" });
    });

    it("still takes the password and a code from someone signed in with a provider", async () => {
      const { factor, token } = await fullSession("ReentryPassword");
      const both = await post("/api/reauthenticate", token, {
        with: "provider",
        password: "x",
        recoveryCode: factor.codes[0],
      });
      expect(both.statusCode).toBe(400);
      const other = await post("/api/reauthenticate", token, {
        with: "password",
        recoveryCode: factor.codes[0],
      });
      expect(other.statusCode).toBe(400);
      const done = await post("/api/reauthenticate", token, {
        password: TEST_PASSWORD,
        recoveryCode: factor.codes[0],
      });
      expect(done.statusCode, done.body).toBe(200);
    });

    it("refuses an old sign-in there, one without its time, another account, another browser and another session", async () => {
      const { person, email, token } = await fullSession("ReentryBad");
      const other = await fullSession("ReentryOther");
      const tries: [(b: Record<string, unknown>) => Record<string, unknown>, string][] = [
        [(b) => b, email],
        [(b) => ({ ...b, auth_time: now() - 3600 }), email],
        [(b) => ({ ...b, auth_time: String(now()) }), email],
        [(b) => ({ ...b, auth_time: now() + 3600 }), email],
        [(b) => ({ ...fresh(b), sub: "subject-someone-else" }), email],
        [(b) => ({ ...fresh(b), email_verified: false }), email],
        [fresh, other.email],
      ];
      for (const [claims, as] of tries) {
        const asked = await ask(token);
        currentEmail = as;
        nextClaims = claims;
        expect(await comeBack(asked.state, asked.verifier, token)).toBe(NO);
      }
      expect(logged.map((r) => r.code)).toContain("token_not_fresh");
      currentEmail = email;
      nextClaims = fresh;
      // Without the session's cookie, or with someone else's session.
      for (const cookie of [undefined, other.token]) {
        const asked = await ask(token);
        expect(await comeBack(asked.state, asked.verifier, cookie)).toBe(NO);
      }
      // Another browser can't use the state, and it doesn't become a sign-in.
      const asked = await ask(token);
      expect(await comeBack(asked.state, other.token.slice(0, 43), token)).toBe(
        "/sign-in?provider=failed",
      );
      const rows = await w.db.rows(sql`
        SELECT 1 FROM public.sign_in_provider_reentries r
        JOIN public.sessions s ON s.id = r.session_id WHERE s.user_id = ${person}::uuid`);
      expect(rows).toEqual([]);
      expect(await recent(token)).toBe(false);
    });

    it("refuses one over 5 minutes old, a start without the CSRF token or a session, and a session begun with the password", async () => {
      const { person, factor, email, token } = await fullSession("ReentryLate");
      expect(
        (await post("/api/reauthenticate/provider/start", token, {}, "wrong")).statusCode,
      ).toBe(403);
      expect(
        (await post("/api/reauthenticate/provider/start", "A".repeat(43), {})).statusCode,
      ).toBe(401);
      const asked = await ask(token);
      currentEmail = email;
      nextClaims = fresh;
      expect(await comeBack(asked.state, asked.verifier, token)).toBe(YES);
      await w.db.transaction(async (tx) => {
        await tx.execute(sql`ALTER TABLE public.sign_in_provider_reentries
          DISABLE TRIGGER sign_in_provider_reentries_guard`);
        await tx.execute(sql`UPDATE public.sign_in_provider_reentries
          SET confirmed_at = confirmed_at - interval '6 minutes'`);
        await tx.execute(sql`ALTER TABLE public.sign_in_provider_reentries
          ENABLE ALWAYS TRIGGER sign_in_provider_reentries_guard`);
      });
      const late = await post("/api/reauthenticate", token, {
        with: "provider",
        recoveryCode: factor.codes[0],
      });
      expect(late.json()).toMatchObject({ error: "provider_not_confirmed" });
      // A session begun with the password has no provider to confirm with.
      const byPassword = await server.inject({
        method: "POST",
        url: "/api/sign-in",
        headers: { "content-type": "application/json", origin: SAME_ORIGIN.origin },
        payload: JSON.stringify({ email, password: TEST_PASSWORD }),
        remoteAddress: address(),
      });
      const pending = cookiesOf(byPassword)[OCULUS_COOKIES.session] ?? "";
      const full = await post("/api/sign-in/code", pending, { recoveryCode: factor.codes.pop() });
      const own = cookiesOf(full)[OCULUS_COOKIES.session] ?? "";
      expect(await recent(own)).toBe(true);
      expect((await post("/api/reauthenticate/provider/start", own, {})).statusCode).toBe(404);
      // The database refuses the mark, or a confirmation, on such a session.
      const [mine] = await w.db.rows<{ id: string }>(sql`
        SELECT id::text AS id FROM public.sessions
        WHERE user_id = ${person}::uuid AND signed_in_with IS NULL`);
      await expect(
        w.db.execute(sql`UPDATE public.sessions SET signed_in_with = ${providerId}::uuid
                         WHERE id = ${mine?.id ?? ""}::uuid`),
      ).rejects.toThrow();
      await expect(
        w.db.execute(sql`INSERT INTO public.sign_in_provider_reentries (session_id, provider_id)
                         VALUES (${mine?.id ?? ""}::uuid, ${providerId}::uuid)`),
      ).rejects.toMatchObject({ constraint: "sign_in_provider_reentries_session" });
    });
  });

  describe("what the provider publishes, kept an hour (S-443)", () => {
    async function person(name: string): Promise<string> {
      const id = await w.member(w.a, name);
      await giveTestFactor(w.db, keys, id, 1);
      return emailOf(id);
    }
    const DISCOVERY = "/.well-known/openid-configuration";

    it("fetches the addresses and keys once, then only the token exchange; again when a key is new or the hour is up", async () => {
      nextClaims = (b) => b;
      const email = await person("KeptDocuments");
      await w.db.execute(sql`DELETE FROM public.sign_in_provider_documents`);
      fetched.length = 0;
      expect((await signInAs(email)).headers.location).toBe("/sign-in/code");
      expect(fetched).toEqual([DISCOVERY, "/token", "/jwks"]);
      fetched.length = 0;
      expect((await signInAs(email)).headers.location).toBe("/sign-in/code");
      expect(fetched).toEqual(["/token"]);
      // The provider signs with a new key: the set is fetched again, once.
      const next = generateKeyPairSync("rsa", { modulusLength: 2048 });
      published = [{ ...next.publicKey.export({ format: "jwk" }), kid: "k2", use: "sig" }];
      nextClaims = (b) => jwt(b, next.privateKey, "k2");
      fetched.length = 0;
      expect((await signInAs(email)).headers.location).toBe("/sign-in/code");
      expect(fetched).toEqual(["/token", "/jwks"]);
      // The key it dropped no longer signs anyone in.
      nextClaims = (b) => b;
      failedRedirect(await signInAs(email));
      // A token by a stranger's key isn't believed, and its fetch keeps nothing new.
      published = [publicJwk];
      nextClaims = (b) => jwt(b, stranger.privateKey, "k2");
      failedRedirect(await signInAs(email));
      nextClaims = (b) => b;
      expect((await signInAs(email)).headers.location).toBe("/sign-in/code");
      // An hour later both are fetched again.
      await w.db.execute(sql`UPDATE public.sign_in_provider_documents
        SET metadata_at = metadata_at - interval '61 minutes', keys_at = keys_at - interval '61 minutes'`);
      fetched.length = 0;
      expect((await signInAs(email)).headers.location).toBe("/sign-in/code");
      expect(fetched).toEqual([DISCOVERY, "/token", "/jwks"]);
    });

    it("doesn't use kept addresses that aren't https or name another issuer, and drops them after a failed exchange", async () => {
      const email = await person("KeptChanged");
      for (const change of [
        { tokenEndpoint: "http://idp.example.org/token" },
        { issuer: "https://idp.example.net" },
        { secretInForm: "yes" },
      ]) {
        await w.db.execute(sql`UPDATE public.sign_in_provider_documents
          SET metadata = metadata || ${JSON.stringify(change)}::jsonb`);
        fetched.length = 0;
        expect((await signInAs(email)).headers.location).toBe("/sign-in/code");
        expect(fetched[0]).toBe(DISCOVERY);
      }
      currentEmail = email;
      const started = await start();
      failedRedirect(
        await callback({ code: "a-wrong-code", state: started.state }, started.verifier),
      );
      expect(await w.db.rows(sql`SELECT 1 FROM public.sign_in_provider_documents`)).toEqual([]);
    });

    it("stops signed-out starts past the provider's limit, from any address, and clears the ones that ran out", async () => {
      await w.db.transaction(async (tx) => {
        await tx.execute(sql`DELETE FROM public.sign_in_provider_states`);
        await tx.execute(sql`
          INSERT INTO public.sign_in_provider_states
            (state_hash, provider_id, code_challenge, nonce, redirect_uri, created_at, expires_at)
          SELECT sha256(i::text::bytea), ${providerId}::uuid, ${"c".repeat(43)}, ${"n".repeat(43)},
                 'https://admin.example.org/x', clock_timestamp(),
                 clock_timestamp() + CASE WHEN i = 1 THEN interval '1 millisecond'
                                          ELSE interval '9 minutes' END
          FROM generate_series(1, ${PROVIDER_STARTS_PER_MINUTE}) i`);
      });
      // One has run out, and goes at once: the start that clears it is the last allowed.
      expect((await start()).response.statusCode).toBe(200);
      expect((await start()).response.statusCode).toBe(429);
      await w.db.execute(sql`DELETE FROM public.sign_in_provider_states`);
      expect((await start()).response.statusCode).toBe(200);
    });
  });

  it("never logs a value from the provider or the person", () => {
    const text = JSON.stringify(logged);
    expect(text).not.toContain("@example.org");
    expect(text).not.toContain(CLIENT_SECRET);
    expect(text).not.toContain("a-good-code");
  });

  it("stops offering a provider turned off", async () => {
    await w.db.execute(sql`
      UPDATE public.sign_in_providers SET enabled = false WHERE id = ${providerId}::uuid`);
    const listed = await server.inject({
      method: "GET",
      url: "/api/sign-in/providers",
      remoteAddress: address(),
    });
    expect(listed.json()).toEqual({ providers: [] });
    expect((await start()).response.statusCode).toBe(404);
  });
});
