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
 * - `GET /api/records/:id/nagpra/handling` (T-171b3): `{ recordId,
 *   handling }` for anyone who may see the record (D-503).
 * - `GET /api/records/:id/nagpra/consents` (T-171b2, D-603): `{ recordId,
 *   marked, today, consents, canChange }` (`nagpra.view`).
 * - `POST` there `{ consent: { parties, givenOn, uses, conditions?,
 *   endsOn? } }` (`nagpra.edit`, the tools on, a marked record): `201`.
 * - `POST /api/records/:id/nagpra/consents/:consentId/withdraw` `{ reason }`.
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
      path: "/api/records/:id/nagpra/handling",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.nagpraHandling(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/nagpra/consents",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.nagpraConsents(context, id(request));
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/records/:id/nagpra/consents",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["consent"], reply);
        if (extra) return extra;
        const result = await service.recordNagpraConsent(context, id(request), {
          consent: body.consent,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/records/:id/nagpra/consents/:consentId/withdraw",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["reason"], reply);
        if (extra) return extra;
        const result = await service.withdrawNagpraConsent(
          context,
          id(request),
          request.params.consentId ?? "",
          { reason: body.reason },
        );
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
