/**
 * A site's partner collections over HTTP (T-216, D-1470; service:
 * partner-collections.ts), for its managers, behind the same session, CSRF,
 * origin, size and rate rules as every staff route. Loaded on first use
 * (staff-api.ts `PARTNER_ROUTES`). Every reply is the whole list, `{ partners,
 * history }`; everything in it is data, never markup.
 *
 * - `GET /api/sites/:siteId/partners`
 * - `POST /api/sites/:siteId/partners` `{ partner }`: adds one, off.
 * - `PUT …/partners/:partnerId` `{ partner, expectedVersion }`
 * - `POST …/partners/:partnerId/turn` `{ on }`: `422 permission_needed`
 *   without a written permission on file.
 * - `POST …/partners/:partnerId/collect`: at the next background run.
 * - `DELETE …/partners/:partnerId`: with everything collected from it.
 */
import type { PartnersView, RecordService, ServiceResult } from "@oculus/service";
import { Refusal } from "./errors.js";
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

const LIST = "/api/sites/:siteId/partners";
const ONE = `${LIST}/:partnerId`;

export function partnerApiRoutes({ service, log, signedIn }: Shared): OculusRoute[] {
  const answered = (result: ServiceResult<PartnersView>, reply: OculusReply): unknown => {
    if (result.ok) return result.value;
    if (result.issues.some((i) => i.code === "unknown_site" || i.code === "unknown_partner")) {
      throw new Refusal(404, "not_found");
    }
    return refused(result, reply, log);
  };
  const ids = (request: OculusRequest): [string, string] => [
    request.params.siteId ?? "",
    request.params.partnerId ?? "",
  ];
  return [
    {
      method: "GET",
      path: LIST,
      handler: signedIn("read", false, async (request, reply, { context }) =>
        answered(await service.sitePartners(context, ids(request)[0]), reply),
      ),
    },
    {
      method: "POST",
      path: LIST,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["partner"], reply);
        if (extra !== undefined) return extra;
        return answered(await service.addPartner(context, ids(request)[0], body.partner), reply);
      }),
    },
    {
      method: "PUT",
      path: ONE,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["partner", "expectedVersion"], reply);
        if (extra !== undefined) return extra;
        const { partner, expectedVersion } = body;
        return answered(
          await service.changePartner(context, ...ids(request), partner, { expectedVersion }),
          reply,
        );
      }),
    },
    {
      method: "POST",
      path: `${ONE}/turn`,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["on"], reply);
        if (extra !== undefined) return extra;
        return answered(await service.turnPartner(context, ...ids(request), body.on), reply);
      }),
    },
    {
      method: "POST",
      path: `${ONE}/collect`,
      handler: signedIn("write", true, async (request, reply, { context }) =>
        answered(await service.collectPartner(context, ...ids(request)), reply),
      ),
    },
    {
      method: "DELETE",
      path: ONE,
      handler: signedIn("write", true, async (request, reply, { context }) =>
        answered(await service.removePartner(context, ...ids(request)), reply),
      ),
    },
  ];
}
