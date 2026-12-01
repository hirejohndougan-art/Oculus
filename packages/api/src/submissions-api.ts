/**
 * A site's Public submissions over the staff API (T-088h3a, D-173): what
 * visitors sent through the forms on the site's pages, for the site's
 * managers and system managers (`site.settings` on that site; anyone else,
 * another organization's site, or a submission of another site answers 404
 * like a missing one). Visitors' personal data: staff-only, never public.
 *
 * - `GET /api/sites/:id/submissions[?status=new|read|archived][&before=<receivedAt>~<id>][&limit=1…100]`:
 *   `{ submissions, next }`, newest first; `next` (or null) is where the
 *   next page goes on from, passed back as `before`.
 * - `GET /api/sites/:id/submissions/:submissionId`: `{ submission }`.
 * - `PUT /api/sites/:id/submissions/:submissionId/status` `{ status }`:
 *   marks it new, read or archived (`{ submission }`).
 *
 * Each submission is `{ id, pageId, kind, answers, receivedAt, status,
 * statusChangedAt }`; `answers` is absent when the stored ones no longer
 * pass core's check. Every value is data, drawn as text by the admin.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  queryText,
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

/** `?before=<receivedAt>~<id>`: a page's place, as `next` gives it; checked by the service. */
export function submissionCursor(
  value: string | undefined,
): { readonly receivedAt: string; readonly id: string } | undefined {
  if (value === undefined) return undefined;
  const at = value.lastIndexOf("~");
  if (at < 1 || at === value.length - 1) throw new Refusal(400, "bad_query");
  return { receivedAt: value.slice(0, at), id: value.slice(at + 1) };
}

export function submissionsApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/sites/:id/submissions",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const status = queryText(request, "status");
        const before = submissionCursor(queryText(request, "before"));
        const limitText = queryText(request, "limit");
        let limit: number | undefined;
        if (limitText !== undefined) {
          if (!/^[1-9][0-9]{0,2}$/.test(limitText)) throw new Refusal(400, "bad_query");
          limit = Number(limitText);
        }
        const result = await service.listPublicSubmissions(context, request.params.id ?? "", {
          ...(status === undefined ? {} : { status }),
          ...(before === undefined ? {} : { before }),
          ...(limit === undefined ? {} : { limit }),
        });
        if (!result.ok) return refused(result, reply, log);
        const next = result.value.next;
        return {
          submissions: result.value.submissions,
          next: next === null ? null : `${next.receivedAt}~${next.id}`,
        };
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/submissions/:submissionId",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readPublicSubmission(
          context,
          request.params.id ?? "",
          request.params.submissionId ?? "",
        );
        return result.ok ? { submission: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/submissions/:submissionId/status",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["status"], reply);
        if (extra) return extra;
        const result = await service.markPublicSubmission(
          context,
          request.params.id ?? "",
          request.params.submissionId ?? "",
          body.status,
        );
        return result.ok ? { submission: result.value } : refused(result, reply, log);
      }),
    },
  ];
}
