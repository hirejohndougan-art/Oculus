/**
 * Rights records over HTTP (S-629, D-710; service: rights-records.ts),
 * mounted by `staffApiRoutes` behind the same session, CSRF, origin, size,
 * type and per-session rules as every staff route (D-079), and loaded on
 * first use (staff-api.ts `RIGHTS_ROUTES`). The service decides who may do
 * what.
 *
 * - `GET /api/rights-records`, optionally `?siteId=`, `?recordId=` and
 *   `?due=true` (about to end, or past their last day): `{ rights, mayAdd }`,
 *   the soonest to end first.
 * - `POST /api/rights-records` `{ siteId, rights }`: records one. `201`.
 * - `GET /api/rights-records/:id`; `PUT` with `{ rights, expectedVersion }`.
 * - `POST /api/rights-reminders` `{ itemIds, note? }`: emails everyone who
 *   may edit the site each belongs to (send-reminders.ts).
 *
 * A missing, unseen or other organization's rights record is `404`. STAFF
 * ONLY. Every value in a reply is data.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { DateReminderMailInput } from "./mail-messages.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { sendReminders } from "./send-reminders.js";
import { objectBody, onlyKeys, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  /** Queues a reminder; absent when Oculus has no mail set up. */
  readonly remind?: ((message: DateReminderMailInput) => Promise<void>) | undefined;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

function missing(result: { readonly issues: readonly { readonly code: string }[] }): void {
  if (result.issues.some((i) => i.code === "unknown_rights")) throw new Refusal(404, "not_found");
}

function rightsBody(body: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const rights = body.rights;
  if (typeof rights !== "object" || rights === null || Array.isArray(rights)) {
    throw new Refusal(400, "bad_body");
  }
  return { ...rights };
}

export function rightsApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn, remind } = shared;
  return [
    {
      method: "GET",
      path: "/api/rights-records",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const { siteId, recordId, due } = request.query;
        if (due !== undefined && due !== "true") throw new Refusal(400, "invalid_query");
        const result = await service.listRightsRecords(context, {
          ...(siteId === undefined ? {} : { siteId }),
          ...(recordId === undefined ? {} : { recordId }),
          ...(due === undefined ? {} : { due: true }),
        });
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/rights-records",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["siteId", "rights"], reply);
        if (extra) return extra;
        const result = await service.addRightsRecord(context, body.siteId, rightsBody(body));
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/rights-records/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readRightsRecord(context, request.params.id ?? "");
        if (result.ok) return result.value;
        missing(result);
        return refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/rights-records/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["rights", "expectedVersion"], reply);
        if (extra) return extra;
        const result = await service.changeRightsRecord(
          context,
          request.params.id ?? "",
          rightsBody(body),
          body.expectedVersion,
        );
        if (result.ok) return result.value;
        missing(result);
        return refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/rights-reminders",
      handler: signedIn("write", true, (request, reply, { context }) =>
        sendReminders(request, reply, log, {
          deliver:
            remind === undefined ? undefined : (mail) => remind({ ...mail, about: "rights" }),
          plan: (ids) => service.rightsReminderPlan(context, ids),
          record: (ids, people) => service.recordRightsReminders(context, ids, people),
        }),
      ),
    },
  ];
}
