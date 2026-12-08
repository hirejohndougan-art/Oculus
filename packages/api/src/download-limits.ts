/**
 * Streamed files, counted and kept moving (M-003, S-035; T-058a, D-131).
 *
 * Each stream is counted against one or more keys (a session and a person
 * on the staff side; a client address on the public sites) while it is
 * open, so a route can refuse a new one past its cap; and each must keep
 * sending at least `minBytes` every `windowMs` or it is cut off, so a slow
 * reader can't hold a file open (and the server's socket) for the 2-hour
 * download deadline. Moved here from staff-api.ts when the public sites
 * began serving files, so both sides keep the same rule.
 */
import { pipeline, Transform, type Readable } from "node:stream";

/** A streamed file must send at least this many bytes in every window… */
export const MIN_DOWNLOAD_BYTES = 64 * 1024;
/** …of this many milliseconds, or it is cut off. */
export const MIN_DOWNLOAD_WINDOW_MS = 10_000;

/**
 * Calls `release` if a request ends while its handler is still working
 * (S-081): the handler timeout has answered 503 or the client has gone, and
 * a handler waiting on something that never settles (a hung storage mount)
 * would otherwise keep its count until restart. `signal` is the request's
 * (routes.ts); it never fires once the handler has returned, and from then
 * on the count is the reply's `ended`.
 */
export function releaseWhenAborted(signal: AbortSignal, release: () => void): void {
  if (signal.aborted) release();
  else signal.addEventListener("abort", release, { once: true });
}

/**
 * As `releaseWhenAborted`, but a request that ends while its lookup is still
 * running keeps its count until the lookup settles (S-101b): the returned
 * function says the lookup has settled. A client that connects and leaves
 * again and again then can't have more lookups running than its cap, where
 * each departure used to free its count at once while the work went on.
 * The lookup must be one that always settles (a database read under its
 * time limit, a file check given up by `within`), or the count would be
 * kept for good.
 */
export function releaseWhenAbandoned(signal: AbortSignal, release: () => void): () => void {
  let settled = false;
  let gone = signal.aborted;
  if (!gone) {
    signal.addEventListener(
      "abort",
      () => {
        gone = true;
        if (settled) release();
      },
      { once: true },
    );
  }
  return () => {
    settled = true;
    if (gone) release();
  };
}

/**
 * Checks of the files folder that were given up (`within`) and still haven't
 * come back (S-101b). Each holds one of Node's four file threads until the
 * storage mount answers, so past `limit` no new check is started: a hung
 * mount then costs `limit` threads, never all of them, and every other file
 * call of the server keeps working.
 */
export class HungChecks {
  private hung = 0;

  constructor(private readonly limit: number) {
    if (!Number.isSafeInteger(limit) || limit < 1) {
      throw new RangeError("the limit must be a whole number, at least 1");
    }
  }

  /** Whether a new check may start. */
  get free(): boolean {
    return this.hung < this.limit;
  }

  /** Counts `work`, given up just now, until it settles either way. */
  gaveUp(work: Promise<unknown>): void {
    this.hung += 1;
    const back = (): void => {
      this.hung -= 1;
    };
    work.then(back, back);
  }
}

/** A wait that ran out of time (`within`). */
export class WaitTimeout extends Error {
  constructor() {
    super("the wait ran out of time");
    this.name = "WaitTimeout";
  }
}

/**
 * `work`'s result, or a `WaitTimeout` rejection once `ms` have passed. The
 * work itself isn't stopped (a file system call can't be); its late result
 * or failure is dropped.
 */
export function within<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new WaitTimeout());
    }, ms);
    // Never what keeps the process running (a server closing mid-wait).
    timer.unref();
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error("the work failed"));
      },
    );
  });
}

/**
 * What `StreamCounter.wrap` destroys a stream with when it falls below the
 * minimum rate (S-351): a reader that stopped reading (a paused player, a
 * stalled connection), not a storage fault. `sendFileStream` reports it as
 * `slow`. The check is the class itself, never a message.
 */
export class SlowStreamError extends Error {
  constructor() {
    super("the download is too slow");
    this.name = "SlowStreamError";
  }
}

export interface StreamRate {
  /** The fewest bytes a stream must send in each window. */
  readonly minBytes: number;
  /** The window, in milliseconds. */
  readonly windowMs: number;
}

export class StreamCounter {
  private readonly open = new Map<string, number>();

  constructor(private readonly rate: StreamRate) {
    if (!Number.isSafeInteger(rate.minBytes) || rate.minBytes < 0) {
      throw new RangeError("minBytes must be a whole number of bytes");
    }
    if (!Number.isSafeInteger(rate.windowMs) || rate.windowMs < 1) {
      throw new RangeError("windowMs must be a whole number of milliseconds");
    }
  }

  /**
   * The longest a reply of `size` bytes may take at this rate, in
   * milliseconds, or `undefined` when there is no minimum (S-081): its
   * bytes leave storage within `ceil(size / minBytes)` windows (plus the
   * one a check may straddle) or the stream is cut off, and two more windows
   * are given for what is still in the server's buffers to reach the socket.
   * The minimum rate watches bytes leaving storage, so without this a file
   * small enough to sit whole in those buffers could be held open by a
   * client that reads nothing until the 2-hour download deadline. A route
   * gives it to `fileReply` as `deadlineMs`.
   */
  deadlineMs(size: number): number | undefined {
    if (this.rate.minBytes === 0) return undefined;
    const windows = Math.ceil(Math.max(0, size) / this.rate.minBytes) + 3;
    const ms = windows * this.rate.windowMs;
    return Number.isSafeInteger(ms) ? ms : undefined;
  }

  /** How many streams counted against `key` are open now. */
  count(key: string): number {
    return this.open.get(key) ?? 0;
  }

  /**
   * Counts one stream against `keys` from now until the returned function
   * is called (once; later calls do nothing). For a route that must count a
   * download from the moment it checks its cap, before any waiting, so
   * requests arriving together can't all pass the check (T-058a's review);
   * the route gives the function to `fileReply` as `ended`, and calls it
   * itself if it refuses the request after all.
   */
  hold(keys: readonly string[]): () => void {
    for (const key of keys) this.open.set(key, this.count(key) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      for (const key of keys) {
        const left = this.count(key) - 1;
        if (left <= 0) this.open.delete(key);
        else this.open.set(key, left);
      }
    };
  }

  /**
   * The opener, counted against `keys` while its stream is open and kept to
   * the minimum rate. Nothing is counted until the reply opens it.
   */
  wrap(keys: readonly string[], open: () => Readable): () => Readable {
    return () => {
      const source = open();
      for (const key of keys) this.open.set(key, this.count(key) + 1);
      let sent = 0;
      let checked = 0;
      const counter = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          sent += chunk.byteLength;
          done(null, chunk);
        },
      });
      const timer = setInterval(() => {
        if (sent - checked < this.rate.minBytes) {
          counter.destroy(new SlowStreamError());
        }
        checked = sent;
      }, this.rate.windowMs);
      timer.unref();
      let released = false;
      const release = (): void => {
        if (released) return;
        released = true;
        clearInterval(timer);
        for (const key of keys) {
          const left = this.count(key) - 1;
          if (left <= 0) this.open.delete(key);
          else this.open.set(key, left);
        }
      };
      // A storage error reaches the counter (the reply's 500 or cut-off);
      // the counter destroyed (client gone, too slow) closes the source.
      pipeline(source, counter, () => undefined);
      counter.once("close", release);
      return counter;
    };
  }
}
