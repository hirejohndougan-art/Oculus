/**
 * Quick capture's queue (T-145c, D-337): photos and new drafts taken in the
 * stacks wait in this browser's own storage (IndexedDB) until the server has
 * them, so a loss of signal loses nothing. Each entry is sent with the
 * ordinary calls (`POST /api/records`, the files upload), so the server
 * checks every step as it always does; an entry leaves the queue only when
 * the server has said yes, or when the person deletes it.
 *
 * What it keeps, and for how long:
 * - only what the person entered on Quick capture (the draft's fields, the
 *   photos and the title of the record they go on), tagged with who entered
 *   it; nothing the server sent;
 * - at most `MAX_ENTRIES` entries, each for at most `MAX_AGE_MS`;
 * - everything is deleted when the person signs out, and a different person
 *   signing in on this browser deletes the last person's entries before
 *   anything else is read. An idle sign-out or an ended session keeps them
 *   for the same person, so a phone left too long without signal doesn't
 *   lose the morning's photos.
 *
 * Steps that make something on the server are written back before the next
 * step (the draft's new record, a photo's scan record), so a page closed
 * half-way never makes the same record twice.
 */
import { ApiError, api, problemText, uploadFile } from "../api";

/** How many entries the queue holds at most. */
export const MAX_ENTRIES = 200;
/** How long an entry is kept, sent or not: 7 days. */
export const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** What a photo goes on: a record the server has, or a draft still queued. */
export type PhotoTarget = { readonly recordId: string } | { readonly draftKey: number };

interface Common {
  /** Given by the store when added. */
  readonly key: number;
  /** The person who entered it (`userId`). */
  readonly owner: string;
  readonly siteId: string;
  readonly createdAt: number;
  /** `refused`: the server said no; it waits for the person to try again or delete it. */
  readonly state: "waiting" | "refused";
  readonly message?: string;
}

export interface QueuedDraft extends Common {
  readonly kind: "draft";
  readonly title: string;
  /** The record as `POST /api/records` takes it. */
  readonly record: Readonly<Record<string, unknown>>;
  /** Set once the server made it, so it is never made twice. */
  readonly recordId?: string;
}

export interface QueuedPhoto extends Common {
  readonly kind: "photo";
  readonly target: PhotoTarget;
  /** The record it goes on, as the person saw it. */
  readonly targetTitle: string;
  /** The template its scan record is made with (one that allows digital assets). */
  readonly templateKey: string;
  readonly name: string;
  readonly mediaType: string;
  readonly file: Blob;
  /** Its scan record, once made, so a failed upload is tried again on the same one. */
  readonly scan?: { readonly id: string; readonly version: number };
}

export type QueueEntry = QueuedDraft | QueuedPhoto;
export type NewEntry = Omit<QueuedDraft, "key"> | Omit<QueuedPhoto, "key">;
/** What a screen adds: the queue fills in who, where, when and the state. */
export type EntryInput =
  | Omit<QueuedDraft, "key" | "owner" | "siteId" | "createdAt" | "state">
  | Omit<QueuedPhoto, "key" | "owner" | "siteId" | "createdAt" | "state">;

/** Where entries are kept: IndexedDB in the browser, a stand-in in tests. */
export interface QueueStore {
  all(): Promise<QueueEntry[]>;
  add(entry: NewEntry): Promise<number>;
  put(entry: QueueEntry): Promise<void>;
  remove(key: number): Promise<void>;
  clear(): Promise<void>;
}

/** The queue is full, or the browser has no room or no storage for it. */
export class QueueFullError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QueueFullError";
  }
}

// ---------------------------------------------------------------------------
// IndexedDB

/** The browser's IndexedDB, or undefined where there is none (tests, old browsers). */
function browserIndexedDb(): IDBFactory | undefined {
  return (globalThis as { indexedDB?: IDBFactory }).indexedDB;
}

const DB_NAME = "oculus-capture";
const STORE = "queue";

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => {
      resolve(req.result);
    };
    req.onerror = () => {
      reject(req.error ?? new Error("IndexedDB request failed"));
    };
  });
}

let opened: Promise<IDBDatabase> | undefined;

function database(factory: IDBFactory): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = factory.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: "key", autoIncrement: true });
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab deleting the queue (a sign-out) must not wait on this one.
      db.onversionchange = () => {
        db.close();
        opened = undefined;
      };
      resolve(db);
    };
    req.onerror = () => {
      opened = undefined;
      reject(req.error ?? new Error("IndexedDB open failed"));
    };
    req.onblocked = () => {
      opened = undefined;
      reject(new Error("IndexedDB open blocked"));
    };
  });
  return opened;
}

async function run<T>(
  factory: IDBFactory,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await database(factory);
  const tx = db.transaction(STORE, mode);
  const result = request(work(tx.objectStore(STORE)));
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => {
      resolve();
    };
    tx.onerror = () => {
      reject(tx.error ?? new Error("IndexedDB transaction failed"));
    };
    tx.onabort = () => {
      reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    };
  });
  return result;
}

/** The browser's store, or undefined where there is none (a private window may refuse it). */
export function browserStore(
  factory: IDBFactory | undefined = browserIndexedDb(),
): QueueStore | undefined {
  if (factory === undefined) return undefined;
  return {
    all: () => run(factory, "readonly", (s) => s.getAll() as IDBRequest<QueueEntry[]>),
    add: async (entry) =>
      Number(await run(factory, "readwrite", (s) => s.add(entry as unknown as QueueEntry))),
    put: async (entry) => {
      await run(factory, "readwrite", (s) => s.put(entry));
    },
    remove: async (key) => {
      await run(factory, "readwrite", (s) => s.delete(key));
    },
    clear: async () => {
      await run(factory, "readwrite", (s) => s.clear());
    },
  };
}

/**
 * Deletes the whole queue (sign-out). Empties the store first, which works
 * even while another tab holds it open, then deletes the database.
 */
export async function clearCaptureQueue(
  factory: IDBFactory | undefined = browserIndexedDb(),
): Promise<void> {
  if (factory === undefined) return;
  try {
    await browserStore(factory)?.clear();
  } catch {
    // Deleting the database below still runs.
  }
  const db = opened;
  opened = undefined;
  if (db !== undefined) {
    try {
      (await db).close();
    } catch {
      // It never opened: nothing to close.
    }
  }
  try {
    // Emptied above; a blocked delete finishes when the other tab lets go,
    // so signing out never waits on it for long.
    await Promise.race([
      request(factory.deleteDatabase(DB_NAME)),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]);
  } catch {
    // Emptied above.
  }
}

// ---------------------------------------------------------------------------
// The queue

/** Entries of `owner` still kept, oldest first. */
export async function entriesOf(store: QueueStore, owner: string): Promise<QueueEntry[]> {
  return (await store.all()).filter((e) => e.owner === owner).sort((a, b) => a.key - b.key);
}

/**
 * Deletes every entry of anyone but `owner`, and every entry past
 * `MAX_AGE_MS` (or dated in the future: a clock set wrong). Run when a
 * person's session is known, before the queue is shown or sent.
 */
export async function keepOnly(store: QueueStore, owner: string, now = Date.now()): Promise<void> {
  for (const e of await store.all()) {
    const age = now - e.createdAt;
    if (e.owner !== owner || !(age >= 0 && age <= MAX_AGE_MS)) await store.remove(e.key);
  }
}

/** Adds an entry; refuses one past `MAX_ENTRIES` or when the browser has no room. */
export async function enqueue(store: QueueStore, entry: NewEntry): Promise<number> {
  if ((await store.all()).length >= MAX_ENTRIES) {
    throw new QueueFullError(
      `This phone already holds ${String(MAX_ENTRIES)} things waiting to be sent. Send them before adding more.`,
    );
  }
  try {
    return await store.add(entry);
  } catch (error) {
    throw new QueueFullError(
      error instanceof DOMException && error.name === "QuotaExceededError"
        ? "This phone has no room left to keep it. Send what is waiting, or free some space."
        : "This browser couldn't keep it.",
    );
  }
}

/** The server can't be reached, or can't answer now: try again later, change nothing. */
function temporary(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return (
    error.status === 0 ||
    error.status === 401 ||
    error.status === 408 ||
    error.status === 429 ||
    error.status >= 500
  );
}

export interface SendResult {
  /** Entries the server took in this run. */
  readonly sent: number;
  /** The run stopped because the server couldn't be reached (or the session ended). */
  readonly stopped: boolean;
  /** Records that gained a photo, to refresh their lists. */
  readonly records: readonly string[];
}

let running: Promise<SendResult> | undefined;

/**
 * Sends `owner`'s waiting entries, oldest first: a draft before the photos
 * taken for it. Stops at the first sign the server can't be reached; an
 * entry the server refuses is marked so, kept, and the rest go on. One run
 * at a time: a second call while one runs gets the same run.
 */
export function sendQueue(store: QueueStore, owner: string): Promise<SendResult> {
  running ??= sendAll(store, owner).finally(() => {
    running = undefined;
  });
  return running;
}

async function sendAll(store: QueueStore, owner: string): Promise<SendResult> {
  let sent = 0;
  const records = new Set<string>();
  for (const listed of await entriesOf(store, owner)) {
    // Read again: an earlier step may have changed it (a draft's photos).
    const entry = (await store.all()).find((e) => e.key === listed.key);
    if (entry?.owner !== owner || entry.state !== "waiting") continue;
    try {
      if (entry.kind === "draft") await sendDraft(store, entry);
      else {
        const recordId = await sendPhoto(store, entry);
        if (recordId === undefined) continue;
        records.add(recordId);
      }
      sent++;
    } catch (error) {
      if (temporary(error)) return { sent, stopped: true, records: [...records] };
      await store.put({ ...entry, state: "refused", message: refusalText(entry, error) });
    }
  }
  return { sent, stopped: false, records: [...records] };
}

function refusalText(entry: QueueEntry, error: unknown): string {
  const why = problemText(error);
  if (entry.kind === "draft") return `The server didn't take this draft: ${why}`;
  return entry.scan === undefined
    ? `Its record couldn't be made: ${why}`
    : `Its record was made, but the photo wasn't taken: ${why}`;
}

async function sendDraft(store: QueueStore, draft: QueuedDraft): Promise<void> {
  let recordId = draft.recordId;
  if (recordId === undefined) {
    const saved = await api<{ record: { id: string } }>("/api/records", {
      method: "POST",
      body: { record: draft.record },
      site: draft.siteId,
    });
    recordId = saved.record.id;
    // Written before anything else, so it is never made twice.
    await store.put({ ...draft, recordId });
  }
  // Its photos now go on the record the server made.
  for (const e of await store.all()) {
    if (e.kind === "photo" && "draftKey" in e.target && e.target.draftKey === draft.key) {
      await store.put({ ...e, target: { recordId } });
    }
  }
  await store.remove(draft.key);
}

/** Sends one photo; undefined when it still waits for its draft. */
async function sendPhoto(store: QueueStore, photo: QueuedPhoto): Promise<string | undefined> {
  if (!("recordId" in photo.target)) {
    // Its draft is still queued (refused, or not yet sent): it waits with it.
    return undefined;
  }
  const recordId = photo.target.recordId;
  let scan = photo.scan;
  if (scan === undefined) {
    const created = await api<{ record: { id: string }; version: number }>("/api/records", {
      body: {
        record: {
          kind: "digital_asset",
          title: photo.name,
          templateKey: photo.templateKey,
          fields: {},
          mediaType: photo.mediaType,
          represents: recordId,
        },
      },
      site: photo.siteId,
    });
    scan = { id: created.record.id, version: created.version };
    await store.put({ ...photo, scan });
  }
  const file = new File([photo.file], photo.name, { type: photo.mediaType });
  const path = `/api/records/${encodeURIComponent(scan.id)}/files`;
  try {
    await uploadFile(path, file, { ifMatch: scan.version, site: photo.siteId });
  } catch (error) {
    // The scan record changed since it was made: most likely this very upload
    // arrived before the signal dropped. If it holds a file, it is done.
    if (!(error instanceof ApiError && error.status === 412)) throw error;
    const listed = await api<{ files: readonly unknown[] }>(path, { site: photo.siteId });
    if (listed.files.length === 0) throw error;
  }
  await store.remove(photo.key);
  return recordId;
}

/** Puts a refused entry back to waiting (the person's "Try again"). */
export async function retry(store: QueueStore, owner: string, key: number): Promise<void> {
  const entry = (await store.all()).find((e) => e.key === key);
  if (entry?.owner !== owner) return;
  const next: QueueEntry & { message?: string } = { ...entry, state: "waiting" };
  delete next.message;
  await store.put(next);
}

/** Deletes an entry (the person's "Delete"), and a draft's photos with it. */
export async function discard(store: QueueStore, owner: string, key: number): Promise<void> {
  for (const e of await store.all()) {
    if (e.owner !== owner) continue;
    if (
      e.key === key ||
      (e.kind === "photo" && "draftKey" in e.target && e.target.draftKey === key)
    )
      await store.remove(e.key);
  }
}

/**
 * Run when the frame knows who is signed in: deletes anyone else's entries
 * (and old ones) at once, without waiting for Quick capture to open. Opens
 * nothing where the browser can say the queue was never made.
 */
export async function forgetOtherPeople(
  owner: string,
  factory: IDBFactory | undefined = browserIndexedDb(),
): Promise<void> {
  if (factory === undefined) return;
  try {
    if (typeof factory.databases === "function") {
      const names = (await factory.databases()).map((d) => d.name);
      if (!names.includes(DB_NAME)) return;
    }
    const store = browserStore(factory);
    if (store !== undefined) await keepOnly(store, owner);
  } catch {
    // Nothing kept can be read: nothing to delete either.
  }
}
