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
          counter.destroy(new Error("the download is too slow"));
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
