/**
 * Reading a set for sync between installs over HTTP (T-162c2b1, D-361),
 * loaded on first use (one-request mode's start-up budget).
 *
 * Asked with a sync key in `X-Oculus-Sync-Key` only: no session, cookie or
 * CSRF token is read (another install's server asks, not a browser), and
 * only GET is answered here. The key is found by its hash; one unknown,
 * revoked or badly formed answers `401 unauthenticated` alike. The service
 * then acts as the key's maker within its set, and checks they still may.
 * Each key is braked on its own (the `read` bucket, by key).
 *
 * - `GET /api/sync/records?after=<id>`: `{ records, next }`, one page of
 *   the set's records in ID order: ID, version, content hash, deleted.
 * - `GET /api/sync/records/:id`: `{ id, version, hash, content }`.
 * - `GET /api/sync/contents?ids=<id>,<id>…` (up to 100, S-365): `{ records,
 *   deleted, unreadable }` in one read.
 */
import { createHash } from "node:crypto";
import type { OrganizationId } from "@oculus/core";
import type { Queryable } from "@oculus/db";
import { readSyncKeyByHash } from "@oculus/db/on-demand";
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { SessionRateLimiter } from "./rate-limit.js";
import type { OculusRequest, OculusRoute } from "./routes.js";
import { refused, type ApiLogRecord } from "./staff-api.js";

/** The header a sync key comes in. */
export const SYNC_KEY_HEADER = "x-oculus-sync-key";
const SECRET = /^os_[A-Za-z0-9_-]{43}$/;

interface Shared {
  readonly db: Queryable;
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly limiter: SessionRateLimiter;
}

export function syncApiRoutes(shared: Shared): OculusRoute[] {
  const { db, service, log, limiter } = shared;

  /** The key's context and set, or 401. */
  async function keyed(
    request: OculusRequest,
  ): Promise<{ context: { organizationId: OrganizationId; actor: string }; setId: string }> {
    const raw = request.headers[SYNC_KEY_HEADER];
    const secret = typeof raw === "string" ? raw : undefined;
    if (secret === undefined || !SECRET.test(secret)) throw new Refusal(401, "unauthenticated");
    const key = await readSyncKeyByHash(
      db,
      createHash("sha256").update(secret, "utf8").digest("hex"),
    );
    if (key === undefined) throw new Refusal(401, "unauthenticated");
    if (!limiter.take(`sync:${key.id}`, "read")) throw new Refusal(429, "rate_limited");
    return {
      context: {
        organizationId: key.organizationId as OrganizationId,
        actor: `user:${key.createdBy}`,
      },
      setId: key.setId,
    };
  }

  /** A key whose maker or set no longer allows it answers as a key that isn't one. */
  function denied(result: { readonly issues: readonly { code: string }[] }): void {
    if (result.issues.some((i) => i.code === "not_permitted")) {
      throw new Refusal(401, "unauthenticated");
    }
  }

  return [
    {
      method: "GET",
      path: "/api/sync/contents",
      handler: async (request, reply) => {
        const { context, setId } = await keyed(request);
        const raw = request.query.ids;
        const ids = typeof raw === "string" ? raw.split(",") : [];
        const result = await service.syncRecordContents(context, setId, ids);
        if (!result.ok) {
          denied(result);
          if (result.issues.some((i) => i.code === "unknown_record")) {
            throw new Refusal(404, "not_found");
          }
          return refused(result, reply, log);
        }
        return result.value;
      },
    },
    {
      method: "GET",
      path: "/api/sync/records",
      handler: async (request, reply) => {
        const { context, setId } = await keyed(request);
        const after = request.query.after;
        const result = await service.syncSetRecords(context, setId, {
          ...(after === undefined ? {} : { after }),
        });
        if (!result.ok) {
          denied(result);
          return refused(result, reply, log);
        }
        return result.value;
      },
    },
    {
      method: "GET",
      path: "/api/sync/records/:id",
      handler: async (request, reply) => {
        const { context, setId } = await keyed(request);
        const result = await service.syncRecordContent(context, setId, request.params.id ?? "");
        if (!result.ok) {
          denied(result);
          if (result.issues.some((i) => i.code === "unknown_record")) {
            throw new Refusal(404, "not_found");
          }
          return refused(result, reply, log);
        }
        return result.value;
      },
    },
  ];
}
