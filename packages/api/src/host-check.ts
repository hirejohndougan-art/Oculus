/**
 * The host check (T-111a, D-234): Oculus tries, for real, what its host lets
 * it do, and says for each feature which way it works here, what fell back
 * and why, and a plain fix for each problem. Never guessed from the host's
 * name. Run by `npm run host:check` (host-check-cli.ts) and with Oculus's
 * checks on itself (the Problems screen, T-107d), so the same report is
 * printed and shown.
 *
 * What a probe may do: connect and read (the database, clamd's `zPING`,
 * the mail server's greeting and sign-in without sending, a TLS handshake
 * with an outside host), start a tiny child process, and write then delete
 * one empty file in the files folder. It changes nothing it can't undo and
 * writes nowhere but Oculus's own folders. It never prints a setting's
 * value: a password, a URL, a path.
 *
 * Each result says what is in use and how sure that is:
 * - `ok`: the best way works;
 * - `fallback`: a lesser way is in use, which is as safe (one-request mode
 *   when the host refuses ports);
 * - `warning`: it works with something missing (no virus scanner, no
 *   pg_dump), named, with the fix;
 * - `stop`: this can't work here, or only less safely, so it doesn't run
 *   (an owner's database connection, a PostgreSQL older than 15).
 *
 * Never weaker: where the only working way would be less safe, the result
 * is `stop`, never a fallback (T-111).
 */
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { open, stat, statfs, unlink } from "node:fs/promises";
import { createServer } from "node:net";
import { isAbsolute, join } from "node:path";
import { connect as tlsConnect } from "node:tls";
import {
  findToolsFor,
  installTools,
  restoresInto,
  readCronRuns,
  sql,
  type CronRuns,
  type Queryable,
  type SavedHostCheck,
} from "@oculus/db";
import { pingClamd } from "@oculus/service";
import { writerConnectionRefusal } from "./admin-cli.js";
import {
  ALWAYS_ON_HEALTH_PATH,
  ALWAYS_ON_TOKEN_HEADER,
  ALWAYS_ON_URL_ENV,
  RUNNING_ROOT,
  alwaysOnToken,
  codeVersionOf,
  filesIdOf,
} from "./always-on-settings.js";
import { scannerFromEnv } from "./file-scanning.js";
import { classifyMailError } from "./mail-outbox.js";
import { MailConfigError, smtpConfigFromEnv, type SmtpConfig } from "./mail.js";
import { bytesText, phpUploadBytes, type PhpLimits } from "./php-limits.js";

type Env = Readonly<Record<string, string | undefined>>;

export type HostStatus = "ok" | "fallback" | "warning" | "stop";

/** One feature's result. */
export interface HostProbe {
  /** A code name: `serving`, `jobs`, `database`, … */
  readonly feature: string;
  /** The feature in plain words. */
  readonly label: string;
  readonly status: HostStatus;
  /** The way in use here, in plain words ("a port of its own"). */
  readonly using: string;
  /** What was found. Never a setting's value. */
  readonly detail: string;
  /** What to do about a fallback, warning or stop. */
  readonly fix?: string;
  /**
   * A warning the install was built to live with (no virus scanner set up:
   * Oculus warns and keeps running, John's decision of Nov 30 2026). It
   * stays on System settings › Health but isn't put on the Problems list,
   * where it would stay open for good.
   */
  readonly accepted?: true;
}

/** How Oculus is being run. */
export type ServingMode = "port" | "one-request" | "unknown";

/** The things a probe does, replaceable in tests. */
export interface HostCheckDeps {
  /** Listens on a free loopback port and closes it; rejects with the error the host gave. */
  readonly tryListen: () => Promise<void>;
  /** Starts `node -e ""` and waits for it. */
  readonly tryChild: () => Promise<void>;
  /**
   * The major version of the PostgreSQL client tools: the first found at
   * least `minMajor` (the server's), else the newest found (S-175), or why
   * there are none.
   */
  readonly pgTools: (env: Env, minMajor: number) => Promise<{ readonly major: number }>;
  /** Whether clamd answers. */
  readonly clamdAnswers: (env: Env) => Promise<boolean>;
  /** Connects to the mail server, starts TLS and signs in, sending nothing. */
  readonly verifySmtp: (config: SmtpConfig) => Promise<void>;
  /** A TLS handshake with `host`:443 within the time limit. */
  readonly reach: (host: string) => Promise<void>;
  /** Free bytes where `dir` is. */
  readonly freeBytes: (dir: string) => Promise<number>;
  /** When the host's cron last ran (T-111e); never: undefined. */
  readonly cronRuns: (db: Queryable) => Promise<CronRuns | undefined>;
  /** The always-running app's health answer (S-186c): its HTTP status and JSON. */
  readonly alwaysOnHealth: (
    url: string,
    token: string,
  ) => Promise<{ readonly status: number; readonly body: unknown }>;
  /** This copy's commit, to compare with the always-running app's. */
  readonly ownVersion: () => string | null;
  /**
   * The engine that reads scans (T-117b, D-401): the host's `tesseract`
   * command, else the built-in one (T-117c, D-438); its version and
   * languages; undefined when OCULUS_OCR=off; rejects when there is none.
   */
  readonly tesseract: (env: Env) => Promise<
    | {
        readonly version: string;
        readonly major: number;
        readonly languages: readonly string[];
        readonly engine?: "command" | "wasm";
      }
    | undefined
  >;
}

export interface HostCheckInput {
  readonly env: Env;
  /** The writer connection, when one could be opened. */
  readonly db?: Queryable;
  /** Why no connection could be opened (no URL, not a URL). */
  readonly dbProblem?: string;
  /** Known when run inside the server; the command line tries a port. */
  readonly mode: ServingMode;
  /** The admin build's folder. */
  readonly adminDir: string;
  /** PHP's limits, in one-request mode when the check runs in a web request (T-111g). */
  readonly phpLimits?: PhpLimits;
  readonly deps?: Partial<HostCheckDeps>;
}

/** Each probe's own time limit. */
export const PROBE_TIMEOUT_MS = 10_000;
/** The oldest PostgreSQL Oculus runs on (T-111). */
export const MIN_POSTGRES_MAJOR = 15;
/** The update source's host, when updates come from GitHub. */
const GITHUB_API = "api.github.com";

function withTimeout<T>(work: Promise<T>, ms = PROBE_TIMEOUT_MS): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("timed out"));
    }, ms);
    timer.unref();
  });
  return Promise.race([work, limit]).finally(() => {
    clearTimeout(timer);
  });
}

/** An error's system code (EPERM, ECONNREFUSED, …), never its message (it can hold a path or value). */
function codeOf(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && /^[A-Z0-9_]{2,40}$/.test(code)) return code;
    const response = (error as { responseCode?: unknown }).responseCode;
    if (typeof response === "number") return `SMTP ${String(response)}`;
    if (error instanceof Error && error.message === "timed out") return "timed out";
  }
  return "failed";
}

export const defaultHostCheckDeps: HostCheckDeps = {
  tryListen: () =>
    new Promise<void>((resolve, reject) => {
      const server = createServer();
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        server.close(() => {
          resolve();
        });
      });
    }),
  tryChild: () =>
    new Promise<void>((resolve, reject) => {
      execFile(process.execPath, ["-e", ""], { timeout: PROBE_TIMEOUT_MS }, (error) => {
        if (error === null) resolve();
        else reject(error instanceof Error ? error : new Error("failed"));
      });
    }),
  pgTools: async (env, minMajor) => {
    // pg_dump's version stands for the pair: toolCandidates only lists
    // folders that hold both.
    const found = await findToolsFor({ ...env }, ["pg_dump", "pg_restore"], minMajor);
    return { major: found.major };
  },
  clamdAnswers: async (env) => {
    const settings = scannerFromEnv(env);
    if (settings === undefined) return false;
    return pingClamd({ ...settings.clamd, timeoutMs: PROBE_TIMEOUT_MS });
  },
  verifySmtp: async (config) => {
    // Loaded when used, never at start (S-188e, D-313).
    const { default: nodemailer } = await import("nodemailer");
    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.tls === "implicit",
      requireTLS: config.tls === "starttls",
      ignoreTLS: config.tls === "none",
      ...(config.user === undefined || config.password === undefined
        ? {}
        : { auth: { user: config.user, pass: config.password } }),
      tls: { minVersion: "TLSv1.2", rejectUnauthorized: true },
      connectionTimeout: PROBE_TIMEOUT_MS,
      greetingTimeout: PROBE_TIMEOUT_MS,
      socketTimeout: PROBE_TIMEOUT_MS,
      logger: false,
      debug: false,
    });
    try {
      await transporter.verify();
    } finally {
      transporter.close();
    }
  },
  reach: (host) =>
    new Promise<void>((resolve, reject) => {
      const socket = tlsConnect({ host, port: 443, servername: host, timeout: PROBE_TIMEOUT_MS });
      socket.once("secureConnect", () => {
        socket.end();
        resolve();
      });
      socket.once("timeout", () => {
        socket.destroy();
        reject(new Error("timed out"));
      });
      socket.once("error", reject);
    }),
  freeBytes: async (dir) => {
    const s = await statfs(dir);
    return s.bavail * s.bsize;
  },
  cronRuns: (db) => readCronRuns(db),
  alwaysOnHealth: async (url, token) => {
    const response = await fetch(`${url.replace(/\/+$/, "")}${ALWAYS_ON_HEALTH_PATH}`, {
      headers: { [ALWAYS_ON_TOKEN_HEADER]: token },
      redirect: "manual",
      signal: AbortSignal.timeout(5_000),
    });
    const text = await response.text();
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
    return { status: response.status, body };
  },
  ownVersion: () => codeVersionOf(RUNNING_ROOT, process.env),
  // Loaded when used, never at start-up (S-188).
  tesseract: async (env) => (await import("./ocr.js")).findOcrEngine(env),
};

// ---------------------------------------------------------------- probes

async function serving(input: HostCheckInput, deps: HostCheckDeps): Promise<HostProbe> {
  const base = { feature: "serving", label: "Serving pages" };
  if (input.mode === "port") {
    return {
      ...base,
      status: "ok",
      using: "a port of its own",
      detail: "Oculus listens on a port.",
    };
  }
  if (input.mode === "one-request") {
    return {
      ...base,
      status: "fallback",
      using: "one-request mode (SH-1)",
      detail:
        "The host's web server starts Oculus for each request (deploy/siteground). The sign-in and deed form limits are counted in the database there, so they hold (T-111b). It is as safe, and slower.",
      fix: "Nothing to do. A host that allows a port of its own (a VPS, or a Node.js app on a plan that has it) runs Oculus faster.",
    };
  }
  try {
    await withTimeout(deps.tryListen());
    return {
      ...base,
      status: "ok",
      using: "a port of its own",
      detail: "This host lets Oculus listen on a port.",
    };
  } catch (error) {
    const code = codeOf(error);
    if (code === "EPERM" || code === "EACCES") {
      return {
        ...base,
        status: "fallback",
        using: "one-request mode (SH-1)",
        detail: `This host refuses to let programs listen on a port (${code}), as shared hosting does.`,
        fix: "Install with deploy/siteground (index.php and .htaccess in the site's folder, the cron line for background jobs). See its README.",
      };
    }
    return {
      ...base,
      status: "warning",
      using: "unknown",
      detail: `Listening on a port failed (${code}).`,
      fix: "Ask your host whether Node.js programs may listen on a port.",
    };
  }
}

/** How often the host's cron is expected to start Oculus (`OCULUS_CRON_EVERY_MINUTES`, 1 to 60; default 5). */
export function cronEveryMinutes(env: Env): number {
  const text = (env.OCULUS_CRON_EVERY_MINUTES ?? "").trim();
  const n = /^\d{1,2}$/.test(text) ? Number(text) : 5;
  return n >= 1 && n <= 60 ? n : 5;
}

/** After how long without a run cron counts as stopped (T-111e): three missed runs, at least 15 minutes. */
export function cronOverdueSeconds(env: Env): number {
  return Math.max(15 * 60, 3 * cronEveryMinutes(env) * 60);
}

/** A span of seconds in plain words ("12 minutes", "3 hours", "2 days"). */
export function ago(seconds: number): string {
  const unit = (n: number, word: string) => `${String(n)} ${word}${n === 1 ? "" : "s"}`;
  if (seconds < 120) return unit(Math.max(0, Math.round(seconds)), "second");
  if (seconds < 2 * 3600) return unit(Math.round(seconds / 60), "minute");
  if (seconds < 2 * 86_400) return unit(Math.round(seconds / 3600), "hour");
  return unit(Math.round(seconds / 86_400), "day");
}

const CRON_LINE =
  "cd <oculus folder> && UV_THREADPOOL_SIZE=1 node --v8-pool-size=1 --disable-wasm-trap-handler packages/api/dist/with-env.js ~/oculus.env -- node --v8-pool-size=1 --disable-wasm-trap-handler --wasm-max-mem-pages=2048 packages/api/dist/cgi-cron.js";

/**
 * Background jobs (T-111a; T-111e): timers on a port; in one-request mode
 * the host's cron, with a warning when it hasn't run for longer than it
 * should, its runs are cut off before they end, or its last run failed.
 */
export async function jobsProbe(
  input: Pick<HostCheckInput, "env" | "db">,
  servingProbe: Pick<HostProbe, "using">,
  deps: Pick<HostCheckDeps, "cronRuns"> = defaultHostCheckDeps,
): Promise<HostProbe> {
  const base = { feature: "jobs", label: "Background jobs" };
  if (!servingProbe.using.startsWith("one-request")) {
    return {
      ...base,
      status: "ok",
      using: "timers inside the server",
      detail: "The running server runs them.",
    };
  }
  const every = cronEveryMinutes(input.env);
  const fallback = {
    ...base,
    status: "fallback" as const,
    using: "the host's cron",
    fix: `Nothing to do while it runs. The cron line, every ${String(every)} minutes: ${CRON_LINE} (deploy/siteground's README has it).`,
  };
  const about =
    "In one-request mode nothing runs between requests, so the cleanup, alert emails, automatic updates and the daily host check run from the host's cron.";
  if (input.db === undefined) return { ...fallback, detail: about };
  let runs: CronRuns | undefined;
  try {
    runs = await withTimeout(deps.cronRuns(input.db));
  } catch (error) {
    return {
      ...base,
      status: "warning",
      using: "the host's cron",
      detail: `${about} When it last ran couldn't be read (${codeOf(error)}).`,
      fix: "Check again in a few minutes. If this stays, check that the database is up to date (npm run db:migrate).",
    };
  }
  const overdue = cronOverdueSeconds(input.env);
  const cronFix = (why: string) =>
    `${why} In the host's cron settings (on SiteGround: Site Tools › Devs › Cron Jobs), run every ${String(every)} minutes: ${CRON_LINE}. If the host runs cron less often, set OCULUS_CRON_EVERY_MINUTES to match. The cron job's output (~/oculus-cron.log with the README's line) says why a run failed.`;
  if (runs === undefined) {
    return {
      ...base,
      status: "warning",
      using: "none yet",
      detail:
        "The host's cron hasn't run Oculus's background jobs yet, so old sign-ins aren't cleaned up, alert emails aren't sent and automatic updates don't happen.",
      fix: cronFix("Add the cron job."),
    };
  }
  if (runs.sinceStartSeconds > overdue) {
    return {
      ...base,
      status: "warning",
      using: "the host's cron (stopped)",
      detail: `The host's cron last ran Oculus ${ago(runs.sinceStartSeconds)} ago; it should run every ${String(every)} minutes. Until it runs again, old sign-ins aren't cleaned up, alert emails aren't sent and automatic updates don't happen.`,
      fix: cronFix("Check that the cron job is still there and turned on."),
    };
  }
  if (
    runs.runs >= 2 &&
    (runs.sinceFinishSeconds === undefined || runs.sinceFinishSeconds > overdue)
  ) {
    return {
      ...base,
      status: "warning",
      using: "the host's cron (cut off)",
      detail: `The host's cron starts Oculus (last ${ago(runs.sinceStartSeconds)} ago), but ${runs.sinceFinishSeconds === undefined ? "no run has" : `no run has for ${ago(runs.sinceFinishSeconds)}`} reached its end: the host may stop it early.`,
      fix: "Lower OCULUS_CRON_SECONDS (default 50) so a run ends before the host's time limit, and check the cron job's output for the reason.",
    };
  }
  if (runs.outcome === "failed") {
    return {
      ...base,
      status: "warning",
      using: "the host's cron",
      detail: `The host's cron last ran Oculus ${ago(runs.sinceStartSeconds)} ago, but the last run that finished failed.`,
      fix: "Read the cron job's output (~/oculus-cron.log with the README's line) for \"Oculus cron did not run\" and its reason.",
    };
  }
  return {
    ...fallback,
    detail: `${about} It last ran ${ago(runs.sinceStartSeconds)} ago.`,
  };
}

/**
 * The saved check with its background jobs result replaced by one read now
 * (T-111e): the saved check is made during cron's own run, so it can't say
 * that cron stopped. A change from the saved result is shown as one.
 */
export function liveJobsOver(
  saved: readonly SavedHostCheck[],
  live: HostProbe,
  now: string,
): readonly SavedHostCheck[] {
  return saved.map((old) => {
    if (old.feature !== live.feature) return old;
    const changed = live.status !== old.status || live.using !== old.using;
    return {
      feature: live.feature,
      label: live.label,
      status: live.status,
      using: live.using,
      detail: live.detail,
      ...(live.fix === undefined ? {} : { fix: live.fix }),
      ...(changed
        ? { previous: { status: old.status, using: old.using, at: old.checkedAt } }
        : old.previous === undefined
          ? {}
          : { previous: old.previous }),
      checkedAt: now,
      version: old.version,
    };
  });
}

async function database(input: HostCheckInput, deps: HostCheckDeps): Promise<HostProbe[]> {
  const base = { feature: "database", label: "Database" };
  const db = input.db;
  if (db === undefined) {
    return [
      {
        ...base,
        status: "stop",
        using: "none",
        detail: input.dbProblem ?? "OCULUS_DATABASE_URL is not set.",
        fix: "Set OCULUS_DATABASE_URL to the writer role's account (see the admin guide).",
      },
    ];
  }
  const out: HostProbe[] = [];
  let major: number | undefined;
  try {
    const rows = await withTimeout(
      db.rows<{ v: string }>(sql`SELECT pg_catalog.current_setting('server_version_num') AS v`),
    );
    major = Math.floor(Number(rows[0]?.v ?? "0") / 10_000);
  } catch (error) {
    return [
      {
        ...base,
        status: "stop",
        using: "none",
        detail: `Oculus can't reach the database (${codeOf(error)}).`,
        fix: "Check that PostgreSQL is running and OCULUS_DATABASE_URL names it.",
      },
    ];
  }
  if (major < MIN_POSTGRES_MAJOR) {
    out.push({
      ...base,
      status: "stop",
      using: `PostgreSQL ${String(major)}`,
      detail: `The database is PostgreSQL ${String(major)}; Oculus needs ${String(MIN_POSTGRES_MAJOR)} or newer.`,
      fix: `Ask your host for PostgreSQL ${String(MIN_POSTGRES_MAJOR)} or newer (a newer database on the same plan, or a move).`,
    });
    return out;
  }
  const refusal = await writerConnectionRefusal(db, input.env);
  out.push(
    refusal === undefined
      ? {
          ...base,
          status: "ok",
          using: `PostgreSQL ${String(major)}, the writer role`,
          detail: "Oculus connects as its own writer role, with no more rights than it needs.",
        }
      : {
          ...base,
          status: "stop",
          using: `PostgreSQL ${String(major)}`,
          // Names codes and, for a shared host, the REVOKE to ask for; never a value.
          detail: refusal,
          fix: "Oculus never runs with an owner's or superuser's rights. Fix the role as described, or ask your host to.",
        },
  );
  // Backups: pg_dump and pg_restore of the server's version or newer.
  try {
    const tools = await withTimeout(deps.pgTools(input.env, major));
    out.push(
      restoresInto(tools.major, major)
        ? {
            feature: "backups",
            label: "Backups",
            status: "ok",
            using: `pg_dump and pg_restore ${String(tools.major)}`,
            detail: "Backups, and the backup before an update, use PostgreSQL's own tools.",
          }
        : tools.major >= major
          ? {
              feature: "backups",
              label: "Backups",
              status: "warning",
              using: `pg_dump and pg_restore ${String(tools.major)}`,
              detail: `These tools are too new for the database (${String(major)}): Oculus can make backups with them, but such a backup can't be restored into a PostgreSQL ${String(major)} database, only into 17 or newer.`,
              fix: `${installTools(major)}; then make a new backup.`,
            }
          : {
              feature: "backups",
              label: "Backups",
              status: "warning",
              using: "none",
              detail: `The newest pg_dump found is version ${String(tools.major)}, older than the database (${String(major)}), so it can't back it up. A database update then goes ahead only once a system manager confirms the host's own backup (D-271).`,
              fix: `Install the PostgreSQL ${String(major)} client tools, or set PG_BIN to their folder. Until then, keep your host's backups (on SiteGround: Site Tools, Security, Backups; check that a backup's Restore Databases lists the PostgreSQL database) and make one by hand before a database update.`,
            },
    );
  } catch {
    out.push({
      feature: "backups",
      label: "Backups",
      status: "warning",
      using: "none",
      detail:
        "pg_dump and pg_restore weren't found, so Oculus can't make backups or the backup before an update here. A database update then goes ahead only once a system manager confirms the host's own backup (D-271).",
      fix: "Install the PostgreSQL client tools (or set PG_BIN to their folder). Until then, keep your host's backups (on SiteGround: Site Tools, Security, Backups; check that a backup's Restore Databases lists the PostgreSQL database) and make one by hand before a database update.",
    });
  }
  return out;
}

/** How images are made, as set (`OCULUS_IMAGE_WORK`): `process`, `in-process`, or `auto` (unset). */
export type ImageWorkSetting = "process" | "in-process" | "auto";

/** `OCULUS_IMAGE_WORK`, read; anything else is an error naming the variable, never its value. */
export function imageWorkFromEnv(env: Env): ImageWorkSetting {
  const text = (env.OCULUS_IMAGE_WORK ?? "").trim();
  if (text === "" || text === "auto") return "auto";
  if (text === "process" || text === "in-process") return text;
  throw new Error('OCULUS_IMAGE_WORK must be "process", "in-process" or "auto".');
}

/**
 * The way in use when the host refused a child process twice (T-111f): the
 * one saved result that moves image work in process when it is `auto`.
 */
export const IMAGES_IN_PROCESS = "in Oculus's own process, with smaller limits (T-111f)";

/** In plain words, what is made in process (T-111f; IN_PROCESS_LIMITS in @oculus/service). */
const IN_PROCESS_WORDS =
  "thumbnails and zoom images are made inside Oculus's own process, from JPEG, PNG and GIF files up to 12 MiB and 16 megapixels; larger images and WebP files show a placeholder saying they are too large to preview on this host, and zoom images (IIIF) aren't made";

async function imageWork(input: HostCheckInput, deps: HostCheckDeps): Promise<HostProbe> {
  const base = { feature: "images", label: "Image work" };
  let setting: ImageWorkSetting;
  try {
    setting = imageWorkFromEnv(input.env);
  } catch (error) {
    return {
      ...base,
      status: "stop",
      using: "none",
      detail: error instanceof Error ? error.message : "OCULUS_IMAGE_WORK can't be read.",
      fix: "Correct OCULUS_IMAGE_WORK, or remove it so Oculus chooses.",
    };
  }
  if (setting === "in-process") {
    return {
      ...base,
      status: "fallback",
      using: "in Oculus's own process (OCULUS_IMAGE_WORK), with smaller limits",
      detail: `As set, ${IN_PROCESS_WORDS}.`,
      fix: "Where the host lets Oculus start a child process, remove OCULUS_IMAGE_WORK so every image gets a thumbnail.",
    };
  }
  try {
    // Tried twice: one refusal under a passing load (EAGAIN, a busy
    // moment) mustn't move image work into the server's own process.
    await withTimeout(deps.tryChild()).catch(() => withTimeout(deps.tryChild()));
    return {
      ...base,
      status: "ok",
      using: "a capped child process (D-097)",
      detail: "Thumbnails and zoom images are made in a separate process with its own limits.",
    };
  } catch (error) {
    const code = codeOf(error);
    if (setting === "process") {
      return {
        ...base,
        status: "stop",
        using: "none",
        detail: `This host won't start a child process (${code}), and OCULUS_IMAGE_WORK=process asks for one, so thumbnails and zoom images can't be made.`,
        fix: "Ask your host to allow Node.js to start child processes, or remove OCULUS_IMAGE_WORK so Oculus makes smaller ones in its own process.",
      };
    }
    // T-111f: the strict plan holds the memory there, within smaller
    // limits. A warning, so the Problems list says images are made without
    // the decoder process's hard cap and larger ones get no preview.
    return {
      ...base,
      status: "warning",
      using: IMAGES_IN_PROCESS,
      detail: `This host won't start a child process (${code}), so ${IN_PROCESS_WORDS}.`,
      fix: "Ask your host to allow Node.js to start child processes, so every image gets a thumbnail.",
    };
  }
}

async function scanning(input: HostCheckInput, deps: HostCheckDeps): Promise<HostProbe> {
  const base = { feature: "scanning", label: "Virus scanning" };
  let configured: ReturnType<typeof scannerFromEnv>;
  try {
    configured = scannerFromEnv(input.env);
  } catch {
    return {
      ...base,
      status: "stop",
      using: "none",
      detail: "A virus scanner setting (OCULUS_CLAMD_…) is malformed, so the server won't start.",
      fix: "Correct the OCULUS_CLAMD_ settings (see the admin guide).",
    };
  }
  if (configured === undefined) {
    return {
      ...base,
      status: "warning",
      using: "none",
      detail: "No virus scanner is set up, so uploads aren't scanned (S-040b).",
      fix: "Install ClamAV (clamd) and set OCULUS_CLAMD_SOCKET, or ask your host whether it offers one.",
      accepted: true,
    };
  }
  const socket = "socket" in configured.clamd.address;
  const answers = await withTimeout(deps.clamdAnswers(input.env)).catch(() => false);
  return answers
    ? {
        ...base,
        status: "ok",
        using: socket ? "clamd on its socket" : "clamd over TCP on this machine",
        detail: "clamd answers; uploads are scanned.",
      }
    : {
        ...base,
        status: "warning",
        using: socket ? "clamd on its socket" : "clamd over TCP on this machine",
        detail: "clamd is set up but doesn't answer, so uploads wait or go unscanned.",
        fix: "Start clamd (systemctl start clamav-daemon) and check the socket or port in OCULUS_CLAMD_….",
      };
}

async function email(input: HostCheckInput, deps: HostCheckDeps): Promise<HostProbe> {
  const base = { feature: "email", label: "Email" };
  if ((input.env.OCULUS_SMTP_HOST ?? "").trim() === "") {
    return {
      ...base,
      status: "warning",
      using: "none",
      detail:
        "No mail server is set, so password resets, invitations and alerts can't be sent (in production the server won't start).",
      fix: "Set OCULUS_SMTP_HOST, OCULUS_SMTP_PORT, OCULUS_SMTP_USER, its password and OCULUS_MAIL_FROM (your host's or mail provider's settings).",
    };
  }
  let config: SmtpConfig;
  try {
    config = smtpConfigFromEnv(input.env);
  } catch (error) {
    return {
      ...base,
      status: "stop",
      using: "none",
      // MailConfigError messages name the variable, never its value.
      detail: error instanceof MailConfigError ? error.message : "The mail settings can't be read.",
      fix: "Correct the mail settings named above.",
    };
  }
  try {
    await withTimeout(deps.verifySmtp(config), PROBE_TIMEOUT_MS * 3);
    return {
      ...base,
      status: "ok",
      using: `SMTP (${config.tls === "implicit" ? "TLS" : config.tls === "starttls" ? "STARTTLS" : "this machine"})`,
      detail: "The mail server answered and accepted the sign-in. Nothing was sent.",
    };
  } catch (error) {
    // The mail library says ESOCKET for every fault of the connection, with
    // the reason in `originalCode` (S-1552).
    const given = codeOf(error);
    const original = codeOf({ code: (error as { originalCode?: unknown } | null)?.originalCode });
    const code = given === "ESOCKET" && original !== "failed" ? original : given;
    const why =
      classifyMailError(error) === "tls" || code === "CERT_HAS_EXPIRED"
        ? "TLS failed (wrong TLS setting for this port, or a certificate that isn't for this server's name)"
        : code === "ECONNREFUSED"
          ? "the mail server refused the connection (wrong port?)"
          : code === "ETIMEDOUT" || code === "ESOCKET" || code === "timed out"
            ? "no answer (the host may block outgoing mail on this port)"
            : code === "EAUTH" || code.startsWith("SMTP 5")
              ? "the sign-in was refused (user or password)"
              : code === "ENOTFOUND" || code === "EDNS"
                ? "the mail server's name wasn't found"
                : `it failed (${code})`;
    return {
      ...base,
      status: "warning",
      using: "SMTP",
      detail: `Email can't be sent: ${why}.`,
      fix: "Check OCULUS_SMTP_HOST, OCULUS_SMTP_PORT and OCULUS_SMTP_TLS against your mail provider's settings, and ask your host whether outgoing mail on that port is allowed.",
    };
  }
}

async function filesFolder(input: HostCheckInput, deps: HostCheckDeps): Promise<HostProbe> {
  const base = { feature: "files", label: "Files folder" };
  const dir = (input.env.OCULUS_FILES_DIR ?? "").trim();
  if (dir === "" || !isAbsolute(dir)) {
    return {
      ...base,
      status: "stop",
      using: "none",
      detail: "OCULUS_FILES_DIR isn't set to a full path, so uploads can't be kept.",
      fix: "Set OCULUS_FILES_DIR to a folder outside the website's own folder (for example ~/oculus-files, written out in full).",
    };
  }
  try {
    if (!(await stat(dir)).isDirectory()) throw new Error("not a folder");
  } catch {
    return {
      ...base,
      status: "stop",
      using: "none",
      detail: "OCULUS_FILES_DIR doesn't name a folder that exists.",
      fix: "Make the folder (readable only by the account Oculus runs as), then check again.",
    };
  }
  // Inside the website's folder, the web server could serve files without
  // Oculus's checks (M-001): never, so that is a stop.
  const parts = dir.split(/[\\/]+/);
  if (parts.some((p) => ["public_html", "www", "htdocs", "httpdocs", "wwwroot"].includes(p))) {
    return {
      ...base,
      status: "stop",
      using: "none",
      detail:
        "The files folder is inside the website's own folder, where the web server could hand files out without Oculus's checks.",
      fix: "Move it outside the website's folder (for example next to public_html, not in it) and change OCULUS_FILES_DIR.",
    };
  }
  const probe = join(dir, `.oculus-host-check-${randomBytes(8).toString("hex")}`);
  try {
    const handle = await open(probe, "wx", 0o600);
    await handle.close();
    await unlink(probe);
  } catch (error) {
    return {
      ...base,
      status: "stop",
      using: "none",
      detail: `Oculus can't write in the files folder (${codeOf(error)}).`,
      fix: "Give the account Oculus runs as permission to write in the folder.",
    };
  }
  const minText = (input.env.OCULUS_FILES_MIN_FREE_MIB ?? "").trim();
  const minBytes = /^\d{1,7}$/.test(minText) ? Number(minText) * 1024 * 1024 : 2 * 1024 ** 3;
  try {
    const free = await deps.freeBytes(dir);
    const gib = (free / 1024 ** 3).toFixed(1);
    if (free < minBytes) {
      return {
        ...base,
        status: "warning",
        using: "the files folder",
        detail: `Only ${gib} GiB is free; uploads stop below ${String(Math.round(minBytes / 1024 ** 2))} MiB.`,
        fix: "Free up space, or ask your host for more.",
      };
    }
    // Before it runs low (T-208d): a site grows by its pages and records too, with no other limit.
    if (free < minBytes + LOW_SPACE_BYTES) {
      return {
        ...base,
        status: "warning",
        using: "the files folder",
        detail: `The server's disk is filling up: ${gib} GiB is free. Files, records and pages all need room, and uploads stop below ${String(Math.round(minBytes / 1024 ** 2))} MiB.`,
        fix: "Free up space, or ask your host for more, before it runs out.",
      };
    }
    return {
      ...base,
      status: "ok",
      using: "the files folder",
      detail: `Writable, outside the website's folder, ${gib} GiB free.`,
    };
  } catch {
    return {
      ...base,
      status: "ok",
      using: "the files folder",
      detail: "Writable and outside the website's folder (the free space couldn't be read).",
    };
  }
}

/** How much more than the uploads' own floor is still low: 3 GiB. */
const LOW_SPACE_BYTES = 3 * 1024 ** 3;
/** The hosting plan's disk space in GiB (T-208d). */
export const DISK_LIMIT_ENV = "OCULUS_DISK_LIMIT_GIB";

/**
 * How full the hosting plan's own space is (T-208d). On shared hosting the
 * free space a program sees is the whole server's, not the plan's, so
 * nothing would warn before the plan is full: with the plan's space set,
 * what Oculus keeps (the database and the stored files) is held against it.
 * Unset, no line of its own.
 */
async function planSpace(input: HostCheckInput): Promise<HostProbe | undefined> {
  const text = (input.env[DISK_LIMIT_ENV] ?? "").trim();
  if (text === "") return undefined;
  const base = { feature: "disk", label: "Disk space" };
  if (!/^[1-9]\d{0,5}$/.test(text)) {
    return {
      ...base,
      status: "warning",
      using: "unknown",
      detail: `${DISK_LIMIT_ENV} isn't a whole number of GiB, so nothing warns before the space runs out.`,
      fix: `Set ${DISK_LIMIT_ENV} to your hosting plan's disk space, such as 40.`,
    };
  }
  if (input.db === undefined) return undefined;
  const [row] = await withTimeout(
    input.db.rows<{ database: string; files: string }>(sql`
      SELECT pg_catalog.pg_database_size(pg_catalog.current_database())::text AS database,
             (SELECT coalesce(sum(d.byte_size), 0)::text FROM public.file_fixity_due d
              WHERE d.location = 'primary') AS files`),
  );
  const [database, files] = [Number(row?.database ?? 0), Number(row?.files ?? 0)];
  const limit = Number(text) * 1024 ** 3;
  const gib = (bytes: number) => (bytes / 1024 ** 3).toFixed(1);
  const left = limit - database - files;
  const detail = `Oculus uses ${gib(database + files)} of your plan's ${text} GiB (the database ${gib(database)}, stored files ${gib(files)}). Backups kept here and anything else in the account come on top.`;
  return left < Math.max(limit / 10, LOW_SPACE_BYTES)
    ? {
        ...base,
        status: "warning",
        using: "the hosting plan's space",
        detail: `The space is running low. ${detail}`,
        fix: "Free up space (old backups, removed files under System settings), or ask your host for a bigger plan, before it is full: a full disk stops every save.",
      }
    : { ...base, status: "ok", using: "the hosting plan's space", detail };
}

/**
 * The second storage location (T-144b7, D-549; John's answer 1): a warning
 * until one is set, so the wizard and the Problems list push for it; a
 * warning too when it can't be used, or is on the files folder's own disk.
 */
export async function secondLocationProbe(
  input: HostCheckInput,
  deps: HostCheckDeps,
): Promise<HostProbe> {
  const base = { feature: "second-location", label: "Second storage location" };
  // Loaded only when the check runs (S-188's start-up budget).
  const { SECOND_LOCATION_WORDS, secondLocation } = await import("./second-location.js");
  let hasCopies = false;
  if (input.db !== undefined) {
    try {
      const { anySecondCopies } = await import("@oculus/db/on-demand");
      hasCopies = await anySecondCopies(input.db);
    } catch {
      // No database to ask: the folder's own state is said.
    }
  }
  const fix =
    "Set OCULUS_SECOND_COPY_DIR to an empty folder (readable only by the account Oculus runs as) on another disk, a mounted network share or a storage bucket your host mounts as a folder; or, where nothing can be mounted (shared hosting), OCULUS_SECOND_COPY_BUCKET to an S3-compatible bucket's address with OCULUS_SECOND_COPY_BUCKET_KEY_ID and OCULUS_SECOND_COPY_BUCKET_SECRET. Oculus copies every stored file there, checks each copy on the same 90-day cycle, and can then say which copy is good when one is damaged.";
  // A bucket (S-542b2): reached over HTTPS, its keys and its mark checked.
  const { bucketSettings } = await import("./second-bucket.js");
  if (bucketSettings(input.env).state !== "not_set") {
    const { BUCKET_WORDS, bucketLocation } = await import("./second-bucket.js");
    const bucket = await bucketLocation(input.env, { hasCopies });
    if (bucket.state === "problem") {
      return {
        ...base,
        status: "warning",
        using: "none",
        detail: `${BUCKET_WORDS[bucket.problem]} No second copies are made until it is put right.`,
        fix,
      };
    }
    return {
      ...base,
      status: "ok",
      using: "an S3-compatible bucket",
      detail:
        "Second copies are kept in the bucket and checked on the fixity cycle (by the bucket's own SHA-256 where it keeps one, so they aren't downloaded); Settings › Fixity checks says how many are copied.",
    };
  }
  const place = await secondLocation(input.env, { hasCopies });
  if (place.state === "not_set") {
    return {
      ...base,
      status: "warning",
      using: "none",
      detail:
        "No second storage location is set, so each stored file has one copy, on this server: one failed disk could lose them all. Keeping a second copy in another place is NDSA Storage Level 2.",
      fix,
    };
  }
  if (place.state === "problem") {
    return {
      ...base,
      status: "warning",
      using: "none",
      detail: `${SECOND_LOCATION_WORDS[place.problem]} No second copies are made until it is put right.`,
      fix,
    };
  }
  if (place.sameDisk) {
    return {
      ...base,
      status: "warning",
      using: "a folder on the files folder's own disk",
      detail:
        "Second copies are kept, but on the same disk as the files folder (OCULUS_SECOND_COPY_SAME_DISK=on): they guard against a changed file, not a failed disk.",
      fix,
    };
  }
  let free = "";
  try {
    free = `, ${((await deps.freeBytes(place.dir)) / 1024 ** 3).toFixed(1)} GiB free`;
  } catch {
    // The free space couldn't be read: said without it.
  }
  return {
    ...base,
    status: "ok",
    using: "a folder on another disk",
    detail: `Second copies are kept there and checked on the fixity cycle${free}; Settings › Fixity checks says how many are copied.`,
  };
}

/** The files cap as set (`OCULUS_FILE_MAX_MIB`), or the file store's default (2 GiB). */
function configuredFileBytes(env: Env): number {
  const text = (env.OCULUS_FILE_MAX_MIB ?? "").trim();
  return /^[1-9]\d{0,6}$/.test(text) ? Number(text) * 1024 * 1024 : 2048 * 1024 * 1024;
}

/** Below this, uploads are too small to be much use (a scan, a photograph): a warning. */
export const SMALL_UPLOAD_BYTES = 8 * 1024 * 1024;

/** The fix when index.php spools bodies (S-199, D-282): only post_max_size counts. */
const PHP_POST_FIX =
  "Raise post_max_size in the host's PHP settings for this site (on SiteGround: Site Tools › Devs › PHP Manager › PHP Variables), then reload this page.";

/** The fix for an index.php from before S-199, which holds uploads in memory. */
const PHP_FIX =
  "Raise post_max_size, and memory_limit to about four times that, in the host's PHP settings for this site (on SiteGround: Site Tools › Devs › PHP Manager › PHP Variables), then reload this page.";

/**
 * The upload size limit (T-111g): on a port, Oculus's own; in one-request
 * mode, a record's files arrive in pieces up to Oculus's own (S-3110), and
 * PHP's limits, as index.php passed them with this request, are the cap for
 * everything sent in one (deeds, site images, imports).
 */
export function uploadsProbe(
  input: Pick<HostCheckInput, "env" | "phpLimits">,
  servingProbe: Pick<HostProbe, "using">,
): HostProbe {
  const base = { feature: "uploads", label: "Upload size" };
  const own = configuredFileBytes(input.env);
  if (!servingProbe.using.startsWith("one-request")) {
    return {
      ...base,
      status: "ok",
      using: `Oculus's own limit, ${bytesText(own)} a file`,
      detail: "Files up to this size can be uploaded (OCULUS_FILE_MAX_MIB).",
    };
  }
  const limits = input.phpLimits;
  if (limits === undefined) {
    return {
      ...base,
      status: "ok",
      using: "PHP's limits, read with each web request",
      detail:
        "In one-request mode PHP's limits apply to each request. They are read with each web request (not by cron). A record's larger files are sent in pieces, up to Oculus's own limit.",
    };
  }
  const php = phpUploadBytes(limits);
  const parts = [
    limits.postMaxBytes === undefined
      ? undefined
      : `post_max_size ${limits.postMaxBytes === 0 ? "none" : bytesText(limits.postMaxBytes)}`,
    limits.memoryLimitBytes === undefined
      ? undefined
      : `memory_limit ${limits.memoryLimitBytes < 0 ? "none" : bytesText(limits.memoryLimitBytes)}${limits.spoolsBodies === true ? " (not used for uploads: they are copied to a file in small pieces)" : ""}`,
    limits.uploadMaxBytes === undefined
      ? undefined
      : `upload_max_filesize ${bytesText(limits.uploadMaxBytes)} (not used: Oculus sends files as the request's body)`,
    limits.maxExecutionSeconds === undefined
      ? undefined
      : `max_execution_time ${limits.maxExecutionSeconds === 0 ? "none" : `${String(limits.maxExecutionSeconds)} s`}`,
  ].filter((p): p is string => p !== undefined);
  const found = `PHP here: ${parts.join(", ")}.`;
  if (php === undefined || php >= own) {
    return {
      ...base,
      status: "ok",
      using: `Oculus's own limit, ${bytesText(own)} a file`,
      detail: `${found} PHP lets files of Oculus's own limit through.`,
    };
  }
  return {
    ...base,
    status: php < SMALL_UPLOAD_BYTES ? "warning" : "fallback",
    using: `Oculus's own limit, ${bytesText(own)} a file on a record (sent in pieces); PHP's limit, ${bytesText(php)}, elsewhere`,
    detail: `${found} A record's larger files are sent in pieces PHP lets through, up to Oculus's own limit of ${bytesText(own)} (OCULUS_FILE_MAX_MIB). Deed scans, site images and imports are sent in one, so ${bytesText(php)} is the most they can be.`,
    fix: limits.spoolsBodies === true ? PHP_POST_FIX : PHP_FIX,
  };
}

/** The steps to set up the always-running app, for the health screen (S-186c). */
export const ALWAYS_ON_SETUP =
  'Set it up once (deploy/siteground/README.md, "The always-running app"): put a long random OCULUS_ALWAYS_ON_TOKEN, OCULUS_ALWAYS_ON_PORT and OCULUS_ALWAYS_ON_URL (http://127.0.0.1:<that port>) in ~/oculus.env; then in Site Tools > Devs > Node.js add an app in the folder ~/oculus-app with the start command "node packages/api/dist/always-on.js" and that port, and start it';

/**
 * The always-running app (S-186c, D-254), in one-request mode only: whether
 * one is set up, answers, and is the same Oculus with the same files folder
 * as this front. Whatever is wrong, the site keeps answering in one-request
 * mode, so this is never a stop.
 */
export async function alwaysOnProbe(
  input: Pick<HostCheckInput, "env" | "mode">,
  deps: Pick<HostCheckDeps, "alwaysOnHealth" | "ownVersion"> = defaultHostCheckDeps,
): Promise<HostProbe | undefined> {
  if (input.mode !== "one-request") return undefined;
  const base = { feature: "always-on", label: "Always-running app" };
  const url = (input.env[ALWAYS_ON_URL_ENV] ?? "").trim();
  const tokenText = (input.env.OCULUS_ALWAYS_ON_TOKEN ?? "").trim();
  if (url === "" && tokenText === "") {
    return {
      ...base,
      status: "fallback",
      using: "none: each request starts Oculus",
      detail:
        "No always-running app is set up, so every request starts Oculus anew (about a second each) and only a few can run at once.",
      fix: ALWAYS_ON_SETUP,
    };
  }
  const token = alwaysOnToken(input.env);
  let parsed: URL | undefined;
  try {
    parsed = new URL(url);
  } catch {
    parsed = undefined;
  }
  if ("problem" in token || parsed === undefined || !/^https?:$/.test(parsed.protocol)) {
    return {
      ...base,
      status: "warning",
      using: "none: each request starts Oculus",
      detail:
        "problem" in token
          ? `The always-running app's settings are incomplete: ${token.problem}.`
          : `${ALWAYS_ON_URL_ENV} isn't an http or https address.`,
      fix: ALWAYS_ON_SETUP,
    };
  }
  let health: { readonly status: number; readonly body: unknown };
  try {
    health = await withTimeout(deps.alwaysOnHealth(url, token.token));
  } catch (error) {
    return {
      ...base,
      status: "warning",
      using: "none: each request starts Oculus",
      detail: `The always-running app doesn't answer (${codeOf(error)}). Until it does, each request starts Oculus.`,
      fix: "Start or restart it in Site Tools > Devs > Node.js. If it won't stay running, its log there says why.",
    };
  }
  const body = (typeof health.body === "object" && health.body !== null ? health.body : {}) as {
    readonly oculus?: unknown;
    readonly version?: unknown;
    readonly filesId?: unknown;
  };
  if (health.status !== 200 || body.oculus !== "always-on") {
    return {
      ...base,
      status: "warning",
      using: "none: each request starts Oculus",
      detail: `Something answers at ${ALWAYS_ON_URL_ENV}, but not Oculus's always-running app with this token (status ${String(health.status)}).`,
      fix: "Check that OCULUS_ALWAYS_ON_URL is the app's address and OCULUS_ALWAYS_ON_TOKEN is the same in ~/oculus.env and in the app's settings, then restart the app.",
    };
  }
  const own = deps.ownVersion();
  const theirs = typeof body.version === "string" ? body.version : null;
  if (own === null || theirs === null || own !== theirs) {
    const short = (v: string | null) => (v === null ? "unknown" : v.slice(0, 8));
    return {
      ...base,
      status: "warning",
      using: "none: each request starts Oculus",
      detail: `The always-running app runs version ${short(theirs)}, the site ${short(own)}. Until they match, each request starts Oculus (an update switches the site first).`,
      fix: "Restart the app in Site Tools > Devs > Node.js (after an update, update.sh asks it to restart itself; if this stays, restart it by hand).",
    };
  }
  const ownFiles = filesIdOf(input.env.OCULUS_FILES_DIR);
  if (ownFiles === null || body.filesId !== ownFiles) {
    return {
      ...base,
      status: "warning",
      using: "none: each request starts Oculus",
      detail:
        "The always-running app doesn't use the same files folder as the site, so it is not used.",
      fix: "Give the app the same OCULUS_FILES_DIR as ~/oculus.env (the app reads ~/oculus.env itself when it runs in the same account), then restart it.",
    };
  }
  return {
    ...base,
    status: "ok",
    using: "the always-running app",
    detail: `Requests are answered by the always-running app (version ${own.slice(0, 8)}); if it stops, each request starts Oculus until it is back.`,
  };
}

function restart(input: HostCheckInput, servingProbe: HostProbe): HostProbe {
  const base = { feature: "restart", label: "Restart after an update" };
  if (servingProbe.using.startsWith("one-request")) {
    return {
      ...base,
      status: "ok",
      using: "each request starts the new version",
      detail: "In one-request mode nothing needs restarting after an update.",
    };
  }
  return (input.env.OCULUS_UPDATE_RESTART ?? "").trim() === "exit"
    ? {
        ...base,
        status: "ok",
        using: "the process manager",
        detail:
          "After an update Oculus exits and its process manager starts the new version (OCULUS_UPDATE_RESTART=exit).",
      }
    : {
        ...base,
        status: "warning",
        using: "by hand",
        detail: "After an update, someone restarts Oculus by hand (the update screen says so).",
        fix: "Run Oculus under a process manager that starts it again when it exits (systemd, pm2, or the host's Node.js app manager) and set OCULUS_UPDATE_RESTART=exit.",
      };
}

async function outgoing(input: HostCheckInput, deps: HostCheckDeps): Promise<HostProbe> {
  const base = { feature: "outgoing", label: "Outgoing connections (updates)" };
  if ((input.env.OCULUS_UPDATE_SOURCE ?? "").trim() === "off") {
    return {
      ...base,
      status: "ok",
      using: "none needed",
      detail: "Updates from GitHub are turned off.",
    };
  }
  try {
    await withTimeout(deps.reach(GITHUB_API));
    return {
      ...base,
      status: "ok",
      using: "HTTPS to GitHub",
      detail: "Oculus can reach GitHub to check for updates.",
    };
  } catch (error) {
    return {
      ...base,
      status: "warning",
      using: "none",
      detail: `Oculus can't reach GitHub (${codeOf(error)}), so it can't find updates; upload them by hand instead.`,
      fix: "Ask your host to allow outgoing HTTPS (port 443) to api.github.com, or set OCULUS_UPDATE_SOURCE=off and upload updates.",
    };
  }
}

function adminBuild(input: HostCheckInput): HostProbe {
  const base = { feature: "admin", label: "The admin's build" };
  return existsSync(join(input.adminDir, "index.html"))
    ? { ...base, status: "ok", using: "the built admin", detail: "The admin's pages are built." }
    : {
        ...base,
        status: "stop",
        using: "none",
        detail: "The admin isn't built here, so its pages can't be shown.",
        fix: "Build it (npm run build) on a computer that can, and upload packages/admin/dist; shared hosts often can't run the build tools.",
      };
}

/** What a host with no OCR engine does, in plain words (D-384). */
const NO_OCR_WORDS =
  "This server can't read text from scans, so page images keep no machine-read text; staff can still type or paste a page's text";

/**
 * Reading text from scans (T-117b, D-401): the `tesseract` command, version
 * 4 or later, with its languages, else the built-in WebAssembly engine
 * (T-117c, D-438), slower but needing nothing installed. None is a warning
 * Oculus lives with, so it isn't put on the Problems list.
 */
async function ocr(input: HostCheckInput, deps: HostCheckDeps): Promise<HostProbe> {
  const base = { feature: "ocr", label: "Reading text from scans (OCR)" };
  let found: Awaited<ReturnType<HostCheckDeps["tesseract"]>>;
  try {
    found = await withTimeout(deps.tesseract(input.env), 2 * PROBE_TIMEOUT_MS + 1_000);
  } catch (error) {
    if (error instanceof Error && error.name === "OcrSettingError") {
      return {
        ...base,
        status: "warning",
        using: "none",
        detail: `${error.message} ${NO_OCR_WORDS}.`,
        fix: "Correct OCULUS_OCR, OCULUS_OCR_ENGINE, OCULUS_OCR_MEMORY_MB or OCULUS_TESSERACT, or remove them.",
      };
    }
    return {
      ...base,
      status: "warning",
      using: "none",
      detail: `No Tesseract command was found, and the built-in engine can't run (${codeOf(error)}). ${NO_OCR_WORDS}.`,
      fix: "Install this release again in full (its built-in engine and vendor/tessdata), or, on a server you manage, install Tesseract 4 or later and its languages (for example the tesseract-ocr and tesseract-ocr-spa packages), or set OCULUS_TESSERACT to its full path.",
      accepted: true,
    };
  }
  if (found === undefined) {
    return {
      ...base,
      status: "warning",
      using: "none (OCULUS_OCR=off)",
      detail: `Reading text by machine is turned off. ${NO_OCR_WORDS}.`,
      fix: "Remove OCULUS_OCR to read text from scans where the server has Tesseract.",
      accepted: true,
    };
  }
  if (found.major < 4) {
    return {
      ...base,
      status: "warning",
      using: "none",
      detail: `Tesseract ${found.version} is too old (Oculus needs 4 or later). ${NO_OCR_WORDS}.`,
      fix: "Install Tesseract 4 or later.",
    };
  }
  if (found.languages.length === 0) {
    return {
      ...base,
      status: "warning",
      using: `Tesseract ${found.version}`,
      detail: "Tesseract has no languages installed, so it can't read any page.",
      fix: "Install a language for it (for example tesseract-ocr-eng).",
    };
  }
  if (found.engine === "wasm") {
    return {
      ...base,
      status: "ok",
      using: `Tesseract ${found.version}, one page at a time in the background job`,
      detail: `No Tesseract command here, so the built-in engine reads scans (slower than the command, with a memory cap). Languages: ${found.languages.join(", ")}.`,
    };
  }
  const shown = found.languages.slice(0, 20).join(", ");
  const more =
    found.languages.length > 20 ? ` and ${String(found.languages.length - 20)} more` : "";
  return {
    ...base,
    status: "ok",
    using: `Tesseract ${found.version}, one page at a time in the background job`,
    detail: `Languages: ${shown}${more}.`,
  };
}

/** Every probe, in the order the report lists them. Never throws. */
export async function runHostCheck(input: HostCheckInput): Promise<readonly HostProbe[]> {
  const deps: HostCheckDeps = { ...defaultHostCheckDeps, ...input.deps };
  const safe = async (
    feature: string,
    label: string,
    work: () => Promise<HostProbe | HostProbe[]>,
  ) => {
    try {
      const r = await work();
      return Array.isArray(r) ? r : [r];
    } catch (error) {
      return [
        {
          feature,
          label,
          status: "warning" as const,
          using: "unknown",
          detail: `The check itself failed (${codeOf(error)}).`,
        },
      ];
    }
  };
  const servingProbe = (await safe("serving", "Serving pages", () => serving(input, deps)))[0];
  const first = servingProbe ?? {
    feature: "serving",
    label: "Serving pages",
    status: "warning" as const,
    using: "unknown",
    detail: "",
  };
  const results = await Promise.all([
    safe("jobs", "Background jobs", () => jobsProbe(input, first, deps)),
    safe("database", "Database", () => database(input, deps)),
    safe("images", "Image work", () => imageWork(input, deps)),
    safe("scanning", "Virus scanning", () => scanning(input, deps)),
    safe("email", "Email", () => email(input, deps)),
    safe("files", "Files folder", () => filesFolder(input, deps)),
    safe("disk", "Disk space", async () => (await planSpace(input)) ?? []),
    safe("second-location", "Second storage location", () => secondLocationProbe(input, deps)),
    safe("outgoing", "Outgoing connections (updates)", () => outgoing(input, deps)),
    safe("always-on", "Always-running app", async () => (await alwaysOnProbe(input, deps)) ?? []),
    safe("ocr", "Reading text from scans (OCR)", () => ocr(input, deps)),
  ]);
  return Object.freeze(
    [
      first,
      ...results.flat(),
      uploadsProbe(input, first),
      restart(input, first),
      adminBuild(input),
    ].map((p) => Object.freeze(p)),
  );
}

const MARK: Readonly<Record<HostStatus, string>> = {
  ok: "OK      ",
  fallback: "FALLBACK",
  warning: "WARNING ",
  stop: "STOP    ",
};

/** The report as lines of plain text, as `npm run host:check` prints it. */
export function hostReportLines(probes: readonly HostProbe[]): string[] {
  const lines: string[] = [];
  for (const p of probes) {
    lines.push(`${MARK[p.status]} ${p.label}: ${p.using}`);
    lines.push(`         ${p.detail}`);
    if (p.fix !== undefined && p.status !== "ok") lines.push(`         Fix: ${p.fix}`);
  }
  const stops = probes.filter((p) => p.status === "stop").length;
  const warnings = probes.filter((p) => p.status === "warning").length;
  lines.push(
    stops > 0
      ? `${String(stops)} problem${stops === 1 ? "" : "s"} stop Oculus from working here; fix them first.`
      : warnings > 0
        ? `Oculus can run here; ${String(warnings)} thing${warnings === 1 ? " is" : "s are"} missing (see the warnings).`
        : "Everything Oculus needs works here.",
  );
  return lines;
}

/**
 * A probe as one of Oculus's checks on itself (the Problems screen, T-107d):
 * a fallback counts as fine (it is as safe); a warning or stop fails, with
 * the fix.
 */
export function hostSelfCheck(p: HostProbe): {
  readonly check: string;
  readonly ok: boolean;
  /** An accepted warning (no virus scanner) is shown but kept off the Problems list. */
  readonly accepted?: boolean;
  readonly detail: string;
} {
  const ok = p.status === "ok" || p.status === "fallback";
  return {
    check: `host: ${p.label.toLowerCase()}`,
    ok,
    // Carried, so "Run the checks" doesn't list it (S-308, found on the live site).
    ...(p.accepted === true ? { accepted: true } : {}),
    detail:
      `${p.using === "none" ? "" : `Using ${p.using}. `}${p.detail}` +
      (p.fix !== undefined && p.status !== "ok" ? ` ${p.fix}` : ""),
  };
}
