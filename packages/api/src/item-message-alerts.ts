/**
 * The email to a site's managers when messages from the public arrive
 * (T-196c3, D-474's T-196c3 bullet; storage: migration 0576, built as 0484). Every minute
 * in the admin's process (and in each cron run in one-request mode, as the
 * two-step alerts), only with a real mail sender: for each site whose
 * setting is on and that has messages since its last email, one email to
 * each of its site managers, at once when one of them is urgent, otherwise
 * at most once an hour (`ITEM_MESSAGE_DIGEST_EVERY_MS`), so a burst sends
 * one email. The site's mark is moved forward before anything is sent,
 * only from the value read (`claimItemMessageAlert`), so two processes
 * never send the same email and a failed send is not tried again: the
 * messages are on the screen anyway. The email holds no message text and
 * no sender's details (mail-messages.ts `renderItemMessages`).
 *
 * Loaded with `import()` where the jobs start: one-request start-up never
 * loads it. The timer doesn't keep the process alive; ticks never queue;
 * failures are logged by class only, never with an address.
 */
import type { Database } from "@oculus/db";
import { claimItemMessageAlert, dueItemMessageAlerts } from "@oculus/db/on-demand";
import type { ItemMessagesMailInput } from "./mail-messages.js";
import { redactedError, type ApiLogRecord } from "./staff-api.js";

/** At most one email in this long for a site, unless a message is urgent. */
export const ITEM_MESSAGE_DIGEST_EVERY_MS = 60 * 60 * 1000;

export interface ItemMessageAlertOptions {
  readonly db: Database;
  readonly deliver: (message: ItemMessagesMailInput) => Promise<void>;
  readonly log: (record: ApiLogRecord) => void;
  /** Default `ITEM_MESSAGE_DIGEST_EVERY_MS`. */
  readonly everyMs?: number;
  /** How many more emails the mailer takes now (its notice lane's room); a run hands over no more. */
  readonly room?: () => number;
}

function record(log: (r: ApiLogRecord) => void, r: ApiLogRecord): void {
  try {
    log(r);
  } catch {
    // Logging can't stop the job.
  }
}

/** One look: sends what is due; answers how many emails were handed over. */
export async function sendItemMessageAlerts(options: ItemMessageAlertOptions): Promise<number> {
  const due = await dueItemMessageAlerts(options.db, {
    everyMs: options.everyMs ?? ITEM_MESSAGE_DIGEST_EVERY_MS,
  });
  let sent = 0;
  for (const alert of due) {
    // A site whose emails wouldn't all fit waits for the next run, unclaimed.
    if (options.room !== undefined && options.room() < alert.recipients.length) break;
    const claimed = await options.db.transaction((tx) => claimItemMessageAlert(tx, alert));
    if (!claimed) continue;
    // A site with no manager to tell: the mark moves on, nothing is sent.
    for (const email of alert.recipients) {
      try {
        await options.deliver({
          email,
          siteName: alert.siteName,
          siteId: alert.siteId,
          kinds: alert.kinds,
          urgent: alert.urgent,
          items: alert.items,
          itemCount: alert.itemCount,
        });
        sent += 1;
      } catch (error) {
        record(options.log, {
          event: "service_error",
          operation: "itemMessageAlerts",
          ...redactedError(error),
        });
      }
    }
  }
  return sent;
}

export interface ItemMessageAlertRunner {
  /** Runs once now (after a run in progress). */
  runNow(): Promise<void>;
  /** Stops the timer and waits for a run in progress. */
  stop(): Promise<void>;
}

/** Runs `sendItemMessageAlerts` every `intervalMs` (default a minute). */
export function startItemMessageAlerts(
  options: ItemMessageAlertOptions & { readonly intervalMs?: number },
): ItemMessageAlertRunner {
  let running: Promise<void> = Promise.resolve();
  let inFlight = 0;
  let stopped = false;
  const once = async (): Promise<void> => {
    try {
      const sent = await sendItemMessageAlerts(options);
      if (sent > 0) record(options.log, { event: "item_message_alerts", code: String(sent) });
    } catch (error) {
      record(options.log, {
        event: "service_error",
        operation: "itemMessageAlerts",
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
