/** The site's secondary menus (T-206c) as its draft has them, else as they are live: their IDs and names. */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { SecondaryMenu, SiteDesignDraft, SiteMenusView } from "./types";

export type NamedMenu = Pick<SecondaryMenu, "id" | "name">;

export async function readSecondaryMenus(siteId: string): Promise<readonly NamedMenu[]> {
  const site = `/api/sites/${encodeURIComponent(siteId)}`;
  const { draft } = await api<{ draft: SiteDesignDraft }>(`${site}/design`);
  const { menus } = draft.menus ?? (await api<SiteMenusView>(`${site}/menus`));
  return (menus.more ?? []).map(({ id, name }) => ({ id, name }));
}

/** They, once read; none until then, or when they can't be. */
export function useSecondaryMenus(siteId: string, enabled = true): readonly NamedMenu[] {
  const menus = useQuery({
    queryKey: ["site", siteId, "design", "secondary-menus"],
    queryFn: () => readSecondaryMenus(siteId),
    enabled,
  });
  return menus.data ?? [];
}
