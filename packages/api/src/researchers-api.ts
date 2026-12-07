/**
 * The reading room's researcher register over HTTP (T-198a, D-344; service:
 * researchers.ts). Staff only, behind a signed-in session; who may read or
 * change a researcher is the service's check (researchers.view and
 * researchers.edit on the researcher's site). A researcher out of the
 * person's sites, another organization's and a missing one answer the same
 * 404 (`refused`).
 *
 * - `GET /api/researchers[?siteId=…]`: the list, by name.
 * - `POST /api/researchers` `{ researcher }`: register one (201, ETag).
 * - `GET /api/researchers/:id`: one, with their visits (ETag).
 * - `PUT /api/researchers/:id` `{ researcher }` with `If-Match`: change one.
 * - `DELETE /api/researchers/:id`: delete one and their visits, on request.
 * - `POST /api/researchers/:id/visits` `{ visit }`: record a visit (201).
 * - `DELETE /api/researchers/:id/visits/:visitId`: remove a visit.
 * - `GET /api/researchers/:id/history`: the change log (no names).
 *
 * Every value in a reply is data: nothing here is rendered as markup.
 * Private data about real people: never cached (the server's staff replies
 * are `no-store`).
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

function plainObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Refusal(400, "bad_body");
  }
  return value as Record<string, unknown>;
}

export function researcherApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const id = (request: OculusRequest): string => request.params.id ?? "";

  return [
    {
      method: "GET",
      path: "/api/researchers",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const siteId = request.query.siteId;
        const result = await service.researchers(context, {
          ...(siteId === undefined ? {} : { siteId }),
        });
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/researchers",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["researcher"], reply);
        if (extra) return extra;
        const result = await service.addResearcher(context, plainObject(body.researcher));
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/researchers/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.researcher(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.researcher.version));
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/researchers/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["researcher"], reply);
        if (extra) return extra;
        const result = await service.updateResearcher(
          context,
          id(request),
          plainObject(body.researcher),
          { expectedVersion },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "DELETE",
      path: "/api/researchers/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.deleteResearcher(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        return { deleted: true };
      }),
    },
    {
      method: "POST",
      path: "/api/researchers/:id/visits",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["visit"], reply);
        if (extra) return extra;
        const result = await service.addResearcherVisit(
          context,
          id(request),
          plainObject(body.visit),
        );
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "DELETE",
      path: "/api/researchers/:id/visits/:visitId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.removeResearcherVisit(
          context,
          id(request),
          request.params.visitId ?? "",
        );
        if (!result.ok) return refused(result, reply, log);
        return { removed: true };
      }),
    },
    {
      method: "GET",
      path: "/api/researchers/:id/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.researcherHistory(context, id(request));
        return result.ok ? { events: result.value } : refused(result, reply, log);
      }),
    },
  ];
}
