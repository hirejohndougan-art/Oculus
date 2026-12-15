/**
 * People tagged in a photo over HTTP (T-195, D-471), for staff:
 * `GET /api/records/:id/photo-tags` (`{ tags, history }`: the tags on the
 * files of a record and of its digital assets, and their last changes),
 * `PUT /api/photo-tags/:id` `{ tag, expectedVersion }` (201 when new), and
 * `DELETE /api/photo-tags/:id?version=N`; and the work lists (T-195c2)
 * `GET /api/photo-tags/unidentified` and `GET /api/photo-tags/people-without-photos`
 * (`?after=&limit=`: `{ records, next? }`). A record or tag the person may not
 * see answers 404. Loaded on first use (staff-api.ts `PHOTO_TAG_ROUTES`).
 * The public sites read tags through 0550's functions, never these routes.
 *
 * STAFF ONLY. Every value in a reply is data.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  queryNumber,
  queryText,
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

/** A tag the person may not see answers as a missing one: 404. */
function missing(result: {
  readonly ok: false;
  readonly issues: readonly { code: string }[];
}): void {
  if (result.issues.length > 0 && result.issues.every((i) => i.code === "unknown_tag")) {
    throw new Refusal(404, "not_found");
  }
}

export function photoTagApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const page = (request: OculusRequest) => {
    const after = queryText(request, "after");
    const limit = queryNumber(request, "limit", 100);
    return {
      ...(after === undefined ? {} : { after }),
      ...(limit === undefined ? {} : { limit }),
    };
  };
  return [
    {
      method: "GET",
      path: "/api/photo-tags/unidentified",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.photosWithUnidentified(context, page(request));
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/photo-tags/people-without-photos",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.peopleWithoutPhotos(context, page(request));
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/photo-tags",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listPhotoTags(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/photo-tags/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["tag", "expectedVersion", "fromMessage"], reply);
        if (extra) return extra;
        const result = await service.savePhotoTag(context, request.params.id ?? "", body);
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        if (result.value.version === 1) reply.status(201);
        return { tag: result.value };
      }),
    },
    {
      method: "DELETE",
      path: "/api/photo-tags/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const version = queryNumber(request, "version", 2 ** 31 - 2);
        const result = await service.deletePhotoTag(context, request.params.id ?? "", version);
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
