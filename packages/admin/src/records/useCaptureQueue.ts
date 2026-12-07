/**
 * Quick capture's queue in a screen (T-145c, D-337): what waits on this
 * phone for the signed-in person, sent when the screen opens, when the
 * browser says it is back online, every minute while something waits, and
 * when the person asks.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  browserStore,
  discard,
  enqueue,
  entriesOf,
  keepOnly,
  retry,
  sendQueue,
  type EntryInput,
  type QueueEntry,
  type QueueStore,
} from "./captureQueue";
import { scansKey } from "./ItemFiles";

/** How often a waiting queue is tried again while the screen is open. */
const RETRY_MS = 60_000;

let storeOverride: QueueStore | null | undefined;

/** The store the screens use (tests put a stand-in here; null: none). */
export function setCaptureStore(store: QueueStore | null | undefined): void {
  storeOverride = store;
}

function captureStore(): QueueStore | undefined {
  if (storeOverride !== undefined) return storeOverride ?? undefined;
  try {
    return browserStore();
  } catch {
    return undefined;
  }
}

export interface CaptureQueue {
  /** False where the browser keeps nothing (no IndexedDB): photos are sent straight away. */
  readonly available: boolean;
  /** This person's entries on this site, oldest first. */
  readonly entries: readonly QueueEntry[];
  readonly sending: boolean;
  /** The last run stopped because the server couldn't be reached. */
  readonly offline: boolean;
  add(entry: EntryInput): Promise<number>;
  send(): Promise<void>;
  retry(key: number): Promise<void>;
  discard(key: number): Promise<void>;
}

export function useCaptureQueue(siteId: string, owner: string | undefined): CaptureQueue {
  const queries = useQueryClient();
  const [store] = useState(captureStore);
  const [entries, setEntries] = useState<readonly QueueEntry[]>([]);
  const [sending, setSending] = useState(false);
  const [offline, setOffline] = useState(false);
  const ready = useRef<Promise<void> | undefined>(undefined);

  const refresh = useCallback(async () => {
    if (store === undefined || owner === undefined) return;
    const all = await entriesOf(store, owner);
    setEntries(all.filter((e) => e.siteId === siteId));
  }, [store, owner, siteId]);

  const send = useCallback(async () => {
    if (store === undefined || owner === undefined) return;
    await ready.current;
    setSending(true);
    try {
      const result = await sendQueue(store, owner);
      setOffline(result.stopped);
      for (const recordId of result.records) {
        await queries.invalidateQueries({ queryKey: scansKey(recordId) });
      }
    } catch {
      setOffline(true);
    } finally {
      setSending(false);
      await refresh().catch(() => undefined);
    }
  }, [store, owner, queries, refresh]);

  useEffect(() => {
    if (store === undefined || owner === undefined) return;
    // Another person's entries, and old ones, go before anything is shown.
    ready.current = keepOnly(store, owner).catch(() => undefined);
    void ready.current.then(() => send());
    const online = () => {
      void send();
    };
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("online", online);
    };
  }, [store, owner, send]);

  const waiting = entries.some((e) => e.state === "waiting");
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void send();
    }, RETRY_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [waiting, send]);

  return {
    available: store !== undefined && owner !== undefined,
    entries,
    sending,
    offline,
    add: async (entry) => {
      if (store === undefined || owner === undefined) throw new Error("no queue");
      await ready.current;
      const key = await enqueue(store, {
        ...entry,
        owner,
        siteId,
        createdAt: Date.now(),
        state: "waiting",
      });
      await refresh();
      return key;
    },
    send,
    retry: async (key) => {
      if (store === undefined || owner === undefined) return;
      await retry(store, owner, key);
      await send();
    },
    discard: async (key) => {
      if (store === undefined || owner === undefined) return;
      await discard(store, owner, key);
      await refresh();
    },
  };
}
