/**
 * Updates (T-060, D-092; system managers): upload a signed update package,
 * see what it is once the server has checked it, then install it, or go
 * back to the version before the last install. The server decides
 * everything (who may, whether the package is signed by a trusted key,
 * whether a rollback is safe); this screen shows its answers. Installing
 * and going back ask for the password and a code again
 * (`reauthentication_required`), shown in the page, as for people.
 *
 * The package goes up in parts of the size the server names, each as
 * base64 in an ordinary JSON request, with a progress bar.
 *
 * Updates from GitHub (T-106c, D-207 to D-209): the last check of the
 * project's releases, "Check now", "Download and check" (into the same
 * waiting update an upload makes), and automatic updates, turned on or
 * off with the password and a code again. Release notes are shown as
 * plain text.
 */
import { useState, type ChangeEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { t } from "../i18n";
import { Button, Note } from "../components/ui";
import { UpdateNotice } from "../frame/UpdateNotice";
import { useMe } from "../frame/useMe";
import { useReauthenticated } from "../people/Reauth";
import styles from "../people/People.module.css";
import { when } from "../people/types";
import {
  DB_UPDATE_BUSY,
  DatabaseUpdateInstall,
  SavedOwnerSignIn,
  ProgressNote,
  type DbUpdate,
} from "./UpdatesDatabase";
import { NewVersionCard, type BackupChoice } from "./UpdatesCard";
import { GitHubCheckNow, type GitCheckNow } from "./UpdatesCheckNow";
import { tx } from "../tx";

/** One version in words (S-330): the website's and the database's. */
export interface VersionInfo {
  readonly commit: string;
  readonly version: string;
  readonly database: number | null;
}

/** What the server worked out about the running and available versions (S-330, D-349). */
export interface GitVersions {
  readonly at: string;
  readonly running: VersionInfo;
  readonly latest: VersionInfo;
  readonly databaseChanges: number;
  readonly changes: readonly { readonly id: string; readonly title: string }[];
  readonly more: number;
}

export const UPDATE_KEY = ["system", "update"] as const;

interface Job {
  readonly kind: "verify" | "download" | "install" | "rollback";
  readonly state: "running" | "failed" | "done";
  readonly step: string;
  readonly version?: string;
  readonly error?: string;
  readonly message?: string;
}

interface History {
  readonly kind: "install" | "rollback";
  readonly version: string;
  readonly from: string | null;
  readonly at: string;
  /** A user ID, `automatic` (T-106b), or the release command's name. */
  readonly by?: string;
}

/** The last check of GitHub's releases (D-207). */
export interface GitHubCheck {
  readonly source: string;
  readonly intervalHours: number;
  readonly prereleases: boolean;
  readonly runningVersion: string | null;
  readonly lastCheckedAt: string | null;
  readonly lastError: string | null;
  readonly checking: boolean;
  readonly available: {
    readonly version: string;
    readonly builtAt: string;
    readonly notes: string;
    readonly publishedAt: string | null;
    readonly changesDatabase: boolean;
  } | null;
}

/** Automatic updates (D-208). */
export interface AutomaticStatus {
  readonly enabled: boolean;
  readonly windowStart: number;
  readonly windowEnd: number;
  readonly timeZone: string;
  readonly changedAt: string | null;
  readonly last: {
    readonly at: string;
    readonly version: string;
    readonly outcome: "installed" | "waiting_for_command" | "failed";
    readonly message?: string;
  } | null;
}

/** What shared hosting's update script did last (D-229): updates by git pull. */
export type GitUpdates =
  | { readonly state: "never_run" | "unreadable" }
  | {
      readonly state:
        | "up_to_date"
        | "updated"
        | "held"
        | "failed"
        | "unreachable"
        | "not_fast_forward"
        | "waiting_for_build";
      readonly checkedAt: string;
      readonly stale: boolean;
      readonly branch: string;
      readonly running: string;
      readonly latest: string;
      readonly migrations: number;
    };

export interface UpdateStatus {
  readonly configured: boolean;
  readonly runningVersion: string | null;
  readonly runningFromCurrent?: boolean;
  readonly startCommand?: string;
  readonly restart?: "exit" | "none";
  readonly backups?: boolean;
  readonly migrationsFromWeb?: boolean;
  readonly partBytes?: number;
  readonly maxPackageBytes?: number;
  readonly pending?: {
    readonly version: string;
    readonly builtAt: string;
    readonly notes: string;
    readonly keyId: string;
    readonly files: number;
    readonly bytes: number;
    readonly newMigrations: readonly string[];
  } | null;
  readonly job?: Job | null;
  readonly restartNeeded?: boolean;
  readonly rollback?: { readonly version: string; readonly allowed: boolean } | null;
  readonly history?: readonly History[];
  readonly variables?: readonly string[];
  readonly github?: GitHubCheck | null;
  readonly automatic?: AutomaticStatus | null;
  /** Only when not configured, on a server told where the update script writes (D-229). */
  readonly gitUpdates?: GitUpdates | null;
  /** "Check for updates now" pressed and not yet taken by the script (T-129). */
  readonly gitCheckRequestedAt?: string | null;
  /** The last "Ask GitHub now" (T-125a). */
  readonly gitCheckNow?: GitCheckNow | null;
  /** Installing a held database update from the tab (T-126): the request and the last install's progress. */
  readonly dbUpdate?: DbUpdate | null;
  /** Readable versions and what the update brings (S-330). */
  readonly gitVersions?: GitVersions | null;
}

/** The command that runs an update the script held for its database changes. */
export const HELD_UPDATE_COMMAND =
  "bash ~/oculus-app/deploy/siteground/update.sh --migrate ~/oculus-owner.env";

/**
 * Shared hosting's updates from GitHub by git pull (D-227, D-229): the
 * version running and the one available in words (S-330: the website's and
 * the database's version, what the update brings), the last check, one
 * Update button, the update's progress, and what, if anything, needs a person.
 */
function GitUpdatesPanel(props: {
  readonly running: string;
  readonly git: GitUpdates;
  readonly requestedAt: string | null;
  readonly dbUpdate: DbUpdate | null;
  readonly versions: GitVersions | null;
  readonly checkNow: GitCheckNow | null;
}) {
  const { git } = props;
  // The versions file is for the commits the status names, or it is old news.
  const versions =
    props.versions !== null &&
    "running" in git &&
    props.versions.running.commit === git.running &&
    props.versions.latest.commit === git.latest
      ? props.versions
      : null;
  const queries = useQueryClient();
  // Install on the card (S-365): the backup choice, then the install.
  const [begin, setBegin] = useState<(BackupChoice & { readonly at: number }) | null>(null);
  const [installProblem, setInstallProblem] = useState<string>();
  const newer = "checkedAt" in git && git.latest !== git.running;
  const check = <CheckNow requestedAt={props.requestedAt} />;
  const intro = (
    <div>
      <h2 className={styles.panelTitle}>{t("admin.settings.updates.updates")}</h2>
      {newer ? null : versions === null ? (
        <p>
          {t("admin.settings.updates.this_server_is_running_running", { running: props.running })}
          {"running" in git ? (
            <>
              {" "}
              {tx("admin.settings.updates.commit_name", {
                name: <code>{git.running.slice(0, 8)}</code>,
              })}
            </>
          ) : null}
          .
        </p>
      ) : (
        <VersionLines versions={versions} />
      )}
      <p>
        {t("admin.settings.updates.it_updates_itself_from_git_hub")}
        {"branch" in git ? (
          <>
            {", "}
            {tx("admin.settings.updates.following_name", { name: <code>{git.branch}</code> })}
          </>
        ) : null}
        .
      </p>
    </div>
  );
  if (!("checkedAt" in git)) {
    return (
      <>
        {intro}
        <Note tone="amber">
          {git.state === "never_run"
            ? t("admin.settings.updates.the_update_job_hasn_t")
            : t("admin.settings.updates.the_update_job_s_status")}
        </Note>
        {check}
        <GitHubCheckNow last={props.checkNow} statusKey={UPDATE_KEY} />
      </>
    );
  }
  const latest = git.latest.slice(0, 8);
  const latestVersion = versions?.latest.version ?? null;
  const progress = props.dbUpdate?.progress ?? null;
  // An update at work, from this tab or "Update now" (S-330): shown first.
  const working =
    progress !== null && DB_UPDATE_BUSY.has(progress.state) && progress.stale !== true;
  // The last install from this tab, once it is over (T-126): while the site
  // runs what it installed, or while the job's last run is that failure.
  const lastInstall = progress;
  const showLast =
    !working &&
    lastInstall !== null &&
    ((lastInstall.state === "updated" && lastInstall.commit === git.running) ||
      (lastInstall.state === "failed" &&
        git.state === "failed" &&
        lastInstall.commit === git.latest));
  // An install from the tab failed: it may be asked for again at once.
  const retry =
    git.state === "failed" &&
    git.migrations > 0 &&
    lastInstall?.state === "failed" &&
    lastInstall.commit === git.latest;
  // A newer version without database changes: "Update now" (S-330).
  const codeUpdate =
    git.latest !== git.running &&
    git.migrations === 0 &&
    (git.state === "waiting_for_build" || git.state === "failed");
  const dbWaiting = git.state === "held" || retry;
  // The card (S-365): a newer version to install, here or with the owner's password.
  const card = (codeUpdate || dbWaiting || working) && git.latest !== git.running;
  const migrations = git.migrations;
  async function install(choice: BackupChoice) {
    setInstallProblem(undefined);
    if (migrations > 0) {
      // On to the owner's password, with the choice (UpdatesDatabase).
      setBegin({ ...choice, at: Date.now() });
      return;
    }
    try {
      await api("/api/system/update/git-check", { body: { backup: choice.backup } });
      await queries.invalidateQueries({ queryKey: UPDATE_KEY });
    } catch (error) {
      setInstallProblem(problemText(error));
    }
  }
  return (
    <>
      {intro}
      {card ? (
        <NewVersionCard
          commit={git.latest}
          versions={versions}
          migrations={git.migrations}
          checkedAt={git.checkedAt}
          installing={
            working ||
            (codeUpdate && props.requestedAt !== null) ||
            (dbWaiting && begin !== null) ||
            // A request of this person's waits for the job (S-622).
            (dbWaiting && props.dbUpdate?.request?.mine === true)
          }
          onInstall={(choice) => void install(choice)}
        />
      ) : null}
      {installProblem === undefined ? null : (
        <Note tone="amber" alert>
          {installProblem}
        </Note>
      )}
      {card ? null : (
        <p>
          {t("admin.settings.updates.last_checked_checked_at", { checkedAt: when(git.checkedAt) })}
        </p>
      )}
      {git.stale ? (
        <Note tone="amber">{t("admin.settings.updates.the_update_job_hasn_t_2")}</Note>
      ) : null}
      {working && progress.commit !== git.latest && progress.kind === "code" ? (
        <ProgressNote progress={progress} />
      ) : null}
      {git.state === "up_to_date" && !working ? (
        <Note tone="green">{t("admin.settings.updates.up_to_date_with_github")}</Note>
      ) : null}
      {git.state === "updated" && !working ? (
        <Note tone="green">{t("admin.settings.updates.updated_to_the_latest_version")}</Note>
      ) : null}
      {showLast && !retry ? (
        <ProgressNote
          progress={lastInstall}
          version={
            lastInstall.commit === versions?.running.commit
              ? versions.running.version
              : lastInstall.commit === versions?.latest.commit
                ? versions.latest.version
                : null
          }
        />
      ) : null}
      {git.state === "held" || retry ? (
        <DatabaseUpdateInstall
          commit={git.latest}
          migrations={git.migrations}
          dbUpdate={props.dbUpdate}
          command={HELD_UPDATE_COMMAND}
          version={latestVersion}
          begin={begin}
          onCancel={() => {
            setBegin(null);
          }}
        />
      ) : working && (progress.commit === git.latest || progress.kind !== "code") ? (
        <ProgressNote progress={progress} version={latestVersion} />
      ) : null}
      {git.state === "failed" && !retry && !working ? (
        <Note tone="amber">
          {tx("admin.settings.updates.the_last_update_commit_name_failed", {
            name: <code>{latest}</code>,
          })}
        </Note>
      ) : null}
      {git.state === "waiting_for_build" && !working && props.requestedAt === null ? (
        <Note tone="blue">{t("admin.settings.updates.github_is_still_building_this")}</Note>
      ) : null}
      {git.state === "unreachable" ? (
        <Note tone="amber">{t("admin.settings.updates.github_couldn_t_be_reached")}</Note>
      ) : null}
      {git.state === "not_fast_forward" ? (
        <Note tone="amber">{t("admin.settings.updates.the_version_on_github_doesn")}</Note>
      ) : null}
      {working ? null : codeUpdate ? (
        props.requestedAt === null ? null : (
          <CheckNow requestedAt={props.requestedAt} update />
        )
      ) : (
        check
      )}
      <GitHubCheckNow last={props.checkNow} statusKey={UPDATE_KEY} />
      <SavedOwnerSignIn dbUpdate={props.dbUpdate} />
    </>
  );
}

function versionText(v: VersionInfo): string {
  return t("admin.settings.updates.website_version_version_what", {
    version: v.version,
    what:
      v.database === null
        ? ""
        : `, ${t("admin.settings.updates.database_version_database", { database: v.database })}`,
  });
}

/** Running and available, in words (S-330). */
function VersionLines(props: { readonly versions: GitVersions }) {
  const v = props.versions;
  const newer = v.latest.commit !== v.running.commit;
  const changes =
    v.databaseChanges === 0
      ? t("admin.settings.updates.no_database_changes")
      : t("admin.settings.updates.n_database_changes", { databaseChanges: v.databaseChanges });
  return (
    <dl>
      <dt>{t("admin.settings.updates.running")}</dt>
      <dd>
        {tx("admin.settings.updates.running_commit_name", {
          running: versionText(v.running),
          name: <code>{v.running.commit.slice(0, 8)}</code>,
        })}
      </dd>
      <dt>{t("admin.settings.updates.available")}</dt>
      <dd>
        {newer ? (
          <>
            {tx("admin.settings.updates.latest_commit_name_with_changes", {
              latest: versionText(v.latest),
              name: <code>{v.latest.commit.slice(0, 8)}</code>,
              changes,
            })}
          </>
        ) : (
          t("admin.settings.updates.nothing_newer_this_is_the")
        )}
      </dd>
    </dl>
  );
}

/**
 * "Check for updates now" (T-129): asks the server's update job to check
 * GitHub at its next run (cron, every 5 minutes), and installs what it
 * finds unless the update changes the database (that one still waits for
 * the command above). Polls until the job has run.
 */
function CheckNow(props: { readonly requestedAt: string | null; readonly update?: boolean }) {
  const queries = useQueryClient();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  // Started at once on the server (T-125b), not left for cron.
  const [startedNow, setStartedNow] = useState(false);
  async function ask() {
    setBusy(true);
    setProblem(undefined);
    try {
      const asked = await api<{ readonly startedNow?: boolean }>("/api/system/update/git-check", {
        method: "POST",
        body: {},
      });
      setStartedNow(asked.startedNow === true);
      await queries.invalidateQueries({ queryKey: UPDATE_KEY });
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      {props.requestedAt === null ? (
        <Button
          variant={props.update === true ? "primary" : "secondary"}
          isDisabled={busy}
          onPress={() => void ask()}
        >
          {props.update === true
            ? t("admin.settings.updates.update")
            : t("admin.settings.updates.check_for_updates_now")}
        </Button>
      ) : startedNow ? (
        <Note tone="blue">{t("updates.started_now")}</Note>
      ) : (
        <Note tone="blue">
          {t("admin.settings.updates.what_you_asked_at_requested_at", {
            what:
              props.update === true
                ? t("admin.settings.updates.update")
                : t("admin.settings.updates.checking_for_updates"),
            requestedAt: when(props.requestedAt),
          })}
        </Note>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </div>
  );
}

/**
 * The update status; polled every second while a step runs. Read as
 * background (T-062, D-098): the polling isn't the person doing anything,
 * so it never holds off the idle sign-out.
 */
export function useUpdateStatus() {
  return useQuery({
    queryKey: UPDATE_KEY,
    queryFn: () => api<UpdateStatus>("/api/system/update", { background: true }),
    refetchInterval: (query) =>
      query.state.data?.job?.state === "running"
        ? 1000
        : // Installing a database update from the tab (T-126).
          query.state.data?.dbUpdate?.request != null ||
            (DB_UPDATE_BUSY.has(query.state.data?.dbUpdate?.progress?.state ?? "") &&
              query.state.data?.dbUpdate?.progress?.stale !== true)
          ? 5000
          : // Waiting for the update job to take "Check for updates now" (T-129).
            typeof query.state.data?.gitCheckRequestedAt === "string"
            ? 15_000
            : false,
  });
}

const STEPS: Readonly<Record<string, string>> = {
  get starting() {
    return t("admin.settings.updates.starting");
  },
  get downloading() {
    return t("admin.settings.updates.downloading_the_new_version_from_git");
  },
  get checking() {
    return t("admin.settings.updates.checking_the_package_s_signature_and");
  },
  get placing() {
    return t("admin.settings.updates.unpacking_the_new_version_beside_the");
  },
  get backing_up() {
    return t("admin.settings.updates.backing_up_the_database");
  },
  get migrating() {
    return t("admin.settings.updates.applying_the_new_version_s_database");
  },
  get switching() {
    return t("admin.settings.updates.switching_to_the_new_version");
  },
};

function size(bytes: number): string {
  if (bytes < 1024 * 1024)
    return t("admin.settings.updates.value_kb", { value: Math.max(1, Math.round(bytes / 1024)) });
  return t("admin.settings.updates.to_fixed_mb", { toFixed: (bytes / (1024 * 1024)).toFixed(1) });
}

/** Bytes as base64, a chunk at a time (no spread of a large array). */
function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
}

/** How long to wait before sending a part again after `rate_limited` (tests shorten it). */
export const updateTiming = { retryMs: 5000, maxRetries: 30 };

/**
 * Sends one part; on `rate_limited` (the per-session limit on changes)
 * waits and sends it again, so a large package goes up at the pace the
 * server allows instead of failing part way (review).
 */
async function sendPart(path: string, data: string): Promise<void> {
  for (let tries = 0; ; tries++) {
    try {
      await api(path, { method: "PUT", body: { data } });
      return;
    } catch (error) {
      if (
        !(error instanceof ApiError && error.code === "rate_limited") ||
        tries >= updateTiming.maxRetries
      ) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, updateTiming.retryMs));
    }
  }
}

/** The Updates tab, with the notice of a newer version or a finished update above it (T-202d). */
export function Updates() {
  const me = useMe();
  return (
    <>
      {me.data?.systemAdmin === true ? <UpdateNotice /> : null}
      <UpdatesTab />
    </>
  );
}

function UpdatesTab() {
  const status = useUpdateStatus();
  const queries = useQueryClient();
  const reauth = useReauthenticated();
  const [file, setFile] = useState<File>();
  const [progress, setProgress] = useState<number>();
  const [problem, setProblem] = useState<string>();
  const [confirming, setConfirming] = useState<"install" | "rollback">();
  const [busy, setBusy] = useState(false);

  const refresh = () => queries.invalidateQueries({ queryKey: UPDATE_KEY });

  if (status.error instanceof ApiError && status.error.code === "not_permitted") {
    return (
      <>
        <h2 className={styles.panelTitle}>{t("admin.settings.updates.updates")}</h2>
        <Note tone="amber">{t("admin.settings.updates.only_system_managers_can_update")}</Note>
      </>
    );
  }
  // One failed look (the server restarts as it switches versions, say) keeps
  // the page as it is, with a password still being offered to the job, and
  // says so above it (S-1864).
  if (status.error !== null && status.data === undefined) {
    return (
      <>
        <h2 className={styles.panelTitle}>{t("admin.settings.updates.updates")}</h2>
        <Note tone="amber" alert>
          {problemText(status.error)}
        </Note>
      </>
    );
  }
  const s = status.data;
  if (s === undefined) {
    return (
      <>
        <h2 className={styles.panelTitle}>{t("admin.settings.updates.updates")}</h2>
        <p className={styles.muted}>{t("admin.settings.updates.loading")}</p>
      </>
    );
  }
  const running =
    s.runningVersion === null
      ? t("admin.settings.updates.a_development_build")
      : t("admin.settings.updates.oculus_running_version", { runningVersion: s.runningVersion });

  const unread =
    status.error === null ? null : (
      <Note tone="amber" alert>
        {problemText(status.error)}
      </Note>
    );

  if (!s.configured && s.gitUpdates !== undefined && s.gitUpdates !== null) {
    return (
      <>
        {unread}
        <GitUpdatesPanel
          running={running}
          git={s.gitUpdates}
          requestedAt={s.gitCheckRequestedAt ?? null}
          dbUpdate={s.dbUpdate ?? null}
          versions={s.gitVersions ?? null}
          checkNow={s.gitCheckNow ?? null}
        />
      </>
    );
  }

  if (!s.configured) {
    return (
      <>
        <div>
          <h2 className={styles.panelTitle}>{t("admin.settings.updates.updates")}</h2>
          <p>{t("admin.settings.updates.this_server_is_running_running_2", { running })}</p>
        </div>
        {s.github?.available === undefined || s.github.available === null ? null : (
          <Note tone="blue">
            {t("admin.settings.updates.oculus_version_is_available_installing_it", {
              version: s.github.available.version,
            })}
          </Note>
        )}
        <Note tone="blue">
          {t("admin.settings.updates.updates_aren_t_set_up_on", {
            variables: (s.variables ?? []).join(", "),
          })}
        </Note>
      </>
    );
  }

  const job = s.job ?? undefined;
  const working = job?.state === "running" || busy || progress !== undefined;

  async function upload() {
    if (file === undefined || s === undefined) return;
    setProblem(undefined);
    const partBytes = s.partBytes ?? 512 * 1024;
    if (file.size > (s.maxPackageBytes ?? Infinity)) {
      setProblem(t("admin.settings.updates.that_file_is_larger_than_oculus"));
      return;
    }
    try {
      setProgress(0);
      const started = await api<{ uploadId: string }>("/api/system/update/uploads", {
        body: { size: file.size },
      });
      for (let at = 0, part = 0; at < file.size; at += partBytes, part++) {
        const bytes = new Uint8Array(await file.slice(at, at + partBytes).arrayBuffer());
        await sendPart(
          `/api/system/update/uploads/${started.uploadId}/parts/${String(part)}`,
          toBase64(bytes),
        );
        setProgress(Math.min(file.size, at + partBytes) / file.size);
      }
      await api(`/api/system/update/uploads/${started.uploadId}/finish`, { method: "POST" });
      setFile(undefined);
    } catch (error) {
      setProblem(updateProblem(error));
    } finally {
      setProgress(undefined);
      await refresh();
    }
  }

  async function act(path: "install" | "rollback", version: string) {
    setBusy(true);
    setProblem(undefined);
    try {
      await reauth.run(async () => {
        try {
          await api(`/api/system/update/${path}`, { body: { version } });
          setConfirming(undefined);
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setProblem(updateProblem(error));
        } finally {
          await refresh();
        }
      });
    } finally {
      setBusy(false);
    }
  }

  async function discard() {
    setBusy(true);
    setProblem(undefined);
    try {
      await api("/api/system/update/pending", { method: "DELETE" });
    } catch (error) {
      setProblem(updateProblem(error));
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  const pending = s.pending ?? undefined;
  const rollback = s.rollback ?? undefined;
  const restartText =
    s.restart === "exit"
      ? t("admin.settings.updates.oculus_restarts_by_itself_to_start")
      : t("admin.settings.updates.then_restart_oculus_from_your_host");

  return (
    <>
      {unread}
      <div>
        <h2 className={styles.panelTitle}>{t("admin.settings.updates.updates")}</h2>
        <p>{t("admin.settings.updates.this_server_is_running_running_install", { running })}</p>
      </div>

      {s.runningFromCurrent === true ? null : (
        <Note tone="amber">
          {tx("admin.settings.updates.oculus_isn_t_running_from_its", {
            name: <code>{s.startCommand}</code>,
          })}
        </Note>
      )}

      <div aria-live="polite">
        {s.restartNeeded === true ? (
          <Note tone="green">
            {s.restart === "exit"
              ? t("admin.settings.updates.the_change_is_made_oculus")
              : t("admin.settings.updates.the_change_is_made_restart")}
          </Note>
        ) : null}
        {job?.state === "running" ? (
          <Note tone="blue">{STEPS[job.step] ?? t("admin.settings.updates.working")}</Note>
        ) : null}
        {job?.state === "failed" ? (
          <Note tone="amber" alert>
            {job.message ?? t("admin.settings.updates.that_step_failed")}
          </Note>
        ) : null}
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
      </div>

      {reauth.form}

      {s.github === undefined || s.github === null ? null : (
        <GitHubSection
          github={s.github}
          pendingVersion={pending?.version}
          working={working}
          onProblem={setProblem}
          refresh={refresh}
        />
      )}

      {pending === undefined ? null : (
        <section className={styles.panel} aria-labelledby="pending-title">
          <h2 id="pending-title" className={styles.panelTitle}>
            {t("admin.settings.updates.ready_to_install_oculus_version", {
              version: pending.version,
            })}
          </h2>
          <p>
            {tx("admin.settings.updates.checked_and_signed_by_key_name", {
              name: <code>{pending.keyId}</code>,
              builtAt: when(pending.builtAt),
              files: pending.files,
              bytes: size(pending.bytes),
            })}
          </p>
          {pending.notes === "" ? null : (
            <p className={`${styles.muted} ${styles.notes}`}>{pending.notes}</p>
          )}
          <p>
            {pending.newMigrations.length === 0
              ? t("admin.settings.updates.it_doesn_t_change_the")
              : s.backups === true
                ? t("admin.settings.updates.it_changes_the_database_n_changes", {
                    newMigrations: pending.newMigrations.length,
                  })
                : t("admin.settings.updates.it_changes_the_database_n_changes_2", {
                    newMigrations: pending.newMigrations.length,
                  })}
          </p>
          {pending.newMigrations.length > 0 && s.migrationsFromWeb !== true ? (
            <Note tone="amber">
              {tx("admin.settings.updates.this_server_isn_t_set_up", {
                name: <code>{t("admin.settings.updates.npm_run_release_install")}</code>,
              })}
            </Note>
          ) : null}
          {confirming === "install" ? (
            <div className={styles.confirm} role="group" aria-labelledby="install-confirm">
              <p id="install-confirm" className={styles.confirmTitle}>
                {t("admin.settings.updates.install_oculus_version_now", {
                  version: pending.version,
                })}
              </p>
              <p>{t("admin.settings.updates.staff_may_be_signed_out_while", { restartText })}</p>
              <div className={styles.actions}>
                <Button
                  variant="dark"
                  isDisabled={working}
                  onPress={() => void act("install", pending.version)}
                >
                  {t("admin.settings.updates.install_oculus_version", { version: pending.version })}
                </Button>
                <Button
                  variant="secondary"
                  onPress={() => {
                    setConfirming(undefined);
                  }}
                >
                  {t("admin.settings.updates.cancel")}
                </Button>
              </div>
            </div>
          ) : (
            <div className={styles.actions}>
              <Button
                variant="primary"
                isDisabled={working}
                onPress={() => {
                  setConfirming("install");
                }}
              >
                {t("admin.settings.updates.install")}
              </Button>
              <Button variant="secondary" isDisabled={working} onPress={() => void discard()}>
                {t("admin.settings.updates.remove_this_package")}
              </Button>
            </div>
          )}
        </section>
      )}

      <section className={styles.panel} aria-labelledby="upload-title">
        <h2 id="upload-title" className={styles.panelTitle}>
          {t("admin.settings.updates.upload_an_update_package")}
        </h2>
        <p className={styles.muted}>
          {tx("admin.settings.updates.a_name_made_with_name2_and", {
            name: (
              <code>
                {"."}
                {t("admin.settings.updates.zip")}
              </code>
            ),
            name2: <code>{t("admin.settings.updates.npm_run_release_pack")}</code>,
          })}
        </p>
        <div className={styles.label}>
          <label htmlFor="update-file">{t("admin.settings.updates.update_package_zip")}</label>
          <input
            id="update-file"
            type="file"
            accept=".zip,application/zip"
            disabled={working}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              setFile(event.target.files?.[0]);
            }}
          />
        </div>
        {progress === undefined ? null : (
          <div className={styles.label}>
            <label htmlFor="update-progress">{t("admin.settings.updates.uploading")}</label>
            <progress id="update-progress" max={1} value={progress}>
              {`${String(Math.round(progress * 100))}%`}
            </progress>
          </div>
        )}
        <div className={styles.actions}>
          <Button
            variant="primary"
            isDisabled={file === undefined || working}
            onPress={() => void upload()}
          >
            {t("admin.settings.updates.upload_and_check")}
          </Button>
        </div>
      </section>

      {rollback === undefined ? null : (
        <section className={styles.panel} aria-labelledby="rollback-title">
          <h2 id="rollback-title" className={styles.panelTitle}>
            {t("admin.settings.updates.go_back_to_oculus_version", { version: rollback.version })}
          </h2>
          {rollback.allowed ? (
            confirming === "rollback" ? (
              <div className={styles.confirm} role="group" aria-labelledby="rollback-confirm">
                <p id="rollback-confirm" className={styles.confirmTitle}>
                  {t("admin.settings.updates.go_back_to_oculus_version_now", {
                    version: rollback.version,
                  })}
                </p>
                <p>{restartText}</p>
                <div className={styles.actions}>
                  <Button
                    variant="dark"
                    isDisabled={working}
                    onPress={() => void act("rollback", rollback.version)}
                  >
                    {t("admin.settings.updates.go_back_to_version", { version: rollback.version })}
                  </Button>
                  <Button
                    variant="secondary"
                    onPress={() => {
                      setConfirming(undefined);
                    }}
                  >
                    {t("admin.settings.updates.cancel")}
                  </Button>
                </div>
              </div>
            ) : (
              <div className={styles.actions}>
                <Button
                  variant="secondary"
                  isDisabled={working}
                  onPress={() => {
                    setConfirming("rollback");
                  }}
                >
                  {t("admin.settings.updates.go_back")}
                </Button>
              </div>
            )
          ) : (
            <p>{t("admin.settings.updates.the_last_update_changed_the")}</p>
          )}
        </section>
      )}

      {s.automatic === undefined || s.automatic === null ? null : (
        <AutomaticSection
          key={`${String(s.automatic.enabled)}-${String(s.automatic.windowStart)}-${String(s.automatic.windowEnd)}`}
          automatic={s.automatic}
          restart={s.restart ?? "none"}
          run={reauth.run}
          onProblem={setProblem}
          refresh={refresh}
        />
      )}

      {(s.history ?? []).length === 0 ? null : (
        <section aria-labelledby="history-title">
          <h2 id="history-title" className={styles.panelTitle}>
            {t("admin.settings.updates.history")}
          </h2>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{t("admin.settings.updates.when")}</th>
                <th scope="col">{t("admin.settings.updates.change")}</th>
              </tr>
            </thead>
            <tbody>
              {(s.history ?? []).map((h) => (
                <tr key={`${h.at}-${h.version}`}>
                  <td>{when(h.at)}</td>
                  <td>
                    {h.kind === "install"
                      ? t("admin.settings.updates.installed")
                      : t("admin.settings.updates.went_back_to")}{" "}
                    {h.version}
                    {h.from === null
                      ? ""
                      : ` ${t("admin.settings.updates.from_from", { from: h.from })}`}
                    {h.by === "automatic" ? t("admin.settings.updates.automatically") : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}

function updateProblem(error: unknown): string {
  if (!(error instanceof ApiError)) return problemText(error);
  const issues = error.body.issues;
  if (Array.isArray(issues)) {
    const first: unknown = issues[0];
    if (typeof first === "object" && first !== null && "message" in first) {
      const message = first.message;
      if (typeof message === "string") return message;
    }
  }
  if (error.code === "not_permitted")
    return t("admin.settings.updates.only_system_managers_can_update");
  if (error.code === "updates_not_configured")
    return t("admin.settings.updates.updates_aren_t_set_up_on_2");
  return problemText(error);
}

/** What a failed check's code means, in plain words. */
const CHECK_PROBLEMS: Readonly<Record<string, string>> = {
  get development_build() {
    return t("admin.settings.updates.this_is_a_development_build_which");
  },
  get github_unreachable() {
    return t("admin.settings.updates.git_hub_couldn_t_be_reached");
  },
  get github_unavailable() {
    return t("admin.settings.updates.git_hub_didn_t_answer_as");
  },
  get github_rate_limited() {
    return t("admin.settings.updates.git_hub_asked_oculus_to_wait");
  },
  get github_not_found() {
    return t("admin.settings.updates.git_hub_has_no_such_repository");
  },
  get timed_out() {
    return t("admin.settings.updates.git_hub_didn_t_answer_in");
  },
  get not_signed() {
    return t("admin.settings.updates.the_newest_release_doesn_t_carry");
  },
  get unknown_key() {
    return t("admin.settings.updates.the_newest_release_isn_t_signed");
  },
  get bad_signature() {
    return t("admin.settings.updates.the_newest_release_s_signature_isn");
  },
  get wrong_version() {
    return t("admin.settings.updates.the_newest_release_s_signed_manifest");
  },
  get too_large() {
    return t("admin.settings.updates.the_newest_release_is_larger_than");
  },
  get not_github() {
    return t("admin.settings.updates.git_hub_pointed_oculus_outside_git");
  },
  get private_address() {
    return t("admin.settings.updates.git_hub_s_name_led_to");
  },
};

function GitHubSection(props: {
  readonly github: GitHubCheck;
  readonly pendingVersion: string | undefined;
  readonly working: boolean;
  readonly onProblem: (text: string | undefined) => void;
  readonly refresh: () => Promise<void>;
}) {
  const { github, pendingVersion, working, onProblem, refresh } = props;
  const [busy, setBusy] = useState(false);
  const available = github.available;

  async function run(path: string, body?: Record<string, unknown>) {
    setBusy(true);
    onProblem(undefined);
    try {
      await api(path, body === undefined ? { method: "POST" } : { body });
    } catch (error) {
      onProblem(updateProblem(error));
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="github-title">
      <h2 id="github-title" className={styles.panelTitle}>
        {t("admin.settings.updates.updates_from_github")}
      </h2>
      <p className={styles.muted}>
        {tx("admin.settings.updates.oculus_what_looks_for_newer_releases", {
          what: github.runningVersion === null ? "" : `${github.runningVersion} `,
          name: <code>{github.source}</code>,
          intervalHours: github.intervalHours,
          what2:
            github.lastCheckedAt === null
              ? t("admin.settings.updates.it_hasn_t_looked_yet")
              : t("admin.settings.updates.it_last_looked_last_checked_at", {
                  lastCheckedAt: when(github.lastCheckedAt),
                }),
        })}
      </p>
      {github.lastError === null ? null : (
        <Note tone="amber">
          {CHECK_PROBLEMS[github.lastError] ??
            t("admin.settings.updates.the_last_check_failed_last_error", {
              lastError: github.lastError,
            })}
        </Note>
      )}
      {available === null ? (
        <p>{t("admin.settings.updates.no_newer_release_is_available")}</p>
      ) : (
        <>
          <p>
            {tx("admin.settings.updates.name_is_available_built_built_at", {
              name: (
                <strong>
                  {t("admin.settings.updates.oculus_version", { version: available.version })}
                </strong>
              ),
              builtAt: when(available.builtAt),
              what: available.changesDatabase
                ? t("admin.settings.updates.it_changes_the_database_so")
                : t("admin.settings.updates.it_doesn_t_change_the_2"),
            })}
          </p>
          {available.notes === "" ? null : (
            <p className={`${styles.muted} ${styles.notes}`}>{available.notes}</p>
          )}
        </>
      )}
      <div className={styles.actions}>
        <Button
          variant="secondary"
          isDisabled={busy || github.checking}
          onPress={() => void run("/api/system/update/check")}
        >
          {t("admin.settings.updates.check_now")}
        </Button>
        {available === null || pendingVersion === available.version ? null : (
          <Button
            variant="primary"
            isDisabled={busy || working}
            onPress={() => void run("/api/system/update/download", { version: available.version })}
          >
            {t("admin.settings.updates.download_and_check_version", { version: available.version })}
          </Button>
        )}
      </div>
    </section>
  );
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);

function hourText(h: number): string {
  return `${String(h).padStart(2, "0")}:00`;
}

function AutomaticSection(props: {
  readonly automatic: AutomaticStatus;
  readonly restart: "exit" | "none";
  readonly run: (work: () => Promise<void>) => Promise<void>;
  readonly onProblem: (text: string | undefined) => void;
  readonly refresh: () => Promise<void>;
}) {
  const { automatic, restart, run, onProblem, refresh } = props;
  const [enabled, setEnabled] = useState(automatic.enabled);
  const [start, setStart] = useState(automatic.windowStart);
  const [end, setEnd] = useState(automatic.windowEnd);
  const [busy, setBusy] = useState(false);
  const changed =
    enabled !== automatic.enabled || start !== automatic.windowStart || end !== automatic.windowEnd;
  const last = automatic.last;

  async function save() {
    setBusy(true);
    onProblem(undefined);
    try {
      await run(async () => {
        try {
          await api("/api/system/update/automatic", {
            method: "PUT",
            body: { enabled, windowStart: start, windowEnd: end },
          });
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          onProblem(updateProblem(error));
        } finally {
          await refresh();
        }
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="automatic-title">
      <h2 id="automatic-title" className={styles.panelTitle}>
        {t("admin.settings.updates.automatic_updates")}
      </h2>
      <p>
        {tx("admin.settings.updates.automatic_updates_are_name_when_on", {
          name: (
            <strong>
              {automatic.enabled ? t("admin.settings.updates.on") : t("admin.settings.updates.off")}
            </strong>
          ),
          what:
            restart === "exit"
              ? t("admin.settings.updates.oculus_then_restarts_by_itself")
              : t("admin.settings.updates.the_new_version_starts_the"),
          name2: <code>{t("admin.settings.updates.npm_run_release_install")}</code>,
        })}
      </p>
      {last === null ? null : (
        <p className={styles.muted}>
          {t("admin.settings.updates.last_automatic_step_at_what", {
            at: when(last.at),
            what:
              last.outcome === "installed"
                ? t("admin.settings.updates.installed_oculus_version", { version: last.version })
                : last.outcome === "waiting_for_command"
                  ? t("admin.settings.updates.downloaded_and_checked_oculus_version_which", {
                      version: last.version,
                    })
                  : t("admin.settings.updates.an_update_to_oculus_version_failed", {
                      version: last.version,
                      what:
                        last.message === undefined || last.message === ""
                          ? "."
                          : `: ${last.message}`,
                    }),
          })}
        </p>
      )}
      <div className={styles.label}>
        <label>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              setEnabled(event.target.checked);
            }}
          />{" "}
          {t("admin.settings.updates.install_updates_automatically")}
        </label>
      </div>
      <div className={styles.label}>
        <label htmlFor="automatic-start">
          {t("admin.settings.updates.from_time_zone", { timeZone: automatic.timeZone })}
        </label>
        <select
          id="automatic-start"
          aria-describedby="automatic-window-problem"
          value={start}
          onChange={(event: ChangeEvent<HTMLSelectElement>) => {
            setStart(Number(event.target.value));
          }}
        >
          {HOURS.map((h) => (
            <option key={h} value={h}>
              {hourText(h)}
            </option>
          ))}
        </select>
      </div>
      <div className={styles.label}>
        <label htmlFor="automatic-end">{t("admin.settings.updates.until")}</label>
        <select
          id="automatic-end"
          aria-describedby="automatic-window-problem"
          value={end}
          onChange={(event: ChangeEvent<HTMLSelectElement>) => {
            setEnd(Number(event.target.value));
          }}
        >
          {HOURS.map((h) => (
            <option key={h} value={h}>
              {hourText(h)}
            </option>
          ))}
        </select>
      </div>
      <div aria-live="polite" id="automatic-window-problem">
        {start === end ? (
          <Note tone="amber">{t("admin.settings.updates.the_window_must_start_and")}</Note>
        ) : null}
      </div>
      <div className={styles.actions}>
        <Button
          variant="primary"
          isDisabled={busy || !changed || start === end}
          onPress={() => void save()}
        >
          {t("admin.settings.updates.save")}
        </Button>
      </div>
      <p className={styles.muted}>{t("admin.settings.updates.saving_asks_for_your_password")}</p>
    </section>
  );
}
