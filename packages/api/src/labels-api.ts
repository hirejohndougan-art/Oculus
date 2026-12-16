/**
 * TK and BC Labels and Notices on records over HTTP (T-173d; service:
 * cultural-labels.ts, T-173a), mounted by `staffApiRoutes` behind the same
 * session, CSRF, origin, size, type and per-session rules as every staff
 * route (D-079), and loaded on first use (staff-api.ts `LABEL_ROUTES`). The
 * service decides who may do what.
 *
 * - `GET /api/records/:id/cultural-labels`: the record's Labels and Notices
 *   in order, with their names, when they were last set, and `canChange`.
 * - `PUT` there `{ labels: [{ code, community?, text?, language?,
 *   projectId? }] }`: the whole list replaced (an empty list takes them all
 *   off). The same reply.
 * - `GET /api/records/:id/cultural-labels/history`: `{ changes }`, newest
 *   first, each with the list it made (those who may change them).
 *
 * STAFF ONLY. Every value in a reply is data: nothing here is rendered as
 * markup.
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

export function labelApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const id = (request: OculusRequest) => request.params.id ?? "";
  return [
    {
      method: "GET",
      path: "/api/records/:id/cultural-labels",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.recordLabels(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/records/:id/cultural-labels",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["labels"], reply);
        if (extra) return extra;
        const result = await service.setRecordLabels(context, id(request), {
          labels: body.labels,
        });
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/cultural-labels/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.recordLabelHistory(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        return { changes: result.value };
      }),
    },
  ];
}
