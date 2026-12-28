/**
 * Making an exhibit (T-088i2, T-207d), on a page of its own reached by
 * "Create exhibit" (S-2940): its main page at `/exhibits/<its name>`, a first
 * page under it, and a menu that leads to both; or with a page the site has
 * as its main page. The server checks everything (core's `validateSitePages`).
 */
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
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
import { Button, TextLink } from "../components/ui";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import { slugOf, type Exhibit } from "./exhibits";
import { namedParts, usePagesSummary, useSavePages } from "./pageLists";
import { PartPicker, type FreshPart } from "./PartPicker";
import { MAX_PAGE_TITLE, type SitePage } from "./types";

export function NewExhibitPage() {
  const { siteId = "" } = useParams();
  const summary = usePagesSummary(siteId);
  return (
    <>
      <p>
        <TextLink href={`/sites/${siteId}/design/exhibits`}>{t("exhibit.editor.all")}</TextLink>
      </p>
      <NewExhibit siteId={siteId} hasPages={(summary.data?.pages ?? 0) > 0} />
    </>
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
      <h1 id="exhibits-new" className={records.pageTitle}>
        {t("exhibits.new")}
      </h1>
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
