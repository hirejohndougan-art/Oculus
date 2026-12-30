/**
 * Saved sets of records (T-147a, D-353): a named list of records, kept by
 * the person who made it, for themselves or shared with the staff of the
 * working site, exactly as saved reports are (D-326).
 *
 * **Who sees a set:** its owner, always; when shared with a site, everyone
 * who sees every record of that site. **Who changes or deletes it:** its
 * owner only. **Its records:** a reader is shown only those of the working
 * site, when they see it whole (as the Authorities screen reads, D-293:
 * records elsewhere, ones the reader can't see, and ones deleted since are
 * counted as hidden, never named), so a shared set shares a list, never
 * its owner's view. A set someone may not see answers as a missing one.
 *
 * STAFF ONLY.
 */
import {
  MAX_OWN_SETS,
  isRecordId,
  issue,
  recordSetName,
  validateRecordSetContents,
  type RecordSetContents,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  countOwnSets,
  deleteRecordSet,
  insertRecordSet,
  listRecordSets,
  readRecordSet,
  updateRecordSet,
  countGoneRecords,
  viewableSetRecords,
  type ListedRecordSet,
  type StoredRecordSet,
} from "@oculus/db/on-demand";
import { actorUser, notPermitted } from "./access.js";
import { hasOnly, own } from "./admin.js";
import { sitesFor, type SiteRunner } from "./authorities.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A set as listed: its name and size, never its records. */
export interface RecordSetSummary {
  readonly id: string;
  readonly name: string;
  readonly shared: boolean;
  /** Shared, but not with the working site: a save from here shares it here instead (S-2003). */
  readonly sharedElsewhere?: boolean;
  readonly mine: boolean;
  readonly size: number;
  readonly version: number;
  readonly updatedAt: string;
}

/** A set as read: the records the reader may see, and how many others it holds. */
export interface RecordSetView extends RecordSetSummary {
  readonly description?: string;
  readonly query?: string;
  readonly records: readonly {
    readonly id: string;
    readonly kind: string;
    readonly title: string;
  }[];
  /** Records in the set the reader may not see, or deleted since where `deleted` doesn't say so. */
  readonly hidden: number;
  /**
   * For the set's owner alone: how many were deleted since, not in `hidden`
   * (S-1436). A save goes without them; anyone else isn't told.
   */
  readonly deleted?: number;
}

export interface RecordSetOperations {
  /** The person's own sets and those shared with sites they see whole, by name. */
  listRecordSets(context: unknown): Promise<ServiceResult<readonly RecordSetSummary[]>>;
  readRecordSet(context: unknown, id: unknown): Promise<ServiceResult<RecordSetView>>;
  /**
   * Saves a set: `{ name, shared, contents, expectedVersion }`, new
   * (`expectedVersion` 0) or the owner's own. `shared`: with the working
   * site, which the person must see whole.
   */
  saveRecordSet(
    context: unknown,
    id: unknown,
    input: unknown,
  ): Promise<ServiceResult<RecordSetView>>;
  deleteRecordSet(
    context: unknown,
    id: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<null>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const MISSING = (): ServiceRefusal => refusal(["id"], "unknown_set", "There is no such set.");

function contentsOf(set: StoredRecordSet): RecordSetContents {
  const d = set.definition as Partial<RecordSetContents>;
  return { ...d, recordIds: Array.isArray(d.recordIds) ? d.recordIds : [] };
}

function summary(set: ListedRecordSet, user: UserId, siteId: SiteId | null): RecordSetSummary {
  return Object.freeze({
    id: set.id,
    name: set.name,
    shared: set.sharedSiteId !== null,
    ...(set.sharedSiteId === null || set.sharedSiteId === siteId ? {} : { sharedElsewhere: true }),
    mine: set.ownerId === user,
    size: set.size,
    version: set.version,
    updatedAt: set.updatedAt,
  });
}

export function recordSetOperations(run: SiteRunner): RecordSetOperations {
  function visible(set: StoredRecordSet, user: UserId, sites: "all" | readonly SiteId[]): boolean {
    if (set.ownerId === user) return true;
    if (set.sharedSiteId === null) return false;
    return sites === "all" || sites.includes(set.sharedSiteId as SiteId);
  }

  async function view(
    tx: Parameters<Parameters<SiteRunner>[2]>[0],
    organizationId: Parameters<typeof viewableSetRecords>[1],
    set: StoredRecordSet,
    user: UserId,
    sites: "all" | readonly SiteId[],
    siteId: SiteId | null,
  ): Promise<RecordSetView> {
    const contents = contentsOf(set);
    const records = await viewableSetRecords(tx, organizationId, contents.recordIds, sites);
    const unseen = contents.recordIds.length - records.length;
    const deleted =
      set.ownerId === user && unseen > 0
        ? await countGoneRecords(tx, organizationId, contents.recordIds)
        : 0;
    return Object.freeze({
      ...summary({ ...set, size: contents.recordIds.length }, user, siteId),
      ...(contents.description === undefined ? {} : { description: contents.description }),
      ...(contents.query === undefined ? {} : { query: contents.query }),
      records,
      hidden: Math.max(0, unseen - deleted),
      ...(deleted === 0 ? {} : { deleted }),
    });
  }

  return {
    async listRecordSets(context) {
      return run("listRecordSets", context, async (tx, who) => {
        const user = actorUser(who.actor);
        if (user === undefined) return notPermitted();
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        const list = await listRecordSets(tx, who.organizationId, user, sites.value);
        return { ok: true, value: Object.freeze(list.map((s) => summary(s, user, who.siteId))) };
      });
    },

    async readRecordSet(context, id) {
      return run("readRecordSet", context, async (tx, who) => {
        const user = actorUser(who.actor);
        if (user === undefined) return notPermitted();
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        if (typeof id !== "string" || !isRecordId(id)) return MISSING();
        const set = await readRecordSet(tx, who.organizationId, id);
        if (set === undefined || !visible(set, user, sites.value)) return MISSING();
        return {
          ok: true,
          value: await view(tx, who.organizationId, set, user, sites.value, who.siteId),
        };
      });
    },

    async saveRecordSet(context, id, input) {
      return run(
        "saveRecordSet",
        context,
        async (tx, who): Promise<ServiceResult<RecordSetView>> => {
          const user = actorUser(who.actor);
          if (user === undefined) return notPermitted();
          const sites = await sitesFor(tx, who);
          if (!sites.ok) return sites;
          if (typeof id !== "string" || !isRecordId(id)) {
            return refusal(["id"], "invalid_id", "A set ID is a lowercase version 4 UUID.");
          }
          if (!hasOnly(input, ["name", "shared", "contents", "expectedVersion"])) {
            return refusal(
              [],
              "invalid_set",
              "A set is { name, shared, contents, expectedVersion }.",
            );
          }
          const name = recordSetName(own(input, "name"));
          if (name === undefined) {
            return refusal(
              ["name"],
              "invalid_name",
              "The name is one line of 1 to 200 characters.",
            );
          }
          const contents = validateRecordSetContents(own(input, "contents"));
          if (!contents.ok) {
            return {
              ok: false,
              issues: contents.issues.map((i) => ({ ...i, path: ["contents", ...i.path] })),
            };
          }
          const shared = own(input, "shared");
          if (typeof shared !== "boolean") {
            return refusal(["shared"], "invalid_shared", "shared is true or false.");
          }
          let sharedSiteId: SiteId | null = null;
          if (shared) {
            if (
              who.siteId === null ||
              !(sites.value === "all" || sites.value.includes(who.siteId))
            ) {
              return refusal(
                ["shared"],
                "cannot_share",
                "A set is shared with the site you work in, when you see every record of it.",
              );
            }
            sharedSiteId = who.siteId;
          }
          const expected = own(input, "expectedVersion");
          if (
            typeof expected !== "number" ||
            !Number.isInteger(expected) ||
            expected < 0 ||
            expected >= 2 ** 31 - 1
          ) {
            return refusal(
              ["expectedVersion"],
              "invalid_version",
              "Name the version you started from: 0 for a new set.",
            );
          }
          const existing = await readRecordSet(tx, who.organizationId, id, { lock: true });
          if (existing === undefined) {
            if (expected !== 0) return MISSING();
            if ((await countOwnSets(tx, who.organizationId, user)) >= MAX_OWN_SETS) {
              return refusal(
                ["id"],
                "too_many_sets",
                `You keep ${String(MAX_OWN_SETS)} sets already: delete one first.`,
              );
            }
            const made = await insertRecordSet(tx, {
              organizationId: who.organizationId,
              id,
              ownerId: user,
              sharedSiteId,
              name,
              definition: contents.value,
            });
            if (made === undefined) {
              return refusal(
                ["expectedVersion"],
                "version_conflict",
                "The set was saved since you opened it.",
              );
            }
            return {
              ok: true,
              value: await view(tx, who.organizationId, made, user, sites.value, who.siteId),
            };
          }
          if (!visible(existing, user, sites.value)) return MISSING();
          if (existing.ownerId !== user) {
            return refusal(
              ["id"],
              "not_owner",
              "Only the person who made a set changes it. Save a copy instead.",
            );
          }
          if (existing.version !== expected) {
            return refusal(
              ["expectedVersion"],
              "version_conflict",
              "The set was saved since you opened it.",
            );
          }
          const saved = await updateRecordSet(tx, who.organizationId, id, {
            sharedSiteId,
            name,
            definition: contents.value,
            version: expected,
          });
          return {
            ok: true,
            value: await view(tx, who.organizationId, saved, user, sites.value, who.siteId),
          };
        },
      );
    },

    async deleteRecordSet(context, id, expectedVersion) {
      return run("deleteRecordSet", context, async (tx, who): Promise<ServiceResult<null>> => {
        const user = actorUser(who.actor);
        if (user === undefined) return notPermitted();
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        if (typeof id !== "string" || !isRecordId(id)) return MISSING();
        const existing = await readRecordSet(tx, who.organizationId, id, { lock: true });
        if (existing === undefined || !visible(existing, user, sites.value)) return MISSING();
        if (existing.ownerId !== user) {
          return refusal(["id"], "not_owner", "Only the person who made a set deletes it.");
        }
        if (existing.version !== expectedVersion) {
          return refusal(
            ["expectedVersion"],
            "version_conflict",
            "The set was saved since you opened it.",
          );
        }
        await deleteRecordSet(tx, who.organizationId, id);
        return { ok: true, value: null };
      });
    },
  };
}
