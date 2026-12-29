/**
 * The Storage screen's list of places and its search (S-3200), worked out
 * apart from the screen. The list holds rooms, shelves and boxes; what sits
 * at the lowest storage level (a folder) shows inside its box instead. More
 * than twenty places side by side come in batches of twenty that open and
 * shut, by the number at the end of their names, so Box 47 is always in
 * 41 to 60 whatever numbers are missing.
 */
import type { StorageLocation, StorageView } from "./queries";

/** How many places side by side before they come in batches, and a batch's size. */
export const BATCH = 20;
/** The place that stands for folders in no box, in the address and in the list. */
export const LOOSE = "loose";
/** The most matches shown at once. */
export const MAX_FOUND = 40;

export type ChildrenOf = ReadonlyMap<string | null, readonly StorageLocation[]>;

/** At the lowest storage level, with nothing inside: a folder. */
export function isLeaf(l: StorageLocation, view: StorageView, childrenOf: ChildrenOf): boolean {
  const deepest = view.levels.levels.length - 1;
  return deepest > 0 && l.level === deepest && !childrenOf.has(l.id);
}

/** The folders that sit in nothing. */
export function looseOnes(view: StorageView, childrenOf: ChildrenOf): readonly StorageLocation[] {
  return (childrenOf.get(null) ?? []).filter((l) => isLeaf(l, view, childrenOf));
}

export type TreeRow =
  | {
      readonly type: "place";
      readonly key: string;
      readonly depth: number;
      readonly location: StorageLocation;
      readonly count: number;
      /** Undefined when it holds nothing the list shows. */
      readonly open: boolean | undefined;
    }
  | {
      readonly type: "batch";
      readonly key: string;
      readonly depth: number;
      /** "Box" and 1 to 20, or the first and last names when they have no numbers. */
      readonly name: string | null;
      readonly from: string;
      readonly to: string;
      readonly count: number;
      readonly open: boolean;
      /** The place being shown is in it. */
      readonly holds: boolean;
    };

interface Batch {
  readonly key: string;
  readonly name: string | null;
  readonly from: string;
  readonly to: string;
  readonly places: readonly StorageLocation[];
}

const NUMBERED = /^(.*?)\s*(\d{1,9})$/u;

/** Places side by side, in order: each alone, or in batches when there are many. */
export function inBatches(
  parentId: string | null,
  places: readonly StorageLocation[],
): readonly (StorageLocation | Batch)[] {
  if (places.length <= BATCH) return places;
  const families = new Map<string, { place: StorageLocation; number: number }[]>();
  const others: StorageLocation[] = [];
  for (const place of places) {
    const [, name, number] = NUMBERED.exec(place.name) ?? [];
    if (name === undefined || number === undefined) {
      others.push(place);
      continue;
    }
    const family = families.get(name);
    const one = { place, number: Number(number) };
    if (family === undefined) families.set(name, [one]);
    else family.push(one);
  }
  const out: (StorageLocation | Batch)[] = [];
  const root = `batch:${parentId ?? ""}`;
  const few: StorageLocation[] = [...others];
  const numbered: Batch[] = [];
  for (const [name, family] of families) {
    if (family.length <= BATCH) {
      few.push(...family.map((f) => f.place));
      continue;
    }
    const sets = new Map<number, StorageLocation[]>();
    for (const { place, number } of family) {
      const n = Math.max(0, Math.ceil(number / BATCH) - 1);
      const set = sets.get(n);
      if (set === undefined) sets.set(n, [place]);
      else set.push(place);
    }
    for (const n of [...sets.keys()].sort((a, b) => a - b)) {
      numbered.push({
        key: `${root}:${name}:${String(n)}`,
        name,
        from: String(n * BATCH + 1),
        to: String((n + 1) * BATCH),
        places: sets.get(n) ?? [],
      });
    }
  }
  // Back in the order they came in.
  const at = new Map(places.map((p, i) => [p.id, i]));
  few.sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0));
  if (few.length <= BATCH) out.push(...few);
  else {
    for (let i = 0; i < few.length; i += BATCH) {
      const set = few.slice(i, i + BATCH);
      out.push({
        key: `${root}::${String(i)}`,
        name: null,
        from: set[0]?.name ?? "",
        to: set.at(-1)?.name ?? "",
        places: set,
      });
    }
  }
  return [...out, ...numbered];
}

/** The places the list shows in one place: everything but folders. */
function shown(parentId: string | null, view: StorageView, childrenOf: ChildrenOf) {
  return (childrenOf.get(parentId) ?? []).filter((l) => !isLeaf(l, view, childrenOf));
}

/** What must be open for a place to be seen in the list: the places above it, and their batches. */
export function keysTo(id: string, view: StorageView, childrenOf: ChildrenOf): ReadonlySet<string> {
  const byId = new Map(view.locations.map((l) => [l.location.id, l.location]));
  const keys = new Set<string>();
  const seen = new Set<string>();
  let here = byId.get(id);
  while (here !== undefined && !seen.has(here.id)) {
    seen.add(here.id);
    const parentId = here.parentId ?? null;
    const place = here.id;
    for (const one of inBatches(parentId, shown(parentId, view, childrenOf))) {
      if ("places" in one && one.places.some((p) => p.id === place)) keys.add(one.key);
    }
    if (parentId === null) break;
    keys.add(parentId);
    here = byId.get(parentId);
  }
  return keys;
}

/** The list's rows, top down: what is open shows what it holds. */
export function treeRows(
  view: StorageView,
  childrenOf: ChildrenOf,
  isOpen: (key: string) => boolean,
  onPath: ReadonlySet<string>,
): readonly TreeRow[] {
  const rows: TreeRow[] = [];
  const place = (location: StorageLocation, depth: number) => {
    const holds = shown(location.id, view, childrenOf).length > 0;
    const open = holds ? isOpen(location.id) : undefined;
    const count = childrenOf.get(location.id)?.length ?? 0;
    rows.push({ type: "place", key: location.id, depth, location, count, open });
    if (open === true) walk(location.id, depth + 1);
  };
  const walk = (parentId: string | null, depth: number) => {
    for (const one of inBatches(parentId, shown(parentId, view, childrenOf))) {
      if (!("places" in one)) {
        place(one, depth);
        continue;
      }
      const open = isOpen(one.key);
      const { key, name, from, to } = one;
      const count = one.places.length;
      rows.push({ type: "batch", key, depth, name, from, to, count, open, holds: onPath.has(key) });
      if (open) for (const p of one.places) place(p, depth + 1);
    }
  };
  walk(null, 0);
  return rows;
}

/** Letters and digits only, so "d1c05" and "D1-C05" are one. */
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * The places a typed text finds: by name, indicator or barcode, whole ones
 * first; with none, by every word anywhere in its path ("box 3 d1-c05").
 */
export function findPlaces(
  view: StorageView,
  pathOf: (id: string) => string,
  text: string,
): readonly StorageLocation[] {
  const wanted = plain(text);
  if (wanted === "") return [];
  const whole: StorageLocation[] = [];
  const part: StorageLocation[] = [];
  for (const { location: l } of view.locations) {
    const names = [l.name, l.indicator ?? "", l.barcode ?? ""].map(plain);
    if (names.includes(wanted)) whole.push(l);
    else if (names.some((n) => n.includes(wanted))) part.push(l);
  }
  if (whole.length + part.length > 0) return [...whole, ...part];
  const words = text
    .split(/\s+/u)
    .map(plain)
    .filter((w) => w !== "");
  return view.locations
    .map((l) => l.location)
    .filter((l) => {
      const path = plain(pathOf(l.id));
      return words.every((w) => path.includes(w));
    });
}

/** The place with exactly this barcode, as a scanner sends it. */
export function withBarcode(view: StorageView, code: string): StorageLocation | undefined {
  const wanted = code.trim().toLowerCase();
  return view.locations.find((l) => l.location.barcode?.toLowerCase() === wanted)?.location;
}

/** Where these can go: the organization's own places at a higher level than every one of them. */
export function placesFor(
  view: StorageView,
  moving: readonly StorageLocation[],
): readonly StorageLocation[] {
  const highest = Math.min(...moving.map((l) => l.level ?? 0));
  const from = new Set(moving.map((l) => l.parentId ?? null));
  return view.locations
    .map((l) => l.location)
    .filter(
      (l) =>
        l.kind !== "external" &&
        l.level !== undefined &&
        l.level < highest &&
        !(from.size === 1 && from.has(l.id)),
    );
}
