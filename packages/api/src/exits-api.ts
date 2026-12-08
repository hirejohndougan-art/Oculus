/**
 * Object exit over HTTP (T-168b1, D-354), loaded on first use
 * (one-request mode's start-up budget). The service decides who may do
 * what (Donor relations and managers of the site it leaves); another site's
 * or organization's exit and a missing one answer `404 not_found`.
 *
 * - `GET /api/exits`: `{ exits }`, newest first, each with `overdue`.
 * - `POST /api/exits` `{ exit }`: a new one. `201`, `ETag: "v1"`.
 * - `GET /api/exits/:id`: one, `ETag: "v<version>"`.
 * - `PUT /api/exits/:id` `{ exit }` with `If-Match`: the whole exit
 *   again. A stale version is `412`.
 * - `GET /api/exits/:id/history`: `{ versions }`, oldest first.
 * - `GET /api/records/:id/exits`: `{ exits }` naming the record.
 * - `POST /api/exits/:id/moves` `{ move: { recordId, locationId, movedOn?,
 *   note? } }` with `If-Match`: one catalogued object's move out of a done
 *   exit, and the exit's link to it (T-168b2). `201` `{ move, exit }`, the
 *   exit's new `ETag`.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  ifMatchVersion,
  objectBody,
  onlyKeys,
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

const tag = (version: number): string => `"v${String(version)}"`;

/** An exit the person may not see answers as a missing one: 404. */
function missing(result: { readonly issues: readonly { code: string }[] }): void {
  if (result.issues.some((i) => i.code === "unknown_exit")) throw new Refusal(404, "not_found");
}

export function exitApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const idOf = (request: OculusRequest): string => request.params.id ?? "";
  return [
    {
      method: "GET",
      path: "/api/exits",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listExits(context);
        return result.ok ? { exits: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/exits",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["exit"], reply);
        if (extra) return extra;
        const result = await service.saveExit(context, null, body.exit, {
          expectedVersion: 0,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201).header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/exits/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readExit(context, idOf(request));
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/exits/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["exit", "returnIntake"], reply);
        if (extra) return extra;
        // S-342: `returnIntake: true` also marks the intake it returns returned.
        const result = await service.saveExit(context, idOf(request), body.exit, {
          expectedVersion,
          ...(body.returnIntake === undefined ? {} : { returnIntake: body.returnIntake }),
        });
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/exits/:id/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.exitHistory(context, idOf(request));
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return { versions: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/exits/:id/moves",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["move"], reply);
        if (extra) return extra;
        const result = await service.recordExitMove(context, idOf(request), body.move, {
          expectedVersion,
        });
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.status(201).header("etag", tag(result.value.exit.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/exits",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.recordExits(context, idOf(request));
        return result.ok ? { exits: result.value } : refused(result, reply, log);
      }),
    },
  ];
}
