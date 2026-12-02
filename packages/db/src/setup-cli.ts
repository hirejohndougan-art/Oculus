/**
 * `npm run setup` (T-055): sets up a new, empty Oculus database so it can run
 * on one computer without typing SQL. For the database named by
 * OCULUS_DATABASE_URL it applies every migration, then asks for the
 * organization's name, the first site's name, the first system admin's
 * name and email address, the organization's time zone (T-034g, D-103: it
 * decides the day access restrictions end; Enter takes this computer's, or
 * UTC) and the password (typed twice, never shown), and makes
 * them with `setUpFirstInstall` (first-setup.ts) along with a starter
 * template. It refuses, before asking anything, if the database already has
 * people or organizations, so it never runs twice.
 *
 * The answers other than the password can come from OCULUS_SETUP_ORGANIZATION,
 * OCULUS_SETUP_SITE, OCULUS_SETUP_NAME, OCULUS_SETUP_EMAIL and
 * OCULUS_SETUP_TIME_ZONE instead. The
 * password is only ever typed (or, with no terminal, read from standard
 * input), never taken from the environment or the command line. Nothing
 * printed shows the URL or the password.
 *
 * On a shared host that owns schema `public` and grants every linked user
 * rights on it (SiteGround), `OCULUS_HOST_MANAGED_SCHEMA=on` lets setup
 * accept that (D-225); after migrating it then prints the REVOKE statements
 * the host must run for the writer named in `OCULUS_WRITER_ROLE`.
 *
 * After migrating it lets the connected role read the cluster's system
 * identifier (`grantIdentityRead`, for the purge of removed files, S-052)
 * when it is allowed to; if not, it says so in one line and goes on.
 *
 * Exit codes: 0 done, 1 refused or failed, 2 usage.
 */
import { createInterface, type Interface } from "node:readline";
import { normalizeEmail } from "@oculus/core";
import { Writable } from "node:stream";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { openDatabase, type Database } from "./client.js";
import { redact, secretsOf } from "./backup-connection.js";
import {
  checkBeforeSetup,
  describeFound,
  isEmptyInstall,
  onlyExtensionsBeforeSetup,
  setUpFirstInstall,
} from "./first-setup.js";
import { migrate, MigrationError } from "./migrate.js";
import { isKnownTimeZone } from "./organization-time-zone.js";
import { DATABASE_URL_VARIABLE } from "./migrate-cli.js";
import type { ExpectedRoles } from "./catalog-fingerprint.js";
import { contentsOf } from "./backup-catalog.js";
import { HOST_WRITER_CREATE_VARIABLE, hostWriterCreateFrom } from "./host-writer-create.js";
import { createRevokesFor, grantIdentityRead, identityGrantHint } from "./roles.js";
import { sql } from "./sql.js";

type Line = (line: string) => void;

/** Asks one question; `secret` answers are not echoed. `undefined` at end of input. */
export type Ask = (question: string, options: { secret: boolean }) => Promise<string | undefined>;

const ANSWERS = [
  ["organizationName", "OCULUS_SETUP_ORGANIZATION", "Your organization's name"],
  ["siteName", "OCULUS_SETUP_SITE", "The first site's name (for example, Digital Archive)"],
  ["displayName", "OCULUS_SETUP_NAME", "Your name"],
  ["email", "OCULUS_SETUP_EMAIL", "Your email address (you sign in with it)"],
] as const;

/** Where the organization's time zone can be given instead of typed. */
export const SETUP_TIME_ZONE_VARIABLE = "OCULUS_SETUP_TIME_ZONE";

/**
 * The writer role `npm run db:grant` was given before setup ran (S-102,
 * D-205): its grants are then expected. Any other role holding anything in
 * the database, or this one holding more than the writer's grants, makes
 * setup refuse.
 */
export const SETUP_WRITER_ROLE_VARIABLE = "OCULUS_WRITER_ROLE";
/** The public sites' reader, if granted before setup (USAGE on `public` only). */
export const SETUP_READER_ROLE_VARIABLE = "OCULUS_PUBLIC_READER_ROLE";
/**
 * `on` when a shared host owns schema `public` and grants its own roles
 * rights there (D-225, SiteGround); `off` or unset otherwise. Anything else
 * is a usage error.
 */
export const HOST_MANAGED_SCHEMA_VARIABLE = "OCULUS_HOST_MANAGED_SCHEMA";

/** `OCULUS_HOST_MANAGED_SCHEMA`'s value: true, false, or undefined when it isn't `on` or `off`. */
export function hostManagedSchemaFrom(
  env: Readonly<Record<string, string | undefined>>,
): boolean | undefined {
  const value = (env[HOST_MANAGED_SCHEMA_VARIABLE] ?? "").trim().toLowerCase();
  if (value === "" || value === "off") return false;
  if (value === "on") return true;
  return undefined;
}

/** How many times a time zone Oculus doesn't know is asked for again. */
const TIME_ZONE_TRIES = 3;

const PATHS: Record<string, string> = {
  timeZone: "Time zone",
  organizationName: "Organization name",
  siteName: "Site name",
  displayName: "Your name",
  email: "Email address",
  password: "Password",
};

/** Runs the command; returns the exit code. */
export async function runSetupCli(
  env: Readonly<Record<string, string | undefined>>,
  ask: Ask,
  rawOut: Line,
  rawErr: Line,
  /** Called once every question is answered (the terminal lets go of the keyboard). */
  finished?: () => void,
  /** Runs the migration with the keyboard quiet (`terminalAsk`'s `quietWhile`, S-031). */
  quietWhile: <T>(work: () => Promise<T>) => Promise<T> = (work) => work(),
  /**
   * Whether to let the connected role read the cluster's system identifier
   * (default true; S-052): `npm run desktop:database` grants it to its
   * writer itself, as the administrator, and runs this as the owner.
   */
  setupOptions: {
    readonly identityGrant?: boolean;
    /**
     * This computer's time zone, offered as the answer Enter takes
     * (default: what Node reports); UTC is offered if the database doesn't
     * know it.
     */
    readonly systemTimeZone?: string;
    /**
     * The roles granted their rights before setup (S-102): the desktop
     * passes the writer and reader it made. Without it, the names in
     * `OCULUS_WRITER_ROLE` and `OCULUS_PUBLIC_READER_ROLE`, if set.
     */
    readonly roles?: ExpectedRoles;
  } = {},
): Promise<number> {
  const hostManagedSchema = hostManagedSchemaFrom(env);
  if (hostManagedSchema === undefined) {
    rawErr(`${HOST_MANAGED_SCHEMA_VARIABLE} must be on or off.`);
    return 2;
  }
  const hostWriterCreate = hostWriterCreateFrom(env);
  if (hostWriterCreate === undefined) {
    rawErr(`${HOST_WRITER_CREATE_VARIABLE} must be on or off.`);
    return 2;
  }
  const url = env[DATABASE_URL_VARIABLE];
  if (url === undefined || url.trim() === "") {
    rawErr(
      `${DATABASE_URL_VARIABLE} is not set. Set it to an empty database, e.g. postgresql://user@localhost:5432/oculus (put any password in ~/.pgpass or PGPASSWORD, not in a file in the repository).`,
    );
    return 2;
  }
  const secrets = secretsOf(url);
  const out: Line = (line) => {
    rawOut(redact(line, secrets));
  };
  const err: Line = (line) => {
    rawErr(redact(line, secrets));
  };
  let db: Database;
  try {
    db = openDatabase(url, { applicationName: "oculus-setup", max: 1 });
  } catch {
    err(`${DATABASE_URL_VARIABLE} is not a usable postgresql:// URL (its value is not shown).`);
    return 2;
  }
  const given = (name: string): string | undefined => {
    const value = env[name]?.trim();
    return value === undefined || value === "" ? undefined : value;
  };
  const writerRole = given(SETUP_WRITER_ROLE_VARIABLE);
  const readerRole = given(SETUP_READER_ROLE_VARIABLE);
  const roles: ExpectedRoles = setupOptions.roles ?? {
    ...(writerRole === undefined ? {} : { writer: writerRole }),
    ...(readerRole === undefined ? {} : { reader: readerRole }),
  };
  try {
    // Checked before migrating, so setup never changes a database it refuses.
    let before: "empty" | "set_up" | "other";
    let reason: string | undefined;
    let found: string[] = [];
    try {
      ({
        state: before,
        reason,
        found = [],
      } = await checkBeforeSetup(db, undefined, undefined, { roles, hostManagedSchema }));
    } catch (error) {
      err(`Setup stopped: could not check the database: ${messageOf(error)}`);
      return 1;
    }
    if (before === "set_up") {
      err(
        "Setup refused: this database is already set up (it has people or organizations). Setup only runs once, on an empty database. Sign in instead.",
      );
      return 1;
    }
    if (before === "other") {
      const extensions = await onlyExtensionsBeforeSetup(db).catch(() => false);
      err(
        reason === "migrations_mismatch"
          ? "Setup refused: this database has Oculus's migration table, but its migrations don't match this release's (an unfinished install from another release, or changed migration files). Make a new, empty database for Oculus (`createdb oculus`) and point OCULUS_DATABASE_URL at it, or use the release that made this one."
          : found.length > 0
            ? "Setup refused: this database has Oculus's migrations, but also tables, functions, triggers or other things in `public` that those migrations don't make, or one of Oculus's own was changed. Setup won't put the first system manager into it. Make a new, empty database for Oculus (`createdb oculus`) and point OCULUS_DATABASE_URL at it."
            : extensions
              ? "Setup refused: this new database already has extensions in it, so it isn't empty. A new database copies everything in `template1`, so an extension installed there is in every new database. Make Oculus's database from `template0` instead (`createdb -T template0 oculus`), or remove the extension from `template1`, and run setup again."
              : "Setup refused: this database isn't empty and isn't an Oculus database (it has tables, functions, extensions or settings of its own, or its migrations don't match this release's). Make a new, empty database for Oculus (`createdb oculus`) and point OCULUS_DATABASE_URL at it.",
      );
      // Names only (S-055): what in `public` this release's migrations don't make.
      if (found.length > 0) err(describeFound(found));
      if (found.some((f) => f.startsWith("granted to ")) && setupOptions.roles === undefined) {
        err(
          `If you gave the writer its rights with \`npm run db:grant\` before setup, name it in ${SETUP_WRITER_ROLE_VARIABLE} (and the public sites' reader in ${SETUP_READER_ROLE_VARIABLE}) and run setup again.`,
        );
      }
      if (!hostManagedSchema && (await hostOwnsPublic(db, found))) {
        err(
          `Schema \`public\` here belongs to another role than PostgreSQL's own (a shared host such as SiteGround owns it and grants it to every database user). If your host made this database that way and you can't change it, set ${HOST_MANAGED_SCHEMA_VARIABLE}=on and run setup again (D-225; docs/guide/admin/settings.md).`,
        );
      }
      return 1;
    }
    try {
      // Keys pressed while migrating aren't shown (and are never answers).
      await quietWhile(() => migrate({ connectionString: url, log: out, hostWriterCreate }));
    } catch (error) {
      if (error instanceof MigrationError) {
        err(`Setup stopped: the database could not be prepared (${error.code}): ${error.message}`);
      } else {
        err(`Setup stopped: the database could not be prepared: ${messageOf(error)}`);
      }
      return 1;
    }
    // A shared host's writer (D-225) may CREATE in the database and in
    // `public`; the server will refuse it until the host takes that away.
    if (hostManagedSchema && !hostWriterCreate && roles.writer !== undefined) {
      const revokes = await createRevokesFor(db, roles.writer).catch(() => []);
      if (revokes.length > 0) {
        out(
          `The writer (${roles.writer}) may CREATE in this database or a schema, so Oculus's server will refuse to start with it (D-067). Ask your host's support to run, as the role that granted it: ${revokes.join(" ")}`,
        );
      }
    }
    // The purge of removed files needs the cluster's system identifier
    // (S-052): granted to this role when it may; otherwise one line, and on.
    if (setupOptions.identityGrant !== false) {
      const readable = await grantIdentityRead(db).catch(() => false);
      if (!readable) {
        const [who] = await db
          .rows<{ name: string }>(sql`SELECT current_user::text AS name`)
          .catch(() => []);
        out(identityGrantHint(who?.name ?? "<the server's role>"));
      }
    }
    if (!(await isEmptyInstall(db))) {
      err(
        "Setup refused: this database is already set up (it has people or organizations). Setup only runs once, on an empty database. Sign in instead.",
      );
      return 1;
    }
    out("");
    out("Setting up Oculus. Answer a few questions; nothing is saved until the end.");
    const answers: Record<string, string> = {};
    for (const [key, variable, question] of ANSWERS) {
      const given = env[variable];
      if (given !== undefined && given.trim() !== "") {
        answers[key] = given.trim();
        out(`${question}: ${given.trim()} (from ${variable})`);
        continue;
      }
      const typed = await ask(`${question}: `, { secret: false });
      if (typed === undefined) return endOfInput(err);
      answers[key] = typed.trim();
    }
    // The organization's time zone (T-034g, D-103): checked against what
    // this PostgreSQL knows as it is answered, so a mistyped name is asked
    // for again before the password, not refused after it.
    const givenZone = env[SETUP_TIME_ZONE_VARIABLE]?.trim();
    if (givenZone !== undefined && givenZone !== "") {
      if (!(await isKnownTimeZone(db, givenZone))) {
        err(
          `Setup stopped: ${SETUP_TIME_ZONE_VARIABLE} isn't a time zone Oculus knows. Give a name like America/Chicago or Europe/London, or UTC. Nothing was saved.`,
        );
        return 1;
      }
      answers.timeZone = givenZone;
      out(`Your organization's time zone: ${givenZone} (from ${SETUP_TIME_ZONE_VARIABLE})`);
    } else {
      const here = setupOptions.systemTimeZone ?? systemTimeZone();
      const offered = (await isKnownTimeZone(db, here)) ? here : "UTC";
      out(
        "Your organization's time zone decides the day an access restriction ends. A system manager can change it later in System settings.",
      );
      for (let tries = 0; answers.timeZone === undefined; tries++) {
        if (tries >= TIME_ZONE_TRIES) {
          err("Setup stopped: no time zone Oculus knows was given. Nothing was saved.");
          return 1;
        }
        const typed = await ask(`Time zone (press Enter for ${offered}): `, { secret: false });
        if (typed === undefined) return endOfInput(err);
        const zone = typed.trim() === "" ? offered : typed.trim();
        if (await isKnownTimeZone(db, zone)) answers.timeZone = zone;
        else {
          out(
            "That isn't a time zone Oculus knows. Type a name like America/Chicago or Europe/London, or UTC.",
          );
        }
      }
    }
    out(
      "Choose a password of at least 15 characters. A few unrelated words make a good one. It is not shown as you type.",
    );
    const password = await ask("Password: ", { secret: true });
    if (password === undefined) return endOfInput(err);
    const again = await ask("Password again: ", { secret: true });
    if (again === undefined) return endOfInput(err);
    if (password !== again) {
      err("Setup stopped: the two passwords were different. Nothing was saved; run it again.");
      return 1;
    }
    finished?.();
    // Checked again as it writes, with every table locked (S-102).
    const result = await setUpFirstInstall(
      db,
      { ...answers, password },
      { check: { roles, hostManagedSchema } },
    );
    if (!result.ok) {
      const already = result.issues.some((i) => i.code === "already_set_up");
      err(already ? "Setup refused:" : "Setup stopped. Nothing was saved. Please fix:");
      for (const issue of result.issues) {
        const where = PATHS[String(issue.path[0])];
        err(`- ${where === undefined ? "" : `${where}: `}${issue.message}`);
      }
      return 1;
    }
    out("");
    out(`Done. Oculus is set up for ${answers.organizationName ?? ""}.`);
    out(`- Site: ${answers.siteName ?? ""}`);
    out(
      `- System admin: ${answers.displayName ?? ""} (${normalizeEmail(answers.email) ?? answers.email ?? ""})`,
    );
    out(`- Time zone: ${answers.timeZone}`);
    out(`- A starter template, "Item", that you can change later.`);
    out(
      "Next: on this computer, `npm run build` then `npm run desktop` (with the same OCULUS_DATABASE_URL, or the database in desktop.json) opens Oculus in its own window; on a server, start the admin as packages/admin/README.md describes (it also needs OCULUS_FILES_DIR, a folder of its own for uploaded files). Then sign in. At your first sign-in you set up two-step sign-in with an authenticator app.",
    );
    return 0;
  } catch (error) {
    err(`Setup failed: ${messageOf(error)}. Nothing was saved.`);
    return 1;
  } finally {
    await db.close();
  }
}

/**
 * Whether setup was refused only for what a host-owned `public` brings
 * (D-225): before migrating, the schema's own differences; after, its
 * owner or grants on it.
 */
async function hostOwnsPublic(db: Database, found: readonly string[]): Promise<boolean> {
  if (found.length > 0) {
    return found.every((f) => f === "owner of schema public" || f.endsWith(" on schema public"));
  }
  const contents = await contentsOf(db).catch(() => ({}));
  const kinds = Object.keys(contents);
  return kinds.length === 1 && kinds[0] === "public_schema_changes";
}

/** This computer's time zone as Node reports it; UTC if it can't say. */
function systemTimeZone(): string {
  try {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}

function endOfInput(err: Line): number {
  err("Setup stopped: the input ended before every question was answered. Nothing was saved.");
  return 2;
}

function messageOf(error: unknown): string {
  const code =
    typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  const message = error instanceof Error ? error.message : "unknown error";
  return typeof code === "string" ? `${message} (${code})` : message;
}

/**
 * Questions on the terminal (or standard input). The prompt is made at the
 * first question, after migrating, so Ctrl+C still stops a migration; it
 * keeps no history (Up can't recall the first password), and on a terminal
 * anything typed before a question (during migration, or a half-typed
 * line between questions) is thrown away rather than taken as the answer,
 * and secret answers are not echoed. Ctrl+C at a question ends the
 * input, so the command stops with nothing saved.
 */
export function terminalAsk(): {
  ask: Ask;
  close: () => void;
  quietWhile: <T>(work: () => Promise<T>) => Promise<T>;
} {
  const tty = process.stdin.isTTY;
  let muted = false;
  let rl: Interface | undefined;
  let settled: Promise<void> = Promise.resolve();
  let settling = false;
  const lines: string[] = [];
  const waiting: ((line: string | undefined) => void)[] = [];
  let ended = false;
  const output = new Writable({
    write(chunk: Buffer | string, _encoding, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  /** On a terminal, throws away a half-typed line (Ctrl+E, then Ctrl+U). */
  const clearLine = (r: Interface): void => {
    if (!tty) return;
    r.write(null, { ctrl: true, name: "e" });
    r.write(null, { ctrl: true, name: "u" });
  };
  const open = (): Interface => {
    if (rl !== undefined) return rl;
    const made = createInterface({ input: process.stdin, output, terminal: tty, historySize: 0 });
    made.on("line", (line) => {
      if (settling) return; // typed before the first question (during migration)
      const next = waiting.shift();
      if (next !== undefined) next(line);
      else if (!tty) lines.push(line); // piped answers arrive before their questions
    });
    made.on("SIGINT", () => {
      made.close();
    });
    made.on("close", () => {
      ended = true;
      for (const next of waiting.splice(0)) next(undefined);
    });
    if (tty) {
      // Keys pressed while migrating were held by the terminal and arrive
      // now: let them in, unseen, and drop them before the first question.
      settling = true;
      muted = true;
      settled = new Promise((resolve) => {
        setTimeout(() => {
          made.setPrompt("");
          clearLine(made);
          settling = false;
          muted = false;
          resolve();
        }, 200);
      });
    }
    rl = made;
    return made;
  };
  const ask: Ask = async (question, { secret }) => {
    const r = open();
    await settled;
    return new Promise((resolve) => {
      const finish = (line: string | undefined): void => {
        if (muted) process.stdout.write("\n");
        muted = false;
        resolve(line);
      };
      const ready = lines.shift();
      if (ready !== undefined) {
        process.stdout.write(`${question}\n`);
        finish(ready);
        return;
      }
      if (ended) {
        finish(undefined);
        return;
      }
      // A half-typed line between questions is not an answer: drop it unseen.
      muted = true;
      r.setPrompt("");
      clearLine(r);
      muted = false;
      if (secret && tty) {
        process.stdout.write(question);
        muted = true;
        r.setPrompt("");
      } else {
        r.setPrompt(question);
      }
      waiting.push(finish);
      r.prompt();
    });
  };
  /**
   * Runs `work` with a terminal's echo off (S-031): keys pressed meanwhile
   * aren't shown and are thrown away, and Ctrl+C still stops it (as SIGINT,
   * as the terminal itself would send).
   */
  const quietWhile = async <T>(work: () => Promise<T>): Promise<T> => {
    const stdin = process.stdin;
    if (!tty || rl !== undefined || typeof stdin.setRawMode !== "function") return work();
    const onData = (chunk: Buffer | string): void => {
      const bytes = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      if (bytes.includes(3)) process.kill(process.pid, "SIGINT");
    };
    stdin.setRawMode(true);
    stdin.on("data", onData);
    stdin.resume();
    try {
      return await work();
    } finally {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
    }
  };
  return {
    ask,
    close: () => {
      rl?.close();
    },
    quietWhile,
  };
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const terminal = terminalAsk();
  try {
    process.exitCode = await runSetupCli(
      process.env,
      terminal.ask,
      (line) => {
        console.log(line);
      },
      (line) => {
        console.error(line);
      },
      terminal.close,
      terminal.quietWhile,
    );
  } finally {
    terminal.close();
  }
}
