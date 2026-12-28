/**
 * Design › Exhibits › one exhibit (T-207d; John, 2026-12-25): everything
 * that is its own, on tabs of its own. Overview (its words, its days, and
 * its place in the site's main menu), Pages, Header, Menus, Colours and fonts, Card, and Publish,
 * each showing only this exhibit's. The footer is the main site's, so
 * Header says where that is edited.
 *
 * The exhibit is read whole once and held here with the version it was read
 * at; each tab saves what it changes of it (`PUT …/design/pages`), then it
 * is read again. Someone else's change meanwhile is never written over: the
 * save is refused, and their version is offered.
 */
import { useState, type SubmitEvent } from "react";
import { NavLink, Navigate, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField, Text } from "react-aria-components";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import { Problems } from "../settings/Settings";
import { useSaved } from "./saved";
import { draftStartOf } from "./draftStart";
import { ExhibitBar, useExhibit } from "./ExhibitBar";
import { ExhibitCardTab } from "./ExhibitCard";
import { ExhibitCodes } from "./ExhibitCodes";
import { ExhibitEditors } from "./ExhibitEditors";
import { ExhibitHeaderTab, ExhibitMenusTab } from "./ExhibitHeader";
import { ExhibitGone } from "./ExhibitGone";
import { ExhibitLookTab } from "./ExhibitLook";
import { ExhibitPages } from "./ExhibitPages";
import { ExhibitPreview } from "./ExhibitPreview";
import { ReviewWaiting, SendForReview, useExhibitOnly } from "./ExhibitReview";
import { ExhibitTouch } from "./ExhibitTouch";
import { EarlierVersionsLink, HeaderVersions } from "./HeaderVersions";
import { reasonsAt } from "./links";
import { saveSiteMenus, siteMenusKey } from "./MenusTab";
import {
  MAX_EXHIBIT_SUMMARY,
  isExplore,
  placeInMenu,
  withExhibitLink,
  without,
  withoutPages,
  type Exhibit,
} from "./exhibits";
import { Saving, type ExhibitWork } from "./exhibitWork";
import { ShowMore } from "./PageList";
import { readPart, savePages, sitePagesKey, usePartList, type PartView } from "./pageLists";
import { designDraftKey, useSiteDesignDraft } from "./designDraft";
import styles from "./SiteDesign.module.css";
import { MAX_PAGE_TITLE, type SiteMenus, type SiteMenusView } from "./types";

const TABS = ["overview", "pages", "header", "menus", "look", "card", "publish"] as const;
type Tab = (typeof TABS)[number];

const isGone = (error: unknown) => error instanceof ApiError && error.status === 404;

export function ExhibitEditor() {
  const { siteId = "", exhibitId = "", tab } = useParams();
  const home = `/sites/${siteId}/design/exhibits`;
  const first = useQuery({
    queryKey: ["site", siteId, "exhibit-opened", exhibitId],
    queryFn: () => readPart<Exhibit>(siteId, exhibitId),
    // Read afresh each time one is opened, and never in place of what is being edited.
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const only = useExhibitOnly(siteId);
  if (tab === undefined) return <Navigate to={`${home}/${exhibitId}/overview`} replace />;
  const known = TABS.find((one) => one === tab);
  if (first.data?.kind !== "exhibit" || known === undefined || only === undefined) {
    const waiting = first.error === null && (first.data === undefined || only === undefined);
    return (
      <>
        <h1 className={records.pageTitle}>{t("admin.sitedesign.exhibits_tab.exhibit")}</h1>
        {waiting ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {first.error !== null && !isGone(first.error)
              ? problemText(first.error)
              : t("exhibit.editor.gone")}
          </Note>
        )}
        <p>
          <TextLink href={home}>{t("exhibit.editor.all")}</TextLink>
        </p>
      </>
    );
  }
  return (
    <Workspace key={exhibitId} siteId={siteId} first={first.data} tab={known} exhibitOnly={only} />
  );
}

function Workspace(props: {
  readonly siteId: string;
  readonly first: PartView<Exhibit>;
  readonly tab: Tab;
  readonly exhibitOnly: boolean;
}) {
  const { siteId, tab } = props;
  const [held, setHeld] = useState(props.first);
  /** Counts the times someone else's version was loaded: what was typed over the old one goes. */
  const [loaded, setLoaded] = useState(0);
  const queries = useQueryClient();
  const go = useNavigate();
  const exhibit = held.document;
  const { id } = exhibit;
  const home = `/sites/${siteId}/design/exhibits`;
  const read = async () => {
    setHeld(await readPart<Exhibit>(siteId, id));
  };
  const refresh = () =>
    Promise.all([
      queries.invalidateQueries({ queryKey: designDraftKey(siteId) }),
      queries.invalidateQueries({ queryKey: sitePagesKey(siteId) }),
    ]);
  const work: ExhibitWork = {
    siteId,
    exhibitOnly: props.exhibitOnly,
    exhibit,
    save: async (next, more = {}) => {
      await savePages(siteId, {
        ...more,
        exhibits: [next],
        versions: { ...more.versions, [id]: held.version },
      });
      await read();
      await refresh();
    },
    reload: async () => {
      await read();
      setLoaded((n) => n + 1);
      await refresh();
    },
  };
  return (
    <>
      <p>
        <TextLink href={home}>{t("exhibit.editor.all")}</TextLink>
      </p>
      <h1 className={records.pageTitle}>{exhibit.title}</h1>
      <p className={records.lead}>
        {t(work.exhibitOnly ? "exhibit.editor.lead_only" : "exhibit.editor.lead")}
      </p>
      <nav aria-label={t("exhibit.editor.parts")}>
        <ul className={styles.designTabs}>
          {TABS.map((one) => (
            <li key={one}>
              <NavLink className={styles.designTab} to={`${home}/${id}/${one}`}>
                {t(
                  work.exhibitOnly && one === "publish"
                    ? "exhibit.tab.review"
                    : `exhibit.tab.${one}`,
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      {tab === "overview" ? (
        <>
          <ExhibitGone siteId={siteId} exhibitId={id} />
          <Words key={loaded} work={work} />
          {work.exhibitOnly ? null : (
            <>
              <InSiteMenu work={work} />
              <ExhibitEditors siteId={siteId} exhibitId={id} />
            </>
          )}
          <ExhibitTouch key={`touch-${String(loaded)}`} work={work} />
          <ExhibitCodes work={work} />
        </>
      ) : tab === "pages" ? (
        <ExhibitPages loaded={loaded} work={work} />
      ) : tab === "header" ? (
        <>
          <ExhibitHeaderTab key={loaded} work={work} />
          {/* Bringing one back is a site manager's (T-207f, T-209b). */}
          {work.exhibitOnly ? null : <ExhibitVersions work={work} />}
        </>
      ) : tab === "menus" ? (
        <>
          <ExhibitMenusTab key={loaded} work={work} />
          {work.exhibitOnly ? null : <EarlierVersionsLink href={`${home}/${id}/header`} />}
        </>
      ) : tab === "look" ? (
        <ExhibitLookTab key={loaded} work={work} />
      ) : tab === "card" ? (
        <ExhibitCardTab key={loaded} work={work} />
      ) : (
        <>
          <PublishTab
            work={work}
            onGone={() => {
              void refresh();
              void go(home);
            }}
          />
          {work.exhibitOnly ? null : <ExhibitPreview siteId={siteId} exhibitId={id} />}
        </>
      )}
    </>
  );
}

/** The versions of its own header and menus that were published (T-209b). */
function ExhibitVersions(props: { readonly work: ExhibitWork }) {
  const { siteId, exhibit, reload } = props.work;
  const now = useExhibit(siteId, exhibit.id).data;
  if (now === undefined) return null;
  return (
    <HeaderVersions siteId={siteId} exhibitId={exhibit.id} draftTag={now.tag} reload={reload} />
  );
}

/** Its title, summary and days. */
function Words(props: { readonly work: ExhibitWork }) {
  const { exhibit, save, reload } = props.work;
  const [row, setRow] = useState({
    title: exhibit.title,
    summary: exhibit.summary ?? "",
    opensOn: exhibit.opensOn ?? "",
    closesOn: exhibit.closesOn ?? "",
    linkNames: exhibit.linkNames !== false,
  });
  const { saved, changed, sent, done } = useSaved();
  const sending = useMutation({
    mutationFn: () => {
      const said = (key: "summary" | "opensOn" | "closesOn") =>
        row[key].trim() === "" ? {} : { [key]: key === "summary" ? row[key] : row[key].trim() };
      return save({
        ...without(exhibit, "summary", "opensOn", "closesOn", "linkNames"),
        ...(row.linkNames ? {} : { linkNames: false as const }),
        title: row.title,
        ...said("summary"),
        ...said("opensOn"),
        ...said("closesOn"),
      });
    },
    onSuccess: () => {
      done();
    },
  });
  const change = (part: Partial<typeof row>) => {
    changed();
    setRow((old) => ({ ...old, ...part }));
  };
  const at = (key: string) => reasonsAt(sending.error, ["pages", "exhibits", 0, key]);
  return (
    <form
      className={records.panel}
      aria-labelledby="exhibit-words"
      onSubmit={(event: SubmitEvent) => {
        event.preventDefault();
        sent();
        sending.mutate();
      }}
    >
      <h2 id="exhibit-words" className={records.sectionTitle}>
        {t("exhibit.tab.overview")}
      </h2>
      <TextInput
        label={t("admin.sitedesign.exhibits_tab.title")}
        value={row.title}
        maxLength={MAX_PAGE_TITLE}
        isRequired
        errors={at("title")}
        onChange={(title) => {
          change({ title });
        }}
      />
      <TextInput
        label={t("admin.sitedesign.exhibits_tab.summary_optional")}
        help={t("admin.sitedesign.exhibits_tab.plain_text_shown_on_the")}
        multiline
        value={row.summary}
        maxLength={MAX_EXHIBIT_SUMMARY}
        errors={at("summary")}
        onChange={(summary) => {
          change({ summary });
        }}
      />
      <div className={settings.row}>
        <TextInput
          label={t("admin.sitedesign.exhibits_tab.on_view_from_optional")}
          help={t("admin.sitedesign.exhibits_tab.a_day_written_yyyy_mm")}
          value={row.opensOn}
          errors={at("opensOn")}
          onChange={(opensOn) => {
            change({ opensOn });
          }}
        />
        <TextInput
          label={t("admin.sitedesign.exhibits_tab.on_view_until_optional")}
          help={t("admin.sitedesign.exhibits_tab.shown_on_the_cover_the")}
          value={row.closesOn}
          errors={at("closesOn")}
          onChange={(closesOn) => {
            change({ closesOn });
          }}
        />
      </div>
      <CheckboxField
        isSelected={row.linkNames}
        onChange={(linkNames) => {
          change({ linkNames });
        }}
      >
        <CheckboxButton className={settings.check}>
          <span className={settings.box} aria-hidden="true" />
          {t("exhibit.overview.link_names")}
        </CheckboxButton>
        <Text slot="description" className={records.meta}>
          {t("exhibit.overview.link_names_help")}
        </Text>
      </CheckboxField>
      <Saving
        error={sending.error}
        saved={saved}
        busy={sending.isPending}
        reload={reload}
        words={t("exhibit.overview.save")}
      />
    </form>
  );
}

/** "Add to main menu": the exhibit's main page in the site's menu, in the site's own draft. */
function InSiteMenu(props: { readonly work: ExhibitWork }) {
  const { siteId, exhibit } = props.work;
  const queries = useQueryClient();
  const drafts = useSiteDesignDraft(siteId);
  const live = useQuery({
    queryKey: siteMenusKey(siteId),
    queryFn: () => api<SiteMenusView>(`/api/sites/${encodeURIComponent(siteId)}/menus`),
  });
  const draft = drafts.data?.draft.menus ?? null;
  const menus = draft?.menus ?? live.data?.menus;
  const [full, setFull] = useState(false);
  const sending = useMutation({
    mutationFn: (next: SiteMenus) =>
      saveSiteMenus(siteId, next, draftStartOf(draft, live.data?.version)),
    onSettled: () => queries.invalidateQueries({ queryKey: designDraftKey(siteId) }),
  });
  const error = drafts.error ?? live.error;
  const put = (where: "explore" | "top") => {
    if (menus === undefined) return;
    const link = { pageId: exhibit.coverPageId, label: exhibit.title };
    const next = withExhibitLink(menus, link, where, t("exhibit.menu.explore"));
    setFull(next === undefined);
    if (next !== undefined) sending.mutate(next);
  };
  const place = menus === undefined ? undefined : placeInMenu(menus.main, exhibit.coverPageId);
  const isUnder = place?.under !== undefined && isExplore({ label: place.under });
  return (
    <section className={records.panel} aria-labelledby="exhibit-in-menu">
      <h2 id="exhibit-in-menu" className={records.sectionTitle}>
        {t("exhibit.menu.title")}
      </h2>
      {menus === undefined || drafts.data === undefined ? (
        error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(error)}
          </Note>
        )
      ) : (
        <>
          <p role="status">
            {place === undefined
              ? t("exhibit.menu.not_in")
              : place.under === undefined
                ? t("exhibit.menu.at_top")
                : t("exhibit.menu.under", { name: place.under })}
          </p>
          <p className={records.meta}>
            {t("exhibit.menu.help")}{" "}
            <TextLink href={`/sites/${siteId}/design/menus`}>{t("exhibit.menu.open")}</TextLink>
          </p>
          <div className={settings.row}>
            {isUnder ? null : (
              <Button
                variant="secondary"
                isDisabled={sending.isPending}
                onPress={() => {
                  put("explore");
                }}
              >
                {t(place === undefined ? "exhibit.menu.add_explore" : "exhibit.menu.move_explore")}
              </Button>
            )}
            {place?.at === "top" ? null : (
              <Button
                variant="secondary"
                isDisabled={sending.isPending}
                onPress={() => {
                  put("top");
                }}
              >
                {t(place === undefined ? "exhibit.menu.add_top" : "exhibit.menu.move_top")}
              </Button>
            )}
            {place === undefined ? null : (
              <Button
                variant="secondary"
                isDisabled={sending.isPending}
                onPress={() => {
                  setFull(false);
                  sending.mutate({
                    ...menus,
                    main: withoutPages(menus.main, new Set([exhibit.coverPageId])),
                  });
                }}
              >
                {t("exhibit.menu.take_out")}
              </Button>
            )}
          </div>
          {full ? (
            <Note tone="amber" alert>
              {t("exhibit.menu.full")}
            </Note>
          ) : null}
        </>
      )}
      <Problems error={sending.error} />
    </section>
  );
}

/** What of it waits, and its Publish, apart from the site's and other exhibits'. */
function PublishTab(props: { readonly work: ExhibitWork; readonly onGone: () => void }) {
  const { siteId, exhibit, exhibitOnly, reload } = props.work;
  const changed = usePartList(siteId, { kind: "page", exhibit: exhibit.id, state: "changed" });
  return (
    <section className={records.panel} aria-labelledby="exhibit-publish">
      <h2 id="exhibit-publish" className={records.sectionTitle}>
        {t(exhibitOnly ? "exhibit.tab.review" : "exhibit.tab.publish")}
      </h2>
      {exhibitOnly ? (
        <SendForReview siteId={siteId} exhibitId={exhibit.id} />
      ) : (
        <>
          <p className={records.meta}>{t("exhibit.publish_help")}</p>
          <ReviewWaiting siteId={siteId} exhibitId={exhibit.id} />
          <ExhibitBar
            siteId={siteId}
            exhibitId={exhibit.id}
            onGone={props.onGone}
            onChanged={reload}
          />
        </>
      )}
      {changed.parts.length === 0 ? null : (
        <>
          <h3 className={records.sectionTitle}>{t("exhibit.pages_changed")}</h3>
          <ul>
            {changed.parts.map((p) => (
              <li key={p.id}>
                {p.name}
                {p.waiting ? ` (${t("page_list.state.draft")})` : null}
              </li>
            ))}
          </ul>
          <ShowMore list={changed} />
        </>
      )}
    </section>
  );
}
