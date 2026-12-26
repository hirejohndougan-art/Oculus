/**
 * Publishes what is due (T-207m, D-1081), in the background job only: each
 * date that has come, as whoever set it, with every check a publish by hand
 * has. One that is refused is marked with why, for the bell and its screen,
 * and isn't tried again. One that only met trouble of the server's own waits
 * for the next run, for up to an hour.
 */
import type { Database } from "@oculus/db";
import { duePublishDates, missPublishDate, type DuePublishDate } from "@oculus/db/on-demand";
import type { RecordService } from "@oculus/service";
import { redactedError, type ApiLogRecord } from "./staff-api.js";

/** The most published in one run; the rest wait for the next. */
const A_RUN = 20;
/** Refusals that say nothing of the draft: the database was busy or down. */
const PASSING = /^(?:retry|timeout|internal_error)$/;
const GONE =
  "The person who set the date can no longer publish this. Publish it, or set the date again.";
/** Refusals that say the person may not, or can't be asked, any more. */
const NOT_THEIRS = /^(?:not_permitted|unknown_(?:site|exhibit|organization|actor|user))$/;

export interface DuePass {
  readonly db: Database;
  readonly service: Pick<RecordService, "publishOnDate">;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly log: (record: ApiLogRecord) => void;
}

/** Publishes what is due; how many were. */
export async function publishWhatIsDue({ db, service, env, log }: DuePass): Promise<number> {
  let published = 0;
  // Twice at most: a date may wait no more because its draft was put in
  // another format meanwhile, and another row has it then.
  for (let round = 0, moved = true; moved && round < 2; round += 1) {
    moved = false;
    for (const date of await duePublishDates(db, A_RUN)) {
      const why = await publishOne(service, date, log);
      if (why === undefined) published += 1;
      else if (why !== "again" && !(await missPublishDate(db, date.id, why))) moved = true;
    }
  }
  if (published > 0) {
    // No request did this, so the web server's copies of the site are cleared here.
    const { clearCardCopiesFromEnv } = await import("./static-cache.js");
    clearCardCopiesFromEnv(env);
  }
  return published;
}

/** Undefined once published; `again` to try at the next run; else why it wasn't. */
async function publishOne(
  service: DuePass["service"],
  date: DuePublishDate,
  log: DuePass["log"],
): Promise<string | undefined> {
  try {
    const done = await service.publishOnDate(date);
    if (done.ok) return undefined;
    const codes = done.issues.map((i) => i.code);
    // Someone published it, or took the date away, as this began.
    if (codes.includes("date_gone")) return "again";
    if (codes.some((code) => PASSING.test(code)) && !date.late) return "again";
    if (codes.some((code) => NOT_THEIRS.test(code))) {
      return GONE;
    }
    if (codes.includes("version_conflict")) {
      return "It was changed after the date was set, so it wasn't published unseen. Look at it, then publish it or set the date again.";
    }
    return [...new Set(done.issues.map((i) => i.message))].join(" ");
  } catch (error) {
    log({ event: "service_error", operation: "publishOnDate", ...redactedError(error) });
    return date.late ? "Something went wrong on the server. Publish it by hand." : "again";
  }
}
