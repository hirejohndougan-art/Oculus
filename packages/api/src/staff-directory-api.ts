/**
 * The people who sign in, for each other, over HTTP (S-3170, D-1500;
 * service: staff-directory.ts), mounted by `staffApiRoutes` behind the same
 * session, CSRF, origin, size, type and per-session rules as every staff
 * route (D-079), and loaded on first use. The service decides who may do what.
 *
 * - `GET /api/staff-directory`: `{ people, sites, truncated }`;
 *   `GET /api/staff-directory/:userId`: `{ person, sites }`;
 *   `GET /api/staff-directory/:userId/photo`: the JPEG.
 * - `GET /api/staff-directory/:userId/profile`: to change it, whole;
 *   `PUT …/profile` (`If-Match`, or `If-None-Match: *` for a first one) `{ displayName, profile }` or `{ later: true }`;
 *   `PUT …/photo` `{ photo }`: a JPEG as base64, or null to take it off.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import { iiifImageReply } from "./file-replies.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  ifMatchVersion,
  objectBody,
  onlyKeys,
  refused as refusedBy,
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

/** The version a save starts from; none yet with `If-None-Match: *`. */
function startedFrom(request: OculusRequest): number {
  if (request.headers["if-none-match"] === undefined) return ifMatchVersion(request);
  if (request.headers["if-match"] !== undefined || request.headers["if-none-match"] !== "*") {
    throw new Refusal(400, "bad_if_match");
  }
  return 0;
}

/** Someone who isn't here, another organization's member and a wrong ID are one 404. */
const refused: typeof refusedBy = (result, reply, log) => {
  if (result.issues.some((i) => i.code === "unknown_person")) throw new Refusal(404, "not_found");
  return refusedBy(result, reply, log);
};

export function staffDirectoryApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const whose = (request: OculusRequest) => request.params.userId ?? "";
  return [
    {
      method: "GET",
      path: "/api/staff-directory",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.staffDirectory(context);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/staff-directory/:userId",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.staffPerson(context, whose(request));
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/staff-directory/:userId/photo",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.staffPhoto(context, whose(request));
        return result.ok ? iiifImageReply(result.value) : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/staff-directory/:userId/profile",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.staffProfileToEdit(context, whose(request));
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/staff-directory/:userId/profile",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = startedFrom(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["displayName", "profile", "later"], reply);
        if (extra) return extra;
        const result = await service.saveStaffProfileOf(context, whose(request), body, {
          expectedVersion,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/staff-directory/:userId/photo",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["photo"], reply);
        if (extra) return extra;
        const result = await service.saveStaffPhotoOf(context, whose(request), body.photo);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
  ];
}
