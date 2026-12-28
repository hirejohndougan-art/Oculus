/**
 * A site's pages, global blocks and exhibits listed a screenful at a time,
 * and one read whole (T-208c, D-1032): for Design's lists and pickers, the
 * API and the Claude connector, none of which ever asks for all of them.
 * Loaded on demand (S-188's start-up budget). The caller has checked who
 * asks (`site.settings` on the site).
 */
import { KEPT_PAGE_ADDRESSES, isRecordId, type OrganizationId, type SiteId } from "@oculus/core";
import { readDesignDrafts, type Queryable } from "@oculus/db";
import {
  EXHIBIT_PLACES,
  PART_SORTS,
  PART_STATES,
  countParts,
  listParts,
  partFeatures,
  readPagesHeader,
  readSiteParts,
  type ListedPart,
  type PartCounts,
  type PartKind,
  type PartListing,
} from "@oculus/db/on-demand";
import { hasOnly, own } from "./admin.js";
import { planPublish } from "./site-page-changes.js";
import type { PagesDraftCounts } from "./themes.js";

/** The most a list gives at once, and what it gives unless told. */
export const MAX_LISTED_PARTS = 100;
export const LISTED_PARTS = 50;

/** Each word typed, in lower case and without accents, so "cafe" finds "Café". */
const wordsOf = (typed: string): readonly string[] =>
  typed
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .split(/\s+/);

/** A list as asked for (untrusted), or undefined when it isn't one. */
export function readPartListing(input: unknown): PartListing | undefined {
  if (
    !hasOnly(input, [
      "kind",
      "find",
      "words",
      "state",
      "exhibit",
      "added",
      "ids",
      "addresses",
      "place",
      "sort",
      "offset",
      "limit",
    ])
  ) {
    return undefined;
  }
  const kind = own(input, "kind");
  const find = own(input, "find");
  const words = own(input, "words");
  const state = own(input, "state") ?? "all";
  const exhibit = own(input, "exhibit");
  const added = own(input, "added");
  const ids = own(input, "ids");
  const addresses = own(input, "addresses");
  const place = own(input, "place");
  const sort = own(input, "sort") ?? "order";
  const offset = own(input, "offset") ?? 0;
  const limit = own(input, "limit") ?? LISTED_PARTS;
  const some = (list: unknown, fits: (v: string) => boolean): list is readonly string[] =>
    Array.isArray(list) &&
    list.length <= MAX_LISTED_PARTS &&
    list.every((v) => typeof v === "string" && fits(v));
  const whole = (n: unknown, from: number, to: number): n is number =>
    typeof n === "number" && Number.isInteger(n) && n >= from && n <= to;
  if (
    (kind !== undefined && kind !== "page" && kind !== "global" && kind !== "exhibit") ||
    (find !== undefined && (typeof find !== "string" || find.length > 200)) ||
    (words !== undefined && (typeof words !== "string" || words.length > 200)) ||
    !PART_STATES.some((s) => s === state) ||
    (exhibit !== undefined && exhibit !== null && !isRecordId(exhibit)) ||
    (added !== undefined && typeof added !== "boolean") ||
    (ids !== undefined && !some(ids, isRecordId)) ||
    (addresses !== undefined && !some(addresses, (a) => a.length <= 200)) ||
    (place !== undefined && !EXHIBIT_PLACES.some((p) => p === place)) ||
    !PART_SORTS.some((s) => s === sort) ||
    !whole(offset, 0, 100_000_000) ||
    !whole(limit, 1, MAX_LISTED_PARTS)
  ) {
    return undefined;
  }
  return {
    ...(kind === undefined ? {} : { kind }),
    ...(find === undefined || find.trim() === "" ? {} : { find: find.trim() }),
    ...(words === undefined || words.trim() === "" ? {} : { words: wordsOf(words) }),
    state: state as PartListing["state"],
    ...(exhibit === undefined ? {} : { exhibit }),
    ...(added === true ? { added } : {}),
    ...(ids === undefined ? {} : { ids }),
    ...(addresses === undefined ? {} : { addresses }),
    ...(place === undefined ? {} : { place: place as NonNullable<PartListing["place"]> }),
    sort: sort as PartListing["sort"],
    offset,
    limit,
  };
}

export interface ListedParts {
  readonly parts: readonly ListedPart[];
  /** How many there are in all, whichever of them these are. */
  readonly total: number;
  readonly offset: number;
}

export async function listSiteParts(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  asked: PartListing,
): Promise<ListedParts> {
  return { ...(await listParts(tx, org, site, asked)), offset: asked.offset };
}

/** One page, global block or exhibit whole, as it would be with everything published. */
export interface SitePartView extends ListedPart {
  readonly document: unknown;
  /** As visitors see it now; left out when that is `document`, null when they don't. */
  readonly liveDocument?: unknown;
}

export async function readSitePart(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  id: string,
  /** For someone who may edit only these exhibits (T-207f). */
  within?: readonly string[],
): Promise<SitePartView | undefined> {
  const { parts } = await listParts(tx, org, site, {
    ids: [id],
    ...(within === undefined ? {} : { within }),
    state: "all",
    sort: "order",
    offset: 0,
    limit: 1,
  });
  const [listed] = parts;
  const [next] = await readSiteParts(tx, org, site, [id]);
  if (listed === undefined || next?.document == null) return undefined;
  if (!listed.drafted) return { ...listed, document: next.document };
  const [live] = await readSiteParts(tx, org, site, [id], true);
  return { ...listed, document: next.document, liveDocument: live?.document ?? null };
}

/** One of the site's own standard pages (or its own home page), if it has it. */
export type StandardPart = Pick<ListedPart, "id" | "name" | "live" | "waiting"> & {
  readonly address: string;
};

export interface SitePagesSummary extends PartCounts {
  /** The live pages' version (0: none yet). */
  readonly version: number;
  /** The standard pages hidden, as the draft has it, else as is live. */
  readonly hidden: readonly string[];
  readonly standard: readonly StandardPart[];
  /** What the pages use that a privacy notice says (asked for with `features`). */
  readonly features?: { readonly popups: boolean; readonly maps: boolean; readonly forms: boolean };
}

export async function summarizeSitePages(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  features: boolean,
): Promise<SitePagesSummary> {
  const header = await readPagesHeader(tx, org, site);
  const draft = (await readDesignDrafts(tx, org, site)).find((d) => d.part === "pages");
  const { hidden } = (draft?.document ?? header.document) as { readonly hidden?: unknown };
  const { parts } = await listParts(tx, org, site, {
    kind: "page",
    addresses: ["/", ...KEPT_PAGE_ADDRESSES],
    state: "all",
    sort: "address",
    offset: 0,
    limit: MAX_LISTED_PARTS,
  });
  return {
    ...(await countParts(tx, org, site)),
    version: header.version,
    hidden: Array.isArray(hidden) ? hidden.filter((k): k is string => typeof k === "string") : [],
    standard: parts.map(({ id, name, address = "", live, waiting }) => ({
      id,
      name,
      address,
      live,
      waiting,
    })),
    ...(features ? { features: await partFeatures(tx, org, site) } : {}),
  };
}

/** The pages' draft in numbers: how many pages are still marked as drafts, and whether that is all. */
export async function countPagesDraft(
  tx: Queryable,
  org: OrganizationId,
  site: SiteId,
  document: unknown,
): Promise<Pick<PagesDraftCounts, "waiting" | "changed" | "listed" | "nothing">> {
  const plan = await planPublish(tx, org, site, document as { readonly hidden?: unknown });
  return {
    waiting: plan.waiting.size,
    changed: plan.drafted.length - plan.waiting.size,
    listed: plan.listed,
    nothing: plan.nothing,
  };
}

export type { ListedPart, PartKind };
