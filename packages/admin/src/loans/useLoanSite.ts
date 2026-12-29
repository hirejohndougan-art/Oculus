/**
 * The site a loan's wizards open in, from its page (S-1801). Loans belong to
 * the organization, so nothing in the address says: the site the person last
 * worked in, as the wizards' own links choose, else their first. An
 * arrival's intake is made on it, for that site's own staff.
 */
import { useMe } from "../frame/useMe";
import { keptSiteId } from "../frame/workingSite";

export function useLoanSite(): string | undefined {
  const me = useMe().data;
  if (me === undefined) return undefined;
  const last = keptSiteId(me.userId);
  return (me.sites.find((s) => s.siteId === last) ?? me.sites[0])?.siteId;
}
