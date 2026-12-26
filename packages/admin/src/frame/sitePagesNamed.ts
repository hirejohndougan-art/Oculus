/** The working site's public pages, live and draft, by name, for the one search (T-204g). */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { SiteDesignDraft, SitePagesView } from "../sitedesign/types";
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
): readonly { readonly to: string; readonly label: string; readonly live: boolean }[] {
  const words = foldForSearch(query).split(/\s+/).filter(Boolean);
  const site = encodeURIComponent(siteId ?? "");
  const known = useQuery({
    queryKey: ["find-site-pages", siteId],
    queryFn: async () => {
      const [live, design] = await Promise.all([
        api<SitePagesView>(`/api/sites/${site}/pages`),
        api<{ draft: SiteDesignDraft }>(`/api/sites/${site}/design`),
      ]);
      const published = new Set(live.pages.pages.map((page) => page.id));
      // The draft, when there is one, is the whole set as it is being edited.
      return (design.draft.pages?.pages ?? live.pages).pages.map(({ id, title, address }) => ({
        id,
        title,
        address,
        live: published.has(id),
      }));
    },
    enabled: siteId !== undefined && words.length > 0,
    staleTime: 60_000,
    retry: false,
  });
  if (siteId === undefined || words.length === 0) return [];
  return (known.data ?? [])
    .filter((page) => {
      const text = foldForSearch(`${page.title} ${page.address}`);
      return words.every((word) => text.includes(word));
    })
    .slice(0, MOST)
    .map((page) => ({
      to: `/sites/${site}/design/pages/${encodeURIComponent(page.id)}`,
      label: page.title,
      live: page.live,
    }));
}
