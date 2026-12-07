/**
 * Physical exhibitions over HTTP (T-154b, D-316), mounted by
 * `staffApiRoutes` behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079). The service decides who
 * may do what (exhibitions.ts there): an exhibition is read by people who
 * may view every record it names and changed by people who may edit them;
 * another organization's exhibition, one naming a record out of the
 * person's sight and a missing one all answer `404 not_found`.
 *
 * - `GET /api/exhibitions`: `{ exhibitions }`, each `{ exhibition, version,
 *   updatedAt, overlaps }`, newest first.
 * - `POST /api/exhibitions` `{ exhibition }`: a new one. `201`, `ETag:
 *   "v1"`, `Location`, and the exhibition as read.
 * - `GET /api/exhibitions/:id`: one, `ETag: "v<version>"`.
 * - `PUT /api/exhibitions/:id` `{ exhibition }` with `If-Match`: the whole
 *   exhibition again. A stale version is `412`.
 * - `GET /api/exhibitions/:id/history`: `{ versions }`, oldest first.
 * - `POST /api/exhibitions/:id/install` and `/close` with `If-Match`
 *   (T-154c): each object's move to the exhibition's place, or back to its
 *   normal location, and the new status: `{ view, moved, left }`, the
 *   exhibition's new `ETag`.
 * - `GET /api/records/:id/exhibitions`: `{ exhibitions }`, a record's
 *   exhibition history.
 *
 * Every value in a reply is data: nothing here is rendered as markup.
 */
import type { RecordService } from "@oculus/service";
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

export function exhibitionApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const idOf = (request: OculusRequest): string => request.params.id ?? "";
  return [
    {
      method: "GET",
      path: "/api/exhibitions",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listExhibitions(context);
        return result.ok ? { exhibitions: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/exhibitions",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["exhibition"], reply);
        if (extra) return extra;
        const result = await service.saveExhibition(context, null, body.exhibition, {
          expectedVersion: 0,
        });
        if (!result.ok) return refused(result, reply, log);
        reply
          .status(201)
          .header("etag", tag(result.value.version))
          .header("location", `/api/exhibitions/${result.value.exhibition.id}`);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/exhibitions/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readExhibition(context, idOf(request));
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/exhibitions/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["exhibition"], reply);
        if (extra) return extra;
        const result = await service.saveExhibition(context, idOf(request), body.exhibition, {
          expectedVersion,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/exhibitions/:id/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.exhibitionHistory(context, idOf(request));
        return result.ok ? { versions: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/exhibitions",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.recordExhibitions(context, idOf(request));
        return result.ok ? { exhibitions: result.value } : refused(result, reply, log);
      }),
    },
    ...(["install", "close"] as const).map((action): OculusRoute => ({
      method: "POST",
      path: `/api/exhibitions/:id/${action}`,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, [], reply);
        if (extra) return extra;
        const result =
          action === "install"
            ? await service.installExhibition(context, idOf(request), { expectedVersion })
            : await service.closeExhibition(context, idOf(request), { expectedVersion });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.view.version));
        return result.value;
      }),
    })),
  ];
}
