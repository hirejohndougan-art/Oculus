/**
 * Saved reports over HTTP (T-143b, D-326):
 *
 * - `GET /api/reports/saved`: the organization's reports (S-489), the
 *   person's own and those shared with sites they see whole here, and whether
 *   they may keep one for the whole organization.
 * - `GET /api/reports/saved/:id`: one, with its definition, to run with
 *   `POST /api/reports/run`.
 * - `PUT /api/reports/saved/:id` `{ name, definition, shared, organization?,
 *   expectedVersion }`: a new report (the client makes the ID,
 *   `expectedVersion` 0) or the owner's next version; `organization: true` for
 *   the organization's own, by those who may change its definitions.
 * - `DELETE /api/reports/saved/:id?version=<n>`: the owner's own, or the organization's.
 *
 * The service checks everything; a report someone may not see is 404.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  queryNumber,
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

/** A report the person may not see answers as a missing one: 404. */
function missing(result: {
  readonly ok: false;
  readonly issues: readonly { code: string }[];
}): void {
  if (result.issues.some((i) => i.code === "unknown_report")) throw new Refusal(404, "not_found");
}

export function savedReportApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/reports/saved",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listSavedReports(context);
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/reports/saved/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readSavedReport(context, request.params.id ?? "");
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return { report: result.value };
      }),
    },
    {
      method: "PUT",
      path: "/api/reports/saved/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(
          body,
          ["name", "definition", "shared", "organization", "expectedVersion"],
          reply,
        );
        if (extra) return extra;
        const result = await service.saveReport(context, request.params.id ?? "", body);
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        if (result.value.version === 1) reply.status(201);
        return { report: result.value };
      }),
    },
    {
      method: "DELETE",
      path: "/api/reports/saved/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const version = queryNumber(request, "version", 2 ** 31 - 2);
        const result = await service.deleteReport(context, request.params.id ?? "", version);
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
