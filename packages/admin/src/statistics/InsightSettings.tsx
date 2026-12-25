/**
 * `/sites/:siteId/statistics/settings` (T-203, D-970): whether the public
 * site counts its visitors and draws heatmaps, how visitors are told, how
 * long it is kept, and Google Analytics: one measurement ID for every site
 * (system managers change it) and an additional one of this site's own.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { Choice, ConfirmPanel, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { StatisticsNav } from "./StatisticsNav";
import styles from "./Insights.module.css";

export interface InsightSettingsReply {
  readonly site: {
    readonly counting: boolean;
    readonly heatmaps: boolean;
    readonly notice: "notice" | "ask";
    readonly words: string | null;
    readonly keepDays: number;
    readonly googleId: string | null;
  };
  readonly everySite: string | null;
  readonly mayChangeEverySite: boolean;
}

export function InsightSettings() {
  const { siteId = "" } = useParams();
  const base = `/api/sites/${encodeURIComponent(siteId)}`;
  const read = useQuery({
    queryKey: ["site", siteId, "insight-settings"],
    queryFn: () => api<InsightSettingsReply>(`${base}/insight-settings`, { site: siteId }),
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
  const missing = read.error instanceof ApiError && read.error.status === 404;
  return (
    <section aria-labelledby="insight-settings-title">
      <h1 id="insight-settings-title">{t("insights.settings.title")}</h1>
      {missing ? null : <StatisticsNav siteId={siteId} />}
      {read.data !== undefined ? (
        <div className={styles.stack}>
          <SharedGoogle siteId={siteId} read={read.data} />
          <SiteForm key={siteId} siteId={siteId} read={read.data} />
          <Erase siteId={siteId} />
        </div>
      ) : read.error === null ? (
        <p role="status">{t("common.loading")}</p>
      ) : (
        <Note tone="amber" alert>
          {missing ? t("statistics.not_yours") : problemText(read.error)}
        </Note>
      )}
    </section>
  );
}

function Outcome(props: { readonly error: Error | null; readonly saved: boolean }) {
  if (props.error !== null) {
    return (
      <Note tone="amber" alert>
        {problemText(props.error)}
      </Note>
    );
  }
  return props.saved ? (
    <div aria-live="polite">
      <Note tone="green">{t("insights.settings.saved")}</Note>
    </div>
  ) : null;
}

/** The one ID every site shares. */
function SharedGoogle(props: { readonly siteId: string; readonly read: InsightSettingsReply }) {
  const { siteId, read } = props;
  const queries = useQueryClient();
  const [id, setId] = useState(read.everySite ?? "");
  const save = useMutation({
    mutationFn: () =>
      api<{ everySite: string | null }>("/api/system/google-analytics", {
        method: "PUT",
        body: { googleId: id },
      }),
    onSuccess: (reply) => {
      setId(reply.everySite ?? "");
      queries.setQueryData<InsightSettingsReply>(["site", siteId, "insight-settings"], (held) =>
        held === undefined ? held : { ...held, everySite: reply.everySite },
      );
      // Every site's settings show it.
      void queries.invalidateQueries({
        predicate: (q) => q.queryKey[2] === "insight-settings" && q.queryKey[1] !== siteId,
      });
    },
  });
  return (
    <form
      className={records.panel}
      aria-labelledby="google-every"
      onSubmit={(event: SubmitEvent) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <h2 id="google-every" className={records.sectionTitle}>
        {t("insights.settings.google_every")}
      </h2>
      <p className={records.meta}>{t("insights.settings.google_every_lead")}</p>
      {read.mayChangeEverySite ? (
        <>
          <TextInput
            label={t("insights.settings.measurement_id")}
            help={t("insights.settings.measurement_help")}
            value={id}
            maxLength={40}
            onChange={(value) => {
              save.reset();
              setId(value);
            }}
          />
          <Outcome error={save.error} saved={save.isSuccess} />
          <div className={records.actions}>
            <Button type="submit" variant="primary" isDisabled={save.isPending}>
              {t("insights.settings.save_every")}
            </Button>
          </div>
        </>
      ) : (
        <p>
          {read.everySite === null
            ? t("insights.settings.google_every_none")
            : t("insights.settings.google_every_is", { id: read.everySite })}
        </p>
      )}
    </form>
  );
}

function SiteForm(props: { readonly siteId: string; readonly read: InsightSettingsReply }) {
  const { siteId } = props;
  const queries = useQueryClient();
  const [draft, setDraft] = useState(() => ({
    ...props.read.site,
    words: props.read.site.words ?? "",
    googleId: props.read.site.googleId ?? "",
  }));
  const save = useMutation({
    mutationFn: () =>
      api<InsightSettingsReply>(`/api/sites/${encodeURIComponent(siteId)}/insight-settings`, {
        method: "PUT",
        site: siteId,
        body: draft,
      }),
    onSuccess: (reply) => {
      queries.setQueryData(["site", siteId, "insight-settings"], reply);
      setDraft({
        ...reply.site,
        words: reply.site.words ?? "",
        googleId: reply.site.googleId ?? "",
      });
      void queries.invalidateQueries({ queryKey: ["site", siteId, "insights"] });
    },
  });
  const change = (update: Partial<typeof draft>) => {
    save.reset();
    setDraft((d) => ({ ...d, ...update }));
  };
  return (
    <form
      className={records.panel}
      aria-labelledby="site-insights"
      onSubmit={(event: SubmitEvent) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <h2 id="site-insights" className={records.sectionTitle}>
        {t("insights.settings.this_site")}
      </h2>
      <TextInput
        label={t("insights.settings.google_own")}
        help={t("insights.settings.google_own_help")}
        value={draft.googleId}
        maxLength={40}
        onChange={(googleId) => {
          change({ googleId });
        }}
      />
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={draft.counting}
          onChange={(event) => {
            change({ counting: event.target.checked });
          }}
        />
        {t("insights.settings.counting")}
      </label>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={draft.heatmaps}
          disabled={!draft.counting}
          onChange={(event) => {
            change({ heatmaps: event.target.checked });
          }}
        />
        {t("insights.settings.heatmaps")}
      </label>
      <Choice
        label={t("insights.settings.notice")}
        help={t("insights.settings.notice_help")}
        value={draft.notice}
        options={[
          { id: "notice", label: t("insights.settings.notice_tell") },
          { id: "ask", label: t("insights.settings.notice_ask") },
        ]}
        onChange={(value) => {
          change({ notice: value === "ask" ? "ask" : "notice" });
        }}
      />
      <TextInput
        multiline
        label={t("insights.settings.words")}
        help={t("insights.settings.words_help")}
        value={draft.words}
        maxLength={600}
        onChange={(words) => {
          change({ words });
        }}
      />
      <Choice
        label={t("insights.settings.keep")}
        value={String(draft.keepDays)}
        options={[90, 180, 400, 800].map((days) => ({
          id: String(days),
          label: t("insights.settings.keep_days", { days }),
        }))}
        onChange={(value) => {
          change({ keepDays: Number(value) });
        }}
      />
      <Outcome error={save.error} saved={save.isSuccess} />
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending}>
          {t("insights.settings.save")}
        </Button>
      </div>
    </form>
  );
}

function Erase(props: { readonly siteId: string }) {
  const { siteId } = props;
  const queries = useQueryClient();
  const [asking, setAsking] = useState(false);
  const erase = useMutation({
    mutationFn: () =>
      api(`/api/sites/${encodeURIComponent(siteId)}/insights`, { method: "DELETE", site: siteId }),
    onSuccess: async () => {
      setAsking(false);
      await queries.invalidateQueries({ queryKey: ["site", siteId, "insights"] });
      await queries.invalidateQueries({ queryKey: ["site", siteId, "heatmaps"] });
    },
  });
  return (
    <div>
      {asking ? null : (
        <Button
          variant="secondary"
          onPress={() => {
            erase.reset();
            setAsking(true);
          }}
        >
          {t("insights.settings.erase")}
        </Button>
      )}
      <ConfirmPanel
        isOpen={asking}
        danger
        title={t("insights.settings.erase_title")}
        confirmLabel={t("insights.settings.erase_yes")}
        busy={erase.isPending}
        onConfirm={() => {
          erase.mutate();
        }}
        onCancel={() => {
          setAsking(false);
        }}
      >
        <p>{t("insights.settings.erase_lead")}</p>
      </ConfirmPanel>
      {erase.error === null ? null : (
        <Note tone="amber" alert>
          {problemText(erase.error)}
        </Note>
      )}
      {erase.isSuccess ? (
        <div aria-live="polite">
          <Note tone="green">{t("insights.settings.erased")}</Note>
        </div>
      ) : null}
    </div>
  );
}
