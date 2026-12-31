/**
 * Import newspaper batches (T-118b2, D-614; system managers and the working
 * site's managers): the batches copied to the server's folder, each with
 * an Import button and its last report to download, and the import's
 * progress with a stop. System settings belong to no site, so the site
 * the newspapers come into is chosen here (S-879, as T-100 did for the
 * Omeka import): the batches' reports, the import and its stop are that
 * site's. The server decides everything
 * (`/api/newspaper-import…`); this screen shows its answers and polls the
 * status while an import runs.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText, serverWords } from "../api";
import { Button, Field, Note } from "../components/ui";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";
import { useReauthenticated } from "../people/Reauth";
import { ImportBackground, importEvery } from "./ImportBackground";
import styles from "../people/People.module.css";

export const NEWSPAPER_IMPORT_KEY = ["newspaper-import"] as const;

export interface NewspaperJob {
  readonly batch: string;
  readonly state: "running" | "done" | "stopped" | "failed";
  readonly stopping: boolean;
  /** Done by the web host's background job, a part at a time (S-1468). */
  readonly background?: boolean;
  readonly done: number;
  readonly total: number;
  readonly code: string | null;
  readonly issuesFailed: number;
  readonly problems: number;
}

export interface NewspaperStatus {
  readonly configured: boolean;
  readonly folderProblem?: "in_files";
  readonly batches: readonly { readonly name: string; readonly reportKept: boolean }[];
  readonly job: NewspaperJob | null;
}

function JobLine(props: { readonly job: NewspaperJob; readonly onStop: () => void }) {
  const { job } = props;
  if (job.state === "running") {
    return (
      <div role="status">
        <p>
          {t("newspaper_import.job.progress", {
            batch: job.batch,
            done: job.done,
            total: job.total,
          })}
        </p>
        {job.total > 0 ? <progress value={job.done} max={job.total} /> : null}
        <ImportBackground job={job} />
        <div className={styles.actions}>
          <Button variant="secondary" isDisabled={job.stopping} onPress={props.onStop}>
            {job.stopping ? t("newspaper_import.job.stopping") : t("newspaper_import.job.stop")}
          </Button>
        </div>
      </div>
    );
  }
  const fine = job.state === "done" && job.issuesFailed === 0;
  const text =
    job.state === "done"
      ? job.issuesFailed === 0
        ? t("newspaper_import.job.done", { batch: job.batch })
        : t("newspaper_import.job.some_failed", { batch: job.batch, failed: job.issuesFailed })
      : job.code === "templates_missing"
        ? t("newspaper_import.job.templates_missing", { batch: job.batch })
        : job.state === "stopped"
          ? job.code === "lock_lost"
            ? t("import.lock_lost")
            : t("newspaper_import.job.stopped", { batch: job.batch })
          : job.code === "cut_off"
            ? t("import.cut_off")
            : t("newspaper_import.job.failed", { batch: job.batch, code: job.code ?? "error" });
  return <Note tone={fine ? "green" : "amber"}>{text}</Note>;
}

export function NewspaperImport() {
  const queries = useQueryClient();
  const reauth = useReauthenticated(t("newspaper_import.reauth"));
  const me = useMe();
  const [languages, setLanguages] = useState("eng");
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [siteId, setSiteId] = useState("");
  // The person's sites in the organization they work in; with one, it is the one.
  const sites = (me.data?.sites ?? []).filter(
    (site) => site.organizationId === me.data?.organizationId,
  );
  const only = sites.length === 1 ? sites[0]?.siteId : undefined;
  const chosen = siteId === "" ? (only ?? "") : siteId;
  const site = chosen === "" ? undefined : chosen;
  const siteName = sites.find((x) => x.siteId === chosen)?.siteName ?? "";
  const at = site === undefined ? {} : { site };
  const status = useQuery({
    queryKey: [...NEWSPAPER_IMPORT_KEY, site ?? null],
    queryFn: () => api<NewspaperStatus>("/api/newspaper-import", at),
    refetchInterval: (query) =>
      query.state.data?.job?.state === "running" ? importEvery(query.state.data.job) : false,
  });
  const s = status.data;
  const running = s?.job?.state === "running";
  const picker =
    sites.length === 0 ? null : (
      <p>
        <label>
          {t("newspaper_import.into")}{" "}
          <select
            value={chosen}
            disabled={busy || running}
            onChange={(e) => {
              // An import waiting for the password was for the choices before (S-1843).
              reauth.cancel();
              setSiteId(e.target.value);
              setProblem(undefined);
            }}
          >
            {only === undefined ? <option value="">{t("newspaper_import.choose")}</option> : null}
            {sites.map((x) => (
              <option key={x.siteId} value={x.siteId}>
                {x.siteName}
              </option>
            ))}
          </select>
        </label>
      </p>
    );
  const title = (
    <>
      <SettingsTitle className={styles.panelTitle}>{t("newspaper_import.title")}</SettingsTitle>
      {picker}
    </>
  );
  const denied = status.error instanceof ApiError && status.error.code === "not_permitted";
  // One answer missed while an import runs doesn't take the screen away (S-1845).
  if (status.error !== null && (denied || s === undefined)) {
    return (
      <>
        {title}
        <Note tone="amber" alert={!denied}>
          {denied ? t("newspaper_import.not_permitted") : problemText(status.error)}
        </Note>
      </>
    );
  }
  if (s === undefined) {
    return (
      <>
        {title}
        <p className={styles.muted}>{t("newspaper_import.loading")}</p>
      </>
    );
  }
  if (!s.configured) {
    return (
      <>
        {title}
        {s.folderProblem === undefined ? (
          <Note tone="blue">{t("newspaper_import.not_configured")}</Note>
        ) : (
          <Note tone="amber">{t("newspaper_import.folder_in_files")}</Note>
        )}
      </>
    );
  }

  async function act(work: () => Promise<void>, again = true): Promise<void> {
    setBusy(true);
    setProblem(undefined);
    try {
      await reauth.run(async () => {
        try {
          await work();
        } catch (error) {
          if (again && error instanceof ApiError && error.code === "reauthentication_required") {
            throw error;
          }
          setProblem(
            error instanceof ApiError && error.code === "site_required"
              ? t("newspaper_import.site_required")
              : error instanceof ApiError && error.code === "running_elsewhere"
                ? t("import.running_elsewhere")
                : serverWords(error),
          );
        } finally {
          await queries.invalidateQueries({ queryKey: NEWSPAPER_IMPORT_KEY });
        }
      });
    } finally {
      setBusy(false);
    }
  }
  const run = (batch: string) =>
    act(async () => {
      await api("/api/newspaper-import/run", { body: { batch, languages }, ...at });
    });
  const stop = () =>
    act(async () => {
      await api("/api/newspaper-import/stop", { body: {}, ...at });
    }, false);
  async function download(batch: string): Promise<void> {
    let body: unknown;
    try {
      body = await api<unknown>(
        `/api/newspaper-import/report?batch=${encodeURIComponent(batch)}`,
        at,
      );
    } catch (error) {
      setProblem(problemText(error));
      return;
    }
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(body, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `${batch}-report.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      {title}
      <p className={styles.muted}>{t("newspaper_import.lead")}</p>
      {reauth.form}
      {status.error === null ? null : <Note tone="amber">{problemText(status.error)}</Note>}
      {s.job === null ? null : <JobLine job={s.job} onStop={() => void stop()} />}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {s.batches.length === 0 ? (
        <p className={styles.muted}>{t("newspaper_import.none")}</p>
      ) : site === undefined ? (
        <p className={styles.muted}>{t("newspaper_import.site_required")}</p>
      ) : (
        <>
          <Field
            label={t("newspaper_import.languages")}
            help={t("newspaper_import.languages_help")}
            name="newspaper-languages"
            value={languages}
            onChange={(value) => {
              reauth.cancel();
              setLanguages(value);
            }}
            maxLength={40}
          />
          <ul>
            {s.batches.map((b) => (
              <li key={b.name}>
                <div className={styles.actions}>
                  <Button isDisabled={busy || running} onPress={() => void run(b.name)}>
                    {t("newspaper_import.run", { batch: b.name, site: siteName })}
                  </Button>
                  {b.reportKept ? (
                    <Button variant="secondary" onPress={() => void download(b.name)}>
                      {t("newspaper_import.report", { batch: b.name })}
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
