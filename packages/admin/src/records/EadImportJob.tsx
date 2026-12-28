/**
 * A finding aid imported in the background (S-121, D-197): what stage it is
 * in, how many units are made, a way to stop it, and how it ended. The
 * server lists the person's own imports, so the screen finds a running one,
 * or one that ended within the hour, when it is opened again. Its state is
 * in the server's memory only (or kept for the host's background job, S-1468): one that was running and is no longer listed
 * was lost to a restart, which makes nothing.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { ImportBackground, importEvery } from "../settings/ImportBackground";
import styles from "./Records.module.css";

export interface EadJob {
  readonly jobId: string;
  readonly siteId: string | null;
  readonly fileName: string;
  readonly state: "running" | "done" | "failed" | "cancelled";
  readonly stage: "queued" | "scanning" | "planning" | "making" | "keeping" | "finished";
  readonly made: number;
  readonly total: number;
  readonly stopping: boolean;
  /** Done by the web host's background job (S-1468). */
  readonly background?: boolean;
  readonly result: {
    readonly topRecordId: string;
    readonly created: number;
    readonly staffOnly: number;
  } | null;
  readonly issues: readonly { readonly code: string; readonly message: string }[] | null;
}

export const EAD_JOBS_KEY = ["ead-import-jobs"] as const;
/** The person's own background imports, asked again while one runs. */
export function useEadJobs() {
  return useQuery({
    queryKey: EAD_JOBS_KEY,
    // Never holds off the idle limit: nobody asked for it.
    queryFn: async () =>
      (await api<{ jobs: EadJob[] }>("/api/ead-imports/jobs", { background: true })).jobs,
    refetchInterval: (query) => {
      const running = query.state.data?.find((job) => job.state === "running");
      return running === undefined ? false : importEvery(running);
    },
    retry: false,
  });
}

const STAGE: Readonly<Record<EadJob["stage"], string>> = {
  queued: "admin.records.ead_import.job.queued",
  scanning: "admin.records.ead_import.job.scanning",
  planning: "admin.records.ead_import.job.planning",
  making: "admin.records.ead_import.job.making",
  keeping: "admin.records.ead_import.job.keeping",
  finished: "admin.records.ead_import.job.keeping",
};

function whyFailed(job: EadJob): string {
  const [first] = job.issues ?? [];
  if (first === undefined) return t("admin.records.ead_import.job.failed_unknown");
  return first.code === "no_session" ? t("admin.records.ead_import.job.signed_out") : first.message;
}

/** How an ended import ended, with the way to what it made. */
function Ended(props: { readonly job: EadJob; readonly siteId: string }) {
  const { job } = props;
  if (job.state === "done" && job.result !== null) {
    const { created, staffOnly, topRecordId } = job.result;
    return (
      <Note tone="green" alert>
        {t("admin.records.ead_import.job.done", { count: created })}{" "}
        {staffOnly > 0
          ? `${t("admin.records.ead_import.job.staff_only", { count: staffOnly })} `
          : ""}
        <TextLink href={`/sites/${job.siteId ?? props.siteId}/records/${topRecordId}`}>
          {t("admin.records.ead_import.open_the_top_unit")}
        </TextLink>
      </Note>
    );
  }
  return (
    <Note tone="amber" alert>
      {job.state === "cancelled"
        ? t("admin.records.ead_import.job.cancelled")
        : t("admin.records.ead_import.job.failed", { why: whyFailed(job) })}
    </Note>
  );
}

/** The newest of the person's background imports, running or ended; nothing if there is none. */
export function EadImportJob(props: { readonly siteId: string }) {
  const queries = useQueryClient();
  const list = useEadJobs();
  const job = list.data?.[0];
  // The import last seen running, to tell one lost to a restart from none at all.
  const [seen, setSeen] = useState<EadJob>();
  const [problem, setProblem] = useState<string>();
  const running = job?.state === "running";
  if (running && seen?.jobId !== job.jobId) setSeen(job);
  const lost =
    seen !== undefined &&
    list.data !== undefined &&
    !list.data.some((j) => j.jobId === seen.jobId) &&
    !running;

  async function stop(jobId: string) {
    setProblem(undefined);
    try {
      await api(`/api/ead-imports/jobs/${encodeURIComponent(jobId)}/cancel`, {
        method: "POST",
        body: {},
      });
    } catch (error) {
      setProblem(problemText(error));
    }
    await queries.invalidateQueries({ queryKey: EAD_JOBS_KEY });
  }

  const shown = lost ? seen : job;
  if (shown === undefined) return null;
  return (
    <section className={styles.panel} aria-labelledby="ead-job">
      <h2 id="ead-job" className={styles.sectionTitle}>
        {t("admin.records.ead_import.job.title")}
      </h2>
      <p className={styles.meta}>
        {t("admin.records.ead_import.job.file", { file: shown.fileName })}
      </p>
      {lost ? (
        <Note tone="amber" alert>
          {t("admin.records.ead_import.job.lost")}
        </Note>
      ) : shown.state === "running" ? (
        <>
          {/* Each stage is said to screen readers; the count, which changes every time, isn't. */}
          <p role="status">
            {shown.stopping ? t("admin.records.ead_import.job.stopping") : t(STAGE[shown.stage])}
          </p>
          {shown.total > 0 ? (
            <p>
              <progress
                value={shown.made}
                max={shown.total}
                aria-label={t("admin.records.ead_import.job.title")}
              />{" "}
              {t("admin.records.ead_import.job.progress", {
                made: shown.made,
                total: shown.total,
              })}
            </p>
          ) : null}
          <ImportBackground job={shown} />
          <div className={styles.actions}>
            <Button
              variant="secondary"
              isDisabled={shown.stopping || shown.stage === "keeping"}
              onPress={() => {
                void stop(shown.jobId);
              }}
            >
              {t("admin.records.ead_import.job.stop")}
            </Button>
            <span className={styles.meta}>{t("admin.records.ead_import.job.stop_help")}</span>
          </div>
        </>
      ) : (
        <Ended job={shown} siteId={props.siteId} />
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </section>
  );
}
