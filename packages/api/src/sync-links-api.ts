/**
 * Sync keys and links to other installs over HTTP (T-162c3, D-488; T-162c2a,
 * D-361), loaded on first use (one-request mode's start-up budget). System
 * managers only (the service checks); making, revoking, linking and
 * removing need a recent sign-in.
 *
 * - `GET /api/system/sync-keys`: `{ keys }`, never a secret.
 * - `POST /api/system/sync-keys` `{ name, setId, confirm: true }`: `201`,
 *   `{ key, secret }`, the secret shown this once (give it to the other
 *   install's link).
 * - `POST /api/system/sync-keys/:id/revoke` `{ confirm: true }`: `{ key }`.
 * - `GET /api/system/sync-links`: `{ links, hostsAllowed }`.
 * - `POST /api/system/sync-links` `{ name, url, remoteKey, syncKeyId,
 *   direction, everyMinutes, confirm: true }`: `201`, `{ link }`. The other
 *   install's key is sealed with `OCULUS_SECRET_KEY` before it is kept.
 * - `POST /api/system/sync-links/:id` `{ version, enabled?, direction?,
 *   everyMinutes?, runNow? }`: `{ link }`.
 * - `POST /api/system/sync-links/:id/remove` `{ confirm: true }`.
 * A link of another organization or a missing one: 404.
 */
import type { SecretKeyring } from "@oculus/db";
import { sealSecret } from "@oculus/db/on-demand";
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
import { syncHostsAllowed } from "./sync-transport.js";

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
  /** Seals the other install's key; without it no link can be made (503). */
  readonly keyring?: SecretKeyring;
  /** `OCULUS_SYNC_HOSTS`, to say which hosts a run may reach. */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export function syncLinkApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn, keyring } = shared;
  const notFound = (result: { readonly issues: readonly { code: string }[] }, code: string) => {
    if (result.issues.some((i) => i.code === code)) throw new Refusal(404, "not_found");
  };
  return [
    {
      method: "GET",
      path: "/api/system/sync-keys",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listSyncKeys(context);
        return result.ok ? { keys: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/system/sync-keys",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["name", "setId", "confirm"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const result = await service.makeSyncKey(context, body);
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/system/sync-keys/:id/revoke",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["confirm"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const result = await service.revokeSyncKey(context, request.params.id ?? "", body);
        if (!result.ok) {
          notFound(result, "unknown_key");
          return refused(result, reply, log);
        }
        return { key: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/system/sync-links",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listSyncLinks(context);
        if (!result.ok) return refused(result, reply, log);
        return { links: result.value, hostsAllowed: syncHostsAllowed(shared.env ?? {}) };
      }),
    },
    {
      method: "POST",
      path: "/api/system/sync-links",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(
          body,
          ["name", "url", "remoteKey", "syncKeyId", "direction", "everyMinutes", "confirm"],
          reply,
        );
        if (extra) return extra;
        recentSignIn(session);
        if (keyring === undefined) throw new Refusal(503, "no_secret_key");
        const result = await service.makeSyncLink(context, body, (secret, bound) =>
          sealSecret(keyring, Buffer.from(secret, "utf8"), bound),
        );
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return { link: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/system/sync-links/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(
          body,
          ["version", "enabled", "direction", "everyMinutes", "runNow"],
          reply,
        );
        if (extra) return extra;
        const result = await service.changeSyncLink(context, request.params.id ?? "", body);
        if (!result.ok) {
          notFound(result, "unknown_link");
          if (result.issues.some((i) => i.code === "version_conflict")) {
            throw new Refusal(409, "version_conflict");
          }
          return refused(result, reply, log);
        }
        return { link: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/system/sync-links/:id/remove",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["confirm"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const result = await service.removeSyncLink(context, request.params.id ?? "", body);
        if (!result.ok) {
          notFound(result, "unknown_link");
          return refused(result, reply, log);
        }
        return result.value;
      }),
    },
  ];
}
