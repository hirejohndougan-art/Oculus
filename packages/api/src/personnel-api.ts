/**
 * The people a site names in public, over HTTP (T-201, D-730; service:
 * personnel.ts), mounted by `staffApiRoutes` behind the same session, CSRF,
 * origin, size, type and per-session rules as every staff route (D-079),
 * and loaded on first use (staff-api.ts `PERSONNEL_ROUTES`). The service
 * decides who may do what.
 *
 * - `GET /api/sites/:id/personnel`: `{ types, typesVersion, people }`, for
 *   the site's managers, each profile whole, shown or not.
 * - `POST /api/sites/:id/personnel` `{ type, userId?, listed?, profile }`
 *   (201) marks someone; `PUT …/personnel/:profileId` (`If-Match`) changes
 *   them; `DELETE …/personnel/:profileId` (`If-Match`) unmarks them.
 * - `PUT /api/sites/:id/personnel-types` `{ types, expectedVersion }`: the
 *   site's groups; `PUT /api/sites/:id/personnel-order` `{ profileIds }`.
 * - `GET /api/me/profiles`: the signed-in person's own;
 *   `PUT /api/me/profiles/:siteId` `{ listed, profile }` (`If-Match`).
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

const PROFILE_BODY = ["type", "userId", "listed", "profile"];

export function personnelApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/sites/:id/personnel",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.sitePersonnel(context, request.params.id ?? "");
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:id/personnel",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, PROFILE_BODY, reply);
        if (extra) return extra;
        const result = await service.savePersonnelProfile(
          context,
          request.params.id ?? "",
          null,
          body,
          { expectedVersion: 0 },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/personnel/:profileId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, PROFILE_BODY, reply);
        if (extra) return extra;
        const result = await service.savePersonnelProfile(
          context,
          request.params.id ?? "",
          request.params.profileId ?? "",
          body,
          { expectedVersion },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return result.value;
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:id/personnel/:profileId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        const expectedVersion = ifMatchVersion(request);
        const result = await service.removePersonnelProfile(
          context,
          request.params.id ?? "",
          request.params.profileId ?? "",
          { expectedVersion },
        );
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/personnel-types",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["types", "expectedVersion"], reply);
        if (extra) return extra;
        const result = await service.savePersonnelTypes(
          context,
          request.params.id ?? "",
          body.types,
          { expectedVersion: body.expectedVersion },
        );
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/personnel-order",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["profileIds"], reply);
        if (extra) return extra;
        const result = await service.orderPersonnel(
          context,
          request.params.id ?? "",
          body.profileIds,
        );
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/me/profiles",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.myPersonnelProfiles(context);
        return result.ok ? { profiles: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/me/profiles/:siteId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["listed", "profile"], reply);
        if (extra) return extra;
        const result = await service.saveMyPersonnelProfile(
          context,
          request.params.siteId ?? "",
          body,
          { expectedVersion },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return result.value;
      }),
    },
  ];
}
