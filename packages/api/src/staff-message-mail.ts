/**
 * The emails that say someone wrote to you in Oculus (S-3300, D-1501), or that
 * there is news of a ticket (S-3310, D-1502), every
 * minute beside the other notices (admin-server.ts; in one-request mode, in
 * each cron run), only with a real mail sender. Someone who opens their
 * messages within five minutes gets none, and nobody gets two about the same
 * messages: what an email is about is marked as it is taken, so a failed one
 * isn't tried again (the number is on the icon anyway). It says who wrote and
 * how many, never a word of what they wrote. Failures are logged by class
 * only, never with an address.
 */
import type { Database } from "@oculus/db";
import { claimStaffMessageMail, claimTicketMail } from "@oculus/db/on-demand";
import type { StaffMessagesMailInput, StaffTicketsMailInput } from "./mail-messages.js";
import { redactedError, type ApiLogRecord } from "./staff-api.js";

/** How long a message waits to be opened before an email says it is there. */
export const STAFF_MESSAGE_WAIT_SECONDS = 5 * 60;

export interface StaffMessageMailOptions {
  readonly db: Database;
  readonly deliver: (message: StaffMessagesMailInput) => Promise<void>;
  /** The same for tickets (S-3310). */
  readonly deliverTickets?: (message: StaffTicketsMailInput) => Promise<void>;
  readonly log: (record: ApiLogRecord) => void;
  /** How many more emails the mailer takes now. */
  readonly room?: () => number;
  /** Default `STAFF_MESSAGE_WAIT_SECONDS`. */
  readonly waitSeconds?: number;
}

/** One look: hands over what is due; answers how many. */
export async function sendStaffMessageMail(options: StaffMessageMailOptions): Promise<number> {
  const limit = Math.min(100, options.room?.() ?? 100);
  if (limit < 1) return 0;
  const due = await options.db.transaction((tx) =>
    claimStaffMessageMail(tx, {
      waitSeconds: options.waitSeconds ?? STAFF_MESSAGE_WAIT_SECONDS,
      limit,
    }),
  );
  const { deliver, deliverTickets } = options;
  const tickets =
    deliverTickets === undefined
      ? []
      : await options.db.transaction((tx) =>
          claimTicketMail(tx, { waitSeconds: options.waitSeconds ?? STAFF_MESSAGE_WAIT_SECONDS }),
        );
  let sent = 0;
  for (const hand of [
    ...due.map((mail) => () => deliver(mail)),
    ...tickets.map((mail) => () => deliverTickets?.(mail)),
  ]) {
    try {
      await hand();
      sent += 1;
    } catch (error) {
      options.log({
        event: "service_error",
        operation: "staffMessageMail",
        ...redactedError(error),
      });
    }
  }
  return sent;
}

/** Runs it every `intervalMs` (default a minute), one at a time. */
export function startStaffMessageMail(
  options: StaffMessageMailOptions & { readonly intervalMs?: number },
): { stop(): Promise<void> } {
  let running: Promise<void> | undefined;
  const timer = setInterval(() => {
    running ??= sendStaffMessageMail(options)
      .then(
        () => undefined,
        (error: unknown) => {
          options.log({
            event: "service_error",
            operation: "staffMessageMail",
            ...redactedError(error),
          });
        },
      )
      .finally(() => {
        running = undefined;
      });
  }, options.intervalMs ?? 60_000);
  timer.unref();
  return {
    async stop() {
      clearInterval(timer);
      await running;
    },
  };
}
