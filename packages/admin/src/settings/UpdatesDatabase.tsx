/**
 * Installing a waiting database update from the Updates tab on shared
 * hosting (T-126, D-308). The update job holds an update that changes the
 * database because migrations need the database owner's password, which the
 * server never keeps. Here a system manager signs in again (password and
 * two-step code), gives the owner's user name and password, and asks for the
 * install. The server answers a one-time ticket; this page keeps the ticket
 * and the password in memory only (never in storage) until the update job's
 * next run (cron, within 5 minutes) is listening, then sends them once and
 * forgets the password. The job backs up the database, runs the changes and
 * the writer's grants as the owner, and switches over; this panel shows its
 * progress, and on failure the backup it made.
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
import { Button, Field, Note } from "../components/ui";
import { useReauthenticated } from "../people/Reauth";
import styles from "../people/People.module.css";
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

/** What the last install from this tab did, in words. */
export function ProgressNote(props: { readonly progress: DbUpdateProgress }) {
  const p = props.progress;
  const commit = <code>{p.commit.slice(0, 8)}</code>;
  if (p.state === "updated") {
    return (
      <Note tone="green">
        The database update (commit {commit}) was installed at {when(p.at)}.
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
        The database update (commit {commit}) stopped at {when(p.at)} while{" "}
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
  return (
    <Note tone="blue">{BUSY_TEXT[p.state] ?? "Installing…"} This page updates by itself.</Note>
  );
}

type Phase = "idle" | "form" | "waiting" | "sent";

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
}) {
  const queries = useQueryClient();
  const reauth = useReauthenticated("For installing a database update");
  const [phase, setPhase] = useState<Phase>("idle");
  const [owner, setOwner] = useState("");
  const [password, setPassword] = useState("");
  const [hostBackup, setHostBackup] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  // Each new password typed restarts the offers.
  const [attempt, setAttempt] = useState(0);
  // The password was refused: the page asks for it again.
  const [needsPassword, setNeedsPassword] = useState(false);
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
        await api("/api/system/update/git-database/password", {
          body: { ticket: ticket.current, owner: ownerName.current, password: secret.current },
        });
        if (stopped()) return;
        forget();
        setPhase("sent");
        setProblem(undefined);
        await refresh();
      } catch (error) {
        if (stopped()) return;
        if (
          error instanceof ApiError &&
          (error.code === "update_job_not_waiting" ||
            error.code === "update_job_busy" ||
            error.code === "database_unreachable")
        ) {
          if (error.code === "database_unreachable") setProblem(handoffProblem(error));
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
            { body: { commit: props.commit, hostBackupConfirmed: hostBackup } },
          );
          ticket.current = reply.ticket;
          secret.current = password;
          ownerName.current = owner.trim();
          setPassword("");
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
    setAttempt((n) => n + 1);
  }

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
      <Note tone="amber">
        A newer version (commit <code>{props.commit.slice(0, 8)}</code>) changes the database (
        {changes}), so it waits for you. Install it here with the database owner&apos;s password, or
        over SSH with <code>{props.command}</code>.
      </Note>
      {shownProgress === null ? null : <ProgressNote progress={shownProgress} />}
      {reauth.form}
      {phase === "idle" && !working ? (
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
            Install the database update…
          </Button>
        )
      ) : null}
      {phase === "form" ? (
        <form onSubmit={(e) => void ask(e)} aria-label="Install the database update">
          <p>
            Oculus backs up the database first, then applies the changes as the database&apos;s
            owner and switches to the new version. If anything fails, the site stays on its version.
            The owner&apos;s password goes once to the server&apos;s update job (within 5 minutes)
            and is never stored. Keep this page open until it has been sent. You will be asked for
            your own password and code again.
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
              Backups &gt; Create). Only needed when Oculus can&apos;t back up the database itself;
              without it, the update then stops before changing anything.
            </label>
          </div>
          <div className={styles.actions}>
            <Button
              type="submit"
              variant="primary"
              isDisabled={busy || owner.trim() === "" || password === ""}
            >
              Install
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setPhase("idle");
                setPassword("");
                setProblem(undefined);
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
      {phase === "waiting" ? (
        <div>
          <Note tone="blue">
            Waiting for the server&apos;s update job to start (it runs every 5 minutes). Keep this
            page open: the password is sent as soon as the job is ready, then forgotten.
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
