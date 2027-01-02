/**
 * The end of the server's own log files, for Claude's `read_server_log`
 * (S-952, D-940), so a crash that Oculus couldn't record itself can still be
 * diagnosed. Loaded only when it is used.
 *
 * - **Three files, by name, never by path:** the pages' (`oculus-cgi.log`,
 *   index.php's), the background jobs' (`oculus-cron.log`) and the updates'
 *   (`oculus-update.log`), in the account's home folder. A link, or anything
 *   but a plain file, is refused.
 * - **Read only, and only the end:** the last `READ_BYTES` at most.
 * - **Cleaned first** (`cleanLogText`): addresses with a sign-in in them,
 *   passwords, keys and tokens, email and network addresses, and the
 *   account's home folder are blanked out.
 *
 * Who may ask is the caller's to check (connector-uploads.ts).
 */
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { isIPv6 } from "node:net";
import { isAbsolute, join } from "node:path";

type Env = Readonly<Record<string, string | undefined>>;

export const SERVER_LOGS = ["pages", "jobs", "updates"] as const;
export type ServerLog = (typeof SERVER_LOGS)[number];

/** The most of a file read, from its end. */
export const READ_BYTES = 512 * 1024;
export const DEFAULT_LINES = 100;
export const MAX_LINES = 400;
/** The longest line given, and the most text of one answer. */
export const MAX_LINE_CHARS = 1000;
export const MAX_TEXT_CHARS = 40_000;

/** Where a log is, or undefined when this server has no home folder to look in. */
export function serverLogFile(env: Env, log: ServerLog): string | undefined {
  const own = { pages: undefined, jobs: env.OCULUS_CRON_LOG, updates: env.OCULUS_UPDATE_LOG }[log];
  if (own !== undefined && own.trim() !== "")
    return isAbsolute(own.trim()) ? own.trim() : undefined;
  const home = env.HOME?.trim() ?? "";
  if (!isAbsolute(home)) return undefined;
  const name = { pages: "oculus-cgi.log", jobs: "oculus-cron.log", updates: "oculus-update.log" };
  return join(home, name[log]);
}

export interface FileEnd {
  readonly text: string;
  /** The whole file's size, and when it was last written. */
  readonly bytes: number;
  readonly changedAt: string;
  /** Whether the text starts partway into the file. */
  readonly cut: boolean;
}

/** The end of a plain file, from `from` bytes in at the earliest; undefined when there is none to read. */
export async function readFileEnd(
  path: string,
  maxBytes: number,
  from = 0,
): Promise<FileEnd | undefined> {
  let file;
  try {
    // Never a link, and never waiting on something that isn't a file.
    file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    return undefined;
  }
  try {
    const stat = await file.stat();
    if (!stat.isFile()) return undefined;
    const start = Math.min(stat.size, Math.max(from, stat.size - maxBytes, 0));
    const buffer = Buffer.alloc(stat.size - start);
    let read = 0;
    while (read < buffer.length) {
      const { bytesRead } = await file.read(buffer, read, buffer.length - read, start + read);
      if (bytesRead === 0) break;
      read += bytesRead;
    }
    return {
      text: buffer.toString("utf8", 0, read),
      bytes: stat.size,
      changedAt: stat.mtime.toISOString(),
      cut: start > 0,
    };
  } catch {
    return undefined;
  } finally {
    await file.close();
  }
}

/** A log is cut once it is larger than this, to its last `KEPT_BYTES` (S-3840). */
export const TRIM_OVER_BYTES = 5 * 1024 * 1024;
export const KEPT_BYTES = 1024 * 1024;

/**
 * Keeps a log from growing for good: past `TRIM_OVER_BYTES` only its last
 * `KEPT_BYTES`, from a whole line on, stay. Written in place, so whatever
 * appends to the file goes on at its new end; a line added during the cut
 * may be lost. A link, or anything but this account's own plain file, is
 * left alone, and so is a log that can't be cut.
 */
export async function trimLog(path: string, over = TRIM_OVER_BYTES, keep = KEPT_BYTES) {
  let file;
  try {
    file = await open(path, constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    return;
  }
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size <= over) return;
    const buffer = Buffer.alloc(keep);
    const { bytesRead } = await file.read(buffer, 0, keep, stat.size - keep);
    const end = buffer.subarray(0, bytesRead);
    const kept = end.subarray(end.indexOf(0x0a) + 1);
    await file.truncate(0);
    await file.write(kept, 0, kept.length, 0);
  } catch {
    // It is only longer than it need be.
  } finally {
    await file.close();
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** Whether a long run of letters and digits looks like a key rather than a name. */
function looksSecret(run: string): boolean {
  if (UUID.test(run)) return false;
  if (/^[0-9a-f]+$/iu.test(run)) return true;
  return /[a-z]/u.test(run) && /[A-Z]/u.test(run) && /[0-9]/u.test(run);
}

/** The most of one line that is cleaned: twice what is given, so a cut never shows a secret's start. */
const MAX_CLEANED_CHARS = 2 * MAX_LINE_CHARS;

/**
 * A line no longer than is cleaned, cut between words where it has any.
 * Node prints the whole line a crash came from, and a built file is one line
 * of half a million characters: the searches below take time with the square
 * of a line's length, so one held the server for minutes (S-1553).
 */
function cutLine(line: string): string {
  if (line.length <= MAX_CLEANED_CHARS) return line;
  const cut = line.slice(0, MAX_CLEANED_CHARS);
  const space = Math.max(cut.lastIndexOf(" "), cut.lastIndexOf("\t"));
  return space > 0 ? cut.slice(0, space) : cut;
}

/** An IPv6 address (short forms too), with or without a port after it. */
function isNetworkAddress(run: string): boolean {
  // A digit: `a::b` is a name in C++, which crashes are full of.
  if (!/\d/u.test(run)) return false;
  return isIPv6(run) || isIPv6(run.replace(/:\d{1,5}$/u, ""));
}

/** A log's text with everything private blanked out, and nothing but plain text left. */
export function cleanLogText(text: string, env: Env): string {
  let clean = text
    // Colour codes, then every control character but the line's end and tab.
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;?]*[A-Za-z]/gu, "")
    .replace(/\r\n?/gu, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, "");
  // This server's own secrets, wherever they are printed and however short.
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined || value.length < 6) continue;
    if (!/PASS|SECRET|TOKEN|KEY|DATABASE_URL/u.test(name)) continue;
    clean = clean.replaceAll(value, "[hidden]");
  }
  clean = clean
    .split("\n")
    .map(cutLine)
    .join("\n")
    .replace(/\bpostgres(?:ql)?:\/\/[^\s'"`]+/giu, "[database address]")
    .replace(/(?<![a-z0-9+.-])([a-z0-9+.-]+:\/\/)[^\s/'"`]*@/giu, "$1[hidden]@")
    // An address's query may carry a token.
    .replace(/(\bhttps?:\/\/[^\s?'"`]+)\?[^\s'"`]+/giu, "$1?[hidden]")
    .replace(/\b(bearer|basic)\s+[A-Za-z0-9+/=._~-]{6,}/giu, "$1 [hidden]")
    .replace(
      /(["']?(?<![\w.-])[\w.-]*(?:password|passwd|passphrase|pwd|secret|token|api[_-]?key|private[_-]?key|authorization|cookie)[\w.-]*["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;}]+)/giu,
      "$1[hidden]",
    )
    .replace(
      /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu,
      "[email]",
    )
    .replace(/(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/gu, "[network address]")
    .replace(
      /(?<![\w:])(?:[0-9a-f]{1,4}:){3,7}(?::|[0-9a-f]{1,4})(?![\w:])/giu,
      "[network address]",
    )
    .replace(/(?<![\w:.])[0-9a-f:]{3,53}(?![\w:])/giu, (run) =>
      isNetworkAddress(run) ? "[network address]" : run,
    )
    .replace(/[A-Za-z0-9_+=-]{32,}/gu, (run) => (looksSecret(run) ? "[hidden]" : run));
  const home = env.HOME?.trim() ?? "";
  if (home.length > 1) clean = clean.replaceAll(home, "~");
  return clean.replace(/\/home\/(?!customer\b)[^\s/'"`]+/gu, "~");
}

export type ServerLogAnswer =
  | {
      readonly ok: true;
      readonly log: ServerLog;
      /** When the file was last written: the log's lines don't all say when. */
      readonly changedAt: string;
      readonly now: string;
      readonly bytes: number;
      /** Oldest first. */
      readonly lines: readonly string[];
      /** Whether the file holds more, earlier, than was given. */
      readonly more: boolean;
    }
  | { readonly ok: false; readonly code: "no_log" };

/** The last lines of one log, cleaned; with `contains`, only the lines that hold it. */
export async function readServerLog(
  env: Env,
  log: ServerLog,
  options: {
    readonly lines?: number;
    readonly contains?: string;
    readonly now?: () => number;
  } = {},
): Promise<ServerLogAnswer> {
  const path = serverLogFile(env, log);
  const end = path === undefined ? undefined : await readFileEnd(path, READ_BYTES);
  if (end === undefined) return { ok: false, code: "no_log" };
  const all = cleanLogText(end.text, env).split("\n");
  // The first line may be only the end of one, so what is private in it might not show.
  if (end.cut) all.shift();
  if (all.at(-1) === "") all.pop();
  const wanted = options.contains?.toLowerCase();
  const found =
    wanted === undefined || wanted === ""
      ? all
      : all.filter((line) => line.toLowerCase().includes(wanted));
  const most = Math.min(MAX_LINES, Math.max(1, Math.floor(options.lines ?? DEFAULT_LINES)));
  const lines: string[] = [];
  let chars = 0;
  for (let i = found.length - 1; i >= 0 && lines.length < most; i--) {
    const whole = found[i] ?? "";
    const line = whole.length > MAX_LINE_CHARS ? `${whole.slice(0, MAX_LINE_CHARS)}…` : whole;
    chars += line.length + 1;
    if (chars > MAX_TEXT_CHARS) break;
    lines.push(line);
  }
  return {
    ok: true,
    log,
    changedAt: end.changedAt,
    now: new Date((options.now ?? Date.now)()).toISOString(),
    bytes: end.bytes,
    lines: lines.reverse(),
    more: end.cut || lines.length < found.length,
  };
}
