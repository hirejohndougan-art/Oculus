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
          This server is running {props.running}
          {"running" in git ? (
            <>
              {" "}
              (commit <code>{git.running.slice(0, 8)}</code>)
            </>
          ) : null}
          .
        </p>
      ) : (
        <VersionLines versions={versions} />
      )}
      <p>
        It updates itself from GitHub about every 30 minutes
        {"branch" in git ? (
          <>
            , following <code>{git.branch}</code>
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
      {card ? null : <p>Last checked: {when(git.checkedAt)}.</p>}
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
          The last update (commit <code>{latest}</code>) failed, so the site stays on its version.
          The details are in ~/oculus-update.log on the server.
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
  return `website version ${v.version}${v.database === null ? "" : `, database version ${String(v.database)}`}`;
}

/** Running and available, in words (S-330). */
function VersionLines(props: { readonly versions: GitVersions }) {
  const v = props.versions;
  const newer = v.latest.commit !== v.running.commit;
  const changes =
    v.databaseChanges === 0
      ? "no database changes"
      : v.databaseChanges === 1
        ? "1 database change"
        : `${String(v.databaseChanges)} database changes`;
  return (
    <dl>
      <dt>{t("admin.settings.updates.running")}</dt>
      <dd>
        {versionText(v.running)} (commit <code>{v.running.commit.slice(0, 8)}</code>)
      </dd>
      <dt>{t("admin.settings.updates.available")}</dt>
      <dd>
        {newer ? (
          <>
            {versionText(v.latest)} (commit <code>{v.latest.commit.slice(0, 8)}</code>), with{" "}
            {changes}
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
          {props.update === true
            ? t("admin.settings.updates.update")
            : t("admin.settings.updates.checking_for_updates")}
          : you asked at {when(props.requestedAt)}. The server&apos;s update job starts within 5
          minutes and installs a newer version unless it changes the database (building it on this
          server if GitHub hasn&apos;t published its build yet). You can leave this page: the
          progress shows here, and you&apos;ll see a notice when it finishes the next time you sign
          in.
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
  starting: "Starting…",
  downloading: "Downloading the new version from GitHub…",
  checking: "Checking the package's signature and files…",
  placing: "Unpacking the new version beside the running one…",
  backing_up: "Backing up the database…",
  migrating: "Applying the new version's database changes…",
  switching: "Switching to the new version…",
};

function size(bytes: number): string {
  if (bytes < 1024 * 1024) return `${String(Math.max(1, Math.round(bytes / 1024)))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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
  if (status.error !== null) {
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
  const running = s.runningVersion === null ? "a development build" : `Oculus ${s.runningVersion}`;

  if (!s.configured && s.gitUpdates !== undefined && s.gitUpdates !== null) {
    return (
      <GitUpdatesPanel
        running={running}
        git={s.gitUpdates}
        requestedAt={s.gitCheckRequestedAt ?? null}
        dbUpdate={s.dbUpdate ?? null}
        versions={s.gitVersions ?? null}
        checkNow={s.gitCheckNow ?? null}
      />
    );
  }

  if (!s.configured) {
    return (
      <>
        <div>
          <h2 className={styles.panelTitle}>{t("admin.settings.updates.updates")}</h2>
          <p>This server is running {running}.</p>
        </div>
        {s.github?.available === undefined || s.github.available === null ? null : (
          <Note tone="blue">
            Oculus {s.github.available.version} is available. Installing it needs the updates folder
            set up below; on the desktop version, close Oculus and update its folder as
            docs/DESKTOP.md says.
          </Note>
        )}
        <Note tone="blue">
          Updates aren't set up on this server yet. Set {(s.variables ?? []).join(", ")} in the
          server's settings (the updates folder and your public signing keys at least), then restart
          Oculus. The deployment guide explains each one.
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
      setProblem("That file is larger than Oculus accepts for an update package.");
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
      ? "Oculus restarts by itself to start the new version."
      : "Then restart Oculus from your host's control panel to start the new version.";

  return (
    <>
      <div>
        <h2 className={styles.panelTitle}>{t("admin.settings.updates.updates")}</h2>
        <p>
          This server is running {running}. Install a newer version from a signed update package.
        </p>
      </div>

      {s.runningFromCurrent === true ? null : (
        <Note tone="amber">
          Oculus isn't running from its updates folder, so an update couldn't start after a restart.
          Set the host's start command to: <code>{s.startCommand}</code>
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
            Ready to install: Oculus {pending.version}
          </h2>
          <p>
            Checked and signed by key <code>{pending.keyId}</code>. Built {when(pending.builtAt)};{" "}
            {String(pending.files)} files, {size(pending.bytes)}.
          </p>
          {pending.notes === "" ? null : (
            <p className={`${styles.muted} ${styles.notes}`}>{pending.notes}</p>
          )}
          <p>
            {pending.newMigrations.length === 0
              ? t("admin.settings.updates.it_doesn_t_change_the")
              : s.backups === true
                ? `It changes the database (${String(pending.newMigrations.length)} change${pending.newMigrations.length === 1 ? "" : "s"}). The database is backed up first; afterwards, going back means restoring that backup.`
                : `It changes the database (${String(pending.newMigrations.length)} change${pending.newMigrations.length === 1 ? "" : "s"}), and backups before updates are turned off on this server.`}
          </p>
          {pending.newMigrations.length > 0 && s.migrationsFromWeb !== true ? (
            <Note tone="amber">
              This server isn't set up to change its database from here, so installing will be
              refused. Install this package on the server with{" "}
              <code>npm run release -- install</code>, or set OCULUS_UPDATE_MIGRATE_DATABASE_URL and
              OCULUS_UPDATE_WRITER_ROLE.
            </Note>
          ) : null}
          {confirming === "install" ? (
            <div className={styles.confirm} role="group" aria-labelledby="install-confirm">
              <p id="install-confirm" className={styles.confirmTitle}>
                Install Oculus {pending.version} now?
              </p>
              <p>Staff may be signed out while it restarts. {restartText}</p>
              <div className={styles.actions}>
                <Button
                  variant="dark"
                  isDisabled={working}
                  onPress={() => void act("install", pending.version)}
                >
                  Install Oculus {pending.version}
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
          A <code>.zip</code> made with <code>npm run release -- pack</code> and signed with your
          signing key. Oculus refuses anything else.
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
            Go back to Oculus {rollback.version}
          </h2>
          {rollback.allowed ? (
            confirming === "rollback" ? (
              <div className={styles.confirm} role="group" aria-labelledby="rollback-confirm">
                <p id="rollback-confirm" className={styles.confirmTitle}>
                  Go back to Oculus {rollback.version} now?
                </p>
                <p>{restartText}</p>
                <div className={styles.actions}>
                  <Button
                    variant="dark"
                    isDisabled={working}
                    onPress={() => void act("rollback", rollback.version)}
                  >
                    Go back to {rollback.version}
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
                    {h.from === null ? "" : ` (from ${h.from})`}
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
  if (error.code === "not_permitted") return "Only system managers can update Oculus.";
  if (error.code === "updates_not_configured") return "Updates aren't set up on this server.";
  return problemText(error);
}

/** What a failed check's code means, in plain words. */
const CHECK_PROBLEMS: Readonly<Record<string, string>> = {
  development_build: "This is a development build, which has no version to compare with.",
  github_unreachable: "GitHub couldn't be reached.",
  github_unavailable: "GitHub didn't answer as expected.",
  github_rate_limited: "GitHub asked Oculus to wait. It tries again later.",
  github_not_found: "GitHub has no such repository.",
  timed_out: "GitHub didn't answer in time.",
  not_signed: "The newest release doesn't carry a signed package.",
  unknown_key: "The newest release isn't signed by a key this server trusts.",
  bad_signature: "The newest release's signature isn't valid.",
  wrong_version: "The newest release's signed manifest is for another version.",
  too_large: "The newest release is larger than Oculus accepts.",
  not_github: "GitHub pointed Oculus outside GitHub, so it stopped.",
  private_address: "GitHub's name led to an address that isn't public, so Oculus stopped.",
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
        Oculus {github.runningVersion === null ? "" : `${github.runningVersion} `}looks for newer
        releases of <code>{github.source}</code> about every{" "}
        {github.intervalHours === 1
          ? t("admin.settings.updates.hour")
          : `${String(github.intervalHours)} hours`}
        , and offers one only when it is signed by a key this server trusts.{" "}
        {github.lastCheckedAt === null
          ? t("admin.settings.updates.it_hasn_t_looked_yet")
          : `It last looked ${when(github.lastCheckedAt)}.`}
      </p>
      {github.lastError === null ? null : (
        <Note tone="amber">
          {CHECK_PROBLEMS[github.lastError] ?? `The last check failed (${github.lastError}).`}
        </Note>
      )}
      {available === null ? (
        <p>{t("admin.settings.updates.no_newer_release_is_available")}</p>
      ) : (
        <>
          <p>
            <strong>Oculus {available.version}</strong> is available, built{" "}
            {when(available.builtAt)}.{" "}
            {available.changesDatabase
              ? t("admin.settings.updates.it_changes_the_database_so")
              : t("admin.settings.updates.it_doesn_t_change_the_2")}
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
            Download and check {available.version}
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
        Automatic updates are{" "}
        <strong>
          {automatic.enabled ? t("admin.settings.updates.on") : t("admin.settings.updates.off")}
        </strong>
        . When on, a new release that doesn&apos;t change the database is downloaded, checked and
        installed in the hours you choose.{" "}
        {restart === "exit"
          ? t("admin.settings.updates.oculus_then_restarts_by_itself")
          : t("admin.settings.updates.the_new_version_starts_the")}{" "}
        A release that changes the database is never installed automatically: it is downloaded and
        checked, and waits for <code>npm run release -- install</code> on the server.
      </p>
      {last === null ? null : (
        <p className={styles.muted}>
          Last automatic step, {when(last.at)}:{" "}
          {last.outcome === "installed"
            ? `installed Oculus ${last.version}.`
            : last.outcome === "waiting_for_command"
              ? `downloaded and checked Oculus ${last.version}, which waits for the command on the server.`
              : `an update to Oculus ${last.version} failed${last.message === undefined || last.message === "" ? "." : `: ${last.message}`}`}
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
          Install updates automatically
        </label>
      </div>
      <div className={styles.label}>
        <label htmlFor="automatic-start">From ({automatic.timeZone})</label>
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
