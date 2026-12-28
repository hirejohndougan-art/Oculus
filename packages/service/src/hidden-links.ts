/**
 * Links a person isn't shown, kept when they save (review of T-168b1, for
 * intakes and object exits). A reader who can't see a named record gets the
 * party or object without its ID; when they send the whole thing back, each
 * hidden link is put back where it was, so nobody drops or swaps what they
 * never saw:
 *
 * - a hidden party comes back without an ID: the stored ID is restored; with
 *   another ID, or with the party left out: refused (`not_permitted`);
 * - a hidden object comes back without an ID, at its place or with the same
 *   description: the stored ID is restored; left out, or with rows that read
 *   alike and one of them taken off: refused;
 * - an ID the person can't see, sent explicitly: `unknown_record`, as a
 *   record that doesn't exist (so sending one is no test of what is linked).
 *
 * Loaded only with the services that use it (on demand).
 */
import { issue, isRecordId, type RecordId } from "@oculus/core";
import { NOT_PERMITTED_MESSAGE } from "./access.js";
import type { ServiceRefusal } from "./service.js";

interface Linked {
  readonly recordId?: RecordId;
  readonly description?: string;
}

const plain = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

/**
 * The input with every hidden link of `before` put back, or a refusal.
 * `parties` names the party keys (e.g. `["owner", "depositor"]`); `root` is
 * the refusal paths' first part (`"intake"`, `"exit"`).
 */
export async function keepHiddenLinks(
  sees: (id: RecordId) => Promise<boolean>,
  root: string,
  parties: readonly string[],
  before: { readonly objects: readonly Linked[] } | undefined,
  input: Record<string, unknown>,
): Promise<{ readonly ok: true; readonly value: Record<string, unknown> } | ServiceRefusal> {
  const unseen = new Map<string, boolean>();
  const hidden = async (id: unknown): Promise<boolean> => {
    if (!isRecordId(id)) return false;
    let known = unseen.get(id);
    if (known === undefined) {
      known = !(await sees(id));
      unseen.set(id, known);
    }
    return known;
  };
  // An ID the person can't see, sent explicitly, answers as a missing record.
  for (const key of parties) {
    const p = plain(input[key]);
    if (p !== undefined && (await hidden(p.recordId))) {
      return refusal([root, key, "recordId"], "unknown_record", "There is no such record here.");
    }
  }
  const incoming = Array.isArray(input.objects) ? (input.objects as unknown[]) : undefined;
  if (incoming !== undefined) {
    for (const [i, o] of incoming.entries()) {
      if (await hidden(plain(o)?.recordId)) {
        return refusal(
          [root, "objects", i, "recordId"],
          "unknown_record",
          "There is no such record here.",
        );
      }
    }
  }
  if (before === undefined) return { ok: true, value: input };
  const out: Record<string, unknown> = { ...input };
  for (const key of parties) {
    const was = plain((before as unknown as Record<string, unknown>)[key]) as Linked | undefined;
    if (was?.recordId === undefined || !(await hidden(was.recordId))) continue;
    const now = plain(input[key]);
    if (now === undefined || now.recordId !== undefined) {
      return refusal(
        [root, key],
        "not_permitted",
        `${NOT_PERMITTED_MESSAGE} It names a record you can't see; it stays as it is.`,
      );
    }
    out[key] = { ...now, recordId: was.recordId };
  }
  const hiddenObjects: Linked[] = [];
  for (const o of before.objects) {
    if (o.recordId !== undefined && (await hidden(o.recordId))) hiddenObjects.push(o);
  }
  if (hiddenObjects.length > 0) {
    if (incoming === undefined) return { ok: true, value: out }; // core refuses it
    const objects = incoming.map((o) => plain(o) ?? o);
    const taken = new Set<number>();
    for (const h of hiddenObjects) {
      const place = before.objects.indexOf(h);
      const fits = (k: number): boolean => {
        const o = plain(objects[k]);
        return (
          !taken.has(k) &&
          o !== undefined &&
          o.recordId === undefined &&
          o.description === h.description
        );
      };
      // Its place says which it is only while no row was taken off: a row
      // that reads the same may have moved up into it (S-1572).
      let k = incoming.length >= before.objects.length && fits(place) ? place : -1;
      if (k < 0) {
        // Elsewhere only when exactly one entry fits (rows that read alike
        // could get the ID on the wrong one: refused instead).
        const fitting = objects.map((_, j) => j).filter(fits);
        if (fitting.length === 1) k = fitting[0] ?? -1;
      }
      if (k < 0) {
        return refusal(
          [root, "objects"],
          "not_permitted",
          `${NOT_PERMITTED_MESSAGE} An entry names a record you can't see; it stays on the ${root}.`,
        );
      }
      taken.add(k);
      objects[k] = { ...(plain(objects[k]) ?? {}), recordId: h.recordId };
    }
    out.objects = objects;
  }
  return { ok: true, value: out };
}
