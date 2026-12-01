/**
 * Installs and rollbacks into the change log (T-060a, D-104): the update
 * manager's `changeLog` hook, writing one `system_events` row once the
 * switch is made. From the admin, the system manager who asked is the
 * actor (the manager's `by` is their user ID); from the release command on
 * the server's command line there is no account, so the row says so. A
 * `by` from the admin that isn't a user ID is refused (logged by the
 * manager), never written as if it came from the command line.
 */
import { isUserId } from "@oculus/core";
import { insertSystemEvent, sql, type Database } from "@oculus/db";
import { AUTOMATIC, type HistoryEntry } from "./update-manager.js";

export function updateChangeLog(
  db: Database,
  from: "admin" | "command_line",
): (entry: HistoryEntry) => Promise<void> {
  return async (entry) => {
    // Automatic updates (T-106b, D-208) install as `automatic`, never as a person.
    const automatic = from === "admin" && entry.by === AUTOMATIC && entry.kind === "install";
    if (from === "admin" && !automatic && !isUserId(entry.by)) {
      throw new TypeError("updateChangeLog: no system manager named.");
    }
    const actorId = from === "admin" && isUserId(entry.by) ? entry.by : null;
    await shortTransaction(db, (tx) =>
      insertSystemEvent(tx, {
        actorId,
        kind: entry.kind === "install" ? "update_installed" : "update_rolled_back",
        version: entry.version,
        fromVersion: entry.from,
        ...(automatic ? { source: "automatic" as const } : {}),
      }),
    );
  };
}

/** One row in a transaction that never waits long on a lock or a slow server. */
async function shortTransaction(
  db: Database,
  work: (tx: Parameters<Parameters<Database["transaction"]>[0]>[0]) => Promise<void>,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL lock_timeout = '5s'`);
    await tx.execute(sql`SET LOCAL statement_timeout = '10s'`);
    await work(tx);
  });
}

/** What automatic updates write into the change log (T-106b, D-208). */
export interface AutomaticChangeLog {
  /** A release downloaded and checked that waits for the command on the server, or a failed step. */
  readonly step: (
    kind: "update_downloaded" | "update_failed",
    version: string,
    fromVersion: string | null,
  ) => Promise<void>;
  /** A system manager turned automatic updates on or off. */
  readonly setting: (userId: string, enabled: boolean) => Promise<void>;
}

export function automaticChangeLog(db: Database): AutomaticChangeLog {
  return {
    step: (kind, version, fromVersion) =>
      shortTransaction(db, (tx) =>
        insertSystemEvent(tx, { actorId: null, kind, version, fromVersion, source: "automatic" }),
      ),
    setting: async (userId, enabled) => {
      if (!isUserId(userId)) throw new TypeError("automaticChangeLog: no system manager named.");
      await shortTransaction(db, (tx) =>
        insertSystemEvent(tx, {
          actorId: userId,
          kind: enabled ? "automatic_updates_on" : "automatic_updates_off",
        }),
      );
    },
  };
}
