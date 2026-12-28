/**
 * Exhibits whose last day on view is over go to Past exhibits, and those
 * thirty days in the Trash are erased (S-2940, D-1410): in the background
 * job only, with the publishing of what is due (publish-dates.ts). The
 * service has the rules; here the web server's copies of the pages go too.
 */
import type { Database } from "@oculus/db";
import type { ApiLogRecord } from "./staff-api.js";

export interface ExhibitDatesPass {
  readonly db: Database;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly log: (record: ApiLogRecord) => void;
}

/** How many left the site, and how many were erased. */
export async function moveEndedExhibits({
  db,
  env,
  log,
}: ExhibitDatesPass): Promise<{ readonly closed: number; readonly erased: number }> {
  const { keepExhibitDates } = await import("@oculus/service/exhibit-dates");
  const { closed, erased, refused } = await keepExhibitDates(db);
  if (closed > 0) {
    // No request did this, so the copies are cleared here.
    const { clearCardCopiesFromEnv } = await import("./static-cache.js");
    clearCardCopiesFromEnv(env);
  }
  for (const { codes } of refused) {
    // Left as it is, and looked at again next time. Codes only: no name goes in a log.
    log({ event: "exhibit_kept", operation: "exhibitDates", code: codes.join(" ") });
  }
  return { closed, erased };
}
