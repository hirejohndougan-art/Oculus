/**
 * The Updates tab where the server follows a branch with its update job
 * (D-227, D-229), redrawn with John (S-3130, 2026-12-29): one card that says
 * where things stand (up to date, an update ready with what it brings, or an
 * update at work, whoever or whatever started it), one Update button for the
 * whole update, its database part included, the few choices folded away above it,
 * and the last updates with what each brought under it.
 */
import { useId, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { t } from "../i18n";
import { tx } from "../tx";
import { Button, Note } from "../components/ui";
import { useReauthenticated } from "../people/Reauth";
import { when } from "../people/types";
import type { GitUpdates, GitVersions, PastUpdate } from "./Updates";
import {
  DB_UPDATE_BUSY,
  DatabaseUpdateInstall,
  ProgressNote,
  SavedOwnerSignIn,
  type DbUpdate,
} from "./UpdatesDatabase";
import { NewVersionCard, UpToDateCard, type BackupChoice } from "./UpdatesCard";
import card from "./UpdatesCard.module.css";

const KEY = ["system", "update"] as const;

/** Past updates shown before "Show older updates". */
const SHOWN = 4;

export function GitUpdatesPanel(props: {
  readonly running: string;
  readonly git: GitUpdates;
  /** "Check for updates" or Update, pressed and not yet taken by the job. */
  readonly requestedAt: string | null;
  /** What was pressed only looks. */
  readonly checkOnly: boolean;
  readonly dbUpdate: DbUpdate | null;
  readonly versions: GitVersions | null;
  readonly history: readonly PastUpdate[];
  readonly automatic: boolean | null;
}) {
  const { git } = props;
  const queries = useQueryClient();
  const [begin, setBegin] = useState<(BackupChoice & { readonly at: number }) | null>(null);
  const [problem, setProblem] = useState<string>();
  const [sending, setSending] = useState(false);
  const checking = props.requestedAt !== null && props.checkOnly;

  async function send(body: { readonly check: true } | { readonly backup: boolean }) {
    setSending(true);
    setProblem(undefined);
    try {
      await api("/api/system/update/git-check", { body });
      await queries.invalidateQueries({ queryKey: KEY });
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setSending(false);
    }
  }
  const check = () => void send({ check: true });
  const problemNote =
    problem === undefined ? null : (
      <Note tone="amber" alert>
        {problem}
      </Note>
    );
  // First, so it is in sight however much the card holds (John, 2026-12-29).
  const choices = (
    <Choices
      dbUpdate={props.dbUpdate}
      automatic={props.automatic}
      git={git}
      versions={props.versions}
    />
  );

  if (!("checkedAt" in git)) {
    return (
      <div className={card.page}>
        {choices}
        <Note tone="amber">
          {git.state === "never_run"
            ? t("admin.settings.updates.the_update_job_hasn_t")
            : t("admin.settings.updates.the_update_job_s_status")}
        </Note>
        <UpToDateCard
          title={props.running}
          version={null}
          checkedAt={null}
          checking={checking || sending}
          onCheck={check}
        />
        {problemNote}
        <PastUpdates updates={props.history} />
      </div>
    );
  }

  // The versions file is for the commits the status names, or it is old news.
  const versions =
    props.versions !== null &&
    props.versions.running.commit === git.running &&
    props.versions.latest.commit === git.latest
      ? props.versions
      : null;
  const newer = git.latest !== git.running;
  const progress = props.dbUpdate?.progress ?? null;
  const working =
    progress !== null && DB_UPDATE_BUSY.has(progress.state) && progress.stale !== true;
  // The last one failed, and it is still the one to install.
  const failed =
    !working &&
    git.state === "failed" &&
    progress?.state === "failed" &&
    progress.commit === git.latest;
  // An update with a database part goes to the job with the owner's sign-in.
  const withDatabase = git.migrations > 0 && (git.state === "held" || git.state === "failed");
  const ready =
    newer && (withDatabase || ["held", "waiting_for_build", "failed"].includes(git.state));
  const installing =
    (props.requestedAt !== null && !props.checkOnly) ||
    (withDatabase && (begin !== null || props.dbUpdate?.request?.mine === true));

  function install(choice: BackupChoice) {
    setProblem(undefined);
    if (withDatabase) setBegin({ ...choice, at: Date.now() });
    else void send({ backup: choice.backup });
  }

  return (
    <div className={card.page}>
      {choices}
      {git.stale ? (
        <Note tone="amber">{t("admin.settings.updates.the_update_job_hasn_t_2")}</Note>
      ) : null}
      {git.state === "unreachable" ? (
        <Note tone="amber">{t("admin.settings.updates.github_couldn_t_be_reached")}</Note>
      ) : null}
      {git.state === "not_fast_forward" ? (
        <Note tone="amber">{t("admin.settings.updates.the_version_on_github_doesn")}</Note>
      ) : null}
      {failed && !withDatabase ? <ProgressNote progress={progress} /> : null}
      {git.state === "failed" && !failed && !working ? (
        <Note tone="amber">
          {tx("admin.settings.updates.the_last_update_commit_name_failed", {
            name: <code>{git.latest.slice(0, 8)}</code>,
          })}
        </Note>
      ) : null}

      {working ? (
        <ProgressNote
          progress={progress}
          version={progress.commit === versions?.latest.commit ? versions.latest.version : null}
        />
      ) : ready ? (
        <NewVersionCard
          commit={git.latest}
          versions={versions}
          checkedAt={git.checkedAt}
          installing={installing || sending}
          needsHostBackup={withDatabase}
          onInstall={install}
        />
      ) : (
        <UpToDateCard
          title={newer ? props.running : t("admin.settings.updates.up_to_date")}
          version={versions?.running.version ?? null}
          checkedAt={git.checkedAt}
          checking={checking || sending}
          onCheck={check}
        />
      )}
      {problemNote}
      {props.requestedAt !== null && !props.checkOnly && !working ? (
        <Note tone="blue">{t("admin.settings.updates.starts_soon")}</Note>
      ) : null}
      {/* Kept while the update works: it holds the password until the job has it. */}
      {withDatabase ? (
        <DatabaseUpdateInstall
          commit={git.latest}
          dbUpdate={props.dbUpdate}
          version={versions?.latest.version ?? null}
          begin={begin}
          onCancel={() => {
            setBegin(null);
          }}
        />
      ) : null}
      <PastUpdates updates={props.history} />
    </div>
  );
}

/** The last updates, each folded, with what it brought inside. */
function PastUpdates(props: { readonly updates: readonly PastUpdate[] }) {
  const title = useId();
  const [all, setAll] = useState(false);
  if (props.updates.length === 0) return null;
  const shown = all ? props.updates : props.updates.slice(0, SHOWN);
  return (
    <section className={card.past} aria-labelledby={title}>
      <h3 id={title} className={card.pastTitle}>
        {t("admin.settings.updates.recent_updates")}
      </h3>
      {shown.map((u) => (
        <details key={u.at} className={card.pastOne}>
          <summary>
            <span>{when(u.at)}</span>
            <span className={card.when}>
              {t("admin.settings.updates.n_changes", { count: u.changes.length + u.more })}
            </span>
          </summary>
          <div className={card.pastChanges}>
            {u.changes.length === 0 ? (
              <p className={card.note}>{t("admin.settings.updates.nothing_listed")}</p>
            ) : (
              <ul className={card.changes}>
                {u.changes.map((c) => (
                  <li key={c.id}>{c.title}</li>
                ))}
              </ul>
            )}
            {u.more > 0 ? (
              <p className={card.note}>
                {t("admin.settings.updates_card.and_more_more_too_many_to", { more: u.more })}
              </p>
            ) : null}
          </div>
        </details>
      ))}
      {props.updates.length > SHOWN && !all ? (
        <Button
          variant="secondary"
          onPress={() => {
            setAll(true);
          }}
        >
          {t("admin.settings.updates.show_older")}
        </Button>
      ) : null}
    </section>
  );
}

/** Updating by itself, the saved database sign-in, and the exact version. */
function Choices(props: {
  readonly dbUpdate: DbUpdate | null;
  readonly automatic: boolean | null;
  readonly git: GitUpdates;
  readonly versions: GitVersions | null;
}) {
  const queries = useQueryClient();
  const reauth = useReauthenticated(t("admin.settings.updates.for_this_choice"));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const running = "running" in props.git ? props.git.running : null;
  const v = props.versions?.running.commit === running ? props.versions.running : undefined;

  async function change(enabled: boolean) {
    setBusy(true);
    setProblem(undefined);
    try {
      await reauth.run(async () => {
        try {
          await api("/api/system/update/git-automatic", { method: "PUT", body: { enabled } });
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setProblem(problemText(error));
        } finally {
          await queries.invalidateQueries({ queryKey: KEY });
        }
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className={card.choices}>
      <summary>{t("admin.settings.updates.update_settings")}</summary>
      <div className={card.choicesBody}>
        {props.automatic === null ? null : (
          <div>
            <label className={card.check}>
              <input
                type="checkbox"
                checked={props.automatic}
                disabled={busy}
                onChange={(event) => void change(event.target.checked)}
              />
              <span>{t("admin.settings.updates.install_by_itself")}</span>
            </label>
            <p className={card.note}>
              {props.automatic
                ? t("admin.settings.updates.install_by_itself_on")
                : t("admin.settings.updates.install_by_itself_off")}
            </p>
            {reauth.form}
            {problem === undefined ? null : (
              <Note tone="amber" alert>
                {problem}
              </Note>
            )}
          </div>
        )}
        <SavedOwnerSignIn dbUpdate={props.dbUpdate} />
        {running === null ? null : (
          <p className={card.note}>
            {tx("admin.settings.updates.exact_version", {
              commit: <code>{running.slice(0, 8)}</code>,
              branch: "branch" in props.git ? props.git.branch : "",
              database: v?.database ?? "none",
            })}
          </p>
        )}
      </div>
    </details>
  );
}
