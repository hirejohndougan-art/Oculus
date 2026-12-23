/** Whether the window is as narrow as a phone's (640 px, as the lists' cards, S-544). */
import { useSyncExternalStore } from "react";

const NARROW = "(max-width: 640px)";

function query(): MediaQueryList | undefined {
  return typeof window.matchMedia === "function" ? window.matchMedia(NARROW) : undefined;
}

export function usePhone(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const list = query();
      list?.addEventListener("change", changed);
      return () => list?.removeEventListener("change", changed);
    },
    () => query()?.matches ?? false,
  );
}
