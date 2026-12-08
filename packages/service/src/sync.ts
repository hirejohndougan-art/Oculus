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
import { readStoredRecord, type Queryable } from "@oculus/db";
import { readRecordSet } from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The most records one page of a set's list holds. */
export const SYNC_PAGE = 500;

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

  async function entryOf(
    tx: Queryable,
    org: OrganizationId,
    id: RecordId,
  ): Promise<{ entry: SyncListEntry; content?: Readonly<Record<string, unknown>> } | undefined> {
    const stored = await readStoredRecord(tx, org, id);
    if (stored === undefined) {
      return {
        entry: Object.freeze({
          id,
          version: 1,
          hash: (await core()).TOMBSTONE_HASH,
          deleted: true,
        }),
      };
    }
    // A record that can't be read whole isn't offered (it would travel broken).
    if (!stored.ok) return undefined;
    const { syncContent, syncHash } = await core();
    const content = syncContent(stored.value.record);
    return {
      entry: Object.freeze({
        id,
        version: stored.value.version,
        hash: syncHash(content),
        deleted: false,
      }),
      content,
    };
  }

  return {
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
        for (const id of page) {
          const found = await entryOf(tx, who.organizationId, id);
          if (found === undefined) unreadable.push(id);
          else records.push(found.entry);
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
        const found = await entryOf(tx, who.organizationId, recordId);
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
