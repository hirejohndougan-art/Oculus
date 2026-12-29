/**
 * Putting a damaged copy back from the other copy (S-542, D-623): a system
 * manager's action on Settings › Fixity checks. When the scheduled checks
 * found one copy of a content changed, unreadable or missing (the files
 * folder's, or the second location's), and the other copy was last found
 * right, the other copy is read again whole and hashed; only when it is the
 * content (its SHA-256 and size) are its bytes written in the damaged
 * copy's place (a temporary file, hashed while written, fsynced and read
 * back, then put there in one step). Both checks are saved right, and the
 * content's preservation history gains a PREMIS `replication` with who did
 * it. A copy read again and found wrong is saved as failed, and nothing is
 * written. Loaded on first use (S-188).
 *
 * **Limits.** It runs in the request: a content over `REPAIR_MAX_BYTES` is
 * refused (put back by hand, as before). The files folder's copy is placed
 * under the organization's file lock, as an attach places one (S-171).
 *
 * STAFF ONLY; system managers only, and the route asks for a recent
 * sign-in.
 */
import { isSha256Hex, issue } from "@oculus/core";
import { lockOrganizationFiles, type Database } from "@oculus/db";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { FileStore } from "./file-store.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The largest content put back in a request: 1 GiB. */
export const REPAIR_MAX_BYTES = 1024 ** 3;

export type RepairLocation = "primary" | "second";

/**
 * What putting a copy back needs of the second location: a folder's file
 * store, or a bucket's (S-542b2), which receives into a temporary object
 * and places it by a copy within the bucket.
 */
export type RepairStore = Pick<FileStore, "openContent" | "receive" | "discard" | "place">;

export interface FixityRepairOperations {
  /**
   * Puts the damaged copy of a content (`damaged`: which copy failed) back
   * from the other one, read again and found right first. `second` is the
   * second location's store, when it is set, ready and this install's.
   */
  repairFixityCopy(
    context: unknown,
    input: {
      readonly sha256: unknown;
      readonly damaged: unknown;
      readonly second: RepairStore | undefined;
    },
  ): Promise<ServiceResult<{ readonly repaired: RepairLocation; readonly bytes: number }>>;
}

const refuse = (path: string, code: string, message: string): ServiceRefusal => ({
  ok: false,
  issues: [issue(path === "" ? [] : [path], code, message)],
});

const WHERE: Record<RepairLocation, string> = {
  primary: "the files folder's copy",
  second: "the second location's copy",
};
/** The same words at the start of a sentence. */
const WHERE_FIRST: Record<RepairLocation, string> = {
  primary: "The files folder's copy",
  second: "The second location's copy",
};

export function fixityRepairOperations(
  db: Database,
  run: Runner,
  files: FileStore | undefined,
): FixityRepairOperations {
  return {
    async repairFixityCopy(context, input) {
      const { sha256, damaged } = input;
      if (typeof sha256 !== "string" || !isSha256Hex(sha256)) {
        return refuse("sha256", "invalid_content", "A content is named by its SHA-256.");
      }
      if (damaged !== "primary" && damaged !== "second") {
        return refuse("damaged", "invalid_location", "Name the copy that failed.");
      }
      // Who, and the copies as last checked (a short transaction).
      const found = await run("repairFixityCopy", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!access.value.systemManager) {
          return { ok: false, issues: [issue([], "not_permitted", NOT_PERMITTED_MESSAGE)] };
        }
        const { fixityRepairState } = await import("@oculus/db/on-demand");
        const state = await fixityRepairState(tx, who.organizationId, sha256);
        if (state === undefined) {
          return refuse("sha256", "unknown_content", "No file holds this content now.");
        }
        return { ok: true, value: { who, state } };
      });
      if (!found.ok) return found;
      const { who, state } = found.value;
      const org = who.organizationId;
      const good: RepairLocation = damaged === "primary" ? "second" : "primary";
      const failed = damaged === "primary" ? state.primary : state.second;
      // The other copy: last found right (the files folder's counts as right
      // until a check says otherwise, as the report shows it).
      const other = damaged === "primary" ? state.second : (state.primary ?? "ok");
      if (failed === null || failed === "ok") {
        return refuse(
          "damaged",
          "not_failing",
          `The last check found ${WHERE[damaged]} right: there is nothing to put back.`,
        );
      }
      if (other !== "ok") {
        return refuse(
          "damaged",
          "other_copy_not_right",
          `${WHERE_FIRST[good]} wasn't last found right, so it can't be copied from. Put it back by hand from a backup.`,
        );
      }
      if (files === undefined) {
        return refuse("", "files_unavailable", "The files folder isn't available.");
      }
      if (input.second === undefined) {
        return refuse(
          "",
          "second_location_unavailable",
          "The second location isn't ready, so neither copy can be put back from here.",
        );
      }
      if (state.bytes > REPAIR_MAX_BYTES) {
        return refuse(
          "sha256",
          "too_large_to_repair",
          "This file is too large to put back from here. Put it back by hand, from the other copy.",
        );
      }
      const from = damaged === "primary" ? input.second : files;
      const into = damaged === "primary" ? files : input.second;
      const { contentStillStored, insertRepairEvent, saveFixityCheck } =
        await import("@oculus/db/on-demand");
      let opener;
      try {
        opener = await from.openContent(org, sha256, state.bytes);
      } catch {
        // A bucket that doesn't answer now says nothing about its copy.
        return refuse(
          "",
          "second_location_unavailable",
          "The other copy couldn't be reached just now: nothing was written. Try again later.",
        );
      }
      if (opener === undefined) {
        await saveFixityCheck(db, org, sha256, "missing", undefined, good);
        return refuse(
          "damaged",
          "other_copy_changed",
          `${WHERE_FIRST[good]} is missing or isn't right now: nothing was written. Both copies need a person to look at them.`,
        );
      }
      const source = opener();
      source.on("error", () => undefined);
      let received;
      try {
        received = await into.receive(org, source as AsyncIterable<Uint8Array>, {
          declaredBytes: state.bytes,
        });
      } catch {
        return refuse("", "repair_failed", "The copy couldn't be written. Try again later.");
      } finally {
        source.destroy();
      }
      if (!received.ok) {
        return received.code === "disk_full"
          ? refuse("", "disk_full", "The disk is full: nothing was written.")
          : refuse("", "repair_failed", "The copy couldn't be written. Try again later.");
      }
      const file = received.file;
      if (file.sha256 !== sha256 || file.size !== state.bytes) {
        // The copy read again isn't the content: saved as failed, nothing written.
        await into.discard(file);
        await saveFixityCheck(
          db,
          org,
          sha256,
          "mismatch",
          { sha256: file.size === state.bytes ? file.sha256 : null, bytes: file.size },
          good,
        );
        return refuse(
          "damaged",
          "other_copy_changed",
          `${WHERE_FIRST[good]} has changed too: nothing was written. Both copies need a person to look at them.`,
        );
      }
      // Placed: the files folder's under the organization's file lock (as
      // an attach), only while a file still holds the content; anything at
      // the damaged copy's place is replaced in one step.
      let placed: boolean;
      try {
        placed = await db.transaction(async (tx) => {
          if (damaged === "primary") await lockOrganizationFiles(tx, org);
          if (!(await contentStillStored(tx, org, sha256))) return false;
          await into.place(file);
          await saveFixityCheck(tx, org, sha256, "ok", undefined, damaged);
          await saveFixityCheck(tx, org, sha256, "ok", undefined, good);
          await insertRepairEvent(
            tx,
            org,
            sha256,
            who.actor,
            `${WHERE_FIRST[damaged]}, found ${failed}, put back from ${WHERE[good]}, read again first and found unchanged.`,
          );
          return true;
        });
      } catch {
        await into.discard(file);
        return refuse("", "repair_failed", "The copy couldn't be written. Try again later.");
      }
      if (!placed) {
        await into.discard(file);
        return refuse("sha256", "unknown_content", "No file holds this content now.");
      }
      return { ok: true, value: Object.freeze({ repaired: damaged, bytes: state.bytes }) };
    },
  };
}
