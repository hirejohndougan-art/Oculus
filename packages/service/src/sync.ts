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
import { isRecordId, issue, type OrganizationId, type RecordId, type SiteId } from "@oculus/core";
import {
  readRecordPlace,
  readStoredRecords,
  readWorkflowState,
  sql,
  type Queryable,
} from "@oculus/db";
import { readRecordSet, updateRecordSet } from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { SavedRecord, ServiceRefusal, ServiceResult } from "./service.js";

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

/**
 * The ordinary save, lent by the service for applying a copy (T-162c2b2,
 * D-365): every check of a person's save runs, in the caller's transaction.
 */
export interface SyncWriters {
  create(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string; siteId: SiteId | null },
    draft: unknown,
    reason: string,
    id: RecordId,
  ): Promise<ServiceResult<SavedRecord>>;
  update(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string; siteId: SiteId | null },
    recordId: RecordId,
    draft: unknown,
    options: { readonly expectedVersion: number; readonly reason: string },
  ): Promise<ServiceResult<SavedRecord>>;
  heldForReview(
    tx: Queryable,
    org: OrganizationId,
    recordId: RecordId,
  ): Promise<ServiceRefusal | undefined>;
}

/** What applying a copy did (T-162c2b2). */
export interface SyncApplied {
  readonly id: RecordId;
  /**
   * `created`, `updated`, `unchanged` (the copy matched already), or
   * `withdraw`: a deletion that arrived, for a published record here, which
   * the caller makes the ordinary withdrawal (undone by publishing again);
   * `kept`: a deletion of a record not published here, which changes nothing.
   */
  readonly applied: "created" | "updated" | "unchanged" | "withdraw" | "kept";
  /** The record's version here now. */
  readonly version: number;
  /** Its content hash here now (D-359: the caller agrees only when it equals the plan's). */
  readonly hash: string;
}

/** The most records a set holds (D-353). */
const MAX_SET_RECORDS = 5000;

/** The longest name of the other install written in the change log's reason. */
const MAX_FROM = 100;

export interface SyncOperations {
  /**
   * Applies one copied version from the other install (T-162c2b2, D-365):
   * `{ create: true, content }` makes a record of that ID (refused when one
   * exists here) and adds it to the key's set; `{ version, content }` saves
   * the content over the set's record at that version; `{ version, content:
   * null }` is a deletion that arrived (`withdraw` or `kept`, never a
   * purge). `from` is the key's name, for the change log.
   */
  syncApplyCopy(
    context: unknown,
    setId: unknown,
    from: unknown,
    recordId: unknown,
    input: unknown,
  ): Promise<ServiceResult<SyncApplied>>;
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

export function syncOperations(run: Runner, writers?: SyncWriters): SyncOperations {
  /** The set's record IDs, sorted, when the maker still may use the key. */
  async function setOf(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    setId: unknown,
    options: { readonly lock?: boolean } = {},
  ): Promise<
    | {
        ok: true;
        ids: readonly RecordId[];
        set: NonNullable<Awaited<ReturnType<typeof readRecordSet>>>;
      }
    | ServiceRefusal
  > {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!access.value.systemManager) return NOT_PERMITTED();
    if (!isRecordId(setId)) return NOT_PERMITTED();
    const set = await readRecordSet(tx, who.organizationId, setId, options);
    // Gone, or no longer the maker's (made again by someone else): nothing.
    if (set?.ownerId !== access.userId) return NOT_PERMITTED();
    const raw: unknown =
      typeof set.definition === "object" && set.definition !== null
        ? (set.definition as { recordIds?: unknown }).recordIds
        : undefined;
    const ids = Array.isArray(raw) ? raw.filter((id): id is RecordId => isRecordId(id)) : [];
    return { ok: true, ids: [...new Set(ids)].sort(), set };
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

  /** A saved record's version and hash as they now are here. */
  async function hashed(saved: SavedRecord): Promise<{ version: number; hash: string }> {
    const { syncContent, syncHash } = await core();
    return { version: saved.version, hash: syncHash(syncContent(saved.record)) };
  }

  return {
    syncApplyCopy(context, setId, from, recordId, input) {
      return run("syncApplyCopy", context, async (tx, who): Promise<ServiceResult<SyncApplied>> => {
        if (writers === undefined) throw new Error("applying a copy needs the service's writers");
        // The set row held until COMMIT: its records can't change meanwhile.
        const set = await setOf(tx, who, setId, { lock: true });
        if (!set.ok) return set;
        const org = who.organizationId;
        if (!hasOnly(input, ["content", "version", "create"])) {
          return refusal(["copy"], "invalid_copy", "A copy is its content, version and create.");
        }
        const content = own(input, "content");
        const create = own(input, "create");
        const version = own(input, "version");
        if (
          !(content === null || (typeof content === "object" && !Array.isArray(content))) ||
          (create !== undefined && typeof create !== "boolean")
        ) {
          return refusal(["copy"], "invalid_copy", "A copy's content is a record or null.");
        }
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "unknown_record", "There is no such record in the set.");
        }
        const name = cleanName(from);
        const reason = `Copied from ${name} (sync)`;
        if (create === true) {
          if (content === null) {
            return refusal(["copy"], "invalid_copy", "A record is made from its content.");
          }
          // What travels names its own record: never another than the address.
          const named = own(content, "id");
          if (named !== undefined && named !== recordId) {
            return refusal(
              ["copy", "content", "id"],
              "wrong_record",
              "The copy names another record.",
            );
          }
          // Create-only (D-359): a record of that ID already here is refused,
          // whatever set it is in (a peer can name any ID it knows).
          if ((await readRecordPlace(tx, org, recordId)) !== undefined) {
            return refusal(["recordId"], "record_exists", "A record of this ID is already here.");
          }
          if (set.ids.length >= MAX_SET_RECORDS) {
            return refusal(["copy"], "set_full", "The key's set holds as many records as it may.");
          }
          const reach = outsideReach(content, set.ids, undefined);
          if (reach !== undefined) return reach;
          const site = await siteFor(tx, org, content, set.ids);
          if (site === undefined) {
            return refusal(
              ["copy"],
              "no_site",
              "None of the set's records is here yet to say which site a new one joins.",
            );
          }
          const draft: Record<string, unknown> = { ...content };
          delete draft.id;
          // The site doesn't travel (D-361): the one chosen here, never the peer's.
          delete draft.siteId;
          const saved = await writers.create(
            tx,
            { organizationId: org, actor: who.actor, siteId: site },
            draft,
            reason,
            recordId,
          );
          if (!saved.ok) return saved;
          // It joins the key's set, so the next run finds it agreed.
          const definition = {
            ...(set.set.definition as Record<string, unknown>),
            // Appended to the owner's list as it is, keeping its order.
            recordIds: [...storedIds(set.set.definition), recordId],
          };
          await updateRecordSet(tx, org, set.set.id, {
            sharedSiteId: set.set.sharedSiteId as SiteId | null,
            name: set.set.name,
            definition,
            version: set.set.version,
          });
          return {
            ok: true,
            value: Object.freeze({
              id: recordId,
              applied: "created",
              ...(await hashed(saved.value)),
            }),
          };
        }
        if (!set.ids.includes(recordId)) {
          return refusal(["recordId"], "unknown_record", "There is no such record in the set.");
        }
        // What travels names its own record: never another than the address.
        const named = content === null ? undefined : own(content, "id");
        if (named !== undefined && named !== recordId) {
          return refusal(
            ["copy", "content", "id"],
            "wrong_record",
            "The copy names another record.",
          );
        }
        const place = await readRecordPlace(tx, org, recordId);
        if (place === undefined) {
          return refusal(["recordId"], "deleted_record", "This record was deleted here.");
        }
        if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
          return refusal(
            ["copy", "version"],
            "invalid_version",
            "Say the version the copy was planned from.",
          );
        }
        if (version !== place.version) {
          return refusal(
            ["copy", "version"],
            "version_conflict",
            "The record changed here since the plan was made: plan again.",
          );
        }
        if (content === null) {
          // A deletion that arrived: never a purge (D-359). A published
          // record is withdrawn by the caller (the ordinary withdrawal, so it
          // can be published again); anything else stays as it is.
          const state = await readWorkflowState(tx, org, recordId);
          const stored = (await readStoredRecords(tx, org, [recordId])).get(recordId);
          const { syncContent, syncHash } = await core();
          const hash = stored?.ok === true ? syncHash(syncContent(stored.value.record)) : "";
          return {
            ok: true,
            value: Object.freeze({
              id: recordId,
              applied: state?.state === "published" ? "withdraw" : "kept",
              version: place.version,
              hash,
            }),
          };
        }
        const reach = outsideReach(content, set.ids, place);
        if (reach !== undefined) return reach;
        const draft: Record<string, unknown> = { ...content, id: recordId };
        // It stays on its site here: the site doesn't travel (D-361; review:
        // a peer naming a site could move a record with none onto it).
        delete draft.siteId;
        if (place.siteId !== null) draft.siteId = place.siteId;
        const saved = await writers.update(
          tx,
          { organizationId: org, actor: who.actor, siteId: place.siteId },
          recordId,
          draft,
          { expectedVersion: version, reason },
        );
        if (!saved.ok) return saved;
        if (saved.value.changed) {
          // A change that reaches the public waits for review where the
          // organization reviews them: refused here, as a person's save is.
          const held = await writers.heldForReview(tx, org, recordId);
          if (held !== undefined) return held;
        }
        return {
          ok: true,
          value: Object.freeze({
            id: recordId,
            applied: saved.value.changed ? "updated" : "unchanged",
            ...(await hashed(saved.value)),
          }),
        };
      });
    },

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

/**
 * Which site a record made from a copy joins (D-365): its parent's, when the
 * parent is here; else the site most of the set's records here are on (the
 * first in ID order on a tie); undefined when none is here yet.
 */
async function siteFor(
  tx: Queryable,
  org: OrganizationId,
  content: object,
  ids: readonly RecordId[],
): Promise<SiteId | undefined> {
  const parent = own(content, "parentId");
  if (isRecordId(parent)) {
    const place = await readRecordPlace(tx, org, parent);
    if (place?.siteId !== undefined && place.siteId !== null) return place.siteId;
  }
  // One read (a set holds up to 5,000 records).
  const [row] = await tx.rows<{ site_id: string }>(sql`
    SELECT site_id::text AS site_id FROM public.records
    WHERE organization_id = ${org}::uuid AND id = ANY(${[...ids]}::uuid[]) AND site_id IS NOT NULL
    GROUP BY site_id ORDER BY count(*) DESC, min(id::text) LIMIT 1`);
  return row === undefined ? undefined : (row.site_id as SiteId);
}

/** The other install's name for the change log: no control characters, at most MAX_FROM code points. */
function cleanName(from: unknown): string {
  if (typeof from !== "string") return "another install";
  const kept = Array.from(from)
    .filter((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return c >= 32 && c !== 127 && !(c >= 0x80 && c <= 0x9f);
    })
    .slice(0, MAX_FROM)
    .join("")
    .trim();
  return kept === "" ? "another install" : kept;
}

/** The set's stored record IDs in the owner's order (valid IDs only). */
function storedIds(definition: unknown): RecordId[] {
  const raw =
    typeof definition === "object" && definition !== null
      ? (definition as { recordIds?: unknown }).recordIds
      : undefined;
  return Array.isArray(raw) ? raw.filter((id): id is RecordId => isRecordId(id)) : [];
}

/**
 * A copy may place its record only among the set's records (review of
 * T-162c2b2): its parent and what it represents are records of the set, or
 * what the record here already has. Links in fields are left to D-365's
 * follow-up (S-368).
 */
function outsideReach(
  content: object,
  ids: readonly RecordId[],
  here: { readonly parentId: string | null; readonly represents: string | null } | undefined,
): ServiceRefusal | undefined {
  for (const [key, current] of [
    ["parentId", here?.parentId ?? null],
    ["represents", here?.represents ?? null],
  ] as const) {
    const value = own(content, key);
    if (value === undefined || value === null || value === current) continue;
    if (!isRecordId(value) || !ids.includes(value)) {
      return refusal(
        ["copy", "content", key],
        "outside_set",
        "A copy places its record only among the records of the key's set.",
      );
    }
  }
  return undefined;
}
