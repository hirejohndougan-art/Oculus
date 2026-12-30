/**
 * The Items list a page at a time, by the page's number (S-3500): which
 * columns it is ordered by, how many records there are, and the request.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { ListedRecord } from "./model";

export type ItemSort = "updated" | "title" | "kind" | "state";
export const PAGE_SIZES = [25, 50, 100] as const;

export interface ItemPageParams {
  readonly q: string;
  readonly state: string;
  readonly kind: string;
  readonly type: string;
  /** `best`: a search's best match first. */
  readonly sort: ItemSort | "best";
  readonly dir: "asc" | "desc";
  readonly page: number;
  readonly size: number;
}

export const FIRST_PAGE: ItemPageParams = {
  q: "",
  state: "",
  kind: "",
  type: "",
  sort: "updated",
  dir: "desc",
  page: 1,
  size: PAGE_SIZES[0],
};

/** A column's usual way: the newest change first, everything else from A. */
export const usualDir = (sort: ItemSort): "asc" | "desc" => (sort === "updated" ? "desc" : "asc");

/** What is asked of the server; nothing of it is ever in the page's own address. */
export function itemPageUrl(params: ItemPageParams): string {
  const query = new URLSearchParams();
  const q = params.q.trim();
  if (q !== "") query.set("q", q);
  if (params.state !== "") query.set("state", params.state);
  if (params.kind !== "") query.set("kind", params.kind);
  if (params.type !== "") query.set("type", params.type);
  if (params.sort !== "best" && (q !== "" || params.sort !== "updated" || params.dir !== "desc")) {
    query.set("sort", params.sort);
    query.set("dir", params.dir);
  }
  query.set("page", String(params.page));
  query.set("limit", String(params.size));
  return `/api/records?${query.toString()}`;
}

export function useItemPage(siteId: string, params: ItemPageParams) {
  return useQuery({
    // Under "items", so whatever changes a record reads this list again too.
    queryKey: ["items", siteId, "page", params],
    queryFn: () =>
      api<{ records: ListedRecord[]; next: string | null; total?: number }>(itemPageUrl(params), {
        site: siteId,
      }),
    placeholderData: keepPreviousData,
  });
}

/** How many pages `total` records make, at least one. */
export const pageCount = (total: number, size: number) => Math.max(1, Math.ceil(total / size));
