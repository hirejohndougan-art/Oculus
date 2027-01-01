/**
 * `npm run desktop:database` (T-057, D-093; on Windows
 * `node packages\api\dist\desktop-database-cli.js`, which
 * `scripts/start-oculus.cmd` runs by itself the first time): sets up
 * Oculus's database on a PostgreSQL the person installed, then runs the
 * first-time setup (T-055), so that afterwards `npm run desktop` just works.
 *
 * 1. Asks for the `postgres` account's password (never shown, kept only in
 *    memory) and connects to `OCULUS_DESKTOP_ADMIN_URL` (default
 *    `postgresql://postgres@localhost:5432/postgres`).
 * 2. Refuses if `desktop.json` already names a database, or if the server
 *    is older than PostgreSQL 15. If the database or a role exists, it
 *    is refused unless it is an unfinished earlier run's, still empty
 *    (`leftoverProblems`); then it offers to remove it and start again.
 * 3. Makes the owner, writer and public reader roles (desktop-database.ts)
 *    and the database owned by the owner, applies the migrations as the
 *    owner, and gives the writer `grantWriterRole` and the public reader
 *    `grantPublicReaderRole` (D-080: no table at all; T-071, D-109).
 * 4. Saves the roles' passwords in the pgpass file and writes
 *    `desktop.json` with the three addresses (no passwords).
 * 5. Runs the first-time setup questions (organization, site, your name,
 *    email and password).
 *
 * If anything fails after the roles or database are made, it drops what it
 * made (nothing else) so it can simply be run again.
 *
 * Run again on a database an earlier version made (no public reader in
 * `desktop.json`), it finishes the setup questions if needed and then adds
 * the public reader role only, asking for the `postgres` password again, so
 * the desktop can show the public sites (T-071).
 *
 * Exit codes: 0 done, 1 refused or failed, 2 usage.
 */
import { randomBytes } from "node:crypto";
import {
  closeSync,
  openSync,
  readFileSync,
  realpathSync,
  statSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  createDatabase,
  checkBeforeSetup,
  databaseBeforeSetup,
  describeFound,
  dropDatabase,
  grantIdentityRead,
  grantPublicReaderRole,
  grantWriterRole,
  identityGrantHint,
  isDatabaseFailure,
  markDesktopInstall,
  migrate,
  openDatabase,
  runSetupCli,
  sql,
  terminalAsk,
  type Ask,
  type Database,
  type ExpectedRoles,
} from "@oculus/db";
import {
  checkSettingsFolder,
  ensureSettingsFolder,
  readDesktopSettings,
  settingsFolder,
  writeDesktopSettings,
  DesktopError,
  type Env,
} from "./desktop.js";
import {
  addPgpassEntries,
  addressFor,
  removePgpassLines,
  DESKTOP_DATABASE,
  DESKTOP_OWNER_ROLE,
  DESKTOP_PUBLIC_ROLE,
  DESKTOP_WRITER_ROLE,
  newRolePassword,
  pgpassPath,
  pgpassTarget,
  scramVerifier,
  withPassword,
} from "./desktop-database.js";

type Line = (line: string) => void;

export const ADMIN_URL_VARIABLE = "OCULUS_DESKTOP_ADMIN_URL";
const DEFAULT_ADMIN_URL = "postgresql://postgres@localhost:5432/postgres";

export interface DesktopDatabaseOptions {
  /** The user id the settings folder must belong to (tests; default this process's). */
  uid?: number;
  env: Env;
  ask: Ask;
  out: Line;
  err: Line;
  platform?: NodeJS.Platform;
  home?: string;
  /** Names (tests run several on one server). */
  names?: { database: string; owner: string; writer: string; reader?: string };
  /** Called once the last question is answered. */
  finished?: () => void;
}

function scrub(line: string, secrets: readonly string[]): string {
  let result = line;
  for (const secret of secrets) {
    if (secret.length >= 4) {
      result = result.split(secret).join("[hidden]");
      result = result.split(encodeURIComponent(secret)).join("[hidden]");
    }
  }
  return result;
}

/**
 * Runs one of this file's own statements with up to two `%I`/`%L` values,
 * quoted by the server's format(): names can't be query parameters, so the
 * values travel as transaction settings.
 */
async function formatted(
  db: Database,
  statement: string,
  values: readonly string[],
): Promise<void> {
  if (values.length < 1 || values.length > 2) throw new TypeError("one or two values");
  await db.transaction(async (tx) => {
    await tx.rows(sql`SELECT set_config('oculus.desktop_statement', ${statement}, true),
                             set_config('oculus.desktop_v0', ${values[0] ?? ""}, true),
                             set_config('oculus.desktop_v1', ${values[1] ?? ""}, true)`);
    await tx.execute(
      values.length === 1
        ? sql`DO $$ BEGIN
            EXECUTE format(current_setting('oculus.desktop_statement'),
                           current_setting('oculus.desktop_v0'));
          END $$`
        : sql`DO $$ BEGIN
            EXECUTE format(current_setting('oculus.desktop_statement'),
                           current_setting('oculus.desktop_v0'),
                           current_setting('oculus.desktop_v1'));
          END $$`,
    );
  });
}

/**
 * The exit code when only the public sites' reader couldn't be added to a
 * database an earlier version made (T-071): Oculus itself works as before,
 * so the Windows start script goes on to start it (T-071 review).
 */
export const READER_ONLY_FAILED = 5;

const ALREADY_SET_UP = "Oculus's database is already set up. Nothing to do.";

/** The lock file that keeps two runs of the helper apart (Stage 2 review of S-034d). */
export const SETUP_LOCK = "desktop-database.lock";

/** A lock older than this is taken over whatever process ID it names. */
const STALE_LOCK_MS = 12 * 60 * 60 * 1000;

/**
 * Takes the settings folder's setup lock: a file made only if it isn't
 * there (`wx`), holding this process's ID. One left by a process that has
 * ended is taken over; one held by a running process isn't, so a second
 * window (`start-oculus.cmd` double-clicked on first run) can't take the
 * first one's fresh database for a leftover and drop it. Returns the
 * release, or undefined when another run holds it.
 */
export function takeSetupLock(folder: string): (() => void) | undefined {
  const path = join(folder, SETUP_LOCK);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, "wx", 0o600);
      try {
        writeSync(fd, String(process.pid));
      } finally {
        closeSync(fd);
      }
      return () => {
        try {
          unlinkSync(path);
        } catch {
          // Already gone: nothing to release.
        }
      };
    } catch (error) {
      if ((error as { code?: unknown }).code !== "EEXIST") throw error;
      let holder: number;
      let ageMs: number;
      try {
        holder = Number(readFileSync(path, "utf8").trim());
        ageMs = Date.now() - statSync(path).mtimeMs;
      } catch {
        // Unreadable: taken as held.
        return undefined;
      }
      // A run never takes this long: an old lock (its process ID perhaps
      // reused since) is taken over, and so is one with no ID in it (a run
      // stopped before writing it) once a minute has passed.
      const old = ageMs > STALE_LOCK_MS;
      const unwritten = !(Number.isSafeInteger(holder) && holder > 0);
      if (unwritten && ageMs < 60_000) return undefined;
      if (!old && !unwritten && holder !== process.pid) {
        try {
          process.kill(holder, 0);
          return undefined;
        } catch (signal) {
          // EPERM: running, someone else's. Anything else: ended.
          if ((signal as { code?: unknown }).code === "EPERM") return undefined;
        }
      }
      try {
        unlinkSync(path);
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/** Runs the helper; returns the exit code. One run at a time per settings folder. */
export async function runDesktopDatabase(called: DesktopDatabaseOptions): Promise<number> {
  // `finished` runs at most once, whichever path calls it (T-071 review).
  let finishedCalled = false;
  const options: DesktopDatabaseOptions = {
    ...called,
    finished: () => {
      if (finishedCalled) return;
      finishedCalled = true;
      called.finished?.();
    },
  };
  const platform = options.platform ?? process.platform;
  const home = options.home ?? homedir();
  let release: (() => void) | undefined;
  try {
    const folder = settingsFolder(platform, options.env, home);
    ensureSettingsFolder(folder);
    release = takeSetupLock(folder);
    if (release === undefined) {
      options.err(
        `Another window is already setting up Oculus's database. Finish or close it, then run this again. If no other window is open, delete ${join(folder, SETUP_LOCK)} and try again. Nothing was changed.`,
      );
      return 1;
    }
  } catch (error) {
    if (!(error instanceof DesktopError)) throw error;
    // The run itself says what's wrong with the folder.
  }
  try {
    return await runUnlocked(options);
  } finally {
    release?.();
  }
}

async function runUnlocked(options: DesktopDatabaseOptions): Promise<number> {
  const { env, ask } = options;
  const platform = options.platform ?? process.platform;
  const home = options.home ?? homedir();
  const given = options.names ?? {
    database: DESKTOP_DATABASE,
    owner: DESKTOP_OWNER_ROLE,
    writer: DESKTOP_WRITER_ROLE,
  };
  const names = { ...given, reader: given.reader ?? DESKTOP_PUBLIC_ROLE };
  const secrets: string[] = [];
  const out: Line = (line) => {
    options.out(scrub(line, secrets));
  };
  const err: Line = (line) => {
    options.err(scrub(line, secrets));
  };

  let folder: string;
  try {
    folder = settingsFolder(platform, env, home);
    ensureSettingsFolder(folder);
    // An acceptance by the computer's administrator is said at every start (S-088b).
    for (const note of checkSettingsFolder(folder, platform, options.uid)) err(note);
    const settings = readDesktopSettings(folder);
    if (settings.ownerDatabaseUrl !== undefined) {
      // Made by an earlier run: finish its setup questions if they weren't.
      const finished = settings.publicDatabaseUrl === undefined ? undefined : options.finished;
      const code = await resume(
        folder,
        settings.ownerDatabaseUrl,
        env,
        ask,
        settings.publicDatabaseUrl === undefined
          ? (line) => {
              // The reader is added next: "Nothing to do" would be wrong.
              if (line !== ALREADY_SET_UP) out(line);
            }
          : out,
        err,
        finished,
        // The roles the earlier run made, as desktop.json names them (S-102).
        expectedRoles(settings.databaseUrl, settings.publicDatabaseUrl),
      );
      if (code !== 0 || settings.publicDatabaseUrl !== undefined) {
        options.finished?.();
        return code;
      }
      // Made before the public sites came to the desktop (T-071): add their reader.
      const added = await addPublicReader({
        env,
        ask,
        out,
        err,
        secrets,
        folder,
        ownerAddress: settings.ownerDatabaseUrl,
        reader: names.reader,
        pgpassFile: pgpassPath(platform, env, home),
      });
      options.finished?.();
      return added;
    }
    if (settings.databaseUrl !== undefined) {
      err(`${folder} already names a database for Oculus. Nothing was changed.`);
      return 1;
    }
  } catch (error) {
    if (error instanceof DesktopError) {
      err(error.message);
      return 1;
    }
    throw error;
  }

  const adminBase = env[ADMIN_URL_VARIABLE] ?? DEFAULT_ADMIN_URL;
  let adminUser: string;
  try {
    const parsed = new URL(adminBase);
    if (!/^postgres(ql)?:$/.test(parsed.protocol) || parsed.password !== "") throw new Error();
    adminUser = decodeURIComponent(parsed.username) || "postgres";
  } catch {
    err(`${ADMIN_URL_VARIABLE} must be a postgresql:// address with no password in it.`);
    return 2;
  }
  out("This sets up Oculus's database on your PostgreSQL. It asks for the password you chose");
  out(
    `for the "${adminUser}" account when you installed PostgreSQL. It's used once and not saved.`,
  );
  const adminPassword = await ask(`Password for "${adminUser}": `, { secret: true });
  if (adminPassword === undefined) {
    err("No password was given. Nothing was changed.");
    return 1;
  }
  if (adminPassword !== "") secrets.push(adminPassword);
  const adminUrl = adminPassword === "" ? adminBase : withPassword(adminBase, adminPassword);

  let admin: Database;
  try {
    admin = openDatabase(adminUrl, { applicationName: "oculus-desktop-database", max: 1 });
  } catch {
    err(`${ADMIN_URL_VARIABLE} is not a usable postgresql:// address.`);
    return 2;
  }
  const ownerPassword = newRolePassword();
  const writerPassword = newRolePassword();
  const readerPassword = newRolePassword();
  secrets.push(ownerPassword, writerPassword, readerPassword);
  const ownerAddress = addressFor(adminBase, names.owner, names.database);
  const writerAddress = addressFor(adminBase, names.writer, names.database);
  const readerAddress = addressFor(adminBase, names.reader, names.database);
  let made = false;
  let added: string[] = [];
  const pgpassFile = pgpassPath(platform, env, home);
  try {
    let version: number;
    try {
      const [row] = await admin.rows<{ v: string }>(
        sql`SELECT current_setting('server_version_num') AS v`,
      );
      version = Number(row?.v ?? 0);
    } catch {
      err(
        `Couldn't sign in to PostgreSQL as "${adminUser}". Check the password, and that PostgreSQL is running. Nothing was changed.`,
      );
      return 1;
    }
    if (version < 150_000) {
      err("Oculus needs PostgreSQL 15 or newer. Nothing was changed.");
      return 1;
    }
    const existing = await admin.rows<{ what: string }>(sql`
      SELECT 'database ' || datname AS what FROM pg_database WHERE datname = ${names.database}
      UNION ALL
      SELECT 'role ' || rolname FROM pg_roles
      WHERE rolname IN (${names.owner}, ${names.writer}, ${names.reader})`);
    if (existing.length > 0) {
      const listed = existing.map((r) => r.what).join(" and ");
      const adminInDatabase =
        adminPassword === ""
          ? addressFor(adminBase, adminUser, names.database)
          : withPassword(addressFor(adminBase, adminUser, names.database), adminPassword);
      const problems = await leftoverProblems(admin, adminInDatabase, adminUser, names);
      if (problems.length > 0) {
        err(
          `PostgreSQL already has ${listed}, and ${problems.join("; ")}. Nothing was changed. If it's from an earlier try, remove it in pgAdmin (or ask for help) and run this again.`,
        );
        return 1;
      }
      out(
        `PostgreSQL already has ${listed}, left by an earlier try that didn't finish. Nothing is in ${existing.some((r) => r.what.startsWith("database ")) ? "it" : "them"} yet.`,
      );
      const answer = await ask("Remove it and start again? Type yes to remove it: ", {
        secret: false,
      });
      if (answer?.trim().toLowerCase() !== "yes") {
        err(`Nothing was changed. Remove ${listed} in pgAdmin, or run this again and type yes.`);
        return 1;
      }
      try {
        // Checked again now the person has answered: what was found may
        // have changed while the question waited.
        const again = await leftoverProblems(admin, adminInDatabase, adminUser, names);
        if (again.length > 0) {
          err(
            `${listed} changed while you were answering (${again.join("; ")}). Nothing was changed.`,
          );
          return 1;
        }
        await removeLeftovers(admin, adminUrl, names);
      } catch {
        err(
          `Couldn't remove ${listed}. In pgAdmin, remove the database "${names.database}" and the roles "${names.owner}", "${names.writer}" and "${names.reader}" before trying again.`,
        );
        return 1;
      }
      out("Removed. Starting again…");
    }

    made = true;
    out("Making Oculus's database…");
    await formatted(admin, "CREATE ROLE %I LOGIN PASSWORD %L", [
      names.owner,
      scramVerifier(ownerPassword),
    ]);
    await formatted(admin, "CREATE ROLE %I LOGIN PASSWORD %L", [
      names.writer,
      scramVerifier(writerPassword),
    ]);
    await formatted(admin, "CREATE ROLE %I LOGIN PASSWORD %L", [
      names.reader,
      scramVerifier(readerPassword),
    ]);
    // CREATE DATABASE can't run in a transaction block: createDatabase
    // checks the name; then it's handed to the owner.
    await createDatabase(adminUrl, names.database);
    await formatted(admin, "ALTER DATABASE %I OWNER TO %I", [names.database, names.owner]);

    const ownerUrl = withPassword(ownerAddress, ownerPassword);
    await migrate({ connectionString: ownerUrl, log: () => undefined });
    const owner = openDatabase(ownerUrl, { applicationName: "oculus-desktop-database", max: 1 });
    try {
      await owner.transaction(async (tx) => {
        await grantWriterRole(tx, names.writer);
        // The public sites' reader (D-080): USAGE on the schema and nothing else.
        await grantPublicReaderRole(tx, names.reader);
      });
    } finally {
      await owner.close();
    }
    // The purge of removed files needs the writer to read the cluster's
    // system identifier (S-052): granted as the administrator, in Oculus's
    // database; if it can't be, one line, and setup goes on.
    const adminHere = openDatabase(
      adminPassword === ""
        ? addressFor(adminBase, adminUser, names.database)
        : withPassword(addressFor(adminBase, adminUser, names.database), adminPassword),
      { applicationName: "oculus-desktop-database", max: 1 },
    );
    try {
      const readable = await adminHere
        .transaction((tx) => grantIdentityRead(tx, names.writer))
        .catch(() => false);
      if (!readable) out(identityGrantHint(names.writer));
    } finally {
      await adminHere.close();
    }

    const target = pgpassTarget(ownerAddress);
    added = addPgpassEntries(pgpassFile, [
      { ...target, database: names.database, user: names.owner, password: ownerPassword },
      { ...target, database: names.database, user: names.writer, password: writerPassword },
      { ...target, database: names.database, user: names.reader, password: readerPassword },
    ]);
    // Last: once desktop.json names the database, a later run resumes instead of starting over.
    writeDesktopSettings(folder, {
      databaseUrl: writerAddress,
      ownerDatabaseUrl: ownerAddress,
      publicDatabaseUrl: readerAddress,
    });
    out(
      `Done. The new accounts' passwords are in ${pgpassFile}; Oculus's settings are in ${folder}.`,
    );
    made = false; // Kept from here on, whatever setup does.
  } catch (error) {
    err(
      `Setting up the database failed: ${error instanceof Error ? error.message : "unknown error"}`,
    );
    if (made) {
      await undo(admin, adminUrl, names, err);
      try {
        removePgpassLines(pgpassFile, added);
      } catch {
        err(
          `Couldn't take the new lines back out of ${pgpassFile}; they name accounts that no longer exist.`,
        );
      }
    }
    return 1;
  } finally {
    await admin.close();
  }

  return firstSetup(
    folder,
    withPassword(ownerAddress, ownerPassword),
    env,
    ask,
    out,
    err,
    options.finished,
    { writer: names.writer, reader: names.reader },
  );
}

/** The user an address names, if it names one. */
function userOf(address: string | undefined): string | undefined {
  if (address === undefined) return undefined;
  try {
    const user = decodeURIComponent(new URL(address).username);
    return user === "" ? undefined : user;
  } catch {
    return undefined;
  }
}

/** The writer and reader desktop.json's addresses name (S-102). */
function expectedRoles(writerAddress?: string, readerAddress?: string): ExpectedRoles {
  const writer = userOf(writerAddress);
  const reader = userOf(readerAddress);
  return {
    ...(writer === undefined ? {} : { writer }),
    ...(reader === undefined ? {} : { reader }),
  };
}

/** Answers the question about signing in, instead of typing it: yes or no. */
export const SIGN_IN_VARIABLE = "OCULUS_SETUP_SIGN_IN";

/** The address of the one person where nobody has an account; no mail reaches it (RFC 2606). */
export const NO_ACCOUNT_EMAIL = "this-computer@oculus.invalid";

/** Whether Oculus should ask people to sign in here (S-3790); undefined if it isn't answered. */
async function asksToSignIn(env: Env, ask: Ask, out: Line): Promise<boolean | undefined> {
  const read = (text: string): boolean | undefined =>
    /^(y|yes)$/i.test(text.trim()) ? true : /^(n|no|)$/i.test(text.trim()) ? false : undefined;
  const given = env[SIGN_IN_VARIABLE];
  if (given !== undefined && given.trim() !== "") {
    const answer = read(given);
    if (answer !== undefined) return answer;
  }
  out("Should Oculus ask you to sign in on this computer?");
  out("- Yes: you make an account now, and type its password each time Oculus opens.");
  out("- No: Oculus just opens. Anyone using this computer as you can open it.");
  for (let tries = 0; tries < 3; tries++) {
    const typed = await ask("Ask to sign in? (yes or no; press Enter for no): ", { secret: false });
    if (typed === undefined) return undefined;
    const answer = read(typed);
    if (answer !== undefined) return answer;
    out("Type yes or no.");
  }
  return undefined;
}

/** The first-time setup questions (T-055), as the owner. */
async function firstSetup(
  folder: string,
  ownerUrl: string,
  env: Env,
  ask: Ask,
  out: Line,
  err: Line,
  finished: (() => void) | undefined,
  roles: ExpectedRoles,
): Promise<number> {
  out("");
  out("Now the first-time setup.");
  const signIn = await asksToSignIn(env, ask, out);
  if (signIn === undefined) {
    err("Setup stopped: the question wasn't answered. The database is kept; run this again.");
    return 2;
  }
  // Before the account is made, so a stop in between never leaves a password
  // nobody knows being asked for. With no account it is thrown away here.
  writeDesktopSettings(folder, { noAccount: !signIn, askForPassword: signIn });
  const code = await runSetupCli(
    { ...env, OCULUS_DATABASE_URL: ownerUrl },
    ask,
    out,
    err,
    finished,
    undefined,
    // The writer got its grant above; the owner doesn't need one. Its
    // grants and the reader's are expected (S-102); anyone else's are not.
    {
      identityGrant: false,
      roles,
      ...(signIn
        ? {}
        : {
            noAccount: {
              email: NO_ACCOUNT_EMAIL,
              password: randomBytes(32).toString("base64url"),
            },
          }),
    },
  );
  // A desktop install's database (T-105b, D-216): two-step sign-in is
  // optional here. Only the owner can make this mark; setup and a server
  // install never do. After setup, whose check wants the tables empty.
  if (code === 0 && (await markDesktop(ownerUrl, err)) === undefined) return 1;
  out("");
  out(
    code === 0
      ? "All set. Start Oculus with `npm run desktop` (on Windows, double-click scripts\\start-oculus.cmd)."
      : "The database is kept. Run this again (on Windows, double-click scripts\\start-oculus.cmd) to answer the setup questions.",
  );
  return code;
}

/** An earlier run made the database: finish the setup questions if they weren't answered. */
async function resume(
  folder: string,
  ownerAddress: string,
  env: Env,
  ask: Ask,
  out: Line,
  err: Line,
  finished: (() => void) | undefined,
  roles: ExpectedRoles,
): Promise<number> {
  let owner: Database;
  try {
    owner = openDatabase(ownerAddress, { applicationName: "oculus-desktop-database", max: 1 });
  } catch {
    err('"ownerDatabaseUrl" in desktop.json is not a usable postgresql:// address.');
    return 1;
  }
  let state: "empty" | "set_up" | "other";
  let reason: string | undefined;
  let found: string[];
  try {
    ({
      state,
      reason,
      found = [],
    } = await checkBeforeSetup(owner, undefined, undefined, {
      roles,
    }));
  } catch (error) {
    // Only a failure to reach it is "can't reach" (S-102).
    err(
      isDatabaseFailure(error)
        ? "Can't reach Oculus's database. Check that PostgreSQL is running and that your pgpass file still has the oculus_owner line."
        : `Checking Oculus's database failed: ${error instanceof Error ? error.message : "unknown error"}. Nothing was changed.`,
    );
    return 1;
  } finally {
    await owner.close();
  }
  if (state === "set_up") {
    // A desktop database made before T-105b: it gets the mark now (D-216).
    const marked = await markDesktop(ownerAddress, err);
    if (marked === undefined) return 1;
    if (marked) {
      out(
        "Two-step sign-in is now optional on this computer: people who haven't set it up sign in with their password alone. Anyone who set it up keeps using it until they turn it off.",
      );
    }
    out(ALREADY_SET_UP);
    return 0;
  }
  if (state === "other") {
    err(
      reason === "migrations_mismatch"
        ? "The database desktop.json names has Oculus's migration table, but its migrations don't match this release's (an unfinished install from another release, or changed migration files). Nothing was changed. Make a new database for Oculus, or use the release that made this one."
        : found.length > 0
          ? `The database desktop.json names has Oculus's migrations, but also things those migrations don't make, or one of Oculus's own was changed. Nothing was changed. Make a new database for Oculus. ${describeFound(found)}`
          : "The database desktop.json names isn't an Oculus database. Nothing was changed.",
    );
    return 1;
  }
  out("Oculus's database is made, but the first-time setup wasn't finished.");
  return firstSetup(folder, ownerAddress, env, ask, out, err, finished, roles);
}

/**
 * Marks the database desktop.json names as a desktop install's (T-105b,
 * D-216), as its owner: true if the mark is new, false if it was there,
 * undefined (said) if the database couldn't be reached.
 */
async function markDesktop(ownerAddress: string, err: Line): Promise<boolean | undefined> {
  let owner: Database;
  try {
    owner = openDatabase(ownerAddress, { applicationName: "oculus-desktop-database", max: 1 });
  } catch {
    err('"ownerDatabaseUrl" in desktop.json is not a usable postgresql:// address.');
    return undefined;
  }
  try {
    return await markDesktopInstall(owner);
  } catch (error) {
    err(
      isDatabaseFailure(error)
        ? "Can't reach Oculus's database. Check that PostgreSQL is running and that your pgpass file still has the oculus_owner line."
        : `Marking Oculus's database as this computer's failed: ${error instanceof Error ? error.message : "unknown error"}.`,
    );
    return undefined;
  } finally {
    await owner.close();
  }
}

/**
 * Why roles of these names aren't simply ones this command made, or none
 * when each that exists is a plain LOGIN role (no superuser, CREATEROLE,
 * CREATEDB, REPLICATION or BYPASSRLS; no memberships either way) that owns
 * or holds rights on nothing in any database but `database` (`pg_shdepend`
 * covers every database of the cluster). `found`: how many of them exist.
 */
async function roleProblems(
  admin: Database,
  database: string,
  roleNames: readonly string[],
): Promise<{ problems: string[]; found: number }> {
  const problems: string[] = [];
  const roles = await admin.rows<{ name: string; plain: boolean; members: boolean }>(sql`
    SELECT r.rolname AS name,
           r.rolcanlogin AND NOT (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb
                                  OR r.rolreplication OR r.rolbypassrls) AS plain,
           EXISTS (SELECT 1 FROM pg_auth_members m
                   WHERE m.member = r.oid OR m.roleid = r.oid) AS members
    FROM pg_roles r WHERE r.rolname = ANY (${[...roleNames]}::text[]) ORDER BY r.rolname`);
  for (const role of roles) {
    if (!role.plain) problems.push(`the role "${role.name}" has more than Oculus gives it`);
    if (role.members)
      problems.push(`the role "${role.name}" is a member of a group, or has members`);
  }
  // Anything a role owns or has rights on, in any database, other than
  // Oculus's database itself and what is inside it (dropped with it).
  const elsewhere = await admin.rows<{ name: string }>(sql`
    WITH oculus AS (SELECT (SELECT oid FROM pg_database WHERE datname = ${database}) AS oid)
    SELECT DISTINCT a.rolname AS name
    FROM pg_shdepend d JOIN pg_roles a ON a.oid = d.refobjid, oculus
    WHERE d.refclassid = 'pg_authid'::regclass
      AND a.rolname = ANY (${[...roleNames]}::text[])
      AND d.deptype <> 'p'
      -- With no Oculus database, oculus.oid is null and nothing is excused.
      AND NOT (d.dbid = 0 AND d.classid = 'pg_database'::regclass
               AND d.objid IS NOT DISTINCT FROM oculus.oid)
      AND d.dbid IS DISTINCT FROM oculus.oid
    ORDER BY 1`);
  for (const role of elsewhere) {
    problems.push(`the role "${role.name}" owns or has rights on things outside "${database}"`);
  }
  return { problems, found: roles.length };
}

/**
 * Why what PostgreSQL already has under Oculus's names isn't simply an
 * earlier, unfinished run's (S-034d, item 10), or [] when it is and can be
 * removed: a run killed after making the roles and before writing
 * desktop.json leaves them, and possibly a database with no people in it.
 *
 * - Each role that exists must be a plain LOGIN role, as this command
 *   makes them (no superuser, CREATEROLE, CREATEDB, REPLICATION or
 *   BYPASSRLS; no memberships either way), and own or hold rights on
 *   nothing in any database but Oculus's own (`pg_shdepend` covers every
 *   database of the cluster).
 * - The database, if it exists, must belong to the owner role or to the
 *   administrator (a run stopped before handing it over), have no one else
 *   connected, and be `empty` by the setup's own check (S-031): nothing in
 *   it, or only this release's migrations and no people. A database alone,
 *   with neither role and owned by the administrator, isn't taken as a
 *   leftover: it may be the person's own.
 */
async function leftoverProblems(
  admin: Database,
  adminInDatabase: string,
  adminUser: string,
  names: { database: string; owner: string; writer: string; reader: string },
): Promise<string[]> {
  // The public sites' reader too (T-071's Stage 2 review): a run stopped
  // after making the roles leaves all three.
  const { problems, found: roles } = await roleProblems(admin, names.database, [
    names.owner,
    names.writer,
    names.reader,
  ]);
  const [database] = await admin.rows<{ owner: string }>(sql`
    SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = ${names.database}`);
  if (database !== undefined) {
    if (roles === 0 && database.owner !== names.owner) {
      problems.push(`the database "${names.database}" may be someone's own`);
    } else if (database.owner !== names.owner && database.owner !== adminUser) {
      problems.push(`the database "${names.database}" belongs to "${database.owner}"`);
    }
    const [others] = await admin.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname = ${names.database} AND pid <> pg_backend_pid()`);
    if ((others?.n ?? 0) > 0) problems.push(`something is connected to "${names.database}"`);
    if (problems.length === 0) {
      const inside = openDatabase(adminInDatabase, {
        applicationName: "oculus-desktop-database",
        max: 1,
      });
      try {
        // An earlier run of this command grants the writer and reader
        // their rights before it stops (S-102): those are expected.
        const state = await databaseBeforeSetup(inside, undefined, {
          roles: { writer: names.writer, reader: names.reader },
        });
        if (state !== "empty") problems.push(`the database "${names.database}" isn't empty`);
      } catch {
        problems.push(`the database "${names.database}" couldn't be checked`);
      } finally {
        await inside.close();
      }
    }
  }
  return problems;
}

/** Drops an earlier run's leftovers, once `leftoverProblems` found none. */
async function removeLeftovers(
  admin: Database,
  adminUrl: string,
  names: { database: string; owner: string; writer: string; reader: string },
): Promise<void> {
  await dropDatabase(adminUrl, names.database);
  // The reader's one right (USAGE on the schema) went with the database.
  await formatted(admin, "DROP ROLE IF EXISTS %I", [names.reader]);
  await formatted(admin, "DROP ROLE IF EXISTS %I", [names.writer]);
  await formatted(admin, "DROP ROLE IF EXISTS %I", [names.owner]);
}

/** Drops what this run made, so it can be run again. */
async function undo(
  admin: Database,
  adminUrl: string,
  names: { database: string; owner: string; writer: string; reader: string },
  err: Line,
): Promise<void> {
  try {
    const [exists] = await admin.rows(
      sql`SELECT 1 FROM pg_database WHERE datname = ${names.database}`,
    );
    if (exists !== undefined) await dropDatabase(adminUrl, names.database);
    await formatted(admin, "DROP ROLE IF EXISTS %I", [names.reader]);
    await formatted(admin, "DROP ROLE IF EXISTS %I", [names.writer]);
    await formatted(admin, "DROP ROLE IF EXISTS %I", [names.owner]);
    err("What was made has been removed; you can run this again.");
  } catch {
    err(
      `Couldn't remove what was made. In pgAdmin, remove the database "${names.database}" and the roles "${names.owner}", "${names.writer}" and "${names.reader}" before trying again.`,
    );
  }
}

/**
 * Whether `admin` and the database at `ownerAddress` are on the same running
 * PostgreSQL server (same port and start time; the database may differ).
 * A connection that can't be made counts as "no".
 */
export async function sameServer(admin: Database, ownerAddress: string): Promise<boolean> {
  let owner: Database | undefined;
  try {
    owner = openDatabase(ownerAddress, { applicationName: "oculus-desktop-database", max: 1 });
    const where = sql`SELECT pg_postmaster_start_time()::text AS t, current_setting('port') AS p`;
    const [x] = await admin.rows<{ t: string; p: string }>(where);
    const [y] = await owner.rows<{ t: string; p: string }>(where);
    return x?.t !== undefined && x.t === y?.t && x.p === y.p;
  } catch {
    return false;
  } finally {
    await owner?.close();
  }
}

/**
 * Adds the public reader role to a database an earlier version made (T-071,
 * D-109): asks for the `postgres` password once, makes the role (refusing
 * if it exists), gives it `grantPublicReaderRole` as the owner (through
 * pgpass), saves its password in pgpass and its address in `desktop.json`.
 * If anything fails, the role and its pgpass line are removed again.
 */
async function addPublicReader(input: {
  env: Env;
  ask: Ask;
  out: Line;
  err: Line;
  secrets: string[];
  folder: string;
  ownerAddress: string;
  reader: string;
  pgpassFile: string;
}): Promise<number> {
  const { env, ask, out, err } = input;
  const adminBase = env[ADMIN_URL_VARIABLE] ?? DEFAULT_ADMIN_URL;
  let adminUser: string;
  try {
    const parsed = new URL(adminBase);
    if (!/^postgres(ql)?:$/.test(parsed.protocol) || parsed.password !== "") throw new Error();
    adminUser = decodeURIComponent(parsed.username) || "postgres";
  } catch {
    err(`${ADMIN_URL_VARIABLE} must be a postgresql:// address with no password in it.`);
    return READER_ONLY_FAILED;
  }
  out("");
  out("Oculus can now show your public sites on this computer too. That needs one more");
  out(
    `PostgreSQL account, which can only read what the public may see. It asks once more for the "${adminUser}" password (used once, not saved).`,
  );
  const adminPassword = await ask(`Password for "${adminUser}": `, { secret: true });
  if (adminPassword === undefined) {
    err(
      "No password was given. Nothing was changed; Oculus works as before, without public sites.",
    );
    return READER_ONLY_FAILED;
  }
  if (adminPassword !== "") input.secrets.push(adminPassword);
  const adminUrl = adminPassword === "" ? adminBase : withPassword(adminBase, adminPassword);
  let admin: Database;
  try {
    admin = openDatabase(adminUrl, { applicationName: "oculus-desktop-database", max: 1 });
  } catch {
    err(`${ADMIN_URL_VARIABLE} is not a usable postgresql:// address.`);
    return READER_ONLY_FAILED;
  }
  const password = newRolePassword();
  input.secrets.push(password);
  let ownerDatabase: string;
  try {
    ownerDatabase = decodeURIComponent(new URL(input.ownerAddress).pathname.slice(1));
  } catch {
    err('"ownerDatabaseUrl" in desktop.json is not a usable postgresql:// address.');
    await admin.close();
    return READER_ONLY_FAILED;
  }
  const readerAddress = addressFor(input.ownerAddress, input.reader, ownerDatabase);
  let made = false;
  let granted = false;
  let owner: Database | undefined;
  let added: string[] = [];
  try {
    try {
      await admin.rows(sql`SELECT 1`);
    } catch {
      err(
        `Couldn't sign in to PostgreSQL as "${adminUser}". Check the password, and that PostgreSQL is running. Nothing was changed.`,
      );
      return READER_ONLY_FAILED;
    }
    // S-116: roles belong to the server they are made on, and the grants go through
    // the owner's address. If the two reach different servers, the role would be made
    // in one and granted in the other, and the saved password wouldn't match.
    if (!(await sameServer(admin, input.ownerAddress))) {
      err(
        `${ADMIN_URL_VARIABLE} and "ownerDatabaseUrl" in desktop.json reach different PostgreSQL servers. Nothing was changed; Oculus works as before, without public sites. Point ${ADMIN_URL_VARIABLE} at the server Oculus's database is on, then run this again.`,
      );
      return READER_ONLY_FAILED;
    }
    const existing = await admin.rows(sql`SELECT 1 FROM pg_roles WHERE rolname = ${input.reader}`);
    if (existing.length > 0) {
      // Left by an earlier add that was stopped before desktop.json was
      // written (T-071's Stage 2 review)? Only if it is a plain role with
      // rights nowhere but in Oculus's own database; then, on a typed yes,
      // its one right is taken back and it is made again. Anything else is
      // someone's own and is left alone.
      const { problems } = await roleProblems(admin, ownerDatabase, [input.reader]);
      if (problems.length > 0) {
        err(
          `PostgreSQL already has the role ${input.reader}, and ${problems.join("; ")}. Nothing was changed; Oculus works as before, without public sites.`,
        );
        return READER_ONLY_FAILED;
      }
      out(
        `PostgreSQL already has the role ${input.reader}, left by an earlier try that didn't finish. It can only read what the public may see.`,
      );
      const answer = await ask("Remove it and make it again? Type yes to remove it: ", {
        secret: false,
      });
      if (answer?.trim().toLowerCase() !== "yes") {
        err("Nothing was changed; Oculus works as before, without public sites.");
        return READER_ONLY_FAILED;
      }
      const again = await roleProblems(admin, ownerDatabase, [input.reader]);
      if (again.problems.length > 0) {
        err(`The role ${input.reader} changed while you were answering. Nothing was changed.`);
        return READER_ONLY_FAILED;
      }
      const asOwner = openDatabase(input.ownerAddress, {
        applicationName: "oculus-desktop-database",
        max: 1,
      });
      try {
        // A role that holds a privilege can't be dropped.
        await formatted(asOwner, "REVOKE USAGE ON SCHEMA public FROM %I", [input.reader]);
      } finally {
        await asOwner.close();
      }
      await formatted(admin, "DROP ROLE %I", [input.reader]);
    }
    await formatted(admin, "CREATE ROLE %I LOGIN PASSWORD %L", [
      input.reader,
      scramVerifier(password),
    ]);
    // Only now is the role this run's to remove (a failed CREATE made nothing,
    // and a role of that name made meanwhile by someone else isn't ours).
    made = true;
    owner = openDatabase(input.ownerAddress, {
      applicationName: "oculus-desktop-database",
      max: 1,
    });
    await owner.transaction(async (tx) => {
      await grantPublicReaderRole(tx, input.reader);
    });
    granted = true;
    added = addPgpassEntries(input.pgpassFile, [
      { ...pgpassTarget(readerAddress), database: ownerDatabase, user: input.reader, password },
    ]);
    writeDesktopSettings(input.folder, { publicDatabaseUrl: readerAddress });
    made = false;
    out("Done. Start Oculus as usual; it shows each site's public side too.");
    return 0;
  } catch (error) {
    err(
      `Adding the public sites' account failed: ${error instanceof Error ? error.message : "unknown error"}`,
    );
    if (made) {
      try {
        // The schema grant first: a role that holds a privilege can't be dropped.
        if (granted && owner !== undefined) {
          await formatted(owner, "REVOKE USAGE ON SCHEMA public FROM %I", [input.reader]);
        }
        await formatted(admin, "DROP ROLE IF EXISTS %I", [input.reader]);
        removePgpassLines(input.pgpassFile, added);
        err("What was made has been removed; Oculus works as before, and you can run this again.");
      } catch {
        err(`Couldn't remove what was made. In pgAdmin, remove the role "${input.reader}".`);
      }
    }
    return READER_ONLY_FAILED;
  } finally {
    await owner?.close();
    await admin.close();
  }
}

// Through a link too: Node gives this module its real path (S-1537).
if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const terminal = terminalAsk();
  try {
    process.exitCode = await runDesktopDatabase({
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
