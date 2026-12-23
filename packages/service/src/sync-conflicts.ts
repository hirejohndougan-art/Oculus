/**
 * Sync conflicts shown to a person and settled by one (T-162d, D-492; D-346,
 * D-359, D-488). Loaded on demand.
 *
 * A run holds a record changed on both installs since they last agreed as a
 * conflict and overwrites neither (`sync_conflicts`). A system manager lists
 * a link's conflicts (and the copies that keep failing), reads this install's
 * version of one beside the other's (the API fetches that one), and chooses
 * which to keep. The choice is kept with the two states the person saw; the
 * next run copies the kept version over the other through the ordinary path,
 * and only while both sides still hold exactly what was chosen between
 * (`packages/api/src/sync-runner.ts`). Nothing is copied here, in a web
 * request.
 */
import { issue, isRecordId, type OrganizationId } from "@oculus/core";
import { readStoredRecords, sql, type Queryable } from "@oculus/db";
import {
  chooseSyncResolution,
  listSyncConflicts,
  listSyncFailures,
  readSyncLink,
  readSyncRecordFiles,
  readSyncResolutions,
  readSyncReviews,
  retrySyncFailure,
  type StoredSyncConflict,
  type StoredSyncFailure,
  type SyncLinkDirection,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** One conflict as a person sees it in the list. */
export interface SyncConflictView extends StoredSyncConflict {
  /** The record's title here; null when it was deleted here or can't be read. */
  readonly title: string | null;
  /** A choice waiting for the next run, if one was made. */
  readonly chosen: { readonly keep: "here" | "there"; readonly chosenAt: string } | null;
  /** Where a reviewer rejected the other side's version (S-497), if one did. */
  readonly rejected: "here" | "there" | null;
}

/** A copy waiting for the receiving organization's review (S-497, D-750). */
export interface SyncReviewView {
  readonly recordId: string;
  readonly title: string | null;
  /** Where it is reviewed. */
  readonly side: "here" | "there";
  /** `busy`: behind another change of the record waiting there. */
  readonly state: "waiting" | "busy";
  readonly firstAt: string;
}

/** One record whose copy keeps failing, with its title here. */
export interface SyncFailureView extends StoredSyncFailure {
  readonly title: string | null;
  /** Left out of the runs until a person retries it or settles it (three in a row, D-359). */
  readonly excluded: boolean;
}

export interface SyncConflictList {
  readonly linkId: string;
  readonly name: string;
  readonly direction: SyncLinkDirection;
  readonly conflicts: readonly SyncConflictView[];
  readonly failures: readonly SyncFailureView[];
  readonly reviews: readonly SyncReviewView[];
}

/** This install's side of one conflict: its version as it would travel. */
export interface SyncConflictHere {
  readonly linkId: string;
  readonly name: string;
  readonly direction: SyncLinkDirection;
  readonly conflict: SyncConflictView;
  readonly here:
    | {
        readonly deleted: false;
        readonly version: number;
        readonly hash: string;
        readonly content: Readonly<Record<string, unknown>>;
      }
    | { readonly deleted: true }
    | { readonly unreadable: true };
}

export interface SyncConflictOperations {
  listSyncConflicts(context: unknown, linkId: unknown): Promise<ServiceResult<SyncConflictList>>;
  readSyncConflict(
    context: unknown,
    linkId: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<SyncConflictHere>>;
  /**
   * `{ keep: "here" | "there", localHash, remoteHash, confirm: true }`: the
   * hashes are the conflict's as the person read them, so a choice made over
   * a conflict that changed meanwhile is refused (`conflict_changed`).
   */
  settleSyncConflict(
    context: unknown,
    linkId: unknown,
    recordId: unknown,
    input: unknown,
  ): Promise<ServiceResult<SyncConflictView>>;
  /** Forgets one record's failed copies so the next run tries it again. */
  retrySyncCopy(
    context: unknown,
    linkId: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<{ readonly recordId: string; readonly retried: true }>>;
}

/** The most copies waiting for review one list shows. */
const MAX_REVIEWS_SHOWN = 1000;

/** A copy that failed this many runs in a row is left out (the run's own constant, D-359). */
const FAILURES_BEFORE_EXCLUDED = 3;

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_LINK = (): ServiceRefusal =>
  refusal(["linkId"], "unknown_link", "There is no such sync link here.");
const UNKNOWN_CONFLICT = (): ServiceRefusal =>
  refusal(["recordId"], "unknown_conflict", "This link holds no conflict for that record.");

function plain(input: unknown): Readonly<Record<string, unknown>> | undefined {
  return typeof input === "object" && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : undefined;
}

const HASH = /^(deleted|[0-9a-f]{64})$/;

/** Titles of these records here (a system manager reads every record, D-068). */
async function titlesOf(
  tx: Queryable,
  organizationId: OrganizationId,
  ids: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.rows<{ id: string; title: string }>(sql`
    SELECT id::text AS id, title FROM public.records
    WHERE organization_id = ${organizationId}::uuid AND id = ANY(${[...ids]}::uuid[])`);
  return new Map(rows.map((r) => [r.id, r.title]));
}

export function syncConflictOperations(run: Runner): SyncConflictOperations {
  async function manager(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<{ ok: true; userId: string } | ServiceRefusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!access.value.systemManager) return NOT_PERMITTED();
    return { ok: true, userId: access.userId };
  }

  /** The link's conflicts with titles and waiting choices. */
  async function views(
    tx: Queryable,
    org: OrganizationId,
    linkId: string,
  ): Promise<readonly SyncConflictView[]> {
    const stored = await listSyncConflicts(tx, org, linkId);
    const choices = new Map(
      (await readSyncResolutions(tx, org, linkId)).map((r) => [r.id as string, r]),
    );
    const rejected = new Map(
      (await readSyncReviews(tx, org, linkId))
        .filter((r) => r.state === "rejected")
        .map((r) => [r.id as string, r]),
    );
    const titles = await titlesOf(
      tx,
      org,
      stored.map((c) => c.recordId),
    );
    return Object.freeze(
      stored.map((c) => {
        const choice = choices.get(c.recordId);
        // A choice made over other states than these is no longer this conflict's.
        const live = choice?.localHash === c.localHash && choice.remoteHash === c.remoteHash;
        const review = rejected.get(c.recordId);
        return Object.freeze({
          ...c,
          title: titles.get(c.recordId) ?? null,
          rejected:
            review?.localHash === c.localHash && review.remoteHash === c.remoteHash
              ? review.side
              : null,
          chosen: live ? Object.freeze({ keep: choice.keep, chosenAt: choice.chosenAt }) : null,
        });
      }),
    );
  }

  return {
    listSyncConflicts(context, linkId) {
      return run("listSyncConflicts", context, async (tx, who) => {
        const may = await manager(tx, who);
        if (!may.ok) return may;
        const org = who.organizationId;
        const link = isRecordId(linkId) ? await readSyncLink(tx, org, linkId) : undefined;
        if (link === undefined || !isRecordId(linkId)) return UNKNOWN_LINK();
        const conflicts = await views(tx, org, linkId);
        const failing = await listSyncFailures(tx, org, linkId);
        const reviews = (await readSyncReviews(tx, org, linkId))
          .filter((r) => r.state !== "rejected")
          .sort((a, b) => a.firstAt.localeCompare(b.firstAt))
          .slice(0, MAX_REVIEWS_SHOWN);
        const titles = await titlesOf(tx, org, [
          ...failing.map((f) => f.recordId),
          ...reviews.map((r) => r.id),
        ]);
        return {
          ok: true,
          value: Object.freeze({
            linkId,
            name: link.name,
            direction: link.direction,
            conflicts,
            failures: Object.freeze(
              failing.map((f) =>
                Object.freeze({
                  ...f,
                  title: titles.get(f.recordId) ?? null,
                  excluded: f.failures >= FAILURES_BEFORE_EXCLUDED,
                }),
              ),
            ),
            reviews: Object.freeze(
              reviews.map((r) =>
                Object.freeze({
                  recordId: r.id,
                  title: titles.get(r.id) ?? null,
                  side: r.side,
                  state: r.state === "busy" ? ("busy" as const) : ("waiting" as const),
                  firstAt: r.firstAt,
                }),
              ),
            ),
          }),
        };
      });
    },

    readSyncConflict(context, linkId, recordId) {
      return run("readSyncConflict", context, async (tx, who) => {
        const may = await manager(tx, who);
        if (!may.ok) return may;
        const org = who.organizationId;
        const link = isRecordId(linkId) ? await readSyncLink(tx, org, linkId) : undefined;
        if (link === undefined || !isRecordId(linkId)) return UNKNOWN_LINK();
        if (!isRecordId(recordId)) return UNKNOWN_CONFLICT();
        const conflict = (await views(tx, org, linkId)).find((c) => c.recordId === recordId);
        if (conflict === undefined) return UNKNOWN_CONFLICT();
        const { syncContent, syncHash } = await import("@oculus/core/sync-plan");
        const stored = (await readStoredRecords(tx, org, [recordId])).get(recordId);
        let here: SyncConflictHere["here"];
        if (stored === undefined) here = Object.freeze({ deleted: true as const });
        else if (!stored.ok) here = Object.freeze({ unreadable: true as const });
        else {
          // As it travels (what the hash covers), files by content hash.
          const files = (await readSyncRecordFiles(tx, org, [recordId])).get(recordId) ?? [];
          const content = syncContent(stored.value.record, files);
          here = Object.freeze({
            deleted: false as const,
            version: stored.value.version,
            hash: syncHash(content),
            content,
          });
        }
        return {
          ok: true,
          value: Object.freeze({
            linkId,
            name: link.name,
            direction: link.direction,
            conflict,
            here,
          }),
        };
      });
    },

    settleSyncConflict(context, linkId, recordId, input) {
      return run("settleSyncConflict", context, async (tx, who) => {
        const may = await manager(tx, who);
        if (!may.ok) return may;
        const org = who.organizationId;
        const body = plain(input);
        const shape = "Send { keep: here or there, localHash, remoteHash, confirm }.";
        if (body === undefined) return refusal([], "invalid_request", shape);
        for (const key of Object.keys(body)) {
          if (!["keep", "localHash", "remoteHash", "confirm"].includes(key)) {
            return refusal([key], "unknown_property", shape);
          }
        }
        const keep = body.keep;
        if (keep !== "here" && keep !== "there") {
          return refusal(
            ["keep"],
            "invalid_keep",
            "Keep this install's version (here) or the other's (there).",
          );
        }
        const { localHash, remoteHash } = body;
        if (typeof localHash !== "string" || !HASH.test(localHash)) {
          return refusal(["localHash"], "invalid_hash", shape);
        }
        if (typeof remoteHash !== "string" || !HASH.test(remoteHash)) {
          return refusal(["remoteHash"], "invalid_hash", shape);
        }
        const link = isRecordId(linkId) ? await readSyncLink(tx, org, linkId) : undefined;
        if (link === undefined || !isRecordId(linkId)) return UNKNOWN_LINK();
        if (!isRecordId(recordId)) return UNKNOWN_CONFLICT();
        // A one-way link can't carry the kept version the other way.
        if (
          (keep === "here" && link.direction === "pull") ||
          (keep === "there" && link.direction === "push")
        ) {
          return refusal(
            ["keep"],
            "direction_refuses",
            keep === "here"
              ? "This link only pulls, so this install's version can't be sent. Change its direction first."
              : "This link only pushes, so the other install's version can't be brought here. Change its direction first.",
          );
        }
        const conflict = (await views(tx, org, linkId)).find((c) => c.recordId === recordId);
        if (conflict === undefined) return UNKNOWN_CONFLICT();
        if (conflict.localHash !== localHash || conflict.remoteHash !== remoteHash) {
          return refusal(
            ["recordId"],
            "conflict_changed",
            "The record changed since you read it (a run found new versions). Read it again.",
          );
        }
        // A reviewer rejected that version on the side it would go to (S-497):
        // sent again it would only be rejected again.
        if (conflict.rejected !== null && conflict.rejected !== keep) {
          return refusal(
            ["keep"],
            "rejected_in_review",
            conflict.rejected === "here"
              ? "This version was rejected in review here. Edit the record here instead, or keep this install's version."
              : `This version was rejected in review on ${link.name}. Keep the version there, or change the record here first.`,
          );
        }
        if (body.confirm !== true) {
          return refusal(
            ["confirm"],
            "confirmation_required",
            keep === "here"
              ? `Confirm that this install's version replaces the one on ${link.name} at the next run.`
              : `Confirm that ${link.name}'s version replaces this install's at the next run.`,
          );
        }
        await chooseSyncResolution(tx, org, linkId, {
          id: recordId,
          keep,
          localHash,
          remoteHash,
          chosenBy: may.userId,
        });
        const settled = (await views(tx, org, linkId)).find((c) => c.recordId === recordId);
        return { ok: true, value: settled ?? conflict };
      });
    },

    retrySyncCopy(context, linkId, recordId) {
      return run("retrySyncCopy", context, async (tx, who) => {
        const may = await manager(tx, who);
        if (!may.ok) return may;
        const org = who.organizationId;
        const link = isRecordId(linkId) ? await readSyncLink(tx, org, linkId) : undefined;
        if (link === undefined || !isRecordId(linkId)) return UNKNOWN_LINK();
        if (!isRecordId(recordId) || !(await retrySyncFailure(tx, org, linkId, recordId))) {
          return refusal(
            ["recordId"],
            "unknown_failure",
            "No copy of that record is failing on this link.",
          );
        }
        return {
          ok: true,
          value: Object.freeze({
            recordId: recordId,
            retried: true as const,
          }),
        };
      });
    },
  };
}
