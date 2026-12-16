/**
 * The NAGPRA switch and mark over HTTP (T-171b1, D-602; service: nagpra.ts),
 * mounted by `staffApiRoutes` behind the same session, CSRF, origin, size,
 * type and per-session rules as every staff route (D-079), and loaded on
 * first use (staff-api.ts `NAGPRA_ROUTES`). The service decides who may do
 * what.
 *
 * - `GET /api/nagpra/settings`: `{ enabled, canChange }`.
 * - `PUT` there `{ enabled }`: system managers.
 * - `GET /api/records/:id/nagpra`: `{ recordId, mark, canChange }`
 *   (`nagpra.view`).
 * - `PUT` there `{ mark: { category, note?, handling? } }` or
 *   `{ mark: null }` (`nagpra.edit`, the tools on).
 * - `GET /api/records/:id/nagpra/history`: `{ changes }`, newest first.
 *
 * STAFF ONLY. Every value in a reply is data.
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

export function nagpraApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const id = (request: OculusRequest) => request.params.id ?? "";
  return [
    {
      method: "GET",
      path: "/api/nagpra/settings",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.nagpraSettings(context);
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/nagpra/settings",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["enabled"], reply);
        if (extra) return extra;
        const result = await service.setNagpraSettings(context, { enabled: body.enabled });
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/nagpra",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.nagpraMark(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/records/:id/nagpra",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["mark"], reply);
        if (extra) return extra;
        const result = await service.setNagpraMark(context, id(request), { mark: body.mark });
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/nagpra/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.nagpraHistory(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        return { changes: result.value };
      }),
    },
  ];
}
