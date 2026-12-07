/**
 * Read-only API keys over HTTP (T-162b1, D-350), loaded on first use
 * (one-request mode's start-up budget). System managers only (the service
 * checks), and making or revoking a key needs a recent sign-in:
 *
 * - `GET /api/system/api-keys`: `{ keys }`, newest first; never a secret.
 * - `POST /api/system/api-keys` `{ name, rateScale, confirm: true }`: `201`
 *   and `{ key, secret }`; the secret is shown this once.
 * - `POST /api/system/api-keys/:id/revoke` `{ confirm: true }`: `{ key }`.
 *   Another organization's key, a missing one and one revoked already: 404.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  recentSignIn,
  refused,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

export function apiKeyApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/system/api-keys",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listApiKeys(context);
        return result.ok ? { keys: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/system/api-keys",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["name", "rateScale", "confirm"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const result = await service.makeApiKey(context, body);
        if (!result.ok) return refused(result, reply, log);
        reply.status(201).header("cache-control", "no-store");
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/system/api-keys/:id/revoke",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["confirm"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const result = await service.revokeApiKey(context, request.params.id ?? "", body);
        if (!result.ok) {
          if (result.issues.some((i) => i.code === "unknown_key")) {
            throw new Refusal(404, "not_found");
          }
          return refused(result, reply, log);
        }
        return { key: result.value };
      }),
    },
  ];
}
