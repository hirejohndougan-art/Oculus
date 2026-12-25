/**
 * Server data for the Collections screen (S-310, D-341), through TanStack
 * Query and the fetch wrapper (D-073). Every request names the working site
 * in `X-Oculus-Site` (D-079). Titles live only in the Query cache, in
 * memory, never in storage; signing out clears it.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { LEVELS } from "../records/model";
import { t } from "../i18n";

export type Level = (typeof LEVELS)[number];

export const LEVEL_NAMES: Readonly<Record<Level, string>> = {
  get fonds() {
    return t("admin.collections.queries.fonds");
  },
  get series() {
    return t("admin.collections.queries.series");
  },
  get collection() {
    return t("admin.collections.queries.collection");
  },
  get file() {
    return t("admin.collections.queries.file");
  },
  get item() {
    return t("admin.collections.queries.item");
  },
};

/** How far down the tree each level sits (core's arrangement rules, D-007). */
const RANK: Readonly<Record<Level, number>> = {
  fonds: 0,
  series: 1,
  collection: 2,
  file: 3,
  item: 4,
};

export function isLevel(value: string): value is Level {
  return (LEVELS as readonly string[]).includes(value);
}

/**
 * The levels a part of a unit at `parent` may have, as the service's
 * arrangement check allows them (D-007): any lower level, and a series in
 * a series or a file in a file. Items hold nothing.
 */
export function partLevels(parent: Level): readonly Level[] {
  return LEVELS.filter(
    (l) => RANK[l] > RANK[parent] || (l === parent && (l === "series" || l === "file")),
  );
}

/** The level a new part starts at: the next one down. */
export function nextLevel(parent: Level): Level | undefined {
  return LEVELS.find((l) => RANK[l] === RANK[parent] + 1);
}

export interface CollectionUnit {
  readonly recordId: string;
  readonly title: string;
  readonly level: string;
  readonly identifier: string | null;
  readonly siteId: string | null;
  readonly parentId: string | null;
  /** Filed in a unit on a site the person doesn't see (S-315). */
  readonly parentHidden?: boolean;
  readonly state: string;
  readonly version: number;
  /** Units filed directly in it. */
  readonly parts: number;
  /** Everything below it, on the list and a unit's own page. */
  readonly below?: { readonly units: number; readonly items: number; readonly capped: boolean };
}

export interface PathStep {
  readonly recordId: string;
  readonly title: string;
  readonly level: string;
}

export interface CollectionListReply {
  readonly collections: readonly CollectionUnit[];
  readonly next: string | null;
}

export interface CollectionPartsReply {
  readonly unit?: CollectionUnit;
  readonly path?: readonly PathStep[];
  readonly parts: readonly CollectionUnit[];
  /** "title" when a very large unit's parts are in title order (S-315). */
  readonly sortedBy?: "title";
  readonly next: string | null;
}

export const PAGE = 25;

export function collectionsUrl(params: {
  readonly q: string;
  readonly after?: string | undefined;
  readonly targets?: boolean;
  readonly limit?: number;
}): string {
  const query = new URLSearchParams();
  const q = params.q.trim();
  if (q !== "") query.set("q", q);
  if (params.after !== undefined) query.set("after", params.after);
  if (params.targets === true) query.set("targets", "1");
  query.set("limit", String(params.limit ?? PAGE));
  return `/api/collections?${query.toString()}`;
}

export function partsUrl(recordId: string, after?: string): string {
  return `/api/collections/${encodeURIComponent(recordId)}/parts?limit=${String(PAGE)}${
    after === undefined ? "" : `&after=${encodeURIComponent(after)}`
  }`;
}

export function useCollections(siteId: string, q: string, after: string | undefined) {
  return useQuery({
    queryKey: ["collections", siteId, q, after],
    queryFn: () => api<CollectionListReply>(collectionsUrl({ q, after }), { site: siteId }),
  });
}

/** The first page of a unit's parts, with the unit itself and its path. */
export function useCollectionUnit(siteId: string, recordId: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: ["collection-parts", siteId, recordId],
    queryFn: () => api<CollectionPartsReply>(partsUrl(recordId), { site: siteId }),
  });
}

/** A unit's own parts, in words; the server counts past 2,000 only as "more". */
export function partsText(parts: number): string {
  if (parts > 2000) return t("admin.collections.queries.more_than_2_000_parts");
  return t("admin.collections.queries.n_parts", { parts });
}

/** What is below a unit, in words: "3 units and 12 items", "more than 2,000 below". */
export function belowText(unit: CollectionUnit): string {
  const below = unit.below;
  if (below === undefined) return partsText(unit.parts);
  if (below.capped) return t("admin.collections.queries.more_than_2_000_units_and");
  if (below.units === 0 && below.items === 0) return t("admin.collections.queries.nothing_yet");
  const units = t("admin.collections.queries.n_units", { units: below.units });
  const items = t("admin.collections.queries.n_items", { items: below.items });
  return `${units}, ${items}`;
}

export function levelName(level: string): string {
  return isLevel(level) ? LEVEL_NAMES[level] : level;
}
export const LEVELS_ORDER: readonly Level[] = LEVELS;
