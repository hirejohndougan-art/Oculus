/**
 * "Update now" started at once (T-125b, D-435). "Check for updates now"
 * (T-129) and "Update now" (S-330) leave a request the update job takes at
 * its next cron run, within 5 minutes. Where the host lets the web process
 * start a child process, the request also starts the job at once:
 * `deploy/siteground/update.sh --when-due`, detached, in its own session,
 * with nothing inherited (no pipes for index.php to wait on, and none of
 * the web process's settings: the job reads its own, as under cron), and
 * never waited for. The request stays written either way, so where the
 * host refuses the child, or stops it, cron takes it as before.
 *
 * A job stopped partway (the host ended it with the request that started
 * it) leaves its progress quiet and the site on its version: the tab says
 * so (`stopped`), and the next run takes over its lock at once (update.sh
 * names the run holding the lock).
 */
import { spawn } from "node:child_process";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { RUNNING_ROOT } from "./always-on-settings.js";

/** Turns starting at once off (`off`); cron then takes every request. */
export const UPDATE_START_NOW_ENV = "OCULUS_UPDATE_START_NOW";

/** The update script in the running copy. */
export function updateScriptPath(root: string = RUNNING_ROOT): string {
  return join(root, "deploy", "siteground", "update.sh");
}

export interface StartUpdateJobOptions {
  /** The script (default: the running copy's `deploy/siteground/update.sh`). */
  readonly script?: string;
  /** The shell (default `bash`, found on the PATH as cron finds it). */
  readonly shell?: string;
  /** Tests only: the environment's PATH and HOME (default this process's). */
  readonly path?: string;
  readonly home?: string;
}

/**
 * Starts the update job now, after the request was written. `true` once
 * the job's process started (it may still find nothing to do, or be
 * stopped by the host); `false` when it couldn't start (the request then
 * waits for cron). Never throws.
 */
export async function startUpdateJobNow(
  statusFile: string,
  options: StartUpdateJobOptions = {},
): Promise<boolean> {
  const script = options.script ?? updateScriptPath();
  try {
    // A plain file of ours, never a link someone could point elsewhere.
    const info = await lstat(script);
    if (!info.isFile()) return false;
  } catch {
    return false;
  }
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(options.shell ?? "bash", [script, "--when-due"], {
      detached: true,
      stdio: "ignore",
      // What cron gives it, and where the server reads the job's status.
      env: {
        PATH: options.path ?? process.env.PATH ?? "/usr/bin:/bin",
        HOME: options.home ?? process.env.HOME ?? "/",
        OCULUS_GIT_UPDATES_STATUS: statusFile,
      },
    });
  } catch {
    return false;
  }
  const started = await new Promise<boolean>((resolve) => {
    child.once("spawn", () => {
      resolve(true);
    });
    child.once("error", () => {
      resolve(false);
    });
  });
  if (started) child.unref();
  return started;
}
