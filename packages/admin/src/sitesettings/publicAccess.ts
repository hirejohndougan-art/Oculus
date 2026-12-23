/**
 * A site's public access as the admin reads it: the frame asks it on every
 * page, so it is apart from Site settings' screen (S-552).
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";

export type Access = "open" | "password" | "restricted";

export interface PublicAccessState {
  readonly access: Access;
  readonly version: number;
  readonly passwordSet: boolean;
  readonly effective: Access;
}

export function publicAccessKey(siteId: string) {
  return ["site", siteId, "public-access"] as const;
}

/** The site's public access, or 404 for someone who can't manage the site. */
export function usePublicAccess(siteId: string | undefined) {
  return useQuery({
    queryKey: publicAccessKey(siteId ?? ""),
    queryFn: () =>
      api<PublicAccessState>(`/api/sites/${encodeURIComponent(siteId ?? "")}/public-access`),
    enabled: siteId !== undefined,
  });
}
