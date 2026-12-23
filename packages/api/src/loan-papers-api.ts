/**
 * A loan's papers and reminders over HTTP (S-472, D-690), mounted by
 * `staffApiRoutes` with the same session, CSRF, origin and size rules as
 * every staff route (D-079) and loaded on first use (staff-api.ts
 * `LOAN_PAPER_ROUTES`). The service decides who may do what
 * (packages/service `loan-papers.ts`). STAFF ONLY.
 *
 * - `GET /api/loan-agreement-wordings`: `{ wordings, blanks, mayChange }`,
 *   one wording for loans out and one for loans in; version 0 is the starter.
 * - `PUT /api/loan-agreement-wordings/:direction` `{ body }` with
 *   `If-None-Match: *` the first time, then `If-Match: "v<version>"`.
 * - `GET /api/loans/:id/agreement`: that loan's agreement, filled in.
 * - `GET /api/loans/due?withinDays=N` (default 30): `{ loans, canRemind }`,
 *   agreed loans with something owed that end by then or have ended;
 *   `canRemind` is whether Oculus has mail set up.
 * - `POST /api/loan-reminders` `{ loanIds, note? }`: one email to each member
 *   of staff who may change the loans, `{ sent, reminded, skipped }`;
 *   without mail, `409 mail_not_set_up`.
 */
import { issue } from "@oculus/core";
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import { MAX_REMINDER_NOTE, type LoanReminderMailInput } from "./mail-messages.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  ifMatchVersion,
  objectBody,
  onlyKeys,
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
  /** Queues one reminder; absent when Oculus has no mail set up. */
  readonly remind?: ((message: LoanReminderMailInput) => Promise<void>) | undefined;
}

const tag = (version: number): string => `"v${String(version)}"`;

/** `If-None-Match: *` for the first save (version 0), else `If-Match`. */
function firstOrMatch(request: OculusRequest): number {
  const none = request.headers["if-none-match"];
  if (none === undefined) return ifMatchVersion(request);
  if (request.headers["if-match"] !== undefined || none !== "*") {
    throw new Refusal(400, "bad_if_match");
  }
  return 0;
}

export function loanPaperApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/loan-agreement-wordings",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.loanAgreementWordings(context);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/loan-agreement-wordings/:direction",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = firstOrMatch(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["body"], reply);
        if (extra) return extra;
        const result = await service.saveLoanAgreementWording(
          context,
          request.params.direction ?? "",
          body.body,
          { expectedVersion },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/loans/:id/agreement",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.loanAgreement(context, request.params.id ?? "");
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/loans/due",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const asked = request.query.withinDays ?? "30";
        if (typeof asked !== "string" || !/^\d{1,3}$/.test(asked)) {
          throw new Refusal(400, "invalid_query");
        }
        const result = await service.loansDue(context, Number(asked));
        return result.ok
          ? { loans: result.value, canRemind: shared.remind !== undefined }
          : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/loan-reminders",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["loanIds", "note"], reply);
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
        const plan = await service.loanReminderPlan(context, body.loanIds);
        if (!plan.ok) return refused(plan, reply, log);
        const skipped: { loanId: string; why: string }[] = plan.value.skipped.map((s) => ({
          loanId: s.loanId,
          why: s.why,
        }));
        const reminded = new Set<string>();
        let sent = 0;
        for (const r of plan.value.recipients) {
          try {
            await shared.remind({
              email: r.email,
              organizationName: plan.value.organizationName,
              loans: r.loans.map((l) => ({
                number: l.number,
                direction: l.direction,
                endOn: l.endOn,
                owed: l.owed,
              })),
              ...(typeof note === "string" && note.trim() !== "" ? { note } : {}),
            });
            sent += 1;
            for (const l of r.loans) reminded.add(l.loanId);
          } catch {
            // Refused by the outbox (full, or this person already had one this hour).
          }
        }
        for (const r of plan.value.recipients) {
          for (const l of r.loans) {
            if (!reminded.has(l.loanId) && !skipped.some((s) => s.loanId === l.loanId)) {
              skipped.push({ loanId: l.loanId, why: "not_sent" });
            }
          }
        }
        // Who sent which, to how many: never the note or the addresses.
        if (reminded.size > 0) {
          const recorded = await service.recordLoanReminders(context, [...reminded], sent);
          if (!recorded.ok) return refused(recorded, reply, log);
        }
        return { sent, reminded: reminded.size, skipped };
      }),
    },
  ];
}
