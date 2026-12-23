/**
 * T-126 (D-308): install a waiting database update from the admin's Updates
 * tab on shared hosting, with the database owner's password typed there and
 * never stored.
 *
 * Shared hosting's update script (`deploy/siteground/update.sh`, D-227)
 * holds an update that changes the database, because migrations need the
 * owner's password and the server never keeps it. Until now the person ran
 * `update.sh --migrate ~/oculus-owner.env` over SSH. Now:
 *
 * 1. A system manager who signed in again in the last 10 minutes (password
 *    and two-step code) asks for the install in the Updates tab. The server
 *    writes a request beside the script's status file: when, who, which
 *    commit (the one the person saw), whether they confirmed their host's
 *    own backup, and the SHA-256 of a one-time ticket it gives only to that
 *    browser. No password is in it. It lapses after 30 minutes.
 * 2. The script's next run (cron, every 5 minutes; never a web request)
 *    sees the request and starts `receive` below from the running copy. It
 *    listens on a Unix socket in a private folder (0700, the socket 0600)
 *    for at most 15 minutes and says so in a progress file.
 * 3. The browser, which kept the password in memory meanwhile, sends it
 *    with the ticket. The web request hands it over the socket (memory to
 *    memory: kernel buffers, no file) and answers what the run said.
 * 4. The run checks the ticket and the person, makes the owner's
 *    connection string from the writer's (only the user and password
 *    change), and signs in as the owner once to say at once if the password
 *    is wrong or the role isn't the owner (5 tries). Then it prints the
 *    owner's settings on its standard output, which the script reads into a
 *    shell variable and pipes to each owner step (`with-env.js -`): the
 *    backup, the migrations, the writer's grants. Then the switch.
 *
 * The password is never written to a file, a log or the progress file, and
 * goes nowhere but the database. On failure the site stays on its version
 * and the progress file names the backup made before anything changed.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { chmod, lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createConnection, createServer, type Socket } from "node:net";
import { pathToFileURL } from "node:url";
import { parseEnvFile } from "./with-env.js";
import { handoffPaths, OWNER_ROLE, passwordAcceptable } from "./update-owner-paths.js";

export {
  DB_PROGRESS_FILE,
  DB_REQUEST_FILE,
  HANDOFF_DIR,
  handoffPaths,
  MAX_PASSWORD_LENGTH,
  OWNER_ROLE,
  passwordAcceptable,
  type HandoffPaths,
} from "./update-owner-paths.js";

/** A request lapses this long after it was made. */
export const REQUEST_LIFETIME_MS = 30 * 60 * 1000;
/** The longest a run waits for the password. */
export const WAIT_FOR_PASSWORD_MS = 15 * 60 * 1000;
/** Wrong passwords before the run gives up (the request is removed). */
export const MAX_PASSWORD_TRIES = 5;
/** The largest message either side reads. */
const MAX_MESSAGE = 4096;
/** Unix socket paths are limited to about 108 bytes; keep well under. */
const MAX_SOCKET_PATH = 100;

const COMMIT = /^[0-9a-f]{40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const HEX64 = /^[0-9a-f]{64}$/;
const TICKET = /^[A-Za-z0-9_-]{43}$/;

const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

/** Writes a small file whole (a new file, then renamed), readable by the account only. */
async function writeWhole(file: string, text: string): Promise<void> {
  await writeFile(`${file}.next`, text, { mode: 0o600 });
  await rename(`${file}.next`, file);
}

/** A small file's text, or `null` when it is missing, not a plain file, or larger than `max`. */
async function readSmall(file: string, max: number): Promise<string | null> {
  try {
    const info = await lstat(file);
    if (!info.isFile() || info.size > max) return null;
    return await readFile(file, "utf8");
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- the request

export interface DbUpdateRequest {
  readonly at: string;
  readonly expiresAt: string;
  /** The system manager who asked (their user ID). */
  readonly by: string;
  /** The commit they saw waiting, which is the one installed. */
  readonly commit: string;
  /** They confirmed a backup made with their host (D-271), for when Oculus can't make one. */
  readonly hostBackupConfirmed: boolean;
  /**
   * They chose at Install not to have Oculus back up first (S-365); only with
   * `hostBackupConfirmed`. Missing in a request written before S-365: false.
   */
  readonly skipBackup: boolean;
  /**
   * The install uses the owner's sign-in saved on the server (S-598, D-557)
   * instead of a password sent from the tab. Missing in an older request: false.
   */
  readonly useSaved: boolean;
  /** SHA-256 of the ticket only their browser holds. */
  readonly ticketHash: string;
}

/** Leaves the request for the script's next run; answers the ticket (shown once). */
export async function writeDbUpdateRequest(
  statusFile: string,
  ask: {
    readonly by: string;
    readonly commit: string;
    readonly hostBackupConfirmed: boolean;
    readonly skipBackup?: boolean;
    readonly useSaved?: boolean;
  },
  now: number = Date.now(),
): Promise<{ readonly ticket: string; readonly at: string; readonly expiresAt: string }> {
  if (!UUID.test(ask.by) || !COMMIT.test(ask.commit)) throw new TypeError("bad request");
  // No backup only with the host's own (S-365).
  if (ask.skipBackup === true && !ask.hostBackupConfirmed) throw new TypeError("bad request");
  const ticket = randomBytes(32).toString("base64url");
  const request: DbUpdateRequest = {
    at: iso(now),
    expiresAt: iso(now + REQUEST_LIFETIME_MS),
    by: ask.by,
    commit: ask.commit,
    hostBackupConfirmed: ask.hostBackupConfirmed,
    skipBackup: ask.skipBackup === true,
    useSaved: ask.useSaved === true,
    ticketHash: sha256(ticket),
  };
  // `useSaved` written only when true, so an older copy (after a rollback)
  // still reads a typed install's request.
  const { useSaved, ...written } = request;
  await writeWhole(
    handoffPaths(statusFile).request,
    `${JSON.stringify({ version: 1, ...written, ...(useSaved ? { useSaved } : {}) })}\n`,
  );
  return { ticket, at: request.at, expiresAt: request.expiresAt };
}

/** Checks a request file's parsed contents; `null` for anything off. */
export function dbUpdateRequestFrom(value: unknown): DbUpdateRequest | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const keys = ["version", "at", "expiresAt", "by", "commit", "hostBackupConfirmed", "ticketHash"];
  // `skipBackup` (S-365) and `useSaved` (S-598) may be missing from an older request.
  const allowed = [...keys, "skipBackup", "useSaved"];
  if (keys.some((k) => !(k in v)) || Object.keys(v).some((k) => !allowed.includes(k))) return null;
  const { version, at, expiresAt, by, commit, hostBackupConfirmed, ticketHash } = v;
  const skipBackup = v.skipBackup ?? false;
  if (typeof skipBackup !== "boolean") return null;
  const useSaved = v.useSaved ?? false;
  if (typeof useSaved !== "boolean") return null;
  if (version !== 1) return null;
  if (typeof at !== "string" || !ISO.test(at) || Number.isNaN(Date.parse(at))) return null;
  if (typeof expiresAt !== "string" || !ISO.test(expiresAt) || Number.isNaN(Date.parse(expiresAt)))
    return null;
  if (typeof by !== "string" || !UUID.test(by)) return null;
  if (typeof commit !== "string" || !COMMIT.test(commit)) return null;
  if (typeof hostBackupConfirmed !== "boolean") return null;
  if (typeof ticketHash !== "string" || !HEX64.test(ticketHash)) return null;
  if (skipBackup && !hostBackupConfirmed) return null;
  return { at, expiresAt, by, commit, hostBackupConfirmed, skipBackup, useSaved, ticketHash };
}

/** The waiting request, or `null` (none, unreadable, or lapsed). */
export async function readDbUpdateRequest(
  statusFile: string,
  now: number = Date.now(),
): Promise<DbUpdateRequest | null> {
  const text = await readSmall(handoffPaths(statusFile).request, 1024);
  if (text === null) return null;
  let request: DbUpdateRequest | null;
  try {
    request = dbUpdateRequestFrom(JSON.parse(text) as unknown);
  } catch {
    return null;
  }
  if (request === null || Date.parse(request.expiresAt) <= now) return null;
  return request;
}

/** Withdraws the request (a run already waiting gives up at its next message or its time limit). */
export async function cancelDbUpdateRequest(statusFile: string): Promise<void> {
  await rm(handoffPaths(statusFile).request, { force: true });
}

/** Whether `ticket` is the request's and `by` the person who asked; in constant time. */
export function ticketMatches(request: DbUpdateRequest, ticket: unknown, by: unknown): boolean {
  if (typeof ticket !== "string" || !TICKET.test(ticket)) return false;
  const a = Buffer.from(sha256(ticket), "hex");
  const b = Buffer.from(request.ticketHash, "hex");
  return timingSafeEqual(a, b) && by === request.by;
}

// ---------------------------------------------------------------- progress

const STATES = [
  "waiting_for_password",
  "building",
  "backing_up",
  "migrating",
  "switching",
  "updated",
  "failed",
  "expired",
  "refused",
  "cancelled",
  /** S-622: the install asked to use the saved owner's sign-in and the job couldn't (D-628). */
  "saved_refused",
] as const;
export type DbProgressState = (typeof STATES)[number];
const STEPS = ["building", "backing_up", "migrating", "granting", "placing", "switching"] as const;
export type DbFailedStep = (typeof STEPS)[number];
const BACKUP_PATH = /^[A-Za-z0-9._/~-]{1,512}$/;

export interface DbUpdateProgress {
  readonly at: string;
  readonly state: DbProgressState;
  readonly commit: string;
  /** For `failed`: the step that failed. */
  readonly step: DbFailedStep | null;
  /** The backup made before any change, when one was. */
  readonly backup: string | null;
  /** When the run began working on it (S-330; missing from older scripts). */
  readonly startedAt: string | null;
  /** `database` (an install with database changes) or `code` (S-330: "Update now" without). */
  readonly kind: "database" | "code";
  /** Each step the run began, in order, with when (S-330). */
  readonly steps: readonly { readonly step: DbFailedStep; readonly at: string }[];
  /**
   * The run's last sign of life: it touches the file every 15 seconds while
   * it works (S-330), so a long step still shows it is alive.
   */
  readonly heartbeatAt: string | null;
}

const isIso = (t: unknown): t is string =>
  typeof t === "string" && ISO.test(t) && !Number.isNaN(Date.parse(t));

/** Checks a progress file's parsed contents; `null` for anything off. */
export function dbUpdateProgressFrom(
  value: unknown,
  heartbeatAt: string | null = null,
): DbUpdateProgress | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const keys = ["version", "at", "state", "commit", "step", "backup", "startedAt", "kind", "steps"];
  if (Object.keys(v).some((k) => !keys.includes(k))) return null;
  const { version, at, state, commit, step, backup, startedAt, kind, steps } = v;
  if (version !== 1) return null;
  if (!isIso(at)) return null;
  if (typeof state !== "string" || !(STATES as readonly string[]).includes(state)) return null;
  if (typeof commit !== "string" || !COMMIT.test(commit)) return null;
  const s = step === undefined || step === "" ? null : step;
  if (s !== null && (typeof s !== "string" || !(STEPS as readonly string[]).includes(s)))
    return null;
  const b = backup === undefined || backup === "" ? null : backup;
  if (b !== null && (typeof b !== "string" || !BACKUP_PATH.test(b) || b.includes("..")))
    return null;
  const started = startedAt === undefined || startedAt === "" ? null : startedAt;
  if (started !== null && !isIso(started)) return null;
  const k = kind === undefined || kind === "" ? "database" : kind;
  if (k !== "database" && k !== "code") return null;
  const list: { step: DbFailedStep; at: string }[] = [];
  if (steps !== undefined) {
    if (!Array.isArray(steps) || steps.length > 20) return null;
    for (const entry of steps as unknown[]) {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return null;
      const e = entry as Record<string, unknown>;
      if (Object.keys(e).some((key) => key !== "step" && key !== "at")) return null;
      if (typeof e.step !== "string" || !(STEPS as readonly string[]).includes(e.step)) return null;
      if (!isIso(e.at)) return null;
      list.push({ step: e.step as DbFailedStep, at: e.at });
    }
  }
  return {
    at,
    state: state as DbProgressState,
    commit,
    step: s as DbFailedStep | null,
    backup: b,
    startedAt: started,
    kind: k,
    steps: list,
    heartbeatAt,
  };
}

/** The last install's progress, or `null` (none yet, or unreadable). */
export async function readDbUpdateProgress(statusFile: string): Promise<DbUpdateProgress | null> {
  const file = handoffPaths(statusFile).progress;
  const text = await readSmall(file, 4096);
  if (text === null) return null;
  const heartbeat = await lstat(file).then(
    (info) => iso(info.mtimeMs),
    () => null,
  );
  try {
    return dbUpdateProgressFrom(JSON.parse(text) as unknown, heartbeat);
  } catch {
    return null;
  }
}

async function writeProgress(
  statusFile: string,
  state: DbProgressState,
  commit: string,
  now: number,
): Promise<void> {
  await writeWhole(
    handoffPaths(statusFile).progress,
    `${JSON.stringify({ version: 1, at: iso(now), state, commit, step: "", backup: "" })}\n`,
  );
}

// ---------------------------------------------------------------- the owner's settings

/** Percent-encodes everything outside `A-Za-z0-9-._~` (the README's rule for a URL's password). */
export function percentEncode(text: string): string {
  let out = "";
  for (const byte of Buffer.from(text, "utf8")) {
    const c = String.fromCharCode(byte);
    out += /[A-Za-z0-9\-._~]/.test(c) ? c : `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}

/**
 * The owner's connection string: the writer's, with only the user and
 * password changed (same host, port, database and options).
 */
export function ownerUrlFrom(writerUrl: string, owner: string, password: string): string {
  const url = new URL(writerUrl);
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new TypeError("The database setting isn't a postgresql:// address.");
  }
  return `${url.protocol}//${percentEncode(owner)}:${percentEncode(password)}@${url.host}${url.pathname}${url.search}`;
}

/** The writer's role: the user in the site's own database setting. */
export function writerRoleFrom(writerUrl: string): string | null {
  try {
    const name = decodeURIComponent(new URL(writerUrl).username);
    return OWNER_ROLE.test(name) ? name : null;
  } catch {
    return null;
  }
}

/** Settings carried from `~/oculus.env` into the owner's (none of them secret). */
const CARRIED = ["OCULUS_ALLOW_HOST_WRITER_CREATE", "OCULUS_HOST_MANAGED_SCHEMA", "PG_BIN"];

/** The owner's settings, in with-env.js's format, for the script's owner steps. */
export function ownerEnvText(options: {
  readonly ownerUrl: string;
  readonly writerRole: string;
  readonly siteEnv: Readonly<Record<string, string>>;
  readonly hostBackupConfirmed: boolean;
  /** No backup by Oculus first (S-365); written only with `hostBackupConfirmed`. */
  readonly skipBackup?: boolean;
  /** The request's commit (40 hex characters). */
  readonly commit: string;
}): string {
  if (!COMMIT.test(options.commit)) throw new TypeError("bad commit");
  const lines = [
    `OCULUS_DATABASE_URL='${options.ownerUrl}'`,
    `OCULUS_WRITER_ROLE='${options.writerRole}'`,
  ];
  for (const name of CARRIED) {
    const value = options.siteEnv[name];
    if (value !== undefined && !/['\r\n\0]/.test(value)) lines.push(`${name}='${value}'`);
  }
  // Which request this is, so update.sh installs that one's commit with that one's backup choice.
  lines.push(`OCULUS_UPDATE_COMMIT='${options.commit}'`);
  if (options.hostBackupConfirmed) lines.push("OCULUS_UPDATE_HOST_BACKUP_CONFIRMED='yes'");
  if (options.hostBackupConfirmed && options.skipBackup === true)
    lines.push("OCULUS_UPDATE_SKIP_BACKUP='yes'");
  return `${lines.join("\n")}\n`;
}

// ---------------------------------------------------------------- the hand-over

export type HandoffReason =
  | "ticket"
  | "wrong_password"
  | "not_owner"
  | "unreachable"
  | "bad_message"
  | "busy"
  | "too_many_tries";
export type HandoffAnswer =
  { readonly ok: true } | { readonly ok: false; readonly reason: HandoffReason };

export interface HandoffMessage {
  readonly ticket: string;
  readonly by: string;
  readonly owner: string;
  readonly password: string;
}

/** Reads one line (at most `MAX_MESSAGE` bytes) from a socket; `null` if it is longer or ends first. */
function readLine(socket: Socket, timeoutMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (line: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.removeAllListeners("data");
      // Wipe what was read; the caller has its own copy.
      for (const c of chunks) c.fill(0);
      resolve(line);
    };
    const timer = setTimeout(() => {
      finish(null);
    }, timeoutMs);
    socket.on("data", (chunk: Buffer) => {
      const end = chunk.indexOf(10);
      const part = end < 0 ? chunk : chunk.subarray(0, end);
      size += part.length;
      if (size > MAX_MESSAGE) {
        chunk.fill(0);
        finish(null);
        return;
      }
      chunks.push(Buffer.from(part));
      chunk.fill(0);
      if (end >= 0) finish(Buffer.concat(chunks).toString("utf8"));
    });
    socket.on("end", () => {
      finish(null);
    });
    socket.on("error", () => {
      finish(null);
    });
  });
}

/**
 * The web request's side: hands the password to the run waiting for it.
 * `not_waiting` when no run is listening yet (the browser asks again).
 */
export async function deliverOwnerPassword(
  statusFile: string,
  message: HandoffMessage,
  timeoutMs = 30_000,
): Promise<HandoffAnswer | "not_waiting"> {
  const { dir, socket: path } = handoffPaths(statusFile);
  try {
    const info = await lstat(dir);
    if (!info.isDirectory() || (info.mode & 0o077) !== 0) return "not_waiting";
    if (!(await lstat(path)).isSocket()) return "not_waiting";
  } catch {
    return "not_waiting";
  }
  return new Promise((resolve) => {
    const socket = createConnection(path);
    let settled = false;
    const settle = (answer: HandoffAnswer | "not_waiting") => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(answer);
    };
    socket.on("error", () => {
      settle("not_waiting");
    });
    socket.on("connect", () => {
      const line = Buffer.from(`${JSON.stringify({ version: 1, ...message })}\n`, "utf8");
      socket.write(line, () => {
        line.fill(0);
      });
      void readLine(socket, timeoutMs).then((text) => {
        settle(answerFrom(text));
      });
    });
  });
}

function answerFrom(text: string | null): HandoffAnswer | "not_waiting" {
  if (text === null) return "not_waiting";
  try {
    const v = JSON.parse(text) as { ok?: unknown; reason?: unknown };
    if (v.ok === true) return { ok: true };
    const reasons: readonly string[] = [
      "ticket",
      "wrong_password",
      "not_owner",
      "unreachable",
      "bad_message",
      "busy",
      "too_many_tries",
    ];
    if (v.ok === false && typeof v.reason === "string" && reasons.includes(v.reason)) {
      return { ok: false, reason: v.reason as HandoffReason };
    }
  } catch {
    // fall through
  }
  return "not_waiting";
}

export type ReceiveResult =
  | { readonly ok: true; readonly ownerEnv: string; readonly request: DbUpdateRequest }
  | {
      readonly ok: false;
      readonly reason:
        | "no_request"
        | "no_settings"
        | "socket"
        | "expired"
        | "refused"
        | "cancelled"
        // The saved sign-in (S-598) is missing, doesn't open, or was refused.
        | "saved_refused";
    };

export interface ReceiveOptions {
  readonly statusFile: string;
  /** The site's settings (`~/oculus.env`): the writer's database setting. */
  readonly siteEnv: Readonly<Record<string, string>>;
  /** Signs in as the owner once (`checkOwnerConnection`). */
  readonly checkOwner: (
    ownerUrl: string,
  ) => Promise<"ok" | "wrong_password" | "not_owner" | "unreachable">;
  readonly log: (line: string) => void;
  readonly now?: () => number;
  readonly waitMs?: number;
  /**
   * The owner's sign-in saved on the server (S-598, D-557), opened in memory;
   * `null` when none is saved or it doesn't open. Asked only for a request
   * made with `useSaved`.
   */
  readonly openSaved?: () => Promise<{
    readonly owner: string;
    readonly password: string;
    readonly savedAt?: string;
  } | null>;
  /** Forgets the saved sign-in the database refused (only the one saved at `savedAt`). */
  readonly forgetSaved?: (savedAt?: string) => Promise<unknown>;
}

/**
 * The update run's side: waits for the password, checks it, and answers
 * the owner's settings (memory only; the caller prints them to the script).
 */
export async function receiveOwnerPassword(options: ReceiveOptions): Promise<ReceiveResult> {
  const now = options.now ?? Date.now;
  const { statusFile, log } = options;
  const request = await readDbUpdateRequest(statusFile, now());
  if (request === null) return { ok: false, reason: "no_request" };
  const writerUrl = options.siteEnv.OCULUS_DATABASE_URL;
  const writerRole = writerUrl === undefined ? null : writerRoleFrom(writerUrl);
  if (writerUrl === undefined || writerRole === null) {
    log(
      "update: the site's settings name no database writer (OCULUS_DATABASE_URL); the request is withdrawn.",
    );
    await cancelDbUpdateRequest(statusFile);
    await writeProgress(statusFile, "refused", request.commit, now());
    return { ok: false, reason: "no_settings" };
  }
  if (request.useSaved) {
    return useSavedSignIn(options, request, writerUrl, writerRole);
  }
  const paths = handoffPaths(statusFile);
  if (paths.socket.length > MAX_SOCKET_PATH) {
    log(
      `update: the folder ${paths.dir} is too long a path for a socket; install over SSH instead.`,
    );
    await writeProgress(statusFile, "refused", request.commit, now());
    await cancelDbUpdateRequest(statusFile);
    return { ok: false, reason: "socket" };
  }
  try {
    await mkdir(paths.dir, { mode: 0o700, recursive: true });
    const info = await lstat(paths.dir);
    if (!info.isDirectory() || (process.getuid !== undefined && info.uid !== process.getuid())) {
      throw new Error("not our folder");
    }
    await chmod(paths.dir, 0o700);
    await rm(paths.socket, { force: true });
  } catch {
    log(`update: couldn't make the private folder ${paths.dir}; install over SSH instead.`);
    await writeProgress(statusFile, "refused", request.commit, now());
    await cancelDbUpdateRequest(statusFile);
    return { ok: false, reason: "socket" };
  }

  const deadline = Math.min(
    Date.parse(request.expiresAt),
    now() + (options.waitMs ?? WAIT_FOR_PASSWORD_MS),
  );
  let tries = 0;
  let busy = false;
  const server = createServer({ allowHalfOpen: false });
  const outcome = await new Promise<ReceiveResult>((resolve) => {
    let finished = false;
    // Read afresh after each await (the wait may have ended meanwhile).
    const over = (): boolean => finished;
    const finish = (result: ReceiveResult) => {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      resolve(result);
    };
    // Every few seconds: the time limit, and a request withdrawn or replaced.
    const timer = setInterval(() => {
      void (async () => {
        if (now() >= deadline) {
          finish({ ok: false, reason: "expired" });
          return;
        }
        const current = await readDbUpdateRequest(statusFile, now());
        if (current?.ticketHash !== request.ticketHash) {
          finish({ ok: false, reason: "cancelled" });
        }
      })();
    }, 2000);
    server.on("connection", (socket) => {
      socket.on("error", () => undefined);
      const answer = (a: HandoffAnswer) => {
        socket.end(`${JSON.stringify(a)}\n`);
      };
      void (async () => {
        const text = await readLine(socket, 10_000);
        if (over()) {
          socket.destroy();
          return;
        }
        if (busy) {
          answer({ ok: false, reason: "busy" });
          return;
        }
        let message: Record<string, unknown> | null = null;
        try {
          const v = text === null ? null : (JSON.parse(text) as unknown);
          if (typeof v === "object" && v !== null && !Array.isArray(v)) {
            message = v as Record<string, unknown>;
          }
        } catch {
          message = null;
        }
        if (
          message?.version !== 1 ||
          typeof message.owner !== "string" ||
          !OWNER_ROLE.test(message.owner) ||
          !passwordAcceptable(message.password)
        ) {
          answer({ ok: false, reason: "bad_message" });
          return;
        }
        if (!ticketMatches(request, message.ticket, message.by)) {
          log("update: a password arrived without this request's ticket; ignored.");
          answer({ ok: false, reason: "ticket" });
          return;
        }
        busy = true;
        let ownerUrl: string;
        let checked: Awaited<ReturnType<ReceiveOptions["checkOwner"]>>;
        try {
          ownerUrl = ownerUrlFrom(writerUrl, message.owner, message.password);
          checked = await options.checkOwner(ownerUrl);
        } catch {
          // Never let a throw end the run with the socket left behind.
          busy = false;
          answer({ ok: false, reason: "unreachable" });
          return;
        }
        busy = false;
        if (over()) {
          // The wait ended meanwhile (time up, or withdrawn): not taken.
          socket.destroy();
          return;
        }
        if (checked === "ok") {
          answer({ ok: true });
          finish({
            ok: true,
            request,
            ownerEnv: ownerEnvText({
              ownerUrl,
              writerRole,
              siteEnv: options.siteEnv,
              hostBackupConfirmed: request.hostBackupConfirmed,
              skipBackup: request.skipBackup,
              commit: request.commit,
            }),
          });
          return;
        }
        if (checked === "unreachable") {
          log(
            "update: couldn't reach the database to check the owner's password; it can be sent again.",
          );
          answer({ ok: false, reason: "unreachable" });
          return;
        }
        tries += 1;
        log(
          checked === "wrong_password"
            ? `update: the owner's password was refused by the database (try ${String(tries)} of ${String(MAX_PASSWORD_TRIES)}).`
            : `update: the role given isn't the owner of Oculus's tables (try ${String(tries)} of ${String(MAX_PASSWORD_TRIES)}).`,
        );
        if (tries >= MAX_PASSWORD_TRIES) {
          answer({ ok: false, reason: "too_many_tries" });
          finish({ ok: false, reason: "refused" });
          return;
        }
        answer({ ok: false, reason: checked });
      })();
    });
    server.on("error", () => {
      finish({ ok: false, reason: "socket" });
    });
    server.listen(paths.socket, () => {
      void chmod(paths.socket, 0o600)
        .then(() => writeProgress(statusFile, "waiting_for_password", request.commit, now()))
        .catch(() => {
          finish({ ok: false, reason: "socket" });
        });
    });
  });
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  await rm(paths.socket, { force: true });
  // Taken: the script installs it now, so the next run doesn't ask again.
  if (outcome.ok) await cancelDbUpdateRequest(statusFile);
  if (!outcome.ok) {
    // A replaced request is the new one's to answer; anything else is over.
    const current = await readDbUpdateRequest(statusFile, now());
    if (current?.ticketHash === request.ticketHash) await cancelDbUpdateRequest(statusFile);
    const state =
      outcome.reason === "expired"
        ? "expired"
        : outcome.reason === "cancelled"
          ? "cancelled"
          : "refused";
    if (current === null || current.ticketHash === request.ticketHash) {
      await writeProgress(statusFile, state, request.commit, now());
    }
  }
  return outcome;
}

/**
 * A request made with the saved sign-in (S-598, D-557): no socket and no
 * wait. The saved password is opened in memory, checked against the
 * database once, and answered as the owner's settings, exactly as a typed
 * one would be. A saved password the database refuses (or a user that is no
 * longer the owner) is forgotten at once, so it never keeps failing.
 */
async function useSavedSignIn(
  options: ReceiveOptions,
  request: DbUpdateRequest,
  writerUrl: string,
  writerRole: string,
): Promise<ReceiveResult> {
  const now = options.now ?? Date.now;
  const { statusFile, log } = options;
  const refuse = async (line: string): Promise<ReceiveResult> => {
    log(line);
    const current = await readDbUpdateRequest(statusFile, now());
    if (current?.ticketHash === request.ticketHash) await cancelDbUpdateRequest(statusFile);
    // Its own state (S-622), so the tab can say the saved sign-in couldn't be used.
    await writeProgress(statusFile, "saved_refused", request.commit, now());
    return { ok: false, reason: "saved_refused" };
  };
  const saved =
    options.openSaved === undefined ? null : await options.openSaved().catch(() => null);
  if (saved === null) {
    return refuse(
      "update: the install asked to use the saved owner's sign-in, but none is saved or it doesn't open (forgotten, or the server's secret key changed); the request is withdrawn. Type the password in the admin instead.",
    );
  }
  let ownerUrl: string;
  let checked: Awaited<ReturnType<ReceiveOptions["checkOwner"]>>;
  try {
    ownerUrl = ownerUrlFrom(writerUrl, saved.owner, saved.password);
    checked = await options.checkOwner(ownerUrl);
  } catch {
    checked = "unreachable";
    ownerUrl = "";
  }
  if (checked === "unreachable") {
    return refuse(
      "update: couldn't reach the database to check the saved owner's sign-in; nothing changed. Ask again in the admin.",
    );
  }
  if (checked !== "ok") {
    await options.forgetSaved?.(saved.savedAt).catch(() => undefined);
    return refuse(
      checked === "wrong_password"
        ? "update: the database refused the saved owner's password (changed since it was saved?), so it was forgotten; nothing changed. Save it again or type it in the admin."
        : "update: the saved user no longer owns Oculus's tables, so the saved sign-in was forgotten; nothing changed.",
    );
  }
  await cancelDbUpdateRequest(statusFile);
  log("update: using the owner's sign-in saved on the server.");
  return {
    ok: true,
    request,
    ownerEnv: ownerEnvText({
      ownerUrl,
      writerRole,
      siteEnv: options.siteEnv,
      hostBackupConfirmed: request.hostBackupConfirmed,
      skipBackup: request.skipBackup,
      commit: request.commit,
    }),
  };
}

// ---------------------------------------------------------------- the command

function option(args: readonly string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
}

/**
 * `node update-owner-handoff.js request --status FILE`: prints
 * `<commit> <yes|no>` (the host's backup confirmed) when a request waits;
 * exit 1 when none does.
 *
 * `node update-owner-handoff.js receive --status FILE --env FILE`: waits
 * for the password and prints the owner's settings on standard output
 * (read by update.sh into a variable, never a file); exit 1 otherwise.
 * Messages go to standard error, never a password.
 */
export async function runHandoffCli(
  args: readonly string[],
  out: (text: string) => void,
  err: (line: string) => void,
  checkOwner?: ReceiveOptions["checkOwner"],
): Promise<number> {
  const [command] = args;
  const statusFile = option(args, "--status");
  if (statusFile === undefined || (command !== "request" && command !== "receive")) {
    err("Usage: update-owner-handoff.js request|receive --status FILE [--env FILE]");
    return 2;
  }
  if (command === "request") {
    const request = await readDbUpdateRequest(statusFile);
    if (request === null) return 1;
    out(`${request.commit} ${request.hostBackupConfirmed ? "yes" : "no"}\n`);
    return 0;
  }
  const envFile = option(args, "--env");
  let siteEnv: Record<string, string> = {};
  try {
    if (envFile !== undefined) siteEnv = parseEnvFile(readFileSync(envFile, "utf8"));
  } catch {
    siteEnv = {};
  }
  const check =
    checkOwner ??
    (async (url: string) => {
      // Its own entry point: not in what one-request mode loads (D-273).
      const { checkOwnerConnection } = await import("@oculus/db/owner-check");
      return checkOwnerConnection(url);
    });
  // The saved sign-in (S-598, D-557), opened with the key in ~/oculus.env.
  const saved = () => import("./update-owner-saved.js");
  const openSaved = async () => {
    const { loadSecretKeyring } = await import("@oculus/db");
    return (await saved()).openSavedOwner(statusFile, loadSecretKeyring(siteEnv));
  };
  const forgetSaved = async (savedAt?: string) => {
    if (!(await (await saved()).forgetOwnerSignIn(statusFile, savedAt))) return;
    // In the change log too (S-599, D-751), as the site's own database user:
    // Oculus did it, since the database refused the sign-in. Never the user
    // name or the password; a database that can't be written costs only the line.
    const writer = siteEnv.OCULUS_DATABASE_URL;
    if (writer === undefined || writer === "") return;
    try {
      const { insertOwnerSignInEvent, openDatabase } = await import("@oculus/db");
      const db = openDatabase(writer, { max: 1 });
      try {
        await insertOwnerSignInEvent(db, {
          actorId: null,
          kind: "owner_sign_in_forgotten",
          source: "automatic",
        });
      } finally {
        await db.close();
      }
    } catch {
      err("update: forgetting the saved sign-in couldn't be written in the change log.");
    }
  };
  const result = await receiveOwnerPassword({
    statusFile,
    siteEnv,
    checkOwner: check,
    log: err,
    openSaved,
    forgetSaved,
  });
  if (!result.ok) {
    if (result.reason === "expired")
      err("update: nobody sent the owner's password in time; the request is withdrawn.");
    if (result.reason === "refused")
      err("update: too many wrong passwords; the request is withdrawn.");
    if (result.reason === "cancelled") err("update: the request was withdrawn in the admin.");
    return 1;
  }
  out(result.ownerEnv);
  return 0;
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  // No top-level await (S-621): the module finishes loading at once, so
  // nothing the run imports on demand can ever wait on this module. Failure
  // until the run says otherwise: a run that never settles exits 1, not 0.
  process.exitCode = 1;
  void runHandoffCli(
    process.argv.slice(2),
    (text) => {
      process.stdout.write(text);
    },
    (line) => {
      console.error(line);
    },
  ).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      // The name and system code of what failed only: never a message that
      // could hold a setting.
      const name = error instanceof Error ? error.name : "unknown";
      const code = (error as { code?: unknown } | null)?.code;
      const shown = typeof code === "string" && /^[A-Z0-9_]{1,32}$/.test(code) ? `, ${code}` : "";
      console.error(
        `update: the owner's handoff stopped with an error (${name}${shown}); nothing installed.`,
      );
      process.exitCode = 1;
    },
  );
}
