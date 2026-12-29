/**
 * Site settings › Rights choices (T-112, D-223): which rights statements and
 * licenses this site's editors are offered in the record editor. A box per
 * choice, ticked when offered, with what it means; at least one stays
 * offered. Live when saved and in the audit trail. Hiding one changes no
 * record: a record that has it keeps it, and its editor still shows it.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import records from "../records/Records.module.css";
import { RIGHTS_CHOICES } from "../records/rightsChoices";
import {
  OfficialLink,
  rightsChoicesKey,
  useRightsChoices,
  type RightsChoicesState,
} from "../records/RightsGuide";
import guide from "../records/RightsGuide.module.css";
import { Problems } from "../settings/Settings";
import styles from "../settings/Settings.module.css";
import { t } from "../i18n";

export function RightsChoicesSection(props: { readonly siteId: string }) {
  const state = useRightsChoices(props.siteId);
  if (state.data === undefined) {
    return state.error === null ? null : (
      <Note tone="amber" alert>
        {problemText(state.error)}
      </Note>
    );
  }
  return <RightsChoicesForm siteId={props.siteId} current={state.data} />;
}

function RightsChoicesForm(props: {
  readonly siteId: string;
  readonly current: RightsChoicesState;
}) {
  const { siteId, current } = props;
  const queries = useQueryClient();
  // What the ticks started from: a save names its version, never one read since.
  const [start, setStart] = useState(current);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set(current.hidden));
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (list: readonly string[]) =>
      api<RightsChoicesState>(`/api/sites/${encodeURIComponent(siteId)}/rights-choices`, {
        method: "PUT",
        body: { hidden: list },
        ...(start.version === 0 ? { ifNoneMatch: true } : { ifMatch: start.version }),
      }),
    onSuccess: (reply) => {
      queries.setQueryData(rightsChoicesKey(siteId), reply);
      setStart(reply);
      setHidden(new Set(reply.hidden));
      setSaved(true);
    },
  });
  const list = RIGHTS_CHOICES()
    .filter((c) => hidden.has(c.uri))
    .map((c) => c.uri);
  const unchanged =
    list.length === start.hidden.length && list.every((u) => start.hidden.includes(u));
  if (unchanged && current.version > start.version) {
    // Someone else's newer choice, with nothing ticked here yet: show it.
    setStart(current);
    setHidden(new Set(current.hidden));
  }
  const noneOffered = list.length >= RIGHTS_CHOICES().length;

  function toggle(uri: string, offered: boolean) {
    const next = new Set(hidden);
    if (offered) next.delete(uri);
    else next.add(uri);
    setHidden(next);
    setSaved(false);
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    if (noneOffered) return;
    save.mutate(list);
  }

  const groups = [
    "RightsStatements.org",
    t("admin.sitesettings.rights_choices_section.creative_commons"),
  ] as const;
  return (
    <form className={records.panel} onSubmit={submit} aria-labelledby="rights-choices-title">
      <h2 id="rights-choices-title" className={records.sectionTitle}>
        {t("admin.sitesettings.rights_choices_section.rights_choices")}
      </h2>
      <p className={records.meta}>
        {t("admin.sitesettings.rights_choices_section.the_rights_statements_and_licenses")}
      </p>
      {groups.map((group) => (
        <fieldset key={group} className={records.fieldset}>
          <legend className={records.legend}>{group}</legend>
          {RIGHTS_CHOICES()
            .filter((c) => c.group === group)
            .map((c) => (
              <label key={c.uri} className={styles.check}>
                <input
                  type="checkbox"
                  checked={!hidden.has(c.uri)}
                  disabled={!current.canChange}
                  onChange={(event) => {
                    toggle(c.uri, event.currentTarget.checked);
                  }}
                />
                <span>
                  <span className={guide.name}>{c.label}</span>
                  <span className={records.meta}>
                    {" "}
                    {c.meaning} <OfficialLink choice={c} />
                  </span>
                </span>
              </label>
            ))}
        </fieldset>
      ))}
      {noneOffered ? (
        <Note tone="amber" alert>
          {t("admin.sitesettings.rights_choices_section.leave_at_least_one_ticked")}
        </Note>
      ) : null}
      <Problems error={save.error} />
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">
            {t("admin.sitesettings.rights_choices_section.saved_editors_see_the_new")}
          </Note>
        </div>
      ) : null}
      {current.canChange ? (
        <div className={records.actions}>
          <Button
            type="submit"
            variant="primary"
            isDisabled={save.isPending || unchanged || noneOffered}
          >
            {t("admin.sitesettings.rights_choices_section.save_rights_choices")}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
