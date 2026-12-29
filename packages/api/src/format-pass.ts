/**
 * The background job's format pass (T-144b1, D-543): identifies the format
 * of every stored content that has no result yet (new uploads and the files
 * stored before this pass existed alike), and of those asked to be
 * identified again, a batch at a time, for at most `FORMAT_PASS_MS` per
 * pass. Never in a web request: the cron run in one-request mode, a timer
 * on a server that stays up. Loaded only then (S-188's start-up budget).
 *
 * Each content is read once from its start (`FORMAT_HEAD_BYTES`) and end
 * (`FORMAT_TAIL_BYTES`) and matched against core's built-in signature table.
 * When the operator has installed Siegfried and named it in
 * `OCULUS_SIEGFRIED` (its full path), a content up to `SIEGFRIED_MAX_BYTES`
 * is also copied to a private temporary file and identified by it, as a
 * separate program by D-113's rules (D-543): `execFile`, no shell, a fixed
 * argument list and a tiny environment, a time limit after which it is
 * killed, and a cap on what it may print. Its PRONOM answer is kept; the
 * built-in one stands when it fails, times out or says something Oculus
 * doesn't understand. Oculus never downloads or bundles Siegfried.
 *
 * A copy that can't be read now (missing, or not what it should be) is left
 * without a result and tried again after an hour, then two, doubling to a
 * week (`file_format_waits`), so broken copies never hold up the queue; the
 * fixity checks (T-144b2) are what report a missing copy. Siegfried gets at
 * most `SIEGFRIED_BYTES_PER_PASS` of copies a pass, is never started in a
 * pass's last three seconds, is killed when the job closes, and rests for
 * the rest of the pass after three failures. Files a virus scan hasn't
 * found clean while scanning is on are never read (`contentsToIdentify`).
 */
import { execFile } from "node:child_process";
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { pipeline } from "node:stream/promises";
import {
  BUILT_IN_IDENTIFIER,
  FORMAT_HEAD_BYTES,
  FORMAT_TAIL_BYTES,
  identifyFormat,
  readSiegfriedAnswer,
  type FileFormat,
} from "@oculus/core/file-formats";
import type { Database } from "@oculus/db";
import type { FileStore } from "@oculus/service";

type Env = Readonly<Record<string, string | undefined>>;

/** How long one pass may spend (the cron run's 50 seconds are shared). */
export const FORMAT_PASS_MS = 10_000;
/** How many contents are asked for at a time. */
export const FORMAT_BATCH = 100;
/** The largest content handed to Siegfried (it is copied first). */
export const SIEGFRIED_MAX_BYTES = 256 * 1024 * 1024;
/** How long Siegfried may take for one file. */
export const SIEGFRIED_TIMEOUT_MS = 30_000;
/** The most Siegfried may print for one file. */
const SIEGFRIED_MAX_OUTPUT = 1024 * 1024;
/** The most Siegfried's copies may add up to in one pass. */
export const SIEGFRIED_BYTES_PER_PASS = 512 * 1024 * 1024;
/** Siegfried isn't started with less than this left of the pass. */
const SIEGFRIED_MIN_LEFT_MS = 3_000;
/** After this many failures in one pass, Siegfried rests until the next. */
const SIEGFRIED_FAILURES_PER_PASS = 3;

/** Why `OCULUS_SIEGFRIED` can't be used. */
export class SiegfriedSettingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SiegfriedSettingError";
  }
}

/** The operator's Siegfried (`sf`), by its full path; undefined when none is set. */
export function siegfriedCommand(env: Env): string | undefined {
  const named = env.OCULUS_SIEGFRIED?.trim();
  if (named === undefined || named === "" || named.toLowerCase() === "off") return undefined;
  if (!isAbsolute(named) || /[\0\r\n]/.test(named)) {
    throw new SiegfriedSettingError("OCULUS_SIEGFRIED is the sf command's full path.");
  }
  return named;
}

/** How a run of Siegfried is limited. */
export interface SiegfriedLimits {
  /** At most `SIEGFRIED_TIMEOUT_MS`. */
  readonly timeoutMs: number;
  /** Kills it when the job closes. */
  readonly signal?: AbortSignal;
}

/**
 * Runs `sf -json <file>`; resolves with its parsed JSON, rejects on any
 * failure. Its environment is `PATH`, `LC_ALL=C` and `HOME` (where sf keeps
 * its signature file, `~/siegfried`, unless the operator built it elsewhere).
 */
export function runSiegfried(
  command: string,
  file: string,
  env: Env,
  limits: SiegfriedLimits = { timeoutMs: SIEGFRIED_TIMEOUT_MS },
): Promise<unknown> {
  const home = env.HOME;
  return new Promise((resolve, reject) => {
    execFile(
      command,
      ["-json", file],
      {
        env: {
          PATH: env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
          LC_ALL: "C",
          ...(home !== undefined && isAbsolute(home) && !/[\0\r\n]/.test(home)
            ? { HOME: home }
            : {}),
        },
        timeout: Math.max(1, Math.min(SIEGFRIED_TIMEOUT_MS, Math.trunc(limits.timeoutMs))),
        ...(limits.signal === undefined ? {} : { signal: limits.signal }),
        killSignal: "SIGKILL",
        maxBuffer: SIEGFRIED_MAX_OUTPUT,
        encoding: "utf8",
        windowsHide: true,
        shell: false,
      },
      (error, stdout) => {
        if (error !== null) {
          reject(error instanceof Error ? error : new Error("failed"));
          return;
        }
        try {
          resolve(JSON.parse(stdout) as unknown);
        } catch {
          reject(new Error("Siegfried's answer isn't JSON."));
        }
      },
    );
  });
}

export interface FormatPassOptions {
  readonly db: Database;
  readonly store: FileStore;
  readonly env: Env;
  /** Stops between contents when aborted (the job closing). */
  readonly signal?: AbortSignal;
  /** How long the pass may spend (default `FORMAT_PASS_MS`). */
  readonly budgetMs?: number;
  /** Tests only: the clock, in milliseconds. */
  readonly now?: () => number;
  /** Tests only: where the temporary folders go. */
  readonly tempRoot?: string;
  /** Tests only: Siegfried. */
  readonly siegfried?: (
    command: string,
    file: string,
    env: Env,
    limits: SiegfriedLimits,
  ) => Promise<unknown>;
}

export interface FormatPassResult {
  /** Contents identified and saved. */
  readonly identified: number;
  /** Of those, how many Siegfried identified. */
  readonly bySiegfried: number;
  /** Contents whose copy couldn't be read (left for later). */
  readonly unreadable: number;
}

/** Identifies the formats of the contents waiting, until the budget is spent (T-144b1). */
export async function identifyWaitingFormats(
  options: FormatPassOptions,
): Promise<FormatPassResult> {
  const { db, store, env } = options;
  const now = options.now ?? Date.now;
  const deadline = now() + (options.budgetMs ?? FORMAT_PASS_MS);
  const { contentsToIdentify, noteUnreadableContent, saveFileFormat } =
    await import("@oculus/db/on-demand");
  let command: string | undefined;
  try {
    command = siegfriedCommand(env);
  } catch {
    // A wrong setting: the built-in table only.
    command = undefined;
  }
  const run = options.siegfried ?? runSiegfried;
  let identified = 0;
  let bySiegfried = 0;
  let unreadable = 0;
  let siegfriedBytes = 0;
  let siegfriedFailures = 0;
  for (;;) {
    if (stopped(options.signal) || now() >= deadline) break;
    const batch = await contentsToIdentify(db, FORMAT_BATCH, BUILT_IN_IDENTIFIER);
    if (batch.length === 0) break;
    for (const content of batch) {
      if (stopped(options.signal) || now() >= deadline) break;
      const builtIn = await readBuiltIn(store, content);
      if (builtIn === undefined) {
        // Tried again later (an hour, doubling): never holds up the queue.
        await noteUnreadableContent(db, content.organizationId, content.sha256);
        unreadable++;
        continue;
      }
      let found: FileFormat & { readonly identifier: string } = {
        ...builtIn,
        identifier: BUILT_IN_IDENTIFIER,
      };
      const left = deadline - now();
      if (
        command !== undefined &&
        content.bytes <= SIEGFRIED_MAX_BYTES &&
        siegfriedBytes + content.bytes <= SIEGFRIED_BYTES_PER_PASS &&
        siegfriedFailures < SIEGFRIED_FAILURES_PER_PASS &&
        left >= SIEGFRIED_MIN_LEFT_MS
      ) {
        siegfriedBytes += content.bytes;
        const answer = await bySiegfriedCopy(options, content, command, run, builtIn, {
          timeoutMs: Math.min(SIEGFRIED_TIMEOUT_MS, left),
          ...(options.signal === undefined ? {} : { signal: options.signal }),
        });
        if (answer === "failed") siegfriedFailures++;
        else if (answer !== undefined) {
          found = answer;
          bySiegfried++;
        }
      }
      await saveFileFormat(db, content.organizationId, content.sha256, found, content.requestedAt);
      identified++;
    }
  }
  return { identified, bySiegfried, unreadable };
}

/** Whether the job is closing (a function, so the check is made afresh each time). */
function stopped(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

/** The built-in result from the copy's start and end; undefined when the copy can't be read. */
async function readBuiltIn(
  store: FileStore,
  content: { organizationId: string; sha256: string; bytes: number },
): Promise<FileFormat | undefined> {
  const org = content.organizationId as never;
  const head = await store
    .readContent(org, content.sha256, content.bytes, FORMAT_HEAD_BYTES)
    .catch(() => undefined);
  if (head === undefined) return undefined;
  if (content.bytes <= FORMAT_HEAD_BYTES) return identifyFormat(head);
  // Only a PDF (its PDF/A claim) and a ZIP (its central directory) are read at the end.
  const start4 = String.fromCharCode(...head.subarray(0, 4));
  if (
    start4 !== "PK\x03\x04" &&
    !String.fromCharCode(...head.subarray(0, 1024)).includes("%PDF-")
  ) {
    return identifyFormat(head);
  }
  const opener = await store.openContent(org, content.sha256, content.bytes).catch(() => undefined);
  if (opener === undefined) return undefined;
  const start = Math.max(0, content.bytes - FORMAT_TAIL_BYTES);
  const chunks: Buffer[] = [];
  try {
    for await (const chunk of opener({ start, end: content.bytes - 1 })) {
      chunks.push(chunk as Buffer);
    }
  } catch {
    return undefined;
  }
  return identifyFormat(head, Buffer.concat(chunks));
}

/** Copies the content to a private temporary file, asks Siegfried, and deletes the copy. */
async function bySiegfriedCopy(
  options: FormatPassOptions,
  content: { organizationId: string; sha256: string; bytes: number },
  command: string,
  run: NonNullable<FormatPassOptions["siegfried"]>,
  builtIn: FileFormat,
  limits: SiegfriedLimits,
): Promise<(FileFormat & { readonly identifier: string }) | "failed" | undefined> {
  const opener = await options.store
    .openContent(content.organizationId as never, content.sha256, content.bytes)
    .catch(() => undefined);
  if (opener === undefined) return undefined;
  // mkdtemp makes the folder 0700: only Oculus's own user reads the copy.
  // No room for one is Siegfried's failure: the built-in answer stands (S-1881).
  const dir = await mkdtemp(join(options.tempRoot ?? tmpdir(), "oculus-format-")).catch(
    () => undefined,
  );
  if (dir === undefined) return "failed";
  try {
    const path = join(dir, "content");
    const handle = await open(path, "wx", 0o600);
    try {
      await pipeline(opener(), handle.createWriteStream());
    } finally {
      await handle.close().catch(() => undefined);
    }
    const json = await run(command, path, options.env, limits);
    return readSiegfriedAnswer(json, builtIn);
  } catch {
    return "failed";
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
