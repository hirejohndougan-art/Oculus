/**
 * "Languages" in a site's settings (T-139a4b, D-611): which languages the
 * site offers its visitors and which one it shows when neither the
 * visitor's choice nor their browser decides. Only languages Oculus has
 * words for are listed; one whose words still wait for a fluent speaker's
 * review may be ticked, so the site is ready, but visitors aren't offered
 * it until the review. Live when saved, in the audit trail. Its own chunk,
 * loaded with the Site settings screen (S-546).
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { languageName } from "../languageNames";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import styles from "../settings/Settings.module.css";

export interface SiteLanguagesState {
  readonly offered: readonly string[];
  readonly default: string;
  readonly version: number;
  readonly choices: readonly string[];
  readonly awaitingReview: readonly string[];
}

export function siteLanguagesKey(siteId: string) {
  return ["site", siteId, "languages"] as const;
}

export function useSiteLanguages(siteId: string | undefined) {
  return useQuery({
    queryKey: siteLanguagesKey(siteId ?? ""),
    queryFn: () =>
      api<SiteLanguagesState>(`/api/sites/${encodeURIComponent(siteId ?? "")}/languages`),
    enabled: siteId !== undefined && siteId !== "",
  });
}

export function SiteLanguagesSection(props: { readonly siteId: string }) {
  const state = useSiteLanguages(props.siteId);
  if (state.data === undefined) {
    return state.error === null ? null : (
      <Note tone="amber" alert>
        {problemText(state.error)}
      </Note>
    );
  }
  return <SiteLanguagesForm siteId={props.siteId} current={state.data} />;
}

function SiteLanguagesForm(props: {
  readonly siteId: string;
  readonly current: SiteLanguagesState;
}) {
  const { siteId, current } = props;
  const queries = useQueryClient();
  // Only what is changed here: the rest is as it was read last, so another's change is kept.
  const [picked, setPicked] = useState<Readonly<Record<string, boolean>>>({});
  const [chosenHere, setChosen] = useState<string>();
  const chosen = chosenHere ?? current.default;
  const [saved, setSaved] = useState(false);
  // Listed in the order Oculus gives them, the ticked ones only.
  const ticked = current.choices.filter((l) => picked[l] ?? current.offered.includes(l));
  const fallback = ticked.includes(chosen) ? chosen : (ticked[0] ?? "");
  const unchanged =
    fallback === current.default &&
    ticked.length === current.offered.length &&
    ticked.every((l) => current.offered.includes(l));
  const save = useMutation({
    mutationFn: (value: { offered: readonly string[]; default: string }) =>
      api<SiteLanguagesState>(`/api/sites/${encodeURIComponent(siteId)}/languages`, {
        method: "PUT",
        body: value,
        ...(current.version === 0 ? { ifNoneMatch: true } : { ifMatch: current.version }),
      }),
    onSuccess: (reply) => {
      queries.setQueryData(siteLanguagesKey(siteId), reply);
      // Something changed meanwhile stays, and waits for the next save.
      setPicked((old) => (old === picked ? {} : old));
      setChosen((old) => (old === chosenHere ? undefined : old));
      setSaved(true);
    },
  });

  function toggle(language: string, on: boolean) {
    setSaved(false);
    setPicked({ ...picked, [language]: on });
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    save.mutate({ offered: ticked, default: fallback });
  }

  return (
    <form className={records.panel} onSubmit={submit} aria-labelledby="site-languages-title">
      <h2 id="site-languages-title" className={records.sectionTitle}>
        {t("admin.sitesettings.languages.title")}
      </h2>
      <p className={records.meta}>{t("admin.sitesettings.languages.help")}</p>
      <fieldset className={records.fieldset}>
        <legend>{t("admin.sitesettings.languages.offered")}</legend>
        {current.choices.map((language) => {
          const draft = current.awaitingReview.includes(language);
          const help = `site-language-${language}-help`;
          return (
            <label key={language} className={styles.check}>
              <input
                type="checkbox"
                name="offered"
                value={language}
                checked={ticked.includes(language)}
                {...(draft ? { "aria-describedby": help } : {})}
                onChange={(event) => {
                  toggle(language, event.currentTarget.checked);
                }}
              />
              <span>
                {languageName(language)}
                {draft ? (
                  <span id={help} className={records.meta}>
                    {" "}
                    {t("admin.sitesettings.languages.awaiting_review")}
                  </span>
                ) : null}
              </span>
            </label>
          );
        })}
      </fieldset>
      <label className={records.meta}>
        {t("admin.sitesettings.languages.default")}{" "}
        <select
          name="default"
          value={fallback}
          disabled={ticked.length === 0}
          onChange={(event) => {
            setSaved(false);
            setChosen(event.currentTarget.value);
          }}
        >
          {ticked.map((language) => (
            <option key={language} value={language}>
              {languageName(language)}
            </option>
          ))}
        </select>
      </label>
      {ticked.length === 0 ? (
        <Note tone="amber">{t("admin.sitesettings.languages.tick_one")}</Note>
      ) : null}
      <Problems error={save.error} />
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">
            {t("admin.sitesettings.site_settings.saved_visitors_see_the_change")}
          </Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button
          type="submit"
          variant="primary"
          isDisabled={save.isPending || ticked.length === 0 || unchanged}
        >
          {t("admin.sitesettings.languages.save")}
        </Button>
      </div>
    </form>
  );
}
