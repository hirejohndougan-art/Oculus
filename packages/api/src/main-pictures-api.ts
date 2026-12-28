/**
 * The pictures on an authority's card over HTTP (S-2880, D-1440), for staff:
 * `GET /api/authorities/:id/photos` (`{ photos, more, main?, canChange }`)
 * and `PUT /api/authorities/:id/main-picture` `{ fileId, part }` (`part` a
 * box in fractions of the picture as shown, or null for its middle), which
 * answers the same list. A record the person may not see, or that isn't a
 * person, family, organization, place or event, answers 404. Loaded on first
 * use (staff-api.ts `MAIN_PICTURE_ROUTES`).
 *
 * STAFF ONLY. Every value in a reply is data.
 */
import type { RecordService } from "@oculus/service";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { objectBody, onlyKeys, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

export function mainPictureApiRoutes(shared: {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/authorities/:id/photos",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.authorityPhotos(context, request.params.id ?? "");
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/authorities/:id/main-picture",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["fileId", "part"], reply);
        if (extra) return extra;
        const result = await service.setMainPicture(context, request.params.id ?? "", {
          fileId: body.fileId,
          part: body.part ?? null,
        });
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
  ];
}
