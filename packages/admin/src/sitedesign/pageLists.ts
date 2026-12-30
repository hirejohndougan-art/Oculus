/**
 * A site's pages, global blocks and exhibits as Design's screens read them
 * (T-208c, D-1032): a screenful at a time and one whole when it is opened,
 * never every one; and saved together, only those changed, each with the
 * version it was read at.
 */
import { useEffect, useState } from "react";
import {
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { HideablePageKey } from "@oculus/core/standard-page-list";
import { ApiError, api } from "../api";
import type { GlobalBlock, SiteDesignDraft, SitePage } from "./types";

export type PartKind = "page" | "global" | "exhibit";

/** One of them as a list gives it: never what it holds. */
export interface ListedPart {
  readonly id: string;
  readonly kind: PartKind;
  readonly name: string;
  readonly address?: string;
  /** Visitors see it now. */
  readonly live: boolean;
  /** Something of it isn't published yet. */
  readonly drafted: boolean;
  readonly removed: boolean;
  /** Marked as not ready: publishing leaves it out. */
  readonly waiting: boolean;
  readonly version: number;
  readonly changedAt: string;
  readonly exhibit?: { readonly id: string; readonly name: string; readonly at: number };
  readonly pages?: number;
  /** Something of an exhibit, itself or a page of it, isn't published yet (T-207b). */
  readonly unpublished?: boolean;
  readonly opensOn?: string;
  readonly closesOn?: string;
  /** Its last day is over (T-207g). */
  readonly past?: true;
  /** It is off the site and kept (S-2940). */
  readonly away?: {
    readonly place: "past" | "trash";
    readonly at: string;
    readonly eraseAt?: string;
  };
  /** The step of the wizard an exhibit was left at (S-2950). */
  readonly setup?: number;
  /** An exhibit's picture for its line in a list. */
  readonly picture?: { readonly recordId?: string; readonly mediaId?: string };
  readonly placedOn?: { readonly count: number; readonly names: readonly string[] };
}

/** One whole, as it would be with everything published. */
export interface PartView<T = unknown> extends ListedPart {
  readonly document: T;
  /** What visitors see now, when that differs; null when they see none. */
  readonly liveDocument?: T | null;
}

export interface PartList {
  readonly parts: readonly ListedPart[];
  readonly total: number;
  readonly offset: number;
}

/** Where an exhibit is, as its staff see it (S-2940). */
export type ExhibitPlace = "site" | "drafts" | "past" | "trash";

export interface PartQuery {
  readonly kind: PartKind;
  readonly find?: string;
  /** Every word of these, in any order, ignoring accents. */
  readonly words?: string;
  readonly state?: "all" | "live" | "draft" | "unpublished" | "changed";
  /** An exhibit's ID, or `none`. */
  readonly exhibit?: string;
  readonly added?: boolean;
  /** Only exhibits here; one in the Trash is in no other list. */
  readonly place?: ExhibitPlace;
  readonly sort?: "order" | "name" | "address" | "changed";
}

/** The site's pages in numbers, and its standard ones (`GET …/page-summary`). */
export interface PagesSummary {
  readonly version: number;
  readonly pages: number;
  readonly older: number;
  readonly globals: number;
  readonly exhibits: number;
  readonly places: Readonly<Record<ExhibitPlace, number>>;
  readonly hidden: readonly HideablePageKey[];
  readonly standard: readonly {
    readonly id: string;
    readonly name: string;
    readonly address: string;
    readonly live: boolean;
    readonly waiting: boolean;
  }[];
  readonly features?: { readonly popups: boolean; readonly maps: boolean; readonly forms: boolean };
}

/** Everything read of a site's pages is under this, so a save or a publish reads it again. */
export function sitePagesKey(siteId: string) {
  return ["site", siteId, "pages"] as const;
}

const at = (siteId: string) => `/api/sites/${encodeURIComponent(siteId)}`;

function listAddress(siteId: string, query: PartQuery, offset: number, limit: number): string {
  const asked = new URLSearchParams({ kind: query.kind });
  if (query.find !== undefined && query.find !== "") asked.set("find", query.find);
  if (query.words !== undefined) asked.set("words", query.words);
  if (query.state !== undefined && query.state !== "all") asked.set("state", query.state);
  if (query.exhibit !== undefined) asked.set("exhibit", query.exhibit);
  if (query.added === true) asked.set("added", "1");
  if (query.place !== undefined) asked.set("place", query.place);
  if (query.sort !== undefined && query.sort !== "order") asked.set("sort", query.sort);
  if (offset > 0) asked.set("offset", String(offset));
  asked.set("limit", String(limit));
  return `${at(siteId)}/pages?${asked.toString()}`;
}

/** How many a list shows before "Show more", and how many more that brings. */
export const SCREENFUL = 50;

/** A list, a screenful at a time. */
export function usePartList(
  siteId: string,
  query: PartQuery,
  options: { readonly enabled?: boolean; readonly limit?: number } = {},
) {
  const limit = options.limit ?? SCREENFUL;
  const list = useInfiniteQuery({
    queryKey: [...sitePagesKey(siteId), "list", query, limit],
    queryFn: ({ pageParam }) => api<PartList>(listAddress(siteId, query, pageParam, limit)),
    initialPageParam: 0,
    getNextPageParam: (last) => {
      const next = last.offset + last.parts.length;
      return last.parts.length > 0 && next < last.total ? next : undefined;
    },
    // The last answer stays while another is on its way, so typing doesn't blink.
    placeholderData: (before) => before,
    enabled: options.enabled ?? true,
  });
  // One saved between two screenfuls can be in both: shown once.
  const seen = new Map<string, ListedPart>();
  for (const page of list.data?.pages ?? []) for (const p of page.parts) seen.set(p.id, p);
  return {
    parts: [...seen.values()],
    total: list.data?.pages.at(-1)?.total ?? 0,
    loaded: list.data !== undefined,
    error: list.error,
    more: list.hasNextPage,
    loadingMore: list.isFetchingNextPage,
    showMore: () => void list.fetchNextPage(),
  };
}

const NAMES_AT_ONCE = 100;

/** These by ID, whatever their kind; one that is gone is missing. `loaded` once all have answered. */
export function usePartNames(
  siteId: string,
  ids: readonly string[],
): { readonly names: ReadonlyMap<string, ListedPart>; readonly loaded: boolean } {
  const chunks: string[][] = [];
  const wanted = [...new Set(ids)].filter((id) => id !== "");
  for (let i = 0; i < wanted.length; i += NAMES_AT_ONCE) {
    chunks.push(wanted.slice(i, i + NAMES_AT_ONCE));
  }
  return useQueries({
    queries: chunks.map((some) => ({
      queryKey: [...sitePagesKey(siteId), "names", some],
      queryFn: () => namedParts(siteId, { ids: some }),
    })),
    combine: (answers) => ({
      names: new Map(answers.flatMap((a) => a.data ?? []).map((p) => [p.id, p])),
      loaded: answers.every((a) => a.data !== undefined),
    }),
  });
}

/** The parts with these IDs, or the pages at these addresses. */
export async function namedParts(
  siteId: string,
  by: { readonly ids: readonly string[] } | { readonly addresses: readonly string[] },
): Promise<readonly ListedPart[]> {
  const [key, list] = "ids" in by ? ["ids", by.ids] : ["addresses", by.addresses];
  const asked = new URLSearchParams({ [key]: list.join(","), limit: String(NAMES_AT_ONCE) });
  return (await api<PartList>(`${at(siteId)}/pages?${asked.toString()}`)).parts;
}

/** The first few that match, in one request: for the page builder, which has no query client. */
export async function someParts(
  siteId: string,
  query: PartQuery,
  limit: number,
  offset = 0,
): Promise<PartList> {
  return api<PartList>(listAddress(siteId, query, offset, limit));
}

export function usePagesSummary(
  siteId: string,
  options: { readonly features?: boolean; readonly enabled?: boolean } = {},
) {
  const features = options.features === true;
  return useQuery({
    queryKey: [...sitePagesKey(siteId), "summary", features],
    queryFn: async () =>
      (
        await api<{ summary: PagesSummary }>(
          `${at(siteId)}/page-summary${features ? "?features=1" : ""}`,
        )
      ).summary,
    enabled: options.enabled ?? true,
  });
}

/** One page, global block or exhibit whole, as it is now. */
export async function readPart<T>(siteId: string, id: string): Promise<PartView<T>> {
  return (await api<{ page: PartView<T> }>(`${at(siteId)}/pages/${encodeURIComponent(id)}`)).page;
}

/** What a save changes; everything else of the site stays as it is. */
export interface PageChanges {
  readonly pages?: readonly SitePage[];
  readonly globals?: readonly GlobalBlock[];
  readonly exhibits?: readonly { readonly id: string }[];
  readonly remove?: readonly string[];
  readonly hide?: readonly HideablePageKey[];
  readonly show?: readonly HideablePageKey[];
  /** The version each was read at, by ID; 0 for a new one. */
  readonly versions: Readonly<Record<string, number>>;
}

export interface SavedPages {
  readonly versions: Readonly<Record<string, number>>;
  /** An exhibit's pages put under its main page: their addresses now, by ID (T-207a). */
  readonly moved?: Readonly<Record<string, string>>;
  /** The site's own pages' draft; left out when only exhibits' own things changed (T-207b). */
  readonly draft?: {
    readonly version: number;
    readonly basedOn: number;
    readonly changedAt: string;
  };
}

export async function savePages(siteId: string, changes: PageChanges): Promise<SavedPages> {
  const reply = await api<{ saved: SavedPages }>(`${at(siteId)}/design/pages`, {
    method: "PUT",
    body: changes,
  });
  return reply.saved;
}

/** Saves changes in the design's draft, then has the lists and the draft's bar read again. */
export function useSavePages(siteId: string) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (changes: PageChanges) => savePages(siteId, changes),
    onSuccess: async (saved) => {
      const key = ["site", siteId, "design"];
      // At once, so a publish right after names the draft just saved.
      queries.setQueryData<{ draft: SiteDesignDraft }>(key, (old) =>
        old === undefined || saved.draft === undefined
          ? old
          : {
              draft: {
                ...old.draft,
                pages: {
                  waiting: old.draft.pages?.waiting ?? 0,
                  changed: old.draft.pages?.changed ?? 1,
                  nothing: false,
                  ...saved.draft,
                },
              },
            },
      );
      await Promise.all([
        queries.invalidateQueries({ queryKey: key }),
        queries.invalidateQueries({ queryKey: sitePagesKey(siteId) }),
      ]);
    },
  });
}

/** Words being typed, once they have stopped for a moment. */
export function useSettled(words: string, wait = 250): string {
  const [settled, setSettled] = useState(words);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(words);
    }, wait);
    return () => {
      clearTimeout(timer);
    };
  }, [words, wait]);
  return settled;
}

/**
 * After a save refused because someone else changed one of these meanwhile
 * (412): each read again, with the version held here, giving those that
 * have changed or gone since. What is edited in the others is kept.
 */
export async function changedSince<T>(
  siteId: string,
  held: readonly (readonly [id: string, version: number])[],
): Promise<ReadonlyMap<string, PartView<T> | undefined>> {
  const out = new Map<string, PartView<T> | undefined>();
  for (const [id, version] of held) {
    // A new one has nothing to read yet.
    if (version === 0) continue;
    try {
      const now = await readPart<T>(siteId, id);
      if (now.version !== version) out.set(id, now);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) throw error;
      out.set(id, undefined);
    }
  }
  return out;
}
