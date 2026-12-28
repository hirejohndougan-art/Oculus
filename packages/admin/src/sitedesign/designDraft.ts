/**
 * A site's design as its screens read it: the live theme, the changes that
 * aren't published yet, and the tag that says which of them were seen.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { SiteDesignDraft, SiteThemeUnreadable, SiteThemeView } from "./types";

export function siteThemeKey(siteId: string) {
  return ["site", siteId, "theme"] as const;
}

/** The site's theme settings, or 404 for someone who can't manage the site. */
export function useSiteTheme(siteId: string | undefined) {
  return useQuery({
    queryKey: siteThemeKey(siteId ?? ""),
    queryFn: () =>
      api<{ settings: SiteThemeView | SiteThemeUnreadable | null }>(
        `/api/sites/${encodeURIComponent(siteId ?? "")}/theme`,
      ),
    enabled: siteId !== undefined,
  });
}

export function designDraftKey(siteId: string) {
  return ["site", siteId, "design"] as const;
}

/** The site's design drafts (T-084b): `theme` null without one. */
export function useSiteDesignDraft(siteId: string | undefined) {
  return useQuery({
    queryKey: designDraftKey(siteId ?? ""),
    queryFn: () =>
      api<{ draft: SiteDesignDraft }>(`/api/sites/${encodeURIComponent(siteId ?? "")}/design`),
    enabled: siteId !== undefined,
  });
}

/**
 * The drafts' tag (S-413, D-423), made from the versions of the parts this
 * screen holds as the server makes it (`designDraftTag`, by part name): a
 * save here updates a part's version in place, so the server's `tag` from
 * the last read could be behind what the editor sees.
 */
export function draftTagOf(draft: SiteDesignDraft): string {
  const parts: [string, number | undefined][] = [
    ["header_footer", draft.headerFooter?.version],
    ["menus", draft.menus?.version],
    ["page_templates", draft.fieldDisplay?.version],
    ["pages", draft.pages?.version],
    ["theme", draft.theme?.settings.version],
  ];
  return [
    "d",
    ...parts.filter(([, v]) => v !== undefined).map(([p, v]) => `${p}.${String(v)}`),
  ].join("-");
}

/** The tag of the theme's draft alone (the Apply button publishes only it). */
export function themeDraftTag(draft: SiteDesignDraft | undefined): string {
  const version = draft?.theme?.settings.version;
  return version === undefined ? "d" : `d-theme.${String(version)}`;
}
