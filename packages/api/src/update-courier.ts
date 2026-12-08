/**
 * S-330 (D-349): leave the Updates tab while a database update waits for the
 * cron run. T-126 (D-308) has the browser keep the owner's password in memory
 * and offer it every few seconds until the update job's next run (cron,
 * within 5 minutes) listens for it, so the person had to keep the page open.
 *
 * Now, when the job isn't listening yet, the web request starts a courier: a
 * small detached Node process of the same account that gets the message
 * (ticket, person, owner, password) on its standard input, never in its
 * arguments, environment or a file, and offers it to the job's private
 * socket every few seconds, exactly as the browser did, until the job takes
 * it, refuses it, the request is withdrawn or lapses (30 minutes after it
 * was asked for), whichever comes first. Then it exits, and the password is
 * gone with its memory. It writes only a small state file beside the update
 * status (0600): when, which commit, and how it ended, never the password.
 *
 * The browser forgets the password as soon as the courier has it, so the
 * person may close the page. Where the host refuses the courier (no child
 * processes) the request answers as before and the browser keeps offering:
 * the tab then says to keep the page open.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lstat, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  deliverOwnerPassword,
  OWNER_ROLE,
  passwordAcceptable,
  readDbUpdateRequest,
  ticketMatches,
  type HandoffMessage,
  type HandoffReason,
} from "./update-owner-handoff.js";
import { runAsCommand } from "./with-env.js";

/** The courier's state, beside the status file. */
export const COURIER_FILE = "oculus-update-db-courier.json";
/** How often the courier offers the password and says it is still there. */
export const COURIER_RETRY_MS = 3000;
/**
 * A courier that hasn't said anything for this long is gone: longer than one
 * offer can take (the job checks the password with the database, up to 30
 * seconds) plus the wait between offers.
 */
export const COURIER_STALE_MS = 60_000;
/** The courier's longest life, whatever the request says. */
export const COURIER_MAX_MS = 35 * 60 * 1000;
/** The largest message the courier reads on its standard input. */
const MAX_INPUT = 4096;

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const COMMIT = /^[0-9a-f]{40}$/;
/**
 * `unavailable` is written by the web request when a courier couldn't be
 * started or never said it held the message: for that request no courier is
 * tried again (the browser keeps offering, S-330's review).
 */
const STATES = ["holding", "delivered", "refused", "withdrawn", "expired", "unavailable"] as const;
export type CourierStateName = (typeof STATES)[number];
const REASONS = ["wrong_password", "not_owner", "too_many_tries", "ticket", "bad_message"] as const;

export interface CourierState {
  readonly at: string;
  readonly startedAt: string;
  readonly state: CourierStateName;
  readonly commit: string;
  /** For `refused`: why the job refused the password. */
  readonly reason: (typeof REASONS)[number] | null;
  /** Which request: the first 16 characters of its ticket's hash (the request file holds all 64). */
  readonly request: string;
}

export const courierFile = (statusFile: string): string => join(dirname(statusFile), COURIER_FILE);

const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

/** Checks a courier file's parsed contents; `null` for anything off. */
export function courierStateFrom(value: unknown): CourierState | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const keys = ["version", "at", "startedAt", "state", "commit", "reason", "request"];
  if (Object.keys(v).some((k) => !keys.includes(k))) return null;
  const { version, at, startedAt, state, commit, reason, request } = v;
  if (typeof request !== "string" || !/^[0-9a-f]{16}$/.test(request)) return null;
  if (version !== 1) return null;
  for (const t of [at, startedAt]) {
    if (typeof t !== "string" || !ISO.test(t) || Number.isNaN(Date.parse(t))) return null;
  }
  if (typeof state !== "string" || !(STATES as readonly string[]).includes(state)) return null;
  if (typeof commit !== "string" || !COMMIT.test(commit)) return null;
  const r = reason === undefined || reason === "" ? null : reason;
  if (r !== null && (typeof r !== "string" || !(REASONS as readonly string[]).includes(r))) {
    return null;
  }
  return {
    at: at as string,
    startedAt: startedAt as string,
    state: state as CourierStateName,
    commit,
    reason: r as CourierState["reason"],
    request,
  };
}

/** A request's identity in the courier's file. */
export const requestKey = (ticketHash: string): string => ticketHash.slice(0, 16);

/** The courier's last word, with whether a `holding` courier has gone quiet; `null` if none. */
export async function readCourierState(
  statusFile: string,
  now: number = Date.now(),
): Promise<(CourierState & { readonly stale: boolean }) | null> {
  const file = courierFile(statusFile);
  try {
    const info = await lstat(file);
    if (!info.isFile() || info.size > 1024) return null;
    const state = courierStateFrom(JSON.parse(await readFile(file, "utf8")) as unknown);
    if (state === null) return null;
    return {
      ...state,
      stale: state.state === "holding" && now - Date.parse(state.at) > COURIER_STALE_MS,
    };
  } catch {
    return null;
  }
}

/**
 * Writes the courier's state whole (its own temporary name, then renamed).
 * A courier never overwrites another request's word (`own`): an old courier
 * ending late leaves the new one's `holding` in place.
 */
export async function writeCourierState(
  statusFile: string,
  state: Omit<CourierState, "at">,
  now: number,
  own = true,
): Promise<void> {
  const file = courierFile(statusFile);
  if (own) {
    const current = await readCourierState(statusFile, now);
    if (
      current !== null &&
      current.request !== state.request &&
      current.state === "holding" &&
      !current.stale
    ) {
      return;
    }
  }
  const text = `${JSON.stringify({
    version: 1,
    at: iso(now),
    startedAt: state.startedAt,
    state: state.state,
    commit: state.commit,
    reason: state.reason ?? "",
    request: state.request,
  })}\n`;
  const temp = `${file}.${String(process.pid)}.${randomBytes(6).toString("hex")}.next`;
  await writeFile(temp, text, { mode: 0o600 });
  await rename(temp, file);
}

/** Reads the message from a parsed line; `null` unless every part is as the web request checked it. */
export function courierMessageFrom(value: unknown): HandoffMessage | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const keys = ["ticket", "by", "owner", "password"];
  if (Object.keys(v).length !== keys.length || keys.some((k) => !(k in v))) return null;
  const { ticket, by, owner, password } = v;
  if (typeof ticket !== "string" || typeof by !== "string") return null;
  if (typeof owner !== "string" || !OWNER_ROLE.test(owner)) return null;
  if (!passwordAcceptable(password)) return null;
  return { ticket, by, owner, password };
}

export interface CourierOptions {
  readonly statusFile: string;
  readonly message: HandoffMessage;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly retryMs?: number;
  /** For tests: hands the message over (default: the job's socket). */
  readonly deliver?: typeof deliverOwnerPassword;
}

/** Refusals that end the courier: the same password would only be refused again. */
const FINAL: ReadonlySet<HandoffReason> = new Set([
  "wrong_password",
  "not_owner",
  "too_many_tries",
  "ticket",
  "bad_message",
]);

/**
 * Offers the message to the job until it is taken or can't be any more.
 * Answers how it ended (also written to the state file).
 */
export async function runCourier(options: CourierOptions): Promise<CourierStateName> {
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ??
    ((ms: number) =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
      }));
  const deliver = options.deliver ?? deliverOwnerPassword;
  const { statusFile, message } = options;
  const started = now();
  const request = await readDbUpdateRequest(statusFile, started);
  // Only for the request the web request checked: the same ticket and person.
  if (request === null || !ticketMatches(request, message.ticket, message.by)) {
    return "withdrawn";
  }
  const base = {
    startedAt: iso(started),
    commit: request.commit,
    reason: null,
    request: requestKey(request.ticketHash),
  };
  const end = Math.min(Date.parse(request.expiresAt), started + COURIER_MAX_MS);
  const finish = async (
    state: CourierStateName,
    reason: CourierState["reason"] = null,
  ): Promise<CourierStateName> => {
    await writeCourierState(statusFile, { ...base, state, reason }, now()).catch(() => undefined);
    return state;
  };
  await writeCourierState(statusFile, { ...base, state: "holding" }, now(), false);
  for (;;) {
    const current = await readDbUpdateRequest(statusFile, now());
    if (current?.ticketHash !== request.ticketHash) {
      // Withdrawn, replaced, taken by the job, or lapsed.
      return finish(now() >= end ? "expired" : "withdrawn");
    }
    if (now() >= end) return finish("expired");
    // Still here, before an offer that may take a while (the job checks it).
    await writeCourierState(statusFile, { ...base, state: "holding" }, now()).catch(
      () => undefined,
    );
    const answered = await deliver(statusFile, message);
    if (answered !== "not_waiting") {
      if (answered.ok) return finish("delivered");
      if (FINAL.has(answered.reason)) {
        return finish("refused", answered.reason as CourierState["reason"]);
      }
      // busy or unreachable: the job is there; offer again shortly.
    }
    await sleep(options.retryMs ?? COURIER_RETRY_MS);
  }
}

export interface StartCourierOptions {
  /** The courier's script (default: this module, built, beside the server's code). */
  readonly script?: string;
  /** The Node.js that runs it (default: this one). */
  readonly node?: string;
  /** How long to wait for the courier to say it holds the message. */
  readonly confirmMs?: number;
}

/**
 * The web request's side: starts a detached courier, hands it the message on
 * its standard input, and answers whether it says it holds it (within a few
 * seconds): its state, or `null` when the host refuses child processes or
 * the courier doesn't answer (the browser then keeps offering the password).
 */
export async function startCourier(
  statusFile: string,
  message: HandoffMessage,
  options: StartCourierOptions = {},
): Promise<CourierState | null> {
  const request = await readDbUpdateRequest(statusFile);
  if (request === null) return null;
  const key = requestKey(request.ticketHash);
  const state = await spawnCourier(statusFile, message, key, options);
  if (state === null) {
    // It may have finished just after the wait (taken, or refused): its word stands.
    const late = await readCourierState(statusFile);
    if (late?.request === key && (late.state === "delivered" || late.state === "refused")) {
      return late;
    }
    // Not again for this request: the browser keeps offering instead.
    await writeCourierState(
      statusFile,
      {
        startedAt: iso(Date.now()),
        state: "unavailable",
        commit: request.commit,
        reason: null,
        request: key,
      },
      Date.now(),
    ).catch(() => undefined);
  }
  return state;
}

async function spawnCourier(
  statusFile: string,
  message: HandoffMessage,
  key: string,
  options: StartCourierOptions,
): Promise<CourierState | null> {
  const script = options.script ?? fileURLToPath(new URL("./update-courier.js", import.meta.url));
  const before = Date.now();
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(
      options.node ?? process.execPath,
      // As index.php starts Node on shared hosting: few threads (SiteGround
      // counts them against the account's processes).
      ["--v8-pool-size=1", "--disable-wasm-trap-handler", script, "--status", statusFile],
      {
        detached: true,
        // Nothing inherited: index.php waits for this request's output to end.
        stdio: ["pipe", "ignore", "ignore"],
        // Its own small environment: the request's settings (the writer's
        // database address above all) aren't its business.
        env: {
          PATH: process.env.PATH ?? "/usr/bin:/bin",
          HOME: process.env.HOME ?? "/",
          UV_THREADPOOL_SIZE: "1",
          MALLOC_ARENA_MAX: "2",
        },
      },
    );
  } catch {
    return null;
  }
  const started = await new Promise<boolean>((resolve) => {
    child.once("spawn", () => {
      resolve(true);
    });
    child.once("error", () => {
      resolve(false);
    });
  });
  if (!started || child.stdin === null) return null;
  child.stdin.on("error", () => undefined);
  const line = Buffer.from(`${JSON.stringify(message)}\n`, "utf8");
  child.stdin.end(line, () => {
    line.fill(0);
  });
  child.unref();
  // It says it holds the message by writing its state file.
  const deadline = Date.now() + (options.confirmMs ?? 8000);
  while (Date.now() < deadline) {
    const state = await readCourierState(statusFile);
    // Its own word (started after this request began), however it ended
    // already: holding, delivered at once, refused, or the request gone.
    if (
      state !== null &&
      state.request === key &&
      state.state !== "unavailable" &&
      Date.parse(state.startedAt) >= Math.floor(before / 1000) * 1000
    ) {
      return state;
    }
    if (child.exitCode !== null) break;
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 100);
    });
  }
  // Not confirmed: make sure it doesn't go on holding the password.
  try {
    child.kill("SIGTERM");
  } catch {
    // Already gone.
  }
  return null;
}

/** Reads one line (at most `MAX_INPUT` bytes) from standard input, then wipes what was read. */
async function readInput(stream: NodeJS.ReadableStream): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    size += buffer.length;
    if (size > MAX_INPUT) {
      buffer.fill(0);
      for (const c of chunks) c.fill(0);
      return null;
    }
    chunks.push(Buffer.from(buffer));
    buffer.fill(0);
    if (buffer.includes(10)) break;
  }
  const all = Buffer.concat(chunks);
  for (const c of chunks) c.fill(0);
  const end = all.indexOf(10);
  const text = (end < 0 ? all : all.subarray(0, end)).toString("utf8");
  all.fill(0);
  return text;
}

function parsedMessage(text: string): HandoffMessage | null {
  try {
    return courierMessageFrom(JSON.parse(text) as unknown);
  } catch {
    return null;
  }
}

/**
 * `node update-courier.js --status FILE`, started by the web request with the
 * message as one JSON line on standard input. Exit 0 when the job took it.
 */
export async function runCourierCli(
  args: readonly string[],
  input: NodeJS.ReadableStream,
): Promise<number> {
  const at = args.indexOf("--status");
  const statusFile = at < 0 ? undefined : args[at + 1];
  if (statusFile?.startsWith("/") !== true) return 2;
  const text = await readInput(input);
  const message = text === null ? null : parsedMessage(text);
  if (message === null) return 2;
  const ended = await runCourier({ statusFile, message });
  return ended === "delivered" ? 0 : 1;
}

if (runAsCommand(process.argv, process.execArgv, import.meta.url)) {
  process.exitCode = await runCourierCli(process.argv.slice(2), process.stdin);
}
