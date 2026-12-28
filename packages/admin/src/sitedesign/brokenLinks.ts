/** What the weekly check of a site's links found (T-209c), as Design's screens read it. */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";

export interface BrokenLink {
  readonly problem: string;
  readonly kind: "url" | "record" | "page";
  readonly target: string;
  readonly label: string;
  readonly place: string;
  readonly name?: string;
  readonly address?: string;
  readonly since: string | null;
  /** Put right in the draft, and still on the site until it is published (S-2860). */
  readonly drafted?: true;
}
export interface BrokenLinks {
  readonly links: readonly BrokenLink[];
  readonly more: boolean;
  readonly readAt: string | null;
  readonly checking: boolean;
}

export const brokenLinksKey = (siteId: string) => ["site", siteId, "broken-links"] as const;
export const brokenLinksPath = (siteId: string) =>
  `/api/sites/${encodeURIComponent(siteId)}/broken-links`;

export function useBrokenLinks(siteId: string) {
  return useQuery({
    queryKey: brokenLinksKey(siteId),
    queryFn: () => api<BrokenLinks>(brokenLinksPath(siteId)),
  });
}
