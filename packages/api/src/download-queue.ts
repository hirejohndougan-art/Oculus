/**
 * Downloads the Claude connector queued (T-128d, D-246): a folder of sealed
 * job files, so a download never runs inside one web request (on shared
 * hosting each request is its own process with the host's time limit, and
 * Claude's own call to the connector has one too).
 *
 * - **The folder:** `OCULUS_DOWNLOAD_QUEUE`, default `~/.oculus-downloads`
 *   (made 0700). Each job is `<grant>.<id>.job`; a worker claims one by
 *   renaming it to `.running` (a rename is atomic, so two workers never take
 *   the same job), and when it ends writes `<grant>.<id>.done` and removes
 *   the `.running`. A `.running` left by a worker that died is put back after
 *   `STALE_RUNNING_MS`, at most `MAX_DOWNLOAD_TRIES` times in all (S-1410:
 *   a file the host ends its worker over would otherwise be downloaded again
 *   every half hour for good); a `.done` is removed after `DONE_KEPT_MS`.
 * - **Sealed** (db `sealForConnection`, under the server's key, bound to the
 *   connection named in the file's name and to its purpose): a job's address,
 *   target and name, and a result's file name, can't be read, changed or
 *   moved to another connection. The file names hold only IDs.
 * - **At most `MAX_WAITING_PER_CONNECTION`** jobs waiting per connection.
 *
 * Who runs them: in port mode the server itself, at once (a kick) and every
 * `PORT_EVERY_MS`; on shared hosting the cron run (cgi-cron.ts), which stays
 * until the queue is empty or its time is up.
 */
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  mkdir,
  readdir,
  readFile,
  rename,
  stat,
  unlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { openForConnection, sealForConnection, type SecretKeyring } from "@oculus/db";

export const DOWNLOAD_QUEUE_ENV = "OCULUS_DOWNLOAD_QUEUE";
/** Jobs that may wait for one connection at once. */
export const MAX_WAITING_PER_CONNECTION = 20;
/** Jobs that may wait for one connection when queued in bulk (`upload_many_from_urls`, S-434). */
export const MAX_WAITING_BULK = 1000;
/** A `.running` older than this was left by a worker that stopped: it waits again. */
export const STALE_RUNNING_MS = 30 * 60_000;
/** How many workers may end partway through one job before it is given up. */
export const MAX_DOWNLOAD_TRIES = 3;
/** How long a cron run keeps taking new jobs before leaving the rest to the next run. */
export const DRAIN_MS = 25 * 60_000;
/** How long a finished job's result is kept for `download_status`. */
export const DONE_KEPT_MS = 24 * 60 * 60_000;
const STOPPED_EACH_TIME = Object.freeze({
  refused: "stopped_each_time",
  issues: [
    {
      path: [],
      code: "stopped_each_time",
      message: `The server ended this download partway ${String(MAX_DOWNLOAD_TRIES)} times (most often for its memory or time limit), so Oculus stopped trying. Send a smaller copy, or upload the file from a computer.`,
    },
  ],
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NAME = /^([0-9a-f-]{36})\.([0-9a-f-]{36})\.(job|running|done)$/;
const MAX_FILE_BYTES = 64 * 1024;

/** The folder the queue lives in. */
export function downloadQueueDir(env: Readonly<Record<string, string | undefined>>): string {
  const set = env[DOWNLOAD_QUEUE_ENV]?.trim() ?? "";
  return set === "" ? join(homedir(), ".oculus-downloads") : set;
}

/** One queued download: what the connector's tool was asked for. */
export interface DownloadJob {
  readonly id: string;
  readonly grantId: string;
  readonly url: string;
  readonly name?: string;
  readonly target: JobTarget;
  readonly queuedAt: number;
  /** How many workers ended partway through it. */
  readonly stopped?: number;
}

export type JobTarget =
  | { readonly kind: "record"; readonly recordId: string; readonly version: number }
  | {
      readonly kind: "site_media" | "site_logo";
      readonly siteId: string;
      readonly description: string;
    };

export type JobState =
  | { readonly state: "waiting" | "running" }
  | { readonly state: "done"; readonly ok: boolean; readonly result: unknown }
  | { readonly state: "unknown" };

export class DownloadQueue {
  readonly dir: string;
  readonly #keyring: SecretKeyring;
  readonly #clock: () => number;

  constructor(dir: string, keyring: SecretKeyring, clock: () => number = Date.now) {
    this.dir = dir;
    this.#keyring = keyring;
    this.#clock = clock;
  }

  #path(grantId: string, id: string, kind: "job" | "running" | "done"): string {
    return join(this.dir, `${grantId}.${id}.${kind}`);
  }

  async #entries(): Promise<{ grantId: string; id: string; kind: string; file: string }[]> {
    let names: string[];
    try {
      names = await readdir(this.dir);
    } catch {
      return [];
    }
    const out = [];
    for (const file of names) {
      const m = NAME.exec(file);
      if (m === null) continue;
      const [, grantId, id, kind] = m;
      if (grantId === undefined || id === undefined || kind === undefined) continue;
      if (!UUID.test(grantId) || !UUID.test(id)) continue;
      out.push({ grantId, id, kind, file });
    }
    return out;
  }

  #seal(job: DownloadJob): string {
    return sealForConnection(
      this.#keyring,
      "download-job",
      job.grantId,
      Buffer.from(JSON.stringify(job), "utf8"),
    );
  }

  /**
   * Queues a job; answers its ID, or `undefined` when the connection already
   * has too many waiting. Throws for one too long to be read back (the caller
   * limits what goes in).
   */
  async add(
    job: Omit<DownloadJob, "id" | "queuedAt">,
    max: number = MAX_WAITING_PER_CONNECTION,
  ): Promise<string | undefined> {
    if (!UUID.test(job.grantId)) throw new Error("not a connection ID");
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const waiting = (await this.#entries()).filter(
      (e) => e.grantId === job.grantId && (e.kind === "job" || e.kind === "running"),
    );
    if (waiting.length >= max) return undefined;
    const id = randomUUID();
    const whole: DownloadJob = { ...job, id, queuedAt: this.#clock() };
    const sealed = this.#seal(whole);
    if (sealed.length > MAX_FILE_BYTES) throw new Error("a download's details are too long");
    const path = this.#path(job.grantId, id, "job");
    await writeFile(`${path}.next`, sealed, { mode: 0o600 });
    await rename(`${path}.next`, path);
    return id;
  }

  /**
   * Claims the oldest waiting job (putting back stale running ones and
   * removing old results first); `undefined` when none waits. A job whose
   * file isn't ours or doesn't open is removed.
   */
  async claim(): Promise<DownloadJob | undefined> {
    const now = this.#clock();
    const entries = await this.#entries();
    const waiting: { grantId: string; id: string; at: number; stopped?: true }[] = [];
    for (const e of entries) {
      const path = join(this.dir, e.file);
      let at: number;
      try {
        at = (await stat(path)).mtimeMs;
      } catch {
        continue;
      }
      if (e.kind === "done" && now - at > DONE_KEPT_MS) {
        await unlink(path).catch(() => undefined);
      } else if (e.kind === "running" && now - at > STALE_RUNNING_MS) {
        await rename(path, this.#path(e.grantId, e.id, "job")).catch(() => undefined);
        waiting.push({ grantId: e.grantId, id: e.id, at, stopped: true });
      } else if (e.kind === "job") {
        waiting.push({ grantId: e.grantId, id: e.id, at });
      }
    }
    waiting.sort((a, b) => a.at - b.at);
    for (const w of waiting) {
      const running = this.#path(w.grantId, w.id, "running");
      try {
        await rename(this.#path(w.grantId, w.id, "job"), running);
      } catch {
        continue; // Another worker took it.
      }
      // Its time from now: a claim is "running" for STALE_RUNNING_MS from here.
      const t = new Date(this.#clock());
      await utimes(running, t, t).catch(() => undefined);
      const job = await this.#open(running, w.grantId, w.id);
      if (job !== undefined && w.stopped === true) {
        const again: DownloadJob = { ...job, stopped: (job.stopped ?? 0) + 1 };
        if ((again.stopped ?? 0) >= MAX_DOWNLOAD_TRIES) {
          await this.finish(again, false, STOPPED_EACH_TIME);
          continue;
        }
        await writeFile(running, this.#seal(again), { mode: 0o600 });
        return again;
      }
      if (job !== undefined) return job;
      await unlink(running).catch(() => undefined);
    }
    return undefined;
  }

  async #open(path: string, grantId: string, id: string): Promise<DownloadJob | undefined> {
    try {
      const text = await readFile(path, "utf8");
      if (text.length > MAX_FILE_BYTES) return undefined;
      const body = openForConnection(this.#keyring, "download-job", grantId, text.trim());
      if (body === undefined) return undefined;
      const job = JSON.parse(body.toString("utf8")) as DownloadJob;
      return job.id === id && job.grantId === grantId ? job : undefined;
    } catch {
      return undefined;
    }
  }

  /** Puts a claimed job back to wait (its worker stopped before it finished). */
  async release(job: DownloadJob): Promise<void> {
    await rename(
      this.#path(job.grantId, job.id, "running"),
      this.#path(job.grantId, job.id, "job"),
    ).catch(() => undefined);
  }

  /** Records a claimed job's result and ends it. */
  async finish(job: DownloadJob, ok: boolean, result: unknown): Promise<void> {
    const sealed = sealForConnection(
      this.#keyring,
      "download-result",
      job.grantId,
      Buffer.from(JSON.stringify({ id: job.id, ok, result }), "utf8"),
    );
    const done = this.#path(job.grantId, job.id, "done");
    await writeFile(`${done}.next`, sealed, { mode: 0o600 });
    await rename(`${done}.next`, done);
    await unlink(this.#path(job.grantId, job.id, "running")).catch(() => undefined);
  }

  /** Where a connection's job stands. Another connection's job is `unknown`. */
  async state(grantId: unknown, id: unknown): Promise<JobState> {
    if (typeof grantId !== "string" || !UUID.test(grantId)) return { state: "unknown" };
    if (typeof id !== "string" || !UUID.test(id)) return { state: "unknown" };
    const exists = async (kind: "job" | "running") => {
      try {
        await stat(this.#path(grantId, id, kind));
        return true;
      } catch {
        return false;
      }
    };
    if (await exists("job")) return { state: "waiting" };
    if (await exists("running")) return { state: "running" };
    try {
      const text = await readFile(this.#path(grantId, id, "done"), "utf8");
      const body = openForConnection(this.#keyring, "download-result", grantId, text.trim());
      if (body === undefined) return { state: "unknown" };
      const done = JSON.parse(body.toString("utf8")) as {
        id: string;
        ok: boolean;
        result: unknown;
      };
      if (done.id !== id) return { state: "unknown" };
      return { state: "done", ok: done.ok, result: done.result };
    } catch {
      return { state: "unknown" };
    }
  }
}

/** Runs queued jobs one at a time, in the background. */
export interface DownloadWorker {
  /** Looks for waiting jobs now. */
  kick(): void;
  /**
   * Stops. `drain`: first runs everything waiting (the cron run); otherwise
   * the running job is stopped and put back to wait.
   */
  stop(options?: { readonly drain?: boolean; readonly drainMs?: number }): Promise<void>;
}

export function startDownloadWorker(options: {
  readonly queue: DownloadQueue;
  /** Runs one job; answers its result. Gets a signal that fires when the worker stops. */
  readonly run: (
    job: DownloadJob,
    signal: AbortSignal,
  ) => Promise<{ readonly ok: boolean; readonly result: unknown }>;
  /** How often it looks without a kick; `undefined`: only when kicked. */
  readonly everyMs?: number;
  /** Asked before each job: `true` leaves the rest to the next run (S-1444). */
  readonly enough?: () => boolean;
  readonly onError?: (error: unknown) => void;
}): DownloadWorker {
  const stopping = new AbortController();
  let busy: Promise<void> | undefined;
  let again = false;
  /** While draining: when to stop taking new jobs. */
  let drainUntil = Infinity;
  // Read through functions: both change while `loop` awaits.
  const stopped = (): boolean => stopping.signal.aborted;
  const askedAgain = (): boolean => again;

  async function loop(): Promise<void> {
    for (;;) {
      again = false;
      if (Date.now() > drainUntil || options.enough?.() === true) return;
      let job: DownloadJob | undefined;
      try {
        job = await options.queue.claim();
      } catch (error) {
        options.onError?.(error);
        return;
      }
      if (job === undefined) {
        if (askedAgain() && !stopped()) continue;
        return;
      }
      if (stopped()) {
        await options.queue.release(job);
        return;
      }
      try {
        const done = await options.run(job, stopping.signal);
        if (stopped() && !done.ok) {
          await options.queue.release(job);
          return;
        }
        await options.queue.finish(job, done.ok, done.result);
      } catch (error) {
        options.onError?.(error);
        await options.queue.finish(job, false, { refused: "error" }).catch(() => undefined);
      }
    }
  }

  function kick(): void {
    if (stopping.signal.aborted) return;
    if (busy !== undefined) {
      again = true;
      return;
    }
    busy = loop().finally(() => {
      busy = undefined;
    });
  }

  const timer = options.everyMs === undefined ? undefined : setInterval(kick, options.everyMs);
  timer?.unref();

  return {
    kick,
    async stop(stopOptions = {}) {
      if (timer !== undefined) clearInterval(timer);
      if (stopOptions.drain === true) {
        // Everything waiting now (for up to DRAIN_MS), then stop.
        drainUntil = Date.now() + (stopOptions.drainMs ?? DRAIN_MS);
        kick();
        while (busy !== undefined) await busy;
        stopping.abort();
        return;
      }
      stopping.abort();
      await busy;
    },
  };
}
