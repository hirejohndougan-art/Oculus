/**
 * The site a person works in (S-928): once chosen it stays chosen until they
 * choose another, on the organization's own pages too (donors, loans,
 * storage, settings), which have no site in their address. This tab's choice
 * comes first, so two tabs can work in two sites; a new tab or a later
 * sign-in starts from the last one chosen in this browser. Only the site's ID
 * is kept, by person, and it grants nothing: the frame uses it only while it
 * is among the sites the server lists for them.
 */
import { useEffect, useState } from "react";

const STORE_PREFIX = "oculus.site.";

function readSite(personId: string): string | undefined {
  for (const store of ["sessionStorage", "localStorage"] as const) {
    try {
      const kept = window[store].getItem(STORE_PREFIX + personId);
      if (kept !== null && kept !== "") return kept;
    } catch {
      // Private browsing: the choice still lasts while this page is open.
    }
  }
  return undefined;
}

function writeSite(personId: string, siteId: string): void {
  for (const store of ["sessionStorage", "localStorage"] as const) {
    try {
      window[store].setItem(STORE_PREFIX + personId, siteId);
    } catch {
      // As above.
    }
  }
}

/**
 * The site this person last worked in, as this tab or browser keeps it, for
 * a screen of the whole organization that needs one (S-932: the wizards of
 * loans, donations and the team open there). Grants nothing, as above: the
 * caller uses it only among the sites the server lists for them.
 */
export function keptSiteId(personId: string): string | undefined {
  return readSite(personId);
}

/**
 * Of a person's sites (those `GET /api/me` lists in the organization they
 * are in), the one a screen of the whole organization starts from: the one
 * last worked in, else their first (S-1984).
 */
export function siteToStart(
  me:
    | {
        readonly userId: string;
        readonly sites: readonly { readonly siteId: string }[];
      }
    | undefined,
): string | undefined {
  if (me === undefined) return undefined;
  const last = keptSiteId(me.userId);
  return (me.sites.find((s) => s.siteId === last) ?? me.sites[0])?.siteId;
}

/**
 * The ID of the site this person last worked in; `openSiteId` is the site
 * whose page is open now, if one of theirs is.
 */
export function useLastSiteId(
  personId: string | undefined,
  openSiteId: string | undefined,
): string | undefined {
  const [kept, setKept] = useState<{ personId: string; siteId: string | undefined }>();
  // Adjusted while rendering, so no frame shows the wrong site.
  let now = kept;
  if (personId !== undefined) {
    if (now?.personId !== personId) now = { personId, siteId: openSiteId ?? readSite(personId) };
    else if (openSiteId !== undefined && now.siteId !== openSiteId)
      now = { personId, siteId: openSiteId };
    if (now !== kept) setKept(now);
  }
  useEffect(() => {
    if (personId !== undefined && openSiteId !== undefined) writeSite(personId, openSiteId);
  }, [personId, openSiteId]);
  return personId === undefined ? undefined : now?.siteId;
}
