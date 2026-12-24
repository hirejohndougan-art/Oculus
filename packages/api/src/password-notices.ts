/**
 * The email to people whose password is stored the old way (S-139, D-870):
 * once each, that signing in once keeps it working. In the admin's process
 * and in each cron run, only with a real mail sender. A person is marked as
 * told before the email is handed over, and unmarked if the mailer refuses
 * it, so nobody is told twice and nobody is missed.
 *
 * Loaded with `import()` where the jobs start: one-request start-up never
 * loads it. The timer doesn't keep the process alive; failures are logged by
 * class only, never with an address.
 */
import type { Database } from "@oculus/db";
import {
  MAX_PASSWORD_NOTICES,
  claimPasswordNotices,
  returnPasswordNotice,
} from "@oculus/db/on-demand";
import type { OldPasswordMailInput } from "./mail-messages.js";
import { redactedError, type ApiLogRecord } from "./staff-api.js";

export interface PasswordNoticeOptions {
  readonly db: Database;
  readonly deliver: (message: OldPasswordMailInput) => Promise<void>;
  readonly log: (record: ApiLogRecord) => void;
  /** How many more emails the mailer takes now; the rest wait for a later look. */
  readonly room?: () => number;
}

function record(log: (r: ApiLogRecord) => void, r: ApiLogRecord): void {
  try {
    log(r);
  } catch {
    // Logging can't stop the job.
  }
}

/** One look: answers how many emails were handed over. */
export async function sendPasswordNotices(options: PasswordNoticeOptions): Promise<number> {
  const { db, deliver, log } = options;
  const people = await claimPasswordNotices(
    db,
    Math.min(MAX_PASSWORD_NOTICES, options.room?.() ?? MAX_PASSWORD_NOTICES),
  );
  let sent = 0;
  for (const person of people) {
    try {
      await deliver({ email: person.email });
      sent += 1;
    } catch (error) {
      record(log, {
        event: "service_error",
        operation: "passwordNotices",
        ...redactedError(error),
      });
      await returnPasswordNotice(db, person.userId);
    }
  }
  return sent;
}

export interface PasswordNoticeRunner {
  runNow(): Promise<void>;
  stop(): Promise<void>;
}

/** Looks every `intervalMs` (default a minute). */
export function startPasswordNotices(
  options: PasswordNoticeOptions & { readonly intervalMs?: number },
): PasswordNoticeRunner {
  let running: Promise<void> = Promise.resolve();
  let inFlight = 0;
  let stopped = false;
  const once = async (): Promise<void> => {
    try {
      const sent = await sendPasswordNotices(options);
      if (sent > 0) record(options.log, { event: "password_notices", code: String(sent) });
    } catch (error) {
      record(options.log, {
        event: "service_error",
        operation: "passwordNotices",
        ...redactedError(error),
      });
    }
  };
  const next = (): Promise<void> => {
    inFlight += 1;
    running = running.then(once).finally(() => {
      inFlight -= 1;
    });
    return running;
  };
  const timer = setInterval(() => {
    if (!stopped && inFlight === 0) void next();
  }, options.intervalMs ?? 60_000);
  timer.unref();
  return {
    runNow: () => next(),
    async stop() {
      stopped = true;
      clearInterval(timer);
      await running;
    },
  };
}
