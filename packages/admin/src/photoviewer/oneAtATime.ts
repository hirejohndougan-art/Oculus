/**
 * Small pictures asked for one at a time (T-204e, S-2780): the server makes
 * one preview at a time and turns the rest away, so a row of them asked for
 * at once would come late or not at all. Give the ones wanted, the most
 * wanted first; one is asked for once those before it are there (or known to
 * have none).
 */
import { useCallback, useState } from "react";

export function useOneAtATime(wanted: readonly string[]) {
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const settle = useCallback((key: string) => {
    setSettled((all) => (all.has(key) ? all : new Set([...all, key])));
  }, []);
  const next = wanted.find((key) => !settled.has(key));
  return { asked: (key: string) => settled.has(key) || key === next, settle };
}
