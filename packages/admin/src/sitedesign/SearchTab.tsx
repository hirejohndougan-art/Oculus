/**
 * Design › Google (T-088c3, D-169; S-2860): the site in a sentence or two
 * and the picture its links are shared with, each beside how that looks on
 * Google and on Facebook; whether search engines are asked not to list the
 * site; showing the archive on another website; and the small pictures the
 * site is known by (`GET`/`PUT /api/sites/:id/search`).
 *
 * Unlike the rest of Design these are site settings, saved live (D-169):
 * the tab says so. Asking search engines not to list the site hides
 * nothing from anyone with the address; the tab says that too, and points
 * to the site's public access setting for keeping it from the public. The
 * server checks the settings (core's `validateSiteSearchSettings`); its
 * reasons are shown by the field. Every value is plain text.
 */
import { useId, useState, type ReactNode, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import settingsStyles from "../settings/Settings.module.css";
import { t } from "../i18n";
import { AskBeforeLeaving } from "./AskBeforeLeaving";
import { SaveProblems } from "./SaveProblems";
import { useSaved } from "./saved";
import { CategoryIcons } from "./CategoryIcons";
import { EmbedSettings, embedLines } from "./EmbedSettings";
import { publicHomeAddress } from "../frame/ViewPublicSite";
import { reasonsAt } from "./links";
import styles from "./Links.module.css";
import { siteMediaKey } from "./MediaTab";
import { mediaAddress, PictureChoice } from "./PictureChoice";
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
  /** The ID of the site's picture a page with none of its own is shared with (S-2860). */
  readonly shareImage?: string;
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

export function siteSearchKey(siteId: string) {
  return ["site", siteId, "search"] as const;
}

export function SearchTab(props: {
  readonly siteId: string;
  /** The site's name and public address, for the embed code (T-167). */
  readonly siteName?: string;
  readonly publicOrigin?: string | null | undefined;
}) {
  /** Counts the times someone else's version was loaded: the form starts from it. */
  const [read, setRead] = useState(0);
  const current = useQuery({
    queryKey: siteSearchKey(props.siteId),
    queryFn: () => api<SiteSearchView>(`/api/sites/${encodeURIComponent(props.siteId)}/search`),
  });
  // The form keeps what it starts with, so it starts from what is there now, not from an earlier visit.
  if (current.data === undefined || (current.isFetching && !current.isFetchedAfterMount)) {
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
      key={`${props.siteId}/${String(read)}`}
      siteId={props.siteId}
      siteName={props.siteName ?? ""}
      publicOrigin={props.publicOrigin}
      start={current.data}
      reload={async () => {
        await current.refetch({ throwOnError: true });
        setRead((n) => n + 1);
      }}
    />
  );
}

/** The settings as one text, the same whatever order they were chosen in. */
const inOrder = (s: SiteSearchSettings): string =>
  JSON.stringify([
    s.indexing,
    s.description,
    Object.entries(s.categoryIcons ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)),
    s.favicon ?? "",
    s.exhibitionHistory === true,
    s.embedOrigins ?? [],
    s.shareImage ?? "",
  ]);

function SearchForm(props: {
  readonly siteId: string;
  readonly siteName: string;
  readonly publicOrigin: string | null | undefined;
  readonly start: SiteSearchView;
  readonly reload: () => Promise<void>;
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
  const [shareImage, setShareImage] = useState(props.start.settings.shareImage);
  const [choosing, setChoosing] = useState(false);
  /** What the server has: the rest of the form is asked about before it is left (S-1947). */
  const [stored, setStored] = useState(props.start.settings);
  const { saved, changed, sent, done } = useSaved();
  const listing = useId();
  const save = useMutation({
    mutationFn: (body: SiteSearchSettings) =>
      api<SiteSearchView>(`/api/sites/${encodeURIComponent(siteId)}/search`, {
        method: "PUT",
        body,
        ...(version === 0 ? { ifNoneMatch: true } : { ifMatch: version }),
      }),
  });

  const embedOrigins = embedLines(embedText);
  const typed: SiteSearchSettings = {
    indexing,
    description,
    ...(Object.keys(categoryIcons).length === 0 ? {} : { categoryIcons }),
    ...(favicon === "" ? {} : { favicon }),
    ...(exhibitionHistory ? { exhibitionHistory: true as const } : {}),
    ...(embedOrigins.length === 0 ? {} : { embedOrigins }),
    ...(shareImage === undefined ? {} : { shareImage }),
  };

  function submit(event: SubmitEvent) {
    event.preventDefault();
    sent();
    save.mutate(typed, {
      onSuccess: (reply) => {
        queries.setQueryData(siteSearchKey(siteId), reply);
        setVersion(reply.version);
        setStored(reply.settings);
        // As the server keeps it, unless something was typed meanwhile.
        if (!done()) return;
        setIndexing(reply.settings.indexing);
        setDescription(reply.settings.description);
        setCategoryIcons(reply.settings.categoryIcons ?? {});
        setFavicon(reply.settings.favicon ?? "");
        setExhibitionHistory(reply.settings.exhibitionHistory === true);
        setEmbedText((reply.settings.embedOrigins ?? []).join("\n"));
        setShareImage(reply.settings.shareImage);
        setChoosing(false);
      },
    });
  }

  const home = publicHomeAddress(props.publicOrigin);
  const picture = shareImage === undefined ? undefined : mediaAddress(siteId, shareImage);
  const on = indexing === "allow";
  // The server names what is wrong as part of the settings.
  const at = (field: string) => reasonsAt(save.error, ["settings", field]);
  const smallErrors = at("favicon");
  const embedErrors = at("embedOrigins");
  return (
    <form className={styles.stack} aria-label={t("design.tab.google")} onSubmit={submit}>
      <AskBeforeLeaving unsaved={inOrder(typed) !== inOrder(stored)} />
      <p className={records.meta}>{t("admin.sitedesign.search_tab.these_take_effect_as_soon")}</p>
      <div className={styles.pairs}>
        <section className={records.panel} aria-label={t("google.words")}>
          <TextInput
            label={t("google.words")}
            help={t("google.words_help")}
            value={description}
            multiline
            maxLength={MAX_SITE_DESCRIPTION}
            errors={at("description")}
            onChange={(value) => {
              changed();
              // Shown as one line wherever it is used.
              setDescription(value.replace(/\s*\n\s*/g, " "));
            }}
          />
        </section>
        <section className={records.panel} aria-labelledby="google-result">
          <h2 id="google-result" className={records.sectionTitle}>
            {t("google.on_google")}
          </h2>
          {on ? (
            <div className={`${styles.shown} ${styles.result}`}>
              <p className={records.meta}>
                {home === undefined ? t("google.no_address") : new URL(home).host}
              </p>
              <p className={styles.name}>{props.siteName}</p>
              <p>{description}</p>
            </div>
          ) : (
            <p>{t("google.not_listed")}</p>
          )}
        </section>
        <section className={records.panel} aria-labelledby="google-picture">
          <h2 id="google-picture" className={records.sectionTitle}>
            {t("google.picture")}
          </h2>
          <p className={records.meta}>{t("google.picture_help")}</p>
          {picture === undefined ? (
            <p>{t("google.no_picture")}</p>
          ) : (
            <img className={styles.picture} src={picture} alt="" />
          )}
          <div className={records.actions}>
            <Button
              variant="secondary"
              expanded={choosing}
              onPress={() => {
                setChoosing(!choosing);
              }}
            >
              {t(picture === undefined ? "google.choose" : "google.choose_another")}
            </Button>
          </div>
          {choosing ? (
            <PictureChoice
              siteId={siteId}
              label={t("google.picture")}
              value={shareImage}
              errors={at("shareImage")}
              onChange={(id) => {
                changed();
                setShareImage(id);
              }}
            />
          ) : null}
        </section>
        <section className={records.panel} aria-labelledby="google-facebook">
          <h2 id="google-facebook" className={records.sectionTitle}>
            {t("google.on_facebook")}
          </h2>
          <div className={styles.shown}>
            {picture === undefined ? null : <img className={styles.picture} src={picture} alt="" />}
            <div className={styles.shared}>
              <strong>{props.siteName}</strong>
              <p>{description}</p>
            </div>
          </div>
        </section>
      </div>
      <section className={records.panel} aria-labelledby={listing}>
        <div className={styles.head}>
          <div>
            <h2 id={listing} className={records.sectionTitle}>
              {t("google.list")}
            </h2>
            <p>{t("google.list_help")}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={on}
            id={`${listing}-switch`}
            aria-labelledby={`${listing} ${listing}-switch`}
            className={styles.switch}
            onClick={() => {
              changed();
              setIndexing(on ? "ask_not" : "allow");
            }}
          >
            {t(on ? "google.on" : "google.off")}
          </button>
        </div>
        {on ? null : (
          <Note tone="blue">{t("admin.sitedesign.search_tab.this_asks_search_engines_not")}</Note>
        )}
        {at("indexing").map((line) => (
          <Note key={line} tone="amber">
            {line}
          </Note>
        ))}
      </section>
      <Opened
        title={t("google.elsewhere")}
        help={t("google.elsewhere_help")}
        button={t("google.set_up")}
        wrong={embedErrors.length > 0}
      >
        <EmbedSettings
          siteName={props.siteName}
          publicOrigin={props.publicOrigin}
          value={embedText}
          errors={embedErrors}
          onChange={(text) => {
            changed();
            setEmbedText(text);
          }}
        />
      </Opened>
      <Opened
        title={t("google.small")}
        help={t("google.small_help")}
        button={t("google.small_open")}
        wrong={smallErrors.length > 0}
      >
        <FaviconChoice
          siteId={siteId}
          value={favicon}
          errors={smallErrors}
          onChange={(id) => {
            changed();
            setFavicon(id);
          }}
        />
        <CategoryIcons
          siteId={siteId}
          value={categoryIcons}
          onChange={(next) => {
            changed();
            setCategoryIcons(next);
          }}
        />
        <CheckboxField
          isSelected={exhibitionHistory}
          onChange={(value) => {
            changed();
            setExhibitionHistory(value);
          }}
        >
          <CheckboxButton className={settingsStyles.check}>
            <span className={settingsStyles.box} aria-hidden="true" />
            {t("search.exhibition_history")}
          </CheckboxButton>
        </CheckboxField>
        <p className={records.meta}>{t("search.exhibition_history_help")}</p>
      </Opened>
      <SaveProblems error={save.error} onReload={props.reload} />
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">{t("admin.sitedesign.search_tab.saved_the_public_site_uses")}</Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending}>
          {t("google.save")}
        </Button>
      </div>
    </form>
  );
}

/** Settings few change, behind a button; open by themselves when the server refused one. */
function Opened(props: {
  readonly title: string;
  readonly help: string;
  readonly button: string;
  readonly wrong: boolean;
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const title = useId();
  const shown = open || props.wrong;
  return (
    <section className={records.panel} aria-labelledby={title}>
      <div className={styles.head}>
        <div>
          <h2 id={title} className={records.sectionTitle}>
            {props.title}
          </h2>
          <p>{props.help}</p>
        </div>
        <Button
          variant="secondary"
          expanded={shown}
          onPress={() => {
            setOpen(!shown);
          }}
        >
          {props.button}
        </Button>
      </div>
      {shown ? props.children : null}
    </section>
  );
}
