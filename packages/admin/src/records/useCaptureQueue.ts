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
  within,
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
  /** The site this screen is for (entries of other sites are marked so). */
  readonly siteId: string;
  /** This person's entries (every site's, never a sent draft), oldest first. */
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
  // Tagged with whose they are, so a change of person never shows the last one's.
  const [listed, setListed] = useState<{
    readonly owner: string;
    readonly entries: readonly QueueEntry[];
  }>();
  const entries = listed !== undefined && listed.owner === owner ? listed.entries : [];
  const [sending, setSending] = useState(false);
  const [offline, setOffline] = useState(false);
  const ready = useRef<Promise<void> | undefined>(undefined);

  const refresh = useCallback(async () => {
    if (store === undefined || owner === undefined) return;
    // Every site's, so a refusal elsewhere can be seen and deleted here too.
    const all = await entriesOf(store, owner);
    setListed({ owner, entries: all.filter((e) => e.state !== "sent") });
  }, [store, owner]);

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
    // A browser whose storage hangs mustn't hold the screen.
    ready.current = within(keepOnly(store, owner), 3000).then(
      () => undefined,
      () => undefined,
    );
    void ready.current.then(async () => {
      await refresh().catch(() => undefined);
      await send();
    });
    const online = () => {
      void send();
    };
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("online", online);
    };
  }, [store, owner, send, refresh]);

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
    siteId,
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
