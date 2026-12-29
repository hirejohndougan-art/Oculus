/**
 * Installing a waiting database update from the Updates tab on shared
 * hosting (T-126, D-308). The update job holds an update that changes the
 * database because migrations need the database owner's password, which the
 * server never keeps. Here a system manager signs in again (password and
 * two-step code), gives the owner's user name and password, and asks for the
 * install. The server answers a one-time ticket; this page sends the ticket
 * and the password once: the update job takes them at once if it is
 * listening, or a courier on the server holds them in memory until the job's
 * next run (cron, within 5 minutes) does (S-330, D-349), and the page forgets
 * the password, so the person may leave. Where the server can't start a
 * courier, the page keeps them in memory only (never in storage) and offers
 * them every few seconds until the job listens, and says to keep the page
 * open. The job backs up the database, runs the changes and the writer's
 * grants as the owner, and switches over; the tab shows each step, the time
 * since it began and the job's last sign of life, and on failure the backup.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type SubmitEvent,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { t } from "../i18n";
import { Button, Field, Note } from "../components/ui";
import { useReauthenticated } from "../people/Reauth";
import styles from "../people/People.module.css";
import card from "./UpdatesCard.module.css";
import { when } from "../people/types";
import { tx } from "../tx";

export interface DbUpdateProgress {
  readonly at: string;
  readonly state:
    | "waiting_for_password"
    | "building"
    | "backing_up"
    | "migrating"
    | "switching"
    | "updated"
    | "failed"
    | "expired"
    | "refused"
    | "cancelled"
    | "saved_refused";
  readonly commit: string;
  readonly step:
    "building" | "backing_up" | "migrating" | "granting" | "placing" | "switching" | null;
  readonly backup: string | null;
  /** A run that says it is working but died long ago (the server decides). */
  readonly stale?: boolean;
  /** S-330: when the run began, what kind of update, each step with when, its last sign of life. */
  readonly startedAt?: string | null;
  readonly kind?: "database" | "code";
  readonly steps?: readonly { readonly step: string; readonly at: string }[];
  readonly heartbeatAt?: string | null;
  /** A run that keeps a heartbeat hasn't given one for 90 seconds (the server decides). */
  readonly quiet?: boolean;
  /** T-125b: none for 5 minutes: it stopped partway and the site stays on its version. */
  readonly stopped?: boolean;
}

/** The courier holding the owner's password until the job listens (S-330). */
export interface DbUpdateCourier {
  readonly state: "holding" | "delivered" | "refused" | "withdrawn" | "expired";
  readonly at: string;
  readonly startedAt: string;
  readonly reason: string | null;
  readonly stale: boolean;
}

export interface DbUpdate {
  readonly request: {
    readonly at: string;
    readonly expiresAt: string;
    readonly commit: string;
    readonly hostBackupConfirmed: boolean;
    readonly mine: boolean;
  } | null;
  readonly progress: DbUpdateProgress | null;
  readonly courier?: DbUpdateCourier | null;
  /**
   * The database owner's user name the server was told (`OCULUS_OWNER_ROLE`,
   * S-263), to fill in the form. A user name only, never a password.
   */
  readonly ownerRole?: string | null;
  /**
   * The owner's sign-in saved on the server, an option (S-598, D-557): who
   * and when, and whether it still opens with the server's key. Never the
   * password.
   */
  readonly saved?: SavedOwner | null;
  /** Whether this server offers saving it (it has the key and the database setting). */
  readonly canSave?: boolean;
}

export interface SavedOwner {
  readonly owner: string;
  readonly savedAt: string;
  readonly mine: boolean;
  readonly opens: boolean;
}

/** The states in which the job is working on it (the status is polled). */
export const DB_UPDATE_BUSY: ReadonlySet<string> = new Set([
  "waiting_for_password",
  "building",
  "backing_up",
  "migrating",
  "switching",
]);

const STEP_TEXT: Readonly<Record<string, string>> = {
  get building() {
    return t("admin.settings.updates_database.building_the_new_version");
  },
  get backing_up() {
    return t("admin.settings.updates_database.backing_up_the_database");
  },
  get migrating() {
    return t("admin.settings.updates_database.applying_the_database_changes");
  },
  get granting() {
    return t("admin.settings.updates_database.giving_the_site_s_database_user");
  },
  get placing() {
    return t("admin.settings.updates_database.copying_the_admin_s_files_into");
  },
  get switching() {
    return t("admin.settings.updates_database.switching_to_the_new_version");
  },
};

const BUSY_TEXT: Readonly<Record<string, string>> = {
  get waiting_for_password() {
    return t("admin.settings.updates_database.the_update_job_is_ready_for");
  },
  get building() {
    return t("admin.settings.updates_database.building_the_new_version_2");
  },
  get backing_up() {
    return t("admin.settings.updates_database.backing_up_the_database_2");
  },
  get migrating() {
    return t("admin.settings.updates_database.applying_the_database_changes_2");
  },
  get switching() {
    return t("admin.settings.updates_database.switching_to_the_new_version_2");
  },
};

/** The time now, again every `ms` (for elapsed times). */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, ms);
    return () => {
      clearInterval(timer);
    };
  }, [ms]);
  return now;
}

/** "3 min 12 s", "45 s". */
export function duration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  if (h > 0)
    return t("admin.settings.updates_database.value_h_value2_min", { value: h, value2: m });
  if (m > 0) return t("admin.settings.updates_database.value_min_sec_s", { value: m, sec });
  return t("admin.settings.updates_database.seconds", { sec });
}

const STEP_LABEL: Readonly<Record<string, string>> = {
  get building() {
    return t("admin.settings.updates_database.getting_the_new_version_ready");
  },
  get backing_up() {
    return t("admin.settings.updates_database.backing_up_the_database_3");
  },
  get migrating() {
    return t("admin.settings.updates_database.applying_the_database_changes_3");
  },
  get granting() {
    return t("admin.settings.updates_database.giving_the_site_s_database_user_2");
  },
  get placing() {
    return t("admin.settings.updates_database.copying_the_admin_s_files_into_2");
  },
  get switching() {
    return t("admin.settings.updates_database.switching_to_the_new_version_3");
  },
};

/**
 * An update at work (S-330): each step so far with when it began, the time
 * since the start, and the job's last sign of life, read from the server, so
 * any page or a later visit shows the same.
 */
export function LiveProgress(props: {
  readonly progress: DbUpdateProgress;
  readonly version?: string | null;
}) {
  const p = props.progress;
  const now = useNow();
  const steps = p.steps ?? [];
  const started = p.startedAt ?? steps[0]?.at ?? null;
  const lastSign = Math.max(
    Date.parse(p.at),
    p.heartbeatAt === null || p.heartbeatAt === undefined ? 0 : Date.parse(p.heartbeatAt),
  );
  const target =
    props.version === null || props.version === undefined ? (
      <>
        {tx("admin.settings.updates_database.commit_name", {
          name: <code>{p.commit.slice(0, 8)}</code>,
        })}
      </>
    ) : (
      <>
        {tx("admin.settings.updates_database.version_version_commit_name", {
          version: props.version,
          name: <code>{p.commit.slice(0, 8)}</code>,
        })}
      </>
    );
  if (p.state === "waiting_for_password") {
    return (
      <Note tone="blue">{t("admin.settings.updates_database.the_update_job_has_started")}</Note>
    );
  }
  // Every step this kind of update takes, in order (S-365): done, working or
  // next. A backup the person declined (or, for an update without database
  // changes, didn't ask for) is left out once a later step has begun.
  const seen = new Set(steps.map((s) => s.step));
  const plan = (p.kind === "code" ? CODE_PLAN : DATABASE_PLAN).filter(
    (step) =>
      step !== "backing_up" ||
      seen.has("backing_up") ||
      (p.kind !== "code" && !seen.has("migrating") && !seen.has("placing")),
  );
  const current = steps.at(-1)?.step ?? null;
  const currentIndex = current === null ? -1 : plan.indexOf(current);
  const at = (step: string) => steps.find((s) => s.step === step)?.at ?? null;
  const percent =
    plan.length === 0 ? 0 : Math.round((Math.max(currentIndex, 0) / plan.length) * 100);
  return (
    <section
      className={card.progress}
      aria-label={t("admin.settings.updates_database.update_progress")}
      aria-live="polite"
    >
      <div className={card.progressHead}>
        <h3 className={card.dialogTitle}>
          {tx("admin.settings.updates_database.installing_target", { target })}
        </h3>
        <span className={card.when}>
          {started === null
            ? null
            : t("admin.settings.updates_database.started_started_now_ago", {
                started: when(started),
                now: duration(now - Date.parse(started)),
              })}
        </span>
      </div>
      <div
        className={card.bar}
        role="progressbar"
        aria-label={t("admin.settings.updates_database.update_progress")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div className={card.fill} style={{ width: `${String(percent)}%` }} />
      </div>
      {steps.length === 0 ? (
        <p>{BUSY_TEXT[p.state] ?? t("admin.settings.updates_database.updating")}</p>
      ) : null}
      <ol className={card.steps}>
        {plan.map((step, i) => {
          const done = currentIndex > i;
          const now_ = currentIndex === i;
          const began = at(step);
          const next = plan[i + 1];
          const ended = next === undefined ? null : at(next);
          return (
            <li
              key={step}
              className={`${card.step} ${now_ ? card.current : done ? "" : card.waiting}`}
              aria-current={now_ ? "step" : undefined}
            >
              {done ? (
                <span className={card.done} aria-hidden="true">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                  >
                    <path d="M5 12l5 5 9-10" />
                  </svg>
                </span>
              ) : (
                <span className={now_ ? card.now : card.next} aria-hidden="true" />
              )}
              <span className={card.stepName}>{STEP_LABEL[step] ?? step}</span>
              <span className={card.when}>
                {done
                  ? t("admin.settings.updates_database.done_what", {
                      what:
                        began !== null && ended !== null
                          ? ` · ${duration(Date.parse(ended) - Date.parse(began))}`
                          : "",
                    })
                  : now_
                    ? t("admin.settings.updates_database.working_what", {
                        what: began === null ? "" : duration(now - Date.parse(began)),
                      })
                    : t("admin.settings.updates_database.next")}
              </span>
            </li>
          );
        })}
      </ol>
      <p className={card.note}>
        {p.stopped === true
          ? t("updates.stopped")
          : p.quiet === true
            ? t("admin.settings.updates_database.no_sign_of_life_from_the", {
                now: duration(now - lastSign),
              })
            : t("admin.settings.updates_database.you_can_leave_this_page")}
      </p>
    </section>
  );
}

const CODE_PLAN: readonly string[] = ["building", "backing_up", "placing", "switching"];
const DATABASE_PLAN: readonly string[] = [
  "building",
  "backing_up",
  "migrating",
  "granting",
  "placing",
  "switching",
];

/** What the last install from this tab did, in words. */
export function ProgressNote(props: {
  readonly progress: DbUpdateProgress;
  readonly version?: string | null;
}) {
  const p = props.progress;
  const commit = <code>{p.commit.slice(0, 8)}</code>;
  const took =
    p.startedAt === null || p.startedAt === undefined
      ? ""
      : ` ${t("admin.settings.updates_database.it_took_at", { at: duration(Date.parse(p.at) - Date.parse(p.startedAt)) })}`;
  const what =
    p.kind === "code"
      ? t("admin.settings.updates_database.the_update")
      : t("admin.settings.updates_database.the_database_update");
  if (p.state === "updated") {
    return (
      <Note tone="green">
        {tx("admin.settings.updates_database.what_what2_commit_commit_was_installed", {
          what,
          what2:
            (props.version === null || props.version === undefined
              ? null
              : ` ${t("admin.settings.updates_database.to_version_version", { version: props.version })}`) ??
            "",
          commit,
          at: when(p.at),
          took,
        })}
        {p.backup === null ? null : (
          <>
            {" "}
            {tx("admin.settings.updates_database.the_backup_made_first_is_name", {
              name: <code>{p.backup}</code>,
            })}
          </>
        )}
      </Note>
    );
  }
  if (p.state === "failed") {
    return (
      <Note tone="amber" alert>
        {tx("admin.settings.updates_database.what_commit_commit_stopped_at_at", {
          what,
          commit,
          at: when(p.at),
          step: STEP_TEXT[p.step ?? ""] ?? t("admin.settings.updates_database.installing"),
        })}{" "}
        {p.backup === null ? (
          t("admin.settings.updates_database.no_backup_had_been_made")
        ) : (
          <>
            {tx("admin.settings.updates_database.the_database_was_backed_up_first", {
              name: <code>{p.backup}</code>,
            })}
          </>
        )}{" "}
        {t("admin.settings.updates_database.what_the_details_are_in_oculus", {
          what:
            p.step === "migrating" ||
            p.step === "granting" ||
            p.step === "placing" ||
            p.step === "switching"
              ? t("admin.settings.updates_database.some_of_the_changes_may")
              : "",
        })}
      </Note>
    );
  }
  if (p.state === "expired") {
    return (
      <Note tone="amber">
        {t("admin.settings.updates_database.nobody_sent_the_owner_s_password", { at: when(p.at) })}
      </Note>
    );
  }
  if (p.state === "refused") {
    return (
      <Note tone="amber">
        {t("admin.settings.updates_database.the_install_was_withdrawn_at_at", { at: when(p.at) })}
      </Note>
    );
  }
  if (p.state === "cancelled") {
    return (
      <Note tone="blue">
        {t("admin.settings.updates_database.the_install_was_withdrawn_at_at_2", { at: when(p.at) })}
      </Note>
    );
  }
  if (p.state === "saved_refused") {
    // S-622: from the job's status only (its log on the server says which).
    return (
      <Note tone="amber" alert>
        {t("admin.settings.updates_database.saved_refused", { when: when(p.at) })}
      </Note>
    );
  }
  if (p.stale === true) {
    return (
      <Note tone="amber">
        {tx("admin.settings.updates_database.the_install_of_commit_commit_stopped", {
          commit,
          at: when(p.at),
          what:
            p.backup === null
              ? ""
              : `; ${t("admin.settings.updates_database.the_database_was_backed_up_first_2", { backup: p.backup })}`,
        })}
      </Note>
    );
  }
  return <LiveProgress progress={p} version={props.version ?? null} />;
}

/** What the courier holding the owner's password says (S-330), when it is news. */
export function CourierNote(props: { readonly courier: DbUpdateCourier }) {
  const c = props.courier;
  if (c.state === "holding" && !c.stale) {
    return (
      <Note tone="blue">{t("admin.settings.updates_database.the_server_holds_the_owner")}</Note>
    );
  }
  if (c.state === "holding") {
    return (
      <Note tone="amber">
        {t("admin.settings.updates_database.the_server_stopped_holding_the_owner", {
          at: when(c.at),
        })}
      </Note>
    );
  }
  if (c.state === "refused") {
    return (
      <Note tone="amber" alert>
        {c.reason === "not_owner"
          ? t("admin.settings.updates_database.the_update_job_refused_the")
          : c.reason === "too_many_tries"
            ? t("admin.settings.updates_database.too_many_wrong_passwords_the")
            : t("admin.settings.updates_database.the_database_refused_the_owner")}
      </Note>
    );
  }
  if (c.state === "expired") {
    return <Note tone="amber">{t("admin.settings.updates_database.the_update_job_didn_t")}</Note>;
  }
  return null;
}

type Phase = "idle" | "form" | "waiting" | "held" | "sent";

/** How often the page tries to hand the password over while the job hasn't started. */
export const HANDOFF_RETRY_MS = 5000;

function handoffProblem(error: unknown, saving = false): string {
  if (saving && error instanceof ApiError && error.code === "too_many_tries") {
    return t("admin.settings.updates_database.save_locked");
  }
  if (error instanceof ApiError) {
    switch (error.code) {
      case "owner_password_wrong":
        return t("admin.settings.updates_database.the_database_refused_that_password");
      case "not_database_owner":
        return t("admin.settings.updates_database.that_database_user_doesn_t_own");
      case "too_many_tries":
        return t("admin.settings.updates_database.too_many_wrong_passwords_the_install");
      case "update_ticket_invalid":
      case "no_database_update_request":
        return t("admin.settings.updates_database.the_install_request_is_no_longer");
      case "no_database_update_waiting":
        return t("admin.settings.updates_database.that_update_isn_t_the_one");
      case "owner_sign_in_not_saved":
        return t("admin.settings.updates_database.saved_sign_in_gone");
      case "database_unreachable":
        return t("admin.settings.updates_database.database_unreachable");
      default:
        break;
    }
  }
  return problemText(error);
}

export function DatabaseUpdateInstall(props: {
  /** The held commit, as the status file says. */
  readonly commit: string;
  readonly migrations: number;
  readonly dbUpdate: DbUpdate | null;
  /** The SSH command, still shown for those who prefer it. */
  readonly command: string;
  /** The available version in words (S-330), when the server worked it out. */
  readonly version?: string | null;
  /**
   * Install on the card (S-365): the backup choice made there opens the
   * form at once, without its own "Update…" button or backup checkbox.
   */
  readonly begin?: {
    readonly backup: boolean;
    readonly hostBackupConfirmed: boolean;
    readonly at: number;
  } | null;
  readonly onCancel?: () => void;
}) {
  const queries = useQueryClient();
  const reauth = useReauthenticated(
    t("admin.settings.updates_database.for_installing_a_database_update"),
  );
  const fromCard = props.begin !== undefined;
  const skipBackup = props.begin?.backup === false;
  const [phase, setPhase] = useState<Phase>("idle");
  // The saved owner user name fills the field (S-263) until the person types.
  const [typedOwner, setOwner] = useState<string>();
  const owner = typedOwner ?? props.dbUpdate?.ownerRole ?? "";
  const [password, setPassword] = useState("");
  const [hostBackup, setHostBackup] = useState(false);
  // S-598: remember the owner's sign-in on the server as well.
  const [remember, setRemember] = useState(false);
  // The install went up asking to use a saved sign-in (saved just now, or before).
  const [sentWithSaved, setSentWithSaved] = useState(false);
  const saved = props.dbUpdate?.saved ?? null;
  const useSaved = saved?.opens === true;
  const canSave = props.dbUpdate?.canSave === true && saved === null;
  const [problem, setProblem] = useState<string>();
  const beganAt = props.begin?.at ?? null;
  const beganHost = props.begin?.hostBackupConfirmed ?? false;
  // A new Install on the card opens the form (state kept from the props, not an effect).
  const [seenBegin, setSeenBegin] = useState<number | null>(null);
  // S-622: the last request of this person's the status showed while the
  // page is open, to say so when it lapses before the job takes it.
  const [lastMine, setLastMine] = useState<{ at: string; expiresAt: string } | null>(null);
  if (beganAt !== null && beganAt !== seenBegin) {
    setSeenBegin(beganAt);
    setHostBackup(beganHost);
    setProblem(undefined);
    setLastMine(null);
    // Install again after an install sent with the saved sign-in (S-622).
    if (phase === "idle" || phase === "sent") setPhase("form");
  }
  const request = props.dbUpdate?.request ?? null;
  const mine = request?.mine === true ? request : null;
  if (mine !== null && (lastMine?.at !== mine.at || lastMine.expiresAt !== mine.expiresAt)) {
    setLastMine({ at: mine.at, expiresAt: mine.expiresAt });
  }
  const now = useNow(5000);
  const [busy, setBusy] = useState(false);
  // Each new password typed restarts the offers.
  const [attempt, setAttempt] = useState(0);
  // The password was refused: the page asks for it again.
  const [needsPassword, setNeedsPassword] = useState(false);
  // The server couldn't start a courier: keep the page open (S-330).
  const [fallback, setFallback] = useState(false);
  // Which courier took the password (its start, from the server; S-330).
  const [heldSince, setHeldSince] = useState<string | null>(null);
  // Times an install this page began was over: the card's Install comes back.
  const [ended, setEnded] = useState(0);
  // Held in memory only until the job takes them; never in storage.
  const ticket = useRef<string | null>(null);
  const secret = useRef<string | null>(null);
  const ownerName = useRef("");
  const inFlight = useRef(false);

  const refresh = useCallback(
    () => queries.invalidateQueries({ queryKey: ["system", "update"] }),
    [queries],
  );

  function forget(): void {
    ticket.current = null;
    secret.current = null;
    setPassword("");
    setNeedsPassword(false);
  }

  // While waiting: offer the password to the job until it takes it.
  useEffect(() => {
    if (phase !== "waiting") return undefined;
    const run = { stopped: false };
    // Read afresh after each await (the screen may have moved on).
    const stopped = (): boolean => run.stopped;
    async function offer(): Promise<void> {
      if (stopped() || ticket.current === null || secret.current === null) return;
      // One offer at a time: a slow answer must not let the same wrong
      // password be tried twice (the job allows 5 tries).
      if (inFlight.current) return;
      inFlight.current = true;
      try {
        const reply = await api<{ accepted?: boolean; held?: boolean; courierStartedAt?: string }>(
          "/api/system/update/git-database/password",
          {
            body: { ticket: ticket.current, owner: ownerName.current, password: secret.current },
          },
        );
        if (stopped()) return;
        // Taken by the job, or held by the server's courier until the job
        // listens (S-330): either way this page forgets the password now.
        // The ticket stays in memory while the page is open, for a retype.
        secret.current = null;
        setPassword("");
        setNeedsPassword(false);
        // The courier's own start, as the server says it (no clocks compared).
        setHeldSince(reply.held === true ? (reply.courierStartedAt ?? "") : null);
        setPhase(reply.held === true ? "held" : "sent");
        setFallback(false);
        setProblem(undefined);
        await refresh();
      } catch (error) {
        if (stopped()) return;
        if (
          error instanceof ApiError &&
          (error.code === "update_job_not_waiting" ||
            error.code === "update_job_busy" ||
            error.code === "database_unreachable" ||
            error.code === "update_password_held")
        ) {
          if (error.code === "database_unreachable") setProblem(handoffProblem(error));
          // The server couldn't hold the password for the job: this page
          // keeps offering it, and must stay open until the job takes it.
          if (error.code === "update_job_not_waiting") setFallback(true);
          return;
        }
        if (error instanceof ApiError && error.code === "owner_password_wrong") {
          // The request still waits: ask for the password again.
          secret.current = null;
          setPassword("");
          setNeedsPassword(true);
          setProblem(handoffProblem(error));
          return;
        }
        forget();
        if (error instanceof ApiError && error.code === "not_database_owner") {
          setPhase("form");
        } else {
          setPhase("idle");
          setEnded((n) => n + 1);
        }
        setProblem(handoffProblem(error));
      } finally {
        inFlight.current = false;
      }
    }
    void offer();
    const timer = setInterval(() => void offer(), HANDOFF_RETRY_MS);
    return () => {
      run.stopped = true;
      clearInterval(timer);
    };
  }, [phase, attempt, refresh]);

  // Leaving the screen drops the password.
  useEffect(
    () => () => {
      ticket.current = null;
      secret.current = null;
    },
    [],
  );

  async function ask(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setProblem(undefined);
    try {
      await reauth.run(async () => {
        try {
          // S-598: save the owner's sign-in first (the server checks it
          // against the database), then install with it.
          const saving = !useSaved && canSave && remember;
          if (saving) {
            await api("/api/system/update/owner-sign-in", {
              method: "PUT",
              body: { owner: owner.trim(), password },
            });
          }
          const withSaved = useSaved || saving;
          const backup = skipBackup
            ? { commit: props.commit, hostBackupConfirmed: true, skipBackup: true }
            : { commit: props.commit, hostBackupConfirmed: hostBackup };
          const reply = await api<{ ticket: string; expiresAt: string }>(
            "/api/system/update/git-database",
            { body: withSaved ? { ...backup, useSaved: true } : backup },
          );
          if (withSaved) {
            // Nothing more goes from this page: the job uses the saved sign-in.
            setPassword("");
            setRemember(false);
            setSentWithSaved(true);
            setPhase("sent");
            return;
          }
          ticket.current = reply.ticket;
          secret.current = password;
          ownerName.current = owner.trim();
          setPassword("");
          setFallback(false);
          setHeldSince(null);
          setPhase("waiting");
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setProblem(handoffProblem(error, !useSaved && canSave && remember));
        } finally {
          await refresh();
        }
      });
    } finally {
      setBusy(false);
    }
  }

  function retype(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password === "") return;
    secret.current = password;
    setPassword("");
    setNeedsPassword(false);
    setProblem(undefined);
    if (phase === "held") setPhase("waiting");
    setAttempt((n) => n + 1);
  }

  // While the courier holds it, the job may still refuse it: with the ticket
  // still in memory, the page asks for the password again (S-330).
  const courier = props.dbUpdate?.courier ?? null;
  const ours = phase === "held" && heldSince !== null && courier?.startedAt === heldSince;
  const courierRefused = ours && courier.state === "refused" && courier.reason === "wrong_password";
  // Our courier ended without the job taking the password (gone quiet,
  // refused otherwise, the request lapsed or withdrawn): ask again from here.
  const courierOver =
    phase === "held" &&
    !courierRefused &&
    ours &&
    (courier.stale || (courier.state !== "holding" && courier.state !== "delivered"));

  async function withdraw() {
    setBusy(true);
    try {
      await api("/api/system/update/git-database", { method: "DELETE", body: {} });
      forget();
      setPhase("idle");
      setEnded((n) => n + 1);
      setProblem(undefined);
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  const progress = props.dbUpdate?.progress ?? null;
  const shownProgress =
    progress !== null &&
    (progress.commit === props.commit ||
      (DB_UPDATE_BUSY.has(progress.state) && progress.stale !== true)) &&
    // An earlier install's end, older than the request now waiting, is old news (S-622).
    !(
      mine !== null &&
      !DB_UPDATE_BUSY.has(progress.state) &&
      Date.parse(progress.at) < Date.parse(mine.at)
    )
      ? progress
      : null;
  const working =
    shownProgress !== null &&
    DB_UPDATE_BUSY.has(shownProgress.state) &&
    shownProgress.stale !== true;
  const changes = t("admin.settings.updates_database.n_changes", { migrations: props.migrations });
  // S-622: this person's request waits for the update job (the page may have
  // been reloaded since): a note with when it was asked and when it lapses,
  // Withdraw, and no Update button; the status is polled meanwhile.
  const waitingMine =
    mine !== null && !working && phase !== "form" && phase !== "waiting" && phase !== "held";
  // Their request went away without the job taking it, after it lapsed.
  const lapsed =
    mine === null &&
    lastMine !== null &&
    !working &&
    now >= Date.parse(lastMine.expiresAt) &&
    (shownProgress === null || Date.parse(shownProgress.at) < Date.parse(lastMine.at));

  // S-622: an install this page asked for is over (lapsed, the job couldn't
  // use the saved sign-in, or it failed): Install is offered again. Also when
  // the server's courier had handed the password over (S-1863).
  const over =
    (phase === "sent" || (phase === "held" && courier?.state === "delivered")) &&
    mine === null &&
    !working &&
    (lapsed ||
      (shownProgress !== null &&
        lastMine !== null &&
        Date.parse(shownProgress.at) >= Date.parse(lastMine.at)));
  if (over) {
    setPhase("idle");
    setSentWithSaved(false);
    setHeldSince(null);
    setEnded((n) => n + 1);
  }
  // The card's Install comes back (its begin is the parent's).
  const onCancel = useRef(props.onCancel);
  useEffect(() => {
    onCancel.current = props.onCancel;
  });
  useEffect(() => {
    if (ended > 0) onCancel.current?.();
  }, [ended]);

  return (
    <div>
      {fromCard ? (
        <p className={styles.muted}>
          {tx("admin.settings.updates_database.this_update_changes_the_database_changes", {
            changes,
            name: <code>{props.command}</code>,
          })}
        </p>
      ) : (
        <Note tone="amber">
          {tx("admin.settings.updates_database.a_newer_version_what_commit_name", {
            what:
              (props.version === null || props.version === undefined
                ? null
                : `${t("admin.settings.updates_database.version_version", { version: props.version })}, `) ??
              "",
            name: <code>{props.commit.slice(0, 8)}</code>,
            changes,
            name2: <code>{props.command}</code>,
          })}
        </Note>
      )}
      {shownProgress === null ? null : (
        <ProgressNote progress={shownProgress} version={props.version ?? null} />
      )}
      {phase === "idle" && !working && courier !== null ? <CourierNote courier={courier} /> : null}
      {reauth.form}
      {waitingMine ? (
        <div>
          <Note tone="blue">
            {t("admin.settings.updates_database.asked_waiting", {
              at: when(mine.at),
              expires: when(mine.expiresAt),
            })}
          </Note>
          <Button variant="secondary" isDisabled={busy} onPress={() => void withdraw()}>
            {t("admin.settings.updates_database.withdraw")}
          </Button>
        </div>
      ) : null}
      {lapsed ? (
        <Note tone="amber">
          {t("admin.settings.updates_database.asked_lapsed", {
            at: when(lastMine.at),
            expires: when(lastMine.expiresAt),
          })}
        </Note>
      ) : null}
      {phase === "idle" &&
      !working &&
      !waitingMine &&
      !(fromCard && (request === null || request.mine)) ? (
        request !== null && !request.mine ? (
          <Note tone="blue">
            {t("admin.settings.updates_database.another_system_manager_asked_for_this", {
              at: when(request.at),
              expiresAt: when(request.expiresAt),
            })}{" "}
            <Button variant="secondary" isDisabled={busy} onPress={() => void withdraw()}>
              {t("admin.settings.updates_database.withdraw_their_request")}
            </Button>
          </Note>
        ) : (
          <Button
            variant="primary"
            onPress={() => {
              setPhase("form");
              setProblem(undefined);
            }}
          >
            {t("admin.settings.updates_database.update")}
          </Button>
        )
      ) : null}
      {phase === "form" ? (
        <form
          onSubmit={(e) => void ask(e)}
          aria-label={t("admin.settings.updates_database.update_with_the_database_changes")}
        >
          <p>
            {t("admin.settings.updates_database.what_if_anything_fails_the_site", {
              what: skipBackup
                ? t("admin.settings.updates_database.oculus_doesn_t_back_up")
                : t("admin.settings.updates_database.oculus_backs_up_the_database"),
              what2: useSaved
                ? t("admin.settings.updates_database.uses_saved_sign_in", {
                    owner: saved.owner,
                  })
                : t("admin.settings.updates_database.password_goes_to_job"),
              what3: t("admin.settings.updates_database.asked_again"),
            })}
          </p>
          {useSaved ? null : (
            <>
              <Field
                label={t("admin.settings.updates_database.the_database_owner_s_user")}
                name="db-owner"
                value={owner}
                onChange={setOwner}
                autoComplete="off"
                help={t("admin.settings.updates_database.the_postgresql_user_that_ran")}
                isRequired
                maxLength={63}
              />
              <Field
                label={t("admin.settings.updates_database.the_database_owner_s_password")}
                name="db-owner-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={setPassword}
                isRequired
                maxLength={1024}
              />
              {canSave ? (
                <div className={styles.label}>
                  <label>
                    <input
                      type="checkbox"
                      checked={remember}
                      onChange={(event: ChangeEvent<HTMLInputElement>) => {
                        setRemember(event.target.checked);
                      }}
                    />{" "}
                    {t("admin.settings.updates_database.remember_sign_in")}
                  </label>
                  <p className={styles.muted}>
                    {t("admin.settings.updates_database.remember_risk")}
                  </p>
                </div>
              ) : null}
            </>
          )}
          {fromCard ? null : (
            <div className={styles.label}>
              <label>
                <input
                  type="checkbox"
                  checked={hostBackup}
                  onChange={(event: ChangeEvent<HTMLInputElement>) => {
                    setHostBackup(event.target.checked);
                  }}
                />{" "}
                {t("admin.settings.updates_database.i_made_a_backup_with_my")}
              </label>
            </div>
          )}
          <div className={styles.actions}>
            <Button
              type="submit"
              variant="primary"
              isDisabled={busy || (!useSaved && (owner.trim() === "" || password === ""))}
            >
              {t("admin.settings.updates_database.update_2")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setPhase("idle");
                setPassword("");
                setProblem(undefined);
                props.onCancel?.();
              }}
            >
              {t("admin.settings.updates_database.cancel")}
            </Button>
          </div>
        </form>
      ) : null}
      {phase === "sent" && shownProgress === null && mine === null && !lapsed ? (
        <Note tone="blue">
          {useSaved || sentWithSaved
            ? t("admin.settings.updates_database.asked_with_saved")
            : t("admin.settings.updates_database.the_update_job_has_the")}
        </Note>
      ) : null}
      {phase === "held" && !working ? (
        <div>
          {courier !== null && courierRefused ? (
            <Note tone="amber" alert>
              {t("admin.settings.updates_database.the_database_refused_that_password")}
            </Note>
          ) : (
            <CourierNote
              courier={
                courier ?? {
                  state: "holding",
                  at: heldSince ?? "",
                  startedAt: heldSince ?? "",
                  reason: null,
                  stale: false,
                }
              }
            />
          )}
          {courierRefused ? (
            <form
              onSubmit={retype}
              aria-label={t("admin.settings.updates_database.the_owner_s_password_again")}
            >
              <Field
                label={t("admin.settings.updates_database.the_database_owner_s_password")}
                name="db-owner-password-again"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={setPassword}
                isRequired
                autoFocus
                maxLength={1024}
              />
              <Button type="submit" variant="primary" isDisabled={password === ""}>
                {t("admin.settings.updates_database.send")}
              </Button>
            </form>
          ) : null}
          {courierOver ? (
            <Button
              variant="primary"
              onPress={() => {
                ticket.current = null;
                setHeldSince(null);
                setPhase("form");
                setProblem(undefined);
              }}
            >
              {t("admin.settings.updates_database.update")}
            </Button>
          ) : (
            <Button variant="secondary" isDisabled={busy} onPress={() => void withdraw()}>
              {t("admin.settings.updates_database.withdraw")}
            </Button>
          )}
        </div>
      ) : null}
      {phase === "waiting" ? (
        <div>
          <Note tone={fallback ? "amber" : "blue"}>
            {fallback
              ? t("admin.settings.updates_database.this_server_couldn_t_hold")
              : t("admin.settings.updates_database.waiting_for_the_server_s")}
          </Note>
          {needsPassword ? (
            <form
              onSubmit={retype}
              aria-label={t("admin.settings.updates_database.the_owner_s_password_again")}
            >
              <Field
                label={t("admin.settings.updates_database.the_database_owner_s_password")}
                name="db-owner-password-again"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={setPassword}
                isRequired
                autoFocus
                maxLength={1024}
              />
              <Button type="submit" variant="primary" isDisabled={password === ""}>
                {t("admin.settings.updates_database.send")}
              </Button>
            </form>
          ) : null}
          <Button variant="secondary" isDisabled={busy} onPress={() => void withdraw()}>
            {t("admin.settings.updates_database.withdraw")}
          </Button>
        </div>
      ) : null}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </div>
  );
}

/**
 * The owner's sign-in saved on the server (S-598, D-557), an option: shown
 * on the Updates tab whether or not an update waits. Saving asks for the
 * person's own password and code again and is checked against the database
 * as the owner; forgetting needs neither (it only lowers the risk).
 */
export function SavedOwnerSignIn(props: { readonly dbUpdate: DbUpdate | null }) {
  const queries = useQueryClient();
  const reauth = useReauthenticated(
    t("admin.settings.updates_database.for_saving_the_database_owner_s"),
  );
  const saved = props.dbUpdate?.saved ?? null;
  const canSave = props.dbUpdate?.canSave === true;
  const [open, setOpen] = useState(false);
  const [typedOwner, setOwner] = useState<string>();
  const owner = typedOwner ?? props.dbUpdate?.ownerRole ?? "";
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [confirmForget, setConfirmForget] = useState(false);
  if (saved === null && !canSave) return null;

  const refresh = () => queries.invalidateQueries({ queryKey: ["system", "update"] });

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setProblem(undefined);
    try {
      await reauth.run(async () => {
        try {
          await api("/api/system/update/owner-sign-in", {
            method: "PUT",
            body: { owner: owner.trim(), password },
          });
          setPassword("");
          setOpen(false);
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setProblem(handoffProblem(error, true));
        } finally {
          await refresh();
        }
      });
    } finally {
      setBusy(false);
    }
  }

  async function forget() {
    setBusy(true);
    setProblem(undefined);
    try {
      await api("/api/system/update/owner-sign-in", { method: "DELETE", body: {} });
      setConfirmForget(false);
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  return (
    <section aria-label={t("admin.settings.updates_database.saved_sign_in_title")}>
      <h3>{t("admin.settings.updates_database.saved_sign_in_title")}</h3>
      {reauth.form}
      {saved === null ? (
        open ? (
          <form
            onSubmit={(e) => void save(e)}
            aria-label={t("admin.settings.updates_database.saved_sign_in_title")}
          >
            <p>{t("admin.settings.updates_database.save_explained")}</p>
            <Note tone="amber">{t("admin.settings.updates_database.remember_risk")}</Note>
            <Field
              label={t("admin.settings.updates_database.the_database_owner_s_user")}
              name="saved-owner"
              value={owner}
              onChange={setOwner}
              autoComplete="off"
              help={t("admin.settings.updates_database.the_postgresql_user_that_ran")}
              isRequired
              maxLength={63}
            />
            <Field
              label={t("admin.settings.updates_database.the_database_owner_s_password")}
              name="saved-owner-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={setPassword}
              isRequired
              maxLength={1024}
            />
            <div className={styles.actions}>
              <Button
                type="submit"
                variant="primary"
                isDisabled={busy || owner.trim() === "" || password === ""}
              >
                {t("admin.settings.updates_database.save_sign_in")}
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setOpen(false);
                  setPassword("");
                  setProblem(undefined);
                }}
              >
                {t("admin.settings.updates_database.cancel")}
              </Button>
            </div>
          </form>
        ) : (
          <div>
            <p className={styles.muted}>{t("admin.settings.updates_database.not_saved")}</p>
            <Button
              variant="secondary"
              onPress={() => {
                setOpen(true);
                setProblem(undefined);
              }}
            >
              {t("admin.settings.updates_database.save_sign_in_open")}
            </Button>
          </div>
        )
      ) : (
        <div>
          {saved.opens ? (
            <Note tone="green">
              {t("admin.settings.updates_database.saved_since", {
                owner: saved.owner,
                when: when(saved.savedAt),
              })}
            </Note>
          ) : (
            <Note tone="amber">
              {t("admin.settings.updates_database.saved_does_not_open", { owner: saved.owner })}
            </Note>
          )}
          {confirmForget ? (
            <div className={styles.actions}>
              <span>{t("admin.settings.updates_database.forget_confirm")}</span>
              <Button variant="primary" isDisabled={busy} onPress={() => void forget()}>
                {t("admin.settings.updates_database.forget_yes")}
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setConfirmForget(false);
                }}
              >
                {t("admin.settings.updates_database.cancel")}
              </Button>
            </div>
          ) : (
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                setConfirmForget(true);
              }}
            >
              {t("admin.settings.updates_database.forget_sign_in")}
            </Button>
          )}
        </div>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </section>
  );
}
