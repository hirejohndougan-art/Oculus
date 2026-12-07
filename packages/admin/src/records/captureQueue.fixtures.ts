/** An in-memory stand-in for the browser's IndexedDB queue (T-145c tests). */
import type { NewEntry, QueueEntry, QueueStore } from "./captureQueue";

export function memoryStore(): QueueStore & { readonly rows: Map<number, QueueEntry> } {
  const rows = new Map<number, QueueEntry>();
  let next = 1;
  return {
    rows,
    all: () => Promise.resolve([...rows.values()].map((e) => ({ ...e }))),
    add: (entry: NewEntry) => {
      const key = next++;
      rows.set(key, { ...entry, key });
      return Promise.resolve(key);
    },
    put: (entry) => {
      rows.set(entry.key, { ...entry });
      return Promise.resolve();
    },
    update: (key, change) => {
      const e = rows.get(key);
      if (e === undefined) return Promise.resolve(undefined);
      const written = change({ ...e });
      rows.set(key, written);
      return Promise.resolve({ ...written });
    },
    remove: (key) => {
      rows.delete(key);
      return Promise.resolve();
    },
    clear: () => {
      rows.clear();
      return Promise.resolve();
    },
  };
}
