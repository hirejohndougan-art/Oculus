// The admin's own actions through the Claude connector (S-3410, D-1507):
// what they reach, what stays with people, and that the person's Claude
// level and the connection's access hold as for the named tools. Every
// person, site and record here is invented.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { loadSecretKeyring, sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { STAFF_ACTIONS } from "./staff-action-list.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  INC,
  actorOf,
  fullSession,
  makeAs,
  makeWorld,
  ok,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const ADMIN = "http://localhost";
const CALLBACK = "https://claude.example/api/mcp/auth_callback";
const keyring = loadSecretKeyring({ OCULUS_SECRET_KEY: randomBytes(32).toString("base64url") });
let w: World;
let app: FastifyInstance;
let record: string;
const sessions: Record<string, string> = {};
/** Set to make the next look at a template stop as a server fault does. */
let broken = false;

const itemDraft = (title: string) => ({
  kind: "object",
  title,
  templateKey: "t-object",
  fields: { rights: { uri: INC } },
});

beforeAll(async () => {
  w = await makeWorld();
  const service = new Proxy(w.service, {
    get(target, key, receiver) {
      if (key === "readTemplate" && broken) {
        return () => Promise.reject(new Error("An invented fault."));
      }
      return Reflect.get(target, key, receiver) as unknown;
    },
  });
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service,
      log: () => undefined,
      connector: { adminOrigin: ADMIN, keyring },
    }),
  });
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
          connector: true,
        },
      },
      { expectedVersion: current.version },
      keyring,
    ),
  );
  await level(w.root, { reach: "system" });
  await level(w.cataloger, { reach: "sites", sites: [w.a1], abilities: ["read", "catalog"] });
  sessions.root = (await fullSession(w.db, w.root, w.a)).token;
  sessions.cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
  record = await makeAs(w, w.a, w.a1, itemDraft("An invented chair"));
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

const level = async (who: World["root"], to: unknown) =>
  ok(
    await w.service.setAssistantLevel(
      { organizationId: w.a, actor: actorOf(w.root) },
      who,
      to as never,
    ),
  );

async function machine(url: string, body: unknown, form = false, token?: string) {
  const res = await app.inject({
    method: "POST",
    url,
    headers: {
      "content-type": form ? "application/x-www-form-urlencoded" : "application/json",
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
    },
    payload: form
      ? new URLSearchParams(body as Record<string, string>).toString()
      : JSON.stringify(body),
  });
  return res.json<Record<string, unknown>>();
}

async function connect(access: "read" | "build" | "full", as: "root" | "cataloger") {
  const made = await machine("/api/oauth/register", {
    client_name: "Invented Claude",
    redirect_uris: [CALLBACK],
    token_endpoint_auth_method: "none",
  });
  const client = String(made.client_id);
  const verifier = randomBytes(40).toString("base64url");
  const query = new URLSearchParams({
    response_type: "code",
    client_id: client,
    redirect_uri: CALLBACK,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: "s",
    resource: `${ADMIN}/api/mcp`,
  });
  const started = await app.inject({ method: "GET", url: `/api/oauth/authorize?${query}` });
  const requestId = String(started.headers.location).split("/").pop() ?? "";
  const token = sessions[as] ?? "";
  const allowed = await app.inject({
    method: "POST",
    url: `/api/connector/requests/${requestId}/allow`,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      "content-type": "application/json",
    },
    payload: JSON.stringify({ access }),
  });
  const back = new URL(allowed.json<{ redirect: string }>().redirect);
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
    true,
  );
  return String(tokens.access_token);
}

async function call(token: string, name: string, args: Record<string, unknown>) {
  // Past the calls a minute one connection has: this file makes hundreds.
  await w.db.execute(sql`DELETE FROM public.request_counts`);
  const res = await machine(
    "/api/mcp",
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    false,
    token,
  );
  const result = res.result as { isError: boolean; content: { text: string }[] };
  const text = result.content[0]?.text ?? "null";
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(text) as Record<string, unknown>;
  } catch {
    value = { text };
  }
  return { isError: result.isError, value };
}

describe("finding an action", () => {
  it("answers those with the words, with what each takes", async () => {
    const token = await connect("read", "cataloger");
    const { value } = await call(token, "find_actions", { words: "renew a loan" });
    const found = value.actions as { action: string; kind: string }[];
    expect(found.map((a) => a.action)).toContain("POST /api/loans/:id/renewals");
    expect(found.find((a) => a.action === "POST /api/loans")?.kind).toBe("change");
  });
});

describe("running an action", () => {
  it("reads, makes and changes something no named tool does", async () => {
    const token = await connect("full", "root");
    const id = randomUUID();
    const set = { action: "PUT /api/sets/:id", params: { id } };
    // A wrong body says what it takes.
    const wrong = await call(token, "run_action", { ...set, body: { chairs: true } });
    expect(wrong.isError).toBe(true);
    expect(JSON.stringify(wrong.value)).toContain("name, shared, contents, expectedVersion");
    const made = await call(token, "run_action", {
      ...set,
      body: {
        name: "Invented chairs",
        shared: false,
        contents: { recordIds: [record] },
        expectedVersion: 0,
      },
    });
    expect(made.isError, JSON.stringify(made.value)).toBe(false);
    const listed = await call(token, "read_action", { action: "GET /api/sets" });
    expect(JSON.stringify(listed.value)).toContain("Invented chairs");
    const read = await call(token, "read_action", {
      action: "GET /api/records/:id",
      params: { id: record },
    });
    expect(read.isError).toBe(false);
    expect(JSON.stringify(read.value)).toContain("An invented chair");
    expect(read.value.version).toBe(1);

    const roles = await call(token, "read_action", { action: "GET /api/organization/time-zone" });
    expect(roles.isError).toBe(false);
  });

  it("asks first for a risky one, and does nothing until told yes", async () => {
    const token = await connect("full", "root");
    const spare = await makeAs(w, w.a, w.a1, itemDraft("An invented spare"));
    const input = { action: "DELETE /api/records/:id", params: { id: spare }, version: 1 };
    const asked = await call(token, "run_action", input);
    expect(asked.value).toMatchObject({ notDone: true, with: { action: input.action, id: spare } });
    const still = await call(token, "read_action", {
      action: "GET /api/records/:id",
      params: { id: spare },
    });
    expect(still.isError).toBe(false);
  });

  it("keeps to the connection's access", async () => {
    const reader = await connect("read", "root");
    expect(
      (await call(reader, "run_action", { action: "POST /api/loans", body: {} })).value.text,
    ).toMatch(/read access/);
    const builder = await connect("build", "root");
    expect(
      (
        await call(builder, "run_action", {
          action: "DELETE /api/records/:id",
          params: { id: record },
          confirm: true,
        })
      ).value.text,
    ).toMatch(/build access/);
    // A change can't be run through the reading tool either.
    expect((await call(reader, "read_action", { action: "POST /api/loans" })).value.refused).toBe(
      "wrong_tool",
    );
  });

  it("refuses what stays with people, as if there were no such action", async () => {
    const token = await connect("full", "root");
    for (const action of [
      "POST /api/people/:id/password-reset",
      "PUT /api/system/assistant/levels/:userId",
      "GET /api/system/backups",
      "POST /api/connector/requests/:requestId/allow",
      "GET /api/assistant/me",
      "GET /api/nothing",
    ]) {
      const tool = action.startsWith("GET") ? "read_action" : "run_action";
      const { isError, value } = await call(token, tool, {
        action,
        params: { id: w.cataloger, userId: w.root, requestId: "x" },
        confirm: true,
      });
      expect(isError, action).toBe(true);
      expect(value.refused, action).toBe("unknown_action");
    }
  });

  it("refuses a step that needs the person's password again", async () => {
    const token = await connect("full", "root");
    for (const [action, body] of [
      ["PUT /api/organization/approval-step", { required: true }],
      ["PUT /api/organization/time-zone", { timeZone: "America/Chicago" }],
      ["PUT /api/record-types/:key", {}],
    ] as const) {
      const { value } = await call(token, "run_action", {
        action,
        params: { key: "item" },
        version: 0,
        body,
        confirm: true,
      });
      expect(value.refused, action).toBe("reauthentication_required");
    }
    const step = await call(token, "read_action", {
      action: "GET /api/organization/approval-step",
    });
    expect(JSON.stringify(step.value)).not.toContain('"required":true');
  });

  it("changes templates and runs imports without it, once the person says yes", async () => {
    const token = await connect("full", "root");
    const preset = {
      action: "POST /api/template-presets/:preset",
      params: { preset: "place-authority" },
      body: {},
    };
    expect((await call(token, "run_action", preset)).value).toMatchObject({ notDone: true });
    const made = await call(token, "run_action", { ...preset, confirm: true });
    expect(made.value.refused, JSON.stringify(made.value)).not.toBe("reauthentication_required");
    const builder = await connect("build", "root");
    expect((await call(builder, "run_action", { ...preset, confirm: true })).value.text).toMatch(
      /build access/,
    );
  });

  it("refuses a parameter that isn't one part of an address", async () => {
    const token = await connect("read", "root");
    for (const id of ["../people", "a/b", "..", "", "a?b"]) {
      const { value } = await call(token, "read_action", {
        action: "GET /api/records/:id",
        params: { id },
      });
      expect(value.refused, id).toBe("invalid_call");
    }
  });

  it("logs the action and its IDs, never what was written", async () => {
    const token = await connect("full", "root");
    await call(token, "run_action", {
      action: "POST /api/loans",
      params: { secret: "An invented secret" },
      body: { note: "An invented secret" },
      confirm: true,
    });
    const [row] = await w.db.rows<{ all: string }>(
      sql`SELECT coalesce(string_agg(a::text, ' '), '') AS all FROM public.assistant_actions a`,
    );
    expect(row?.all).toContain("POST /api/loans");
    expect(row?.all).not.toContain("An invented secret");
  });
});

describe("the person's Claude level", () => {
  it("cuts every reading action down, as it does the named tools", async () => {
    const elsewhere = await makeAs(w, w.a, w.a2, itemDraft("An invented thing elsewhere"));
    const token = await connect("full", "cataloger");
    // The cataloger's Claude works on site a1 only.
    const other = await call(token, "read_action", {
      action: "GET /api/records/:id",
      params: { id: elsewhere },
    });
    expect(other.isError).toBe(true);
    const settings = await call(token, "read_action", { action: "GET /api/system-settings" });
    expect(settings.isError).toBe(true);
  });

  it("lets nothing of the organization's out for a system manager whose Claude reaches one site", async () => {
    const elsewhere = await makeAs(w, w.a, w.a2, itemDraft("Zanzibar invented"));
    const token = await connect("full", "root");
    await level(w.root, { reach: "sites", sites: [w.a1], abilities: ["read"] });
    try {
      const fill = (path: string) =>
        Object.fromEntries(
          [...path.matchAll(/:([A-Za-z]+)/g)].map(([, name = ""]) => [
            name,
            path.startsWith("/api/sites/") && /^(id|siteId)$/.test(name) ? w.a2 : elsewhere,
          ]),
        );
      // These say "none" for what the person can't see, as the admin does.
      const NOTHING = new Set([
        "GET /api/records/:id/item-messages/count",
        "GET /api/records/:id/page-uses",
        "GET /api/sites/:siteId/item-message-access",
      ]);
      const leaks: string[] = [];
      const broken: string[] = [];
      for (const key of Object.keys(STAFF_ACTIONS).filter((k) => k.startsWith("GET "))) {
        const { isError, value } = await call(token, "read_action", {
          action: key,
          params: fill(key.slice(4)),
        });
        // (No files folder here, so what serves a file's bytes can't.)
        if (value.refused === "error" && !/\/(files|media|logo|item-messages)\//.test(key)) {
          broken.push(key);
        }
        if (!isError && JSON.stringify(value).includes("Zanzibar")) leaks.push(key);
        // Anything about the other site or record itself is refused outright.
        if (!isError && key.includes(":") && !NOTHING.has(key))
          leaks.push(`${key} ${JSON.stringify(value).slice(0, 200)}`);
      }
      expect(leaks).toEqual([]);
      expect(broken).toEqual([]);
    } finally {
      await level(w.root, { reach: "system" });
    }
  }, 240_000);
});

describe("changing with a level that only reads", () => {
  it("is refused by every action, whatever the person may do themselves", async () => {
    const elsewhere = await makeAs(w, w.a, w.a2, itemDraft("Another invented thing elsewhere"));
    const token = await connect("full", "root");
    await level(w.root, { reach: "sites", sites: [w.a1], abilities: ["read"] });
    try {
      // A check that saves nothing, and the person's own choice of emails.
      const HARMLESS = new Set(["POST /api/records/check", "PUT /api/staff-mail"]);
      const done: string[] = [];
      for (const key of Object.keys(STAFF_ACTIONS)) {
        if (key.startsWith("GET ") || HARMLESS.has(key)) continue;
        const params = Object.fromEntries(
          [...key.matchAll(/:([A-Za-z]+)/g)].map(([, name = ""]) => [
            name,
            key.includes("/api/sites/") && /^(id|siteId)$/.test(name) ? w.a2 : elsewhere,
          ]),
        );
        for (const version of [undefined, 0, 1]) {
          const { isError, value } = await call(token, "run_action", {
            action: key,
            params,
            body: {},
            confirm: true,
            ...(version === undefined ? {} : { version }),
          });
          if (!isError) {
            done.push(`${key} ${JSON.stringify(value).slice(0, 200)}`);
            break;
          }
        }
      }
      expect(done).toEqual([]);
    } finally {
      await level(w.root, { reach: "system" });
    }
  }, 240_000);
});

describe("an action's upload address", () => {
  const CSV = "title\nAn invented bowl\n";
  const send = (url: string, payload = CSV) => {
    const at = new URL(url);
    return app.inject({
      method: "POST",
      url: at.pathname + at.search,
      headers: { "content-type": "application/octet-stream", "x-oculus-file-name": "bowls.csv" },
      payload,
    });
  };

  it("takes a file for the one call it was made for", async () => {
    const token = await connect("build", "root");
    const made = await call(token, "make_action_upload_address", {
      action: "POST /api/spreadsheet-imports/columns",
      siteId: w.a1,
      query: { template: "t-object" },
    });
    expect(made.isError, JSON.stringify(made.value)).toBe(false);
    const url = String(made.value.url);
    const sent = await send(url);
    expect(sent.statusCode, sent.body).toBe(200);
    expect(sent.body).toContain("title");
    // The same address, turned to another action.
    const turned = new URL(url);
    turned.searchParams.set(
      "call",
      (turned.searchParams.get("call") ?? "").replace("/columns", "/names"),
    );
    expect((await send(turned.href)).statusCode).toBe(404);
    expect((await send(url.replace("/uploads/", "/uploads/x"))).statusCode).toBe(404);
  });

  it("is logged when it stops partway (S-3610)", async () => {
    const token = await connect("build", "root");
    const made = await call(token, "make_action_upload_address", {
      action: "POST /api/spreadsheet-imports/columns",
      siteId: w.a1,
      query: { template: "t-object" },
    });
    const logged = async () =>
      (
        await w.db.rows<{ n: number }>(
          sql`SELECT count(*)::int AS n FROM public.assistant_actions
              WHERE tool = 'action_upload' AND outcome = 'error'`,
        )
      )[0]?.n;
    expect(await logged()).toBe(0);
    broken = true;
    try {
      expect((await send(String(made.value.url))).statusCode).toBe(500);
    } finally {
      broken = false;
    }
    expect(await logged()).toBe(1);
  });

  it("needs full access and a yes for an import itself", async () => {
    const builder = await connect("build", "root");
    const action = "POST /api/spreadsheet-imports";
    expect((await call(builder, "make_action_upload_address", { action })).isError).toBe(true);
    const full = await connect("full", "root");
    const asked = await call(full, "make_action_upload_address", { action });
    expect(asked.value).toMatchObject({ notDone: true });
    expect(asked.value.url).toBeUndefined();
  });
});
