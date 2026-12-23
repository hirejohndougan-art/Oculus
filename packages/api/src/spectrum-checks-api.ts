/**
 * What is due a second look, and what objects are booked for, over HTTP
 * (S-634, D-694), mounted by `staffApiRoutes` with the same session, origin
 * and size rules as every staff route (D-079) and loaded on first use
 * (staff-api.ts `SPECTRUM_CHECK_ROUTES`). The service decides what each
 * person sees (packages/service `spectrum-checks.ts`). Both only read.
 * STAFF ONLY.
 *
 * - `GET /api/care-due?withinDays=N` (default 90): `{ today, treatments,
 *   valuations, more }`, treatments to look at again and objects to value
 *   again; `valuations` is null without Finances.
 * - `GET /api/bookings?recordIds=a,b&from=&to=&except=loan:<id>`: `{
 *   bookings }`, up to 100 records; `except` leaves out the booking being
 *   changed (`use`, `exhibition`, `loan` or `reading_room`).
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { refused, type ApiLogRecord, type Handler } from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

/** One query value, at most once. */
function one(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new Refusal(400, "invalid_query");
  return value;
}

export function spectrumCheckApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/care-due",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const days = one(request.query.withinDays) ?? "90";
        if (!/^\d{1,3}$/.test(days)) throw new Refusal(400, "invalid_query");
        const result = await service.careDue(context, Number(days));
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/bookings",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const q = request.query;
        const except = one(q.except);
        const parts = except === undefined ? undefined : /^([a-z_]{1,20}):(.{1,64})$/.exec(except);
        if (parts === null) throw new Refusal(400, "invalid_query");
        const result = await service.recordBookings(context, {
          recordIds: (one(q.recordIds) ?? "").split(",").filter((id) => id !== ""),
          from: one(q.from),
          to: one(q.to),
          ...(parts === undefined ? {} : { except: { kind: parts[1], id: parts[2] } }),
        });
        return result.ok ? { bookings: result.value } : refused(result, reply, log);
      }),
    },
  ];
}
