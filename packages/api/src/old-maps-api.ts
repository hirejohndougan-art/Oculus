/**
 * Old maps laid over today's, over HTTP (T-215, D-1465), for staff:
 * `GET /api/records/:id/old-maps` (`{ pictures }`: the pictures of an item or
 * a scan, and what each lined up one covers), `PUT /api/old-maps/:fileId`
 * `{ annotation?, shown?, expectedVersion }` (the Georeference Annotation as
 * pasted or read from an uploaded file) and
 * `DELETE /api/old-maps/:fileId?version=N`. A record or picture the person
 * may not see answers 404. Loaded on first use (staff-api.ts
 * `OLD_MAP_ROUTES`). STAFF ONLY.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  queryNumber,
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

/** A picture the person may not see answers as a missing one: 404. */
function missing(result: { readonly issues: readonly { code: string }[] }): void {
  if (result.issues.length > 0 && result.issues.every((i) => i.code === "unknown_file")) {
    throw new Refusal(404, "not_found");
  }
}

export function oldMapApiRoutes({ service, log, signedIn }: Shared): OculusRoute[] {
  return [
    {
      method: "GET",
      path: "/api/records/:id/old-maps",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.oldMaps(context, request.params.id ?? "");
        return result.ok ? { pictures: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/old-maps/:fileId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["annotation", "shown", "expectedVersion"], reply);
        if (extra) return extra;
        const result = await service.saveOldMap(context, request.params.fileId ?? "", body);
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return { picture: result.value };
      }),
    },
    {
      method: "DELETE",
      path: "/api/old-maps/:fileId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const version = queryNumber(request, "version", 2 ** 31 - 2);
        const result = await service.removeOldMap(context, request.params.fileId ?? "", version);
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.status(204);
        return undefined;
      }),
    },
  ];
}
