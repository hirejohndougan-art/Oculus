/**
 * What is above every screen of a site's Design (S-2800): its name with one
 * thin line saying how many changes aren't live yet, and the tabs in one row.
 * "See them" opens the page that lists the changes (DesignChanges.tsx).
 */
import type { ReactNode } from "react";
import { NavLink } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import { waitingOf } from "./waitingChanges";
import { designDraftKey, draftTagOf, siteThemeKey } from "./designDraft";
import styles from "./DesignFrame.module.css";
import { siteFieldDisplayKey } from "./FieldDisplay";
import { siteHeaderFooterKey } from "./HeadersFootersTab";
import { headerVersionsKey } from "./HeaderVersions";
import { siteMenusKey } from "./MenusTab";
import { sitePagesKey } from "./pageLists";
import { PublishWarnings, usePublishing } from "./PublishBar";
import { PublishDateNote } from "./PublishDate";
import type { SiteDesignDraft } from "./types";

/** Design's tabs, in the order they are shown; a `group` starts after a thin line. Addresses never change. */
export const TABS = [
  { path: "start", words: "design.tab.start" },
  { path: "themes", words: "design.tab.theme", group: true },
  { path: "theme-settings", words: "design.tab.colors" },
  { path: "headers-footers", words: "design.tab.header_footer" },
  { path: "page-templates", words: "design.tab.item_pages" },
  { path: "pages", words: "design.tab.pages", group: true },
  { path: "menus", words: "design.tab.menus" },
  { path: "media", words: "design.tab.pictures" },
  { path: "news", words: "design.tab.news" },
  { path: "events", words: "design.tab.events" },
  { path: "search", words: "design.tab.google", group: true },
  { path: "broken-links", words: "design.tab.broken_links" },
  { path: "redirects", words: "design.tab.old_links" },
] as const;
/** The page listing what isn't live yet: at a tab's address, but not one of them. */
export const CHANGES = "changes";

/** Reads again whatever publishing or undoing a change of the site's design can touch. */
export function useDesignRefresh(siteId: string): () => Promise<void> {
  const queries = useQueryClient();
  return async () => {
    for (const queryKey of [
      designDraftKey(siteId),
      siteThemeKey(siteId),
      siteMenusKey(siteId),
      sitePagesKey(siteId),
      siteHeaderFooterKey(siteId),
      siteFieldDisplayKey(siteId),
      headerVersionsKey(siteId),
    ]) {
      await queries.invalidateQueries({ queryKey });
    }
  };
}

/** Publishing every change the site's design has now. */
export function useSitePublishing(siteId: string, draft: SiteDesignDraft | undefined) {
  const refresh = useDesignRefresh(siteId);
  return usePublishing({
    publish: (confirm) =>
      api<{ published: string[] }>(`/api/sites/${encodeURIComponent(siteId)}/design/publish`, {
        body: confirm === undefined ? {} : { confirm },
        // What this editor sees (S-413): a draft changed since isn't published.
        ifMatchDraft: draft === undefined ? "d" : draftTagOf(draft),
      }),
    published: t("admin.sitedesign.site_design.published_the_public_site_shows_your"),
    refresh,
  });
}

export function DesignFrame(props: {
  readonly siteId: string;
  readonly title: string;
  readonly draft: SiteDesignDraft | undefined;
  readonly publishing: ReturnType<typeof useSitePublishing>;
  /** Said under the name, such as that the site has no public address. */
  readonly note?: ReactNode;
}) {
  const { siteId, draft, publishing } = props;
  const design = `/sites/${siteId}/design`;
  // A change saved since is waiting again: what was said of the last ones goes.
  const done = draft !== undefined && waitingOf(draft).publishes ? undefined : publishing.done;
  return (
    <>
      <div className={styles.head}>
        <h1 className={records.pageTitle}>{props.title}</h1>
        {draft === undefined ? null : (
          <PublishLine siteId={siteId} draft={draft} publishing={publishing} />
        )}
      </div>
      {props.note}
      <div aria-live="polite" className={styles.said}>
        {done === undefined ? null : <Note tone="green">{done}</Note>}
      </div>
      <PublishWarnings of={publishing} />
      <Problems error={publishing.error} />
      <nav aria-label={t("admin.sitedesign.site_design.design")}>
        <ul className={styles.tabs}>
          {TABS.map((tab) => (
            <li key={tab.path} {...("group" in tab ? { className: styles.group } : {})}>
              <NavLink className={styles.tab} to={`${design}/${tab.path}`}>
                {t(tab.words)}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}

/** "2 changes not live yet", See them, Publish. */
function PublishLine(props: {
  readonly siteId: string;
  readonly draft: SiteDesignDraft;
  readonly publishing: ReturnType<typeof useSitePublishing>;
}) {
  const { siteId, draft, publishing } = props;
  const { count, publishes, onlyDrafts } = waitingOf(draft);
  return (
    <div className={styles.line}>
      <div role="status" className={styles.words}>
        {count === 0 ? (
          <span className={styles.quiet}>{t("design.all_live")}</span>
        ) : onlyDrafts === undefined ? (
          <strong>{t("design.not_live", { count })}</strong>
        ) : (
          <span className={styles.quiet}>{t("design.only_drafts", { count: onlyDrafts })}</span>
        )}
        <span className={styles.date}>
          <PublishDateNote siteId={siteId} tag={draftTagOf(draft)} waits={publishes} />
        </span>
      </div>
      {count === 0 ? null : (
        <TextLink href={`/sites/${siteId}/design/${CHANGES}`}>{t("design.see_them")}</TextLink>
      )}
      {publishes ? (
        <Button
          variant="primary"
          isDisabled={publishing.pending || publishing.warnings !== undefined}
          onPress={publishing.press}
        >
          {t("design.publish")}
        </Button>
      ) : null}
    </div>
  );
}
