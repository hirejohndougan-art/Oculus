/**
 * The install's portal (T-161, D-489): one page of the published records of
 * the sites organizations put in it, for `GET /portal.json` and the
 * portal's page. Candidates come from the public search index on the staff
 * connection (D-095); every one is read again through the public reader for
 * its own site, and left out unless that answers, linking to the record on
 * its own site and naming its organization and site. Loaded on first use.
 */
import { isRecordId } from "@oculus/core";
import { readPublicRecord, searchPortal, type Database } from "@oculus/db";
import { portalMembers } from "@oculus/db/on-demand";
import type { PublicSite } from "./public-sites.js";

/** Results a page lists. */
export const PORTAL_PAGE = 20;
/** The last page asked for (1,000 results in all). */
export const MAX_PORTAL_PAGE = 50;

export interface PortalResult {
  readonly id: string;
  readonly title: string;
  /** The record's public address on its own site. */
  readonly url: string;
  readonly organization: string;
  readonly site: string;
}

export interface PortalPage {
  readonly results: readonly PortalResult[];
  readonly more: boolean;
}

/**
 * The words and page a request asks for, or undefined when malformed (the
 * routes answer the unknown path's 404): at most 200 characters, no
 * control characters; a page from 1 to `MAX_PORTAL_PAGE`.
 */
export function portalQuery(
  q: unknown,
  page: unknown,
): { readonly q: string; readonly page: number } | undefined {
  const rawQ = q ?? "";
  const rawPage = page ?? "1";
  if (typeof rawQ !== "string" || typeof rawPage !== "string") return undefined;
  const words = rawQ.trim();
  // eslint-disable-next-line no-control-regex
  if (words.length > 200 || /[\u0000-\u001f\u007f]/.test(words)) return undefined;
  if (!/^[1-9][0-9]{0,2}$/.test(rawPage)) return undefined;
  const n = Number(rawPage);
  return n > MAX_PORTAL_PAGE ? undefined : { q: words, page: n };
}

export async function readPortal(
  deps: {
    readonly reader: Database;
    readonly staffDb: Database;
    readonly sites: readonly PublicSite[];
    readonly timeLimitMs?: number;
  },
  q: string,
  page: number,
): Promise<PortalPage> {
  const limit = deps.timeLimitMs === undefined ? {} : { timeLimitMs: deps.timeLimitMs };
  const members = new Map(
    (await portalMembers(deps.staffDb)).map((m) => [`${m.organizationId}/${m.siteId}`, m]),
  );
  const candidates = await searchPortal(deps.staffDb, q, {
    limit: PORTAL_PAGE,
    offset: (page - 1) * PORTAL_PAGE,
    ...limit,
  });
  const results: PortalResult[] = [];
  for (const c of candidates) {
    const member = members.get(`${c.organizationId}/${c.siteId}`);
    const home = deps.sites.find(
      (x) => x.siteId === c.siteId && x.organizationId === c.organizationId,
    );
    // A member site with no public host here: nowhere to link, left out.
    if (member === undefined || home === undefined || !isRecordId(c.recordId)) continue;
    const read = await readPublicRecord(deps.reader, home.organizationId, home.siteId, c.recordId, {
      baseUrl: `${home.origin}/records/`,
      ...limit,
    });
    if (!read.ok) continue;
    results.push(
      Object.freeze({
        id: c.recordId,
        title: read.value.dublinCore.title?.[0] ?? "",
        url: read.value.id,
        organization: member.organizationName,
        site: member.siteName,
      }),
    );
  }
  return {
    results: Object.freeze(results),
    more: page < MAX_PORTAL_PAGE && candidates.length === PORTAL_PAGE,
  };
}
