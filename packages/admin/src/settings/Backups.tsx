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
import { BackupOwner, type BackupOwnerView } from "./BackupOwner";
import { BackupInProgress, type BackupAction, type BackupProgressView } from "./BackupInProgress";
import { size } from "./backupSize";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";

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
  readonly outcome: "ok" | "failed" | "interrupted" | "cancelled" | null;
  readonly fileName: string | null;
  readonly bytes: number | null;
  readonly errorCode: string | null;
  readonly removedAt: string | null;
  /** The backup being made: how far it is and what was asked of it (S-3190). */
  readonly progress?: BackupProgressView | null;
  readonly asked?: BackupAction | null;
  readonly pausedAt?: string | null;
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
    /** The saved database owner's sign-in (S-3750); null where the server sets a connection itself. */
    readonly owner?: BackupOwnerView | null;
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

const WEEKDAYS = () => [
  t("admin.settings.backups.sunday"),
  t("admin.settings.backups.monday"),
  t("admin.settings.backups.tuesday"),
  t("admin.settings.backups.wednesday"),
  t("admin.settings.backups.thursday"),
  t("admin.settings.backups.friday"),
  t("admin.settings.backups.saturday"),
];

/** What each fixed code means, in plain words. */
export const BACKUP_PROBLEMS: Readonly<Record<string, string>> = {
  get too_many_parts() {
    return t("admin.settings.backups.this_backup_is_too_large_to");
  },
  get backup_not_configured() {
    return t("admin.settings.backups.no_connection_for_backups_is_set");
  },
  get no_tools() {
    return t("admin.settings.backups.this_server_has_no_postgre_sql");
  },
  get tools_too_old() {
    return t("admin.settings.backups.this_server_s_postgre_sql_backup");
  },
  get server_too_old() {
    return t("admin.settings.backups.the_database_server_is_too_old");
  },
  get dump_failed() {
    return t("admin.settings.backups.the_database_backup_tool_stopped_with");
  },
  get write_failed() {
    return t("admin.settings.backups.the_backup_couldn_t_be_written");
  },
  get exists() {
    return t("admin.settings.backups.a_backup_with_the_same_name");
  },
  get interrupted() {
    return t("admin.settings.backups.the_backup_was_stopped_before_it");
  },
  get heartbeat_lost() {
    return t("admin.settings.backups.the_backup_was_stopped_because_it");
  },
  get paused_too_long() {
    return t("admin.settings.backups.the_backup_was_paused_too_long");
  },
  get folder_not_absolute() {
    return t("admin.settings.backups.the_backup_folder_must_be_a");
  },
  get folder_public() {
    return t("admin.settings.backups.the_backup_folder_is_inside_a");
  },
  get folder_in_files() {
    return t("admin.settings.backups.the_backup_folder_is_inside_the");
  },
  get folder_in_app() {
    return t("admin.settings.backups.the_backup_folder_is_inside_oculus");
  },
  get folder_link() {
    return t("admin.settings.backups.the_backup_folder_is_a_link");
  },
  get folder_not_folder() {
    return t("admin.settings.backups.something_other_than_a_folder_is");
  },
  get folder_not_owned() {
    return t("admin.settings.backups.the_backup_folder_belongs_to_another");
  },
  get folder_open() {
    return t("admin.settings.backups.others_on_the_server_can_read");
  },
  get folder_shared() {
    return t("admin.settings.backups.another_oculus_install_on_this_account");
  },
  get folder_unusable() {
    return t("admin.settings.backups.the_backup_folder_can_t_be");
  },
  get files_missing() {
    return t("admin.settings.backups.the_files_folder_isn_t_there");
  },
  get not_enough_space() {
    return t("admin.settings.backups.there_wasn_t_enough_free_space");
  },
  get saved_sign_in_gone() {
    return t("admin.settings.backup_owner.gone");
  },
  get saved_sign_in_refused() {
    return t("admin.settings.backup_owner.refused");
  },
  get failed() {
    return t("admin.settings.backups.the_backup_failed");
  },
};

/** How many parts a backup of `bytes` downloads in here (S-227). */
export function partCount(bytes: number | null, partBytes: number | undefined): number {
  if (bytes === null || partBytes === undefined || partBytes <= 0) return 1;
  return Math.max(1, Math.ceil(bytes / partBytes));
}

const STOPPED: Readonly<Record<string, string>> = {
  get stopped() {
    return t("admin.settings.backups.stopped");
  },
  get expired() {
    return t("admin.settings.backups.the_download_link_has_run_out");
  },
  get too_many_tries() {
    return t("admin.settings.backups.this_part_has_been_started_three");
  },
  get removed() {
    return t("admin.settings.backups.this_backup_has_been_deleted");
  },
  get not_found() {
    return t("admin.settings.backups.the_download_link_no_longer_works");
  },
  get changed() {
    return t("admin.settings.backups.the_backup_changed_on_the_server");
  },
  get part_in_progress() {
    return t("admin.settings.backups.this_part_is_already_being_downloaded");
  },
};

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
  if (run.outcome === null) {
    return run.pausedAt != null && run.asked !== "resume"
      ? t("admin.settings.backups.paused")
      : t("admin.settings.backups.running");
  }
  if (run.outcome === "cancelled") return t("admin.settings.backups.stopped_by_a_person");
  if (run.outcome === "ok") {
    return run.removedAt === null
      ? t("admin.settings.backups.made_bytes", { bytes: size(run.bytes) })
      : t("admin.settings.backups.made_deleted_as_an_older_one");
  }
  const why = BACKUP_PROBLEMS[run.errorCode ?? "failed"] ?? BACKUP_PROBLEMS.failed;
  return run.outcome === "interrupted"
    ? t("admin.settings.backups.stopped_why", { why: why ?? "" })
    : t("admin.settings.backups.failed_why", { why: why ?? "" });
}

/** How often the tab looks again while a backup is made or waited for. */
export const WATCH_MS = 5000;

export function Backups() {
  const queries = useQueryClient();
  const reauth = useReauthenticated(t("admin.settings.backups.to_change_backups"));
  const [draft, setDraft] = useState<BackupSchedule>();
  // The number to keep as typed, while it isn't a number yet (S-1865).
  const [keepText, setKeepText] = useState<string>();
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
    // Only while there is something to watch, and only while the page is seen.
    refetchInterval: (query) => {
      const now = query.state.data;
      if (now === undefined) return false;
      const paused = now.runs.some(
        (r) => r.outcome === null && r.pausedAt != null && r.asked == null,
      );
      const watched = now.settings.requestedAt !== null || now.runs.some((r) => r.outcome === null);
      return watched && !paused ? WATCH_MS : false;
    },
  });

  const title = (
    <SettingsTitle className={styles.panelTitle}>
      {t("admin.settings.backups.backups")}
    </SettingsTitle>
  );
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

  async function send(
    work: () => Promise<string>,
    words: (error: unknown) => string = problemText,
  ) {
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
              ? t("admin.settings.backups.someone_else_changed_the_schedule_meanwhile")
              : error instanceof ApiError && error.code === "not_running"
                ? t("admin.settings.backups.the_backup_has_ended_already")
                : words(error),
          );
          if (error instanceof ApiError && error.code === "version_conflict") {
            setDraft(undefined);
            setKeepText(undefined);
          }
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
    if (busy || view === undefined || keepText !== undefined) return;
    const version = view.settings.version;
    const sending = shown;
    void send(async () => {
      await api("/api/system/backups", {
        method: "PUT",
        body: sending,
        ...(version === 0 ? {} : { ifMatch: version }),
      });
      setDraft(undefined);
      return sending.enabled
        ? t("admin.settings.backups.saved_backups_run_on_this_schedule")
        : t("admin.settings.backups.saved_backups_are_off");
    });
  }

  function backUpNow() {
    void send(async () => {
      await api("/api/system/backups/run", { body: { kind: shown.kind } });
      return t("admin.settings.backups.asked_for_the_background_job_makes");
    });
  }

  /** Asks for the backup being made to be paused, carried on or stopped (S-3190). */
  function ask(runId: string, action: BackupAction) {
    void send(async () => {
      await api(`/api/system/backups/${encodeURIComponent(runId)}/ask`, { body: { action } });
      return action === "pause"
        ? t("admin.settings.backups.asked_to_pause")
        : action === "resume"
          ? t("admin.settings.backups.asked_to_carry_on")
          : t("admin.settings.backups.asked_to_stop");
    });
  }

  function withdraw() {
    void send(async () => {
      const { withdrawn } = await api<{ withdrawn: boolean }>("/api/system/backups/run", {
        method: "DELETE",
      });
      return withdrawn
        ? t("admin.settings.backups.the_request_is_taken_back")
        : t("admin.settings.backups.the_backup_has_started_already");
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
        setFetched(
          t("admin.settings.backups.all_parts_number_parts_are_saved", {
            parts: link.parts.length,
          }),
        );
      } catch (error) {
        const at = error instanceof PartsStopped ? error : new PartsStopped("failed", from);
        setFetched(
          t("admin.settings.backups.code_parts_before_part_part_are", {
            code: STOPPED[at.code] ?? t("admin.settings.backups.a_part_couldn_t_be_downloaded"),
            part: at.part,
          }),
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
      return t("admin.settings.backups.download_link_made_start_it_within");
    });
  }

  const set = (change: Partial<BackupSchedule>) => {
    setDraft({ ...shown, ...change });
  };
  // Where the server can't keep a sign-in, only its own setting helps.
  const offered = view.config.owner?.canSave === true ? view.config.owner : undefined;
  const unfinished = view.runs.find((r) => r.outcome === null);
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

      {view.config.connection || offered !== undefined ? null : (
        <Note tone="amber">{BACKUP_PROBLEMS.backup_not_configured}</Note>
      )}
      {folderProblem === undefined ? null : <Note tone="amber">{folderProblem}</Note>}

      {reauth.form}

      {offered === undefined ? null : <BackupOwner view={offered} busy={busy} send={send} />}

      {unfinished === undefined ? null : (
        <BackupInProgress
          key={unfinished.id}
          run={unfinished}
          busy={busy}
          onAsk={(action) => {
            ask(unfinished.id, action);
          }}
        />
      )}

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
              {t("admin.settings.backups.make_backups_on_a_schedule")}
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
                {WEEKDAYS().map((day, i) => (
                  <option key={day} value={i}>
                    {day}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className={styles.label}>
            <label htmlFor="backup-time">
              {t("admin.settings.backups.at_time_zone", { timeZone: shown.timeZone })}
            </label>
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
              {t("admin.settings.backups.a_full_backup_now_would_be", {
                partial: estimate.partial,
                bytes: size(estimate.bytes),
                files: estimate.files,
                what:
                  estimate.freeBytes === null
                    ? ""
                    : ` ${t("admin.settings.backups.the_backup_folder_s_disk_has", { freeBytes: size(estimate.freeBytes), what: estimate.freeBytes < estimate.bytes * 1.1 ? `: ${t("admin.settings.backups.not_enough_so_it_would_be")}` : "." })}`,
              })}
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
              required
              value={keepText ?? shown.keep}
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                const n = Number(event.target.value);
                const good = Number.isInteger(n) && n >= 1 && n <= 60;
                setKeepText(good ? undefined : event.target.value);
                if (good) set({ keep: n });
              }}
            />
          </div>
          <p className={styles.muted}>
            {t("admin.settings.backups.what_backups_go_to_dir", {
              what:
                view.settings.enabled && view.next !== null
                  ? t("admin.settings.backups.the_next_backup_is_due_next", {
                      next: when(view.next),
                    })
                  : t("admin.settings.backups.backups_are_off"),
              dir: view.config.dir,
            })}{" "}
            {t("admin.settings.backups.one_that_fails_is_tried_again")}
          </p>
          <div className={styles.actions}>
            <Button type="submit" variant="primary" isDisabled={busy || keepText !== undefined}>
              {t("admin.settings.backups.save_the_schedule")}
            </Button>
            <Button variant="secondary" isDisabled={busy} onPress={backUpNow}>
              {t("admin.settings.backups.back_up_now")}
            </Button>
          </div>
          {view.settings.requestedAt === null ? null : (
            <p className={styles.muted}>
              {t("admin.settings.backups.a_backup_asked_for_is")}{" "}
              <Button variant="link" isDisabled={busy} onPress={withdraw}>
                {t("admin.settings.backups.take_it_back")}
              </Button>
            </p>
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
                        {t("admin.settings.backups.in_bytes_number_parts", {
                          bytes: partCount(run.bytes, view.partBytes),
                        })}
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
              {t("admin.settings.backups.this_backup_is_in_n_parts", {
                count: download.parts.length,
                expiresAt: when(download.expiresAt),
              })}
            </p>
            {download.parts.length === 1 ? null : (
              <p>
                {fetching === undefined ? (
                  <>
                    <Button
                      variant="secondary"
                      isDisabled={busy}
                      onPress={() => {
                        downloadAll(download, 1);
                      }}
                    >
                      {t("admin.settings.backups.download_all_parts_number_parts", {
                        parts: download.parts.length,
                      })}
                    </Button>{" "}
                    {resume === undefined ? null : (
                      <Button
                        variant="secondary"
                        isDisabled={busy}
                        onPress={() => {
                          downloadAll(download, resume);
                        }}
                      >
                        {t("admin.settings.backups.carry_on_from_part_resume", { resume })}
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    <span role="status">
                      {t("admin.settings.backups.downloading_done_of_parts_number_parts", {
                        done: fetching.done,
                        parts: download.parts.length,
                      })}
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
                {t("admin.settings.backups.or_one_part_at_a_time", {
                  count: download.parts.length,
                })}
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
