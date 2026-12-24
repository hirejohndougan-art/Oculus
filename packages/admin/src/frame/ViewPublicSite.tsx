/**
 * "View public site" (T-070, D-109): opens the site's public home page in a
 * new tab, with the edit bar for those who may edit the site (S-907b,
 * openPublic.ts) and exactly as a visitor reaches it for anyone else. The
 * link's own address is the one the server checked at startup (`GET
 * /api/me`'s `publicOrigin`), reduced here to its bare origin, so nothing of
 * the session, the admin or the page goes with it: no query, no fragment,
 * `rel="noopener noreferrer"` (no `window.opener`, no Referer); a click with
 * Ctrl, Shift or the like, and a blocked tab, follow it as it is. A site with no public address shows the
 * button disabled with the reason, rather than hiding it.
 *
 * On the desktop (T-071) the launcher opens public sites itself
 * (`desktopOpen`): a click asks it to open the site in the default browser
 * (it opens its own address for that site, never one sent from here, only
 * the pass is), and
 * follows the ordinary link if it can't (except after a 429: the launcher
 * opened it a moment ago).
 */
import type { MouseEvent } from "react";
import { Link } from "react-router";
import { ApiError, api } from "../api";
import { Note } from "../components/ui";
import styles from "./Frame.module.css";
import { newTab, withEditBar } from "./openPublic";
import { t } from "../i18n";
import { tx } from "../tx";

/**
 * The site's public home address (`<origin>/`, or `<origin>/<name>/` for a
 * site at a path on the admin's host, D-230), or undefined when the value
 * isn't a bare http(s) origin, optionally with one path of plain segments
 * (no query, fragment, credentials or trailing slash).
 */
export function publicHomeAddress(origin: string | null | undefined): string | undefined {
  if (typeof origin !== "string" || origin === "") return undefined;
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    if (url.origin === origin) return `${url.origin}/`;
    const path = origin.slice(url.origin.length);
    if (!/^(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)+$/.test(path)) return undefined;
    if (`${url.origin}${url.pathname}` !== origin || url.search !== "" || url.hash !== "") {
      return undefined;
    }
    return `${url.origin}${path}/`;
  } catch {
    return undefined;
  }
}

export const NO_PUBLIC_ADDRESS = () =>
  t("admin.frame.view_public_site.this_site_has_no_public_address");

/** How a site gets an address (S-198): its name under System settings › Sites (S-197). */
export const SHORT_HOW = () => t("admin.frame.view_public_site.a_system_manager_gives_it_one");

/**
 * The note Site settings and Site Design show when the site has no public
 * address (S-198), so a missing address isn't mistaken for a broken site.
 */
export function NoPublicAddressNote(props: {
  readonly publicOrigin: string | null | undefined;
  readonly systemManager: boolean;
}) {
  if (publicHomeAddress(props.publicOrigin) !== undefined) return null;
  return (
    <Note tone="amber">
      {tx("admin.frame.view_public_site.name_visitors_can_t_see_its", {
        name: <strong>{NO_PUBLIC_ADDRESS()}.</strong>,
      })}{" "}
      {props.systemManager ? (
        <>
          {tx("admin.frame.view_public_site.give_it_one_under_link", {
            link: (
              <Link to="/settings/sites">
                {t("admin.frame.view_public_site.system_settings_sites")}
              </Link>
            ),
          })}
        </>
      ) : (
        t("admin.frame.view_public_site.ask_a_system_manager_to")
      )}
    </Note>
  );
}

export function ViewPublicSite(props: {
  readonly siteId: string;
  readonly siteName: string;
  readonly publicOrigin: string | null | undefined;
  /** Sidebar (dark) or a settings row (light). */
  readonly place: "sidebar" | "settings";
  /** The desktop launcher opens public sites in the default browser (T-071). */
  readonly desktopOpen?: boolean;
  /** Whether to say how a site gets an address (S-198); default yes. */
  readonly how?: boolean;
}) {
  const address = publicHomeAddress(props.publicOrigin);
  const className = props.place === "sidebar" ? styles.publicLink : styles.publicLinkLight;
  const noneClass = props.place === "sidebar" ? styles.publicNone : styles.publicNoneLight;
  const label =
    props.place === "settings"
      ? t("admin.frame.view_public_site.view_public_site_of_site_name", {
          siteName: props.siteName,
        })
      : undefined;
  if (address === undefined) {
    return (
      <span className={noneClass}>
        <button
          type="button"
          className={`${className} ${styles.publicDisabled}`}
          disabled
          aria-describedby={`no-public-${props.place}-${props.siteId}`}
          {...(label === undefined ? {} : { "aria-label": label })}
        >
          {t("admin.frame.view_public_site.view_public_site")}
        </button>
        <span id={`no-public-${props.place}-${props.siteId}`} className={styles.publicReason}>
          <span>{NO_PUBLIC_ADDRESS()}</span>
          {props.how === false ? null : <span> {SHORT_HOW()}</span>}
        </span>
      </span>
    );
  }
  function click(event: MouseEvent<HTMLAnchorElement>) {
    if (address === undefined) return;
    const plain = address;
    if (props.desktopOpen !== true) {
      // A new window, a background tab, a download: the browser's own, as asked.
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const tab = newTab();
      if (tab === undefined) return;
      event.preventDefault();
      void withEditBar(props.siteId, plain).then((link) => {
        tab.location.replace(link);
      });
      return;
    }
    event.preventDefault();
    let fallback = plain;
    withEditBar(props.siteId, plain)
      .then((link) => {
        fallback = link;
        const pass = link === plain ? null : new URL(link).searchParams.get("pass");
        return api<{ opened?: boolean }>("/api/desktop/public-site", {
          body: { siteId: props.siteId, ...(pass === null ? {} : { pass }) },
        });
      })
      .then((reply) => {
        // S-116: the launcher says when it could not start a browser; open the link here.
        if (reply.opened === false) window.open(fallback, "_blank", "noopener,noreferrer");
      })
      .catch((error: unknown) => {
        // 429: the launcher opened it a moment ago (a double click); no second tab.
        if (error instanceof ApiError && error.status === 429) return;
        window.open(fallback, "_blank", "noopener,noreferrer");
      });
  }
  return (
    <a
      className={className}
      onClick={click}
      href={address}
      target="_blank"
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
      {...(label === undefined
        ? {}
        : { "aria-label": t("admin.frame.view_public_site.label_opens_in_a_new_tab", { label }) })}
    >
      {t("admin.frame.view_public_site.view_public_site")}
      {label === undefined ? (
        <span className="visually-hidden">
          {" "}
          {t("admin.frame.view_public_site.opens_in_a_new_tab")}
        </span>
      ) : null}
    </a>
  );
}
