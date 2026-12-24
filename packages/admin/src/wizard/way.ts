/**
 * Which way into a job a person takes (S-931a): the wizard, or the full
 * form. A job with both has one main button: it opens the wizard at first,
 * and after that whichever the person last picked with "Use the full form"
 * or "Use the wizard".
 *
 * Kept in this browser under the person's ID, so two people sharing a
 * computer each have their own, as the first-time path's choice is kept
 * (S-543). It is a convenience, never a right: another computer starts with
 * the wizard again, one click from the form.
 *
 * In the first load, with the records list's main button: keep it small.
 */
export type Way = "wizard" | "form";

/** For this page's life when the browser keeps nothing (a private window). */
const kept = new Map<string, Way>();

const keyOf = (userId: string, job: string) => `oculus.wizard.way.${userId}.${job}`;

/** The way `userId` last picked for `job` (a wizard's key), or the wizard. */
export function readWay(userId: string | undefined, job: string): Way {
  if (userId === undefined) return "wizard";
  const key = keyOf(userId, job);
  try {
    const v = globalThis.localStorage.getItem(key);
    if (v === "form" || v === "wizard") return v;
  } catch {
    // Storage refused: what this page remembers.
  }
  return kept.get(key) ?? "wizard";
}

export function keepWay(userId: string | undefined, job: string, way: Way): void {
  if (userId === undefined) return;
  const key = keyOf(userId, job);
  try {
    globalThis.localStorage.setItem(key, way);
    kept.delete(key);
  } catch {
    kept.set(key, way);
  }
}

const CATALOGED: ReadonlySet<string> = new Set([
  "object",
  "archival_unit",
  "agent",
  "place",
  "event",
]);

/**
 * Whether "Catalog an item" has anything to offer someone who may make these
 * kinds of record: a scan alone (the Scanner role) is made from the full form.
 */
export function mayCatalog(createKinds: readonly string[]): boolean {
  return createKinds.some((k) => CATALOGED.has(k));
}
