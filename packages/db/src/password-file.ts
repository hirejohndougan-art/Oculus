/**
 * Where a connection's password comes from when its URL has none (S-034d,
 * D-127): `PGPASSWORD`, else the libpq password file (`PGPASSFILE`, else
 * `~/.pgpass`, or `%APPDATA%\postgresql\pgpass.conf` on Windows), read with
 * the `pgpass` module's parser and matcher, which ignore a file others can
 * read and a line that isn't valid, as libpq does. The first matching line
 * wins, as in libpq (and so as for pg_dump and pg_restore, D-064); the
 * module's own reader lets a later match win.
 *
 * pg 8.23 reads the file itself only through a path it marks deprecated (a
 * warning on every start) and pg 9 removes; handing the driver this
 * function instead keeps the desktop's and the server's sign-in working
 * the same way on both.
 */
import type { Stats } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";

/** pgpass 1.0.5's line format, as its helper parses it. */
interface PgpassEntry {
  host: string;
  port: string;
  database: string;
  user: string;
  password: string;
}

/**
 * The parts of pgpass 1.0.5's helper (MIT, https://github.com/hoegaarden/pgpass)
 * used here: its file name, permission check, line parser and matcher. Its
 * own reader isn't used: lines already read keep arriving after a match,
 * so the last match wins, where libpq takes the first.
 */
interface PgpassHelper {
  getFileName(env?: Readonly<Record<string, string | undefined>>): string;
  usePgPass(stats: Stats, fileName?: string): boolean;
  parseLine(line: string): PgpassEntry | null;
  isValidEntry(entry: PgpassEntry): boolean;
  match(info: Readonly<Record<string, string | number>>, entry: PgpassEntry): boolean;
}

const helper = createRequire(import.meta.url)("pgpass/lib/helper.js") as PgpassHelper;

export interface PasswordLookup {
  host?: string | undefined;
  port?: string | number | undefined;
  database?: string | undefined;
  user?: string | undefined;
}

/** The lines of the password file, or undefined when it isn't to be used. */
async function passwordFileLines(): Promise<string[] | undefined> {
  const file = helper.getFileName(process.env);
  try {
    // The module's own check (usePgPass) also refuses whenever PGPASSWORD
    // exists, even empty; this is its file rule alone, as libpq's: a plain
    // file no one else may read (no check on Windows).
    const stats = await stat(file);
    if (process.platform !== "win32" && (!stats.isFile() || (stats.mode & 0o077) !== 0)) {
      return undefined;
    }
    return (await readFile(file, "utf8")).split(/\r?\n/);
  } catch {
    return undefined;
  }
}

function firstMatch(lines: readonly string[], info: PasswordLookup): string | undefined {
  const wanted = {
    ...(info.host === undefined ? {} : { host: info.host }),
    ...(info.port === undefined ? {} : { port: info.port }),
    ...(info.database === undefined ? {} : { database: info.database }),
    ...(info.user === undefined ? {} : { user: info.user }),
  };
  for (const line of lines) {
    const entry = helper.parseLine(line);
    if (entry !== null && helper.isValidEntry(entry) && helper.match(wanted, entry)) {
      return entry.password;
    }
  }
  return undefined;
}

/** The socket folders PostgreSQL builds use by default (libpq's DEFAULT_PGSOCKET_DIR). */
const DEFAULT_SOCKET_FOLDERS: ReadonlySet<string> = new Set([
  "/tmp",
  "/var/run/postgresql",
  "/run/postgresql",
]);

/**
 * The password for a connection that has none of its own, or undefined.
 * The driver calls this with its connection parameters, only once the
 * server asks for a password. A Unix-domain socket in one of the usual
 * default folders is looked up as `localhost`, as libpq does for its own
 * default; `PGPASSWORD` set but empty counts as not set.
 */
export async function passwordFromEnvironment(info: PasswordLookup): Promise<string | undefined> {
  // This process's environment, as the pgpass module reads PGPASSFILE there.
  // Empty is unset, as in libpq.
  const given = process.env.PGPASSWORD;
  if (given !== undefined && given !== "") return given;
  const lines = await passwordFileLines();
  if (lines === undefined) return undefined;
  // One pass, first match, as libpq: a socket in one of the usual default
  // folders is looked up as `localhost` (libpq does so for its compiled-in
  // folder only), any other socket folder by its own path (Stage 2 review:
  // two passes let a `*` line win over the `localhost` one, and sent a
  // `localhost` password to any socket).
  const host = info.host;
  const usual = host !== undefined && DEFAULT_SOCKET_FOLDERS.has(host.replace(/\/+$/, "") || "/");
  return firstMatch(lines, usual ? { ...info, host: "localhost" } : info);
}
