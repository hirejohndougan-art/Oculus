/**
 * "Changes not live yet" (S-2800): each change of the site's design, with a
 * way to look at it and to undo it alone, publishing them now or on a date,
 * and leaving them all. A site's pages are one row each; an exhibit's are
 * published with it, so they aren't here.
 */
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ApiError, api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { whenText } from "../records/model";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import {
  changedParts,
  headerFooterChange,
  menusChange,
  themeChange,
  waitingOf,
} from "./waitingChanges";
import { draftTagOf } from "./designDraft";
import { useDesignRefresh, type useSitePublishing } from "./DesignFrame";
import styles from "./DesignFrame.module.css";
import { siteHeaderFooterKey } from "./HeadersFootersTab";
import { siteMenusKey } from "./MenusTab";
import { OpenSiteButton } from "./OpenSite";
import { usePartList, type ListedPart } from "./pageLists";
import { PublishDate } from "./PublishDate";
import { WayLink } from "./WayLink";
import type { SiteDesignDraft, SiteHeaderFooterView, SiteMenusView, SiteThemeView } from "./types";

interface Change {
  /** What the server undoes it by. */
  readonly undo: string;
  readonly name: string;
  readonly says: string;
  readonly look: string;
  /** Never published, so undoing it deletes it. */
  readonly fresh?: boolean;
}

/** One page or global block of the site's own. */
function pageChange(design: string, part: ListedPart): Change {
  const says = part.removed
    ? t("design.change.removed")
    : part.waiting
      ? t(part.live ? "design.change.withdrawn" : "design.change.still_draft")
      : part.live
        ? t("design.change.page_changed", { when: whenText(part.changedAt) })
        : t("design.change.page_new", { when: whenText(part.changedAt) });
  return {
    undo: part.id,
    name: part.kind === "global" ? t("broken_links.in_block", { name: part.name }) : part.name,
    says,
    look: part.kind === "page" && !part.removed ? `${design}/pages/${part.id}` : `${design}/pages`,
    fresh: !part.live,
  };
}

export function DesignChanges(props: {
  readonly siteId: string;
  readonly draft: SiteDesignDraft;
  readonly live: SiteThemeView | null;
  readonly publishing: ReturnType<typeof useSitePublishing>;
}) {
  const { siteId, draft, publishing } = props;
  const site = `/api/sites/${encodeURIComponent(siteId)}`;
  const design = `/sites/${siteId}/design`;
  const parts = changedParts(draft);
  const refresh = useDesignRefresh(siteId);
  const header = useQuery({
    queryKey: siteHeaderFooterKey(siteId),
    queryFn: () => api<SiteHeaderFooterView>(`${site}/header-footer`),
    enabled: parts.includes("header_footer"),
  });
  const menus = useQuery({
    queryKey: siteMenusKey(siteId),
    queryFn: () => api<SiteMenusView>(`${site}/menus`),
    enabled: parts.includes("menus"),
  });
  const pagesDraft = draft.pages ?? null;
  const some = { enabled: pagesDraft !== null };
  const pages = usePartList(siteId, { kind: "page", state: "changed", exhibit: "none" }, some);
  const blocks = usePartList(siteId, { kind: "global", state: "changed" }, some);
  const [asked, setAsked] = useState<string>();
  const [said, setSaid] = useState<string>();
  const undo = useMutation({
    /** One change, or all of them. */
    mutationFn: (what: string | null) =>
      api<{ discarded: string[] }>(
        `${site}/design/draft${what === null ? "" : `?undo=${encodeURIComponent(what)}`}`,
        { method: "DELETE", ifMatchDraft: draftTagOf(draft) },
      ),
    onSuccess: async (_reply, what) => {
      setSaid(t(what === null ? "design.undone_all" : "design.undone"));
      setAsked(undefined);
      await refresh();
    },
    onError: async (error) => {
      // Someone else changed it: what is there now is shown, and can be undone.
      if (error instanceof ApiError && error.code === "version_conflict") await refresh();
    },
  });
  const ask = (what: string | undefined) => {
    undo.reset();
    setSaid(undefined);
    setAsked(what);
  };

  const changed = (what: string | undefined, at: string | undefined) => {
    const when = at === undefined ? "" : whenText(at);
    return what === undefined
      ? t("design.change.at", { when })
      : t("design.change.what_at", { what, when });
  };
  const changes: Change[] = [];
  if (draft.theme !== null) {
    const { what, tab } = themeChange(draft.theme.settings, props.live);
    changes.push({
      undo: "theme",
      name: t("design.change.theme"),
      says: changed(what, draft.theme.changedAt),
      look: `${design}/${tab}`,
    });
  }
  if (draft.headerFooter != null) {
    const { headerFooter, changedAt } = draft.headerFooter;
    changes.push({
      undo: "header_footer",
      name: t("design.tab.header_footer"),
      says: changed(headerFooterChange(headerFooter, header.data?.headerFooter), changedAt),
      look: `${design}/headers-footers`,
    });
  }
  if (draft.menus != null) {
    changes.push({
      undo: "menus",
      name: t("design.tab.menus"),
      says: changed(menusChange(draft.menus.menus, menus.data?.menus), draft.menus.changedAt),
      look: `${design}/menus`,
    });
  }
  if (draft.fieldDisplay != null) {
    changes.push({
      undo: "page_templates",
      name: t("design.change.fields"),
      says: changed(undefined, draft.fieldDisplay.changedAt),
      look: `${design}/page-templates`,
    });
  }
  if (pagesDraft?.listed === true) {
    changes.push({
      undo: "page_list",
      name: t("design.change.page_list"),
      says: t("design.change.page_list_says"),
      look: `${design}/pages`,
    });
  }
  if (pagesDraft !== null)
    for (const part of [...pages.parts, ...blocks.parts]) changes.push(pageChange(design, part));

  const { count, publishes } = waitingOf(draft);
  return (
    <>
      <section className={records.panel} aria-labelledby="changes-title">
        <h2 id="changes-title" className={records.sectionTitle}>
          {t("design.will_change")}
        </h2>
        {count === 0 ? (
          <p>{t("design.nothing_waits")}</p>
        ) : (
          <ul className={styles.changes}>
            {changes.map((c) => (
              <li key={c.undo} className={styles.change}>
                <div className={styles.changeWords}>
                  <strong>{c.name}</strong>
                  <div>{asked === c.undo ? null : c.says}</div>
                </div>
                {asked === c.undo ? (
                  <Sure
                    question={t(c.fresh === true ? "design.sure_delete" : "design.sure")}
                    yes={t(c.fresh === true ? "design.delete_it" : "design.undo_it")}
                    busy={undo.isPending}
                    onYes={() => {
                      undo.mutate(c.undo);
                    }}
                    onNo={() => {
                      ask(undefined);
                    }}
                  />
                ) : (
                  <>
                    <WayLink to={c.look} label={t("design.look_at", { name: c.name })}>
                      {t("design.look_at_it")}
                    </WayLink>
                    <Button
                      variant="secondary"
                      aria-label={t("design.undo_named", { name: c.name })}
                      isDisabled={undo.isPending}
                      onPress={() => {
                        ask(c.undo);
                      }}
                    >
                      {t("design.undo_it")}
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {pages.more || blocks.more ? (
          <div>
            <Button
              variant="secondary"
              onPress={() => {
                if (pages.more) pages.showMore();
                if (blocks.more) blocks.showMore();
              }}
            >
              {t("design.show_more")}
            </Button>
          </div>
        ) : null}
        <Problems error={undo.error ?? pages.error ?? blocks.error} />
        <div aria-live="polite" className={styles.said}>
          {said === undefined ? null : <Note tone="green">{said}</Note>}
        </div>
      </section>
      {publishes ? (
        <section className={records.panel} aria-labelledby="when-title">
          <h2 id="when-title" className={records.sectionTitle}>
            {t("design.when")}
          </h2>
          <div className={styles.when}>
            <div className={styles.now}>
              <Button
                variant="primary"
                isDisabled={publishing.pending || publishing.warnings !== undefined}
                onPress={publishing.press}
              >
                {t("design.publish_now")}
              </Button>
              <span className={styles.or}>{t("design.or_on_a_date")}</span>
            </div>
            <PublishDate siteId={siteId} tag={draftTagOf(draft)} waits={publishes} inline />
          </div>
        </section>
      ) : null}
      <div className={settings.row}>
        <OpenSiteButton siteId={siteId} />
        {count === 0 ? null : asked === ALL ? (
          <Sure
            question={t("design.sure_all")}
            yes={t("design.undo_all")}
            busy={undo.isPending}
            onYes={() => {
              undo.mutate(null);
            }}
            onNo={() => {
              ask(undefined);
            }}
          />
        ) : (
          <Button
            variant="secondary"
            onPress={() => {
              ask(ALL);
            }}
          >
            {t("design.undo_all")}
          </Button>
        )}
      </div>
    </>
  );
}

/** Asked for by no change: every one of them. */
const ALL = "all";

/** What was left can't be brought back, so it is asked first; the way back has the focus. */
function Sure(props: {
  readonly question: string;
  readonly yes: string;
  readonly busy: boolean;
  readonly onYes: () => void;
  readonly onNo: () => void;
}) {
  return (
    <div className={settings.row} role="group" aria-label={props.question}>
      <span className={styles.or}>{props.question}</span>
      <Button variant="primary" isDisabled={props.busy} onPress={props.onYes}>
        {props.yes}
      </Button>
      <Button variant="secondary" autoFocus onPress={props.onNo}>
        {t("design.keep_it")}
      </Button>
    </div>
  );
}
