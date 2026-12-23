/**
 * Recurring care over HTTP (S-555, D-670; service: care-tasks.ts), mounted by
 * `staffApiRoutes` behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079), and loaded on first use
 * (staff-api.ts `CARE_ROUTES`). The service decides who may do what.
 *
 * - `GET /api/care-tasks`, optionally `?siteId=`, `?recordId=`,
 *   `?locationId=` and `?due=true` (overdue or due within two weeks):
 *   `{ tasks, more, today, mayAdd }`, the soonest due first.
 * - `POST /api/care-tasks` `{ task }`: for a record (`recordId`), or for a
 *   storage place (`locationId`) looked after by a site (`siteId`). `201`.
 * - `GET /api/care-tasks/:id`: `{ task, done }`, every time it was done.
 * - `PUT /api/care-tasks/:id` `{ task, expectedVersion }`.
 * - `POST /api/care-tasks/:id/done` `{ done, expectedVersion }`: `done` is
 *   `{ doneOn, note?, condition? | treatment? }`; the next date is set.
 * - `GET /api/care-staff?siteId=`: `{ people }`, who a task can name.
 * - `GET /api/planned-checks` (S-632, D-671), optionally `?siteId=` and
 *   `?due=true`: `{ checks }`, planned condition checks not made yet.
 * - `GET /api/records/:id/care-needs`: `{ needs, version, checkState,
 *   mayEdit, history }`; `PUT` with `{ needs, expectedVersion }` saves the
 *   next version (0 for the first).
 * - `POST /api/care-reminders` `{ itemIds, note? }`: emails who the due
 *   tasks (or records whose planned check is due) name, or everyone who may do them, one email a person, through the
 *   outbox's bulk lane: `{ sent, reminded, skipped }`. Without mail set up,
 *   `409 mail_not_set_up`.
 *
 * A missing, unseen or other organization's task, record, place or site is
 * `404`. STAFF ONLY. Every value in a reply is data.
 */
import { issue } from "@oculus/core";
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import { MAX_REMINDER_NOTE, type CareReminderMailInput } from "./mail-messages.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { objectBody, onlyKeys, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  /** Queues a reminder of due care; absent when Oculus has no mail set up. */
  readonly remind?: ((message: CareReminderMailInput) => Promise<void>) | undefined;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

interface Failed {
  readonly ok: false;
  readonly issues: readonly { readonly code: string }[];
}

function missing(result: Failed): void {
  if (result.issues.some((i) => i.code === "unknown_care_task")) {
    throw new Refusal(404, "not_found");
  }
}

function part(body: Readonly<Record<string, unknown>>, key: string): Record<string, unknown> {
  const value = body[key];
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Refusal(400, "bad_body");
  }
  return value as Record<string, unknown>;
}

export function careApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/care-tasks",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const query: Record<string, unknown> = {};
        for (const key of ["siteId", "recordId", "locationId"]) {
          const value = request.query[key];
          if (value === undefined) continue;
          if (typeof value !== "string") throw new Refusal(400, "invalid_query");
          query[key] = value;
        }
        const due = request.query.due;
        if (due !== undefined) {
          if (due !== "true" && due !== "false") throw new Refusal(400, "invalid_query");
          query.due = due === "true";
        }
        const result = await service.listCareTasks(context, query);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/care-tasks",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["task"], reply);
        if (extra) return extra;
        const result = await service.addCareTask(context, { ...part(body, "task") });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/care-tasks/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readCareTask(context, request.params.id ?? "");
        if (result.ok) return result.value;
        missing(result);
        return refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/care-tasks/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["task", "expectedVersion"], reply);
        if (extra) return extra;
        const result = await service.changeCareTask(
          context,
          request.params.id ?? "",
          { ...part(body, "task") },
          body.expectedVersion,
        );
        if (result.ok) return result.value;
        missing(result);
        return refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/care-tasks/:id/done",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["done", "expectedVersion"], reply);
        if (extra) return extra;
        const result = await service.careTaskDone(
          context,
          request.params.id ?? "",
          { ...part(body, "done") },
          body.expectedVersion,
        );
        if (result.ok) return result.value;
        missing(result);
        return refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/care-staff",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.careStaff(context, request.query.siteId);
        return result.ok ? { people: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/planned-checks",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const { siteId, due } = request.query;
        if (due !== undefined && due !== "true" && due !== "false") {
          throw new Refusal(400, "invalid_query");
        }
        const result = await service.plannedChecks(context, {
          ...(siteId === undefined ? {} : { siteId }),
          due: due === "true",
        });
        return result.ok ? { checks: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/care-needs",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.careNeeds(context, request.params.id ?? "");
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/records/:id/care-needs",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["needs", "expectedVersion"], reply);
        if (extra) return extra;
        const result = await service.saveCareNeeds(
          context,
          request.params.id ?? "",
          { ...part(body, "needs") },
          body.expectedVersion,
        );
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/care-reminders",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["itemIds", "note"], reply);
        if (extra) return extra;
        const note = body.note;
        if (note !== undefined && (typeof note !== "string" || note.length > MAX_REMINDER_NOTE)) {
          reply.status(422);
          return {
            error: "invalid",
            issues: [
              issue(
                ["note"],
                "invalid_note",
                `The note is text of at most ${String(MAX_REMINDER_NOTE)} characters.`,
              ),
            ],
          };
        }
        if (shared.remind === undefined) throw new Refusal(409, "mail_not_set_up");
        const plan = await service.careReminderPlan(context, body.itemIds);
        if (!plan.ok) return refused(plan, reply, log);
        const skipped: { itemId: string; why: string }[] = plan.value.skipped.map((s) => ({
          ...s,
        }));
        const reminded = new Set<string>();
        let sent = 0;
        for (const r of plan.value.recipients) {
          try {
            await shared.remind({
              email: r.email,
              organizationName: plan.value.organizationName,
              lines: r.lines.map(({ what, target, dueOn }) => ({ what, target, dueOn })),
              ...(typeof note === "string" && note.trim() !== "" ? { note } : {}),
            });
            sent += 1;
            for (const line of r.lines) reminded.add(line.itemId);
          } catch {
            // Refused by the outbox (full, or this person already had one this hour).
          }
        }
        // What no one could be emailed about is reported, not recorded.
        for (const r of plan.value.recipients) {
          for (const { itemId } of r.lines) {
            if (!reminded.has(itemId) && !skipped.some((s) => s.itemId === itemId)) {
              skipped.push({ itemId, why: "not_sent" });
            }
          }
        }
        if (sent > 0) {
          const recorded = await service.recordCareReminders(context, [...reminded], sent);
          if (!recorded.ok) return refused(recorded, reply, log);
        }
        return { sent, reminded: reminded.size, skipped };
      }),
    },
  ];
}
