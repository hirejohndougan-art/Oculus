/**
 * Clean up removed files (S-052, D-086; system managers): what is waiting
 * to be freed and its size, and a button that runs one step of the purge.
 * The server decides everything (the lease, both clocks, whether a copy is
 * still in use anywhere); this screen shows its answers. The status is the
 * server's dry run (`GET /api/system/files/cleanup`), which changes
 * nothing. Running a step asks for the password and a code again
 * (`reauthentication_required`), shown in the page, as inviting does. Every
 * step is written to the change log.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { useReauthenticated } from "../people/Reauth";
import styles from "../people/People.module.css";
import { t as tr, t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";

export const CLEANUP_KEY = ["system", "files", "cleanup"] as const;

interface Totals {
  readonly files: number;
  readonly bytes: number;
}

export interface CleanupStatus {
  readonly available: boolean;
  readonly problem?: string;
  readonly dryRun?: boolean;
  readonly trashed?: Totals;
  readonly deleted?: Totals;
  readonly restored?: Totals;
  readonly waiting?: Totals;
  readonly stuck?: Totals;
  readonly stopped?: "lease_expired" | "lease_lost";
}

const PROBLEMS: Readonly<Record<string, string>> = {
  get no_store() {
    return t("admin.settings.file_cleanup.no_files_folder_is_set_up");
  },
  get not_bound() {
    return t("admin.settings.file_cleanup.the_files_folder_hasn_t_been");
  },
  get other_install() {
    return t("admin.settings.file_cleanup.the_files_folder_belongs_to_another");
  },
  get lease_mismatch() {
    return t("admin.settings.file_cleanup.another_database_is_using_the_files");
  },
  get identity_changed() {
    return t("admin.settings.file_cleanup.the_files_folder_names_another_database");
  },
  get identity_unknown() {
    return t("admin.settings.file_cleanup.oculus_can_t_read_this_database");
  },
  get lease_busy() {
    return t("admin.settings.file_cleanup.something_else_is_working_on_the");
  },
  get epoch_moving() {
    return t("admin.settings.file_cleanup.folder_used_lately");
  },
  get mtime_unreliable() {
    return t("admin.settings.file_cleanup.the_disk_the_files_folder_is");
  },
};

/** Those the person can put right here, by saying no other Oculus uses the folder (S-3374). */
const CAN_ADOPT: ReadonlySet<string> = new Set(["lease_mismatch"]);

function size(bytes: number): string {
  if (bytes === 0) return t("admin.settings.file_cleanup.nothing");
  if (bytes < 1024 * 1024)
    return t("admin.settings.file_cleanup.value_kb", {
      value: Math.max(1, Math.round(bytes / 1024)),
    });
  if (bytes < 1024 * 1024 * 1024)
    return t("admin.settings.file_cleanup.to_fixed_mb", {
      toFixed: (bytes / (1024 * 1024)).toFixed(1),
    });
  return t("admin.settings.file_cleanup.to_fixed_gb", {
    toFixed: (bytes / (1024 * 1024 * 1024)).toFixed(1),
  });
}

function files(t: Totals | undefined): string {
  const n = t?.files ?? 0;
  return tr("admin.settings.file_cleanup.n_files_bytes", { n, bytes: size(t?.bytes ?? 0) });
}

export function FileCleanup() {
  const queries = useQueryClient();
  const reauth = useReauthenticated(t("admin.settings.file_cleanup.to_clean_up_removed_files"));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [done, setDone] = useState<CleanupStatus>();
  const [adopted, setAdopted] = useState(false);
  const status = useQuery({
    queryKey: CLEANUP_KEY,
    queryFn: () => api<CleanupStatus>("/api/system/files/cleanup"),
  });

  const title = (
    <SettingsTitle className={styles.panelTitle}>
      {t("admin.settings.file_cleanup.clean_up_removed_files")}
    </SettingsTitle>
  );
  if (status.error instanceof ApiError && status.error.code === "not_permitted") {
    return (
      <>
        {title}
        <Note tone="amber">{t("admin.settings.file_cleanup.only_system_managers_can_clean")}</Note>
      </>
    );
  }
  if (status.error !== null) {
    return (
      <>
        {title}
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
        {title}
        <p className={styles.muted}>{t("admin.settings.file_cleanup.loading")}</p>
      </>
    );
  }

  async function run(send: () => Promise<void>) {
    setBusy(true);
    setProblem(undefined);
    setDone(undefined);
    setAdopted(false);
    try {
      await reauth.run(async () => {
        try {
          await send();
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setProblem(
            error instanceof ApiError && Object.hasOwn(PROBLEMS, error.code)
              ? PROBLEMS[error.code]
              : problemText(error),
          );
        } finally {
          await queries.invalidateQueries({ queryKey: CLEANUP_KEY });
        }
      });
    } finally {
      setBusy(false);
    }
  }

  const runStep = () =>
    run(async () => {
      setDone(await api<CleanupStatus>("/api/system/files/cleanup", { body: {} }));
    });
  const adopt = () =>
    run(async () => {
      await api("/api/system/files/adopt", { body: {} });
      setAdopted(true);
    });

  const nothingToDo =
    (s.trashed?.files ?? 0) === 0 &&
    (s.deleted?.files ?? 0) === 0 &&
    (s.restored?.files ?? 0) === 0;

  return (
    <>
      <div>
        {title}
        <p>{t("admin.settings.file_cleanup.when_a_file_is_removed")}</p>
      </div>

      <div aria-live="polite">
        {done === undefined ? null : (
          <Note tone="green">
            {t("admin.settings.file_cleanup.done_moved_to_the_trash_trashed", {
              trashed: files(done.trashed),
              deleted: files(done.deleted),
              restored: files(done.restored),
              what:
                done.stopped === undefined
                  ? ""
                  : t("admin.settings.file_cleanup.it_stopped_early_run_it"),
            })}
          </Note>
        )}
        {adopted ? (
          <Note tone="green">{t("admin.settings.file_cleanup.folder_is_its_own_again")}</Note>
        ) : null}
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
      </div>

      {reauth.form}

      {!s.available ? (
        <>
          <Note tone="amber">
            {PROBLEMS[s.problem ?? ""] ?? t("admin.settings.file_cleanup.removed_files_can_t_be")}
          </Note>
          {CAN_ADOPT.has(s.problem ?? "") ? (
            <div className={styles.actions}>
              <Button variant="secondary" isDisabled={busy} onPress={() => void adopt()}>
                {t("admin.settings.file_cleanup.only_oculus_using_it")}
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <section className={styles.panel} aria-labelledby="cleanup-waiting">
          <h2 id="cleanup-waiting" className={styles.panelTitle}>
            {t("admin.settings.file_cleanup.what_is_waiting")}
          </h2>
          <dl>
            <dt>{t("admin.settings.file_cleanup.ready_to_move_to_the")}</dt>
            <dd>{files(s.trashed)}</dd>
            <dt>{t("admin.settings.file_cleanup.ready_to_delete_from_the")}</dt>
            <dd>{files(s.deleted)}</dd>
            <dt>{t("admin.settings.file_cleanup.in_the_trash_waiting_for")}</dt>
            <dd>{files(s.waiting)}</dd>
            {(s.stuck?.files ?? 0) === 0 ? null : (
              <>
                <dt>{t("admin.settings.file_cleanup.stuck_in_the_trash_left")}</dt>
                <dd>{files(s.stuck)}</dd>
              </>
            )}
            {(s.restored?.files ?? 0) === 0 ? null : (
              <>
                <dt>{t("admin.settings.file_cleanup.to_put_back_from_the")}</dt>
                <dd>{files(s.restored)}</dd>
              </>
            )}
          </dl>
          <div className={styles.actions}>
            <Button
              variant="primary"
              isDisabled={busy || nothingToDo}
              onPress={() => void runStep()}
            >
              {t("admin.settings.file_cleanup.run_a_clean_up_step")}
            </Button>
          </div>
          {nothingToDo ? (
            <p className={styles.muted}>
              {t("admin.settings.file_cleanup.nothing_can_be_cleaned_up")}
            </p>
          ) : null}
        </section>
      )}
    </>
  );
}
