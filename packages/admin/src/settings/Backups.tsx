/**
 * Settings › Backups (T-130a, D-284; system managers): the schedule (on or
 * off, daily or weekly, the time and its time zone, how many to keep), a
 * "Back up now", where backups go and whether they can run here, and the
 * latest backups with how each ended. The background job makes every
 * backup (the cron run on shared hosting), never this page; saving or
 * asking for one asks for the password and a code again. Every change is
 * in the change log.
 */
import { useState, type ChangeEvent, type SubmitEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { useReauthenticated } from "../people/Reauth";
import styles from "../people/People.module.css";
import { when } from "../people/types";
import {
  downloadParts,
  folderPicker,
  PartsStopped,
  saveAsDownload,
  saveIntoFolder,
  type SavePart,
} from "./downloadParts";
import { t } from "../i18n";

export const BACKUPS_KEY = ["system", "backups"] as const;

type Kind = "database" | "full";

export interface BackupSchedule {
  readonly enabled: boolean;
  readonly frequency: "daily" | "weekly";
  readonly weekday: number;
  readonly minuteOfDay: number;
  readonly timeZone: string;
  readonly keep: number;
  readonly kind: Kind;
}

export interface BackupRunView {
  readonly id: string;
  readonly kind: Kind;
  readonly scheduledFor: string | null;
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly outcome: "ok" | "failed" | "interrupted" | null;
  readonly fileName: string | null;
  readonly bytes: number | null;
  readonly errorCode: string | null;
  readonly removedAt: string | null;
}

export interface BackupsView {
  readonly settings: BackupSchedule & {
    readonly requestedAt: string | null;
    readonly requestedKind: Kind | null;
    readonly version: number;
  };
  readonly next: string | null;
  readonly runs: readonly BackupRunView[];
  /** A download's part size on this server (S-227). */
  readonly partBytes?: number;
  readonly config: {
    readonly dir: string;
    readonly folderProblem: string | null;
    readonly connection: boolean;
  };
}

/** How big a full backup would be now (T-130c). */
export interface FullEstimate {
  readonly bytes: number;
  readonly files: number;
  readonly freeBytes: number | null;
  /** 1 when there were too many files to list them all: the size is "at least". */
  readonly partial?: number;
}

/** What `POST /api/system/backups/:id/link` answers (T-130b). */
export interface DownloadLink {
  readonly expiresAt: string;
  readonly bytes: number;
  readonly parts: readonly {
    readonly part: number;
    readonly url: string;
    readonly fileName: string;
    readonly bytes: number;
  }[];
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** What each fixed code means, in plain words. */
export const BACKUP_PROBLEMS: Readonly<Record<string, string>> = {
  too_many_parts:
    "This backup is too large to download in parts this small on this server. Ask whoever runs the server to raise PHP's memory_limit, or copy the backup off the server directly.",
  backup_not_configured:
    "No connection for backups is set. Ask whoever runs the server to set OCULUS_BACKUP_DATABASE_URL to the database owner's connection (the one updates use).",
  no_tools:
    "This server has no PostgreSQL backup tools (pg_dump) as new as the database. Until it does, keep your host's own backups (on SiteGround: Site Tools › Security › Backups).",
  tools_too_old:
    "This server's PostgreSQL backup tools are older than the database. Until newer ones are found, keep your host's own backups (on SiteGround: Site Tools › Security › Backups).",
  server_too_old: "The database server is too old to back up.",
  dump_failed: "The database backup tool stopped with an error.",
  write_failed: "The backup couldn't be written to the backup folder (is the disk full?).",
  exists: "A backup with the same name already existed.",
  interrupted: "The backup was stopped before it finished (the server stopped or restarted).",
  heartbeat_lost:
    "The backup was stopped because it lost touch with the database for several minutes, so a second backup could not start beside it.",
  folder_not_absolute: "The backup folder must be a full path (OCULUS_BACKUP_DIR).",
  folder_public:
    "The backup folder is inside a folder the web server serves. Choose one outside public_html.",
  folder_in_files: "The backup folder is inside the stored files' folder. Choose another.",
  folder_in_app: "The backup folder is inside Oculus's own folder. Choose another.",
  folder_link: "The backup folder is a link to another folder. Name the folder itself.",
  folder_not_folder: "Something other than a folder is where the backup folder should be.",
  folder_not_owned: "The backup folder belongs to another account on the server.",
  folder_open:
    "Others on the server can read or change the backup folder. Make it private (chmod 700).",
  folder_shared:
    "Another Oculus install on this account already uses this backup folder, and two installs sharing one would delete each other's backups. Give each install its own folder with OCULUS_BACKUP_DIR (a staging copy needs its own).",
  folder_unusable: "The backup folder can't be made or read.",
  not_enough_space: "There wasn't enough free space on the disk for the backup.",
  failed: "The backup failed.",
};

/** How many parts a backup of `bytes` downloads in here (S-227). */
export function partCount(bytes: number | null, partBytes: number | undefined): number {
  if (bytes === null || partBytes === undefined || partBytes <= 0) return 1;
  return Math.max(1, Math.ceil(bytes / partBytes));
}

const STOPPED: Readonly<Record<string, string>> = {
  stopped: "Stopped.",
  expired: "The download link has run out. Make a new one to carry on.",
  too_many_tries: "This part has been started three times already. Make a new link to carry on.",
  removed: "This backup has been deleted.",
  not_found: "The download link no longer works in this browser. Make a new one to carry on.",
  changed: "The backup changed on the server. Make a new link.",
  part_in_progress: "This part is already being downloaded in another tab.",
};

function size(bytes: number | null): string {
  if (bytes === null) return "";
  if (bytes < 1024 * 1024) return `${String(Math.max(1, Math.round(bytes / 1024)))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function timeText(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

function minuteOf(text: string): number | undefined {
  const m = /^(\d{2}):(\d{2})$/.exec(text);
  if (m === null) return undefined;
  const minute = Number(m[1]) * 60 + Number(m[2]);
  return minute >= 0 && minute < 1440 ? minute : undefined;
}

function scheduleOf(s: BackupsView["settings"]): BackupSchedule {
  return {
    enabled: s.enabled,
    frequency: s.frequency,
    weekday: s.weekday,
    minuteOfDay: s.minuteOfDay,
    timeZone: s.timeZone,
    keep: s.keep,
    kind: s.kind,
  };
}

function outcomeText(run: BackupRunView): string {
  if (run.outcome === null) return "Running…";
  if (run.outcome === "ok") {
    return run.removedAt === null ? `Made, ${size(run.bytes)}` : "Made; deleted as an older one";
  }
  const why = BACKUP_PROBLEMS[run.errorCode ?? "failed"] ?? BACKUP_PROBLEMS.failed;
  return run.outcome === "interrupted" ? `Stopped. ${why ?? ""}` : `Failed. ${why ?? ""}`;
}

export function Backups() {
  const queries = useQueryClient();
  const reauth = useReauthenticated("To change backups");
  const [draft, setDraft] = useState<BackupSchedule>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [saved, setSaved] = useState<string>();
  const [estimate, setEstimate] = useState<FullEstimate>();
  const [download, setDownload] = useState<DownloadLink & { readonly runId: string }>();
  const [fetching, setFetching] = useState<{
    readonly done: number;
    readonly stop: AbortController;
  }>();
  const [fetched, setFetched] = useState<string>();
  const [resume, setResume] = useState<number>();
  const read = useQuery({
    queryKey: BACKUPS_KEY,
    queryFn: () => api<BackupsView>("/api/system/backups"),
  });

  const title = <h2 className={styles.panelTitle}>{t("admin.settings.backups.backups")}</h2>;
  if (read.error instanceof ApiError && read.error.code === "not_permitted") {
    return (
      <>
        {title}
        <Note tone="amber">{t("admin.settings.backups.only_system_managers_can_set")}</Note>
      </>
    );
  }
  if (read.error !== null) {
    return (
      <>
        {title}
        <Note tone="amber" alert>
          {problemText(read.error)}
        </Note>
      </>
    );
  }
  const view = read.data;
  if (view === undefined) {
    return (
      <>
        {title}
        <p className={styles.muted}>{t("admin.settings.backups.loading")}</p>
      </>
    );
  }

  // What the form shows: this person's edits, or the saved schedule.
  const shown: BackupSchedule = draft ?? scheduleOf(view.settings);

  async function send(work: () => Promise<string>) {
    setBusy(true);
    setProblem(undefined);
    setSaved(undefined);
    try {
      await reauth.run(async () => {
        try {
          setSaved(await work());
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setProblem(
            error instanceof ApiError && error.code === "version_conflict"
              ? "Someone else changed the schedule meanwhile. The page shows theirs now; make your change again."
              : problemText(error),
          );
          if (error instanceof ApiError && error.code === "version_conflict") setDraft(undefined);
        } finally {
          await queries.invalidateQueries({ queryKey: BACKUPS_KEY });
        }
      });
    } finally {
      setBusy(false);
    }
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy || view === undefined) return;
    const version = view.settings.version;
    const sending = shown;
    void send(async () => {
      await api("/api/system/backups", {
        method: "PUT",
        body: sending,
        ...(version === 0 ? {} : { ifMatch: version }),
      });
      setDraft(undefined);
      return sending.enabled ? "Saved. Backups run on this schedule." : "Saved. Backups are off.";
    });
  }

  function backUpNow() {
    void send(async () => {
      await api("/api/system/backups/run", { body: { kind: shown.kind } });
      return "Asked for. The background job makes the backup within a few minutes; it appears below.";
    });
  }

  function workOutSize() {
    setEstimate(undefined);
    setProblem(undefined);
    void api<BackupsView & { readonly estimate: FullEstimate }>(
      "/api/system/backups?estimate=full",
    ).then(
      (answer) => {
        setEstimate(answer.estimate);
      },
      (error: unknown) => {
        setProblem(problemText(error));
      },
    );
  }

  /** Fetches every part, one after another, into a folder or as downloads (S-227). */
  function downloadAll(link: DownloadLink, from: number) {
    const stop = new AbortController();
    setFetched(undefined);
    setResume(undefined);
    void (async () => {
      let save: SavePart = saveAsDownload;
      const pick = folderPicker();
      if (pick !== undefined) {
        try {
          save = saveIntoFolder(await pick());
        } catch {
          return; // The person closed the folder picker.
        }
      }
      setFetching({ done: from - 1, stop });
      try {
        await downloadParts(link.parts, save, {
          signal: stop.signal,
          from,
          progress: (done) => {
            setFetching({ done, stop });
          },
        });
        setFetched(`All ${String(link.parts.length)} parts are saved.`);
      } catch (error) {
        const at = error instanceof PartsStopped ? error : new PartsStopped("failed", from);
        setFetched(
          `${STOPPED[at.code] ?? "A part couldn't be downloaded."} Parts before part ${String(at.part)} are saved; to carry on, choose "Carry on from part ${String(at.part)}".`,
        );
        setResume(at.part);
      } finally {
        setFetching(undefined);
      }
    })();
  }
  function getLink(runId: string) {
    setDownload(undefined);
    setFetched(undefined);
    setResume(undefined);
    void send(async () => {
      const link = await api<DownloadLink>(
        `/api/system/backups/${encodeURIComponent(runId)}/link`,
        {
          body: {},
        },
      );
      setDownload({ ...link, runId });
      return "Download link made. Start it within 15 minutes; it then works for 6 hours, in this browser only. A part that stops halfway can be downloaded again (each part up to three times).";
    });
  }

  const set = (change: Partial<BackupSchedule>) => {
    setDraft({ ...shown, ...change });
  };
  const folderProblem =
    view.config.folderProblem === null ? undefined : BACKUP_PROBLEMS[view.config.folderProblem];

  return (
    <>
      <div>
        {title}
        <p>{t("admin.settings.backups.a_backup_is_a_copy")}</p>
      </div>

      <div aria-live="polite">
        {saved === undefined ? null : <Note tone="green">{saved}</Note>}
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
      </div>

      {view.config.connection ? null : (
        <Note tone="amber">{BACKUP_PROBLEMS.backup_not_configured}</Note>
      )}
      {folderProblem === undefined ? null : <Note tone="amber">{folderProblem}</Note>}

      {reauth.form}

      <section className={styles.panel} aria-labelledby="backup-schedule">
        <h2 id="backup-schedule" className={styles.panelTitle}>
          {t("admin.settings.backups.schedule")}
        </h2>
        <form onSubmit={save}>
          <div className={styles.label}>
            <label>
              <input
                type="checkbox"
                checked={shown.enabled}
                onChange={(event: ChangeEvent<HTMLInputElement>) => {
                  set({ enabled: event.target.checked });
                }}
              />{" "}
              Make backups on a schedule
            </label>
          </div>
          <div className={styles.label}>
            <label htmlFor="backup-frequency">{t("admin.settings.backups.how_often")}</label>
            <select
              id="backup-frequency"
              value={shown.frequency}
              onChange={(event: ChangeEvent<HTMLSelectElement>) => {
                set({ frequency: event.target.value === "weekly" ? "weekly" : "daily" });
              }}
            >
              <option value="daily">{t("admin.settings.backups.every_day")}</option>
              <option value="weekly">{t("admin.settings.backups.every_week")}</option>
            </select>
          </div>
          {shown.frequency === "weekly" ? (
            <div className={styles.label}>
              <label htmlFor="backup-weekday">{t("admin.settings.backups.on")}</label>
              <select
                id="backup-weekday"
                value={shown.weekday}
                onChange={(event: ChangeEvent<HTMLSelectElement>) => {
                  set({ weekday: Number(event.target.value) });
                }}
              >
                {WEEKDAYS.map((day, i) => (
                  <option key={day} value={i}>
                    {day}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className={styles.label}>
            <label htmlFor="backup-time">At ({shown.timeZone})</label>
            <input
              id="backup-time"
              type="time"
              value={timeText(shown.minuteOfDay)}
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                const minute = minuteOf(event.target.value);
                if (minute !== undefined) set({ minuteOfDay: minute });
              }}
            />
          </div>
          <div className={styles.label}>
            <label htmlFor="backup-zone">{t("admin.settings.backups.time_zone")}</label>
            <input
              id="backup-zone"
              value={shown.timeZone}
              maxLength={64}
              spellCheck={false}
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                set({ timeZone: event.target.value.trim() });
              }}
            />
          </div>
          <div className={styles.label}>
            <label htmlFor="backup-kind">{t("admin.settings.backups.what_to_back_up")}</label>
            <select
              id="backup-kind"
              value={shown.kind}
              onChange={(event: ChangeEvent<HTMLSelectElement>) => {
                set({ kind: event.target.value === "full" ? "full" : "database" });
              }}
            >
              <option value="database">
                {t("admin.settings.backups.the_database_records_people_settings")}
              </option>
              <option value="full">
                {t("admin.settings.backups.everything_the_database_and_every")}
              </option>
            </select>
          </div>
          {shown.kind === "full" ? (
            <p className={styles.muted}>
              {t("admin.settings.backups.a_full_backup_also_holds")}{" "}
              <Button variant="link" isDisabled={busy} onPress={workOutSize}>
                {t("admin.settings.backups.work_out_its_size_now")}
              </Button>
            </p>
          ) : null}
          {estimate === undefined ? null : (
            <Note
              tone={
                estimate.freeBytes !== null && estimate.freeBytes < estimate.bytes * 1.1
                  ? "amber"
                  : "blue"
              }
            >
              A full backup now would be{" "}
              {estimate.partial === 1
                ? t("admin.settings.backups.at_least")
                : t("admin.settings.backups.about")}{" "}
              {size(estimate.bytes)} ({String(estimate.files)} stored file
              {estimate.files === 1 ? "" : t("admin.settings.backups.s")}).
              {estimate.freeBytes === null
                ? ""
                : ` The backup folder's disk has ${size(estimate.freeBytes)} free${estimate.freeBytes < estimate.bytes * 1.1 ? ": not enough, so it would be refused." : "."}`}
            </Note>
          )}
          <div className={styles.label}>
            <label htmlFor="backup-keep">
              {t("admin.settings.backups.backups_to_keep_the_oldest")}
            </label>
            <input
              id="backup-keep"
              type="number"
              min={1}
              max={60}
              value={shown.keep}
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                const n = Number(event.target.value);
                if (Number.isInteger(n) && n >= 1 && n <= 60) set({ keep: n });
              }}
            />
          </div>
          <p className={styles.muted}>
            {view.settings.enabled && view.next !== null
              ? `The next backup is due ${when(view.next)}.`
              : t("admin.settings.backups.backups_are_off")}{" "}
            Backups go to {view.config.dir}.
          </p>
          <div className={styles.actions}>
            <Button type="submit" variant="dark" isDisabled={busy}>
              {t("admin.settings.backups.save_the_schedule")}
            </Button>
            <Button variant="secondary" isDisabled={busy} onPress={backUpNow}>
              {t("admin.settings.backups.back_up_now")}
            </Button>
          </div>
          {view.settings.requestedAt === null ? null : (
            <p className={styles.muted}>{t("admin.settings.backups.a_backup_asked_for_is")}</p>
          )}
        </form>
      </section>

      <section className={styles.panel} aria-labelledby="backup-list">
        <h2 id="backup-list" className={styles.panelTitle}>
          {t("admin.settings.backups.latest_backups")}
        </h2>
        {view.runs.length === 0 ? (
          <p className={styles.muted}>{t("admin.settings.backups.no_backups_yet")}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th scope="col">{t("admin.settings.backups.started")}</th>
                <th scope="col">{t("admin.settings.backups.why")}</th>
                <th scope="col">{t("admin.settings.backups.result")}</th>
                <th scope="col">
                  <span className={styles.muted}>{t("admin.settings.backups.download")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {view.runs.map((run) => (
                <tr key={run.id}>
                  <td>{when(run.startedAt)}</td>
                  <td>
                    {run.scheduledFor === null
                      ? t("admin.settings.backups.asked_for")
                      : t("admin.settings.backups.on_the_schedule")}
                  </td>
                  <td>{outcomeText(run)}</td>
                  <td>
                    {run.outcome === "ok" && run.removedAt === null ? (
                      <Button
                        variant="link"
                        isDisabled={busy}
                        onPress={() => {
                          getLink(run.id);
                        }}
                      >
                        {t("admin.settings.backups.download")}
                      </Button>
                    ) : null}
                    {run.outcome === "ok" &&
                    run.removedAt === null &&
                    partCount(run.bytes, view.partBytes) > 1 ? (
                      <span className={styles.muted}>
                        {" "}
                        in {String(partCount(run.bytes, view.partBytes))} parts
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {download === undefined ? null : (
          <div aria-live="polite">
            <p>
              {download.parts.length === 1
                ? t("admin.settings.backups.download_the_backup")
                : `This backup is in ${String(download.parts.length)} parts. Keep them all together in one folder; npm run restore puts them back together`}{" "}
              (start before {when(download.expiresAt)}; the link then works for 6 hours)
            </p>
            {download.parts.length === 1 ? null : (
              <p>
                {fetching === undefined ? (
                  <>
                    <Button
                      isDisabled={busy}
                      onPress={() => {
                        downloadAll(download, 1);
                      }}
                    >
                      {`Download all ${String(download.parts.length)} parts`}
                    </Button>{" "}
                    {resume === undefined ? null : (
                      <Button
                        variant="secondary"
                        isDisabled={busy}
                        onPress={() => {
                          downloadAll(download, resume);
                        }}
                      >
                        {`Carry on from part ${String(resume)}`}
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    <span role="status">
                      {`Downloading: ${String(fetching.done)} of ${String(download.parts.length)} parts saved.`}
                    </span>{" "}
                    <Button
                      variant="secondary"
                      onPress={() => {
                        fetching.stop.abort();
                      }}
                    >
                      {t("admin.settings.backups.stop")}
                    </Button>
                  </>
                )}
              </p>
            )}
            {fetched === undefined ? null : <p role="status">{fetched}</p>}
            {download.parts.length === 1 ? null : (
              <p className={styles.muted}>
                {t("admin.settings.backups.this_page_fetches_the_parts")}
              </p>
            )}
            <details open={download.parts.length <= 10}>
              <summary>
                {download.parts.length === 1
                  ? t("admin.settings.backups.the_download")
                  : `Or one part at a time (${String(download.parts.length)} links)`}
              </summary>
              <ul>
                {download.parts.map((p) => (
                  <li key={p.part}>
                    <a href={p.url} download={p.fileName}>
                      {p.fileName}
                    </a>{" "}
                    <span className={styles.muted}>{size(p.bytes)}</span>
                  </li>
                ))}
              </ul>
            </details>
            <p className={styles.muted}>
              {t("admin.settings.backups.a_backup_holds_every_private")}
            </p>
          </div>
        )}
      </section>
    </>
  );
}
