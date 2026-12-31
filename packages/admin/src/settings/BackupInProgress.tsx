/**
 * Settings › Backups: the backup being made (S-3190). What it is doing, how
 * far it is, and Pause, Carry on and Stop. The background job does each:
 * within seconds while it is at work, at its next run for a paused one.
 */
import { useState } from "react";
import { t } from "../i18n";
import { Button } from "../components/ui";
import people from "../people/People.module.css";
import { when } from "../people/types";
import styles from "./BackupInProgress.module.css";
import { size } from "./backupSize";

export type BackupAction = "pause" | "resume" | "stop";

export interface BackupProgressView {
  readonly step: "database" | "files" | "finishing";
  readonly filesDone: number;
  readonly filesTotal: number | null;
  readonly bytesDone: number;
  readonly bytesTotal: number | null;
}

export interface UnfinishedRun {
  readonly id: string;
  readonly kind: "database" | "full";
  readonly startedAt: string;
  readonly progress?: BackupProgressView | null;
  readonly asked?: BackupAction | null;
  readonly pausedAt?: string | null;
}

/** How far it is, 0 to 100 and never 100 before it is finished; undefined while that isn't known. */
export function percentDone(progress: BackupProgressView | null | undefined): number | undefined {
  if (progress == null || progress.step === "database") return undefined;
  const total = progress.bytesTotal ?? 0;
  if (total <= 0) return undefined;
  return Math.min(99, Math.floor((progress.bytesDone / total) * 100));
}

function stepText(run: UnfinishedRun): string {
  if (run.asked === "stop") return t("admin.settings.backups.stopping");
  if (run.asked === "resume") return t("admin.settings.backups.carries_on_within_minutes");
  if (run.pausedAt != null) return t("admin.settings.backups.paused");
  if (run.asked === "pause") {
    return run.progress?.step === "files"
      ? t("admin.settings.backups.pausing")
      : t("admin.settings.backups.pausing_after_the_database");
  }
  switch (run.progress?.step) {
    case "database":
      return t("admin.settings.backups.copying_the_database");
    case "files":
      return t("admin.settings.backups.copying_the_files");
    case "finishing":
      return t("admin.settings.backups.finishing");
    default:
      return t("admin.settings.backups.starting");
  }
}

function amountText(progress: BackupProgressView): string {
  if (progress.filesTotal === null || progress.bytesTotal === null) {
    return t("admin.settings.backups.size_so_far", { size: size(progress.bytesDone) });
  }
  return t("admin.settings.backups.files_and_size_so_far", {
    percent: percentDone(progress) ?? 0,
    files: progress.filesDone,
    total: progress.filesTotal,
    size: size(progress.bytesDone),
    whole: size(progress.bytesTotal),
  });
}

export function BackupInProgress({
  run,
  busy,
  onAsk,
}: {
  readonly run: UnfinishedRun;
  readonly busy: boolean;
  readonly onAsk: (action: BackupAction) => void;
}) {
  const [stopping, setStopping] = useState(false);
  const percent = percentDone(run.progress);
  const paused = run.pausedAt != null && run.asked !== "resume";
  const ending = run.asked === "stop";
  const step = stepText(run);
  return (
    <section className={people.panel} aria-labelledby="backup-progress">
      <h2 id="backup-progress" className={people.panelTitle}>
        {run.kind === "full"
          ? t("admin.settings.backups.a_full_backup_is_being_made")
          : t("admin.settings.backups.a_database_backup_is_being_made")}
      </h2>
      <p role="status">{step}</p>
      {percent === undefined ? null : (
        <progress
          className={styles.bar}
          aria-label={t("admin.settings.backups.how_far_the_backup_is")}
          max={100}
          value={percent}
        />
      )}
      {run.progress == null ? null : <p>{amountText(run.progress)}</p>}
      <p className={people.muted}>
        {t("admin.settings.backups.started_at", { when: when(run.startedAt) })}{" "}
        {paused
          ? t("admin.settings.backups.paused_for_a_day_at_most")
          : t("admin.settings.backups.you_can_leave_this_page")}
      </p>
      {ending ? null : stopping ? (
        <div role="group" aria-label={t("admin.settings.backups.stop_this_backup")}>
          <p>{t("admin.settings.backups.stop_deletes_what_was_made")}</p>
          <div className={people.actions}>
            <Button
              variant="primary"
              isDisabled={busy}
              onPress={() => {
                setStopping(false);
                onAsk("stop");
              }}
            >
              {t("admin.settings.backups.stop_and_delete")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setStopping(false);
              }}
            >
              {t("admin.settings.backups.keep_going")}
            </Button>
          </div>
        </div>
      ) : (
        <div className={people.actions}>
          {run.kind !== "full" ? null : paused || run.asked === "pause" ? (
            <Button
              variant="primary"
              isDisabled={busy}
              onPress={() => {
                onAsk("resume");
              }}
            >
              {t("admin.settings.backups.carry_on")}
            </Button>
          ) : (
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                onAsk("pause");
              }}
            >
              {t("admin.settings.backups.pause")}
            </Button>
          )}
          <Button
            variant="secondary"
            isDisabled={busy}
            onPress={() => {
              setStopping(true);
            }}
          >
            {t("admin.settings.backups.stop")}
          </Button>
        </div>
      )}
    </section>
  );
}
