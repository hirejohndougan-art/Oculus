/**
 * Reproductions over HTTP (S-630, D-711; service: reproductions.ts), mounted
 * by `staffApiRoutes` behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079), and loaded on first use
 * (staff-api.ts `REPRODUCTION_ROUTES`). The service decides who may do what.
 *
 * - `GET /api/reproduction-requests`, optionally `?siteId=` or `?recordId=`:
 *   `{ requests, mayAdd, mayDecide }`, the latest asked first.
 * - `POST /api/reproduction-requests` `{ siteId, request }`: records one.
 *   `201`.
 * - `GET /api/reproduction-requests/:id`; `PUT` with `{ request,
 *   expectedVersion }`: approving and refusing are changes of its status.
 * - `GET /api/records/:id/reproduction`: a digital asset's own maker, day,
 *   method, reference and rights as a copy; `PUT` with `{ reproduction,
 *   expectedVersion }` saves the next version (0 for the first).
 *
 * A missing, unseen or other organization's request or file is `404`. STAFF
 * ONLY. Every value in a reply is data.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { objectBody, onlyKeys, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

function missing(result: { readonly issues: readonly { readonly code: string }[] }): void {
  if (result.issues.some((i) => i.code === "unknown_reproduction_request")) {
    throw new Refusal(404, "not_found");
  }
}

function part(body: Readonly<Record<string, unknown>>, key: string): Record<string, unknown> {
  const value = body[key];
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Refusal(400, "bad_body");
  }
  return { ...value };
}

export function reproductionApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/reproduction-requests",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const { siteId, recordId } = request.query;
        const result = await service.listReproductionRequests(context, {
          ...(siteId === undefined ? {} : { siteId }),
          ...(recordId === undefined ? {} : { recordId }),
        });
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/reproduction-requests",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["siteId", "request"], reply);
        if (extra) return extra;
        const result = await service.addReproductionRequest(
          context,
          body.siteId,
          part(body, "request"),
        );
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/reproduction-requests/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readReproductionRequest(context, request.params.id ?? "");
        if (result.ok) return result.value;
        missing(result);
        return refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/reproduction-requests/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["request", "expectedVersion"], reply);
        if (extra) return extra;
        const result = await service.changeReproductionRequest(
          context,
          request.params.id ?? "",
          part(body, "request"),
          body.expectedVersion,
        );
        if (result.ok) return result.value;
        missing(result);
        return refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/reproduction",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.reproduction(context, request.params.id ?? "");
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/records/:id/reproduction",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["reproduction", "expectedVersion"], reply);
        if (extra) return extra;
        const result = await service.saveReproduction(
          context,
          request.params.id ?? "",
          part(body, "reproduction"),
          body.expectedVersion,
        );
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
  ];
}
