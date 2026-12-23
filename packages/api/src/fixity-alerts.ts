/**
 * The email to system managers when a fixity check finds a file changed,
 * missing or unreadable (S-596, D-783): once for each failure, everything
 * found since the last look in one email per organization, naming at most 20
 * files. Every minute in the admin's process (and in each cron run, which is
 * where the checks are made on shared hosting), only with a real mail
 * sender. The failures are marked as told before anything is handed over,
 * so no failure is told twice and a send that fails is not tried again: the
 * banner over every admin screen says so until somebody has looked.
 *
 * Loaded with `import()` where the jobs start: one-request start-up never
 * loads it. The timer doesn't keep the process alive; failures are logged by
 * class only, never with an address or a name.
 */
import type { Database } from "@oculus/db";
import { claimFixityAlert, fixityAlertsWaiting } from "@oculus/db/on-demand";
import type { FixityFailedMailInput } from "./mail-messages.js";
import { redactedError, type ApiLogRecord } from "./staff-api.js";

export interface FixityAlertOptions {
  readonly db: Database;
  /** The active system managers' addresses. */
  readonly recipients: () => Promise<readonly string[]>;
  readonly deliver: (message: FixityFailedMailInput) => Promise<void>;
  readonly log: (record: ApiLogRecord) => void;
  /** How many more emails the mailer takes now; a look that wouldn't fit waits. */
  readonly room?: () => number;
}

function record(log: (r: ApiLogRecord) => void, r: ApiLogRecord): void {
  try {
    log(r);
  } catch {
    // Logging can't stop the job.
  }
}

/** One look: tells what is new; answers how many emails were handed over. */
export async function sendFixityAlerts(options: FixityAlertOptions): Promise<number> {
  let sent = 0;
  while (await fixityAlertsWaiting(options.db)) {
    const emails = await options.recipients();
    // Nobody to tell, or no room now: nothing is marked, so it is told later.
    if (emails.length === 0) return sent;
    if (options.room !== undefined && options.room() < emails.length) return sent;
    const alert = await claimFixityAlert(options.db);
    if (alert === undefined) return sent;
    for (const email of emails) {
      try {
        await options.deliver({
          email,
          organizationName: alert.organizationName,
          count: alert.count,
          files: alert.lines,
        });
        sent += 1;
      } catch (error) {
        record(options.log, {
          event: "service_error",
          operation: "fixityAlerts",
          ...redactedError(error),
        });
      }
    }
  }
  return sent;
}

export interface FixityAlertRunner {
  runNow(): Promise<void>;
  stop(): Promise<void>;
}

/** Looks every `intervalMs` (default a minute). */
export function startFixityAlerts(
  options: FixityAlertOptions & { readonly intervalMs?: number },
): FixityAlertRunner {
  let running: Promise<void> = Promise.resolve();
  let inFlight = 0;
  let stopped = false;
  const once = async (): Promise<void> => {
    try {
      const sent = await sendFixityAlerts(options);
      if (sent > 0) record(options.log, { event: "fixity_alerts", code: String(sent) });
    } catch (error) {
      record(options.log, {
        event: "service_error",
        operation: "fixityAlerts",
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
