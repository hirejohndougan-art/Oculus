/**
 * What the bell says about updates (T-202d, D-820), read from what the
 * server already keeps: a newer signed release (T-106c's notice, so one a
 * system manager hid stays hidden for them), a finished install (S-330),
 * and the update job on shared hosting (T-127), whose stopping is urgent and,
 * on one-request hosting, also sends its daily email from here.
 * The service asks this for system managers only.
 */
import type { NotificationFact, NotificationKind } from "@oculus/core/notifications";
import type { UpdateApiOptions } from "./update-api.js";
import { readGitUpdateStatus } from "./update-git-status.js";
import { stoppedJobReason } from "./update-job-notice.js";

export type NotificationUpdates = Pick<
  UpdateApiOptions,
  "manager" | "checker" | "gitStatusFile" | "emailJobStopped"
>;

export const UPDATE_KINDS: readonly NotificationKind[] = Object.freeze([
  "update_available",
  "update_installed",
  "update_failed",
  "update_job_stopped",
  "update_waiting",
]);

const LINK = "/settings/updates";
const idOf = (text: string): string => text.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 100) || "x";
const level = (iso: string): number => Math.max(0, Date.parse(iso) || 0);

export async function updateFacts(
  updates: NotificationUpdates,
  userId: string,
): Promise<readonly NotificationFact[]> {
  const facts: NotificationFact[] = [];
  const notice = await updates.checker?.notice(userId);
  if (notice != null) {
    facts.push({
      kind: "update_available",
      id: idOf(notice.version),
      level: level(notice.builtAt),
      at: notice.publishedAt ?? notice.builtAt,
      name: notice.version,
      link: LINK,
    });
  }
  const file = updates.gitStatusFile;
  // As the Updates tab: the job's file counts only where there is no manager.
  if (file === undefined || updates.manager !== undefined) return facts;
  const { installNotice } = await import("./update-versions.js");
  const install = await installNotice(file, userId);
  if (install !== null) {
    facts.push({
      kind: install.state === "updated" ? "update_installed" : "update_failed",
      id: idOf(install.commit),
      level: level(install.at),
      at: install.at,
      name: install.version ?? install.commit.slice(0, 8),
      link: LINK,
    });
  }
  const status = await readGitUpdateStatus(file);
  const reason = stoppedJobReason(status);
  if (reason !== null) {
    const last = "checkedAt" in status ? status.checkedAt : null;
    facts.push({
      kind: "update_job_stopped",
      id: "job",
      level: last === null ? 0 : level(last),
      at: last,
      detail: reason,
      link: LINK,
    });
    // The other system managers hear by email too, once a day (T-127), even
    // when cron has stopped altogether; email that can't go never costs the bell.
    await updates.emailJobStopped?.(file).catch(() => undefined);
  } else if (status.state === "held") {
    // How many things it brings, when that is known (S-3130).
    const { readUpdateVersions } = await import("./update-versions.js");
    const versions = await readUpdateVersions(file);
    const known = versions !== null && versions.latest.commit === status.latest ? versions : null;
    facts.push({
      kind: "update_waiting",
      id: idOf(status.latest),
      level: 0,
      at: null,
      count: known === null ? 0 : known.changes.length + known.more,
      link: LINK,
    });
  } else if (status.state === "failed" && install?.commit !== status.latest) {
    facts.push({
      kind: "update_failed",
      id: idOf(status.latest),
      level: 0,
      at: status.checkedAt,
      name: status.latest.slice(0, 8),
      link: LINK,
    });
  }
  return facts;
}
