/**
 * `npm run desktop:two-step-reset` (S-034g, D-129; on Windows
 * `node packages\api\dist\desktop-two-step-reset-cli.js`): the way out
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
 * (migration 0117). It asks for a typed confirmation, since it can't be
 * undone short of restoring a backup.
 *
 * A stuck install may never have had this release's database changes (the
 * launcher refuses before it updates the database), so after the typed
 * confirmation the command brings the database up to date itself, with the
 * same backup first as the launcher makes (S-034g's review).
 *
 * It refuses while Oculus runs on this computer (S-120): a running Oculus
 * keeps the old key in memory, so people who set up two-step sign-in again
 * meanwhile would be sealed with the lost key and the next start would be
 * stuck again. It asks the launcher's own lock (the one `probeLock` reads
 * for start-oculus.cmd, S-034e); a lock that is starting or busy counts as
 * running, and a stale one (its launcher gone) doesn't. Nothing is changed.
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
  migrate,
  openDatabase,
  revokeLostKeySecondFactors,
  secondFactorKeyUse,
  SECRET_KEY_VARIABLE,
  sql,
  terminalAsk,
  type Ask,
  type Database,
  RESTORE_UNFINISHED_MESSAGE,
  restoreUnfinished,
} from "@oculus/db";
import { backupBeforeUpdate, sameDatabase } from "./desktop-cli.js";
import {
  checkSettingsFolder,
  DesktopError,
  probeLock,
  readDesktopSettings,
  settingsFolder,
  type Env,
} from "./desktop.js";

type Line = (line: string) => void;

export interface TwoStepResetOptions {
  env: Env;
  ask: Ask;
  out: Line;
  err: Line;
  platform?: NodeJS.Platform;
  home?: string;
  /** For tests: the user id the settings folder is checked against. */
  uid?: number;
  /** For tests: how long the check for a running Oculus waits for an answer. */
  probeTimeoutMs?: number;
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
  /** Whether there is a usable key in use (not counting previous keys). */
  readonly current: boolean;
  /** Where the key in use was looked for, for the person to check. */
  readonly lookedAt: string;
  /** Entries of `OCULUS_SECRET_KEY_PREVIOUS` that aren't usable keys (how many). */
  readonly badPrevious: number;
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
  let lookedAt: string;
  const fromEnv = env[SECRET_KEY_VARIABLE];
  if (fromEnv !== undefined && fromEnv !== "") {
    const id = fingerprint(fromEnv);
    if (id !== undefined) ids.add(id);
    lookedAt = "the OCULUS_SECRET_KEY setting of this window";
  } else {
    const file = join(folder, KEY_FILE);
    if (existsSync(file)) {
      const id = fingerprint(readFileSync(file, "utf8").trim());
      if (id === undefined) unusableFile = file;
      else ids.add(id);
      lookedAt = `${file} (${id === undefined ? "it holds no usable key" : "found"})`;
    } else {
      lookedAt = `${file} (there is no such file), and OCULUS_SECRET_KEY isn't set in this window`;
    }
  }
  const current = ids.size > 0;
  let badPrevious = 0;
  for (const previous of (env.OCULUS_SECRET_KEY_PREVIOUS ?? "").split(",")) {
    const text = previous.trim();
    if (text === "") continue;
    const id = fingerprint(text);
    if (id === undefined) badPrevious += 1;
    else ids.add(id);
  }
  return { ids, unusableFile, current, lookedAt, badPrevious };
}

function plural(n: number, one: string, many: string): string {
  return `${String(n)} ${n === 1 ? one : many}`;
}

/** Runs the command; returns the exit code. */
export async function runTwoStepReset(options: TwoStepResetOptions): Promise<number> {
  const { ask, out, err, env } = options;
  const platform = options.platform ?? process.platform;
  let folder: string;
  let url: string | undefined;
  let appUrl: string | undefined;
  let backupFirst: boolean;
  try {
    folder = settingsFolder(platform, env, options.home ?? homedir());
    // As the launcher (S-034c): a desktop.json or key someone else could
    // change is refused before this command acts as the database's owner.
    // An acceptance by the computer's administrator is said at every start (S-088b).
    for (const note of checkSettingsFolder(folder, platform, options.uid)) err(note);
    const settings = readDesktopSettings(folder);
    url = settings.ownerDatabaseUrl ?? settings.databaseUrl;
    appUrl = settings.ownerDatabaseUrl === undefined ? undefined : settings.databaseUrl;
    backupFirst = settings.backupBeforeUpdate !== false;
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
  // S-120: never reset under a running Oculus, which keeps the old key in memory.
  const running = await probeLock(folder, Date.now, options.probeTimeoutMs);
  if (running.kind !== "free") {
    err(
      running.kind === "running"
        ? `Oculus is running on this computer (${running.lock.url}). Close its window first, then run this again; nothing was changed.`
        : running.kind === "starting"
          ? "Oculus is starting on this computer. Wait for its window to open, close it, then run this again; nothing was changed."
          : "Oculus is running on this computer but is busy right now. Close its window (wait a minute if it doesn't close), then run this again; nothing was changed.",
    );
    return 1;
  }
  const fromEnv = env[SECRET_KEY_VARIABLE];
  if (fromEnv !== undefined && fromEnv !== "" && fingerprint(fromEnv) === undefined) {
    err("OCULUS_SECRET_KEY is set but isn't a usable key. Fix it or unset it first.");
    return 2;
  }
  const keys = keysInUse(folder, env);
  if (keys.badPrevious > 0) {
    // A mistyped previous key would count the set-ups it opens as lost.
    err(
      "OCULUS_SECRET_KEY_PREVIOUS has an entry that isn't a usable key. Fix it or remove it first; nothing was changed.",
    );
    return 2;
  }
  if (keys.ids.size > MAX_KEPT_KEYS) {
    err(`OCULUS_SECRET_KEY_PREVIOUS names more than ${String(MAX_KEPT_KEYS)} keys.`);
    return 2;
  }

  let db: Database;
  try {
    db = openDatabase(url, { applicationName: "oculus-desktop-two-step-reset", max: 1 });
  } catch {
    err("The database address in desktop.json is not a usable postgresql:// address.");
    return 1;
  }
  try {
    if (await restoreUnfinished(db).catch(() => false)) {
      err(RESTORE_UNFINISHED_MESSAGE);
      return 1;
    }
    let lostFactors = 0;
    let lostPeople = 0;
    try {
      for (const [id, use] of await secondFactorKeyUse(db)) {
        if (keys.ids.has(id)) continue;
        lostFactors += use.factors;
        lostPeople += use.people;
      }
      if (appUrl !== undefined) {
        // As the launcher: never reset one database while the app uses another.
        const app = openDatabase(appUrl, {
          applicationName: "oculus-desktop-two-step-reset",
          max: 1,
        });
        try {
          if (!(await sameDatabase(db, app))) {
            err(
              "The owner's and the app's database addresses in desktop.json point at different databases. Fix desktop.json; nothing was changed.",
            );
            return 1;
          }
        } finally {
          await app.close();
        }
      }
    } catch {
      err(
        "Can't reach the database. Check that PostgreSQL is running and that the addresses in desktop.json are right.",
      );
      return 1;
    }
    if (lostFactors === 0) {
      if (!keys.current && keys.ids.size > 0) {
        // Every set-up opens with a previous key, but there is no key in use:
        // the launcher would still refuse, and there is nothing to revoke.
        out(
          `Nothing to reset: every two-step sign-in set-up opens with a key in OCULUS_SECRET_KEY_PREVIOUS. But there is no usable key in use (looked at ${keys.lookedAt}), so Oculus won't start: put that previous key back as the key in use.`,
        );
        return 0;
      }
      out(
        "Nothing to reset: every two-step sign-in set-up opens with the secret key this computer has. Start Oculus as usual.",
      );
      return 0;
    }

    out(
      `${plural(lostFactors, "two-step sign-in set-up", "two-step sign-in set-ups")} (${plural(lostPeople, "person", "people")}) can't be opened with the secret key this computer has.`,
    );
    out(`The key was looked for in ${keys.lookedAt}.`);
    out(
      "If Oculus normally gets its key somewhere else (a shortcut or a service that sets OCULUS_SECRET_KEY), stop here and run this the same way. Close Oculus on this computer before going ahead.",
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

    // A stuck install may not have this release's database changes yet (the
    // launcher stops before updating): make them now, with its backup first.
    let behind: boolean;
    try {
      const [table] = await db.rows<{ present: boolean }>(
        sql`SELECT to_regclass('public.second_factor_key_losses') IS NOT NULL AS present`,
      );
      behind = table?.present !== true;
    } catch {
      err("Can't reach the database. Check that PostgreSQL is running. Nothing was changed.");
      return 1;
    }
    if (behind) {
      out("Oculus's database needs this release's changes before the reset can run.");
      if (backupFirst && !(await backupBeforeUpdate(db, url, folder, env, out, err))) return 1;
      try {
        const migrated = await migrate({ connectionString: url, log: out });
        out(`Updated the database (${String(migrated.applied.length)} change(s)).`);
      } catch (error) {
        const code = (error as { code?: unknown }).code;
        const cause = (error as { cause?: { constraint?: unknown } }).cause;
        if (cause?.constraint === "users_system_manager_password") {
          // 0891 (S-139): the update would lock out every system manager.
          err(
            "The update stopped before it locked you out: your password is stored in an old form this version no longer accepts. Set a new one with npm run db:manager-password (OCULUS_DATABASE_URL is the database address in desktop.json), then run this again. No set-up was revoked.",
          );
          return 1;
        }
        err(
          code === "42501"
            ? "The database refused the update: this needs the database owner's account (ownerDatabaseUrl in desktop.json, with its password in your pgpass file). No set-up was revoked."
            : "Couldn't update the database, so no set-up was revoked. Check that this is the newest Oculus and that PostgreSQL is running, then try again.",
        );
        return 1;
      }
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
    process.exitCode = await runTwoStepReset({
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
