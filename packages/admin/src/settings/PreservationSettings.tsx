/**
 * Settings › Preservation settings (S-597, D-784; system managers): what
 * was spread over several screens, on one: how often every stored file is
 * checked and how hard the background job works, the lines the host's cron
 * needs with whether each has run lately, where copies are kept, and each
 * format's class and copy rules (the same list as File formats). The server
 * decides everything. Fetched when opened (PreservationSettingsLazy).
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";
import styles from "../people/People.module.css";
import { Choice } from "../records/controls";
import { FIXITY_KEY } from "./Fixity";
import { FormatRegistry } from "./FormatRisk";
import { HEALTH_KEY } from "./StorageHealth";

export const PRESERVATION_SETTINGS_KEY = ["system", "preservation", "settings"] as const;
const PATH = "/api/system/preservation/settings";

const PACES = ["slow", "normal", "fast"] as const;
type Pace = (typeof PACES)[number];

interface CronLine {
  readonly id: "jobs" | "updates";
  readonly line: string;
  readonly everyMinutes: number;
  readonly state: "ok" | "late" | "failed" | "never" | "unknown";
  readonly lastAt: string | null;
}

export interface PreservationSettingsView {
  readonly schedule: {
    readonly fixityDays: number;
    readonly backfillPace: Pace;
    readonly copyPace: Pace;
    readonly version: number;
  };
  readonly jobs: {
    readonly mode: "cron" | "running";
    readonly lines: readonly CronLine[];
  } | null;
  readonly secondLocation: boolean;
  readonly offsite: { readonly enabled: boolean; readonly problem: string | null };
}

type Said = "saved" | "conflict" | undefined;

function Schedule(props: {
  readonly schedule: PreservationSettingsView["schedule"];
  /** What the last save came to: kept outside, since the form starts again with a new version. */
  readonly said: Said;
  readonly onSaid: (said: Said) => void;
}) {
  const { schedule, said, onSaid } = props;
  const queries = useQueryClient();
  const [days, setDays] = useState(String(schedule.fixityDays));
  const [backfill, setBackfill] = useState<string>(schedule.backfillPace);
  const [copies, setCopies] = useState<string>(schedule.copyPace);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function save() {
    setProblem(undefined);
    onSaid(undefined);
    const n = /^\d{1,3}$/.test(days.trim()) ? Number(days.trim()) : Number.NaN;
    if (!(n >= 30 && n <= 365)) {
      setProblem(t("preservation_settings.days_wrong"));
      return;
    }
    setBusy(true);
    try {
      await api(PATH, {
        method: "PUT",
        body: {
          fixityDays: n,
          backfillPace: backfill,
          copyPace: copies,
          version: schedule.version,
        },
      });
      onSaid("saved");
      // The Fixity checks and Storage health screens count by these days.
      for (const queryKey of [PRESERVATION_SETTINGS_KEY, FIXITY_KEY, HEALTH_KEY]) {
        await queries.invalidateQueries({ queryKey });
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === "conflict") {
        onSaid("conflict");
        await queries.invalidateQueries({ queryKey: PRESERVATION_SETTINGS_KEY });
      } else {
        setProblem(problemText(error));
      }
    } finally {
      setBusy(false);
    }
  }

  const paces = PACES.map((p) => ({ id: p, label: t(`preservation_settings.pace.${p}`) }));
  return (
    <form
      aria-labelledby="preservation-schedule-title"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h3 id="preservation-schedule-title">{t("preservation_settings.schedule_title")}</h3>
      <p>
        <label>
          {t("preservation_settings.days")}{" "}
          <input
            type="number"
            min={30}
            max={365}
            step={1}
            value={days}
            aria-describedby="preservation-days-help"
            onChange={(event) => {
              setDays(event.target.value);
            }}
          />
        </label>
        <br />
        <span className={styles.muted} id="preservation-days-help">
          {t("preservation_settings.days_help")}
        </span>
      </p>
      <Choice
        label={t("preservation_settings.backfill")}
        value={backfill}
        options={paces}
        onChange={setBackfill}
      />
      <Choice
        label={t("preservation_settings.copies")}
        value={copies}
        options={paces}
        onChange={setCopies}
      />
      <p className={styles.muted}>{t("preservation_settings.pace_help")}</p>
      <div aria-live="polite">
        {problem === undefined ? null : <Note tone="amber">{problem}</Note>}
        {said === "saved" ? <Note tone="green">{t("preservation_settings.saved")}</Note> : null}
        {said === "conflict" ? (
          <Note tone="amber">{t("preservation_settings.conflict")}</Note>
        ) : null}
      </div>
      <Button type="submit" variant="primary" isDisabled={busy}>
        {t("common.save")}
      </Button>
    </form>
  );
}

function Jobs(props: { readonly jobs: PreservationSettingsView["jobs"] }) {
  const { jobs } = props;
  const [copied, setCopied] = useState<string>();
  async function copy(line: CronLine) {
    try {
      await navigator.clipboard.writeText(line.line);
      setCopied(t("preservation_settings.copied"));
    } catch {
      setCopied(t("preservation_settings.copy_failed"));
    }
  }
  if (jobs === null) return null;
  return (
    <section aria-labelledby="preservation-jobs-title">
      <h3 id="preservation-jobs-title">{t("preservation_settings.jobs_title")}</h3>
      {jobs.mode === "running" ? (
        <p>{t("preservation_settings.jobs_running")}</p>
      ) : (
        <>
          <p>{t("preservation_settings.jobs_lead")}</p>
          {jobs.lines.map((line) => {
            const name = t(`preservation_settings.job.${line.id}`);
            const state = t("preservation_settings.job_state", {
              state: line.state,
              when: new Date(line.lastAt ?? 0).toLocaleString(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              }),
              known: line.lastAt === null ? "no" : "yes",
            });
            return (
              <div key={line.id}>
                <h4>{name}</h4>
                {line.state === "ok" ? <p>{state}</p> : <Note tone="amber">{state}</Note>}
                <p>{t("preservation_settings.every", { count: line.everyMinutes })}</p>
                <div className={styles.scroll} role="group" aria-label={name} tabIndex={0}>
                  <pre>
                    <code>{line.line}</code>
                  </pre>
                </div>
                <Button
                  variant="secondary"
                  aria-label={t("preservation_settings.copy_label", { name })}
                  onPress={() => void copy(line)}
                >
                  {t("preservation_settings.copy")}
                </Button>
              </div>
            );
          })}
          <div aria-live="polite">{copied === undefined ? null : <p>{copied}</p>}</div>
        </>
      )}
    </section>
  );
}

export function PreservationSettings() {
  const [said, setSaid] = useState<Said>();
  const view = useQuery({
    queryKey: PRESERVATION_SETTINGS_KEY,
    queryFn: () => api<PreservationSettingsView>(PATH),
    retry: false,
  });
  const title = (
    <SettingsTitle className={styles.panelTitle}>{t("preservation_settings.title")}</SettingsTitle>
  );
  if (view.error !== null) {
    const refused = view.error instanceof ApiError && view.error.code === "not_permitted";
    return (
      <>
        {title}
        <Note tone="amber" alert={!refused}>
          {refused
            ? t("preservation_settings.not_permitted")
            : t("preservation_settings.unreadable", { problem: problemText(view.error) })}
        </Note>
      </>
    );
  }
  const v = view.data;
  if (v === undefined) {
    return (
      <>
        {title}
        <p className={styles.muted} role="status">
          {t("common.loading")}
        </p>
      </>
    );
  }
  return (
    <>
      {title}
      <p>{t("preservation_settings.lead")}</p>
      {/* A version saved elsewhere starts the form again with what is saved now. */}
      <Schedule key={v.schedule.version} schedule={v.schedule} said={said} onSaid={setSaid} />
      <Jobs jobs={v.jobs} />
      <section aria-labelledby="preservation-places-title">
        <h3 id="preservation-places-title">{t("preservation_settings.places_title")}</h3>
        <ul>
          <li>
            {t("preservation_settings.second", { set: v.secondLocation ? "yes" : "no" })}{" "}
            <TextLink href="/settings/fixity">{t("preservation_settings.see_second")}</TextLink>
          </li>
          <li>
            {t("preservation_settings.offsite", {
              state: !v.offsite.enabled ? "off" : v.offsite.problem === null ? "on" : "problem",
            })}{" "}
            <TextLink href="/settings/offsite">{t("preservation_settings.see_offsite")}</TextLink>
          </li>
        </ul>
      </section>
      <FormatRegistry />
    </>
  );
}
