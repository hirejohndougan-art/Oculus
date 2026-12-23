/**
 * Documentation plans, collections reviews and audits over HTTP (S-633,
 * D-680; service: documentation.ts), mounted by `staffApiRoutes` behind the
 * same session, CSRF, origin, size, type and per-session rules as every
 * staff route (D-079), and loaded on first use (staff-api.ts
 * `DOCUMENTATION_ROUTES`). The service decides who may do what.
 *
 * Plans: `GET /api/documentation-plans?siteId=` gives `{ plans, backlog,
 * today, mayEdit }`; `POST` there `{ siteId, plan }`; `PUT .../:id`
 * `{ plan, expectedVersion }`; `POST .../:id/projects` `{ project }` and
 * `PUT /api/documentation-projects/:id` `{ project, expectedVersion }`, each
 * answering the plan; `GET /api/documentation-staff?siteId=` the people a
 * project can name.
 *
 * Reviews: `GET /api/collection-reviews?siteId=`; `POST` `{ siteId, review }`;
 * `GET .../:id`; `PUT .../:id` `{ review, expectedVersion, finish? }`;
 * `POST .../:id/results` `{ result }`.
 *
 * Audits: `GET /api/collection-audits?siteId=`; `POST` `{ siteId, audit }`;
 * `GET .../:id`; `POST .../:id/records/:recordId/check` `{ outcome, finding? }`;
 * `POST .../:id/records/:recordId/fix` `{ fixedOn, fix? }`;
 * `POST .../:id/finish` `{ findings?, expectedVersion }`.
 *
 * A missing, unseen or other organization's site, plan, review or audit is
 * `404`. STAFF ONLY. Every value in a reply is data.
 */
import type { RecordService, ServiceResult } from "@oculus/service";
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

type Call = (
  context: unknown,
  id: string,
  body: Readonly<Record<string, unknown>>,
  recordId: string,
) => Promise<ServiceResult<unknown>>;

export function documentationApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;

  function answer(result: ServiceResult<unknown>, reply: OculusReply, status = 200): unknown {
    if (result.ok) {
      if (status !== 200) reply.status(status);
      return result.value;
    }
    if (result.issues.some((i) => i.code === "unknown_documentation")) {
      throw new Refusal(404, "not_found");
    }
    return refused(result, reply, log);
  }

  const read = (
    path: string,
    call: (context: unknown, id: unknown) => Promise<ServiceResult<unknown>>,
  ) =>
    ({
      method: "GET",
      path,
      handler: signedIn("read", false, async (request, reply, { context }) =>
        answer(
          await call(context, path.includes(":id") ? request.params.id : request.query.siteId),
          reply,
        ),
      ),
    }) satisfies OculusRoute;

  const write = (
    method: "POST" | "PUT",
    path: string,
    keys: readonly string[],
    call: Call,
    status = 200,
  ) =>
    ({
      method,
      path,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, keys, reply);
        if (extra) return extra;
        const { id = "", recordId = "" } = request.params;
        return answer(await call(context, id, body, recordId), reply, status);
      }),
    }) satisfies OculusRoute;

  return [
    read("/api/documentation-plans", (c, siteId) => service.documentationPlans(c, siteId)),
    write(
      "POST",
      "/api/documentation-plans",
      ["siteId", "plan"],
      (c, _, body) => service.saveDocumentationPlan(c, null, body.plan, { siteId: body.siteId }),
      201,
    ),
    write("PUT", "/api/documentation-plans/:id", ["plan", "expectedVersion"], (c, id, body) =>
      service.saveDocumentationPlan(c, id, body.plan, { expectedVersion: body.expectedVersion }),
    ),
    write(
      "POST",
      "/api/documentation-plans/:id/projects",
      ["project"],
      (c, id, body) => service.saveDocumentationProject(c, null, body.project, { planId: id }),
      201,
    ),
    write("PUT", "/api/documentation-projects/:id", ["project", "expectedVersion"], (c, id, body) =>
      service.saveDocumentationProject(c, id, body.project, {
        expectedVersion: body.expectedVersion,
      }),
    ),
    {
      method: "GET",
      path: "/api/documentation-staff",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.documentationStaff(context, request.query.siteId);
        return result.ok ? { people: result.value } : refused(result, reply, log);
      }),
    },
    read("/api/collection-reviews", (c, siteId) => service.collectionReviews(c, siteId)),
    write(
      "POST",
      "/api/collection-reviews",
      ["siteId", "review"],
      (c, _, body) => service.saveCollectionReview(c, null, body.review, { siteId: body.siteId }),
      201,
    ),
    read("/api/collection-reviews/:id", (c, id) => service.readCollectionReview(c, id)),
    write(
      "PUT",
      "/api/collection-reviews/:id",
      ["review", "expectedVersion", "finish"],
      (c, id, body) =>
        service.saveCollectionReview(c, id, body.review, {
          expectedVersion: body.expectedVersion,
          finish: body.finish,
        }),
    ),
    write(
      "POST",
      "/api/collection-reviews/:id/results",
      ["result"],
      (c, id, body) => service.addReviewResult(c, id, body.result),
      201,
    ),
    read("/api/collection-audits", (c, siteId) => service.collectionAudits(c, siteId)),
    write(
      "POST",
      "/api/collection-audits",
      ["siteId", "audit"],
      (c, _, body) => service.startCollectionAudit(c, body.siteId, body.audit),
      201,
    ),
    read("/api/collection-audits/:id", (c, id) => service.readCollectionAudit(c, id)),
    write(
      "POST",
      "/api/collection-audits/:id/records/:recordId/check",
      ["outcome", "finding"],
      (c, id, body, recordId) => service.checkAuditRecord(c, id, recordId, { ...body }),
    ),
    write(
      "POST",
      "/api/collection-audits/:id/records/:recordId/fix",
      ["fixedOn", "fix"],
      (c, id, body, recordId) => service.fixAuditRecord(c, id, recordId, { ...body }),
    ),
    write(
      "POST",
      "/api/collection-audits/:id/finish",
      ["findings", "expectedVersion"],
      (c, id, body) => service.finishCollectionAudit(c, id, { ...body }),
    ),
  ];
}
