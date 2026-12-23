/**
 * The admin's own "page not found" (S-198). On shared hosting a public
 * site lives at `<admin address>/<name>/` (D-230, D-289); an address whose
 * first segment isn't any site's name reaches the admin instead, and a
 * bare 404 there looked like a broken site. So, to signed-in system
 * managers, an address that looks like a site's name says so: which site,
 * whether it has a public address, and where to give it one. Everyone
 * else gets the plain message (nothing about sites they can't manage).
 */
import { Link, useLocation, useOutletContext } from "react-router";
import { Note } from "../components/ui";
import records from "../records/Records.module.css";
import type { SiteChoice } from "../types";
import type { FrameContext } from "./Frame";
import { NO_PUBLIC_ADDRESS, publicHomeAddress } from "./ViewPublicSite";
import { t } from "../i18n";
import { tx } from "../tx";

/** The address's first segment, lower-cased, if it could be a site's name. */
export function firstSegment(pathname: string): string | undefined {
  const first = pathname.split("/").find((part) => part !== "");
  if (first === undefined) return undefined;
  let text: string;
  try {
    text = decodeURIComponent(first).toLowerCase();
  } catch {
    return undefined;
  }
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(text) && text.length <= 40 ? text : undefined;
}

/** A site's name as address words (core's `suggestPathSiteName`, without its length cut). */
function nameWords(siteName: string): string {
  return siteName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * The sites whose name `segment` looks like: the name made from the
 * site's own (S-197's suggestion), or a run of its words (`library` for
 * "Dickinson Public Library").
 */
export function sitesLike(segment: string, sites: readonly SiteChoice[]): readonly SiteChoice[] {
  return sites.filter((site) => {
    const made = nameWords(site.siteName);
    return made !== "" && `-${made}-`.includes(`-${segment}-`);
  });
}

export function NotFound() {
  const { me } = useOutletContext<FrameContext>();
  const { pathname } = useLocation();
  const segment = firstSegment(pathname);
  const like = me.systemAdmin && segment !== undefined ? sitesLike(segment, me.sites) : [];
  return (
    <>
      <h1 className={records.pageTitle}>{t("admin.frame.not_found.there_s_no_page_here")}</h1>
      <p className={records.lead}>{t("admin.frame.not_found.check_the_address_or_choose")}</p>
      {like.length === 0 || segment === undefined ? null : (
        <Note tone="amber">
          <p>
            {"/"}
            {t("admin.frame.not_found.segment_isn_t_any_site_s", { segment })}
          </p>
          <ul>
            {like.map((site) => {
              const address = publicHomeAddress(site.publicOrigin);
              return (
                <li key={`${site.organizationId}/${site.siteId}`}>
                  {site.siteName}:{" "}
                  {address === undefined
                    ? `${NO_PUBLIC_ADDRESS()}.`
                    : t("admin.frame.not_found.its_public_pages_are_at_address", { address })}
                </li>
              );
            })}
          </ul>
          <p>
            {tx("admin.frame.not_found.give_a_site_its_public_address", {
              link: (
                <Link to="/settings/sites">{t("admin.frame.not_found.system_settings_sites")}</Link>
              ),
            })}
          </p>
        </Note>
      )}
    </>
  );
}
