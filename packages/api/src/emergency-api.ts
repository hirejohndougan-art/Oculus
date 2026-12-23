/**
 * Emergency planning over HTTP (S-627, D-672; service: emergency.ts), mounted
 * by `staffApiRoutes` behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079), and loaded on first use
 * (staff-api.ts `EMERGENCY_ROUTES`). The service decides who may do what.
 *
 * - `GET /api/sites/:id/emergency-plan`: `{ plan, version, mayEdit,
 *   history, salvage, more }`; `PUT` with `{ plan, expectedVersion }` saves
 *   the next version (0 for the first).
 * - `GET /api/sites/:id/emergency-plan.pdf`: the plan and the salvage list by
 *   place, to print and keep for when there is no network.
 * - `GET /api/salvage-priority?recordId=` or `?locationId=`: `{ priority,
 *   note, mayEdit }`; `PUT` with `{ recordId | locationId, priority, note? }`
 *   sets it, or takes it away with `priority: null`.
 *
 * A missing, unseen or other organization's site, record or place is `404`.
 * STAFF ONLY. Every value in a reply is data.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import { fileReply } from "./file-replies.js";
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

/** The record or place asked for, for the service to check. */
function targetOf(from: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return {
    ...(from.recordId === undefined ? {} : { recordId: from.recordId }),
    ...(from.locationId === undefined ? {} : { locationId: from.locationId }),
  };
}

export function emergencyApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/sites/:id/emergency-plan",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.emergencyPlan(context, request.params.id ?? "");
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/emergency-plan",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["plan", "expectedVersion"], reply);
        if (extra) return extra;
        const plan = body.plan;
        if (typeof plan !== "object" || plan === null || Array.isArray(plan)) {
          throw new Refusal(400, "bad_body");
        }
        const result = await service.saveEmergencyPlan(
          context,
          request.params.id ?? "",
          plan,
          body.expectedVersion,
        );
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/emergency-plan.pdf",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.emergencyListPdf(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        return fileReply({
          body: result.value,
          size: result.value.byteLength,
          mediaType: "application/pdf",
          fileName: "emergency-plan-and-salvage-list.pdf",
          disposition: "attachment",
        });
      }),
    },
    {
      method: "GET",
      path: "/api/salvage-priority",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.salvagePriority(context, targetOf(request.query));
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/salvage-priority",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["recordId", "locationId", "priority", "note"], reply);
        if (extra) return extra;
        const result = await service.setSalvagePriority(context, targetOf(body), {
          priority: body.priority,
          ...(body.note === undefined ? {} : { note: body.note }),
        });
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
  ];
}
