/**
 * Conservation treatments over HTTP (T-170a, D-466; service: treatments.ts),
 * mounted by `staffApiRoutes` behind the same session, CSRF, origin, size,
 * type and per-session rules as every staff route (D-079), and loaded on
 * first use (staff-api.ts `TREATMENT_ROUTES`). The service decides who may
 * do what, and leaves the cost out for people without the Finances
 * permission (D-338).
 *
 * - `GET /api/records/:id/treatments`: `{ treatments }`, each `{ treatment,
 *   version, costHidden, savedBy, savedAt }`, the latest proposed first.
 * - `POST /api/records/:id/treatments` `{ treatment }`: proposes one (the
 *   record comes from the address; a `recordId` in the body is refused).
 *   `201`.
 * - `GET /api/treatments/:id`: one, as it now stands.
 * - `PUT /api/treatments/:id` `{ treatment, expectedVersion }`: saves the
 *   next version (approve, record the work, complete, cancel).
 * - `GET /api/treatments/:id/history`: `{ versions }`, oldest first.
 * - `GET /api/records/:id/valuations` (T-170b, D-467): `{ valuations }`,
 *   the current first, for people with Finances there (else `403`).
 * - `POST /api/records/:id/valuations` `{ valuation }`: adds one. `201`.
 * - `GET /api/insurance-policies` (T-170c1, D-468), optionally
 *   `?recordId=` (those naming it) or `?dueWithin=` (days, ending soon):
 *   `{ policies }`, each one the person holds Finances for.
 * - `POST /api/insurance-policies` `{ policy }`; `PUT
 *   /api/insurance-policies/:id` `{ policy, expectedVersion }`. A policy
 *   may name `loanIds` (T-170c2a, D-469); `?loanId=` lists those naming one.
 * - `GET /api/insurance-policies/:id/history` (T-170d3): `{ versions,
 *   hidden }`, oldest first, each version the person holds Finances for.
 * - `GET /api/value-at-risk?by=location|exhibition` (T-170c2a): the current
 *   valuations summed by storage place or by open exhibition, for the sites
 *   the person holds Finances for.
 * - `POST /api/policy-reminders` `{ policyIds, note? }` (T-170c2b, D-469):
 *   renewal reminders to the staff who may read each policy, one email per
 *   person listing their policies (insurer, number, end day), through the
 *   outbox's bulk lane; `{ sent, reminded, skipped }`. Without mail set up,
 *   `409 mail_not_set_up`. `GET /api/policy-reminders`: `{ batches }`.
 *
 * A missing, unseen or other organization's record or treatment is `404`.
 * STAFF ONLY. Every value in a reply is data: nothing here is rendered as
 * markup.
 */
import { issue } from "@oculus/core";
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import { MAX_REMINDER_NOTE, type PolicyReminderMailInput } from "./mail-messages.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { objectBody, onlyKeys, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  /** Queues a policy renewal reminder (T-170c2b); absent when Oculus has no mail set up. */
  readonly remind?: ((message: PolicyReminderMailInput) => Promise<void>) | undefined;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

/** A missing, unseen or other organization's record or treatment answers 404. */
function missing(result: { readonly ok: false; readonly issues: readonly { code: string }[] }) {
  if (
    result.issues.some(
      (i) =>
        i.code === "unknown_record" ||
        i.code === "unknown_treatment" ||
        i.code === "unknown_policy",
    )
  ) {
    throw new Refusal(404, "not_found");
  }
}

function treatmentOf(body: Record<string, unknown>): Record<string, unknown> {
  const treatment = body.treatment;
  if (typeof treatment !== "object" || treatment === null || Array.isArray(treatment)) {
    throw new Refusal(400, "bad_body");
  }
  return treatment as Record<string, unknown>;
}

export function treatmentApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/records/:id/treatments",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.treatments(context, request.params.id ?? "");
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return { treatments: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/records/:id/treatments",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["treatment"], reply);
        if (extra) return extra;
        const treatment = treatmentOf(body);
        if (Object.hasOwn(treatment, "recordId")) {
          reply.status(422);
          return {
            error: "invalid",
            issues: [
              issue(
                ["treatment", "recordId"],
                "unknown_property",
                "What is treated is the record in the address; leave it out of the treatment.",
              ),
            ],
          };
        }
        const result = await service.saveTreatment(
          context,
          null,
          { ...treatment, recordId: request.params.id ?? "" },
          { expectedVersion: 0 },
        );
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/treatments/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readTreatment(context, request.params.id ?? "");
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/treatments/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["treatment", "expectedVersion"], reply);
        if (extra) return extra;
        const result = await service.saveTreatment(
          context,
          request.params.id ?? "",
          treatmentOf(body),
          { expectedVersion: body.expectedVersion },
        );
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/valuations",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.valuations(context, request.params.id ?? "");
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return { valuations: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/records/:id/valuations",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["valuation"], reply);
        if (extra) return extra;
        const valuation = body.valuation;
        if (typeof valuation !== "object" || valuation === null || Array.isArray(valuation)) {
          throw new Refusal(400, "bad_body");
        }
        if (Object.hasOwn(valuation, "recordId")) {
          reply.status(422);
          return {
            error: "invalid",
            issues: [
              issue(
                ["valuation", "recordId"],
                "unknown_property",
                "What is valued is the record in the address; leave it out of the valuation.",
              ),
            ],
          };
        }
        const result = await service.addValuation(context, {
          ...(valuation as Record<string, unknown>),
          recordId: request.params.id ?? "",
        });
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/insurance-policies",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const q = request.query;
        const recordId = q.recordId;
        const loanId = q.loanId;
        const due = q.dueWithin;
        if (recordId !== undefined && typeof recordId !== "string") {
          throw new Refusal(400, "invalid_query");
        }
        if (loanId !== undefined && typeof loanId !== "string") {
          throw new Refusal(400, "invalid_query");
        }
        if (due !== undefined && (typeof due !== "string" || !/^[0-9]{1,3}$/.test(due))) {
          throw new Refusal(400, "invalid_query");
        }
        const result =
          due === undefined
            ? await service.listPolicies(
                context,
                recordId !== undefined && loanId !== undefined
                  ? { recordId, loanId }
                  : recordId !== undefined
                    ? { recordId }
                    : loanId !== undefined
                      ? { loanId }
                      : undefined,
              )
            : await service.policiesDue(context, Number(due));
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return { policies: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/insurance-policies",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["policy"], reply);
        if (extra) return extra;
        const result = await service.savePolicy(context, null, body.policy, {
          expectedVersion: 0,
        });
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/insurance-policies/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["policy", "expectedVersion"], reply);
        if (extra) return extra;
        const result = await service.savePolicy(context, request.params.id ?? "", body.policy, {
          expectedVersion: body.expectedVersion,
        });
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/insurance-policies/:id/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.policyHistory(context, request.params.id ?? "");
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/value-at-risk",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const by = request.query.by;
        if (typeof by !== "string") throw new Refusal(400, "invalid_query");
        const result = await service.valueAtRisk(context, by);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/policy-reminders",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.policyReminderBatches(context);
        return result.ok ? { batches: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/policy-reminders",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["policyIds", "note"], reply);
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
        const plan = await service.policyReminderPlan(context, body.policyIds);
        if (!plan.ok) return refused(plan, reply, log);
        const skipped: { policyId: string; why: string }[] = plan.value.skipped.map((s) => ({
          policyId: s.policyId,
          why: s.why,
        }));
        const reminded = new Set<string>();
        let sent = 0;
        for (const r of plan.value.recipients) {
          try {
            await shared.remind({
              email: r.email,
              organizationName: plan.value.organizationName,
              policies: r.policies.map((p) => ({
                insurer: p.insurer,
                policyNumber: p.policyNumber,
                endsOn: p.endsOn,
              })),
              ...(typeof note === "string" && note.trim() !== "" ? { note } : {}),
            });
            sent += 1;
            for (const p of r.policies) reminded.add(p.policyId);
          } catch {
            // Refused by the outbox (full, or this person already had one this hour).
          }
        }
        // A policy no one could be emailed about is reported, not recorded.
        for (const r of plan.value.recipients) {
          for (const p of r.policies) {
            if (!reminded.has(p.policyId) && !skipped.some((s) => s.policyId === p.policyId)) {
              skipped.push({ policyId: p.policyId, why: "not_sent" });
            }
          }
        }
        // Who sent which, to how many (D-469): never the note or the addresses.
        if (reminded.size > 0) {
          const recorded = await service.recordPolicyReminders(context, [...reminded], sent);
          if (!recorded.ok) return refused(recorded, reply, log);
        }
        return { sent, reminded: reminded.size, skipped };
      }),
    },
    {
      method: "GET",
      path: "/api/treatments/:id/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.treatmentHistory(context, request.params.id ?? "");
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return { versions: result.value };
      }),
    },
  ];
}
