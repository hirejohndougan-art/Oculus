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
 * Changes made through Claude never reach these routes: Claude's own
 * requests go through the agent (T-107b) with `assistant: true` in the
 * context, and the service refuses them here (`not_through_assistant`).
 */
import { isUserId } from "@oculus/core";
import type { SecretKeyring } from "@oculus/db";
import type { RecordService } from "@oculus/service";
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
  return [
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
