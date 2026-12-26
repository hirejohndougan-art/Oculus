/** The working site's public pages, live and draft, by name, for the one search (T-204g). */
import { useQuery } from "@tanstack/react-query";
import { sitePagesKey, someParts } from "../sitedesign/pageLists";

const MOST = 4;

/**
 * The first pages every word typed is in the title or address of; each opens
 * in the editor. The server finds them, however many the site has (T-208c),
 * and only for a site whose pages the person may edit. `query` is what is
 * typed once typing rests.
 */
export function useSitePagesNamed(
  siteId: string | undefined,
  query: string,
): readonly { readonly to: string; readonly label: string; readonly live: boolean }[] {
  const words = query.trim().slice(0, 200);
  const found = useQuery({
    queryKey: [...sitePagesKey(siteId ?? ""), "named", words],
    queryFn: () => someParts(siteId ?? "", { kind: "page", words }, MOST),
    enabled: siteId !== undefined && words !== "",
    staleTime: 60_000,
    retry: false,
  });
  if (siteId === undefined || words === "") return [];
  return (found.data?.parts ?? []).map((page) => ({
    to: `/sites/${encodeURIComponent(siteId)}/design/pages/${encodeURIComponent(page.id)}`,
    label: page.name,
    live: page.live,
  }));
}
