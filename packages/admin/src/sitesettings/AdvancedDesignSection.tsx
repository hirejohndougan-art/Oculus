/**
 * "Advanced design" for a site's page builder (T-131f, D-247): off by
 * default, so every style choice in the builder comes from the site's theme
 * and the accessibility check blocks publishing anything that fails WCAG 2.2
 * AA. A system manager may turn it on for one site, after reading the
 * warning about ADA compliance and ticking that they understand it; the
 * builder then offers custom colours, sizes and spacing, warning about each
 * one. Turning it off keeps every page; a page holding a value outside the
 * theme waits to be published until each is replaced. Site managers see
 * whether it is on; the server decides who may change it, and logs every
 * change in the audit trail.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import styles from "../settings/Settings.module.css";

export interface AdvancedDesignState {
  readonly enabled: boolean;
  readonly version: number;
  readonly mayChange: boolean;
}

export function advancedDesignKey(siteId: string) {
  return ["site", siteId, "advanced-design"] as const;
}

/** Whether the site's builder offers values outside its theme (T-131f). */
export function useAdvancedDesign(siteId: string | undefined) {
  return useQuery({
    queryKey: advancedDesignKey(siteId ?? ""),
    queryFn: () =>
      api<AdvancedDesignState>(`/api/sites/${encodeURIComponent(siteId ?? "")}/advanced-design`),
    enabled: siteId !== undefined && siteId !== "",
  });
}

export function AdvancedDesignSection(props: { readonly siteId: string }) {
  const state = useAdvancedDesign(props.siteId);
  if (state.data === undefined) {
    return state.error === null ? null : (
      <Note tone="amber" alert>
        {problemText(state.error)}
      </Note>
    );
  }
  return <AdvancedDesignForm siteId={props.siteId} current={state.data} />;
}

function AdvancedDesignForm(props: {
  readonly siteId: string;
  readonly current: AdvancedDesignState;
}) {
  const { siteId, current } = props;
  const queries = useQueryClient();
  // Only what is chosen here: until then it shows what was read last.
  const [picked, setPicked] = useState<boolean>();
  const enabled = picked ?? current.enabled;
  const [understood, setUnderstood] = useState(false);
  const [saved, setSaved] = useState(false);
  const turningOn = enabled && !current.enabled;
  const save = useMutation({
    mutationFn: (value: boolean) =>
      api<AdvancedDesignState>(`/api/sites/${encodeURIComponent(siteId)}/advanced-design`, {
        method: "PUT",
        body: value ? { enabled: true, confirm: true } : { enabled: false },
        ...(current.version === 0 ? { ifNoneMatch: true } : { ifMatch: current.version }),
      }),
    onSuccess: (reply, sent) => {
      setPicked((old) => (old === sent ? undefined : old));
      queries.setQueryData(advancedDesignKey(siteId), reply);
      setUnderstood(false);
      setSaved(true);
    },
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    save.mutate(enabled);
  }

  const heading = (
    <h2 id="advanced-design-title" className={records.sectionTitle}>
      {t("advanced_design.title")}
    </h2>
  );
  const what = (
    <p className={records.meta} id="advanced-design-help">
      {t("advanced_design.help")}
    </p>
  );
  if (!current.mayChange) {
    return (
      <section className={records.panel} aria-labelledby="advanced-design-title">
        {heading}
        {what}
        <p>{current.enabled ? t("advanced_design.on_locked") : t("advanced_design.off_locked")}</p>
      </section>
    );
  }
  return (
    <form className={records.panel} onSubmit={submit} aria-labelledby="advanced-design-title">
      {heading}
      {what}
      <label className={styles.check}>
        <input
          type="checkbox"
          name="advanced-design"
          checked={enabled}
          aria-describedby="advanced-design-help"
          onChange={(event) => {
            setPicked(event.currentTarget.checked);
            setUnderstood(false);
            setSaved(false);
          }}
        />
        <span>{t("advanced_design.turn_on")}</span>
      </label>
      {turningOn ? (
        <>
          <Note tone="amber">{t("advanced_design.warning")}</Note>
          <label className={styles.check}>
            <input
              type="checkbox"
              name="advanced-design-understood"
              checked={understood}
              onChange={(event) => {
                setUnderstood(event.currentTarget.checked);
              }}
            />
            <span>{t("advanced_design.understood")}</span>
          </label>
        </>
      ) : null}
      {!enabled && current.enabled ? (
        <Note tone="blue">{t("advanced_design.turning_off")}</Note>
      ) : null}
      <Problems error={save.error} />
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">{t("advanced_design.saved")}</Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button
          type="submit"
          variant="primary"
          isDisabled={save.isPending || enabled === current.enabled || (turningOn && !understood)}
        >
          {t("advanced_design.save")}
        </Button>
      </div>
    </form>
  );
}
