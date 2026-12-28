/**
 * The media browser over HTTP (S-2810; service: site-pictures.ts), mounted
 * by `staffApiRoutes` behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079), and loaded on first use.
 *
 * - `GET /api/sites/:id/pictures`: `{ folders, archive, uses }`, beside the
 *   site's own pictures (`GET …/media`).
 * - `POST …/picture-folders` `{ name }` (201), `PUT …/picture-folders/:folderId`
 *   `{ name }`, `DELETE …/picture-folders/:folderId`.
 * - `PUT …/media/:mediaId/folder` and `PUT …/pictures/archive/:recordId`
 *   `{ folderId }` (null: in none) file a picture, the second keeping a
 *   record's among the site's; `DELETE …/pictures/archive/:recordId`.
 */
import type { RecordService } from "@oculus/service";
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

export function sitePictureApiRoutes({ service, log, signedIn }: Shared): OculusRoute[] {
  const changes = (
    method: "POST" | "PUT",
    path: string,
    keys: readonly string[],
    work: (
      context: Parameters<Handler>[2]["context"],
      params: Readonly<Record<string, string | undefined>>,
      body: Readonly<Record<string, unknown>>,
    ) => ReturnType<
      | RecordService["saveMediaFolder"]
      | RecordService["fileMediaPicture"]
      | RecordService["keepArchivePicture"]
    >,
  ): OculusRoute => ({
    method,
    path,
    handler: signedIn("write", true, async (request, reply, { context }) => {
      const body = objectBody(request);
      const extra = onlyKeys(body, keys, reply);
      if (extra) return extra;
      const result = await work(context, request.params, body);
      if (!result.ok) return refused(result, reply, log);
      if (method === "POST") reply.status(201);
      return result.value;
    }),
  });
  const removes = (
    path: string,
    work: (
      context: Parameters<Handler>[2]["context"],
      params: Readonly<Record<string, string | undefined>>,
    ) => ReturnType<RecordService["removeMediaFolder"]>,
  ): OculusRoute => ({
    method: "DELETE",
    path,
    handler: signedIn("write", true, async (request, reply, { context }) => {
      const result = await work(context, request.params);
      return result.ok ? result.value : refused(result, reply, log);
    }),
  });
  return [
    {
      method: "GET",
      path: "/api/sites/:siteId/pictures",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.sitePictures(context, request.params.siteId);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    changes("POST", "/api/sites/:siteId/picture-folders", ["name"], (context, params, body) =>
      service.saveMediaFolder(context, params.siteId, null, { name: body.name }),
    ),
    changes(
      "PUT",
      "/api/sites/:siteId/picture-folders/:folderId",
      ["name"],
      (context, params, body) =>
        service.saveMediaFolder(context, params.siteId, params.folderId, { name: body.name }),
    ),
    removes("/api/sites/:siteId/picture-folders/:folderId", (context, params) =>
      service.removeMediaFolder(context, params.siteId, params.folderId),
    ),
    changes(
      "PUT",
      "/api/sites/:siteId/media/:mediaId/folder",
      ["folderId"],
      (context, params, body) =>
        service.fileMediaPicture(context, params.siteId, params.mediaId, body.folderId),
    ),
    changes(
      "PUT",
      "/api/sites/:siteId/pictures/archive/:recordId",
      ["folderId"],
      (context, params, body) =>
        service.keepArchivePicture(context, params.siteId, params.recordId, body.folderId),
    ),
    removes("/api/sites/:siteId/pictures/archive/:recordId", (context, params) =>
      service.dropArchivePicture(context, params.siteId, params.recordId),
    ),
  ];
}
