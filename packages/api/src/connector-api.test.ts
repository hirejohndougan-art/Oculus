// The Claude connector over HTTP (T-128, D-240): discovery, registration,
// "Sign in with Oculus" with PKCE, tokens and their rotation, the MCP
// endpoint with the person's Claude level and the access they chose, and
// disconnecting. Every person, app and address here is invented.
import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { loadSecretKeyring, sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes, type ApiLogRecord } from "./staff-api.js";
import {
  INC,
  actorOf,
  ageSession,
  fullSession,
  makeAs,
  makeWorld,
  ok,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";
import { AUTHORIZATIONS_PER_HOUR, MCP_CALLS_PER_MINUTE, redirectAllowed } from "./connector-api.js";

const ADMIN = "http://localhost";
const CALLBACK = "https://claude.example/api/mcp/auth_callback";
let w: World;
let app: FastifyInstance;
const logged: ApiLogRecord[] = [];
/** While true, finding a site's public address fails. */
let breaks = false;
const sessions: Record<string, string> = {};
const keyring = loadSecretKeyring({ OCULUS_SECRET_KEY: randomBytes(32).toString("base64url") });

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: (record) => logged.push(record),
      connector: { adminOrigin: ADMIN, version: "9.9.9" },
      toolSetting: {
        publicOrigin: () => {
          if (breaks) throw new TypeError("an invented fault");
          return null;
        },
      },
    }),
  });
  sessions.cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
  sessions.reader = (await fullSession(w.db, w.reader, w.a)).token;
  sessions.root = (await fullSession(w.db, w.root, w.a)).token;
  const stale = await fullSession(w.db, w.cataloger, w.a);
  await ageSession(w.db, stale.sessionId, 11 * 60);
  sessions.stale = stale.token;
  await connectorSwitch(true);
  ok(
    await w.service.setAssistantLevel(
      { organizationId: w.a, actor: actorOf(w.root) },
      w.cataloger,
      { reach: "sites", sites: [w.a1], abilities: ["read", "catalog"] },
    ),
  );
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function connectorSwitch(on: boolean) {
  const ctx = { organizationId: w.a, actor: actorOf(w.root) };
  const current = ok(await w.service.readAssistantSettings(ctx));
  ok(
    await w.service.changeAssistantSettings(
      ctx,
      {
        settings: {
          enabled: false,
          model: "claude-opus-5-5",
          confirm: "every_change",
          connector: on,
        },
      },
      { expectedVersion: current.version },
      keyring,
    ),
  );
}

/** A program's request: no Origin, no cookies. */
async function machine(
  url: string,
  body: unknown,
  options: { form?: boolean; token?: string | undefined; headers?: Record<string, string> } = {},
) {
  const res = await app.inject({
    method: "POST",
    url,
    headers: {
      "content-type":
        options.form === true ? "application/x-www-form-urlencoded" : "application/json",
      ...(options.token === undefined ? {} : { authorization: `Bearer ${options.token}` }),
      ...options.headers,
    },
    payload:
      options.form === true
        ? new URLSearchParams(body as Record<string, string>).toString()
        : JSON.stringify(body),
  });
  return {
    status: res.statusCode,
    json: res.body === "" ? {} : res.json<Record<string, unknown>>(),
    res,
  };
}

/** A staff request from the admin, signed in as `as`. */
async function staff(method: "GET" | "POST" | "DELETE", url: string, as: string, body?: unknown) {
  const token = sessions[as] ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return {
    status: res.statusCode,
    json: res.body === "" ? {} : res.json<Record<string, unknown>>(),
  };
}

function pkce() {
  const verifier = randomBytes(40).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

async function register(): Promise<string> {
  const made = await machine("/api/oauth/register", {
    client_name: "Invented Claude",
    redirect_uris: [CALLBACK],
    token_endpoint_auth_method: "none",
  });
  expect(made.status).toBe(201);
  lastClient = made.json.client_id as string;
  return lastClient;
}
/** The last app registered: one address may register only so many an hour. */
let lastClient = "";

/** Runs the whole sign-in as `as` at `access`; answers the tokens. */
async function connect(as: string, access: "read" | "build" | "full", clientId?: string) {
  const client = clientId ?? (await register());
  const { verifier, challenge } = pkce();
  const query = new URLSearchParams({
    response_type: "code",
    client_id: client,
    redirect_uri: CALLBACK,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "invented-state",
    resource: `${ADMIN}/api/mcp`,
  });
  const started = await app.inject({ method: "GET", url: `/api/oauth/authorize?${query}` });
  expect(started.statusCode).toBe(302);
  const location = String(started.headers.location);
  expect(location).toMatch(/^\/connect-claude\/[0-9a-f-]{36}$/);
  const requestId = lastPart(location);
  const allowed = await staff("POST", `/api/connector/requests/${requestId}/allow`, as, { access });
  expect(allowed.status).toBe(200);
  const back = new URL(allowed.json.redirect as string);
  expect(back.origin + back.pathname).toBe(CALLBACK);
  expect(back.searchParams.get("state")).toBe("invented-state");
  expect(back.searchParams.get("iss")).toBe(ADMIN);
  const tokens = await machine(
    "/api/oauth/token",
    {
      grant_type: "authorization_code",
      code: back.searchParams.get("code") ?? "",
      redirect_uri: CALLBACK,
      client_id: client,
      code_verifier: verifier,
      resource: `${ADMIN}/api/mcp`,
    },
    { form: true },
  );
  expect(tokens.status).toBe(200);
  return {
    client,
    access: tokens.json.access_token as string,
    refresh: tokens.json.refresh_token as string,
    scope: tokens.json.scope,
  };
}

/** The last segment of a path. */
function lastPart(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

let nextId = 1;
const mcp = (token: string | undefined, method: string, params: unknown = {}) =>
  machine("/api/mcp", { jsonrpc: "2.0", id: nextId++, method, params }, { token });

describe("discovery", () => {
  it("names the MCP endpoint and Oculus as its authorization server", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/.well-known/oauth-protected-resource/api/mcp",
    });
    expect(res.json()).toMatchObject({
      resource: `${ADMIN}/api/mcp`,
      authorization_servers: [ADMIN],
    });
    const as = (
      await app.inject({ method: "GET", url: "/.well-known/oauth-authorization-server" })
    ).json<Record<string, unknown>>();
    expect(as).toMatchObject({
      issuer: ADMIN,
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      registration_endpoint: `${ADMIN}/api/oauth/register`,
    });
  });

  it("answers on the admin's origin only", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/.well-known/oauth-authorization-server",
      headers: { host: "elsewhere.example" },
    });
    expect(res.statusCode).toBe(404);
  });
});

describe("registration", () => {
  it("takes https addresses and localhost, nothing else", () => {
    expect(redirectAllowed(CALLBACK)).toBe(true);
    expect(redirectAllowed("http://localhost:3456/callback")).toBe(true);
    expect(redirectAllowed("http://127.0.0.1:9/cb")).toBe(true);
    expect(redirectAllowed("http://claude.example/cb")).toBe(false);
    expect(redirectAllowed("https://claude.example/cb#frag")).toBe(false);
    expect(redirectAllowed("javascript:alert(1)")).toBe(false);
  });

  it("refuses a request a web page sent (with an Origin)", async () => {
    const res = await machine(
      "/api/oauth/register",
      { redirect_uris: [CALLBACK] },
      { headers: { origin: SAME_ORIGIN.origin } },
    );
    expect(res.status).toBe(403);
  });

  it("refuses bad addresses and confidential clients", async () => {
    expect(
      (await machine("/api/oauth/register", { redirect_uris: ["http://evil.example/"] })).status,
    ).toBe(400);
    expect(
      (
        await machine("/api/oauth/register", {
          redirect_uris: [CALLBACK],
          token_endpoint_auth_method: "client_secret_basic",
        })
      ).status,
    ).toBe(400);
  });
});

describe("signing in", () => {
  it("sends an unknown app or address to the page's problem, never back", async () => {
    const client = await register();
    const bad = await app.inject({
      method: "GET",
      url: `/api/oauth/authorize?client_id=${client}&redirect_uri=https://evil.example/cb&response_type=code`,
    });
    expect(bad.headers.location).toBe("/connect-claude?problem=wrong_address");
    const noPkce = await app.inject({
      method: "GET",
      url: `/api/oauth/authorize?client_id=${client}&redirect_uri=${encodeURIComponent(CALLBACK)}&response_type=code`,
    });
    expect(noPkce.headers.location).toBe("/connect-claude?problem=bad_request");
  });

  it("shows the request, asks for a recent sign-in, and refuses someone with no Claude level", async () => {
    const client = await register();
    const { challenge } = pkce();
    const started = await app.inject({
      method: "GET",
      url: `/api/oauth/authorize?${new URLSearchParams({
        response_type: "code",
        client_id: client,
        redirect_uri: CALLBACK,
        code_challenge: challenge,
        code_challenge_method: "S256",
      })}`,
    });
    const requestId = lastPart(String(started.headers.location));
    const shown = await staff("GET", `/api/connector/requests/${requestId}`, "cataloger");
    expect(shown.json).toMatchObject({
      clientName: "Invented Claude",
      returnsTo: "claude.example",
      connector: true,
    });
    expect(
      (
        await staff("POST", `/api/connector/requests/${requestId}/allow`, "stale", {
          access: "read",
        })
      ).json,
    ).toEqual({ error: "reauthentication_required" });
    expect(
      (
        await staff("POST", `/api/connector/requests/${requestId}/allow`, "reader", {
          access: "read",
        })
      ).json,
    ).toEqual({ error: "no_level" });
    const refused = await staff("POST", `/api/connector/requests/${requestId}/refuse`, "cataloger");
    expect(new URL(refused.json.redirect as string).searchParams.get("error")).toBe(
      "access_denied",
    );
    expect((await staff("GET", `/api/connector/requests/${requestId}`, "cataloger")).status).toBe(
      404,
    );
  });

  it("refuses a wrong verifier, and a code used twice", async () => {
    const client = await register();
    const { challenge } = pkce();
    const started = await app.inject({
      method: "GET",
      url: `/api/oauth/authorize?${new URLSearchParams({
        response_type: "code",
        client_id: client,
        redirect_uri: CALLBACK,
        code_challenge: challenge,
        code_challenge_method: "S256",
      })}`,
    });
    const requestId = lastPart(String(started.headers.location));
    const allowed = await staff("POST", `/api/connector/requests/${requestId}/allow`, "cataloger", {
      access: "read",
    });
    const code = new URL(allowed.json.redirect as string).searchParams.get("code") ?? "";
    const trade = (verifier: string) =>
      machine(
        "/api/oauth/token",
        {
          grant_type: "authorization_code",
          code,
          redirect_uri: CALLBACK,
          client_id: client,
          code_verifier: verifier,
        },
        { form: true },
      );
    expect((await trade(randomBytes(40).toString("base64url"))).json).toEqual({
      error: "invalid_grant",
    });
    // The code was spent by the wrong try: it never works again.
    expect((await trade(randomBytes(40).toString("base64url"))).json).toEqual({
      error: "invalid_grant",
    });
  });
});

describe("the MCP endpoint", () => {
  it("asks for sign-in with the resource metadata", async () => {
    const res = await mcp(undefined, "initialize");
    expect(res.status).toBe(401);
    expect(res.res.headers["www-authenticate"]).toBe(
      `Bearer resource_metadata="${ADMIN}/.well-known/oauth-protected-resource/api/mcp"`,
    );
    const bad = await mcp(`oca_${"A".repeat(43)}`, "initialize");
    expect(bad.status).toBe(401);
    expect(bad.res.headers["www-authenticate"]).toContain('error="invalid_token"');
  });

  it("answers initialize, lists the tools the access allows, and runs them as the person", async () => {
    const build = await connect("cataloger", "build");
    expect(build.scope).toBe("build");
    const init = await mcp(build.access, "initialize", { protocolVersion: "2025-06-18" });
    expect(init.json).toMatchObject({
      result: { protocolVersion: "2025-06-18", serverInfo: { name: "Oculus", version: "9.9.9" } },
    });
    const listed = await mcp(build.access, "tools/list");
    const names = (listed.json.result as { tools: { name: string }[] }).tools.map((t) => t.name);
    expect(names).toContain("create_record");
    expect(names).not.toContain("publish_record");
    expect(names).not.toContain("upload_file");
    const access = await mcp(build.access, "tools/call", { name: "my_access", arguments: {} });
    const result = access.json.result as { isError: boolean; content: { text: string }[] };
    expect(result.isError).toBe(false);
    // Cut to the person's Claude level: site A1 only.
    expect(result.content[0]?.text).toContain(w.a1);
    expect(result.content[0]?.text).not.toContain(w.a2);
    const denied = await mcp(build.access, "tools/call", {
      name: "delete_record",
      arguments: { recordId: w.a1 },
    });
    expect((denied.json.result as { isError: boolean }).isError).toBe(true);
    const actions = ok(
      await w.service.listAssistantActions(
        { organizationId: w.a, actor: actorOf(w.root) },
        { userId: w.cataloger },
      ),
    );
    expect(actions.actions.map((a) => a.tool)).toEqual(
      expect.arrayContaining(["my_access", "connector_connected"]),
    );
  });

  it("asks first for a risky tool at full access", async () => {
    const full = await connect("cataloger", "full");
    const first = await mcp(full.access, "tools/call", {
      name: "delete_record",
      arguments: { recordId: "00000000-0000-4000-8000-000000000000", expectedVersion: 1 },
    });
    expect((first.json.result as { content: { text: string }[] }).content[0]?.text).toContain(
      "notDone",
    );
  });

  it("delete_record tells what would go with an item, and asks about its files (S-929)", async () => {
    const item = await makeAs(w, w.a, w.a1, {
      kind: "object",
      title: "Invented connected lantern",
      templateKey: "t-object",
      fields: { rights: { uri: INC } },
    });
    const scan = await makeAs(w, w.a, w.a1, {
      kind: "digital_asset",
      mediaType: "image/tiff",
      title: "Invented connected scan",
      templateKey: "t-asset",
      represents: item,
      fields: { rights: { uri: INC } },
    });
    sessions.manager = (await fullSession(w.db, w.manager, w.a)).token;
    ok(
      await w.service.setAssistantLevel(
        { organizationId: w.a, actor: actorOf(w.root) },
        w.manager,
        { reach: "sites", sites: [w.a1], abilities: ["read", "catalog", "delete"] },
      ),
    );
    const full = await connect("manager", "full");
    const call = async (extra: Record<string, unknown>) => {
      const reply = await mcp(full.access, "tools/call", {
        name: "delete_record",
        arguments: { recordId: item, expectedVersion: 1, ...extra },
      });
      return JSON.parse(
        (reply.json.result as { content: { text: string }[] }).content[0]?.text ?? "",
      ) as Record<string, unknown>;
    };
    const first = await call({});
    expect(first).toMatchObject({
      notDone: true,
      about: { scanCount: 1, scans: [{ id: scan, title: "Invented connected scan" }] },
    });
    // Confirmed without an answer about the files, it still only asks.
    const unanswered = await call({ confirm: true });
    expect(unanswered).toMatchObject({ notDone: true, question: { scanCount: 1 } });
    const { seen } = unanswered.question as { seen: string };
    expect(await call({ files: "keep", seen })).toMatchObject({
      notDone: true,
      with: { files: "keep" },
    });
    expect(await call({ files: "keep", seen, confirm: true })).toMatchObject({
      recordId: item,
      keptScans: [{ recordId: scan }],
    });
  });

  it("asks first before update_record hides an asset, and refuses it below full access (T-132b)", async () => {
    const recordId = "00000000-0000-4000-8000-000000000000";
    const full = await connect("cataloger", "full");
    const listed = await mcp(full.access, "tools/list");
    const update = (
      listed.json.result as {
        tools: { name: string; inputSchema: { properties: Record<string, unknown> } }[];
      }
    ).tools.find((t) => t.name === "update_record");
    expect(Object.keys(update?.inputSchema.properties ?? {})).toEqual(
      expect.arrayContaining(["hidden", "confirm"]),
    );
    const first = await mcp(full.access, "tools/call", {
      name: "update_record",
      arguments: { recordId, hidden: true },
    });
    const text = (first.json.result as { content: { text: string }[] }).content[0]?.text ?? "";
    expect(JSON.parse(text)).toMatchObject({
      notDone: true,
      wouldRun: "update_record",
      with: { recordId, hidden: true },
    });
    // Confirmed, it runs as the person: an asset they can't see is unknown.
    const confirmed = await mcp(full.access, "tools/call", {
      name: "update_record",
      arguments: { recordId, hidden: true, confirm: true },
    });
    expect(confirmed.json.result).toMatchObject({ isError: true });
    expect((confirmed.json.result as { content: { text: string }[] }).content[0]?.text).toContain(
      "unknown_record",
    );
    expect(
      (listed.json.result as { tools: { name: string; annotations: unknown }[] }).tools.find(
        (t) => t.name === "update_record",
      )?.annotations,
    ).toMatchObject({ destructiveHint: true });
    // At build access, hiding is out of reach even when "confirmed", and not offered.
    const build = await connect("cataloger", "build");
    const offered = (
      (await mcp(build.access, "tools/list")).json.result as {
        tools: { name: string; inputSchema: { properties: Record<string, unknown> } }[];
      }
    ).tools.find((t) => t.name === "update_record");
    expect(Object.keys(offered?.inputSchema.properties ?? {})).not.toContain("hidden");
    expect(Object.keys(offered?.inputSchema.properties ?? {})).not.toContain("confirm");
    const refused = await mcp(build.access, "tools/call", {
      name: "update_record",
      arguments: { recordId, hidden: false, confirm: true },
    });
    expect(refused.json.result).toMatchObject({ isError: true });
    expect((refused.json.result as { content: { text: string }[] }).content[0]?.text).toContain(
      "full access",
    );
  });

  it("answers a notification with 202 and an unknown method with an error", async () => {
    const t = await connect("cataloger", "read");
    const note = await machine(
      "/api/mcp",
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { token: t.access },
    );
    expect(note.status).toBe(202);
    expect((await mcp(t.access, "resources/list")).json).toMatchObject({
      error: { code: -32601 },
    });
  });
});

describe("limits (S-1410)", () => {
  it("count every message of a batch, not the batch as one", async () => {
    const t = await connect("cataloger", "read");
    const batch = (n: number) =>
      machine(
        "/api/mcp",
        Array.from({ length: n }, (_, id) => ({ jsonrpc: "2.0", id, method: "ping" })),
        { token: t.access },
      );
    for (let sent = 0; sent + 20 <= MCP_CALLS_PER_MINUTE; sent += 20) {
      expect((await batch(20)).status).toBe(200);
    }
    expect((await batch(1)).status).toBe(429);
    expect((await mcp(t.access, "ping")).status).toBe(429);
  });

  it("stop one address starting requests, or registering apps, without end", async () => {
    const client = await register();
    const from = (n: number) => `2001:db8:77:1::${n.toString(16)}`;
    const ask = (n: number) =>
      app.inject({
        method: "GET",
        remoteAddress: from(n),
        url: `/api/oauth/authorize?${new URLSearchParams({
          response_type: "code",
          client_id: client,
          redirect_uri: CALLBACK,
          code_challenge: pkce().challenge,
          code_challenge_method: "S256",
        })}`,
      });
    // One household's network has more addresses than anyone could count: it is one.
    for (let n = 1; n <= AUTHORIZATIONS_PER_HOUR; n++) expect((await ask(n)).statusCode).toBe(302);
    expect((await ask(AUTHORIZATIONS_PER_HOUR + 1)).statusCode).toBe(429);
    const statuses: number[] = [];
    for (let n = 1; n <= 21; n++) {
      const res = await app.inject({
        method: "POST",
        remoteAddress: from(n),
        url: "/api/oauth/register",
        headers: { "content-type": "application/json" },
        payload: JSON.stringify({ redirect_uris: [CALLBACK] }),
      });
      statuses.push(res.statusCode);
    }
    expect(statuses).toEqual([...Array.from({ length: 20 }, () => 201), 429]);
  });

  it("answer characters the database can't keep as a bad request, not a fault", async () => {
    expect(redirectAllowed("https://claude.example/cb\u0000")).toBe(false);
    const client = await register();
    const res = await app.inject({
      method: "GET",
      url: `/api/oauth/authorize?${new URLSearchParams({
        response_type: "code",
        client_id: client,
        redirect_uri: CALLBACK,
        code_challenge: pkce().challenge,
        code_challenge_method: "S256",
        state: "invented\u0000state",
      })}`,
    });
    expect(res.headers.location).toBe("/connect-claude?problem=bad_request");
  });
});

describe("publishing with warnings (S-1410)", () => {
  it("names the warnings, and publishes once the person accepts exactly those", async () => {
    // More than one answer lists: every one of them still has to be accepted.
    const links = (n: number) => ({
      main: Array.from({ length: n }, () => ({ label: "Click here", link: { type: "home" } })),
      footer: [],
    });
    const manager = { organizationId: w.a, actor: actorOf(w.manager) };
    ok(await w.service.saveSiteMenusDraft(manager, w.a1, links(25), { expectedVersion: 0 }));
    sessions.publisher = (await fullSession(w.db, w.manager, w.a)).token;
    ok(
      await w.service.setAssistantLevel(
        { organizationId: w.a, actor: actorOf(w.root) },
        w.manager,
        { reach: "sites", sites: [w.a1], abilities: ["read", "site_setup"] },
      ),
    );
    const t = await connect("publisher", "full");
    const publish = async (extra: Record<string, unknown> = {}) => {
      const res = await mcp(t.access, "tools/call", {
        name: "publish_site_design",
        arguments: { siteId: w.a1, confirm: true, ...extra },
      });
      const result = res.json.result as { isError: boolean; content: { text: string }[] };
      return {
        isError: result.isError,
        value: JSON.parse(result.content[0]?.text ?? "null") as {
          refused?: string;
          issues?: { path: unknown[]; code: string; message: string }[];
        },
      };
    };
    const first = await publish();
    expect(first).toMatchObject({ isError: true, value: { refused: "needs_confirmation" } });
    expect(first.value.issues?.[0]?.message).toContain("25 warnings");
    const seen = /"([0-9a-f]{32})"/.exec(first.value.issues?.[0]?.message ?? "")?.[1];
    expect(seen).toBeDefined();
    expect((await publish({ acceptWarnings: "0".repeat(32) })).isError).toBe(true);
    // One more warning since: what was accepted isn't what would go live.
    ok(await w.service.saveSiteMenusDraft(manager, w.a1, links(26), { expectedVersion: 1 }));
    expect((await publish({ acceptWarnings: seen })).isError).toBe(true);
    ok(await w.service.saveSiteMenusDraft(manager, w.a1, links(25), { expectedVersion: 2 }));
    expect(await publish({ acceptWarnings: seen })).toMatchObject({
      isError: false,
      value: { published: ["menus"] },
    });
  });
});

describe("a tool that breaks (S-1410)", () => {
  it("tells Claude so, and leaves the fault where a system manager finds it", async () => {
    const t = await connect("cataloger", "read");
    logged.length = 0;
    breaks = true;
    try {
      const res = await mcp(t.access, "tools/call", { name: "list_sites", arguments: {} });
      expect(res.json.result).toMatchObject({ isError: true });
    } finally {
      breaks = false;
    }
    expect(logged).toContainEqual(
      expect.objectContaining({
        event: "service_error",
        operation: "connector_list_sites",
        name: "TypeError",
      }),
    );
  });
});

describe("tokens and connections", () => {
  it("rotates on refresh, and a reused refresh token ends the connection", async () => {
    const t = await connect("cataloger", "read");
    const refresh = (token: string) =>
      machine(
        "/api/oauth/token",
        { grant_type: "refresh_token", refresh_token: token, client_id: t.client },
        { form: true },
      );
    const next = await refresh(t.refresh);
    expect(next.status).toBe(200);
    const newAccess = next.json.access_token as string;
    expect((await mcp(newAccess, "ping")).status).toBe(200);
    // Past the minute in which a lost answer is given again (S-1411).
    await w.db.execute(sql`
      UPDATE public.connector_grants SET refreshed_at = refreshed_at - interval '61 seconds'
      WHERE refreshed_at IS NOT NULL`);
    expect((await refresh(t.refresh)).json).toEqual({ error: "invalid_grant" });
    expect((await mcp(newAccess, "ping")).status).toBe(401);
  });

  it("stops working when the switch is off", async () => {
    const t = await connect("cataloger", "read");
    await connectorSwitch(false);
    try {
      expect((await mcp(t.access, "ping")).status).toBe(401);
    } finally {
      await connectorSwitch(true);
    }
    expect((await mcp(t.access, "ping")).status).toBe(200);
  });

  it("lists the person's connections and disconnects one", async () => {
    const t = await connect("cataloger", "read");
    const mine = await staff("GET", "/api/connector/connections", "cataloger");
    const list = mine.json.connections as { id: string; endedAt: string | null }[];
    const live = list.filter((c) => c.endedAt === null);
    expect(live.length).toBeGreaterThan(0);
    // Someone else can't see or end them.
    expect((await staff("GET", "/api/connector/connections?everyone=1", "reader")).status).toBe(
      403,
    );
    const everyone = await staff("GET", "/api/connector/connections?everyone=1", "root");
    expect((everyone.json.connections as unknown[]).length).toBeGreaterThanOrEqual(list.length);
    for (const c of live) {
      expect(
        (await staff("DELETE", `/api/connector/connections/${c.id}`, "cataloger")).status,
      ).toBe(204);
    }
    expect((await mcp(t.access, "ping")).status).toBe(401);
  });

  it("ends with a password change (the person's sessions would end)", async () => {
    const t = await connect("cataloger", "read");
    await w.db.execute(
      sql`
        UPDATE public.users SET sessions_valid_after = clock_timestamp()
        WHERE id = ${w.cataloger}::uuid`,
    );
    expect((await mcp(t.access, "ping")).status).toBe(401);
  });
});

describe("the pages saved for visitors (S-1425)", () => {
  const mark = (reply: Awaited<ReturnType<typeof mcp>>) => reply.res.headers["x-oculus-unchanged"];
  it("may stay after a message that only reads, never after one that may change something", async () => {
    const { access } = await connect("manager", "full", lastClient);
    const call = (name: string, args: unknown = {}) => ({ name, arguments: args });
    for (const [method, params] of [
      ["initialize", {}],
      ["ping", {}],
      ["tools/list", {}],
      ["tools/call", call("my_access")],
      ["tools/call", call("search_records", { words: "lantern" })],
      ["tools/call", call("no_such_tool")],
    ] as const) {
      const reply = await mcp(access, method, params);
      expect([method, params, reply.status, mark(reply)]).toEqual([method, params, 200, "1"]);
    }
    for (const name of ["update_record", "create_record", "publish_record", "delete_record"]) {
      const reply = await mcp(access, "tools/call", call(name));
      expect([name, reply.status, mark(reply)]).toEqual([name, 200, undefined]);
    }
    // A picture's settings: read without a change named, a change with one.
    expect(mark(await mcp(access, "tools/call", call("adjust_image", { recordId: "x" })))).toBe(
      "1",
    );
    const message = (id: number, name: string) => ({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: call(name),
    });
    const both = await machine("/api/mcp", [message(1, "my_access"), message(2, "update_record")], {
      token: access,
    });
    expect([both.status, both.res.headers["x-oculus-unchanged"]]).toEqual([200, undefined]);
    const reads = await machine("/api/mcp", [message(1, "my_access"), message(2, "list_sites")], {
      token: access,
    });
    expect([reads.status, reads.res.headers["x-oculus-unchanged"]]).toEqual([200, "1"]);
    // Refused at the door: nothing says it only read.
    expect(mark(await mcp("not-a-token", "ping"))).toBeUndefined();
  });
});

describe("a request from anyone (S-1500)", () => {
  it("isn't slowed by an address of slashes", async () => {
    const began = performance.now();
    const answer = await machine(
      "/api/oauth/token",
      { grant_type: "authorization_code", code: "x", resource: `${"/".repeat(150_000)}x` },
      { headers: { "x-forwarded-for": "192.0.2.77" } },
    );
    expect(answer.json.error).toBe("invalid_target");
    // It took more than ten seconds, and a body may hold seven times as many.
    expect(performance.now() - began).toBeLessThan(3_000);
  });
});

describe("throwing a draft away (S-1500)", () => {
  it("is asked first, and isn't offered to a connection that deletes nothing", async () => {
    ok(
      await w.service.setAssistantLevel({ organizationId: w.a, actor: actorOf(w.root) }, w.root, {
        reach: "system",
      }),
    );
    const build = await connect("root", "build", lastClient);
    const listed = await mcp(build.access, "tools/list");
    const tools = (
      listed.json.result as {
        tools: { name: string; inputSchema: { properties: Record<string, unknown> } }[];
      }
    ).tools;
    expect(tools.some((t) => t.name.startsWith("discard_site"))).toBe(false);
    const save = tools.find((t) => t.name === "save_site_page_draft");
    expect(save?.inputSchema.properties).not.toHaveProperty("remove");
    const refused = await mcp(build.access, "tools/call", {
      name: "save_site_page_draft",
      arguments: { siteId: w.a1, remove: "invented" },
    });
    expect(JSON.stringify(refused.json)).toContain("doesn't include this change");
  });
});
