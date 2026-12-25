/** The working site's live public pages, by name, for the one search (T-204g). */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { SitePagesView } from "../sitedesign/types";
import { foldForSearch } from "./SidebarNav";

const MOST = 4;

/**
 * The pages every word typed is in the title or address of; each opens in the
 * editor. Asked for once a search is typed, and only for a site whose pages
 * the person may edit.
 */
export function useSitePagesNamed(
  siteId: string | undefined,
  query: string,
): readonly { readonly to: string; readonly label: string }[] {
  const words = foldForSearch(query).split(/\s+/).filter(Boolean);
  const site = encodeURIComponent(siteId ?? "");
  const live = useQuery({
    queryKey: ["find-site-pages", siteId],
    queryFn: () => api<SitePagesView>(`/api/sites/${site}/pages`),
    enabled: siteId !== undefined && words.length > 0,
    staleTime: 60_000,
    retry: false,
  });
  if (siteId === undefined || words.length === 0) return [];
  return (live.data?.pages.pages ?? [])
    .filter((page) => {
      const text = foldForSearch(`${page.title} ${page.address}`);
      return words.every((word) => text.includes(word));
    })
    .slice(0, MOST)
    .map((page) => ({
      to: `/sites/${site}/design/pages/${encodeURIComponent(page.id)}`,
      label: page.title,
    }));
}
