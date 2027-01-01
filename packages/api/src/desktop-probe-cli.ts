/**
 * `node packages/api/dist/desktop-probe-cli.js` (S-034e): asks whether
 * Oculus already runs on this computer, before `start-oculus.cmd` installs
 * or builds anything, so a double-click after a `git pull` never rebuilds
 * under a running Oculus. It never starts Oculus, never takes the
 * launcher's lock and never moves a stale one aside (the launcher does
 * that): it only reads the lock and asks the running server to prove it
 * holds the lock's token (desktop.ts, `probeLock`).
 *
 * Exit codes, read by start-oculus.cmd:
 * 0 Oculus runs: another window was opened on it (nothing else to do);
 * 1 Oculus runs with another database (a message to read);
 * 4 another start is still starting, or Oculus is busy (a message to read);
 * 5 Oculus doesn't run here: go on and install, build and start it.
 *
 * It is a separate file, not a flag of desktop-cli.js, because builds from
 * before S-034e ignore flags: asking an old build would have started it.
 */
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
import {
  chooseDatabaseUrl,
  databaseLabel,
  defaultOpenDefault,
  defaultOpenWindow,
  findAppBrowser,
  openOnRunning,
  opensIn,
  probeLock,
  readDesktopSettings,
  settingsFolder,
  windowProfileFolder,
  type Env,
  type WindowProcess,
} from "./desktop.js";
import { openInFront } from "./desktop-tray.js";

type Line = (line: string) => void;

/** The probe's exit code when no Oculus runs for this settings folder. */
export const NOT_RUNNING = 5;
/**
 * Its exit code when Oculus runs here with another database: a code of its
 * own, never 1, which is also what Node gives for a crash (a missing
 * module after an interrupted install). The launcher updates on any code it
 * doesn't know, so a probe that can't run never stops an update (S-034e
 * review).
 */
export const OTHER_DATABASE = 6;

export interface ProbeOptions {
  env: Env;
  platform?: NodeJS.Platform;
  home?: string;
  out: Line;
  err: Line;
  /** Starts the app window (default: the browser). */
  openWindow?: (command: string, args: readonly string[]) => WindowProcess;
  /** Opens a URL in the default browser when no app-window browser is found. */
  openDefault?: (url: string) => void;
  /** Finds the app-window browser (default: `findAppBrowser`). */
  findBrowser?: () => string | undefined;
  /** How long the running server has to answer (ms, default 5000). */
  timeoutMs?: number;
}

/** Asks whether Oculus runs here, opening a window on it if so; resolves with the exit code. */
export async function runDesktopProbe(options: ProbeOptions): Promise<number> {
  const platform = options.platform ?? process.platform;
  const env = options.env;
  let folder: string;
  try {
    folder = settingsFolder(platform, env, options.home ?? homedir());
  } catch {
    // The launcher says what's wrong with the settings; nothing runs without them.
    return NOT_RUNNING;
  }
  const state = await probeLock(folder, Date.now, options.timeoutMs ?? 5000);
  if (state.kind === "free") return NOT_RUNNING;
  if (state.kind === "starting") {
    options.out("Oculus is already starting. Its window opens when it's ready.");
    return 4;
  }
  if (state.kind === "busy") {
    options.out(
      "Oculus is already running but busy right now. Try again in a minute, or use its open window.",
    );
    return 4;
  }
  // The database this start would use, compared as the launcher does; when
  // the settings can't say (no desktop.json yet), the running one is used.
  let database: string | undefined;
  let browser = opensIn(env, {}) === "browser";
  try {
    const settings = readDesktopSettings(folder);
    browser = opensIn(env, settings) === "browser";
    database = databaseLabel(chooseDatabaseUrl(env, settings, folder));
  } catch {
    database = undefined;
  }
  if (database !== undefined && state.lock.database !== database) {
    options.err(
      `Oculus is already running with another database (${state.lock.database}). Stop it first.`,
    );
    return OTHER_DATABASE;
  }
  options.out(`Oculus is already running at ${state.lock.url}. Opening it.`);
  openOnRunning(
    state.lock.url,
    windowProfileFolder(platform, env, folder),
    browser ? () => undefined : (options.findBrowser ?? (() => findAppBrowser(platform, env))),
    options.openWindow ?? defaultOpenWindow,
    options.openDefault ??
      (browser
        ? (address) => {
            openInFront(address, defaultOpenDefault, platform);
          }
        : defaultOpenDefault),
  );
  return 0;
}

// Through a link too: Node gives this module its real path (S-1537).
if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  process.exitCode = await runDesktopProbe({
    env: process.env,
    out: (line) => {
      console.log(line);
    },
    err: (line) => {
      console.error(line);
    },
  });
}
