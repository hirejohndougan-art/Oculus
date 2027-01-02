/**
 * `npm run desktop` (T-056, D-088): Oculus on one computer, in its own
 * window. After `npm run build` and `npm run setup`, it
 *
 * 1. finds the settings folder and the database (desktop.ts), and refuses a
 *    database that isn't set up yet (pointing to `npm run setup`) or isn't
 *    Oculus's;
 * 2. applies any new migrations, so updating Oculus is `git pull`,
 *    `npm run build`, then start it again;
 * 3. runs the access-holds pass (T-034f, D-123): records whose access
 *    restriction ended are published again, records an accession now holds
 *    back are withdrawn (a failure is said and doesn't stop the start);
 * 4. starts the admin's server on 127.0.0.1 only, at port 4780 (or the
 *    settings' `port`, or a free one if that's taken), as a development
 *    server: one person, one address, and, without the OCULUS_SMTP_…
 *    settings (D-085), password-reset and invitation messages only noted
 *    in the log;
 * 5. opens it in an Edge or Chrome app window with Oculus's own profile, and
 *    stops the server when that window closes (or on Ctrl+C).
 *
 * One launcher runs at a time (desktop.ts's lock, checked against the
 * running server's `/desktop/instance` answer): starting it again opens
 * another window on the running server. Whatever fails after the server
 * listens, the window, the server, the pool and the lock are closed.
 * Nothing printed shows the database URL's password or the secret key.
 *
 * Exit codes: 0 stopped normally, 1 refused or failed, 2 usage, 3 the
 * database `npm run desktop:database` made still needs its setup questions,
 * 4 another start is still starting or busy (nothing done; a message to read).
 */
import { mkdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  backup,
  checkWriterConnection,
  defaultMigrationsDir,
  pendingMigrations,
  readMigrations,
  type AppliedMigration,
  checkBeforeSetup,
  isDatabaseFailure,
  describeFound,
  desktopInstall,
  grantWriterRole,
  identityGrantHint,
  migrate,
  MigrationError,
  openDatabase,
  loadSecretKeyring,
  RESTORE_UNFINISHED_MESSAGE,
  restoreUnfinished,
  SECRET_KEY_VARIABLE,
  sql,
  type Database,
} from "@oculus/db";
import { applyAccessHolds } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { ADMIN_ORIGIN_ENV } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { staffPoolOptions } from "./staff-pool.js";
import {
  appWindowArgs,
  chooseDatabaseUrl,
  defaultOpenDefault,
  tryOpenDefault,
  defaultOpenWindow,
  openOnRunning,
  type WindowProcess,
  choosePort,
  DEFAULT_DESKTOP_PORT,
  DesktopError,
  databaseLabel,
  opensIn,
  desktopBackupSettings,
  checkSettingsFolder,
  DEFAULT_KEEP_UPDATE_BACKUPS,
  finishUpdateBackups,
  noteUpdateBackup,
  updateBackupName,
  ensureSettingsFolder,
  findAppBrowser,
  INSTANCE_PATH,
  instanceProof,
  loadOrCreateSecretKey,
  readDesktopSettings,
  settingsFolder,
  takeLock,
  urlHasPassword,
  windowProfileFolder,
  windowsSettingsWarning,
  writeDesktopSettings,
  type Env,
} from "./desktop.js";
import { ORIGINS_ENV } from "./origin.js";
import {
  assignPublicPorts,
  desktopSites,
  holdPublicPorts,
  openPublicSiteRoute,
  publicOriginFor,
  type HeldPublicPorts,
} from "./desktop-public.js";
import { holdOculus, RUNNING, startInBackground } from "./desktop-background.js";
import { openInFront, startTrayWith, type StartTray, type Tray } from "./desktop-tray.js";
import { PUBLIC_DATABASE_URL_ENV, PUBLIC_SITES_ENV } from "./public-sites.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";

type Line = (line: string) => void;

export type { WindowProcess } from "./desktop.js";

export interface DesktopOptions {
  env: Env;
  platform?: NodeJS.Platform;
  /** The user id the settings folder must belong to (tests; default this process's). */
  uid?: number;
  home?: string;
  out: Line;
  err: Line;
  /** Starts the app window (default: the browser, detached from the console's input). */
  openWindow?: (command: string, args: readonly string[]) => WindowProcess;
  /** Opens a URL in the default browser when no app-window browser is found. */
  openDefault?: (url: string) => void;
  /** Resolves when the person asks to stop (default: SIGINT or SIGTERM). */
  stopRequested?: () => Promise<void>;
  /** Shows the icon beside the clock (S-3790); left out, the black window stops Oculus. */
  startTray?: StartTray;
  /** Told Oculus's address once it answers (S-3790). */
  running?: (address: string) => void;
  /** Finds the app-window browser (default: `findAppBrowser`). */
  findBrowser?: () => string | undefined;
  /** The built admin's folder (tests). */
  adminDir?: string;
  /** A window that exits sooner than this (ms) was handed to another browser (default 3000). */
  handOffMs?: number;
}

function defaultStopRequested(): Promise<void> {
  return new Promise((resolve) => {
    let asked = 0;
    // SIGHUP: the console window was closed; SIGBREAK: Ctrl+Break on Windows.
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"] as const) {
      process.on(signal, () => {
        asked++;
        if (asked > 1) process.exit(130); // A second Ctrl+C: stop now.
        // If shutting down hangs (a query held up by another program), give up after 20 s.
        setTimeout(() => process.exit(1), 20_000).unref();
        resolve();
      });
    }
  });
}

/** Removes every secret from a line before it is shown. */
function scrub(line: string, secrets: readonly string[]): string {
  let result = line;
  for (const secret of secrets) {
    if (secret.length >= 4) result = result.split(secret).join("[hidden]");
  }
  return result;
}

function passwordOf(url: string): string[] {
  const found: string[] = [];
  try {
    const parsed = new URL(url);
    for (const p of [parsed.password, parsed.searchParams.get("password") ?? ""]) {
      if (p === "") continue;
      found.push(p);
      try {
        found.push(decodeURIComponent(p));
      } catch {
        // A malformed escape: the raw form is enough.
      }
    }
  } catch {
    // Not a URL: openDatabase refuses it before anything prints it.
  }
  return found;
}

/**
 * The fingerprints of the keys the database's live two-step set-ups are
 * sealed with (D-077). Revoked ones never open again and are never resealed,
 * so they don't count.
 */
async function sealingKeyIds(db: Database): Promise<string[]> {
  const [table] = await db.rows<{ present: boolean }>(
    sql`SELECT to_regclass('public.second_factors') IS NOT NULL AS present`,
  );
  if (table?.present !== true) return [];
  const rows = await db.rows<{ id: string }>(sql`
    SELECT DISTINCT encode(substring(secret_box FROM 2 FOR 8), 'hex') AS id
    FROM public.second_factors
    WHERE state <> 'revoked'`);
  return rows.map((r) => r.id);
}

/**
 * If the code has migrations the database hasn't (an update), backs the
 * database up first into the settings folder's `backups` (S-034b, D-102),
 * so an update can be undone with `db:restore`. Returns false, having said
 * why, if the backup couldn't be made: nothing is migrated then. Otherwise
 * the new backup's file name, or true when no backup was needed.
 */
export async function backupBeforeUpdate(
  db: Database,
  connectionString: string,
  folder: string,
  env: Env,
  out: Line,
  err: Line,
): Promise<boolean | string> {
  let applied: AppliedMigration[];
  try {
    applied = await db.rows<AppliedMigration>(
      sql`SELECT name, sha256 FROM public.oculus_migrations ORDER BY name`,
    );
  } catch {
    // Fail closed: without the list, an update might run with no backup.
    err("Couldn't read the database's list of changes, so nothing was changed. Try again.");
    return false;
  }
  let pending: number;
  try {
    pending = pendingMigrations(await readMigrations(defaultMigrationsDir()), applied).length;
  } catch {
    // migrate() refuses the same way, before changing anything, and says why.
    return true;
  }
  if (pending === 0) return true;
  const dir = join(folder, "backups");
  // Named with its database's tag (S-088b), so each database keeps its own count.
  const file = join(dir, updateBackupName(new Date(), databaseLabel(connectionString)));
  out(`This update changes Oculus's database (${String(pending)} change(s)). Backing it up first…`);
  // Ctrl+C or closing the console stops the backup cleanly (no partial file,
  // no private folder left behind); nothing is migrated then.
  const stop = new AbortController();
  const signals = ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"] as const;
  const onSignal = (): void => {
    stop.abort();
  };
  for (const signal of signals) process.on(signal, onSignal);
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    await backup({
      connectionString,
      file,
      env: { ...env },
      signal: stop.signal,
      log: (line) => {
        if (/warn|could not|couldn't/i.test(line)) out(line);
      },
    });
  } catch (error) {
    const reason = error instanceof Error && error.message !== "" ? `: ${error.message}` : ".";
    err(
      `Couldn't back up the database before updating it${reason} Nothing was changed. To update without a backup, add "backupBeforeUpdate": false to desktop.json (or, if the PostgreSQL tools are somewhere unusual, set PG_BIN to their folder).`,
    );
    return false;
  } finally {
    for (const signal of signals) process.off(signal, onSignal);
  }
  out(`Backup saved: ${file}`);
  // Older backups are pruned only once the update has finished
  // (`pruneAfterUpdate`): until then every backup is kept, and the first
  // try's is noted, since a retry's can hold a half-updated database.
  noteUpdateBackup(dir, basename(file), databaseLabel(connectionString));
  return basename(file);
}

/**
 * After the database was updated: removes the launcher's oldest
 * before-update backups (S-034c, item 13), keeping the newest `keep` and
 * the one made before this update's first try, and takes the unfinished
 * update's note away. `keep` undefined (backups before updates turned off)
 * removes no backup, only the note, so a later update's first backup isn't
 * mistaken for a retry's.
 */
function pruneAfterUpdate(
  folder: string,
  keep: number | undefined,
  connectionString: string,
  justMade: string | undefined,
  out: Line,
): void {
  const dir = join(folder, "backups");
  const removed = finishUpdateBackups(
    dir,
    keep ?? Number.MAX_SAFE_INTEGER,
    databaseLabel(connectionString),
    justMade,
  );
  if (removed.length > 0) {
    out(
      `Removed ${String(removed.length)} older update backup(s) from ${dir}. Oculus keeps the newest ${String(keep)} and the one made before this update ("keepUpdateBackups" in desktop.json changes how many).`,
    );
  }
}

/** Whether two connections reach the same database on the same running server. */
export async function sameDatabase(a: Database, b: Database): Promise<boolean> {
  const where = sql`SELECT current_database() AS d, pg_postmaster_start_time()::text AS t,
                           current_setting('port') AS p`;
  const [x] = await a.rows<{ d: string; t: string; p: string }>(where);
  const [y] = await b.rows<{ d: string; t: string; p: string }>(where);
  return x !== undefined && x.d === y?.d && x.t === y.t && x.p === y.p;
}

/** The writer connection's role name. */
async function writerRoleName(db: Database): Promise<string> {
  const [row] = await db.rows<{ name: string }>(sql`SELECT current_user AS name`);
  if (row === undefined) throw new Error("no role");
  return row.name;
}

/** The fingerprints of the key in use and any previous keys still accepted. */
function knownKeyIds(key: string, env: Env): Set<string> {
  const ids = new Set([loadSecretKeyring({ [SECRET_KEY_VARIABLE]: key }).currentKeyId]);
  for (const previous of (env.OCULUS_SECRET_KEY_PREVIOUS ?? "").split(",")) {
    const text = previous.trim();
    if (text === "") continue;
    try {
      ids.add(loadSecretKeyring({ [SECRET_KEY_VARIABLE]: text }).currentKeyId);
    } catch {
      // The server itself refuses a bad previous key at start.
    }
  }
  return ids;
}

/** Runs the launcher; resolves with the exit code once Oculus has stopped. */
export async function runDesktop(options: DesktopOptions): Promise<number> {
  const platform = options.platform ?? process.platform;
  const env = options.env;
  const openWindow = options.openWindow ?? defaultOpenWindow;
  const openDefault = options.openDefault ?? defaultOpenDefault;
  const findBrowser = options.findBrowser ?? (() => findAppBrowser(platform, env));
  const secrets: string[] = [];
  const out: Line = (line) => {
    options.out(scrub(line, secrets));
  };
  const err: Line = (line) => {
    options.err(scrub(line, secrets));
  };

  let folder: string;
  let url: string;
  let ownerUrl: string | undefined;
  let ownerFromSettings: boolean;
  let backupFirst: boolean;
  let askForPassword: boolean;
  let noAccount: boolean;
  let inBrowser: boolean;
  let keepBackups: number;
  let wantedPort: number;
  let publicUrl: string | undefined;
  let savedPublicPorts: Record<string, number> | undefined;
  try {
    folder = settingsFolder(platform, env, options.home ?? homedir());
    const warning = windowsSettingsWarning(platform, env);
    if (warning !== undefined) err(warning);
    ensureSettingsFolder(folder);
    // An acceptance by the computer's administrator is said at every start (S-088b).
    for (const note of checkSettingsFolder(folder, platform, options.uid)) err(note);
    const settings = readDesktopSettings(folder);
    url = chooseDatabaseUrl(env, settings, folder);
    // The owner's address goes with the settings' writer address only: an
    // OCULUS_DATABASE_URL given by hand is used for everything, as before.
    const fromEnvUrl = env.OCULUS_DATABASE_URL;
    ownerUrl =
      env.OCULUS_DATABASE_OWNER_URL !== undefined && env.OCULUS_DATABASE_OWNER_URL !== ""
        ? env.OCULUS_DATABASE_OWNER_URL
        : fromEnvUrl !== undefined && fromEnvUrl.trim() !== ""
          ? undefined
          : settings.ownerDatabaseUrl;
    ownerFromSettings = ownerUrl !== undefined && ownerUrl === settings.ownerDatabaseUrl;
    // The public reader (T-071, D-109): OCULUS_PUBLIC_DATABASE_URL, else
    // desktop.json's, which goes with desktop.json's own database only.
    const fromEnvPublic = env[PUBLIC_DATABASE_URL_ENV];
    publicUrl =
      fromEnvPublic !== undefined && fromEnvPublic.trim() !== ""
        ? fromEnvPublic
        : fromEnvUrl !== undefined && fromEnvUrl.trim() !== ""
          ? undefined
          : settings.publicDatabaseUrl;
    savedPublicPorts = settings.publicPorts;
    secrets.push(
      ...passwordOf(url),
      ...(ownerUrl === undefined ? [] : passwordOf(ownerUrl)),
      ...(publicUrl === undefined ? [] : passwordOf(publicUrl)),
    );
    wantedPort = settings.port ?? DEFAULT_DESKTOP_PORT;
    backupFirst = settings.backupBeforeUpdate !== false;
    // Only for the database it was said of, never another one named in the environment.
    noAccount = settings.noAccount === true && (fromEnvUrl ?? "").trim() === "";
    // With no account there is no password to ask for.
    askForPassword = settings.askForPassword === true && !noAccount;
    inBrowser = opensIn(env, settings) === "browser";
    keepBackups = settings.keepUpdateBackups ?? DEFAULT_KEEP_UPDATE_BACKUPS;
    const fromEnv = env.OCULUS_PORT;
    if (fromEnv !== undefined && fromEnv !== "") {
      const port = Number(fromEnv);
      if (!Number.isInteger(port) || port < 1024 || port > 65_535) {
        err("OCULUS_PORT must be a whole number from 1024 to 65535.");
        return 2;
      }
      wantedPort = port;
    }
  } catch (error) {
    if (error instanceof DesktopError) {
      err(error.message);
      return error.code === "no_database" ? 2 : 1;
    }
    throw error;
  }
  const profile = windowProfileFolder(platform, env, folder);
  const database = databaseLabel(url);

  // One launcher at a time, before anything slow.
  let lock: Awaited<ReturnType<typeof takeLock>>;
  try {
    lock = await takeLock(folder, database);
  } catch {
    err(`Can't write the lock file in ${folder}. Check that you can change that folder.`);
    return 1;
  }
  if (lock.kind === "starting") {
    out("Oculus is already starting. Its window opens when it's ready.");
    return 4;
  }
  if (lock.kind === "busy") {
    out(
      "Oculus is already running but busy right now. Try again in a minute, or use its open window.",
    );
    return 4;
  }
  if (lock.kind === "running") {
    if (lock.lock.database !== database) {
      err(
        `Oculus is already running with another database (${lock.lock.database}). Stop it first.`,
      );
      return 1;
    }
    out(`Oculus is already running at ${lock.lock.url}. Opening it.`);
    openOnRunning(
      lock.lock.url,
      profile,
      inBrowser ? () => undefined : findBrowser,
      openWindow,
      options.openDefault ??
        (inBrowser
          ? (address) => {
              openInFront(address, defaultOpenDefault, platform);
            }
          : defaultOpenDefault),
    );
    return 0;
  }
  const { setUrl, release } = lock;
  const token = lock.lock.token;

  let db: Database | undefined;
  let ownerDb: Database | undefined;
  let publicDb: Database | undefined;
  let countsDb: Database | undefined;
  let publicListeners: HeldPublicPorts | undefined;
  let app: FastifyInstance | undefined;
  /** The servers of sites made while Oculus was open, each with its port (S-3780). */
  const late: { readonly app: FastifyInstance; readonly held: HeldPublicPorts }[] = [];
  let window: WindowProcess | undefined;
  let tray: Tray | undefined;
  try {
    out(`Using the database ${database}.`);
    if (urlHasPassword(url)) {
      out("Note: the database address holds a password. Your pgpass file is a safer place for it.");
    }
    try {
      db = openDatabase(url, staffPoolOptions("oculus-desktop"));
      if (ownerUrl !== undefined) {
        ownerDb = openDatabase(ownerUrl, { applicationName: "oculus-desktop-owner", max: 1 });
      }
    } catch {
      err("The database address is not a usable postgresql:// URL (its value is not shown).");
      return 2;
    }
    // The owner (when there is one) checks and migrates; the server connects as the writer.
    const checker = ownerDb ?? db;
    let state: "empty" | "set_up" | "other";
    let reason: string | undefined;
    let found: string[] = [];
    let sealedWith: string[] = [];
    try {
      if (ownerDb !== undefined && !(await sameDatabase(ownerDb, db))) {
        err(
          "The owner's and the app's database addresses in desktop.json point at different databases. Fix desktop.json.",
        );
        return 1;
      }
      if (await restoreUnfinished(checker)) {
        // S-094a: a restore killed before it signed everyone out.
        err(RESTORE_UNFINISHED_MESSAGE);
        return 1;
      }
      // The writer (this server's own role) and the public reader got their
      // grants before setup on the desktop: expected, anyone else's not (S-102).
      let roles = {};
      if (ownerDb !== undefined) {
        const [me] = await db.rows<{ name: string }>(sql`SELECT current_user::text AS name`);
        const reader = userOfAddress(publicUrl);
        roles = {
          ...(me === undefined ? {} : { writer: me.name }),
          ...(reader === undefined ? {} : { reader }),
        };
      }
      ({
        state,
        reason,
        found = [],
      } = await checkBeforeSetup(checker, undefined, undefined, {
        roles,
      }));
      if (state === "set_up") sealedWith = await sealingKeyIds(checker);
    } catch (error) {
      // Only a failure to reach it is "can't reach" (S-102).
      err(
        isDatabaseFailure(error)
          ? "Can't reach the database. Check that PostgreSQL is running and that the address and pgpass password are right."
          : `Checking the database failed: ${error instanceof Error ? error.message : "unknown error"}. Nothing was changed.`,
      );
      return 1;
    }
    if (state === "empty") {
      if (ownerFromSettings) {
        // Made by `npm run desktop:database`, but its setup questions weren't finished.
        err(
          "Oculus's database is made, but the first-time setup wasn't finished. Run `npm run desktop:database` again to finish it (on Windows, start-oculus.cmd does this by itself).",
        );
        return 3;
      }
      err(
        "This database hasn't been set up yet. Run `npm run setup` once (on Windows, `node packages\\db\\dist\\setup-cli.js`), with OCULUS_DATABASE_URL set to the same database, then start Oculus again.",
      );
      return 1;
    }
    if (state === "other") {
      err(
        reason === "migrations_mismatch"
          ? "This database has Oculus's migration table, but its migrations don't match this release's (an unfinished install from another release, or changed migration files). Point Oculus at a new, empty database, or use the release that made this one."
          : found.length > 0
            ? `This database has Oculus's migrations, but also things those migrations don't make, or one of Oculus's own was changed. Point Oculus at a new, empty database. ${describeFound(found)}`
            : "This database isn't an Oculus database. Point Oculus at its own database.",
      );
      return 1;
    }
    let key: string;
    try {
      const secretKey = loadOrCreateSecretKey(folder, env, platform, sealedWith.length === 0);
      key = secretKey.key;
      secrets.push(key);
      const known = knownKeyIds(key, env);
      if (sealedWith.some((id) => !known.has(id))) {
        err(
          `The secret key in use (${env[SECRET_KEY_VARIABLE] ? "OCULUS_SECRET_KEY" : join(folder, "secret-key")}) isn't the one people's two-step sign-in was set up with. Put the right key back from your backup; starting with this one would lock them out. If it's truly lost, "npm run desktop:two-step-reset" (on Windows "node packages\\api\\dist\\desktop-two-step-reset-cli.js") resets everyone's two-step sign-in; see DESKTOP.md.`,
        );
        return 1;
      }
      if (secretKey.created) {
        out(
          `Made Oculus's secret key in ${join(folder, "secret-key")}. Back it up along with your database backups: without it, everyone has to set up two-step sign-in again.`,
        );
      }
    } catch (error) {
      if (error instanceof DesktopError) {
        err(error.message);
        return 1;
      }
      throw error;
    }
    let backupMade: string | undefined;
    if (backupFirst) {
      const made = await backupBeforeUpdate(checker, ownerUrl ?? url, folder, env, out, err);
      if (made === false) return 1;
      if (typeof made === "string") backupMade = made;
    }
    try {
      const result = await migrate({ connectionString: ownerUrl ?? url, log: out });
      if (result.applied.length > 0) {
        out(`Updated the database (${String(result.applied.length)} change(s)).`);
      }
      // Only now that the update is in: a failed update prunes nothing.
      pruneAfterUpdate(
        folder,
        backupFirst ? keepBackups : undefined,
        ownerUrl ?? url,
        backupMade,
        out,
      );
      if (ownerDb !== undefined) {
        const owner = ownerDb;
        const server = db;
        // Checked before granting, so a role that isn't a plain writer (a
        // hand-edited desktop.json naming another account) is never given
        // the writer's grants; then granted (new tables from new migrations
        // need them, D-067) and checked again.
        const refuse = (problems: readonly { code: string }[]): number => {
          err(
            `The app's database account isn't the plain writer Oculus needs (${problems.map((p) => p.code).join(", ")}). It must be the role made for Oculus (D-067).`,
          );
          return 1;
        };
        // Before granting, only extra power counts: a privilege a new
        // migration's table still lacks is exactly what the grant adds.
        const before = (await checkWriterConnection(server)).filter(
          (p) => p.code !== "missing_privilege",
        );
        if (before.length > 0) return refuse(before);
        const writer = await writerRoleName(server);
        const granted = await owner.transaction((tx) => grantWriterRole(tx, writer));
        // Not a failure (S-052): the purge of removed files waits for it.
        if (!granted.identityReadable) out(identityGrantHint(writer));
        const after = await checkWriterConnection(server);
        if (after.length > 0) return refuse(after);
      }
    } catch (error) {
      err(
        error instanceof MigrationError
          ? `Couldn't update the database (${error.code}): ${error.message}`
          : "Couldn't update the database.",
      );
      return 1;
    }

    // Access restrictions that ended (or began) since the last start (T-034f).
    try {
      const holds = await applyAccessHolds(db, { apply: true });
      if (holds.withdrawn + holds.published > 0) {
        out(
          `Access restrictions: ${String(holds.published)} record(s) published again, ${String(holds.withdrawn)} withdrawn (see each record's history).`,
        );
      }
      if (holds.blocked > 0) {
        // No longer held back, but something a person decides changed
        // meanwhile (S-109): said, so they don't stay off the site unseen.
        out(
          `${String(holds.blocked)} record(s) are no longer held back but were left withdrawn, because they, a record above them, their files or a change waiting for approval changed meanwhile: check and publish them yourself.`,
        );
      }
      if (holds.failed > 0 || holds.organizationsFailed > 0) {
        out(
          holds.failed > 0
            ? `${String(holds.failed)} record(s) couldn't be checked for access restrictions; they'll be checked at the next start.`
            : "Some records couldn't be checked for access restrictions; they'll be checked at the next start.",
        );
      }
      if (holds.unknownDay > 0) {
        out(
          "Access restrictions weren't checked: your organization's time zone is no longer known to the database. A system manager can set it again in System settings › Time zone.",
        );
      }
    } catch {
      out("Access restrictions couldn't be checked; they'll be checked at the next start.");
    }

    // T-105b (D-216): whether two-step sign-in is optional here. Without the
    // owner's mark (a database desktop:database didn't make, or one made
    // before this release) it stays required, and the way to change that is said.
    try {
      if (!(await desktopInstall(db))) {
        out(
          "Two-step sign-in is required on this database. To make it optional on this computer, close Oculus and run `npm run desktop:database` once more (on Windows, `node packages\\api\\dist\\desktop-database-cli.js`).",
        );
      }
    } catch {
      // Said at the next start; signing in still works, with a code.
    }

    const port = await choosePort(wantedPort);
    const origin = `http://127.0.0.1:${String(port)}`;
    // Uploaded files (M-002, D-086): OCULUS_FILES_DIR if set, else a folder
    // of their own in the settings folder, readable by the person only.
    const filesDir = env.OCULUS_FILES_DIR ?? join(folder, "files");
    if (env.OCULUS_FILES_DIR === undefined) mkdirSync(filesDir, { recursive: true, mode: 0o700 });
    const ownHost = `127.0.0.1:${String(port)}`;
    const writer = db;

    // Each site's public side (T-071, D-109): its own port on 127.0.0.1,
    // reached as http://localhost:<port>, reading through the public reader only.
    let publicSites: { siteId: string; name: string; port: number; origin: string }[] = [];
    if (publicUrl === undefined) {
      out(
        env.OCULUS_DATABASE_URL !== undefined && env.OCULUS_DATABASE_URL.trim() !== ""
          ? `The public sites are off: OCULUS_DATABASE_URL is set, so set ${PUBLIC_DATABASE_URL_ENV} to its public reader too to see them.`
          : "The public sites aren't set up on this computer yet. To see them, close Oculus and run `npm run desktop:database` once more (on Windows, `node packages\\api\\dist\\desktop-database-cli.js`).",
      );
    } else {
      try {
        publicDb = openDatabase(publicUrl, { applicationName: "oculus-desktop-public", max: 4 });
        const sites = await desktopSites(writer);
        const ports = await assignPublicPorts(
          sites.map((s) => s.id),
          savedPublicPorts,
          port,
        );
        const merged = { ...savedPublicPorts, ...ports };
        if (JSON.stringify(merged) !== JSON.stringify(savedPublicPorts ?? {})) {
          writeDesktopSettings(folder, { publicPorts: merged });
          savedPublicPorts = merged;
        }
        // Held before the server is built (T-071 review, item 1): only the
        // sites whose port is held are given to it and shown.
        publicListeners = await holdPublicPorts(sites.map((s) => ports[s.id] ?? 0));
        const held = new Set(publicListeners.held);
        for (const s of sites) {
          const sitePort = ports[s.id] ?? 0;
          if (held.has(sitePort)) {
            publicSites.push({
              siteId: s.id,
              name: s.name,
              port: sitePort,
              origin: publicOriginFor(sitePort),
            });
          } else {
            err(
              `The public side of "${s.name}" is off this time: port ${String(sitePort)} was taken by another program.`,
            );
          }
        }
      } catch {
        err("Couldn't prepare the public sites; Oculus starts without them.");
        publicSites = [];
        await publicListeners?.close();
        publicListeners = undefined;
      }
    }

    const instanceRoute: OculusRoute = {
      method: "GET",
      path: INSTANCE_PATH,
      handler: (request: OculusRequest, reply: OculusReply) => {
        const challenge = request.query.challenge;
        if (
          request.host !== ownHost ||
          typeof challenge !== "string" ||
          !/^[0-9a-f]{32}$/.test(challenge)
        ) {
          reply.status(404);
          return { error: "not_found" };
        }
        return { proof: instanceProof(token, challenge) };
      },
    };
    // Each site's public origin; one made while Oculus is open is added when
    // it is first opened (S-3780), as on a server it is there at once.
    const origins = new Map<string, string>();
    let starting: Promise<unknown> = Promise.resolve();
    const startSite = (siteId: string): Promise<string | undefined> => {
      const next = starting.then(async () => {
        const known = origins.get(siteId);
        if (known !== undefined) return known;
        const site = (await desktopSites(writer)).find((s) => s.id === siteId);
        if (site === undefined) return undefined;
        const ports = await assignPublicPorts([site.id], savedPublicPorts, port);
        const sitePort = ports[site.id] ?? 0;
        savedPublicPorts = { ...savedPublicPorts, ...ports };
        writeDesktopSettings(folder, { publicPorts: savedPublicPorts });
        const held = await holdPublicPorts([sitePort]);
        if (!held.held.includes(sitePort)) {
          await held.close();
          return undefined;
        }
        const origin = publicOriginFor(sitePort);
        try {
          // A server of its own that only this port reaches; the jobs that run
          // now and then stay with the first.
          const own = await build([{ siteId, origin }], false);
          late.push({ app: own, held });
          await own.ready();
          held.attach(own.server, { listening: false });
        } catch (error) {
          await held.close();
          throw error;
        }
        origins.set(siteId, origin);
        out(`Public site "${site.name}": ${origin}/`);
        return origin;
      });
      starting = next.catch(() => undefined);
      return next;
    };
    const build = (sites: readonly { siteId: string; origin: string }[], housekeeping = true) => {
      const serverEnv: Record<string, string | undefined> = {
        ...env,
        ...desktopBackupSettings(env, url, ownerUrl),
        OCULUS_FILES_DIR: filesDir,
        NODE_ENV: "development",
        [ORIGINS_ENV]: [origin, ...sites.map((s) => s.origin)].join(","),
        [ADMIN_ORIGIN_ENV]: origin,
        [SECRET_KEY_VARIABLE]: key,
        [PUBLIC_SITES_ENV]:
          sites.length === 0 ? undefined : sites.map((s) => `${s.origin}=${s.siteId}`).join(","),
        [PUBLIC_DATABASE_URL_ENV]: sites.length === 0 ? undefined : publicUrl,
        OCULUS_TRUSTED_PROXY: undefined,
        OCULUS_CLIENT_ADDRESS: undefined,
      };
      const withPublic = sites.length > 0 && publicDb !== undefined;
      if (withPublic) {
        countsDb ??= openDatabase(url, { applicationName: "oculus-desktop-counts", max: 1 });
      }
      return buildAdminServer({
        db: writer,
        env: serverEnv,
        // T-105b (D-216): no code for someone without a set-up, on a
        // database carrying the owner's desktop mark (checked again there).
        desktop: true,
        // S-3760 (D-1510): nobody is asked to sign in, unless desktop.json says so.
        desktopOpens: !askForPassword,
        desktopNoAccount: noAccount,
        ...(housekeeping ? {} : { housekeeping: false }),
        extraRoutes:
          publicDb !== undefined && housekeeping
            ? [
                instanceRoute,
                openPublicSiteRoute({
                  db: writer,
                  ownHost,
                  origins,
                  start: startSite,
                  open: (address) => {
                    if (options.openDefault === undefined) return tryOpenDefault(address);
                    options.openDefault(address);
                    return true;
                  },
                  log: (code) => {
                    err(`Opening a public site failed (${code}).`);
                  },
                }),
              ]
            : [instanceRoute],
        ...(withPublic && publicDb !== undefined && countsDb !== undefined
          ? { publicDb, countsDb }
          : {}),
        ...(publicDb === undefined ? {} : { desktopOpensPublicSites: true }),
        ...(options.adminDir === undefined ? {} : { adminDir: options.adminDir }),
        // The last GitHub check and hidden notices survive a restart (S-143),
        // in the settings folder, readable by the person only.
        updateCheckFolder: join(folder, "update-check"),
      });
    };
    try {
      app = await build(publicSites);
    } catch (error) {
      if (publicSites.length === 0) throw error;
      // The public side's own checks (the reader, D-080): the admin starts without it.
      // A fixed line (D-109: codes only); if the cause wasn't the public
      // side, the retry below fails the same way and says so.
      const code = (error as { code?: unknown }).code;
      err(
        `The public sites are off this time; starting without them${typeof code === "string" && /^[a-z][a-z0-9_]{1,40}$/i.test(code) ? ` (${code})` : ""}.`,
      );
      publicSites = [];
      await publicListeners?.close();
      publicListeners = undefined;
      app = await build(publicSites);
    }
    await app.listen({ host: "127.0.0.1", port });
    if (publicSites.length > 0 && publicListeners !== undefined) {
      for (const s of publicSites) origins.set(s.siteId, s.origin);
      publicListeners.attach(app.server);
      for (const site of publicSites) {
        out(`Public site "${site.name}": ${site.origin}/`);
      }
    }
    const address = `${origin}/`;
    if (!setUrl(address)) {
      err("Another start of Oculus took over while this one was starting. Use its window.");
      return 1;
    }
    out(`Oculus is running at ${address}`);

    const stop = options.stopRequested?.() ?? defaultStopRequested();
    options.running?.(address);
    if (inBrowser && options.startTray !== undefined) {
      // The icon opens the browser itself, in front (S-3790).
      let first = true;
      for (let tries = 0; tries < 3; tries++) {
        tray = await options.startTray({ address, open: first });
        if (tray === undefined) break;
        first = false;
        const how = await Promise.race([tray.ended, stop.then(() => "stop" as const)]);
        if (how === "stop") {
          out("Stopping Oculus…");
          return 0;
        }
        out("The icon beside the clock went away by itself; putting it back.");
      }
      tray = undefined;
      out("Windows didn't let Oculus show its icon beside the clock, so it opens in a window.");
    }
    const browser = inBrowser && options.startTray === undefined ? undefined : findBrowser();
    let windowClosed: Promise<"closed" | "handed_off" | "failed"> | undefined;
    if (browser !== undefined) {
      const started = Date.now();
      const handOffMs = options.handOffMs ?? 3000;
      try {
        const opened = openWindow(browser, appWindowArgs(address, profile));
        window = opened;
        windowClosed = new Promise((resolve) => {
          opened.once("exit", () => {
            resolve(Date.now() - started < handOffMs ? "handed_off" : "closed");
          });
          opened.once("error", () => {
            resolve("failed");
          });
        });
      } catch {
        windowClosed = Promise.resolve("failed");
      }
      out(
        platform === "darwin"
          ? "Quit the Oculus window (Cmd+Q) to stop it."
          : "Close the Oculus window to stop it.",
      );
    }
    let outcome: "closed" | "handed_off" | "failed" | "stop" | "no_window" = "no_window";
    if (windowClosed === undefined) openDefault(address);
    else outcome = await Promise.race([windowClosed, stop.then(() => "stop" as const)]);
    if (outcome === "failed") {
      out("Couldn't open the app window; opening your browser instead.");
      window = undefined;
      openDefault(address);
    } else if (outcome === "handed_off") {
      out("The window opened in a browser that was already running.");
    }
    if (outcome !== "closed" && outcome !== "stop") {
      out(`Open ${address} in your browser. Press Ctrl+C here to stop Oculus.`);
      await stop;
      outcome = "stop";
    }
    if (outcome === "closed") window = undefined;
    out("Stopping Oculus…");
    return 0;
  } catch (error) {
    err(`Oculus did not start: ${error instanceof Error ? error.message : "unknown error"}`);
    return 1;
  } finally {
    // Whatever happened, nothing is left running: the window, the server,
    // the pool and the lock.
    try {
      tray?.close();
      window?.kill();
    } catch {
      // Already gone.
    }
    // The public ports stop taking connections first; closing the admin's
    // server ends the idle ones, and any left are ended after it.
    const publicClosed = Promise.all([
      publicListeners?.close(),
      ...late.map((l) => l.held.close()),
    ]);
    try {
      await app?.close();
      for (const l of late) await l.app.close();
    } catch {
      // Closing is best effort; the process ends next.
    }
    publicListeners?.destroy();
    for (const l of late) l.held.destroy();
    try {
      await publicClosed;
    } catch {
      // As above.
    }
    try {
      await db?.close();
      await ownerDb?.close();
      await publicDb?.close();
      await countsDb?.close();
    } catch {
      // As above.
    }
    release();
  }
}

// Through a link too: Node gives this module its real path (S-1537).
if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const program = fileURLToPath(import.meta.url);
  const how = process.argv[2];
  const code =
    how === "--hold"
      ? await holdOculus(program, process.env)
      : how === "--background" && inBackground(process.env)
        ? await startInBackground({
            program,
            folder: settingsFolder(process.platform, process.env, homedir()),
            env: process.env,
            out: (line) => {
              console.log(line);
            },
          })
        : await runDesktop({
            env: process.env,
            out: (line) => {
              console.log(line);
            },
            err: (line) => {
              console.error(line);
            },
            ...(how === "--tray"
              ? {
                  startTray: startTrayWith(),
                  running: (address: string) => {
                    process.send?.({ [RUNNING]: address }, () => undefined);
                  },
                }
              : {}),
          });
  process.exitCode = code;
}

/**
 * Whether `--background` goes to the background: on Windows, opening in the
 * browser. Settings that can't be read are for the run itself to explain.
 */
function inBackground(env: Env): boolean {
  if (process.platform !== "win32") return false;
  try {
    const folder = settingsFolder(process.platform, env, homedir());
    return opensIn(env, readDesktopSettings(folder)) === "browser";
  } catch {
    return false;
  }
}

/** The user a postgresql:// address names, if it names one (S-102). */
function userOfAddress(address: string | undefined): string | undefined {
  if (address === undefined) return undefined;
  try {
    const user = decodeURIComponent(new URL(address).username);
    return user === "" ? undefined : user;
  } catch {
    return undefined;
  }
}
