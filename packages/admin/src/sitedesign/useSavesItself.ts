/**
 * Saving by itself (S-2950; John, 2026-12-27: "when building exhibits it
 * autosave as you go"): a moment after someone stops changing something, it
 * is saved in the draft, and when is said. Only drafts are ever saved so:
 * nothing a visitor sees changes until Publish.
 */
import { useCallback, useEffect, useRef, useState } from "react";

/** How long nothing changes before it is saved. */
export const REST_MS = 1200;

export interface SavesItself {
  /** When it was last saved here, as ISO; undefined before the first time. */
  readonly savedAt: string | undefined;
  readonly saving: boolean;
  /** Something here isn't saved yet. */
  readonly waiting: boolean;
  readonly error: unknown;
  /** What is here can be saved as it is; false while something it needs is left empty. */
  readonly ready: boolean;
  /** Saves what waits now, and resolves true once nothing does. */
  readonly now: () => Promise<boolean>;
  /** What is here was read again: it is as it is saved. */
  readonly settled: () => void;
}

/**
 * Saves `value` through `save` when it changes and then rests. `ready`: false
 * while it can't be saved as it is (a name left empty). One refused isn't
 * tried again until it changes.
 */
export function useSavesItself<T>(
  value: T,
  save: (value: T) => Promise<void>,
  ready = true,
): SavesItself {
  const text = JSON.stringify(value);
  const [kept, setKept] = useState(text);
  const [refused, setRefused] = useState<string>();
  const [error, setError] = useState<unknown>(null);
  const [savedAt, setSavedAt] = useState<string>();
  const [saving, setSaving] = useState(false);
  const running = useRef<Promise<boolean> | undefined>(undefined);
  const latest = useRef({ text, value, save, ready, kept, refused });
  useEffect(() => {
    latest.current = { text, value, save, ready, kept, refused };
  });

  const send = useCallback(async (): Promise<boolean> => {
    // One at a time: the next starts from what this one leaves.
    if (running.current !== undefined) await running.current;
    const { text: sent, value: what, save: how, ready: can, kept: before } = latest.current;
    if (sent === before) return true;
    if (!can) return false;
    setSaving(true);
    const one = how(what).then(
      () => {
        latest.current.kept = sent;
        setKept(sent);
        setError(null);
        setRefused(undefined);
        setSavedAt(new Date().toISOString());
        return true;
      },
      (failed: unknown) => {
        setError(failed);
        setRefused(sent);
        return false;
      },
    );
    running.current = one;
    const done = await one;
    if (running.current === one) running.current = undefined;
    setSaving(false);
    return done;
  }, []);

  const waiting = text !== kept;
  useEffect(() => {
    if (!waiting || !ready || refused === text) return undefined;
    const timer = setTimeout(() => void send(), REST_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [text, waiting, ready, refused, send]);

  // Someone who leaves the screen before it rested loses nothing. What was
  // refused isn't sent again: reading someone else's version ends up here too.
  useEffect(
    () => () => {
      const rest = () => {
        const { text: last, kept: before, ready: can, refused: no } = latest.current;
        if (last !== before && last !== no && can) void send();
      };
      // What was typed while a save was on its way goes after it, if it was taken (S-2049).
      if (running.current === undefined) rest();
      else
        void running.current.then((taken) => {
          if (taken) rest();
        });
    },
    [send],
  );

  const settled = useCallback(() => {
    latest.current.kept = latest.current.text;
    setKept(latest.current.text);
    setError(null);
    setRefused(undefined);
  }, []);
  return { savedAt, saving, waiting, error, ready, now: send, settled };
}
