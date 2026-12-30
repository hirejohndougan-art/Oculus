/**
 * An exhibit's own header and menus (T-207d, D-1052), on its workspace: the
 * same screens as the site's (HeaderElements, HeaderSettings and
 * MenusForm), kept with the exhibit. One made before exhibits had these is
 * shown with the site's until it is given its own here. The footer is the
 * main site's.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import type { BlueprintPage } from "@oculus/core/blueprint";
import { problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import { useSaved } from "./saved";
import { Saving, type ExhibitWork } from "./exhibitWork";
import HeaderElements from "./HeaderElements";
import HeaderSettings from "./HeaderSettings";
import { without } from "./exhibits";
import { reasonsAt } from "./links";
import { useExhibit } from "./ExhibitBar";
import { MenusForm, menuColorsOf } from "./MenusTab";
import { usePagesSummary, type PagesSummary } from "./pageLists";
import { SaveProblems } from "./SaveProblems";
import styles from "./SiteDesign.module.css";
import { headerSettingsOf } from "./types";

const placeOf = (work: ExhibitWork) => `/sites/${work.siteId}/design/exhibits/${work.exhibit.id}`;

/** An exhibit shown with the site's header and menus, and the way to give it its own. */
export function GiveItsOwn(props: {
  readonly work: ExhibitWork;
  readonly title: string;
  readonly help?: string;
}) {
  const { exhibit, exhibitOnly, save, reload } = props.work;
  const sending = useMutation({ mutationFn: () => save({ ...exhibit, header: "site" }) });
  return (
    <section className={records.panel} aria-labelledby="exhibit-own">
      <h2 id="exhibit-own" className={records.sectionTitle}>
        {props.title}
      </h2>
      <p>{props.help ?? t(exhibitOnly ? "exhibit.header.sites_only" : "exhibit.header.sites")}</p>
      <SaveProblems error={sending.error} onReload={reload} />
      {exhibitOnly ? null : (
        <div className={settings.row}>
          <Button
            variant="primary"
            isDisabled={sending.isPending}
            onPress={() => {
              sending.mutate();
            }}
          >
            {t("exhibit.header.give")}
          </Button>
        </div>
      )}
    </section>
  );
}

export function ExhibitHeaderTab(props: { readonly work: ExhibitWork }) {
  const { work } = props;
  return (
    <>
      {work.exhibit.header === undefined ? (
        <GiveItsOwn work={work} title={t("exhibit.tab.header")} />
      ) : (
        <HeaderForm work={work} header={work.exhibit.header} />
      )}
      <section className={records.panel} aria-labelledby="exhibit-footer">
        <h2 id="exhibit-footer" className={records.sectionTitle}>
          {t("exhibit.footer.title")}
        </h2>
        <p>
          {t("exhibit.footer.help")}{" "}
          {work.exhibitOnly ? null : (
            <TextLink href={`/sites/${work.siteId}/design/headers-footers`}>
              {t("exhibit.footer.open")}
            </TextLink>
          )}
        </p>
      </section>
    </>
  );
}

function HeaderForm(props: {
  readonly work: ExhibitWork;
  readonly header: NonNullable<ExhibitWork["exhibit"]["header"]>;
}) {
  const { work, header } = props;
  const { siteId, exhibit, save, reload } = work;
  const [page, setPage] = useState<BlueprintPage>();
  const [look, setLook] = useState(() => headerSettingsOf(header));
  const { saved, changed, sent, done } = useSaved();
  const sending = useMutation({
    mutationFn: () =>
      save({
        ...exhibit,
        header: {
          ...(page === undefined
            ? without(header, "picture", "homePicture", "sticky")
            : { blocks: [], blueprint: page }),
          ...look,
        },
      }),
    onSuccess: () => {
      done();
    },
  });
  const why = reasonsAt(sending.error, ["pages", "exhibits", 0, "header"]);
  return (
    <form
      className={records.panel}
      aria-labelledby="exhibit-header"
      onSubmit={(event: SubmitEvent) => {
        event.preventDefault();
        sent();
        sending.mutate();
      }}
    >
      <h2 id="exhibit-header" className={records.sectionTitle}>
        {t("exhibit.tab.header")}
      </h2>
      <p className={records.meta}>{t("exhibit.header.help")}</p>
      <p>
        <TextLink href={`${placeOf(work)}/header/builder`}>{t("builder.hf.open_header")}</TextLink>
      </p>
      <HeaderSettings
        siteId={siteId}
        value={look}
        of="exhibit"
        pictures={!work.exhibitOnly}
        onChange={(next) => {
          changed();
          setLook(next);
        }}
      />
      <fieldset className={styles.menu}>
        <legend className={records.sectionTitle}>{t("admin.sitedesign.header.elements")}</legend>
        <HeaderElements
          siteId={siteId}
          start={header}
          exhibit={{ menus: exhibit.more ?? [] }}
          onChange={(next) => {
            changed();
            setPage(next);
          }}
        />
      </fieldset>
      {why.length === 0 ? null : <Note tone="amber">{why.join(" ")}</Note>}
      <Saving
        error={sending.error}
        saved={saved}
        busy={sending.isPending}
        reload={reload}
        words={t("exhibit.header.save")}
      />
    </form>
  );
}

const NO_PAGES: PagesSummary = {
  version: 0,
  pages: 0,
  older: 0,
  globals: 0,
  exhibits: 0,
  places: { site: 0, drafts: 0, past: 0, trash: 0 },
  hidden: [],
  standard: [],
};

export function ExhibitMenusTab(props: { readonly work: ExhibitWork }) {
  const { work } = props;
  const { siteId, exhibit, change, reload } = work;
  const summary = usePagesSummary(siteId, { enabled: !work.exhibitOnly });
  // The site's own pages are nothing they are told of (T-207f).
  const pages = work.exhibitOnly ? { data: NO_PAGES, error: null } : summary;
  const siteLook = useExhibit(siteId, exhibit.id).data?.siteLook;
  if (exhibit.header === undefined)
    return <GiveItsOwn work={work} title={t("exhibit.tab.menus")} />;
  if (pages.data === undefined) {
    return pages.error === null ? (
      <p role="status">{t("common.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(pages.error)}
      </Note>
    );
  }
  const at = ["pages", "exhibits", 0];
  return (
    <MenusForm
      siteId={siteId}
      owner={{
        usual: ["main"],
        at: { main: [...at, "menu"], footer: at, more: [...at, "more"] },
        title: t("exhibit.tab.menus"),
        help: t("exhibit.menus.help"),
        mainHelp: t("exhibit.menus.main_help"),
        header: `${placeOf(work)}/header`,
        exhibitId: exhibit.id,
        ownOnly: work.exhibitOnly,
        saved: t("exhibit.saved"),
      }}
      start={{
        main: exhibit.menu ?? [],
        footer: [],
        ...(exhibit.more === undefined ? {} : { more: exhibit.more }),
      }}
      pages={pages.data}
      colors={menuColorsOf(
        siteLook === undefined ? undefined : { ...siteLook.colors, ...exhibit.look?.colors },
      )}
      problems={(error) => <SaveProblems error={error} onReload={reload} />}
      save={({ main, more }) =>
        // On the exhibit as it is by then: one save may still be on its way as the next is sent.
        change((now) => ({
          ...without(now, "more"),
          menu: main,
          ...(more === undefined ? {} : { more }),
        }))
      }
    />
  );
}
