/**
 * Design › Exhibits › one exhibit (T-207d; John, 2026-12-25): everything
 * that is its own, on tabs of its own. Overview (its words, its days, its
 * touch screen and signs), Pages, Header, Menus, Colours and fonts, Card,
 * Who can edit, and Publish,
 * each showing only this exhibit's. The footer is the main site's, so
 * Header says where that is edited.
 *
 * The exhibit is read whole once and held here with the version it was read
 * at; each tab saves what it changes of it (`PUT …/design/pages`), then it
 * is read again. Someone else's change meanwhile is never written over: the
 * save is refused, and their version is offered.
 */
import { useRef, useState } from "react";
import { Link, NavLink, Navigate, useNavigate, useParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField, Text } from "react-aria-components";
import { ApiError, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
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
import { MAX_EXHIBIT_SUMMARY, without, type Exhibit } from "./exhibits";
import type { ExhibitWork } from "./exhibitWork";
import { OnView } from "./OnView";
import sides from "./OnView.module.css";
import { ShowMore } from "./PageList";
import { SavedLine } from "./SavedLine";
import { SaveProblems } from "./SaveProblems";
import { readPart, savePages, sitePagesKey, usePartList, type PartView } from "./pageLists";
import { designDraftKey } from "./SiteDesign";
import list from "./ExhibitsTab.module.css";
import styles from "./SiteDesign.module.css";
import { MAX_PAGE_TITLE } from "./types";
import { useSavesItself } from "./useSavesItself";

const TABS = [
  "overview",
  "pages",
  "header",
  "menus",
  "look",
  "card",
  "editors",
  "publish",
] as const;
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
  // Who else may edit it is a site manager's to say (T-207f).
  const known = TABS.find((one) => one === tab && (only !== true || one !== "editors"));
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
  // As it is now, before the screen is drawn again, and the save that runs.
  const now = useRef(props.first);
  const running = useRef<Promise<void>>(Promise.resolve());
  /** Counts the times someone else's version was loaded: what was typed over the old one goes. */
  const [loaded, setLoaded] = useState(0);
  const queries = useQueryClient();
  const go = useNavigate();
  const exhibit = held.document;
  const { id } = exhibit;
  const home = `/sites/${siteId}/design/exhibits`;
  const read = async () => {
    now.current = await readPart<Exhibit>(siteId, id);
    setHeld(now.current);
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
    change: (part) => {
      const one = running.current.then(async () => {
        const { document, version } = now.current;
        await savePages(siteId, { exhibits: [part(document)], versions: { [id]: version } });
        await read();
        await refresh();
      });
      running.current = one.catch(() => undefined);
      return one;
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
      <div className={list.top}>
        <h1 className={records.pageTitle}>{exhibit.title}</h1>
        <Link
          className={list.create}
          to={`/sites/${siteId}/design/pages/${exhibit.coverPageId}/builder`}
        >
          {t("exhibit.editor.open_builder")}
        </Link>
      </div>
      <p className={records.lead}>
        {t(work.exhibitOnly ? "exhibit.editor.lead_only" : "exhibit.editor.lead")}
      </p>
      {exhibit.setup === undefined || work.exhibitOnly ? null : (
        <Note tone="blue">
          {t("exhibit.editor.not_done")}{" "}
          <TextLink href={`${home}/${id}/setup/${String(exhibit.setup)}`}>
            {t("exhibit.editor.carry_on")}
          </TextLink>
        </Note>
      )}
      <nav aria-label={t("exhibit.editor.parts")}>
        <ul className={styles.designTabs}>
          {TABS.filter((one) => !work.exhibitOnly || one !== "editors").map((one) => (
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
          <div className={sides.sides}>
            <Words key={loaded} work={work} />
            <div>
              {work.exhibitOnly ? null : <MenuNote siteId={siteId} />}
              <ExhibitTouch key={`touch-${String(loaded)}`} work={work} />
            </div>
          </div>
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
      ) : tab === "editors" ? (
        <ExhibitEditors siteId={siteId} exhibitId={id} />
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
  const { exhibit, change: put, reload } = props.work;
  const [row, setRow] = useState({
    title: exhibit.title,
    summary: exhibit.summary ?? "",
    opensOn: exhibit.opensOn ?? "",
    closesOn: exhibit.closesOn ?? "",
    linkNames: exhibit.linkNames !== false,
  });
  const saves = useSavesItself(
    row,
    (what) => {
      const said = (key: "summary" | "opensOn" | "closesOn") =>
        what[key].trim() === "" ? {} : { [key]: key === "summary" ? what[key] : what[key].trim() };
      return put((now) => ({
        ...without(now, "summary", "opensOn", "closesOn", "linkNames"),
        ...(what.linkNames ? {} : { linkNames: false as const }),
        title: what.title,
        ...said("summary"),
        ...said("opensOn"),
        ...said("closesOn"),
      }));
    },
    row.title.trim() !== "",
  );
  const change = (part: Partial<typeof row>) => {
    setRow((old) => ({ ...old, ...part }));
  };
  const at = (key: string) => reasonsAt(saves.error, ["pages", "exhibits", 0, key]);
  return (
    <section className={records.panel} aria-labelledby="exhibit-words">
      <h2 id="exhibit-words" className={records.sectionTitle}>
        {t("exhibit.overview.words")}
      </h2>
      <SavedLine saves={saves} />
      <TextInput
        label={t("exhibit.overview.name")}
        value={row.title}
        maxLength={MAX_PAGE_TITLE}
        isRequired
        errors={at("title")}
        onChange={(title) => {
          change({ title });
        }}
      />
      <TextInput
        label={t("exhibit.overview.description")}
        help={t("admin.sitedesign.exhibits_tab.plain_text_shown_on_the")}
        multiline
        value={row.summary}
        maxLength={MAX_EXHIBIT_SUMMARY}
        errors={at("summary")}
        onChange={(summary) => {
          change({ summary });
        }}
      />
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
      <h2 className={records.sectionTitle}>{t("exhibit.days.title")}</h2>
      <OnView
        days={{ opensOn: row.opensOn, closesOn: row.closesOn }}
        errors={{ opensOn: at("opensOn"), closesOn: at("closesOn") }}
        onChange={change}
      />
      <SaveProblems error={saves.error} onReload={reload} />
    </section>
  );
}

/**
 * Where a link to it is made, said and not done here (S-2960; John,
 * 2026-12-27: "remove the add to menu part ... leave a note there telling
 * user where to go to do that"): Oculus puts no exhibit in the site's menu.
 */
function MenuNote(props: { readonly siteId: string }) {
  const go = useNavigate();
  return (
    <section className={records.panel} aria-labelledby="exhibit-in-menu">
      <h2 id="exhibit-in-menu" className={records.sectionTitle}>
        {t("exhibit.menu.title")}
      </h2>
      <p>{t("exhibit.menu.how")}</p>
      <div className={settings.row}>
        <Button
          variant="secondary"
          onPress={() => {
            void go(`/sites/${props.siteId}/design/menus`);
          }}
        >
          {t("exhibit.menu.open")}
        </Button>
      </div>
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
