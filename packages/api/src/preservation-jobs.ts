/**
 * The lines the host's cron needs, as this server would have them, and
 * whether each has run recently (S-597, D-784), for the preservation
 * settings page. On a server that stays up there are none: it runs the
 * background job itself. The paths are this server's, written from the home
 * folder (`~`) where they are in it; system managers only see them. Loaded
 * by that page's route only.
 */
import { homedir } from "node:os";
import { join } from "node:path";
import type { Database } from "@oculus/db";
import { cronEveryMinutes, cronOverdueSeconds } from "./host-check.js";
import { readGitUpdateStatus } from "./update-git-status.js";

type Env = Readonly<Record<string, string | undefined>>;

export type CronLineState = "ok" | "late" | "failed" | "never" | "unknown";

export interface CronLine {
  /** `jobs`: Oculus's background job. `updates`: updates from GitHub. */
  readonly id: "jobs" | "updates";
  readonly line: string;
  readonly everyMinutes: number;
  readonly state: CronLineState;
  /** When it last started, or null. */
  readonly lastAt: string | null;
}

export interface PreservationJobs {
  /** `cron`: the host's cron runs them. `running`: the server that stays up does. */
  readonly mode: "cron" | "running";
  readonly lines: readonly CronLine[];
}

const nonEmpty = (text: string | undefined): string | undefined =>
  text === undefined || text.trim() === "" ? undefined : text.trim();

/** A path for a cron line: from `~` when it is in the home folder, quoted when it needs it. */
export function cronPath(path: string, home: string): string {
  // cron reads "%" as a new line, whatever the quotes, so it is escaped too.
  const quoted = (text: string): string =>
    /^[A-Za-z0-9_@+=:,./-]+$/.test(text)
      ? text
      : `'${text.replace(/'/g, "'\\''")}'`.replace(/%/g, "\\%");
  const from = `${home.replace(/\/+$/, "")}/`;
  return from !== "/" && path.startsWith(from) && path.length > from.length
    ? `~/${quoted(path.slice(from.length))}`
    : quoted(path);
}

export interface JobsOptions {
  readonly db: Database;
  readonly env: Env;
  readonly oneRequest: boolean;
  readonly gitStatusFile?: string | undefined;
  /** Tests only. */
  readonly node?: string;
  readonly now?: () => number;
}

export async function preservationJobs(options: JobsOptions): Promise<PreservationJobs> {
  const { db, env } = options;
  if (!options.oneRequest) return { mode: "running", lines: [] };
  const home = nonEmpty(env.HOME) ?? homedir();
  // The folder that always names the running release (update.sh's own rule).
  const app = nonEmpty(env.OCULUS_APP_DIR) ?? join(home, "oculus-app");
  const node = options.node ?? process.execPath;
  const now = (options.now ?? Date.now)();
  const every = cronEveryMinutes(env);
  const [root, program] = [cronPath(app, home), cronPath(node, home)];
  const flags = "--v8-pool-size=1 --disable-wasm-trap-handler";
  const lines: CronLine[] = [];

  let state: CronLineState = "unknown";
  let lastAt: string | null = null;
  try {
    const { readCronRuns } = await import("@oculus/db");
    const runs = await readCronRuns(db);
    if (runs === undefined) state = "never";
    else {
      lastAt = new Date(now - runs.sinceStartSeconds * 1000).toISOString();
      state =
        runs.sinceStartSeconds > cronOverdueSeconds(env)
          ? "late"
          : runs.outcome === "failed"
            ? "failed"
            : "ok";
    }
  } catch {
    // Said as unknown.
  }
  lines.push({
    id: "jobs",
    line: `cd ${root} && UV_THREADPOOL_SIZE=1 ${program} ${flags} packages/api/dist/with-env.js ~/oculus.env -- ${program} ${flags} --wasm-max-mem-pages=16384 packages/api/dist/cgi-cron.js >> ~/oculus-cron.log 2>&1`,
    everyMinutes: every,
    state,
    lastAt,
  });

  if (options.gitStatusFile !== undefined) {
    const status = await readGitUpdateStatus(options.gitStatusFile, now);
    lines.push({
      id: "updates",
      line: `bash ${root}/deploy/siteground/update.sh --when-due`,
      everyMinutes: 5,
      state:
        status.state === "never_run"
          ? "never"
          : status.state === "unreadable"
            ? "unknown"
            : status.stale
              ? "late"
              : status.state === "failed"
                ? "failed"
                : "ok",
      lastAt: "checkedAt" in status ? new Date(Date.parse(status.checkedAt)).toISOString() : null,
    });
  }
  return { mode: "cron", lines };
}
