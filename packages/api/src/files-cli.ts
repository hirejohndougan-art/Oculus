/**
 * The operator's file commands (M-002, D-086), after `npm run build`, with
 * `OCULUS_DATABASE_URL` and `OCULUS_FILES_DIR` set as for the admin server:
 *
 * - `npm run files:purge`: one step of the purge of removed files (S-052),
 *   by the same rules as the admin's "Clean up removed files" button: under
 *   the folder's lease, files removed at least 7 days ago (by the
 *   database's clock and the file system's) and unused since go to the
 *   trash; files in the trash for a day are deleted. `-- --dry-run` says
 *   what a step would do and changes nothing. Every step that changes
 *   something goes to the change log.
 * - `npm run files:adopt`: after restoring or copying a database, makes it
 *   the folder's own again: a new lease epoch, and a time before which no
 *   file event will count for a later purge. It deletes nothing and enables
 *   nothing that deletes. Refused while the folder's marker changed within
 *   the last three hours (three lease renewals): another database may
 *   still use the folder.
 *
 * No URL, path or secret is printed.
 */
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  databaseIdentity,
  openDatabase,
  RESTORE_UNFINISHED_MESSAGE,
  restoreUnfinished,
} from "@oculus/db";
import { createService, type PurgeReport, type PurgeTotals } from "@oculus/service";
import { fileStoreFromEnv } from "./admin-server.js";
import { clearCardCopiesFromEnv } from "./static-cache.js";

const DATABASE_URL_VARIABLE = "OCULUS_DATABASE_URL";

export interface FilesCliIo {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

const ADOPT_PROBLEMS: Readonly<Record<string, string>> = {
  no_store: "no files folder is configured.",
  marker_missing: "the files folder has no .oculus-store-id.",
  other_install: "the files folder belongs to another Oculus install.",
  epoch_moving:
    "the files folder's marker changed within the last three hours: another database may still be using it. Stop every other Oculus server that uses this folder, wait three hours, and try again.",
};

const PURGE_PROBLEMS: Readonly<Record<string, string>> = {
  no_store: "no files folder is configured.",
  not_bound:
    "this database hasn't bound the files folder yet. Start the admin server once, then try again.",
  other_install: "the files folder belongs to another Oculus install.",
  lease_mismatch:
    "the files folder's lease isn't this database's: another database uses the folder, or this one was restored or copied. Nothing is purged until npm run files:adopt.",
  identity_changed:
    "the files folder's marker names another database's identity: this database was upgraded (pg_upgrade) or moved, or it is a copy of the one that uses the folder. If this is the folder's own database, stop every other Oculus that uses the folder and run npm run files:adopt (it waits for three quiet hours); files removed before then are kept.",
  identity_unknown:
    "this database's role can't read the cluster's system identifier, so a restore of it elsewhere couldn't be told apart. Have a superuser grant it EXECUTE on pg_catalog.pg_control_system().",
  lease_busy:
    "another purge, renewal or adopt of the files folder is running. Try again in a minute.",
  mtime_unreliable:
    "the files folder's file system doesn't keep file times exactly enough to tell whether a copy was used since it was removed. Nothing is purged on it.",
};

function size(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} bytes`;
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(1)} ${units[unit] ?? "TiB"}`;
}

const count = (t: PurgeTotals): string =>
  `${String(t.files)} file${t.files === 1 ? "" : "s"} (${size(t.bytes)})`;

/** The lines a purge step's report prints. */
export function purgeLines(report: PurgeReport): string[] {
  const would = report.dryRun ? "Would move" : "Moved";
  const lines = [
    report.dryRun ? "Dry run: nothing was changed." : "One purge step done.",
    `${would} to the trash: ${count(report.trashed)}.`,
    `${report.dryRun ? "Would delete" : "Deleted"} from the trash: ${count(report.deleted)}.`,
    `${report.dryRun ? "Would put back" : "Put back"} from the trash: ${count(report.restored)}.`,
    `Waiting in the trash for a later step: ${count(report.waiting)}.`,
  ];
  if (report.stuck.files > 0) {
    lines.push(
      `Stuck in the trash, left alone (not a plain copy of Oculus's own; look at them): ${count(report.stuck)}.`,
    );
  }
  if (report.stopped !== undefined) {
    lines.push(
      report.stopped === "lease_expired"
        ? "Stopped early: the step's time ran out. Run it again to go on."
        : "Stopped early: the files folder's lease moved (a server started or renewed it). Run it again to go on.",
    );
  }
  return lines;
}

/** Runs `purge` or `adopt`; resolves with the exit code. */
export async function runFilesCli(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  io: FilesCliIo,
): Promise<number> {
  const [command, ...rest] = args;
  if (command !== "adopt" && command !== "purge") {
    io.err("Use: files-cli purge [--dry-run] | files-cli adopt");
    return 2;
  }
  const dryRun = command === "purge" && rest.length === 1 && rest[0] === "--dry-run";
  if (rest.length > 0 && !dryRun) {
    io.err("Unknown option.");
    return 2;
  }
  const url = env[DATABASE_URL_VARIABLE];
  if (url === undefined || url.trim() === "") {
    io.err(`${DATABASE_URL_VARIABLE} is not set.`);
    return 2;
  }
  let db: ReturnType<typeof openDatabase>;
  try {
    db = openDatabase(url, { applicationName: "oculus-files", max: 2 });
  } catch {
    io.err(`${DATABASE_URL_VARIABLE} is not a usable postgresql:// URL (its value is not shown).`);
    return 2;
  }
  try {
    // S-094a, D-183: never bind the files folder to, or purge by, a database
    // a restore left unfinished or unchecked.
    if (await restoreUnfinished(db).catch(() => false)) {
      io.err(RESTORE_UNFINISHED_MESSAGE);
      return 1;
    }
    let files;
    try {
      files = await fileStoreFromEnv(env);
    } catch (error) {
      io.err(error instanceof Error ? error.message.replace(/^refusing to start: /, "") : "");
      return 2;
    }
    const service = createService(db, { files });
    // The server's role and this command's may read the identity
    // differently (one without the cluster's system identifier): said
    // plainly, since the purge then refuses (S-052 third review).
    const marker = await files.readMarker().catch(() => undefined);
    const identity = await databaseIdentity(db).catch(() => undefined);
    if (
      marker?.database !== undefined &&
      identity !== undefined &&
      marker.database !== identity &&
      marker.database.split(":")[1] === identity.split(":")[1] &&
      (identity.startsWith("-:") || marker.database.startsWith("-:"))
    ) {
      io.err(
        "Warning: this command's database role reads the database's identity differently from the server's (one of them can't run pg_control_system()). Run it as the server's role, or grant both.",
      );
    }
    if (command === "purge") {
      const purged = await service.purgeFiles({ apply: !dryRun });
      if (!purged.ok) {
        io.err(`Not purged: ${PURGE_PROBLEMS[purged.problem] ?? purged.problem}`);
        return 1;
      }
      for (const line of purgeLines(purged.value)) io.out(line);
      return 0;
    }
    const adopted = await service.adoptFileStore();
    if (!adopted.ok) {
      io.err(`Not adopted: ${ADOPT_PROBLEMS[adopted.problem] ?? adopted.problem}`);
      return 1;
    }
    io.out("This database now owns the files folder. Nothing was deleted.");
    return 0;
  } finally {
    await db.close();
  }
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const code = await runFilesCli(process.argv.slice(2), process.env, {
    out: (line) => {
      console.log(line);
    },
    err: (line) => {
      console.error(line);
    },
  });
  // S-258: what this changed may take files off the public sites.
  clearCardCopiesFromEnv(process.env);
  process.exitCode = code;
}
