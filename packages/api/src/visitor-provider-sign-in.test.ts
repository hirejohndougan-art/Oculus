// Visitors signing in with a Google or Microsoft account (S-655, D-801),
// through the whole admin server and a real database, against a made-up
// Google and Microsoft with keys of their own. The rules it must never
// break, each with its attack:
// - off until a site's manager turns it on, with the organization's own
//   details, which only a system manager enters and nobody reads back;
// - a sign-in finishes only in the browser and on the site that started it,
//   once, within ten minutes, with the provider it was started with;
// - the token must be the provider's own, for this client and this sign-in,
//   now, and vouch for an address the provider answers for;
// - an account at the provider and a visitor belong to each other only;
// - the browser is only ever sent to the provider or the site's own pages;
// - what it gives is a visitor's sign-in: no staff route, no staff person.
// Every name, address, key and secret is invented.
import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId, type SiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  runCleanup,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import { startVisitorCode, finishVisitorCode } from "@oculus/db/on-demand";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { replyHeaderProblem } from "./headers.js";
import {
  pathSitesFromEnv,
  replaceStandIns,
  rewriteAnswer,
  routePathSite,
  withPathSites,
} from "./path-sites.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import type { ApiLogRecord } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { VISITOR_LIMITS } from "./visitor-pages.js";
import { verifyVisitorToken } from "./visitor-provider-sign-in.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const SECOND = "http://[::1]";
const HTML = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const SESSION = OCULUS_COOKIES.visitorSession;
const HALF = OCULUS_COOKIES.visitorProvider;
const FAILED = "/site/account?provider=failed";

type Provider = "google" | "microsoft";
type Claims = Record<string, unknown>;

const GOOGLE = "https://accounts.google.com";
const MICROSOFT = "https://login.microsoftonline.com";
/** Two invented tenants, and the one Microsoft keeps personal accounts in. */
const TENANT = "11111111-2222-4333-8444-555555555555";
const OTHER_TENANT = "99999999-2222-4333-8444-555555555555";
const PERSONAL = "9188040d-6c67-4c5b-b112-36a304b66dad";
const CLIENT = { google: "invented-google-client", microsoft: "invented-microsoft-client" };
const SECRET = {
  google: "an-invented-google-secret-GGGG",
  microsoft: "an-invented-microsoft-secret-MMMM",
};

const pair = () => generateKeyPairSync("rsa", { modulusLength: 2048 });
const KEYS = { google: pair(), microsoft: pair(), stranger: pair(), oneTenant: pair() };
const jwk = (key: KeyObject, kid: string, more: Claims = {}) => ({
  ...key.export({ format: "jwk" }),
  kid,
  use: "sig",
  ...more,
});
const KEY_SETS = {
  google: [jwk(KEYS.google.publicKey, "g1")],
  microsoft: [
    jwk(KEYS.microsoft.publicKey, "m1", { issuer: `${MICROSOFT}/{tenantid}/v2.0` }),
    jwk(KEYS.oneTenant.publicKey, "m2", { issuer: `${MICROSOFT}/${OTHER_TENANT}/v2.0` }),
  ],
};

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
function jwt(claims: Claims, key: KeyObject, kid: string): string {
  const signed = `${b64({ alg: "RS256", typ: "JWT", kid })}.${b64(claims)}`;
  return `${signed}.${sign("sha256", Buffer.from(signed), key).toString("base64url")}`;
}

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;
const staff: Record<string, string> = {};
const logged: ApiLogRecord[] = [];

/** Every address the server reached, and what the token endpoints were sent. */
const reached: string[] = [];
let sentTo: { form: URLSearchParams; authorization: string | null } | undefined;
/** The sign-in under way as the provider saw it start, and what it then answers. */
let begun = { nonce: "", challenge: "" };
let answers: Claims | string = {};

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

/** Something that happens while the provider is being asked for its token. */
let meanwhile: (() => Promise<void>) | undefined;

const madeUp: typeof fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  reached.push(url);
  const documents: Record<string, unknown> = {
    [`${GOOGLE}/.well-known/openid-configuration`]: {
      issuer: GOOGLE,
      authorization_endpoint: `${GOOGLE}/o/oauth2/v2/auth`,
      token_endpoint: "https://oauth2.googleapis.com/token",
      jwks_uri: "https://www.googleapis.com/oauth2/v3/certs",
    },
    "https://www.googleapis.com/oauth2/v3/certs": { keys: KEY_SETS.google },
    [`${MICROSOFT}/common/v2.0/.well-known/openid-configuration`]: {
      issuer: `${MICROSOFT}/{tenantid}/v2.0`,
      authorization_endpoint: `${MICROSOFT}/common/oauth2/v2.0/authorize`,
      token_endpoint: `${MICROSOFT}/common/oauth2/v2.0/token`,
      jwks_uri: `${MICROSOFT}/common/discovery/v2.0/keys`,
    },
    [`${MICROSOFT}/common/discovery/v2.0/keys`]: { keys: KEY_SETS.microsoft },
  };
  if (documents[url] !== undefined) return json(documents[url]);
  const google = url === "https://oauth2.googleapis.com/token";
  if (google || url === `${MICROSOFT}/common/oauth2/v2.0/token`) {
    await meanwhile?.();
    const form = new URLSearchParams(init?.body as string);
    sentTo = { form, authorization: new Headers(init?.headers).get("authorization") };
    const challenge = createHash("sha256")
      .update(form.get("code_verifier") ?? "")
      .digest("base64url");
    if (form.get("code") !== "a-good-code" || challenge !== begun.challenge) {
      return json({ error: "invalid_grant" }, 400);
    }
    const token =
      typeof answers === "string"
        ? answers
        : google
          ? jwt(answers, KEYS.google.privateKey, "g1")
          : jwt(answers, KEYS.microsoft.privateKey, "m1");
    return json({ id_token: token, token_type: "Bearer" });
  }
  return new Response("not found", { status: 404 });
};

/** What each provider says of an account, for the sign-in under way. */
const now = () => Math.floor(Date.now() / 1000);
const googleSays = (email: string, more: Claims = {}): Claims => ({
  iss: GOOGLE,
  aud: CLIENT.google,
  azp: CLIENT.google,
  sub: `g-${email}`,
  iat: now(),
  exp: now() + 300,
  nonce: begun.nonce,
  email,
  email_verified: true,
  ...more,
});
const microsoftSays = (email: string, more: Claims = {}): Claims => ({
  iss: `${MICROSOFT}/${TENANT}/v2.0`,
  tid: TENANT,
  aud: CLIENT.microsoft,
  sub: `m-${email}`,
  iat: now(),
  exp: now() + 300,
  nonce: begun.nonce,
  email,
  xms_edov: true,
  ...more,
});

// ---------------------------------------------------------------------------
// Asking

let addresses = 0;
function freshAddress(): string {
  addresses += 1;
  return `10.65.${String(Math.floor(addresses / 250))}.${String((addresses % 250) + 1)}`;
}

interface Ask {
  readonly cookies?: Readonly<Record<string, string | undefined>>;
  readonly host?: string;
  readonly from?: string;
  readonly origin?: string;
}
const cookieHeader = (cookies: Ask["cookies"]): Record<string, string> => {
  const pairs = Object.entries(cookies ?? {}).filter(([, v]) => v !== undefined);
  return pairs.length === 0 ? {} : { cookie: pairs.map(([k, v]) => `${k}=${v ?? ""}`).join("; ") };
};
const get = (url: string, ask: Ask = {}) =>
  app.inject({
    method: "GET",
    url,
    headers: {
      host: new URL(ask.host ?? PUBLIC).host,
      accept: HTML,
      // As a browser sent back from the provider says.
      "sec-fetch-site": "cross-site",
      "sec-fetch-mode": "navigate",
      ...cookieHeader(ask.cookies),
    },
    remoteAddress: ask.from ?? freshAddress(),
  });
const post = (url: string, ask: Ask = {}) => {
  const host = ask.host ?? PUBLIC;
  return app.inject({
    method: "POST",
    url,
    headers: {
      host: new URL(host).host,
      origin: ask.origin ?? host,
      accept: HTML,
      "content-type": "application/x-www-form-urlencoded",
      ...cookieHeader(ask.cookies),
    },
    remoteAddress: ask.from ?? freshAddress(),
    payload: "",
  });
};
function cookieOf(reply: LightMyRequestResponse, name: string): string | undefined {
  const set = reply.headers["set-cookie"];
  for (const c of Array.isArray(set) ? set : [String(set)]) {
    const m = new RegExp(`^${name}=([^;]+)`).exec(c);
    if (m?.[1] !== undefined) return m[1];
  }
  return undefined;
}

/** Presses "Sign in with …"; gives this browser's half and what the provider was sent. */
async function start(provider: Provider, ask: Ask = {}) {
  const reply = await post(`/site/account/provider/${provider}`, ask);
  expect(reply.statusCode, reply.body).toBe(303);
  const url = new URL(String(reply.headers.location));
  begun = {
    nonce: url.searchParams.get("nonce") ?? "",
    challenge: url.searchParams.get("code_challenge") ?? "",
  };
  return {
    reply,
    url,
    half: cookieOf(reply, HALF) ?? "",
    state: url.searchParams.get("state") ?? "",
  };
}
/** The provider sends the browser back. */
const back = (
  provider: string,
  query: Record<string, string>,
  half?: string,
  ask: Ask = {},
): Promise<LightMyRequestResponse> =>
  get(`/site/account/provider/${provider}/callback?${new URLSearchParams(query).toString()}`, {
    ...ask,
    cookies: { ...ask.cookies, [HALF]: half },
  });

/** A whole sign-in, the provider saying `says` of the account. */
async function signIn(
  provider: Provider,
  says: () => Claims | string,
  ask: Ask = {},
): Promise<LightMyRequestResponse> {
  const { half, state } = await start(provider, ask);
  answers = says();
  return back(provider, { code: "a-good-code", state }, half, ask);
}
/** The email a browser with this reply's cookies is signed in as, or "". */
async function whoIs(reply: LightMyRequestResponse, host = PUBLIC): Promise<string> {
  const token = cookieOf(reply, SESSION);
  if (token === undefined) return "";
  const page = await get("/site/account", { host, cookies: { [SESSION]: token } });
  return /signed in as ([^<]*?)\.\s*</.exec(page.body)?.[1] ?? "";
}
function refusedAs(reply: LightMyRequestResponse, why?: string): void {
  expect([reply.statusCode, reply.headers.location]).toEqual([303, FAILED]);
  expect(cookieOf(reply, SESSION)).toBeUndefined();
  if (why !== undefined) expect(logged.at(-1)?.code).toBe(why);
}

async function staffCall(
  method: "GET" | "PUT" | "DELETE" | "POST",
  url: string,
  as: string,
  body?: unknown,
  site: SiteId = w.a1,
) {
  const token = staff[as] ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      host: "localhost",
      origin: ADMIN,
      [SITE_HEADER]: site,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return {
    status: res.statusCode,
    body: res.body,
    json: res.body === "" ? {} : res.json<Record<string, unknown>>(),
  };
}
const details = (provider: Provider) => `/api/system/visitor-providers/${provider}`;
const switchOf = (provider: Provider, site: SiteId = w.a1) =>
  `/api/sites/${site}/visitor-providers/${provider}`;
const turn = async (provider: Provider, on: boolean, site: SiteId = w.a1) => {
  const r = await staffCall("PUT", switchOf(provider, site), "root", { on }, site);
  expect(r.status, r.body).toBe(200);
};
const turnSignIn = async (on: boolean, site: SiteId = w.a1) => {
  const r = await staffCall("PUT", `/api/sites/${site}/visitor-sign-in`, "root", { on }, site);
  expect(r.status).toBe(200);
  // A page keeps its site's look for up to two seconds.
  await new Promise((resolve) => setTimeout(resolve, 2_100));
};
const versionOf = async (provider: Provider): Promise<number> => {
  const r = await staffCall("GET", `/api/sites/${w.a1}/visitor-providers`, "root");
  const list = r.json.providers as { provider: string; details?: { version: number } }[];
  return list.find((p) => p.provider === provider)?.details?.version ?? 0;
};

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_s655_reader_${newSiteId().slice(0, 8)}`;
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", readerRole));
  } finally {
    await server.close();
  }
  await w.db.transaction((q) => grantPublicReaderRole(q, readerRole));
  const url = new URL(w.testDb.url);
  url.username = readerRole;
  reader = openDatabase(url.toString(), { max: 4 });
  staff.root = (await fullSession(w.db, w.root, w.a)).token;
  staff.manager = (await fullSession(w.db, w.manager, w.a)).token;
  staff.cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
  staff.stranger = (await fullSession(w.db, w.stranger, w.b)).token;
  dir = mkdtempSync(join(tmpdir(), "oculus-s655-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-s655-files-"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    visitorProviderFetch: madeUp,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC},${SECOND}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1},${SECOND}=${w.a2}`,
      OCULUS_FILES_DIR: filesDir,
    },
    adminFiles: loadAdminFiles(dir),
    log: (record) => {
      if ((record as ApiLogRecord).event === "provider_sign_in_failed") {
        logged.push(record as ApiLogRecord);
      }
    },
  });
}, 180_000);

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

describe("setting it up", () => {
  it("is off until the details are entered and the site's manager turns it on", async () => {
    const nothing = async () => {
      const missing = (await get("/no-such-page")).body;
      const r = await post("/site/account/provider/google");
      expect([r.statusCode, r.body]).toEqual([404, missing]);
      const b = await back(
        "google",
        { code: "a-good-code", state: "A".repeat(43) },
        "B".repeat(43),
      );
      expect(b.statusCode === 404 || b.headers.location === FAILED).toBe(true);
      expect(cookieOf(b, SESSION)).toBeUndefined();
      expect((await get("/site/account")).body).not.toContain("Sign in with Google");
    };
    await nothing();
    await turnSignIn(true);
    await nothing();
    // No details yet: a manager can't turn it on.
    const early = await staffCall("PUT", switchOf("google"), "manager", { on: true });
    expect([early.status, early.body]).toEqual([
      422,
      expect.stringContaining("provider_not_ready"),
    ]);

    // Only a system manager enters them, with everything they need.
    const entered = { clientId: CLIENT.google, clientSecret: SECRET.google, version: 0 };
    for (const who of ["manager", "cataloger", "stranger"]) {
      expect((await staffCall("PUT", details("google"), who, entered)).status).toBe(403);
      expect((await staffCall("DELETE", details("google"), who)).status).toBe(403);
    }
    for (const bad of [
      { ...entered, clientId: "" },
      { ...entered, clientId: "two words" },
      { ...entered, clientSecret: "short" },
      { clientId: CLIENT.google, version: 0 },
      { ...entered, version: "0" },
    ]) {
      expect((await staffCall("PUT", details("google"), "root", bad)).status).toBe(422);
    }
    expect(
      (await staffCall("PUT", details("google"), "root", { ...entered, version: 1 })).status,
    ).toBe(412);
    expect(
      (await staffCall("PUT", "/api/system/visitor-providers/facebook", "root", entered)).status,
    ).toBe(404);
    const saved = await staffCall("PUT", details("google"), "root", entered);
    expect([saved.status, saved.body]).toEqual([204, ""]);
    await nothing();

    // The site's manager turns it on, and sees no details; nobody sees the secret.
    for (const who of ["cataloger", "stranger"]) {
      expect((await staffCall("PUT", switchOf("google"), who, { on: true })).status).toBe(404);
      expect((await staffCall("GET", `/api/sites/${w.a1}/visitor-providers`, who)).status).toBe(
        404,
      );
    }
    expect((await staffCall("PUT", switchOf("google", w.a2), "manager", { on: true })).status).toBe(
      404,
    );
    const on = await staffCall("PUT", switchOf("google"), "manager", { on: true });
    expect(on.json).toEqual({
      canEdit: false,
      providers: [
        {
          provider: "google",
          ready: true,
          on: true,
          callback: `${PUBLIC}/site/account/provider/google/callback`,
        },
        {
          provider: "microsoft",
          ready: false,
          on: false,
          callback: `${PUBLIC}/site/account/provider/microsoft/callback`,
        },
      ],
    });
    const seen = await staffCall("GET", `/api/sites/${w.a1}/visitor-providers`, "root");
    expect(seen.body).toContain('"secretHint":"GGGG"');
    expect(seen.body).not.toContain(SECRET.google);
    const kept = await w.db.rows<{ text: string; sealed: string }>(sql`
      SELECT row_to_json(p)::text AS text, encode(client_secret_sealed, 'escape') AS sealed
      FROM public.visitor_providers p`);
    expect(JSON.stringify(kept)).not.toContain(SECRET.google);

    // The page offers it, beside the code; its forms may end there and nowhere else.
    const page = await get("/site/account");
    expect(page.body).toContain("Sign in with Google");
    expect(page.body).not.toContain("Sign in with Microsoft");
    const csp = String(page.headers["content-security-policy"]);
    expect(csp).toContain(`form-action 'self' ${GOOGLE};`);
    expect(csp).not.toContain("microsoft");
    expect(String((await get("/")).headers["content-security-policy"])).toContain(
      "form-action 'self';",
    );
    // The other site doesn't.
    await turnSignIn(true, w.a2);
    expect((await get("/site/account", { host: SECOND })).body).not.toContain("Google");
    expect((await post("/site/account/provider/google", { host: SECOND })).statusCode).toBe(404);

    const ms = { clientId: CLIENT.microsoft, clientSecret: SECRET.microsoft, version: 0 };
    expect((await staffCall("PUT", details("microsoft"), "root", ms)).status).toBe(204);
    await turn("microsoft", true);
  }, 60_000);

  it("keeps each change in the log, never a secret, and says so to staff", async () => {
    const log = await w.db.rows<{ action: string; provider: string }>(
      sql`SELECT action, provider FROM public.visitor_provider_events ORDER BY occurred_at`,
    );
    expect(log).toEqual([
      { action: "provider_saved", provider: "google" },
      { action: "provider_on", provider: "google" },
      { action: "provider_saved", provider: "microsoft" },
      { action: "provider_on", provider: "microsoft" },
    ]);
    await expect(w.db.execute(sql`DELETE FROM public.visitor_provider_events`)).rejects.toThrow();
    const audit = await staffCall("GET", "/api/audit", "root");
    expect(audit.status, audit.body).toBe(200);
    expect(audit.body).toContain("provider_on");
    expect(audit.body).toContain("Microsoft");
    expect(audit.body).not.toContain(SECRET.google);
  });
});

describe("signing in", () => {
  beforeEach(() => {
    reached.length = 0;
    logged.length = 0;
  });

  it("sends the browser to the provider's own address, and reaches no one itself", async () => {
    for (const [provider, at] of [
      ["google", `${GOOGLE}/o/oauth2/v2/auth`],
      ["microsoft", `${MICROSOFT}/common/oauth2/v2.0/authorize`],
    ] as const) {
      const { url, half, state, reply } = await start(provider);
      expect(`${url.origin}${url.pathname}`).toBe(at);
      expect(Object.fromEntries(url.searchParams)).toMatchObject({
        response_type: "code",
        client_id: CLIENT[provider],
        redirect_uri: `${PUBLIC}/site/account/provider/${provider}/callback`,
        scope: "openid email",
        code_challenge_method: "S256",
      });
      // This browser's half never leaves it; the database can't finish a sign-in.
      expect(url.href).not.toContain(half);
      const rows = JSON.stringify(
        await w.db.rows(sql`SELECT * FROM public.visitor_provider_states`),
      );
      expect(rows).not.toContain(half);
      expect(rows).not.toContain(state);
      const cookie = String(reply.headers["set-cookie"]);
      for (const part of ["Secure", "HttpOnly", "SameSite=Lax", "Path=/", "Max-Age=600"]) {
        expect(cookie).toContain(part);
      }
    }
    expect(reached).toEqual([]);
  });

  it("signs a visitor in with each, once their address is one it answers for", async () => {
    const google = await signIn("google", () => googleSays("Ada.Invented@gmail.com"));
    expect(google.headers.location).toBe("/site/account");
    expect(await whoIs(google)).toBe("ada.invented@gmail.com");
    expect(sentTo?.form.get("redirect_uri")).toBe(
      `${PUBLIC}/site/account/provider/google/callback`,
    );
    expect(Buffer.from((sentTo?.authorization ?? "").slice(6), "base64").toString()).toBe(
      `${CLIENT.google}:${SECRET.google}`,
    );
    // Its half is used up.
    expect(String(google.headers["set-cookie"])).toContain(`${HALF}=; Max-Age=0`);
    // An organization's own Google address, and Microsoft's: a tenant's, and a personal one.
    expect(
      await whoIs(
        await signIn("google", () =>
          googleSays("ada@invented.example", { hd: "invented.example" }),
        ),
      ),
    ).toBe("ada@invented.example");
    expect(await whoIs(await signIn("microsoft", () => microsoftSays("bo@invented.example")))).toBe(
      "bo@invented.example",
    );
    const personal = { tid: PERSONAL, iss: `${MICROSOFT}/${PERSONAL}/v2.0`, xms_edov: "1" };
    expect(
      await whoIs(
        await signIn("microsoft", () => microsoftSays("cy.invented@outlook.com", personal)),
      ),
    ).toBe("cy.invented@outlook.com");
    // The same visitor as by the emailed code, and again by the same account.
    const code = await startVisitorCode(w.db, w.a, w.a1, "ada.invented@gmail.com");
    await finishVisitorCode(w.db, w.a, w.a1, code?.token, code?.code);
    const again = await signIn("google", () =>
      googleSays("ada.invented@gmail.com", {
        sub: "g-Ada.Invented@gmail.com",
      }),
    );
    expect(await whoIs(again)).toBe("ada.invented@gmail.com");
    expect(
      await w.db.rows(
        sql`SELECT 1 FROM public.visitor_accounts WHERE email = 'ada.invented@gmail.com'`,
      ),
    ).toHaveLength(1);
    // Only the fixed addresses were ever reached.
    for (const url of reached) {
      expect([
        "accounts.google.com",
        "oauth2.googleapis.com",
        "www.googleapis.com",
        "login.microsoftonline.com",
      ]).toContain(new URL(url).host);
    }
  });

  it("refuses an address the provider doesn't answer for", async () => {
    const cases: [Provider, () => Claims, string][] = [
      ["google", () => googleSays("x1@gmail.com", { email_verified: false }), "email_unverified"],
      [
        "google",
        () => googleSays("x2@gmail.com", { email_verified: undefined }),
        "email_unverified",
      ],
      // Verified once, but not Gmail's nor a Workspace's: it may be someone else's by now.
      ["google", () => googleSays("x3@invented.example"), "email_unverified"],
      ["google", () => googleSays("x4@invented.example", { hd: "" }), "email_unverified"],
      ["google", () => googleSays("x5@gmail.com.invented.example"), "email_unverified"],
      ["google", () => googleSays("x6@gmail.com", { email: undefined }), "email_missing"],
      // A tenant's administrator may type any address as a user's.
      [
        "microsoft",
        () => microsoftSays("y1@invented.example", { xms_edov: undefined }),
        "email_unverified",
      ],
      [
        "microsoft",
        () => microsoftSays("y2@invented.example", { xms_edov: false }),
        "email_unverified",
      ],
      [
        "microsoft",
        () => microsoftSays("y3@invented.example", { xms_edov: "0" }),
        "email_unverified",
      ],
      [
        "microsoft",
        () => microsoftSays("y4@invented.example", { xms_edov: undefined, email_verified: true }),
        "email_unverified",
      ],
      [
        "microsoft",
        () => microsoftSays("y5@invented.example", { email_verified: false }),
        "email_unverified",
      ],
      // A guest of the tenant, whose address another one's administrator set.
      [
        "microsoft",
        () => microsoftSays("y6@invented.example", { idp: `${MICROSOFT}/${OTHER_TENANT}/v2.0` }),
        "token_tenant",
      ],
    ];
    for (const [provider, says, why] of cases) refusedAs(await signIn(provider, says), why);
    expect(
      await w.db.rows(sql`SELECT 1 FROM public.visitor_accounts WHERE email ~ '^[xy][0-9]@'`),
    ).toEqual([]);
    // The page says one thing for all, and still offers the code.
    const page = (await get(FAILED)).body;
    expect(page).toContain("That sign-in didn&#39;t work.");
    expect(page).toContain("Sign in with Google");
  });

  it("refuses a token that isn't the provider's own, for this client, this sign-in and now", async () => {
    const good = "mallory@gmail.com";
    const g = (more: Claims) => () => googleSays(good, more);
    const m = (more: Claims) => () => microsoftSays("mallory@invented.example", more);
    const cases: [Provider, () => Claims | string, string][] = [
      ["google", () => jwt(googleSays(good), KEYS.stranger.privateKey, "g1"), "token_signature"],
      ["google", () => jwt(googleSays(good), KEYS.google.privateKey, "other"), "token_key_unknown"],
      ["google", () => `${b64({ alg: "none" })}.${b64(googleSays(good))}.`, "token_malformed"],
      [
        "google",
        () => `${b64({ alg: "HS256", kid: "g1" })}.${b64(googleSays(good))}.AAAA`,
        "token_algorithm",
      ],
      ["google", () => "nonsense", "token_malformed"],
      // Microsoft's own token handed over as Google's, and the other way round.
      [
        "google",
        () => jwt(microsoftSays(good), KEYS.microsoft.privateKey, "m1"),
        "token_key_unknown",
      ],
      ["microsoft", () => jwt(googleSays(good), KEYS.google.privateKey, "g1"), "token_tenant"],
      ["google", g({ iss: "https://accounts.google.com.invented.example" }), "token_issuer"],
      ["google", g({ aud: "another-client" }), "token_audience"],
      [
        "google",
        g({ aud: [CLIENT.google, "another-client"], azp: "another-client" }),
        "token_audience",
      ],
      ["google", g({ azp: "another-client" }), "token_audience"],
      ["google", g({ nonce: "C".repeat(43) }), "token_nonce"],
      ["google", g({ nonce: undefined }), "token_nonce"],
      ["google", g({ exp: now() - 120 }), "token_expired"],
      ["google", g({ exp: undefined }), "token_expired"],
      ["google", g({ iat: now() + 600 }), "token_expired"],
      ["google", g({ iat: now() - 3600 }), "token_expired"],
      ["google", g({ sub: undefined }), "token_subject"],
      // The tenant named, the issuer and the key must be one and the same.
      ["microsoft", m({ tid: OTHER_TENANT }), "token_issuer"],
      ["microsoft", m({ iss: `${MICROSOFT}/${OTHER_TENANT}/v2.0` }), "token_issuer"],
      ["microsoft", m({ iss: `${MICROSOFT}/common/v2.0` }), "token_issuer"],
      ["microsoft", m({ tid: undefined }), "token_tenant"],
      ["microsoft", m({ tid: "../../evil" }), "token_tenant"],
      ["microsoft", m({ aud: CLIENT.google }), "token_audience"],
      [
        "microsoft",
        () => jwt(microsoftSays("mallory@invented.example"), KEYS.oneTenant.privateKey, "m2"),
        "token_key_unknown",
      ],
    ];
    for (const [provider, says, why] of cases) refusedAs(await signIn(provider, says), why);
    expect(
      await w.db.rows(sql`SELECT 1 FROM public.visitor_accounts WHERE email LIKE 'mallory@%'`),
    ).toEqual([]);
    // What is logged is a fixed code: no address, code or token.
    const log = JSON.stringify(logged);
    expect(log).not.toContain("@");
    expect(log).not.toContain("a-good-code");
  });

  it("finishes only in the browser and on the site that started it, once, in ten minutes", async () => {
    const says = () => googleSays("state@gmail.com");
    const good = async () => {
      const s = await start("google");
      answers = says();
      return { ...s, query: { code: "a-good-code", state: s.state } };
    };
    // Another browser: no half, another sign-in's, a made-up one. (An attacker's
    // own sign-in, handed to someone else as a link, is this.)
    const a = await good();
    const theirs = await start("google");
    for (const half of [undefined, theirs.half, "A".repeat(43), "short"]) {
      refusedAs(await back("google", a.query, half), "state");
    }
    // The wrong state, none, two, or a sign-in started with the other provider.
    refusedAs(await back("google", { ...a.query, state: theirs.state }, a.half), "state");
    refusedAs(await back("google", { code: "a-good-code" }, a.half), "state");
    refusedAs(
      await get(
        `/site/account/provider/google/callback?code=a-good-code&state=${a.state}&state=${a.state}`,
        { cookies: { [HALF]: a.half } },
      ),
      "state",
    );
    refusedAs(await back("microsoft", a.query, a.half), "state");
    // None of that ended it, and nothing outside was asked for any of it.
    expect(reached).toEqual([]);
    // On the organization's other site, even with it on there.
    await turn("google", true, w.a2);
    refusedAs(await back("google", a.query, a.half, { host: SECOND }), "state");
    await turn("google", false, w.a2);
    begun = {
      nonce: a.url.searchParams.get("nonce") ?? "",
      challenge: a.url.searchParams.get("code_challenge") ?? "",
    };
    answers = says();
    expect(await whoIs(await back("google", a.query, a.half))).toBe("state@gmail.com");
    refusedAs(await back("google", a.query, a.half), "state");

    // Refused at the provider, or a code that isn't good: used up all the same.
    const b = await good();
    refusedAs(await back("google", { error: "access_denied", state: b.state }, b.half), "denied");
    refusedAs(await back("google", b.query, b.half), "state");
    const c = await good();
    refusedAs(
      await back("google", { code: "a-bad-code", state: c.state }, c.half),
      "token_exchange_failed",
    );
    refusedAs(await back("google", c.query, c.half), "state");

    // Two at once: one gets in.
    const d = await good();
    const both = await Promise.all([1, 2].map(() => back("google", d.query, d.half)));
    expect(both.filter((r) => cookieOf(r, SESSION) !== undefined)).toHaveLength(1);

    // Eleven minutes later.
    const e = await good();
    await w.db.transaction(async (tx) => {
      await tx.execute(
        sql`ALTER TABLE public.visitor_provider_states DISABLE TRIGGER visitor_provider_states_fixed`,
      );
      await tx.execute(sql`
        UPDATE public.visitor_provider_states
        SET created_at = created_at - interval '11 minutes',
            expires_at = expires_at - interval '11 minutes'`);
      await tx.execute(sql`
        ALTER TABLE public.visitor_provider_states
        ENABLE ALWAYS TRIGGER visitor_provider_states_fixed`);
    });
    refusedAs(await back("google", e.query, e.half), "state");
    await runCleanup(w.db);
    expect(await w.db.rows(sql`SELECT 1 FROM public.visitor_provider_states`)).toEqual([]);
    await start("google");
    await expect(
      w.db.execute(sql`UPDATE public.visitor_provider_states SET nonce = code_challenge`),
    ).rejects.toMatchObject({ constraint: "visitor_accounts_fixed" });
  });

  it("starts only from the site's own page, and never sends anyone anywhere else", async () => {
    const elsewhere = await post("/site/account/provider/google", {
      origin: "https://elsewhere.example",
    });
    expect(elsewhere.statusCode).toBe(403);
    expect((await get("/site/account/provider/google")).statusCode).not.toBe(303);
    for (const p of ["facebook", "constructor", "__proto__", "Google"]) {
      expect((await post(`/site/account/provider/${p}`)).statusCode).toBe(404);
      expect((await get(`/site/account/provider/${p}/callback?state=x&code=y`)).statusCode).toBe(
        404,
      );
    }
    // No parameter, and no header, moves where the browser comes back to or goes next.
    const { state, half, url } = await start("google", {});
    expect(url.searchParams.get("redirect_uri")).toBe(
      `${PUBLIC}/site/account/provider/google/callback`,
    );
    const forged = await app.inject({
      method: "POST",
      url: "/site/account/provider/google?redirect_uri=https://evil.example&return=https://evil.example",
      headers: {
        host: "127.0.0.1",
        origin: PUBLIC,
        accept: HTML,
        "x-forwarded-host": "evil.example",
        "content-type": "application/x-www-form-urlencoded",
      },
      remoteAddress: freshAddress(),
      payload: "redirect_uri=https%3A%2F%2Fevil.example&return=https%3A%2F%2Fevil.example",
    });
    expect(String(forged.headers.location)).not.toContain("evil");
    answers = googleSays("redirect@gmail.com");
    begun = { ...begun, nonce: url.searchParams.get("nonce") ?? "" };
    answers = googleSays("redirect@gmail.com");
    const done = await back(
      "google",
      {
        code: "a-good-code",
        state,
        redirect_uri: "https://evil.example",
        return: "//evil.example",
        next: "https://evil.example",
      },
      half,
    );
    expect(done.headers.location).toBe("/site/account");
  });

  it("ties an account at the provider and a visitor to each other only", async () => {
    const first = { sub: "one" };
    expect(await whoIs(await signIn("google", () => googleSays("tied@gmail.com", first)))).toBe(
      "tied@gmail.com",
    );
    // Another account there now says it has the address; and the first says it has another.
    refusedAs(
      await signIn("google", () => googleSays("tied@gmail.com", { sub: "two" })),
      "account",
    );
    refusedAs(await signIn("google", () => googleSays("moved@gmail.com", first)), "account");
    // The same `sub` from another Microsoft tenant is another account.
    const sub = { sub: "same" };
    const other = { ...sub, tid: OTHER_TENANT, iss: `${MICROSOFT}/${OTHER_TENANT}/v2.0` };
    expect(
      await whoIs(await signIn("microsoft", () => microsoftSays("t1@invented.example", sub))),
    ).toBe("t1@invented.example");
    refusedAs(
      await signIn("microsoft", () => microsoftSays("t1@invented.example", other)),
      "account",
    );
    expect(
      await whoIs(await signIn("microsoft", () => microsoftSays("t2@invented.example", other))),
    ).toBe("t2@invented.example");

    // The visitor unlinks it on their own page; the next one is tied in its place.
    const mine = await signIn("google", () => googleSays("tied@gmail.com", first));
    const cookies = { [SESSION]: cookieOf(mine, SESSION) };
    expect((await get("/site/account", { cookies })).body).toContain("Unlink your Google account");
    expect((await post("/site/account/provider/google/remove")).headers.location).toBe(
      "/site/account",
    );
    refusedAs(
      await signIn("google", () => googleSays("tied@gmail.com", { sub: "two" })),
      "account",
    );
    expect((await post("/site/account/provider/google/remove", { cookies })).statusCode).toBe(303);
    expect((await get("/site/account", { cookies })).body).not.toContain("Unlink");
    expect(
      await whoIs(await signIn("google", () => googleSays("tied@gmail.com", { sub: "two" }))),
    ).toBe("tied@gmail.com");
  });

  it("limits how often one computer may start", async () => {
    const from = freshAddress();
    for (let n = 0; n < VISITOR_LIMITS.providerStartsPerAddressPerHour; n += 1) {
      expect((await post("/site/account/provider/google", { from })).statusCode).toBe(303);
    }
    const over = await post("/site/account/provider/google", { from });
    expect(over.statusCode).toBe(429);
    expect(over.headers.location).toBeUndefined();
    expect((await post("/site/account/provider/google")).statusCode).toBe(303);
  });

  it("never gives a visitor anything of the staff's, whoever's address it is", async () => {
    // The system manager's own address, vouched for by the provider.
    const [row] = await w.db.rows<{ email: string }>(
      sql`SELECT email FROM public.users WHERE id = ${w.root}::uuid`,
    );
    const email = row?.email ?? "";
    const before = await w.db.rows(sql`SELECT count(*)::int AS n FROM public.sessions`);
    const reply = await signIn("google", () =>
      googleSays(email, { hd: "invented.example", sub: "the-managers" }),
    );
    expect(await whoIs(reply)).toBe(email);
    const token = cookieOf(reply, SESSION) ?? "";
    expect(cookieOf(reply, OCULUS_COOKIES.session)).toBeUndefined();
    expect(await w.db.rows(sql`SELECT count(*)::int AS n FROM public.sessions`)).toEqual(before);
    expect(
      await w.db.rows(sql`
        SELECT 1 FROM public.visitor_accounts v JOIN public.users u ON u.id = v.id
        UNION ALL SELECT 1 FROM public.sign_in_provider_accounts`),
    ).toEqual([]);

    const routes = staffApiRoutes({ db: w.db, service: w.service, log: () => undefined });
    expect(routes.length).toBeGreaterThan(300);
    for (const route of routes) {
      const url = route.path
        .replace(/:([A-Za-z]+)/g, (_, name: string) =>
          name === "provider" ? "google" : name === "id" ? w.a1 : "x",
        )
        .replace("*", "x");
      const ask = (cookie: string | undefined) =>
        app.inject({
          method: route.method,
          url,
          headers: {
            host: "localhost",
            origin: ADMIN,
            [SITE_HEADER]: w.a1,
            [CSRF_HEADER]: csrfTokenFor(token) ?? "",
            ...(cookie === undefined ? {} : { cookie }),
          },
          remoteAddress: freshAddress(),
        });
      const none = await ask(undefined);
      for (const cookie of [`${SESSION}=${token}`, `${OCULUS_COOKIES.session}=${token}`]) {
        const r = await ask(cookie);
        expect([route.method, url, r.statusCode, r.body]).toEqual([
          route.method,
          url,
          none.statusCode,
          none.body,
        ]);
        if (url.startsWith("/api/")) expect(r.statusCode).not.toBe(200);
      }
    }
    // Nor does a visitor's half-finished sign-in finish a staff one, or its callback exist here.
    const s = await start("google");
    answers = googleSays(email, { hd: "invented.example" });
    const staffs = await app.inject({
      method: "GET",
      url: `/api/sign-in/provider/callback?code=a-good-code&state=${s.state}`,
      headers: {
        host: "localhost",
        cookie: `${OCULUS_COOKIES.provider}=${s.half}; ${HALF}=${s.half}`,
      },
      remoteAddress: freshAddress(),
    });
    expect(staffs.headers.location).toBe("/sign-in?provider=failed");
    expect(cookieOf(staffs, OCULUS_COOKIES.session)).toBeUndefined();
    const onAdmin = await app.inject({
      method: "GET",
      url: `/site/account/provider/google/callback?code=a-good-code&state=${s.state}`,
      headers: { host: "localhost", accept: HTML, cookie: `${HALF}=${s.half}` },
      remoteAddress: freshAddress(),
    });
    expect(cookieOf(onAdmin, SESSION)).toBeUndefined();
  }, 120_000);
});

describe("ending it", () => {
  const signedInWith = async (provider: Provider, email: string) => {
    const reply = await signIn(provider, () =>
      provider === "google" ? googleSays(email) : microsoftSays(email),
    );
    const token = cookieOf(reply, SESSION);
    return async () =>
      (await get("/site/account", { cookies: { [SESSION]: token } })).body.includes(email);
  };

  it("ends the sign-ins that came by one turned off, and those under way, not others", async () => {
    const google = await signedInWith("google", "ends@gmail.com");
    const microsoft = await signedInWith("microsoft", "ends@invented.example");
    expect([await google(), await microsoft()]).toEqual([true, true]);
    const s = await start("google");
    answers = googleSays("ends@gmail.com");
    await turn("google", false);
    expect([await google(), await microsoft()]).toEqual([false, true]);
    refusedAs(await back("google", { code: "a-good-code", state: s.state }, s.half), "state");
    expect((await post("/site/account/provider/google")).statusCode).toBe(404);
    await turn("google", true);
    expect(await google()).toBe(false);
  });

  it("refuses a sign-in whose provider was turned off or changed while it was asked", async () => {
    for (const change of [
      () => turn("google", false),
      async () => {
        const r = await staffCall("PUT", details("google"), "root", {
          clientId: CLIENT.google,
          clientSecret: SECRET.google,
          version: await versionOf("google"),
        });
        expect(r.status, r.body).toBe(204);
      },
    ]) {
      meanwhile = change;
      try {
        refusedAs(await signIn("google", () => googleSays("late@gmail.com")), "account");
      } finally {
        meanwhile = undefined;
      }
      expect(
        await w.db.rows(sql`SELECT 1 FROM public.visitor_accounts WHERE email = 'late@gmail.com'`),
      ).toEqual([]);
      await turn("google", true);
    }
  });

  it("asks for a new secret with a new client, and ends what the old one made", async () => {
    const google = await signedInWith("google", "client@gmail.com");
    const version = await versionOf("google");
    const to = (body: Claims) => staffCall("PUT", details("google"), "root", body);
    expect((await to({ clientId: "a-new-client", version })).status).toBe(422);
    expect((await to({ clientId: CLIENT.google, version: version + 5 })).status).toBe(412);
    // The same client: its secret is kept, and nobody is signed out.
    expect((await to({ clientId: CLIENT.google, version })).status).toBe(204);
    expect(await google()).toBe(true);
    expect(
      (await to({ clientId: "a-new-client", clientSecret: SECRET.google, version: version + 1 }))
        .status,
    ).toBe(204);
    expect(await google()).toBe(false);
    expect(
      await w.db.rows(
        sql`SELECT 1 FROM public.visitor_provider_accounts WHERE provider = 'google'`,
      ),
    ).toEqual([]);
    // A token for the old client no longer does.
    refusedAs(await signIn("google", () => googleSays("client@gmail.com")), "token_audience");
  });

  it("takes everything of a provider's with its details, and of a visitor's with their account", async () => {
    const microsoft = await signedInWith("microsoft", "gone@invented.example");
    const reply = await signIn("microsoft", () => microsoftSays("leaves@invented.example"));
    const cookies = { [SESSION]: cookieOf(reply, SESSION) };
    expect((await post("/site/account/delete", { cookies })).statusCode).toBe(303);
    expect(
      await w.db.rows(
        sql`SELECT 1 FROM public.visitor_provider_accounts WHERE subject = 'm-leaves@invented.example'`,
      ),
    ).toEqual([]);
    expect((await staffCall("DELETE", details("microsoft"), "root")).status).toBe(204);
    expect((await staffCall("DELETE", details("microsoft"), "root")).status).toBe(404);
    expect(await microsoft()).toBe(false);
    for (const left of [
      sql`SELECT 1 FROM public.visitor_provider_accounts WHERE provider = 'microsoft'`,
      sql`SELECT 1 FROM public.visitor_provider_sites WHERE provider = 'microsoft'`,
      sql`SELECT 1 FROM public.visitor_provider_states WHERE provider = 'microsoft'`,
    ]) {
      expect(await w.db.rows(left)).toEqual([]);
    }
    expect((await get("/site/account")).body).not.toContain("with Microsoft");
  });

  it("stops with the site's sign-in", async () => {
    const s = await start("google");
    await turnSignIn(false);
    expect((await post("/site/account/provider/google")).statusCode).toBe(404);
    const late = await back("google", { code: "a-good-code", state: s.state }, s.half);
    expect(late.statusCode).toBe(404);
    expect(await w.db.rows(sql`SELECT 1 FROM public.visitor_provider_states`)).toEqual([]);
  });
});

describe("a site at a path on the admin's own host (D-230)", () => {
  it("comes back to its own address there, with cookies of its own", async () => {
    const env = {
      NODE_ENV: "development",
      OCULUS_ORIGINS: ADMIN,
      OCULUS_ADMIN_ORIGIN: "https://oculus.invented.example",
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PATH_SITES: `archives=${w.a1}`,
      OCULUS_TRUSTED_PROXY: "loopback",
      OCULUS_FILES_DIR: filesDir,
    };
    const paths = pathSitesFromEnv(env);
    if (paths === undefined) throw new Error("no path sites");
    await turnSignIn(true);
    const build = (publicAddress?: (origin: string) => string) =>
      buildAdminServer({
        db: w.db,
        publicDb: reader,
        visitorProviderFetch: madeUp,
        env: withPathSites(
          { ...env, OCULUS_ORIGINS: `${ADMIN},https://oculus.invented.example` },
          paths,
        ),
        adminFiles: loadAdminFiles(dir),
        log: () => undefined,
        ...(publicAddress === undefined ? {} : { publicAddress }),
      });
    const ask = async (
      server: FastifyInstance,
      method: "GET" | "POST",
      url: string,
      cookie = "",
    ) => {
      const route = routePathSite(paths, url, {
        host: "oculus.invented.example",
        origin: "https://oculus.invented.example",
        accept: HTML,
        ...(cookie === "" ? {} : { cookie }),
        ...(method === "POST" ? { "content-type": "application/x-www-form-urlencoded" } : {}),
      });
      if (route.kind !== "site") throw new Error("not the site's");
      const r = await server.inject({
        method,
        url: route.url,
        headers: {
          ...route.headers,
          "x-forwarded-proto": "https",
          "x-forwarded-for": freshAddress(),
        },
        remoteAddress: "127.0.0.1",
        ...(method === "POST" ? { payload: "" } : {}),
      });
      return rewriteAnswer(paths, route.site, {
        status: r.statusCode,
        headers: r.headers as Record<string, string | string[]>,
        body: r.rawPayload,
      });
    };
    const START = "/archives/site/account/provider/google";
    const one = await build((origin) => replaceStandIns(paths, origin));
    try {
      const started = await ask(one, "POST", START);
      expect(started.status, started.body.toString()).toBe(303);
      const to = new URL(String(started.headers.location));
      expect(to.origin).toBe(GOOGLE);
      expect(to.searchParams.get("redirect_uri")).toBe(
        `https://oculus.invented.example${START}/callback`,
      );
      const set = [started.headers["set-cookie"]].flat().join();
      expect(set).toContain(`${HALF}-archives=`);
      const half = new RegExp(`${HALF}-archives=([^;]+)`).exec(set)?.[1] ?? "";
      begun = {
        nonce: to.searchParams.get("nonce") ?? "",
        challenge: to.searchParams.get("code_challenge") ?? "",
      };
      answers = googleSays("path@gmail.com", { aud: "a-new-client", azp: "a-new-client" });
      const query = `code=a-good-code&state=${to.searchParams.get("state") ?? ""}`;
      // Under another site's name, or none, the half isn't this site's.
      const other = await ask(one, "GET", `${START}/callback?${query}`, `${HALF}=${half}`);
      expect(other.headers.location).toBe(`/archives${FAILED}`);
      const done = await ask(one, "GET", `${START}/callback?${query}`, `${HALF}-archives=${half}`);
      expect(done.headers.location).toBe("/archives/site/account");
      expect([done.headers["set-cookie"]].flat().join()).toContain(`${SESSION}-archives=`);
      expect(sentTo?.form.get("redirect_uri")).toBe(
        `https://oculus.invented.example${START}/callback`,
      );
    } finally {
      await one.close();
    }
    // A start that knows no address for the stand-in offers it to nobody.
    const none = await build();
    try {
      expect((await ask(none, "POST", START)).status).toBe(404);
      const page = await ask(none, "GET", "/archives/site/account");
      expect(page.body.toString()).not.toContain("Sign in with Google");
    } finally {
      await none.close();
    }
  }, 60_000);
});

describe("where a reply may send a browser", () => {
  it("is the site's own pages, or one of the two sign-in addresses exactly", () => {
    const refused = (to: string) => replyHeaderProblem("location", to) !== undefined;
    expect(refused("/site/account")).toBe(false);
    expect(refused(`${GOOGLE}/o/oauth2/v2/auth?client_id=x&state=y`)).toBe(false);
    for (const to of [
      "https://evil.example",
      "//evil.example",
      GOOGLE,
      `${GOOGLE}/o/oauth2/v2/auth`,
      `${GOOGLE}/o/oauth2/v2/auth/?x=1`,
      `${GOOGLE}/logout?continue=https://evil.example`,
      `${GOOGLE}/o/oauth2/v2/auth?continue=https://evil.example`,
      `${GOOGLE}.evil.example/o/oauth2/v2/auth?x=1`,
      `${GOOGLE}@evil.example/?x=1`,
      `${MICROSOFT}/${TENANT}/oauth2/v2.0/authorize?x=1`,
      "http://accounts.google.com/o/oauth2/v2/auth?x=1",
    ]) {
      expect([to, refused(to)]).toEqual([to, true]);
    }
  });
});

describe("a token checked by itself", () => {
  it("doesn't take one for a tenant whose key it isn't, or without a key", () => {
    const expected = { clientId: CLIENT.microsoft, nonce: "n" };
    const claims = microsoftSays("z@invented.example", { nonce: "n" });
    const token = jwt(claims, KEYS.microsoft.privateKey, "m1");
    expect(verifyVisitorToken("microsoft", token, KEY_SETS.microsoft, expected).ok).toBe(true);
    expect(verifyVisitorToken("microsoft", token, [], expected)).toEqual({
      ok: false,
      reason: "token_key_unknown",
    });
    expect(
      verifyVisitorToken(
        "microsoft",
        token,
        [{ ...KEY_SETS.microsoft[0], issuer: `${MICROSOFT}/${OTHER_TENANT}/v2.0` }],
        expected,
      ),
    ).toEqual({ ok: false, reason: "token_key_unknown" });
  });
});
