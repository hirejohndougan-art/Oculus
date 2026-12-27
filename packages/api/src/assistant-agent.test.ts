// The Claude agent over HTTP (T-107b, D-211), with a scripted stand-in for
// Anthropic's API: reads run at once, changes wait for the person's
// Confirm, the level caps every tool, Cancel runs nothing, the switch
// stops everything, unknown tools never run, and every call is logged.
// Every person, record and key here is invented.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import { loadSecretKeyring, sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import {
  createAgent,
  parseReply,
  type Block,
  type ClaudeRequest,
  type ClaudeReply,
} from "./assistant-agent.js";
import { ASSISTANT_TOOLS } from "./assistant-tools.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  ageSession,
  fullSession,
  makeWorld,
  ok,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const API_KEY = `sk-ant-api03-invented${"z".repeat(40)}LmNo`;
const keyring = loadSecretKeyring({ OCULUS_SECRET_KEY: randomBytes(32).toString("base64url") });

/** What the stand-in answers next: a function of the request, one per call. */
let script: ((request: ClaudeRequest) => ClaudeReply)[] = [];
const requests: ClaudeRequest[] = [];
const transport = (request: ClaudeRequest): Promise<ClaudeReply> => {
  requests.push(structuredClone(request));
  const next = script.shift();
  return Promise.resolve(
    next === undefined
      ? { ok: true, content: [{ type: "text", text: "Done." }], stopReason: "end_turn" }
      : next(request),
  );
};
const says = (text: string) => (): ClaudeReply => ({
  ok: true,
  content: [{ type: "text", text }],
  stopReason: "end_turn",
});
const calls =
  (...uses: { name: string; input: Record<string, unknown> }[]) =>
  (): ClaudeReply => ({
    ok: true,
    content: [
      { type: "text", text: "Working on it." },
      ...uses.map((u, i) => ({
        type: "tool_use" as const,
        id: `toolu_${String(requests.length)}_${String(i)}`,
        name: u.name,
        input: u.input,
      })),
    ],
    stopReason: "tool_use",
  });
/** The last tool results the stand-in was sent. */
const lastResults = (): (Block & { type: "tool_result" })[] => {
  const last = requests[requests.length - 1]?.body.messages.at(-1);
  return (last?.content ?? []).filter(
    (b): b is Block & { type: "tool_result" } => b.type === "tool_result",
  );
};

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      assistant: {
        keyring,
        agent: createAgent({ db: w.db, service: w.service, keyring, transport }),
      },
    }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("manager", w.manager, w.a);
  const stale = await fullSession(w.db, w.root, w.a);
  await ageSession(w.db, stale.sessionId, 11 * 60);
  tokens.staleRoot = stale.token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

beforeEach(() => {
  script = [];
  requests.length = 0;
});

async function call(
  method: "GET" | "PUT" | "POST" | "DELETE",
  url: string,
  as: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return {
    status: res.statusCode,
    json: res.body === "" ? {} : res.json<Record<string, unknown>>(),
  };
}

async function settings(enabled: boolean, confirm: "every_change" | "risky_only") {
  const current = ok(
    await w.service.readAssistantSettings({ organizationId: w.a, actor: actorOf(w.root) }),
  );
  ok(
    await w.service.changeAssistantSettings(
      { organizationId: w.a, actor: actorOf(w.root) },
      {
        settings: { enabled, model: "claude-haiku-5-5", confirm },
        ...(current.key === null ? { apiKey: API_KEY } : {}),
      },
      { expectedVersion: current.version },
      keyring,
    ),
  );
}

async function level(userId: UserId, value: unknown) {
  ok(
    await w.service.setAssistantLevel(
      { organizationId: w.a, actor: actorOf(w.root) },
      userId,
      value,
    ),
  );
}

async function start(as: string): Promise<string> {
  const made = await call("POST", "/api/assistant/conversations", as, { title: "Invented chat" });
  expect(made.status).toBe(201);
  return made.json.conversationId as string;
}

const draft = (title: string) => ({
  kind: "object",
  title,
  templateKey: "t-object",
  fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
});

describe("parseReply", () => {
  it("keeps only text and well-formed tool calls, and turns a refusal into a code", () => {
    const parsed = parseReply(
      JSON.stringify({
        content: [
          { type: "text", text: "Hi" },
          { type: "tool_use", id: "toolu_1", name: "read_record", input: { recordId: "x" } },
          { type: "tool_use", id: "bad id!", name: "x", input: {} },
          { type: "tool_use", id: "toolu_2", name: "x", input: [1] },
          { type: "image", source: {} },
        ],
        stop_reason: "tool_use",
      }),
    );
    expect(parsed).toEqual({
      ok: true,
      stopReason: "tool_use",
      content: [
        { type: "text", text: "Hi" },
        { type: "tool_use", id: "toolu_1", name: "read_record", input: { recordId: "x" } },
      ],
    });
    expect(parseReply('{"content":[],"stop_reason":"refusal"}')).toEqual({
      ok: false,
      code: "claude_refused",
    });
    expect(parseReply("not json")).toEqual({ ok: false, code: "claude_error" });
  });
});

describe("the agent", () => {
  it("sends nothing to Anthropic while the switch is off", async () => {
    const id = await start("cataloger");
    const r = await call("POST", `/api/assistant/conversations/${id}/messages`, "cataloger", {
      text: "Make a record for the invented teapot.",
    });
    expect([r.status, r.json.error]).toEqual([409, "assistant_off"]);
    expect(requests).toHaveLength(0);
  });

  it("runs reads at once, holds a change for Confirm, then makes it within the level", async () => {
    await settings(true, "every_change");
    await level(w.cataloger, { reach: "sites", sites: [w.a1], abilities: ["catalog"] });
    const id = await start("cataloger");
    script = [
      calls({ name: "list_sites", input: {} }),
      calls({ name: "create_record", input: { siteId: w.a1, draft: draft("Invented teapot") } }),
      says("I made the teapot record as a draft."),
    ];
    const first = await call("POST", `/api/assistant/conversations/${id}/messages`, "cataloger", {
      text: "Make a record for the invented teapot.",
    });
    expect(first.status).toBe(200);
    // The key went only to the stand-in, with the level in the system prompt.
    expect(requests[0]?.apiKey).toBe(API_KEY);
    expect(requests[0]?.body.model).toBe("claude-haiku-5-5");
    expect(requests[0]?.body.system).toContain('"reach":"sites"');
    expect(JSON.stringify(requests[0]?.body.messages)).not.toContain("sk-ant");
    // list_sites ran; create_record waits.
    expect(lastResults()[0]?.is_error).toBeUndefined();
    const pending = first.json.pending as { id: string; calls: { tool: string }[] };
    expect(pending.calls.map((c) => c.tool)).toEqual(["create_record"]);
    const before = await w.db.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.records WHERE organization_id = ${w.a}::uuid
        AND title = 'Invented teapot'`);
    expect(before[0]?.n).toBe(0);
    // Another message can't skip past it.
    const skip = await call("POST", `/api/assistant/conversations/${id}/messages`, "cataloger", {
      text: "Never mind",
    });
    expect([skip.status, skip.json.error]).toEqual([409, "proposal_waiting"]);
    const done = await call("POST", `/api/assistant/conversations/${id}/decide`, "cataloger", {
      proposal: pending.id,
      decision: "confirm",
    });
    expect(done.status).toBe(200);
    expect(done.json.pending).toBeNull();
    const after = await w.db.rows<{ n: number; site: string }>(sql`
      SELECT count(*)::int AS n, min(site_id::text) AS site FROM public.records
      WHERE organization_id = ${w.a}::uuid AND title = 'Invented teapot'`);
    expect(after[0]).toEqual({ n: 1, site: w.a1 });
    // The action log says who, what and that it was confirmed, without the title.
    const log = await w.db.rows<{
      tool: string;
      confirmed: boolean | null;
      outcome: string;
      summary: unknown;
    }>(sql`
      SELECT tool, confirmed, outcome, summary FROM public.assistant_actions
      WHERE organization_id = ${w.a}::uuid AND user_id = ${w.cataloger}::uuid ORDER BY at`);
    expect(log.map((l) => [l.tool, l.confirmed, l.outcome])).toEqual([
      ["list_sites", null, "ok"],
      ["create_record", true, "ok"],
    ]);
    expect(JSON.stringify(log)).not.toContain("teapot");
  });

  it("makes a change once when Confirm is pressed twice, or in two windows (S-1410)", async () => {
    await settings(true, "every_change");
    await level(w.cataloger, { reach: "sites", sites: [w.a1], abilities: ["catalog"] });
    const id = await start("cataloger");
    script = [
      calls({ name: "create_record", input: { siteId: w.a1, draft: draft("Invented trivet") } }),
      says("Done."),
      says("Done again."),
    ];
    const asked = await call("POST", `/api/assistant/conversations/${id}/messages`, "cataloger", {
      text: "Make a record for the invented trivet.",
    });
    const confirm = () =>
      call("POST", `/api/assistant/conversations/${id}/decide`, "cataloger", {
        proposal: (asked.json.pending as { id: string }).id,
        decision: "confirm",
      });
    const answers = await Promise.all([confirm(), confirm()]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
    const made = await w.db.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.records
      WHERE organization_id = ${w.a}::uuid AND title = 'Invented trivet'`);
    expect(made[0]?.n).toBe(1);
  });

  it("refuses what the level doesn't allow, even when the person confirms", async () => {
    await settings(true, "every_change");
    await level(w.cataloger, { reach: "sites", sites: [w.a1], abilities: ["catalog"] });
    // The cataloger has no role on a2 at all, and Claude's level names only a1.
    const id = await start("cataloger");
    script = [
      calls({ name: "create_record", input: { siteId: w.a2, draft: draft("Invented kettle") } }),
      says("I couldn't."),
    ];
    const first = await call("POST", `/api/assistant/conversations/${id}/messages`, "cataloger", {
      text: "Make the kettle on the second site.",
    });
    const pending = first.json.pending as { id: string };
    await call("POST", `/api/assistant/conversations/${id}/decide`, "cataloger", {
      proposal: pending.id,
      decision: "confirm",
    });
    expect(lastResults()[0]?.is_error).toBe(true);
    const made = await w.db.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.records WHERE title = 'Invented kettle'`);
    expect(made[0]?.n).toBe(0);
  });

  it("caps a site manager's Claude to its abilities: no publishing without publish", async () => {
    await settings(true, "risky_only");
    await level(w.manager, { reach: "sites", sites: [w.a1], abilities: ["catalog"] });
    const made = ok(
      await w.service.createRecord(
        { organizationId: w.a, actor: actorOf(w.manager), siteId: w.a1 },
        draft("Invented lantern"),
      ),
    );
    const id = await start("manager");
    script = [
      calls({
        name: "publish_record",
        input: { recordId: made.record.id, expectedVersion: made.version },
      }),
      says("Not allowed."),
    ];
    const first = await call("POST", `/api/assistant/conversations/${id}/messages`, "manager", {
      text: "Publish the lantern.",
    });
    const pending = first.json.pending as { id: string; calls: { kind: string }[] };
    expect(pending.calls[0]?.kind).toBe("risky");
    await call("POST", `/api/assistant/conversations/${id}/decide`, "manager", {
      proposal: pending.id,
      decision: "confirm",
    });
    expect(lastResults()[0]?.content).toContain("not_permitted");
    const state = await w.db.rows<{ state: string }>(sql`
      SELECT workflow_state AS state FROM public.records WHERE id = ${made.record.id}::uuid`);
    expect(state[0]?.state).not.toBe("published");
  });

  it("runs ordinary changes at once in risky-only mode, and Cancel runs nothing", async () => {
    await settings(true, "risky_only");
    await level(w.cataloger, { reach: "sites", sites: [w.a1], abilities: ["catalog", "delete"] });
    const id = await start("cataloger");
    script = [
      calls({ name: "create_record", input: { siteId: w.a1, draft: draft("Invented ladle") } }),
      (request) => {
        const result = request.body.messages.at(-1)?.content[0];
        const recordId = (
          JSON.parse(result?.type === "tool_result" ? result.content : "{}") as { recordId: string }
        ).recordId;
        return calls({ name: "delete_record", input: { recordId, expectedVersion: 1 } })();
      },
      says("Left it."),
    ];
    const first = await call("POST", `/api/assistant/conversations/${id}/messages`, "cataloger", {
      text: "Make a ladle, then delete it.",
    });
    const pending = first.json.pending as { id: string; calls: { tool: string }[] };
    expect(pending.calls.map((c) => c.tool)).toEqual(["delete_record"]);
    const cancelled = await call("POST", `/api/assistant/conversations/${id}/decide`, "cataloger", {
      proposal: pending.id,
      decision: "cancel",
    });
    expect(cancelled.status).toBe(200);
    expect(lastResults()[0]?.content).toContain("cancelled_by_person");
    const still = await w.db.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.records WHERE title = 'Invented ladle'`);
    expect(still[0]?.n).toBe(1);
  });

  it("never runs an unknown tool, and answers a stale or made-up proposal with 409", async () => {
    await settings(true, "every_change");
    await level(w.cataloger, { reach: "system" });
    const id = await start("cataloger");
    script = [calls({ name: "drop_database", input: {} }), says("Sorry.")];
    await call("POST", `/api/assistant/conversations/${id}/messages`, "cataloger", { text: "Hi" });
    expect(lastResults()[0]?.content).toContain("unknown_tool");
    const fake = await call("POST", `/api/assistant/conversations/${id}/decide`, "cataloger", {
      proposal: "00000000-0000-4000-8000-000000000000",
      decision: "confirm",
    });
    expect([fake.status, fake.json.error]).toEqual([409, "no_such_proposal"]);
  });

  it("checks an upload the browser reports against the asset's own files", async () => {
    await settings(true, "every_change");
    await level(w.cataloger, { reach: "sites", sites: [w.a1], abilities: ["catalog", "files"] });
    const asset = ok(
      await w.service.createRecord(
        { organizationId: w.a, actor: actorOf(w.cataloger), siteId: w.a1 },
        {
          kind: "digital_asset",
          mediaType: "image/jpeg",
          title: "Invented scan",
          templateKey: "t-asset",
          fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
        },
      ),
    );
    const id = await start("cataloger");
    script = [
      calls({ name: "upload_file", input: { attachment: "a1", recordId: asset.record.id } }),
      says("OK"),
    ];
    const first = await call("POST", `/api/assistant/conversations/${id}/messages`, "cataloger", {
      text: "Attach this.",
      attachments: [{ ref: "a1", name: "scan.jpg", type: "image/jpeg", size: 1200 }],
    });
    expect(JSON.stringify(requests[0]?.body.messages)).toContain('a1 = \\"scan.jpg\\"');
    const pending = first.json.pending as { id: string; calls: { toolUseId: string }[] };
    await call("POST", `/api/assistant/conversations/${id}/decide`, "cataloger", {
      proposal: pending.id,
      decision: "confirm",
      uploads: [
        { toolUseId: pending.calls[0]?.toolUseId, fileId: "00000000-0000-4000-8000-0000000000ff" },
      ],
    });
    expect(lastResults()[0]?.content).toContain("not_uploaded");
  });

  it("keeps each conversation its person's own", async () => {
    const id = await start("cataloger");
    for (const as of ["manager", "root"]) {
      expect((await call("GET", `/api/assistant/conversations/${id}`, as)).status).toBe(404);
      expect(
        (await call("POST", `/api/assistant/conversations/${id}/messages`, as, { text: "hi" }))
          .status,
      ).toBe(404);
    }
    expect((await call("DELETE", `/api/assistant/conversations/${id}`, "manager")).status).toBe(
      404,
    );
    expect((await call("DELETE", `/api/assistant/conversations/${id}`, "cataloger")).status).toBe(
      204,
    );
  });

  it("refuses the Claude header with anything but 1", async () => {
    const r = await call("GET", "/api/assistant/me", "cataloger", undefined, {
      "x-oculus-assistant": "yes",
    });
    expect(r.status).toBe(400);
  });
});

describe("building the public sites (T-107e)", () => {
  it("reads a site's design only with site setup, and never publishes without asking", async () => {
    await settings(true, "risky_only");
    await level(w.manager, { reach: "sites", sites: [w.a1], abilities: ["catalog"] });
    const id = await start("manager");
    script = [calls({ name: "read_site_pages", input: { siteId: w.a1 } }), says("No.")];
    await call("POST", `/api/assistant/conversations/${id}/messages`, "manager", {
      text: "Show the pages.",
    });
    expect(lastResults()[0]?.is_error).toBe(true);
    await level(w.manager, { reach: "sites", sites: [w.a1], abilities: ["site_setup"] });
    script = [calls({ name: "read_site_pages", input: { siteId: w.a1 } }), says("Here.")];
    await call("POST", `/api/assistant/conversations/${id}/messages`, "manager", {
      text: "Again.",
    });
    expect(lastResults()[0]?.is_error).toBeUndefined();
    script = [calls({ name: "publish_site_design", input: { siteId: w.a1 } }), says("Waiting.")];
    const asked = await call("POST", `/api/assistant/conversations/${id}/messages`, "manager", {
      text: "Publish it.",
    });
    expect((asked.json.pending as { calls: { tool: string }[] }).calls[0]?.tool).toBe(
      "publish_site_design",
    );
    await call("POST", `/api/assistant/conversations/${id}/decide`, "manager", {
      proposal: (asked.json.pending as { id: string }).id,
      decision: "cancel",
    });
  });
});

describe("site media and logos (S-146)", () => {
  it("checks a reported site image against the site's own media, as Claude for the person", async () => {
    await settings(true, "every_change");
    await level(w.manager, { reach: "sites", sites: [w.a1], abilities: ["site_setup"] });
    const id = await start("manager");
    script = [
      calls({
        name: "upload_site_media",
        input: { attachment: "a1", siteId: w.a1, description: "Invented view of the bayou" },
      }),
      says("OK"),
    ];
    const asked = await call("POST", `/api/assistant/conversations/${id}/messages`, "manager", {
      text: "Add this picture to the site.",
      attachments: [{ ref: "a1", name: "bayou.jpg", type: "image/jpeg", size: 900 }],
    });
    const pending = asked.json.pending as { id: string; calls: { toolUseId: string }[] };
    await call("POST", `/api/assistant/conversations/${id}/decide`, "manager", {
      proposal: pending.id,
      decision: "confirm",
      uploads: [
        { toolUseId: pending.calls[0]?.toolUseId, fileId: "00000000-0000-4000-8000-0000000000ee" },
      ],
    });
    expect(lastResults()[0]?.content).toContain("not_uploaded");
  });
});

describe("a recent sign-in for risky changes (S-147)", () => {
  it("won't confirm a risky change from a session without one, and runs nothing", async () => {
    await settings(true, "every_change");
    await level(w.root, { reach: "system" });
    const id = await start("staleRoot");
    script = [calls({ name: "create_site", input: { name: "Invented annex" } }), says("Made.")];
    const asked = await call("POST", `/api/assistant/conversations/${id}/messages`, "staleRoot", {
      text: "Make an annex site.",
    });
    const pending = asked.json.pending as { id: string };
    const refused = await call("POST", `/api/assistant/conversations/${id}/decide`, "staleRoot", {
      proposal: pending.id,
      decision: "confirm",
    });
    expect([refused.status, refused.json.error]).toEqual([403, "reauthentication_required"]);
    const sites = await w.db.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.sites WHERE name = 'Invented annex'`);
    expect(sites[0]?.n).toBe(0);
    // Cancelling needs none.
    const cancelled = await call("POST", `/api/assistant/conversations/${id}/decide`, "staleRoot", {
      proposal: pending.id,
      decision: "cancel",
    });
    expect(cancelled.status).toBe(200);
  });
});

describe("the tool list", () => {
  it("has unique names the Messages API accepts, and every change is asked about by kind", () => {
    const names = ASSISTANT_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const t of ASSISTANT_TOOLS) expect(t.name).toMatch(/^[a-z][a-z0-9_]{0,63}$/);
    const kinds = Object.fromEntries(ASSISTANT_TOOLS.map((t) => [t.name, t.kind]));
    for (const risky of [
      "publish_record",
      "withdraw_record",
      "delete_record",
      "remove_file",
      "create_site",
      "rename_site",
      "publish_site_design",
      "save_site_search",
      "save_site_redirect",
      "save_news_post",
      "save_site_person",
      "install_theme",
      "move_omeka_details",
      "install_preset",
      "add_link_fields",
      "add_place_fields",
    ]) {
      expect(kinds[risky]).toBe("risky");
    }
    expect(kinds.upload_file).toBe("upload");
    expect(kinds.upload_site_media).toBe("upload");
    expect(kinds.set_site_logo).toBe("upload");
    // Every upload tool checks what the browser reports.
    for (const t of ASSISTANT_TOOLS.filter((x) => x.kind === "upload")) {
      expect(typeof t.uploaded, t.name).toBe("function");
    }
    // No tool touches the Claude settings or levels.
    expect(names.some((n) => /assistant|level|key/.test(n))).toBe(false);
  });
});
