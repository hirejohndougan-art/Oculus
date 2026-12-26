/**
 * Design › Exhibits (T-088i2, D-175; T-207d): the site's exhibits, listed a
 * screenful at a time and searched on the server (T-208c, D-1032): name,
 * pages, dates and how visitors see each. One is opened in a workspace of
 * its own (ExhibitEditor.tsx), where everything that is only its own is.
 *
 * A new one is made here: its main page at `/exhibits/<its name>`, a first
 * page under it, and a menu that leads to both; or with a page the site has
 * as its main page. Taking one off asks whether its pages go too. Both are the draft's,
 * and each exhibit is published by itself (T-207b). The server checks
 * everything (core's `validateSitePages`).
 */
import { useState } from "react";
import { useNavigate } from "react-router";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import {
  EXHIBIT_LAYOUTS,
  firstPageTitle,
  isExhibitLayout,
  startingFirstPage,
  startingMainPage,
  startingMenu,
  type ExhibitLayout,
  type StartingWords,
} from "@oculus/core/blueprint";
import { problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";
import { ShowMore } from "./PageList";
import { PartPicker, type FreshPart } from "./PartPicker";
import {
  namedParts,
  readPart,
  usePagesSummary,
  usePartList,
  useSavePages,
  useSettled,
  type ListedPart,
} from "./pageLists";
import { useCopies } from "./copies";
import { ExhibitBar } from "./ExhibitBar";
import { slugOf, type Exhibit } from "./exhibits";
import { MAX_PAGE_TITLE, type SitePage } from "./types";
import { t } from "../i18n";

/** How visitors see one: as it is here, as it was before what is saved here, or not at all. */
const stateOf = (p: ListedPart): "live" | "changed" | "new" =>
  !p.live ? "new" : p.unpublished === true ? "changed" : "live";

const daysOf = ({ opensOn, closesOn }: ListedPart): string =>
  opensOn === undefined && closesOn === undefined
    ? t("admin.sitedesign.exhibits_tab.no_days_set")
    : t("admin.sitedesign.exhibits_tab.what_to_what2", {
        what: opensOn ?? "…",
        what2: closesOn ?? "…",
      });

export function ExhibitsTab(props: { readonly siteId: string }) {
  const { siteId } = props;
  const [find, setFind] = useState("");
  const settled = useSettled(find.trim());
  const summary = usePagesSummary(siteId);
  const list = usePartList(siteId, {
    kind: "exhibit",
    ...(settled === "" ? {} : { find: settled }),
  });
  /** Those the draft takes off that visitors still see: each comes off once it is published (T-207b). */
  const leaving = usePartList(siteId, { kind: "exhibit", state: "changed" }).parts.filter(
    (p) => p.removed,
  );
  const [removing, setRemoving] = useState<ListedPart>();
  const go = useNavigate();
  // A copied exhibit opens, as a new one does (T-207n).
  const copies = useCopies(siteId, "exhibits", (copy) =>
    go(`/sites/${siteId}/design/exhibits/${copy.id}/overview`),
  );

  if (summary.data === undefined || !list.loaded) {
    const error = summary.error ?? list.error;
    return error === null ? (
      <p role="status">{t("admin.sitedesign.exhibits_tab.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(error)}
      </Note>
    );
  }

  return (
    <>
      <section className={records.panel} aria-labelledby="exhibits-title">
        <h2 id="exhibits-title" className={records.sectionTitle}>
          {t("admin.sitedesign.exhibits_tab.exhibits")}
        </h2>
        <p className={records.meta}>
          {t("admin.sitedesign.exhibits_tab.an_exhibit_tells_a_story")}
        </p>
        {summary.data.exhibits === 0 && find === "" ? null : (
          <TextInput
            label={t("exhibits.find")}
            help={t("exhibits.find_hint")}
            value={find}
            onChange={setFind}
          />
        )}
        {list.parts.length === 0 ? (
          <p role="status" className={records.meta}>
            {find === ""
              ? t("admin.sitedesign.exhibits_tab.this_site_has_no_exhibits")
              : t("exhibits.none_found")}
          </p>
        ) : (
          <div className={records.tableWrap}>
            <table className={records.table}>
              <caption>{t("admin.sitedesign.exhibits_tab.the_site_s_exhibits")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("admin.sitedesign.exhibits_tab.exhibit")}</th>
                  <th scope="col">{t("admin.sitedesign.exhibits_tab.pages")}</th>
                  <th scope="col">{t("admin.sitedesign.exhibits_tab.on_view")}</th>
                  <th scope="col">{t("exhibit.state")}</th>
                  <th scope="col">{t("admin.sitedesign.exhibits_tab.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {list.parts.map((e) => (
                  <tr key={e.id}>
                    <td>
                      <TextLink href={`/sites/${siteId}/design/exhibits/${e.id}/overview`}>
                        {e.name}
                      </TextLink>
                    </td>
                    <td>{String(e.pages ?? 0)}</td>
                    <td>
                      {daysOf(e)}
                      {e.past === true ? (
                        <>
                          <br />
                          <span className={records.meta}>{t("exhibits.past")}</span>
                        </>
                      ) : null}
                    </td>
                    <td>
                      <span
                        className={`${records.pill} ${stateOf(e) === "live" ? records.green : records.amber}`}
                      >
                        {t(`exhibit.state.${stateOf(e)}`)}
                      </span>
                    </td>
                    <td>
                      {copies.button(e)}{" "}
                      <Button
                        variant="secondary"
                        onPress={() => {
                          setRemoving(e);
                        }}
                      >
                        {t("admin.sitedesign.exhibits_tab.remove_name", { name: e.name })}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {copies.said}
        <ShowMore list={list} />
        {removing === undefined ? null : (
          <Removing
            key={removing.id}
            siteId={siteId}
            part={removing}
            onDone={() => {
              setRemoving(undefined);
            }}
          />
        )}
        {leaving.length === 0 ? null : (
          <section aria-labelledby="exhibits-leaving">
            <h3 id="exhibits-leaving" className={records.sectionTitle}>
              {t("exhibit.coming_off")}
            </h3>
            {leaving.map((e) => (
              <div key={e.id} role="group" aria-label={e.name}>
                <p>
                  <strong>{e.name}</strong>
                </p>
                <ExhibitBar siteId={siteId} exhibitId={e.id} onGone={() => undefined} />
              </div>
            ))}
          </section>
        )}
      </section>
      <NewExhibit siteId={siteId} hasPages={summary.data.pages > 0} />
    </>
  );
}

/** Asks before an exhibit is taken off, and whether its pages go with it. */
function Removing(props: {
  readonly siteId: string;
  readonly part: ListedPart;
  readonly onDone: () => void;
}) {
  const { siteId, part, onDone } = props;
  const [withPages, setWithPages] = useState(true);
  const [problem, setProblem] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const save = useSavePages(siteId);
  const remove = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const { document, version } = await readPart<Exhibit>(siteId, part.id);
      const ids = withPages ? [document.coverPageId, ...document.pageIds] : [];
      const pages: ListedPart[] = [];
      for (let i = 0; i < ids.length; i += 100)
        pages.push(...(await namedParts(siteId, { ids: ids.slice(i, i + 100) })));
      const here = pages.filter((p) => !p.removed);
      await save.mutateAsync({
        remove: [part.id, ...here.map((p) => p.id)],
        versions: Object.fromEntries([
          [part.id, version] as const,
          ...here.map((p) => [p.id, p.version] as const),
        ]),
      });
      onDone();
    } catch (error) {
      setProblem(error);
      setBusy(false);
    }
  };
  const question = t("exhibits.remove_sure", { name: part.name });
  return (
    <div className={styles.menuRow} role="group" aria-label={question}>
      <p role="status">{question}</p>
      <p className={records.meta}>
        {t(part.live ? "exhibits.remove_live" : "exhibits.remove_draft")}
      </p>
      <CheckboxField isSelected={withPages} onChange={setWithPages}>
        <CheckboxButton className={settings.check}>
          <span className={settings.box} aria-hidden="true" />
          {t("exhibits.remove_pages", { count: part.pages ?? 0 })}
        </CheckboxButton>
      </CheckboxField>
      <div className={settings.row}>
        <Button variant="primary" isDisabled={busy} onPress={() => void remove()}>
          {t("exhibits.remove_yes")}
        </Button>
        <Button variant="secondary" onPress={onDone}>
          {t("exhibits.remove_no")}
        </Button>
      </div>
      <Problems error={problem} />
    </div>
  );
}

/** This address, or with the first number after it that no page has. */
async function freeAddress(siteId: string, wanted: string): Promise<string> {
  const tries = Array.from({ length: 50 }, (_, n) =>
    n === 0 ? wanted : `${wanted}-${String(n + 1)}`,
  );
  const taken = new Set((await namedParts(siteId, { addresses: tries })).map((p) => p.address));
  // With all of them taken the server says so.
  return tries.find((address) => !taken.has(address)) ?? wanted;
}

/** What a new exhibit says until someone writes it, in the person's language. */
const startingWords = (): StartingWords => ({
  firstPage: t("exhibits.first_page"),
  start: t("exhibits.menu_start"),
  introduction: t("exhibits.start.introduction"),
  firstText: t("exhibits.start.first_text"),
  introductionName: t("exhibits.start.introduction_name"),
  listName: t("exhibits.start.list_name"),
  layouts: {
    photo_essay: {
      title: t("exhibits.layout.photo_essay"),
      lead: t("exhibits.start.photo_lead"),
      picture: t("exhibits.start.photo_picture"),
    },
    timeline: {
      title: t("exhibits.layout.timeline"),
      lead: t("exhibits.start.time_lead"),
      date: t("exhibits.start.time_date"),
      event: t("exhibits.start.time_event"),
      text: t("exhibits.start.time_text"),
    },
    map_tour: {
      title: t("exhibits.layout.map_tour"),
      lead: t("exhibits.start.map_lead"),
      map: t("exhibits.start.map_title"),
      stop: t("exhibits.start.map_stop"),
      text: t("exhibits.start.map_text"),
    },
    one_object: {
      title: t("exhibits.start.object_title"),
      lead: t("exhibits.start.object_lead"),
      facts: t("exhibits.start.object_facts"),
      columns: [t("exhibits.start.object_what"), t("exhibits.start.object_this")],
      rows: [
        [t("exhibits.start.object_made_in"), t("exhibits.start.object_years")],
        [t("exhibits.start.object_made_by"), t("exhibits.start.object_maker")],
        [t("exhibits.start.object_made_of"), t("exhibits.start.object_materials")],
        [t("exhibits.start.object_size"), t("exhibits.start.object_sizes")],
      ],
      closer: t("exhibits.start.object_closer"),
      detail: t("exhibits.start.object_detail"),
      meaning: t("exhibits.start.object_meaning"),
      story: t("exhibits.start.object_story"),
    },
  },
});

/** Makes an exhibit, and opens it. */
function NewExhibit(props: { readonly siteId: string; readonly hasPages: boolean }) {
  const { siteId } = props;
  const [title, setTitle] = useState("");
  const [from, setFrom] = useState<FreshPart>();
  const [layout, setLayout] = useState<ExhibitLayout>("plain");
  const [problem, setProblem] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const save = useSavePages(siteId);
  const go = useNavigate();
  const make = async () => {
    setBusy(true);
    setProblem(null);
    const words = title.trim();
    const id = crypto.randomUUID();
    try {
      const pages: SitePage[] = [];
      const said = startingWords();
      const address =
        from?.address ?? (await freeAddress(siteId, `/exhibits/${slugOf(words) || "exhibit"}`));
      const coverPageId = from?.id ?? crypto.randomUUID();
      if (from === undefined) {
        pages.push(startingMainPage({ id: coverPageId, title: words, address }, said) as SitePage);
      }
      // An exhibit leads through at least one page besides its main one.
      const under = `${address}/${slugOf(firstPageTitle(said, layout))}`;
      const first = {
        id: crypto.randomUUID(),
        address: from === undefined ? under : await freeAddress(siteId, under),
      };
      pages.push(startingFirstPage(first, said, layout) as SitePage);
      const exhibit: Exhibit = {
        id,
        title: words,
        coverPageId,
        pageIds: [first.id],
        menu: startingMenu(coverPageId, first.id, said, layout),
      };
      await save.mutateAsync({
        pages,
        // Its header starts as the site's, with its own menu and the link back (D-1052).
        exhibits: [{ ...exhibit, header: "site" } as { readonly id: string }],
        versions: Object.fromEntries([id, ...pages.map((p) => p.id)].map((one) => [one, 0])),
      });
      await go(`/sites/${siteId}/design/exhibits/${id}/overview`);
    } catch (error) {
      setProblem(error);
      setBusy(false);
    }
  };
  return (
    <form
      className={records.panel}
      aria-labelledby="exhibits-new"
      onSubmit={(event) => {
        event.preventDefault();
        void make();
      }}
    >
      <h2 id="exhibits-new" className={records.sectionTitle}>
        {t("exhibits.new")}
      </h2>
      <p className={records.meta}>{t("exhibits.new_help")}</p>
      <TextInput
        label={t("exhibits.new_title")}
        value={title}
        maxLength={MAX_PAGE_TITLE}
        isRequired
        onChange={setTitle}
      />
      <Choice
        label={t("exhibits.layout")}
        help={t(`exhibits.layout.${layout}_help`)}
        value={layout}
        options={EXHIBIT_LAYOUTS.map((id) => ({ id, label: t(`exhibits.layout.${id}`) }))}
        onChange={(id) => {
          if (isExhibitLayout(id)) setLayout(id);
        }}
      />
      {props.hasPages ? (
        <PartPicker
          siteId={siteId}
          kind="page"
          label={t("exhibits.new_from")}
          help={t("exhibits.new_from_help")}
          value={from?.id ?? ""}
          onChange={(_id, part) => {
            setFrom(part);
          }}
        />
      ) : null}
      <Problems error={problem} />
      <div className={settings.row}>
        <Button type="submit" variant="primary" isDisabled={busy || title.trim() === ""}>
          {t("exhibits.make")}
        </Button>
      </div>
    </form>
  );
}
