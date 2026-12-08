/**
 * Collection assessments over HTTP (T-134, D-405; service: assessments.ts),
 * mounted by `staffApiRoutes` behind the same session, CSRF, origin, size,
 * type and per-session rules as every staff route (D-079), and loaded on
 * first use (staff-api.ts `ASSESSMENT_ROUTES`). The service decides who may
 * do what, and leaves a valuation out for people who may not edit the
 * target (Q-16).
 *
 * - `GET /api/records/:id/assessments` and
 *   `GET /api/storage/locations/:id/assessments`: `{ assessments }`, each
 *   `{ assessment, valuationHidden, recordedBy, recordedAt }`, the current
 *   one first.
 * - `POST` to either `{ assessment }`: adds one (the target comes from the
 *   address; a `recordId` or `containerId` in the body is refused). `201`.
 *   Assessments are never changed.
 * - `GET /api/assessments/report?condition=&priority=&processing=&format=`:
 *   the working site's current assessments with counts and totals, as JSON
 *   or (`format=csv`) a CSV download, valuations only for people who may
 *   edit the site's whole catalog.
 *
 * STAFF ONLY. Every value in a reply is data: nothing here is rendered as
 * markup.
 */
import { issue, reportCsvCell } from "@oculus/core";
import { assessmentReportCells, assessmentReportColumns } from "@oculus/core/assessments";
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

const TARGETS = [
  { path: "/api/records/:id/assessments", key: "recordId" },
  { path: "/api/storage/locations/:id/assessments", key: "containerId" },
] as const;

/** A missing, unseen or other organization's target answers 404. */
function missing(result: { readonly ok: false; readonly issues: readonly { code: string }[] }) {
  if (result.issues.some((i) => i.code === "unknown_target")) throw new Refusal(404, "not_found");
}

export function assessmentApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const routes: OculusRoute[] = [];
  for (const target of TARGETS) {
    routes.push(
      {
        method: "GET",
        path: target.path,
        handler: signedIn("read", false, async (request, reply, { context }) => {
          const result = await service.assessments(context, {
            [target.key]: request.params.id ?? "",
          });
          if (!result.ok) {
            missing(result);
            return refused(result, reply, log);
          }
          return { assessments: result.value };
        }),
      },
      {
        method: "POST",
        path: target.path,
        handler: signedIn("write", true, async (request, reply, { context }) => {
          const body = objectBody(request);
          const extra = onlyKeys(body, ["assessment"], reply);
          if (extra) return extra;
          const assessment = body.assessment;
          if (typeof assessment !== "object" || assessment === null || Array.isArray(assessment)) {
            throw new Refusal(400, "bad_body");
          }
          for (const key of ["recordId", "containerId"]) {
            if (Object.hasOwn(assessment, key)) {
              reply.status(422);
              return {
                error: "invalid",
                issues: [
                  issue(
                    ["assessment", key],
                    "unknown_property",
                    "What is assessed is the one in the address; leave it out of the assessment.",
                  ),
                ],
              };
            }
          }
          const result = await service.addAssessment(context, {
            ...(assessment as Record<string, unknown>),
            [target.key]: request.params.id ?? "",
          });
          if (!result.ok) {
            missing(result);
            return refused(result, reply, log);
          }
          reply.status(201);
          return result.value;
        }),
      },
    );
  }
  routes.push({
    method: "GET",
    path: "/api/assessments/report",
    handler: signedIn("read", false, async (request, reply, { context }) => {
      const q = request.query;
      const format = q.format;
      if (format !== undefined && format !== "csv" && format !== "json") {
        throw new Refusal(400, "invalid_format");
      }
      const filter: Record<string, unknown> = {};
      for (const key of ["condition", "priority", "processing"]) {
        const value = q[key];
        if (value === undefined) continue;
        if (typeof value !== "string") throw new Refusal(400, "invalid_filter");
        filter[key] = value;
      }
      const result = await service.assessmentReport(context, filter);
      if (!result.ok) return refused(result, reply, log);
      if (format === "csv") {
        const report = result.value;
        const lines = [
          assessmentReportColumns(report.withValuation)
            .map((c) => reportCsvCell(c))
            .join(","),
        ];
        for (const row of report.rows) {
          lines.push(
            assessmentReportCells(row, report.withValuation)
              .map((c) => reportCsvCell(c))
              .join(","),
          );
        }
        const bytes = new TextEncoder().encode(`${lines.join("\r\n")}\r\n`);
        return fileReply({
          body: bytes,
          size: bytes.byteLength,
          mediaType: "text/csv",
          fileName: "assessments.csv",
          disposition: "attachment",
        });
      }
      return result.value;
    }),
  });
  return routes;
}
