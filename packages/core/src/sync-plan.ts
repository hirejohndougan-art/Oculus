/**
 * The sync plan between two installs (T-162c1, D-359 after D-346): pure
 * core, no network. Given the records of one chosen set as each install
 * holds them now, and what both agreed on at the last sync, it says what to
 * copy each way, what to delete, and what is a **conflict** held for a
 * person: never overwritten either way.
 *
 * **The inputs.** Each side lists its records of the set: `id` (records keep
 * their IDs on both installs, D-346), `version` (that side's own, so a copy
 * can be applied at the version it was planned from), `hash` (a SHA-256 of
 * the content that travels, worked out the same way on both sides) and
 * `deleted` (a tombstone: deletions travel too). `agreed` lists, per ID, the
 * content hash both sides held after the last sync that settled it (a
 * deleted record's hash is the word `deleted`).
 *
 * **Per record.** "Changed" means its hash (or tombstone) differs from what
 * was agreed. Changed on one side only: copied to the other (or deleted
 * there). Changed on both to the same content: settled, nothing copied.
 * Changed on both differently, or first seen on both sides with different
 * content: a conflict. Gone from one side's list altogether (left the set,
 * not deleted): `left`, never a deletion. A copy against the sync's
 * `direction` (`pull` only, or `push` only) is `skipped`, with the reason.
 *
 * **Bounded.** At most MAX_SYNC_RECORDS records a side, and at most
 * `batch` copies and deletions a plan (MAX_SYNC_BATCH by default); `more`
 * says another run is needed. Conflicts, settled and left records are all
 * listed (they cost nothing to apply).
 */
import { createHash } from "node:crypto";
import { issue, type Issue, type Validated } from "./issues.js";
import { isRecordId, type RecordId } from "./record-id.js";

export const MAX_SYNC_RECORDS = 100_000;
export const MAX_SYNC_BATCH = 500;
export const DEFAULT_SYNC_BATCH = 100;

/** The agreed hash of a record both sides hold deleted. */
export const DELETED_HASH = "deleted";

export const SYNC_DIRECTIONS = ["both", "pull", "push"] as const;
export type SyncDirection = (typeof SYNC_DIRECTIONS)[number];

/** One record of the chosen set as one install holds it now. */
export interface SyncEntry {
  readonly id: RecordId;
  readonly version: number;
  /** SHA-256 of the content that travels, lowercase hex. */
  readonly hash: string;
  readonly deleted: boolean;
}

/** What both sides held after the last sync that settled a record. */
export interface SyncAgreed {
  readonly id: RecordId;
  /** The content hash, or DELETED_HASH. */
  readonly hash: string;
}

/** Copy one side's record to the other, or delete it there. */
export interface SyncCopy {
  readonly id: RecordId;
  readonly action: "copy" | "delete";
  /** The version copied from, on the side it comes from. */
  readonly fromVersion: number;
  /** The version it replaces on the other side; absent for a create. */
  readonly overVersion?: number;
  /**
   * True when the other side doesn't list the record: the copy may only
   * **create** it. A record of that ID already there (outside the set, or
   * named by a peer that shouldn't) is refused, never overwritten (review
   * of T-162c1).
   */
  readonly create: boolean;
  /**
   * The hash to agree once it is applied: the applier records it only when
   * its own hash of what it now holds equals it, and holds the record as a
   * conflict otherwise, so two installs never copy back and forth.
   */
  readonly hash: string;
}

export interface SyncConflict {
  readonly id: RecordId;
  readonly local: SyncEntry;
  readonly remote: SyncEntry;
  /** What was agreed last, if anything. */
  readonly agreed?: string;
}

export interface SyncSkip {
  readonly id: RecordId;
  /** Against the direction, or excluded by the caller (a copy that keeps failing). */
  readonly reason: "not_pulled" | "not_pushed" | "excluded";
}

export interface SyncPlan {
  /** Remote → local. */
  readonly pull: readonly SyncCopy[];
  /** Local → remote. */
  readonly push: readonly SyncCopy[];
  readonly conflicts: readonly SyncConflict[];
  /** Records now the same on both sides without a copy: their new agreed hash. */
  readonly settled: readonly SyncAgreed[];
  /**
   * Records agreed once and gone from one side's list (left the set there):
   * nothing is copied or deleted. The caller **keeps their agreed entry**,
   * so they are listed here on every run and never come back as new
   * records; once a record is back in both lists it syncs again.
   */
  readonly left: readonly RecordId[];
  readonly skipped: readonly SyncSkip[];
  /** More copies wait than this plan's batch held. */
  readonly more: boolean;
}

export interface SyncPlanInput {
  readonly local: readonly unknown[];
  readonly remote: readonly unknown[];
  readonly agreed: readonly unknown[];
  readonly direction?: unknown;
  readonly batch?: unknown;
  /** IDs to leave out of this run's copies (ones that keep failing), so the rest progress. */
  readonly exclude?: readonly unknown[];
}

/** The most issues one refusal lists. */
const MAX_ISSUES = 100;

const HASH = /^[0-9a-f]{64}$/;

function own(value: object, key: string): unknown {
  return Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
}

function plain(value: unknown): value is object {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function readEntries(
  list: unknown,
  side: "local" | "remote",
  issues: Issue[],
): Map<RecordId, SyncEntry> {
  const out = new Map<RecordId, SyncEntry>();
  if (!Array.isArray(list)) {
    issues.push(issue([side], "not_a_list", `${side} is a list of records.`));
    return out;
  }
  if (list.length > MAX_SYNC_RECORDS) {
    issues.push(
      issue([side], "too_many", `At most ${String(MAX_SYNC_RECORDS)} records a side in one sync.`),
    );
    return out;
  }
  list.forEach((raw: unknown, i) => {
    const at = [side, i];
    if (!plain(raw)) {
      issues.push(issue(at, "not_an_object", "Each record is { id, version, hash, deleted }."));
      return;
    }
    for (const key of Object.keys(raw)) {
      if (!["id", "version", "hash", "deleted"].includes(key)) {
        issues.push(issue([...at, key], "unknown_property", "Not a property of a synced record."));
      }
    }
    const id = own(raw, "id");
    const version = own(raw, "version");
    const hash = own(raw, "hash");
    const deleted = own(raw, "deleted");
    let ok = true;
    if (!isRecordId(id)) {
      issues.push(issue([...at, "id"], "invalid_id", "The record is a record ID."));
      ok = false;
    } else if (out.has(id)) {
      issues.push(issue([...at, "id"], "duplicate", "A record is listed once a side."));
      ok = false;
    }
    if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
      issues.push(
        issue([...at, "version"], "invalid_version", "The version is a whole number from 1."),
      );
      ok = false;
    }
    if (typeof hash !== "string" || !HASH.test(hash)) {
      issues.push(issue([...at, "hash"], "invalid_hash", "The hash is a SHA-256, lowercase hex."));
      ok = false;
    }
    if (typeof deleted !== "boolean") {
      issues.push(issue([...at, "deleted"], "invalid_deleted", "deleted is true or false."));
      ok = false;
    }
    if (ok) {
      out.set(
        id as RecordId,
        Object.freeze({
          id: id as RecordId,
          version: version as number,
          hash: hash as string,
          deleted: deleted as boolean,
        }),
      );
    }
  });
  return out;
}

function readAgreed(list: unknown, issues: Issue[]): Map<RecordId, string> {
  const out = new Map<RecordId, string>();
  if (!Array.isArray(list)) {
    issues.push(issue(["agreed"], "not_a_list", "agreed is a list."));
    return out;
  }
  if (list.length > MAX_SYNC_RECORDS) {
    issues.push(
      issue(["agreed"], "too_many", `At most ${String(MAX_SYNC_RECORDS)} agreed records.`),
    );
    return out;
  }
  list.forEach((raw: unknown, i) => {
    const at = ["agreed", i];
    if (!plain(raw)) {
      issues.push(issue(at, "not_an_object", "Each agreed record is { id, hash }."));
      return;
    }
    for (const key of Object.keys(raw)) {
      if (key !== "id" && key !== "hash") {
        issues.push(issue([...at, key], "unknown_property", "Not a property of an agreed record."));
      }
    }
    const id = own(raw, "id");
    const hash = own(raw, "hash");
    if (!isRecordId(id)) {
      issues.push(issue([...at, "id"], "invalid_id", "The record is a record ID."));
    } else if (out.has(id)) {
      issues.push(issue([...at, "id"], "duplicate", "A record is agreed once."));
    } else if (typeof hash !== "string" || !(hash === DELETED_HASH || HASH.test(hash))) {
      issues.push(issue([...at, "hash"], "invalid_hash", "The hash is a SHA-256 or `deleted`."));
    } else out.set(id, hash);
  });
  return out;
}

/** What a side holds, as compared with what was agreed. */
function stateOf(entry: SyncEntry): string {
  return entry.deleted ? DELETED_HASH : entry.hash;
}

/** The plan for one sync run (D-359). Never throws. */
export function planSync(input: SyncPlanInput): Validated<SyncPlan> {
  try {
    const issues: Issue[] = [];
    if (!plain(input)) {
      return { ok: false, issues: [issue([], "not_an_object", "The sync input is an object.")] };
    }
    const directionIn = own(input, "direction");
    const direction = directionIn === undefined ? "both" : directionIn;
    if (!(SYNC_DIRECTIONS as readonly unknown[]).includes(direction)) {
      issues.push(
        issue(
          ["direction"],
          "invalid_direction",
          `direction is one of: ${SYNC_DIRECTIONS.join(", ")}.`,
        ),
      );
    }
    const batchGiven = own(input, "batch");
    const batchIn = batchGiven === undefined ? DEFAULT_SYNC_BATCH : batchGiven;
    if (
      typeof batchIn !== "number" ||
      !Number.isSafeInteger(batchIn) ||
      batchIn < 1 ||
      batchIn > MAX_SYNC_BATCH
    ) {
      issues.push(
        issue(
          ["batch"],
          "invalid_batch",
          `batch is a whole number from 1 to ${String(MAX_SYNC_BATCH)}.`,
        ),
      );
    }
    const local = readEntries(own(input, "local"), "local", issues);
    const remote = readEntries(own(input, "remote"), "remote", issues);
    const agreed = readAgreed(own(input, "agreed"), issues);
    const excludeGiven = own(input, "exclude");
    const excludeIn = excludeGiven === undefined ? [] : excludeGiven;
    const exclude = new Set<string>();
    if (!Array.isArray(excludeIn) || excludeIn.length > MAX_SYNC_RECORDS) {
      issues.push(issue(["exclude"], "not_a_list", "exclude is a list of record IDs."));
    } else {
      (excludeIn as unknown[]).forEach((id, i) => {
        if (isRecordId(id)) exclude.add(id);
        else issues.push(issue(["exclude", i], "invalid_id", "Each is a record ID."));
      });
    }
    if (issues.length > 0) return { ok: false, issues: issues.slice(0, MAX_ISSUES) };
    const batch = batchIn as number;
    const mayPull = direction !== "push";
    const mayPush = direction !== "pull";

    const pull: SyncCopy[] = [];
    const push: SyncCopy[] = [];
    const conflicts: SyncConflict[] = [];
    const settled: SyncAgreed[] = [];
    const left: RecordId[] = [];
    const skipped: SyncSkip[] = [];
    let waiting = 0;

    const copy = (from: SyncEntry, over: SyncEntry | undefined): SyncCopy =>
      Object.freeze({
        id: from.id,
        action: from.deleted ? "delete" : "copy",
        fromVersion: from.version,
        ...(over === undefined ? {} : { overVersion: over.version }),
        create: over === undefined,
        hash: stateOf(from),
      });
    const send = (to: SyncCopy[], from: SyncEntry, over: SyncEntry | undefined): void => {
      if (exclude.has(from.id)) {
        skipped.push({ id: from.id, reason: "excluded" });
        return;
      }
      if (pull.length + push.length >= batch) {
        waiting += 1;
        return;
      }
      to.push(copy(from, over));
    };

    // Every ID either side lists, or was agreed, in a fixed order.
    const ids = [
      ...new Set<RecordId>([...local.keys(), ...remote.keys(), ...agreed.keys()]),
    ].sort();
    for (const id of ids) {
      const l = local.get(id);
      const r = remote.get(id);
      const base = agreed.get(id);
      if (l === undefined && r === undefined) {
        // Agreed once, listed by neither now: it left the set on both sides.
        left.push(id);
        continue;
      }
      if (base !== undefined && (l === undefined || r === undefined)) {
        // Left the set on one side (not deleted): no longer synced, nothing copied.
        left.push(id);
        continue;
      }
      if (l === undefined || r === undefined) {
        // New on one side only. A tombstone of a record the other never had needs nothing.
        const from = l ?? r;
        if (from === undefined || from.deleted) continue;
        if (l !== undefined) {
          if (mayPush) send(push, l, undefined);
          else skipped.push({ id, reason: "not_pushed" });
        } else if (mayPull) send(pull, from, undefined);
        else skipped.push({ id, reason: "not_pulled" });
        continue;
      }
      const ls = stateOf(l);
      const rs = stateOf(r);
      if (ls === rs) {
        if (base !== ls) settled.push({ id, hash: ls });
        continue;
      }
      const localChanged = base === undefined || ls !== base;
      const remoteChanged = base === undefined || rs !== base;
      if (localChanged && remoteChanged) {
        conflicts.push(
          Object.freeze({
            id,
            local: l,
            remote: r,
            ...(base === undefined ? {} : { agreed: base }),
          }),
        );
      } else if (localChanged) {
        if (mayPush) send(push, l, r);
        else skipped.push({ id, reason: "not_pushed" });
      } else if (mayPull) send(pull, r, l);
      else skipped.push({ id, reason: "not_pulled" });
    }

    return {
      ok: true,
      value: Object.freeze({
        pull: Object.freeze(pull),
        push: Object.freeze(push),
        conflicts: Object.freeze(conflicts),
        settled: Object.freeze(settled),
        left: Object.freeze(left),
        skipped: Object.freeze(skipped),
        more: waiting > 0,
      }),
    };
  } catch {
    return {
      ok: false,
      issues: [issue([], "unreadable", "The sync input could not be read as plain data.")],
    };
  }
}

// ---------------------------------------------------------------------------
// What travels, and its hash (T-162c2b1, D-359).

/** A record's own keys that stay on each install: where it is kept and when. */
const LOCAL_KEYS: ReadonlySet<string> = new Set([
  "organizationId",
  "siteId",
  "createdAt",
  "updatedAt",
]);

/** One file of a digital asset as it travels (T-162c4a, D-490): its content hash, size and name. */
export interface SyncFile {
  /** SHA-256 of the bytes, lowercase hex: the file's identity on both installs. */
  readonly sha256: string;
  readonly size: number;
  /** The name it was uploaded with (a rename travels as a removal and an attach). */
  readonly name: string;
}

/** The most files one record's content lists (an asset with more doesn't travel whole). */
export const MAX_SYNC_FILES = 1000;
/** The longest file name that travels (as `cleanFileName` keeps them). */
const MAX_SYNC_FILE_NAME = 255;

/**
 * A copy's `files` as plain data: a list of at most MAX_SYNC_FILES
 * `{ sha256, size, name }`, no content twice. Undefined when anything is
 * off (the applier refuses the copy). An absent list is an empty one.
 */
export function readSyncFiles(value: unknown): readonly SyncFile[] | undefined {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_SYNC_FILES) return undefined;
  const out: SyncFile[] = [];
  const seen = new Set<string>();
  for (const item of value as unknown[]) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return undefined;
    const keys = Object.keys(item);
    if (keys.length !== 3 || !["sha256", "size", "name"].every((k) => Object.hasOwn(item, k))) {
      return undefined;
    }
    const { sha256, size, name } = item as Record<string, unknown>;
    if (typeof sha256 !== "string" || !HASH.test(sha256) || seen.has(sha256)) return undefined;
    if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 1) return undefined;
    if (
      typeof name !== "string" ||
      name.length === 0 ||
      name.length > MAX_SYNC_FILE_NAME ||
      // No control characters (C0, DEL, C1).
      Array.from(name).some((ch) => {
        const c = ch.codePointAt(0) ?? 0;
        return c < 32 || c === 127 || (c >= 0x80 && c <= 0x9f);
      })
    ) {
      return undefined;
    }
    seen.add(sha256);
    out.push(Object.freeze({ sha256, size, name }));
  }
  return Object.freeze(out);
}

/**
 * What of a record travels to the other install: the record without this
 * install's organization, site and times, and, when it has any, its files
 * (T-162c4a, D-490) as `files`, by content hash (sorted by it), size and
 * name: never a file's ID, uploader or time here. A copy of plain data,
 * never the caller's own objects.
 */
export function syncContent(
  record: object,
  files: readonly SyncFile[] = [],
): Readonly<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (!LOCAL_KEYS.has(key) && key !== "files") out[key] = value;
  }
  if (files.length > 0) {
    out.files = [...files]
      .map((f) => ({ sha256: f.sha256, size: f.size, name: f.name }))
      .sort((a, b) => (a.sha256 < b.sha256 ? -1 : a.sha256 > b.sha256 ? 1 : 0));
  }
  return JSON.parse(JSON.stringify(out)) as Readonly<Record<string, unknown>>;
}

/** JSON with every object's keys in UTF-16 code-unit order (as RFC 8785), so equal content has equal text. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  // undefined for a function or symbol, which plain data never holds.
  const text = JSON.stringify(value) as string | undefined;
  return text ?? "null";
}

/**
 * The hash's format: a change to what travels or how it is written changes
 * this. 2 (T-162c4a, D-490): a digital asset's files travel in its content.
 */
export const SYNC_FORMAT = "oculus-sync-2";

/**
 * The content hash D-359 compares: SHA-256 of the format line and the
 * canonical JSON of what travels, so installs of different formats never
 * take each other's hashes as equal.
 */
export function syncHash(content: unknown): string {
  return createHash("sha256")
    .update(`${SYNC_FORMAT}\n${canonicalJson(content)}`, "utf8")
    .digest("hex");
}

/** The hash a tombstone carries (its `deleted` flag is what the plan reads). */
export const TOMBSTONE_HASH = createHash("sha256").update("deleted", "utf8").digest("hex");
