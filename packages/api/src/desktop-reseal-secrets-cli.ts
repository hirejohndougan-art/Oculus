/**
 * `npm run desktop:reseal-secrets` (S-119; on Windows
 * `node packages\api\dist\desktop-reseal-secrets-cli.js`): the desktop's
 * way to finish changing the secret key.
 *
 * To change the key on this computer: keep the old key's text, put the new
 * key in the key file (or `OCULUS_SECRET_KEY`), and start Oculus with the
 * old one in `OCULUS_SECRET_KEY_PREVIOUS`. Then run this in a window with the
 * same settings. It seals every two-step sign-in secret again under the new
 * key (`runReseal`, packages/db's reseal-secrets-cli.ts) and says when the
 * old key may be removed from `OCULUS_SECRET_KEY_PREVIOUS`.
 *
 * Like the launcher, it refuses a settings folder others could change
 * (S-034c) and a key file others can read, uses only the database
 * `desktop.json` names (the app's address, else the owner's), never one
 * from the environment, and never makes a key: a missing key file is an
 * error. Nothing it prints holds a key or a database address.
 *
 * Exit codes: 0 done, 1 not finished or failed, 2 usage.
 */
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { runReseal, SECRET_KEY_VARIABLE, type Database } from "@oculus/db";
import {
  checkSettingsFolder,
  DesktopError,
  readDesktopSettings,
  settingsFolder,
  type Env,
} from "./desktop.js";

type Line = (line: string) => void;

export interface DesktopResealOptions {
  env: Env;
  out: Line;
  err: Line;
  platform?: NodeJS.Platform;
  home?: string;
  /** For tests: the user id the settings folder is checked against. */
  uid?: number;
  /** For tests: opens the database. */
  open?: (url: string, applicationName: string) => Database;
}

const KEY_FILE = "secret-key";

/** Runs the command; returns the exit code. */
export async function runDesktopReseal(options: DesktopResealOptions): Promise<number> {
  const { env, out, err } = options;
  const platform = options.platform ?? process.platform;
  let folder: string;
  let url: string | undefined;
  try {
    folder = settingsFolder(platform, env, options.home ?? homedir());
    // An acceptance by the computer's administrator is said at every start (S-088b).
    for (const note of checkSettingsFolder(folder, platform, options.uid)) err(note);
    const settings = readDesktopSettings(folder);
    url = settings.databaseUrl ?? settings.ownerDatabaseUrl;
  } catch (error) {
    if (error instanceof DesktopError) {
      err(error.message);
      return 1;
    }
    throw error;
  }
  if (url === undefined) {
    err(
      "This computer's Oculus settings (desktop.json) don't name a database yet, so there is nothing to re-seal.",
    );
    return 2;
  }

  let key = env[SECRET_KEY_VARIABLE];
  if (key === undefined || key === "") {
    const file = join(folder, KEY_FILE);
    if (!existsSync(file)) {
      err(
        `There is no secret key: ${file} doesn't exist and OCULUS_SECRET_KEY isn't set in this window. Put the new key there first; this command never makes one.`,
      );
      return 2;
    }
    if (platform !== "win32" && (statSync(file).mode & 0o077) !== 0) {
      err(
        `${file} can be read by other people on this computer. Run \`chmod 600 "${file}"\` first.`,
      );
      return 1;
    }
    key = readFileSync(file, "utf8").trim();
  }

  const keys: Record<string, string> = { [SECRET_KEY_VARIABLE]: key };
  const previous = env.OCULUS_SECRET_KEY_PREVIOUS;
  if (previous !== undefined) keys.OCULUS_SECRET_KEY_PREVIOUS = previous;
  return runReseal({
    url,
    keys,
    out,
    err,
    applicationName: "oculus-desktop-reseal-secrets",
    rerun:
      platform === "win32"
        ? "node packages\\api\\dist\\desktop-reseal-secrets-cli.js"
        : "npm run desktop:reseal-secrets",
    ...(options.open === undefined ? {} : { open: options.open }),
  });
}

// Through a link too: Node gives this module its real path (S-1537).
if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  process.exitCode = await runDesktopReseal({
    env: process.env,
    out: (line) => {
      console.log(line);
    },
    err: (line) => {
      console.error(line);
    },
  });
}
