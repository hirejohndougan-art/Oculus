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
    | "cancelled";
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
  building: "building the new version",
  backing_up: "backing up the database",
  migrating: "applying the database changes",
  granting: "giving the site's database user its rights on the new tables",
  placing: "copying the admin's files into the web folder",
  switching: "switching to the new version",
};

const BUSY_TEXT: Readonly<Record<string, string>> = {
  waiting_for_password: "The update job is ready for the owner's password.",
  building: "Building the new version…",
  backing_up: "Backing up the database…",
  migrating: "Applying the database changes…",
  switching: "Switching to the new version…",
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
  if (h > 0) return `${String(h)} h ${String(m)} min`;
  if (m > 0) return `${String(m)} min ${String(sec)} s`;
  return `${String(sec)} s`;
}

const STEP_LABEL: Readonly<Record<string, string>> = {
  building: "Getting the new version ready",
  backing_up: "Backing up the database",
  migrating: "Applying the database changes",
  granting: "Giving the site's database user its rights",
  placing: "Copying the admin's files into place",
  switching: "Switching to the new version",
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
        commit <code>{p.commit.slice(0, 8)}</code>
      </>
    ) : (
      <>
        version {props.version} (commit <code>{p.commit.slice(0, 8)}</code>)
      </>
    );
  if (p.state === "waiting_for_password") {
    return (
      <Note tone="blue">
        The update job has started and is ready for the owner&apos;s password. This page updates by
        itself.
      </Note>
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
    <section className={card.progress} aria-label="Update progress" aria-live="polite">
      <div className={card.progressHead}>
        <h3 className={card.dialogTitle}>Installing {target}</h3>
        <span className={card.when}>
          {started === null
            ? null
            : `Started ${when(started)}, ${duration(now - Date.parse(started))} ago`}
        </span>
      </div>
      <div
        className={card.bar}
        role="progressbar"
        aria-label="Update progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div className={card.fill} style={{ width: `${String(percent)}%` }} />
      </div>
      {steps.length === 0 ? <p>{BUSY_TEXT[p.state] ?? "Updating…"}</p> : null}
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
                  ? `Done${began !== null && ended !== null ? ` · ${duration(Date.parse(ended) - Date.parse(began))}` : ""}`
                  : now_
                    ? `Working… ${began === null ? "" : duration(now - Date.parse(began))}`
                    : "Next"}
              </span>
            </li>
          );
        })}
      </ol>
      <p className={card.note}>
        {p.stopped === true
          ? t("updates.stopped")
          : p.quiet === true
            ? `No sign of life from the update job for ${duration(now - lastSign)}: it may have stopped. If nothing changes within a few minutes, look at ~/oculus-update.log on the server.`
            : "You can leave this page: the update keeps going, and you'll see how it went here and as a notice the next time you sign in. If a step fails, the site stays on its current version."}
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
      : ` (it took ${duration(Date.parse(p.at) - Date.parse(p.startedAt))})`;
  const what = p.kind === "code" ? "The update" : "The database update";
  if (p.state === "updated") {
    return (
      <Note tone="green">
        {what}
        {props.version === null || props.version === undefined
          ? null
          : ` to version ${props.version}`}{" "}
        (commit {commit}) was installed at {when(p.at)}
        {took}.
        {p.backup === null ? null : (
          <>
            {" "}
            The backup made first is <code>{p.backup}</code>.
          </>
        )}
      </Note>
    );
  }
  if (p.state === "failed") {
    return (
      <Note tone="amber" alert>
        {what} (commit {commit}) stopped at {when(p.at)} while{" "}
        {STEP_TEXT[p.step ?? ""] ?? "installing"}, so the site stays on its version.{" "}
        {p.backup === null ? (
          "No backup had been made by Oculus."
        ) : (
          <>
            The database was backed up first, in <code>{p.backup}</code>.
          </>
        )}{" "}
        {p.step === "migrating" ||
        p.step === "granting" ||
        p.step === "placing" ||
        p.step === "switching"
          ? "Some of the changes may already be in the database: before trying again, ask for help or restore that backup. "
          : ""}
        The details are in ~/oculus-update.log on the server.
      </Note>
    );
  }
  if (p.state === "expired") {
    return (
      <Note tone="amber">
        Nobody sent the owner&apos;s password in time, so the install asked for at {when(p.at)} was
        withdrawn. Nothing changed.
      </Note>
    );
  }
  if (p.state === "refused") {
    return (
      <Note tone="amber">
        The install was withdrawn at {when(p.at)} after too many wrong passwords (or because the
        server&apos;s settings name no database user). Nothing changed.
      </Note>
    );
  }
  if (p.state === "cancelled") {
    return <Note tone="blue">The install was withdrawn at {when(p.at)}. Nothing changed.</Note>;
  }
  if (p.stale === true) {
    return (
      <Note tone="amber">
        The install of commit {commit} stopped without finishing (last heard from at {when(p.at)}
        {p.backup === null ? "" : `; the database was backed up first, in ${p.backup}`}). The
        details are in ~/oculus-update.log on the server.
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
      <Note tone="blue">
        The server holds the owner&apos;s password in memory (never on disk) until the update job
        starts, at most 5 minutes after you asked, and then forgets it. You can leave this page: the
        progress shows here, and you&apos;ll see a notice when it finishes the next time you sign
        in.
      </Note>
    );
  }
  if (c.state === "holding") {
    return (
      <Note tone="amber">
        The server stopped holding the owner&apos;s password (at {when(c.at)}) before the update job
        took it, so nothing changed. Ask again.
      </Note>
    );
  }
  if (c.state === "refused") {
    return (
      <Note tone="amber" alert>
        {c.reason === "not_owner"
          ? "The update job refused the owner's user name: that database user doesn't own Oculus's tables. Nothing changed. Ask again with the owner's user name."
          : c.reason === "too_many_tries"
            ? "Too many wrong passwords: the install was withdrawn. Nothing changed."
            : "The database refused the owner's password, so nothing changed. Ask again with the right password."}
      </Note>
    );
  }
  if (c.state === "expired") {
    return (
      <Note tone="amber">
        The update job didn&apos;t start within 30 minutes of the request, so the password was
        forgotten and nothing changed. Check the host&apos;s scheduled jobs (cron), then ask again.
      </Note>
    );
  }
  return null;
}

type Phase = "idle" | "form" | "waiting" | "held" | "sent";

/** How often the page tries to hand the password over while the job hasn't started. */
export const HANDOFF_RETRY_MS = 5000;

function handoffProblem(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "owner_password_wrong":
        return "The database refused that password. Type the owner's password again.";
      case "not_database_owner":
        return "That database user doesn't own Oculus's tables. Give the owner's user name (the one that ran setup), and its password.";
      case "too_many_tries":
        return "Too many wrong passwords: the install was withdrawn. Ask again when you have the owner's password.";
      case "update_ticket_invalid":
      case "no_database_update_request":
        return "The install request is no longer waiting (it lapsed after 30 minutes, or someone withdrew or replaced it). Ask again.";
      case "no_database_update_waiting":
        return "That update isn't the one waiting any more. Reload the page and look again.";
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
  const reauth = useReauthenticated("For installing a database update");
  const fromCard = props.begin !== undefined;
  const skipBackup = props.begin?.backup === false;
  const [phase, setPhase] = useState<Phase>("idle");
  // The saved owner user name fills the field (S-263) until the person types.
  const [typedOwner, setOwner] = useState<string>();
  const owner = typedOwner ?? props.dbUpdate?.ownerRole ?? "";
  const [password, setPassword] = useState("");
  const [hostBackup, setHostBackup] = useState(false);
  const [problem, setProblem] = useState<string>();
  const beganAt = props.begin?.at ?? null;
  const beganHost = props.begin?.hostBackupConfirmed ?? false;
  // A new Install on the card opens the form (state kept from the props, not an effect).
  const [seenBegin, setSeenBegin] = useState<number | null>(null);
  if (beganAt !== null && beganAt !== seenBegin) {
    setSeenBegin(beganAt);
    setHostBackup(beganHost);
    setProblem(undefined);
    if (phase === "idle") setPhase("form");
  }
  const [busy, setBusy] = useState(false);
  // Each new password typed restarts the offers.
  const [attempt, setAttempt] = useState(0);
  // The password was refused: the page asks for it again.
  const [needsPassword, setNeedsPassword] = useState(false);
  // The server couldn't start a courier: keep the page open (S-330).
  const [fallback, setFallback] = useState(false);
  // Which courier took the password (its start, from the server; S-330).
  const [heldSince, setHeldSince] = useState<string | null>(null);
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
        setPhase(
          error instanceof ApiError && error.code === "not_database_owner" ? "form" : "idle",
        );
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
          const reply = await api<{ ticket: string; expiresAt: string }>(
            "/api/system/update/git-database",
            {
              body: skipBackup
                ? { commit: props.commit, hostBackupConfirmed: true, skipBackup: true }
                : { commit: props.commit, hostBackupConfirmed: hostBackup },
            },
          );
          ticket.current = reply.ticket;
          secret.current = password;
          ownerName.current = owner.trim();
          setPassword("");
          setFallback(false);
          setHeldSince(null);
          setPhase("waiting");
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setProblem(handoffProblem(error));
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
      setProblem(undefined);
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  const progress = props.dbUpdate?.progress ?? null;
  const request = props.dbUpdate?.request ?? null;
  const shownProgress =
    progress !== null &&
    (progress.commit === props.commit ||
      (DB_UPDATE_BUSY.has(progress.state) && progress.stale !== true))
      ? progress
      : null;
  const working =
    shownProgress !== null &&
    DB_UPDATE_BUSY.has(shownProgress.state) &&
    shownProgress.stale !== true;
  const changes = props.migrations === 1 ? "1 change" : `${String(props.migrations)} changes`;

  return (
    <div>
      {fromCard ? (
        <p className={styles.muted}>
          This update changes the database ({changes}), so it needs the database owner&apos;s
          password. You can also install it over SSH with <code>{props.command}</code>.
        </p>
      ) : (
        <Note tone="amber">
          A newer version (
          {props.version === null || props.version === undefined
            ? null
            : `version ${props.version}, `}
          commit <code>{props.commit.slice(0, 8)}</code>) changes the database ({changes}), so it
          waits for you. Update it here with the database owner&apos;s password, or over SSH with{" "}
          <code>{props.command}</code>.
        </Note>
      )}
      {shownProgress === null ? null : (
        <ProgressNote progress={shownProgress} version={props.version ?? null} />
      )}
      {phase === "idle" && !working && courier !== null ? <CourierNote courier={courier} /> : null}
      {reauth.form}
      {phase === "idle" && !working && !(fromCard && (request === null || request.mine)) ? (
        request !== null && !request.mine ? (
          <Note tone="blue">
            Another system manager asked for this install at {when(request.at)}; it waits for their
            password until {when(request.expiresAt)}.{" "}
            <Button variant="secondary" isDisabled={busy} onPress={() => void withdraw()}>
              Withdraw their request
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
            Update…
          </Button>
        )
      ) : null}
      {phase === "form" ? (
        <form onSubmit={(e) => void ask(e)} aria-label="Update with the database changes">
          <p>
            {skipBackup
              ? "Oculus doesn't back up first, as you chose (you confirmed your host's own backup). It applies the changes as the database's owner and switches to the new version."
              : "Oculus backs up the database first, then applies the changes as the database's owner and switches to the new version."}{" "}
            If anything fails, the site stays on its version. The owner&apos;s password goes to the
            server&apos;s update job (it starts within 5 minutes), is held only in memory until
            then, and is never stored. You don&apos;t need to keep this page open. You will be asked
            for your own password and code again.
          </p>
          <Field
            label="The database owner's user name"
            name="db-owner"
            value={owner}
            onChange={setOwner}
            autoComplete="off"
            help="The PostgreSQL user that ran Oculus's setup (on SiteGround, the one you made in Site Tools > Site > PostgreSQL), not the site's own database user."
            isRequired
            maxLength={63}
          />
          <Field
            label="The database owner's password"
            name="db-owner-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={setPassword}
            isRequired
            maxLength={1024}
          />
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
                I made a backup with my host just now (SiteGround: Site Tools &gt; Security &gt;
                Backups &gt; Create). Only needed when Oculus can&apos;t back up the database
                itself; without it, the update then stops before changing anything.
              </label>
            </div>
          )}
          <div className={styles.actions}>
            <Button
              type="submit"
              variant="primary"
              isDisabled={busy || owner.trim() === "" || password === ""}
            >
              Update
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
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      {phase === "sent" && shownProgress === null ? (
        <Note tone="blue">
          The update job has the password and is installing. This page updates by itself.
        </Note>
      ) : null}
      {phase === "held" && !working ? (
        <div>
          {courier !== null && courierRefused ? (
            <Note tone="amber" alert>
              The database refused that password. Type the owner&apos;s password again.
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
            <form onSubmit={retype} aria-label="The owner's password again">
              <Field
                label="The database owner's password"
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
                Send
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
              Update…
            </Button>
          ) : (
            <Button variant="secondary" isDisabled={busy} onPress={() => void withdraw()}>
              Withdraw
            </Button>
          )}
        </div>
      ) : null}
      {phase === "waiting" ? (
        <div>
          <Note tone={fallback ? "amber" : "blue"}>
            {fallback
              ? "This server couldn't hold the password for the update job, so keep this page open until the job takes it (the job starts within 5 minutes); then the password is forgotten and you can leave."
              : "Waiting for the server's update job to start. The password is handed to the server, which holds it in memory until the job takes it."}
          </Note>
          {needsPassword ? (
            <form onSubmit={retype} aria-label="The owner's password again">
              <Field
                label="The database owner's password"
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
                Send
              </Button>
            </form>
          ) : null}
          <Button variant="secondary" isDisabled={busy} onPress={() => void withdraw()}>
            Withdraw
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
