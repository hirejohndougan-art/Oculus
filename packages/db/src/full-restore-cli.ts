/**
 * `npm run restore -- [--files-into <empty folder>] [--database-only]
 * [--allow-superuser] [--no-privileges] <backup file or one of its parts>`
 * (T-130d, D-287): puts a downloaded backup back.
 *
 * - One part of a backup downloaded in parts: every part is joined first,
 *   beside them, into a temporary file that is removed afterwards.
 * - A database backup (`.oculus-backup`): as `npm run db:restore` (D-064).
 * - A full backup (`.oculus-full.tar`): checked whole, then its database
 *   restored as `db:restore` does and its stored files written into the
 *   empty folder `--files-into` names (or the database only, with
 *   `--database-only`).
 *
 * The database is the empty one in OCULUS_DATABASE_URL, restored by a plain
 * role (never printed); `OCULUS_HOST_MANAGED_SCHEMA=on` on a host that owns
 * schema public (D-225, S-887). SIGINT, SIGTERM and SIGHUP stop it; a second exits
 * at once. Exit codes: 0 done, 1 refused, failed or stopped, 2 usage.
 */
import { randomBytes } from "node:crypto";
import { realpathSync } from "node:fs";
import { rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { BackupError } from "./backup.js";
import { filePath, hideSecrets, runRestoreCli, type CliOptions } from "./backup-cli.js";
import { FullBackupError } from "./full-backup.js";
import { HOST_MANAGED_SCHEMA_VARIABLE, hostManagedSchemaFrom } from "./host-writer-create.js";
import { isArchive, joinParts, partOf, restoreFullBackup } from "./full-restore.js";
import { DATABASE_URL_VARIABLE } from "./migrate-cli.js";

type Line = (line: string) => void;

const USAGE =
  "Usage: npm run restore -- [--files-into <empty folder>] [--database-only] [--allow-superuser] [--no-privileges] <backup file, or one part of a backup downloaded in parts>   (into the empty database in OCULUS_DATABASE_URL)";

export interface FullCliOptions extends CliOptions {
  /** Restores the database (tests). */
  readonly restoreDatabase?: Parameters<typeof restoreFullBackup>[0]["restoreDatabase"];
}

/** Runs `restore`; returns the exit code. */
export async function runFullRestoreCli(
  args: readonly string[],
  env: Record<string, string | undefined>,
  out: Line,
  err: Line,
  options: FullCliOptions = {},
): Promise<number> {
  const passOn: string[] = [];
  let filesInto: string | undefined;
  let databaseOnly = false;
  const files: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? "";
    if (a === "--files-into") {
      const next = args[i + 1];
      if (next === undefined || next === "" || next.startsWith("-")) {
        err(USAGE);
        return 2;
      }
      filesInto = filePath(next, env);
      i++;
    } else if (a === "--database-only") {
      databaseOnly = true;
    } else if (a === "--allow-superuser" || a === "--no-privileges") {
      passOn.push(a);
    } else if (a.startsWith("-") || a === "") {
      err(USAGE);
      return 2;
    } else {
      files.push(a);
    }
  }
  const [arg] = files;
  if (files.length !== 1 || arg === undefined) {
    err(USAGE);
    return 2;
  }
  let file = filePath(arg, env);
  let joined: string | undefined;
  try {
    if (partOf(basename(file)) !== undefined) {
      joined = join(dirname(file), `.oculus-joined-${randomBytes(6).toString("hex")}`);
      out("Joining the backup's parts…");
      await joinParts(file, joined);
      file = joined;
    }
    if (!(await isArchive(file))) {
      if (filesInto !== undefined || databaseOnly) {
        err(
          "This is a database backup: it has no stored files (leave out --files-into and --database-only).",
        );
        return 2;
      }
      return await runRestoreCli([...passOn, file], env, out, err, options);
    }
    const hostManagedSchema = hostManagedSchemaFrom(env);
    if (hostManagedSchema === undefined) {
      err(`${HOST_MANAGED_SCHEMA_VARIABLE} is "on" or "off" (or not set, which is off).`);
      return 2;
    }
    const url = env[DATABASE_URL_VARIABLE];
    if (url === undefined || url.trim() === "") {
      err(`${DATABASE_URL_VARIABLE} is not set. Set it to the empty database to restore into.`);
      return 2;
    }
    const safe = hideSecrets(url, out, err);
    safe.out("Checking every file in the backup against its manifest…");
    const result = await restoreFullBackup({
      connectionString: url,
      file,
      env,
      allowSuperuser: passOn.includes("--allow-superuser"),
      noPrivileges: passOn.includes("--no-privileges"),
      hostManagedSchema,
      databaseOnly,
      ...(filesInto === undefined ? {} : { filesInto }),
      log: safe.out,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      ...(options.tempDir === undefined ? {} : { tempDir: options.tempDir }),
      ...(options.onCommitted === undefined ? {} : { onCommitted: options.onCommitted }),
      ...(options.restoreDatabase === undefined
        ? {}
        : { restoreDatabase: options.restoreDatabase }),
    });
    const db = result.database;
    safe.out(
      `Done: restored and checked the database (${String(db.manifest.tables.length)} tables, ${String(db.manifest.migrations.length)} migrations); everyone from before the restore is signed out.`,
    );
    if (filesInto !== undefined && !databaseOnly) {
      safe.out(
        `Put back ${String(result.files)} stored files (${String(result.bytes)} bytes) into ${filesInto}. Set OCULUS_FILES_DIR to it and start Oculus: the folder is tied to this database already.`,
      );
      if (result.damaged > 0) {
        safe.out(
          `${String(result.damaged)} of them were damaged already when the backup was made, and were put back as they were. System settings › Problems names them once Oculus has checked its files.`,
        );
      }
    }
    safe.out(
      "Everything changed since the backup is undone, including passwords and roles: check People before people sign in again. Set the settings marked “left out” in the backup's settings.txt again on this server.",
    );
    if (db.pending.length > 0) {
      safe.out(
        `This version of Oculus has ${String(db.pending.length)} newer migration(s): run npm run db:migrate next.`,
      );
    }
    return 0;
  } catch (error) {
    if (error instanceof FullBackupError || error instanceof BackupError) {
      err(`Restore refused (${error.code}): ${error.message}.`);
    } else {
      const code = (error as { code?: unknown }).code;
      err(
        `Restore failed: ${(error as Error).message}${typeof code === "string" ? ` (${code})` : ""}`,
      );
    }
    return 1;
  } finally {
    if (joined !== undefined) await rm(joined, { force: true });
  }
}

const command = process.argv[1];
// Through a link too: Node gives this module its real path (S-1537).
if (command !== undefined && import.meta.url === pathToFileURL(realpathSync(command)).href) {
  const controller = new AbortController();
  let stopping = false;
  for (const name of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(name, () => {
      if (stopping) process.exit(1);
      stopping = true;
      console.error(`Stopping (${name})… signal again to exit at once.`);
      controller.abort();
    });
  }
  void runFullRestoreCli(
    process.argv.slice(2),
    process.env,
    (line) => {
      console.log(line);
    },
    (line) => {
      console.error(line);
    },
    { signal: controller.signal },
  ).then((code) => {
    process.exitCode = code;
  });
}
