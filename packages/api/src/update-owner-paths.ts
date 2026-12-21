/**
 * The handoff's paths and the checks both sides share (S-621): kept apart
 * from update-owner-handoff.ts, which is also the update job's command. When
 * the command awaited its run at the top level, a module it loads on demand
 * (update-owner-saved.ts) that imported these from the command itself waited
 * for the command's own top-level await to finish, which waited for that
 * import: neither settled, nothing keeps Node alive, and `receive` exits at
 * once with "unsettled top-level await" (the live install, 2026-12-16).
 * Nothing loaded on demand by the command may import the command.
 */
import { dirname, join } from "node:path";

/** The request, beside the status file. */
export const DB_REQUEST_FILE = "oculus-update-db-request";
/** What the run that installs it is doing, beside the status file. */
export const DB_PROGRESS_FILE = "oculus-update-db-progress.json";
/** The private folder holding the socket, beside the status file. */
export const HANDOFF_DIR = ".oculus-update-handoff";

/** PostgreSQL role names the tab accepts for the owner. */
export const OWNER_ROLE = /^[A-Za-z_][A-Za-z0-9_.-]{0,62}$/;
export const MAX_PASSWORD_LENGTH = 1024;

export interface HandoffPaths {
  readonly request: string;
  readonly progress: string;
  readonly dir: string;
  readonly socket: string;
}

/** Where everything is, beside `OCULUS_GIT_UPDATES_STATUS`. */
export function handoffPaths(statusFile: string): HandoffPaths {
  const base = dirname(statusFile);
  const dir = join(base, HANDOFF_DIR);
  return {
    request: join(base, DB_REQUEST_FILE),
    progress: join(base, DB_PROGRESS_FILE),
    dir,
    socket: join(dir, "socket"),
  };
}

/** Whether a password the tab accepts (no NUL; at most `MAX_PASSWORD_LENGTH`). */
export function passwordAcceptable(password: unknown): password is string {
  return (
    typeof password === "string" &&
    password.length > 0 &&
    password.length <= MAX_PASSWORD_LENGTH &&
    !password.includes("\0")
  );
}
