/**
 * Which of an organization's sites are in the install's portal (T-161,
 * D-489), over HTTP, loaded on first use. System managers only (the
 * service checks); a change needs a recent sign-in.
 *
 * - `GET /api/system/portal`: `{ sites }`, each `{ siteId, name, inPortal, joinedAt }`.
 * - `POST /api/system/portal/sites/:id` `{ inPortal, confirm }`: `{ sites }`.
 *   Putting a site in takes `confirm: true`; another organization's or a
 *   missing site: 404.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  recentSignIn,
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

export function portalApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/system/portal",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.portalChoices(context);
        return result.ok ? { sites: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/system/portal/sites/:id",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["inPortal", "confirm"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const result = await service.setPortalSite(context, request.params.id ?? "", body);
        if (!result.ok) {
          if (result.issues.some((i) => i.code === "unknown_site")) {
            throw new Refusal(404, "not_found");
          }
          return refused(result, reply, log);
        }
        return { sites: result.value };
      }),
    },
  ];
}
