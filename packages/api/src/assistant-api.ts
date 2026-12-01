/**
 * The Claude connection's staff routes (T-107a, D-210). Thin wrappers over
 * the service, which decides every permission; served on the admin's host
 * only, like every staff route (staff-api.ts's header: session, CSRF on
 * changes, rate limits).
 *
 * - `GET /api/system/assistant`: the organization's settings, `{ settings:
 *   { enabled, model, confirm }, key: { hint, setAt } | null, version, … }`
 *   with `ETag: "v<version>"` once saved. Never the key itself. System
 *   managers.
 * - `PUT /api/system/assistant` `{ settings, apiKey? }` (`If-None-Match: *`
 *   the first time, else `If-Match: "v<version>"`; a recent sign-in):
 *   saves them. `apiKey` a new key, `null` to remove it (Claude goes off),
 *   left out to keep it. `422 key_required` to turn it on without a key;
 *   `503 assistant_unavailable` when the server has no secret key to seal
 *   it with.
 * - `GET /api/system/assistant/levels`: every member and system manager
 *   with their level. System managers.
 * - `PUT /api/system/assistant/levels/:userId` `{ level }` (a recent
 *   sign-in): sets one person's level; `{ reach: "none" }` removes it.
 * - `GET /api/assistant/me`: the person's own Claude (switch, level, model,
 *   when it asks first), for the admin to show or hide the Claude panel.
 * - `GET /api/assistant/actions?userId=&before=`: a page of the action log,
 *   newest first. System managers read anyone's; others their own.
 *
 * Conversations (T-107b, D-211), each the person's own (nobody else's,
 * system managers included, is ever found: `404`):
 * - `GET /api/assistant/conversations`: the person's list, newest first.
 * - `POST /api/assistant/conversations` `{ title? }`: starts one (201).
 * - `GET /api/assistant/conversations/:id`: its turns and any waiting
 *   changes, `{ conversationId, version, messages, pending }`.
 * - `DELETE /api/assistant/conversations/:id`: deletes it.
 * - `POST /api/assistant/conversations/:id/messages` `{ text, attachments? }`:
 *   the person's message; Claude answers, running reads and holding
 *   changes for Confirm (`assistant-agent.ts`). `409 assistant_off` when
 *   the switch is off or the person has no level, `409 proposal_waiting`
 *   while changes wait, `409 conversation_busy` when another window moved
 *   it on, `502 claude_*` when Anthropic's API failed (the turn so far is
 *   saved).
 * - `POST /api/assistant/conversations/:id/decide` `{ proposal, decision:
 *   "confirm" | "cancel", uploads? }`: answers the waiting changes; the
 *   browser runs confirmed uploads first (marked `X-Oculus-Assistant: 1`)
 *   and reports `{ toolUseId, fileId | error }` for each. Confirming a
 *   risky change needs a recent sign-in, as making it by hand does (S-147:
 *   `403 reauthentication_required`, nothing run).
 * Without an agent (no secret key on the server), the conversation routes
 * answer `503 assistant_unavailable`.
 *
 * Changes made through Claude never reach these routes: Claude's own
 * requests go through the agent (T-107b) with `assistant: true` in the
 * context, and the service refuses them here (`not_through_assistant`).
 */
import { isUserId } from "@oculus/core";
import type { SecretKeyring } from "@oculus/db";
import type { RecordService } from "@oculus/service";
import type { Agent, AgentResult } from "./assistant-agent.js";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  newOrMatch,
  objectBody,
  onlyKeys,
  recentSignIn,
  refused,
  VERSION_TAG,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";

/** What the Claude routes need beyond the staff API's own. */
export interface AssistantApiOptions {
  /** The server's secret keyring, to seal the API key. Without it, saving a key is `503`. */
  readonly keyring?: SecretKeyring;
  /** The agent (T-107b); without one the conversation routes answer `503`. */
  readonly agent?: Agent;
}

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

export function assistantApiRoutes(options: AssistantApiOptions, shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const etag = (reply: OculusReply, version: number) => {
    if (version > 0) reply.header("etag", `"v${String(version)}"`);
  };
  const agent = (): Agent => {
    if (options.agent === undefined) throw new Refusal(503, "assistant_unavailable");
    return options.agent;
  };
  const conversationId = (request: OculusRequest): string => {
    const id = request.params.id ?? "";
    if (!isUserId(id)) throw new Refusal(404, "not_found");
    return id;
  };
  /** An agent or conversation refusal as its reply. */
  function turnReply(result: AgentResult, reply: OculusReply): unknown {
    if (result.ok) {
      if (result.value.stopped === "assistant_off") {
        reply.status(409);
        return { error: "assistant_off", ...result.value };
      }
      if (result.value.stopped?.startsWith("claude_") === true) {
        reply.status(502);
        return { error: result.value.stopped, ...result.value };
      }
      return result.value;
    }
    const code = result.issues[0]?.code ?? "";
    if (code === "unknown_conversation") throw new Refusal(404, "not_found");
    if (["proposal_waiting", "no_such_proposal", "conversation_busy"].includes(code)) {
      reply.status(409);
      return { error: code, issues: result.issues };
    }
    if (["invalid_message", "invalid_attachments", "invalid_decision"].includes(code)) {
      reply.status(422);
      return { error: code, issues: result.issues };
    }
    return refused(result, reply, log);
  }

  return [
    {
      method: "GET",
      path: "/api/assistant/conversations",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listConversations(context);
        if (!result.ok) return refused(result, reply, log);
        return { conversations: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/assistant/conversations",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        agent();
        const body = request.body === undefined ? {} : objectBody(request);
        const extra = onlyKeys(body, ["title"], reply);
        if (extra) return extra;
        const result = await service.startConversation(context, body.title);
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return {
          conversationId: result.value.id,
          title: result.value.title,
          version: result.value.version,
          messages: [],
          pending: null,
        };
      }),
    },
    {
      method: "GET",
      path: "/api/assistant/conversations/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readConversation(context, conversationId(request));
        if (!result.ok) return turnReply(result, reply);
        return {
          conversationId: result.value.id,
          title: result.value.title,
          version: result.value.version,
          messages: result.value.messages,
          pending: result.value.pending,
        };
      }),
    },
    {
      method: "DELETE",
      path: "/api/assistant/conversations/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.deleteConversation(context, conversationId(request));
        if (!result.ok) return turnReply(result, reply);
        reply.status(204);
        return undefined;
      }),
    },
    {
      method: "POST",
      path: "/api/assistant/conversations/:id/messages",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const id = conversationId(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["text", "attachments"], reply);
        if (extra) return extra;
        return turnReply(await agent().send(context, id, body.text, body.attachments), reply);
      }),
    },
    {
      method: "POST",
      path: "/api/assistant/conversations/:id/decide",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const id = conversationId(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["proposal", "decision", "uploads"], reply);
        if (extra) return extra;
        // Confirming a risky change (publishing, deleting, sites, System
        // settings…) needs the same recent sign-in as making it by hand
        // (S-147): a session left open can't have Claude make it.
        if (body.decision === "confirm") {
          const read = await service.readConversation(context, id);
          const pending = read.ok ? (read.value.pending as { calls?: unknown } | null) : null;
          const calls = Array.isArray(pending?.calls)
            ? (pending.calls as { kind?: unknown }[])
            : [];
          if (calls.some((c) => c.kind === "risky")) recentSignIn(session);
        }
        return turnReply(
          await agent().decide(context, id, body.proposal, body.decision, body.uploads),
          reply,
        );
      }),
    },
    {
      method: "GET",
      path: "/api/system/assistant",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.readAssistantSettings(context);
        if (!result.ok) return refused(result, reply, log);
        etag(reply, result.value.version);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/system/assistant",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const precondition = newOrMatch(request, VERSION_TAG);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["settings", "apiKey"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const keyring = options.keyring;
        if (keyring === undefined) throw new Refusal(503, "assistant_unavailable");
        const result = await service.changeAssistantSettings(
          context,
          {
            settings: body.settings,
            ...(Object.hasOwn(body, "apiKey") ? { apiKey: body.apiKey } : {}),
          },
          { expectedVersion: precondition === "new" ? 0 : Number(precondition.tag) },
          keyring,
        );
        if (!result.ok) {
          if (result.issues.some((i) => i.code === "key_required")) {
            reply.status(422);
            return { error: "key_required", issues: result.issues };
          }
          return refused(result, reply, log);
        }
        etag(reply, result.value.version);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/system/assistant/levels",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listAssistantLevels(context);
        if (!result.ok) return refused(result, reply, log);
        return { people: result.value };
      }),
    },
    {
      method: "PUT",
      path: "/api/system/assistant/levels/:userId",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const userId = request.params.userId ?? "";
        if (!isUserId(userId)) throw new Refusal(404, "not_found");
        const body = objectBody(request);
        const extra = onlyKeys(body, ["level"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const result = await service.setAssistantLevel(context, userId, body.level);
        if (!result.ok) {
          if (result.issues.some((i) => i.code === "unknown_person")) {
            throw new Refusal(404, "not_found");
          }
          return refused(result, reply, log);
        }
        return { level: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/assistant/me",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.myAssistant(context);
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/assistant/actions",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const userId = typeof request.query.userId === "string" ? request.query.userId : undefined;
        const before = typeof request.query.before === "string" ? request.query.before : undefined;
        const result = await service.listAssistantActions(context, {
          ...(userId === undefined ? {} : { userId }),
          ...(before === undefined ? {} : { before }),
        });
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
  ];
}
