/**
 * Design › Search and sharing (T-088c3, D-169): whether search engines are
 * asked not to list the site, and the one-line description used when its
 * pages are listed or shared (`GET`/`PUT /api/sites/:id/search`).
 *
 * Unlike the rest of Design these are site settings, saved live (D-169):
 * the tab says so. Asking search engines not to list the site hides
 * nothing from anyone with the address; the tab says that too, and points
 * to the site's public access setting for keeping it from the public. The
 * server checks the settings (core's `validateSiteSearchSettings`); its
 * reasons are shown by the field. Every value is plain text.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settingsStyles from "../settings/Settings.module.css";
import { t } from "../i18n";
import { CategoryIcons } from "./CategoryIcons";
import { EmbedSettings, embedLines } from "./EmbedSettings";
import { reasonsAt } from "./links";
import { siteMediaKey } from "./MediaTab";
import type { SiteMedia } from "./types";
import { pictureWords } from "./pictureWords";

/** The longest description (core's `MAX_SITE_DESCRIPTION`). */
export const MAX_SITE_DESCRIPTION = 300;

export type SiteIndexing = "allow" | "ask_not";

export interface SiteSearchSettings {
  readonly indexing: SiteIndexing;
  readonly description: string;
  /** A record type's key to the artifact icon its browse category shows (T-124i). */
  readonly categoryIcons?: Readonly<Record<string, string>>;
  /** Whether a published object's page lists the exhibitions it was in (S-274). */
  readonly exhibitionHistory?: true;
  /** The ID of the site's image used as its icon (S-161); none: the Oculus icon. */
  readonly favicon?: string;
  /** The websites that may show this site's embed pages in a frame (T-167); none: embedding off. */
  readonly embedOrigins?: readonly string[];
}

/** Whether an image can be a site's icon: square, 32 to 512 pixels, at most 256 KB (core's `faviconProblem`; the server checks again). */
export function fitsAsIcon(image: Pick<SiteMedia, "width" | "height" | "size">): boolean {
  return (
    image.width === image.height &&
    image.width >= 32 &&
    image.width <= 512 &&
    image.size <= 256 * 1024
  );
}

function FaviconChoice(props: {
  readonly siteId: string;
  readonly value: string;
  readonly errors: readonly string[];
  readonly onChange: (id: string) => void;
}) {
  const media = useQuery({
    queryKey: siteMediaKey(props.siteId),
    queryFn: async () =>
      (await api<{ media: SiteMedia[] }>(`/api/sites/${encodeURIComponent(props.siteId)}/media`))
        .media,
  });
  const fitting = (media.data ?? []).filter(
    (m) => fitsAsIcon(m) && (m.scan === "clean" || m.scan === "not_scanned"),
  );
  // An icon chosen earlier that no longer fits or exists stays listed, so saving never drops it unseen.
  const options = [
    { id: "", label: t("favicon.none") },
    ...fitting.map((m) => ({
      id: m.id,
      label: `${pictureWords(m)} (${String(m.width)} × ${String(m.height)})`,
    })),
    ...(props.value !== "" && !fitting.some((m) => m.id === props.value)
      ? [{ id: props.value, label: t("favicon.unavailable") }]
      : []),
  ];
  return (
    <Choice
      label={t("favicon.label")}
      help={t("favicon.help")}
      value={props.value}
      options={options}
      errors={props.errors}
      onChange={props.onChange}
    />
  );
}

export interface SiteSearchView {
  readonly settings: SiteSearchSettings;
  /** 0 before they were ever saved (the defaults). */
  readonly version: number;
}

const INDEXING_CHOICES: readonly { id: SiteIndexing; label: string }[] = [
  {
    id: "allow",
    get label() {
      return t("admin.sitedesign.search_tab.let_search_engines_list_this_site");
    },
  },
  {
    id: "ask_not",
    get label() {
      return t("admin.sitedesign.search_tab.ask_search_engines_not_to_list");
    },
  },
];

export function siteSearchKey(siteId: string) {
  return ["site", siteId, "search"] as const;
}

export function SearchTab(props: {
  readonly siteId: string;
  /** The site's name and public address, for the embed code (T-167). */
  readonly siteName?: string;
  readonly publicOrigin?: string | null | undefined;
}) {
  const current = useQuery({
    queryKey: siteSearchKey(props.siteId),
    queryFn: () => api<SiteSearchView>(`/api/sites/${encodeURIComponent(props.siteId)}/search`),
  });
  if (current.data === undefined) {
    return current.error === null ? (
      <p role="status">{t("admin.sitedesign.search_tab.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(current.error)}
      </Note>
    );
  }
  return (
    <SearchForm
      siteId={props.siteId}
      siteName={props.siteName ?? ""}
      publicOrigin={props.publicOrigin}
      start={current.data}
    />
  );
}

function SearchForm(props: {
  readonly siteId: string;
  readonly siteName: string;
  readonly publicOrigin: string | null | undefined;
  readonly start: SiteSearchView;
}) {
  const { siteId } = props;
  const queries = useQueryClient();
  const [version, setVersion] = useState(props.start.version);
  const [indexing, setIndexing] = useState<SiteIndexing>(props.start.settings.indexing);
  const [description, setDescription] = useState(props.start.settings.description);
  const [categoryIcons, setCategoryIcons] = useState<Readonly<Record<string, string>>>(
    props.start.settings.categoryIcons ?? {},
  );
  const [favicon, setFavicon] = useState(props.start.settings.favicon ?? "");
  const [exhibitionHistory, setExhibitionHistory] = useState(
    props.start.settings.exhibitionHistory === true,
  );
  const [embedText, setEmbedText] = useState((props.start.settings.embedOrigins ?? []).join("\n"));
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (body: SiteSearchSettings) =>
      api<SiteSearchView>(`/api/sites/${encodeURIComponent(siteId)}/search`, {
        method: "PUT",
        body,
        ...(version === 0 ? { ifNoneMatch: true } : { ifMatch: version }),
      }),
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    const embedOrigins = embedLines(embedText);
    save.mutate(
      {
        indexing,
        description,
        ...(Object.keys(categoryIcons).length === 0 ? {} : { categoryIcons }),
        ...(favicon === "" ? {} : { favicon }),
        ...(exhibitionHistory ? { exhibitionHistory: true as const } : {}),
        ...(embedOrigins.length === 0 ? {} : { embedOrigins }),
      },
      {
        onSuccess: (reply) => {
          queries.setQueryData(siteSearchKey(siteId), reply);
          setVersion(reply.version);
          setIndexing(reply.settings.indexing);
          setDescription(reply.settings.description);
          setCategoryIcons(reply.settings.categoryIcons ?? {});
          setFavicon(reply.settings.favicon ?? "");
          setExhibitionHistory(reply.settings.exhibitionHistory === true);
          setEmbedText((reply.settings.embedOrigins ?? []).join("\n"));
          setSaved(true);
        },
      },
    );
  }

  return (
    <form className={records.panel} aria-labelledby="search-title" onSubmit={submit}>
      <h2 id="search-title" className={records.sectionTitle}>
        {t("admin.sitedesign.search_tab.search_and_sharing")}
      </h2>
      <p className={records.meta}>{t("admin.sitedesign.search_tab.these_take_effect_as_soon")}</p>
      <Choice
        label={t("admin.sitedesign.search_tab.search_engines")}
        value={indexing}
        options={INDEXING_CHOICES}
        errors={reasonsAt(save.error, ["indexing"])}
        onChange={(value) => {
          setSaved(false);
          setIndexing(value === "ask_not" ? "ask_not" : "allow");
        }}
      />
      {indexing === "ask_not" ? (
        <Note tone="blue">{t("admin.sitedesign.search_tab.this_asks_search_engines_not")}</Note>
      ) : null}
      <TextInput
        label={t("admin.sitedesign.search_tab.description")}
        help={t("admin.sitedesign.search_tab.one_line_about_the_site")}
        value={description}
        maxLength={MAX_SITE_DESCRIPTION}
        errors={reasonsAt(save.error, ["description"])}
        onChange={(value) => {
          setSaved(false);
          setDescription(value);
        }}
      />
      <FaviconChoice
        siteId={siteId}
        value={favicon}
        errors={reasonsAt(save.error, ["favicon"])}
        onChange={(id) => {
          setSaved(false);
          setFavicon(id);
        }}
      />
      <CategoryIcons
        siteId={siteId}
        value={categoryIcons}
        onChange={(next) => {
          setSaved(false);
          setCategoryIcons(next);
        }}
      />
      <CheckboxField
        isSelected={exhibitionHistory}
        onChange={(value) => {
          setSaved(false);
          setExhibitionHistory(value);
        }}
      >
        <CheckboxButton className={settingsStyles.check}>
          <span className={settingsStyles.box} aria-hidden="true" />
          {t("search.exhibition_history")}
        </CheckboxButton>
      </CheckboxField>
      <p className={records.meta}>{t("search.exhibition_history_help")}</p>
      <EmbedSettings
        siteName={props.siteName}
        publicOrigin={props.publicOrigin}
        value={embedText}
        errors={reasonsAt(save.error, ["embedOrigins"])}
        onChange={(text) => {
          setSaved(false);
          setEmbedText(text);
        }}
      />
      <Problems error={save.error} />
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">{t("admin.sitedesign.search_tab.saved_the_public_site_uses")}</Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending}>
          {t("admin.sitedesign.search_tab.save_search_and_sharing")}
        </Button>
      </div>
    </form>
  );
}
