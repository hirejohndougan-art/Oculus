/**
 * `npm run desktop:second-step-reset` (S-034g, D-129; on Windows
 * `node packages\api\dist\desktop-second-step-reset-cli.js`): the way out
 * when this computer's secret key is truly lost.
 *
 * Two-step sign-in set-ups are sealed with the secret key (D-077). Once
 * anyone has set one up, the launcher refuses to start without that key
 * rather than make a new one that would lock everyone out. If the key is
 * gone and no backup has it, this command revokes every set-up sealed with
 * a key it doesn't have (their recovery codes stop working with them),
 * signs everyone out and logs it in the change log; the launcher then makes
 * a new key, and each person sets up two-step sign-in again at their next
 * sign-in, with their password. Set-ups sealed with the key in use (or a
 * previous key in `OCULUS_SECRET_KEY_PREVIOUS`) are kept.
 *
 * Who can run it: whoever can use this computer's settings folder and the
 * database owner's pgpass entry, which already gives full use of the
 * database. It uses only the database `desktop.json` names (the owner's
 * address, else the app's), never one from the environment. It must connect
 * as the owner: the database lets set-ups be revoked this way only in a
 * transaction that records the key loss, which the app's own role can't
 * (migration 0073). It asks for a typed confirmation, since it can't be
 * undone short of restoring a backup.
 *
 * Exit codes: 0 done (or nothing to do), 1 refused or failed, 2 usage.
 */
import { existsSync, readFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  loadSecretKeyring,
  MAX_KEPT_KEYS,
  openDatabase,
  revokeLostKeySecondFactors,
  secondFactorKeyUse,
  SECRET_KEY_VARIABLE,
  terminalAsk,
  type Ask,
  type Database,
} from "@oculus/db";
import { DesktopError, readDesktopSettings, settingsFolder, type Env } from "./desktop.js";

type Line = (line: string) => void;

export interface SecondStepResetOptions {
  env: Env;
  ask: Ask;
  out: Line;
  err: Line;
  platform?: NodeJS.Platform;
  home?: string;
  /** For tests: the time used in the name an unusable key file is moved to. */
  now?: () => Date;
  finished?: () => void;
}

/** What the person types to go ahead. */
export const CONFIRMATION = "reset two-step sign-in";

const KEY_FILE = "secret-key";

/** The key text in use: `OCULUS_SECRET_KEY`, else the key file's; undefined when neither is usable. */
interface KeyInUse {
  readonly ids: ReadonlySet<string>;
  /** The key file exists but holds no usable key: moved aside after the reset. */
  readonly unusableFile: string | undefined;
}

function fingerprint(text: string): string | undefined {
  try {
    return loadSecretKeyring({ [SECRET_KEY_VARIABLE]: text }).currentKeyId;
  } catch {
    return undefined;
  }
}

/** The fingerprints of the keys this computer still has. */
function keysInUse(folder: string, env: Env): KeyInUse {
  const ids = new Set<string>();
  let unusableFile: string | undefined;
  const fromEnv = env[SECRET_KEY_VARIABLE];
  if (fromEnv !== undefined && fromEnv !== "") {
    const id = fingerprint(fromEnv);
    if (id !== undefined) ids.add(id);
  } else {
    const file = join(folder, KEY_FILE);
    if (existsSync(file)) {
      const id = fingerprint(readFileSync(file, "utf8").trim());
      if (id === undefined) unusableFile = file;
      else ids.add(id);
    }
  }
  for (const previous of (env.OCULUS_SECRET_KEY_PREVIOUS ?? "").split(",")) {
    const text = previous.trim();
    if (text === "") continue;
    const id = fingerprint(text);
    if (id !== undefined) ids.add(id);
  }
  return { ids, unusableFile };
}

function plural(n: number, one: string, many: string): string {
  return `${String(n)} ${n === 1 ? one : many}`;
}

/** Runs the command; returns the exit code. */
export async function runSecondStepReset(options: SecondStepResetOptions): Promise<number> {
  const { ask, out, err, env } = options;
  const platform = options.platform ?? process.platform;
  let folder: string;
  let url: string | undefined;
  try {
    folder = settingsFolder(platform, env, options.home ?? homedir());
    const settings = readDesktopSettings(folder);
    url = settings.ownerDatabaseUrl ?? settings.databaseUrl;
  } catch (error) {
    if (error instanceof DesktopError) {
      err(error.message);
      return 1;
    }
    throw error;
  }
  if (url === undefined) {
    err(
      "This computer's Oculus settings (desktop.json) don't name a database yet, so there is nothing to reset.",
    );
    return 2;
  }
  const fromEnv = env[SECRET_KEY_VARIABLE];
  if (fromEnv !== undefined && fromEnv !== "" && fingerprint(fromEnv) === undefined) {
    err("OCULUS_SECRET_KEY is set but isn't a usable key. Fix it or unset it first.");
    return 2;
  }
  const keys = keysInUse(folder, env);
  if (keys.ids.size > MAX_KEPT_KEYS) {
    err(`OCULUS_SECRET_KEY_PREVIOUS names more than ${String(MAX_KEPT_KEYS)} keys.`);
    return 2;
  }

  let db: Database;
  try {
    db = openDatabase(url, { applicationName: "oculus-desktop-second-step-reset", max: 1 });
  } catch {
    err("The database address in desktop.json is not a usable postgresql:// address.");
    return 1;
  }
  try {
    let lostFactors = 0;
    let lostPeople = 0;
    try {
      for (const [id, use] of await secondFactorKeyUse(db)) {
        if (keys.ids.has(id)) continue;
        lostFactors += use.factors;
        lostPeople += use.people;
      }
    } catch {
      err("Can't reach the database. Check that PostgreSQL is running.");
      return 1;
    }
    if (lostFactors === 0) {
      out(
        "Nothing to reset: every two-step sign-in set-up opens with the secret key this computer has. Start Oculus as usual.",
      );
      return 0;
    }

    out(
      `${plural(lostFactors, "two-step sign-in set-up", "two-step sign-in set-ups")} (${plural(lostPeople, "person", "people")}) can't be opened with the secret key this computer has.`,
    );
    out(
      "Do this only if the secret key is truly lost: no backup, no USB drive, no other computer has it. If you find the key later, it won't bring these set-ups back.",
    );
    out(
      "Going ahead revokes those set-ups and their recovery codes, signs everyone out, and notes it in the change log. Each of them sets up two-step sign-in again at their next sign-in, with their password and a phone.",
    );
    const answer = await ask(`To go ahead, type "${CONFIRMATION}": `, { secret: false });
    if (answer?.trim().toLowerCase() !== CONFIRMATION) {
      err("Nothing was changed.");
      return 1;
    }

    let result: Awaited<ReturnType<typeof revokeLostKeySecondFactors>>;
    try {
      result = await revokeLostKeySecondFactors(db, [...keys.ids]);
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      err(
        code === "42501"
          ? "The database refused: this needs the database owner's account (ownerDatabaseUrl in desktop.json, with its password in your pgpass file). Nothing was changed."
          : "The reset didn't finish, so nothing was changed. Check that PostgreSQL is running and try again.",
      );
      return 1;
    }
    options.finished?.();
    out(
      `Done: ${plural(result.revoked, "set-up", "set-ups")} revoked, ${plural(result.sessionsEnded, "session", "sessions")} ended.`,
    );
    if (keys.unusableFile !== undefined) {
      const stamp = (options.now?.() ?? new Date()).toISOString().replace(/[:.]/g, "-");
      const aside = `${keys.unusableFile}.unusable-${stamp}`;
      try {
        renameSync(keys.unusableFile, aside);
        out(`The unusable key file was moved to ${aside}.`);
      } catch {
        err(
          `Move or delete ${keys.unusableFile} (it holds no usable key) before starting Oculus, so a new one is made.`,
        );
        return 1;
      }
    }
    out(
      env[SECRET_KEY_VARIABLE]
        ? "Start Oculus again; it keeps using OCULUS_SECRET_KEY. Back that key up this time."
        : `Start Oculus again; it makes a new secret key in ${join(folder, KEY_FILE)} if there isn't one. Back it up with your database backups this time.`,
    );
    return 0;
  } finally {
    await db.close();
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const terminal = terminalAsk();
  try {
    process.exitCode = await runSecondStepReset({
      env: process.env,
      ask: terminal.ask,
      out: (line) => {
        console.log(line);
      },
      err: (line) => {
        console.error(line);
      },
      finished: terminal.close,
    });
  } finally {
    terminal.close();
  }
}
