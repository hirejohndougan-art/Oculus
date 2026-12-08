/**
 * Reading a set for sync between installs (T-162c2b1, D-361 and D-359).
 * Loaded on demand (one-request mode's start-up budget).
 *
 * The context is the sync key's: its organization and its maker as the
 * actor (the API resolves the key first; nothing here sees a secret). Every
 * call checks, inside its own transaction, that the maker is still an
 * active system manager here and that the key's set still exists and is
 * still theirs (a set deleted and made again under the same ID by someone
 * else reaches nothing, D-361). It reads only the set's records.
 *
 * What travels is core's `syncContent` (the record without this install's
 * organization, site and times), hashed by `syncHash`. A set's record ID
 * no longer found here is a tombstone (`deleted`, version 1,
 * `TOMBSTONE_HASH`).
 *
 * STAFF ONLY in effect: a key acts as a system manager, within its set.
 */
import { isRecordId, issue, type OrganizationId, type RecordId } from "@oculus/core";
import { readStoredRecords, type Queryable } from "@oculus/db";
import { readRecordSet } from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The most records one page of a set's list holds (one read, S-365). */
export const SYNC_PAGE = 500;
/** The most records one content request gives. */
export const SYNC_CONTENT_BATCH = 100;

export interface SyncContentBatch {
  readonly records: readonly SyncRecordContent[];
  readonly deleted: readonly RecordId[];
  readonly unreadable: readonly RecordId[];
}

export interface SyncListEntry {
  readonly id: RecordId;
  readonly version: number;
  readonly hash: string;
  readonly deleted: boolean;
}

export interface SyncListPage {
  /** The hash's format (core's SYNC_FORMAT): a puller of another format stops. */
  readonly format: string;
  readonly records: readonly SyncListEntry[];
  /**
   * IDs of this page that can't be read whole here now: not offered, and not
   * to be taken as having left the set (review of T-162c2b1).
   */
  readonly unreadable: readonly RecordId[];
  /** The last ID of this page, to ask for the next; null on the last page. */
  readonly next: string | null;
}

export interface SyncRecordContent {
  readonly id: RecordId;
  readonly version: number;
  readonly hash: string;
  /** What travels (D-359): the record without this install's organization, site and times. */
  readonly content: Readonly<Record<string, unknown>>;
}

export interface SyncOperations {
  /** One page of the key's set, in ID order, after `after` (an ID) when given. */
  syncSetRecords(
    context: unknown,
    setId: unknown,
    options?: { readonly after?: unknown },
  ): Promise<ServiceResult<SyncListPage>>;
  /**
   * Up to SYNC_CONTENT_BATCH records of the key's set as they travel, in one
   * read (S-365); tombstones and unreadable ones listed apart.
   */
  syncRecordContents(
    context: unknown,
    setId: unknown,
    recordIds: unknown,
  ): Promise<ServiceResult<SyncContentBatch>>;
  /** One record of the key's set as it travels; a tombstone answers `deleted_record`. */
  syncRecordContent(
    context: unknown,
    setId: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<SyncRecordContent>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);

export function syncOperations(run: Runner): SyncOperations {
  /** The set's record IDs, sorted, when the maker still may use the key. */
  async function setOf(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    setId: unknown,
  ): Promise<{ ok: true; ids: readonly RecordId[] } | ServiceRefusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!access.value.systemManager) return NOT_PERMITTED();
    if (!isRecordId(setId)) return NOT_PERMITTED();
    const set = await readRecordSet(tx, who.organizationId, setId);
    // Gone, or no longer the maker's (made again by someone else): nothing.
    if (set?.ownerId !== access.userId) return NOT_PERMITTED();
    const raw: unknown =
      typeof set.definition === "object" && set.definition !== null
        ? (set.definition as { recordIds?: unknown }).recordIds
        : undefined;
    const ids = Array.isArray(raw) ? raw.filter((id): id is RecordId => isRecordId(id)) : [];
    return { ok: true, ids: [...new Set(ids)].sort() };
  }

  type Found = { entry: SyncListEntry; content?: Readonly<Record<string, unknown>> } | undefined;

  /** Each ID's entry (and content), read in one statement (S-365); undefined when unreadable. */
  async function entriesOf(
    tx: Queryable,
    org: OrganizationId,
    ids: readonly RecordId[],
  ): Promise<Map<RecordId, Found>> {
    const stored = await readStoredRecords(tx, org, ids);
    const { syncContent, syncHash, TOMBSTONE_HASH } = await core();
    const out = new Map<RecordId, Found>();
    for (const id of ids) {
      const one = stored.get(id);
      if (one === undefined) {
        out.set(id, {
          entry: Object.freeze({ id, version: 1, hash: TOMBSTONE_HASH, deleted: true }),
        });
      } else if (!one.ok) {
        // A record that can't be read whole isn't offered (it would travel broken).
        out.set(id, undefined);
      } else {
        const content = syncContent(one.value.record);
        out.set(id, {
          entry: Object.freeze({
            id,
            version: one.value.version,
            hash: syncHash(content),
            deleted: false,
          }),
          content,
        });
      }
    }
    return out;
  }

  return {
    syncRecordContents(context, setId, recordIds) {
      return run("syncRecordContents", context, async (tx, who) => {
        const set = await setOf(tx, who, setId);
        if (!set.ok) return set;
        if (
          !Array.isArray(recordIds) ||
          recordIds.length === 0 ||
          recordIds.length > SYNC_CONTENT_BATCH
        ) {
          return refusal(
            ["recordIds"],
            "invalid_ids",
            `Ask for 1 to ${String(SYNC_CONTENT_BATCH)} record IDs.`,
          );
        }
        const inSet = new Set<string>(set.ids);
        const wanted: RecordId[] = [];
        for (const id of recordIds as unknown[]) {
          // One not in the set answers as one that isn't there, nothing more.
          if (!isRecordId(id) || !inSet.has(id)) {
            return refusal(["recordIds"], "unknown_record", "There is no such record in the set.");
          }
          if (!wanted.includes(id)) wanted.push(id);
        }
        const found = await entriesOf(tx, who.organizationId, wanted);
        const records: SyncRecordContent[] = [];
        const deleted: RecordId[] = [];
        const unreadable: RecordId[] = [];
        for (const id of wanted) {
          const one = found.get(id);
          if (one === undefined) unreadable.push(id);
          else if (one.content === undefined) deleted.push(id);
          else {
            records.push(
              Object.freeze({
                id,
                version: one.entry.version,
                hash: one.entry.hash,
                content: one.content,
              }),
            );
          }
        }
        return {
          ok: true,
          value: Object.freeze({
            records: Object.freeze(records),
            deleted: Object.freeze(deleted),
            unreadable: Object.freeze(unreadable),
          }),
        };
      });
    },

    syncSetRecords(context, setId, options = {}) {
      return run("syncSetRecords", context, async (tx, who) => {
        const set = await setOf(tx, who, setId);
        if (!set.ok) return set;
        const after = options.after;
        if (after !== undefined && !isRecordId(after)) {
          return refusal(["after"], "invalid_id", "after is a record ID from the last page.");
        }
        const rest = after === undefined ? set.ids : set.ids.filter((id) => id > after);
        const page = rest.slice(0, SYNC_PAGE);
        const records: SyncListEntry[] = [];
        const unreadable: RecordId[] = [];
        const found = await entriesOf(tx, who.organizationId, page);
        for (const id of page) {
          const one = found.get(id);
          if (one === undefined) unreadable.push(id);
          else records.push(one.entry);
        }
        return {
          ok: true,
          value: Object.freeze({
            format: (await core()).SYNC_FORMAT,
            records: Object.freeze(records),
            unreadable: Object.freeze(unreadable),
            next: rest.length > SYNC_PAGE ? (page[page.length - 1] ?? null) : null,
          }),
        };
      });
    },

    syncRecordContent(context, setId, recordId) {
      return run("syncRecordContent", context, async (tx, who) => {
        const set = await setOf(tx, who, setId);
        if (!set.ok) return set;
        if (!isRecordId(recordId) || !set.ids.includes(recordId)) {
          return refusal(["recordId"], "unknown_record", "There is no such record in the set.");
        }
        const found = (await entriesOf(tx, who.organizationId, [recordId])).get(recordId);
        if (found === undefined) {
          return refusal(["recordId"], "unreadable_record", "This record can't be read whole now.");
        }
        if (found.content === undefined) {
          return refusal(["recordId"], "deleted_record", "This record was deleted here.");
        }
        return {
          ok: true,
          value: Object.freeze({
            id: recordId,
            version: found.entry.version,
            hash: found.entry.hash,
            content: found.content,
          }),
        };
      });
    },
  };
}

/** Core's sync module, its own entry point (loaded with this one, D-273). */
async function core(): Promise<typeof import("@oculus/core/sync-plan")> {
  return import("@oculus/core/sync-plan");
}
