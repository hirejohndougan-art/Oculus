/**
 * Sending staff reminders of what is due (S-555, S-629): the body
 * `{ itemIds, note? }`, one email a person through the outbox's bulk lane,
 * and what was sent recorded: `{ sent, reminded, skipped }`. Without mail set
 * up, `409 mail_not_set_up`. The service's plan says who is told what.
 */
import { issue } from "@oculus/core";
import type { ServiceResult } from "@oculus/service";
import { Refusal } from "./errors.js";
import { MAX_REMINDER_NOTE, type CareReminderMailInput } from "./mail-messages.js";
import type { OculusReply, OculusRequest } from "./routes.js";
import { objectBody, onlyKeys, refused, type ApiLogRecord } from "./staff-api.js";

interface Plan {
  readonly organizationName: string;
  readonly recipients: readonly {
    readonly email: string;
    readonly lines: readonly {
      readonly itemId: string;
      readonly what: string;
      readonly target: string;
      readonly dueOn: string;
    }[];
  }[];
  readonly skipped: readonly { readonly itemId: string; readonly why: string }[];
}

export async function sendReminders(
  request: OculusRequest,
  reply: OculusReply,
  log: (record: ApiLogRecord) => void,
  how: {
    /** Queues one email; absent when Oculus has no mail set up. */
    readonly deliver: ((message: CareReminderMailInput) => Promise<void>) | undefined;
    readonly plan: (itemIds: unknown) => Promise<ServiceResult<Plan>>;
    readonly record: (itemIds: readonly string[], people: number) => Promise<ServiceResult<true>>;
  },
): Promise<unknown> {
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
  if (how.deliver === undefined) throw new Refusal(409, "mail_not_set_up");
  const plan = await how.plan(body.itemIds);
  if (!plan.ok) return refused(plan, reply, log);
  const skipped = plan.value.skipped.map((s) => ({ ...s }));
  const reminded = new Set<string>();
  let sent = 0;
  for (const r of plan.value.recipients) {
    try {
      await how.deliver({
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
    const recorded = await how.record([...reminded], sent);
    if (!recorded.ok) return refused(recorded, reply, log);
  }
  return { sent, reminded: reminded.size, skipped };
}
