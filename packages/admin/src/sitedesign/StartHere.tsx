/**
 * Design's first page (S-2800): a picture of the site made of what it has
 * now, each part leading to where it is changed, then the rest. What can't
 * be read is left out; the part still leads where it should.
 */
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { useBrokenLinks } from "./brokenLinks";
import { siteHeaderFooterKey } from "./HeadersFootersTab";
import { siteMediaKey } from "./MediaTab";
import { siteMenusKey } from "./MenusTab";
import { OpenSiteButton } from "./OpenSite";
import { usePartList, usePagesSummary } from "./pageLists";
import styles from "./StartHere.module.css";
import type {
  HeaderPicture,
  SiteDesignDraft,
  SiteHeaderFooterView,
  SiteMedia,
  SiteMenusView,
  SiteThemeView,
} from "./types";

const HEX = /^#[0-9a-f]{6}$/i;
const shown = (m: SiteMedia) => m.scan === "clean" || m.scan === "not_scanned";
/** How many of the menu's items, pages and pictures the drawing holds. */
const [MENU, PAGES, PICTURES] = [6, 4, 2];

export function StartHere(props: {
  readonly siteId: string;
  readonly siteName: string;
  readonly draft: SiteDesignDraft;
  /** The look as it would be: the draft's, else the live one's. */
  readonly look: SiteThemeView | null;
}) {
  const { siteId, siteName, draft, look } = props;
  const site = `/api/sites/${encodeURIComponent(siteId)}`;
  const design = `/sites/${siteId}/design`;
  const headerDraft = draft.headerFooter ?? null;
  const menusDraft = draft.menus ?? null;
  const headerFooter = useQuery({
    queryKey: siteHeaderFooterKey(siteId),
    queryFn: () => api<SiteHeaderFooterView>(`${site}/header-footer`),
    enabled: headerDraft === null,
  });
  const menus = useQuery({
    queryKey: siteMenusKey(siteId),
    queryFn: () => api<SiteMenusView>(`${site}/menus`),
    enabled: menusDraft === null,
  });
  const media = useQuery({
    queryKey: siteMediaKey(siteId),
    queryFn: async () => (await api<{ media: SiteMedia[] }>(`${site}/media`)).media,
  });
  const summary = usePagesSummary(siteId);
  const pages = usePartList(siteId, { kind: "page", exhibit: "none" }, { limit: PAGES });
  const broken = useBrokenLinks(siteId).data?.links.length ?? 0;

  const color = (role: keyof SiteThemeView["effective"]["colors"]) => {
    const value = look?.effective.colors[role];
    return value !== undefined && HEX.test(value) ? value : undefined;
  };
  const band = (back: string | undefined, text: string | undefined): CSSProperties =>
    back === undefined || text === undefined ? {} : { background: back, color: text };
  const header = (headerDraft ?? headerFooter.data)?.headerFooter.header;
  const picture: HeaderPicture | undefined = header?.homePicture ?? header?.picture;
  const items = (menusDraft ?? menus.data)?.menus;
  const address = (id: string) => `${site}/media/${id}/content`;
  const pictures = (media.data ?? []).filter(shown).slice(0, PICTURES);
  const words = (list: readonly { readonly label: string }[] | undefined) =>
    (list ?? []).slice(0, MENU).map((item, n) => <span key={n}>{item.label}</span>);

  return (
    <>
      <div className={styles.lead}>
        <p>{t("design.start.lead")}</p>
        <OpenSiteButton siteId={siteId} />
      </div>
      <div className={styles.site}>
        <Part
          to={`${design}/headers-footers`}
          name={t("design.start.header")}
          className={styles.header}
          style={band(color("headerBackground"), color("headerText"))}
        >
          {picture?.kind === "image" && picture.mediaId !== undefined ? (
            <img src={address(picture.mediaId)} alt="" />
          ) : (
            <span className={styles.siteName} style={{ color: color("headerTitle") }}>
              {siteName}
            </span>
          )}
        </Part>
        <Part
          to={`${design}/menus`}
          name={t("design.start.menu")}
          className={styles.bar}
          style={band(color("headerBackground"), color("headerText"))}
        >
          {words(items?.main)}
        </Part>
        <div className={styles.middle}>
          <Part to={`${design}/pages`} name={t("design.start.pages")} className={styles.pages}>
            {summary.data === undefined ? null : (
              <span>{t("design.start.page_count", { count: summary.data.pages })}</span>
            )}
            {pages.parts.map((p) => (
              <span key={p.id} className={styles.pageName}>
                {p.name}
              </span>
            ))}
          </Part>
          <div className={styles.side}>
            <Part to={`${design}/media`} name={t("design.tab.pictures")} className={styles.row}>
              {pictures.map((m) => (
                <img key={m.id} src={address(m.id)} alt="" />
              ))}
            </Part>
            <Part
              to={`${design}/theme-settings`}
              name={t("design.start.colors")}
              className={styles.row}
            >
              {(["headerBackground", "accent", "highlight"] as const).map((role) =>
                color(role) === undefined ? null : (
                  <span key={role} className={styles.dot} style={{ background: color(role) }} />
                ),
              )}
              <span className={styles.letters}>{t("design.start.letters")}</span>
            </Part>
          </div>
        </div>
        <Part
          to={`${design}/headers-footers`}
          name={t("design.start.footer")}
          className={styles.bar}
          style={band(color("footerBackground"), color("footerText"))}
        >
          {words(items?.footer)}
        </Part>
      </div>
      <h2 className={records.sectionTitle}>{t("design.start.other")}</h2>
      <div className={styles.others}>
        <Other
          to={`${design}/page-templates`}
          name={t("design.start.item_pages")}
          says={t("design.start.item_pages_says")}
        />
        <Other
          to={`${design}/news`}
          name={t("design.start.news")}
          says={t("design.start.news_says")}
        />
        <Other
          to={`${design}/broken-links`}
          name={
            broken === 0
              ? t("design.tab.broken_links")
              : t("design.start.broken", { count: broken })
          }
          says={t(broken === 0 ? "design.start.broken_none" : "design.start.broken_says")}
          warn={broken > 0}
        />
      </div>
    </>
  );
}

/** One part of the picture: its name is the link, and what it draws is only for the eye. */
function Part(props: {
  readonly to: string;
  readonly name: string;
  readonly className: string;
  readonly style?: CSSProperties;
  readonly children: ReactNode;
}) {
  return (
    <Link
      to={props.to}
      className={`${styles.part} ${props.className}`}
      {...(props.style === undefined ? {} : { style: props.style })}
    >
      <span className={styles.name}>{props.name}</span>
      <span className={styles.drawn} aria-hidden="true">
        {props.children}
      </span>
    </Link>
  );
}

function Other(props: {
  readonly to: string;
  readonly name: string;
  readonly says: string;
  readonly warn?: boolean;
}) {
  return (
    <Link to={props.to} className={`${styles.other} ${props.warn === true ? styles.warn : ""}`}>
      <strong>{props.name}</strong>
      <span>{props.says}</span>
    </Link>
  );
}
