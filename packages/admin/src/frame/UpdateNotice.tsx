/**
 * The notice of a newer Oculus for system managers (T-106c, D-207, D-209):
 * shown above every screen when the server found a newer release signed
 * by a trusted key. Nobody else asks for it (and the server refuses them).
 * The release notes come from the signed manifest and are shown as plain
 * text, never as HTML or Markdown. "Hide this notice" hides that version
 * for this person; a newer one shows again.
 *
 * S-330: on shared hosting, an update asked for in the Updates tab that has
 * finished (installed or failed) is announced here too, to each system
 * manager the next time they use the admin, until they close it.
 *
 * T-127: while the update job itself has stopped, that is said above every
 * screen, with the fix, and can't be hidden: it goes when the job runs.
 */
import { Link } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button } from "../components/ui";
import { when } from "../people/types";
import styles from "./Frame.module.css";
import { t } from "../i18n";

export const UPDATE_NOTICE_KEY = ["system", "update", "notice"] as const;

export interface UpdateNoticeData {
  readonly version: string;
  readonly builtAt: string;
  readonly publishedAt: string | null;
  readonly notes: string;
  readonly changesDatabase: boolean;
  readonly downloaded: boolean;
  readonly automatic: {
    readonly outcome: "installed" | "waiting_for_command" | "failed";
    readonly message?: string;
  } | null;
}

/** A finished update from the Updates tab (S-330). */
export interface InstallNotice {
  readonly state: "updated" | "failed";
  readonly kind: "database" | "code";
  readonly commit: string;
  readonly at: string;
  readonly step: string | null;
  readonly backup: string | null;
  readonly version: string | null;
}

/** The update job has stopped (T-127). */
export interface StoppedJob {
  readonly reason: "never_run" | "unreadable" | "stale";
  readonly lastRun: string | null;
}

/** The job as the host's scheduled jobs list it (deploy/siteground/README.md). */
const UPDATE_JOB = "bash ~/oculus-app/deploy/siteground/update.sh --when-due";

function JobStopped(props: { readonly job: StoppedJob }) {
  const { reason, lastRun } = props.job;
  return (
    <section className={styles.updateNotice} aria-labelledby="job-stopped-title" role="alert">
      <h2 id="job-stopped-title" className={styles.updateTitle}>
        {t("update_job.stopped.title")}
      </h2>
      <p>
        {reason === "stale" && lastRun !== null
          ? t("update_job.stopped.stale", { when: when(lastRun) })
          : reason === "unreadable"
            ? t("update_job.stopped.unreadable")
            : t("update_job.stopped.never_run")}{" "}
        {t("update_job.stopped.fix")}
      </p>
      <p>
        <code>{UPDATE_JOB}</code>
      </p>
      <p>{t("update_job.stopped.log")}</p>
      <div className={styles.updateActions}>
        <Link to="/settings/problems">{t("update_job.stopped.go_to_problems")}</Link>
        <Link to="/settings/updates">{t("admin.frame.update_notice.go_to_updates")}</Link>
      </div>
    </section>
  );
}

const FAILED_STEP: Readonly<Record<string, string>> = {
  building: "getting the new version ready",
  backing_up: "backing up the database",
  migrating: "applying the database changes",
  granting: "giving the site's database user its rights",
  placing: "copying the admin's files into place",
  switching: "switching to the new version",
};

function InstallResult(props: { readonly install: InstallNotice }) {
  const queries = useQueryClient();
  const i = props.install;
  const what = i.version === null ? `commit ${i.commit.slice(0, 8)}` : `version ${i.version}`;
  async function close() {
    try {
      await api("/api/system/update/notice/install-seen", { body: { at: i.at } });
    } catch {
      // Left as it is: it can be closed again.
    } finally {
      await queries.invalidateQueries({ queryKey: UPDATE_NOTICE_KEY });
      document.getElementById("main")?.focus();
    }
  }
  return (
    <section
      className={styles.updateNotice}
      aria-labelledby="install-notice-title"
      role={i.state === "failed" ? "alert" : undefined}
    >
      <h2 id="install-notice-title" className={styles.updateTitle}>
        {i.state === "updated"
          ? `Oculus was updated to ${what}.`
          : `The update to ${what} didn't finish.`}
      </h2>
      <p>
        {i.state === "updated"
          ? `It finished ${when(i.at)}.`
          : `It stopped ${when(i.at)} while ${FAILED_STEP[i.step ?? ""] ?? "updating"}, so the site stays on its version.${i.backup === null ? "" : ` The database was backed up first, in ${i.backup}.`} The Updates tab has the details.`}{" "}
        Only system managers see this.
      </p>
      <div className={styles.updateActions}>
        <Link to="/settings/updates">{t("admin.frame.update_notice.go_to_updates")}</Link>
        <Button variant="secondary" onPress={() => void close()}>
          {t("admin.frame.update_notice.close_this_notice")}
        </Button>
      </div>
    </section>
  );
}

export function UpdateNotice() {
  const queries = useQueryClient();
  const notice = useQuery({
    queryKey: UPDATE_NOTICE_KEY,
    queryFn: () =>
      api<{
        notice: UpdateNoticeData | null;
        install?: InstallNotice | null;
        jobStopped?: StoppedJob | null;
      }>("/api/system/update/notice", { background: true }),
    // The server checks GitHub about once a day; an hour is often enough here.
    refetchInterval: 60 * 60 * 1000,
    retry: false,
  });
  const n = notice.data?.notice ?? null;
  const install = notice.data?.install ?? null;
  const stopped = notice.data?.jobStopped ?? null;
  const above = (
    <>
      {stopped === null ? null : <JobStopped job={stopped} />}
      {install === null ? null : <InstallResult install={install} />}
    </>
  );
  if (n === null) return above;

  async function hide(version: string) {
    try {
      await api("/api/system/update/notice/dismiss", { body: { version } });
    } catch {
      // Left as it is: the notice stays and can be hidden again.
    } finally {
      await queries.invalidateQueries({ queryKey: UPDATE_NOTICE_KEY });
      // The button goes with the notice: keep the keyboard in the page (review).
      document.getElementById("main")?.focus();
    }
  }

  const ready = n.downloaded || n.automatic?.outcome === "waiting_for_command";
  return (
    <>
      {above}
      <section className={styles.updateNotice} aria-labelledby="update-notice-title">
        <h2 id="update-notice-title" className={styles.updateTitle}>
          Oculus {n.version} is available.
        </h2>
        <p>
          Built {when(n.builtAt)}
          {n.publishedAt === null ? "" : `, published ${when(n.publishedAt)}`}. Only system managers
          see this.
        </p>
        {n.notes === "" ? null : <p className={styles.updateNotes}>{n.notes}</p>}
        <p>
          {n.changesDatabase
            ? ready
              ? t("admin.frame.update_notice.it_changes_the_database_it")
              : t("admin.frame.update_notice.it_changes_the_database_so")
            : ready
              ? t("admin.frame.update_notice.it_doesn_t_change_the")
              : t("admin.frame.update_notice.it_doesn_t_change_the_2")}
        </p>
        {n.automatic?.outcome === "failed" ? (
          <p>
            An automatic update to this version failed
            {n.automatic.message === undefined || n.automatic.message === ""
              ? "."
              : `: ${n.automatic.message}`}
          </p>
        ) : null}
        <div className={styles.updateActions}>
          <Link to="/settings/updates">{t("admin.frame.update_notice.go_to_updates")}</Link>
          <Button variant="secondary" onPress={() => void hide(n.version)}>
            {t("admin.frame.update_notice.hide_this_notice")}
          </Button>
        </div>
      </section>
    </>
  );
}
