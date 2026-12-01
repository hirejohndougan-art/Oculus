// Streamed files counted and kept moving (download-limits.ts, S-035,
// T-058a): a stream counts against its keys from when the reply opens it
// until it closes, however it ends; one that sends less than the minimum in
// a window is cut off and its source closed.
import { PassThrough, Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import {
  HungChecks,
  StreamCounter,
  WaitTimeout,
  releaseWhenAbandoned,
  releaseWhenAborted,
  within,
} from "./download-limits.js";

describe("StreamCounter", () => {
  it("counts a stream against its keys while it is open, from when it is opened", async () => {
    const counter = new StreamCounter({ minBytes: 0, windowMs: 60_000 });
    const open = counter.wrap(["client:a", "session:b"], () => Readable.from([Buffer.from("x")]));
    // Nothing is counted until the reply opens it.
    expect(counter.count("client:a")).toBe(0);
    const stream = open();
    expect(counter.count("client:a")).toBe(1);
    expect(counter.count("session:b")).toBe(1);
    const second = counter.wrap(["client:a"], () => new PassThrough())();
    expect(counter.count("client:a")).toBe(2);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe("x");
    await new Promise((resolve) => setImmediate(resolve));
    expect(counter.count("client:a")).toBe(1);
    expect(counter.count("session:b")).toBe(0);
    // Destroyed (the client went away): released too, once.
    second.destroy();
    await new Promise((resolve) => setImmediate(resolve));
    expect(counter.count("client:a")).toBe(0);
  });

  it("cuts off a stream that sends too little in a window, and closes its source", async () => {
    const counter = new StreamCounter({ minBytes: 10, windowMs: 20 });
    const source = new PassThrough();
    const stream = counter.wrap(["client:slow"], () => source)();
    stream.resume();
    const failed = new Promise<Error>((resolve) => stream.once("error", resolve));
    source.write(Buffer.from("abc"));
    const error = await failed;
    expect(error.message).toMatch(/too slow/);
    await new Promise((resolve) => setImmediate(resolve));
    expect(source.destroyed).toBe(true);
    expect(counter.count("client:slow")).toBe(0);
  });

  it("holds a count from the check until it is released, once", () => {
    const counter = new StreamCounter({ minBytes: 0, windowMs: 60_000 });
    const release = counter.hold(["client:a", "client:b"]);
    const other = counter.hold(["client:a"]);
    expect([counter.count("client:a"), counter.count("client:b")]).toEqual([2, 1]);
    release();
    release();
    expect([counter.count("client:a"), counter.count("client:b")]).toEqual([1, 0]);
    other();
    expect(counter.count("client:a")).toBe(0);
  });

  // S-081: the minimum rate watches bytes leaving storage, so a reply also
  // gets the longest a file of its size can take at that rate.
  it("gives the longest a file of a size may take at the minimum rate", () => {
    const counter = new StreamCounter({ minBytes: 64 * 1024, windowMs: 10_000 });
    // Nothing to send: the straddled window and two for the buffers.
    expect(counter.deadlineMs(0)).toBe(30_000);
    expect(counter.deadlineMs(1)).toBe(40_000);
    expect(counter.deadlineMs(64 * 1024)).toBe(40_000);
    expect(counter.deadlineMs(64 * 1024 + 1)).toBe(50_000);
    // A gibibyte at the minimum rate is far past any server deadline.
    expect(counter.deadlineMs(2 ** 30)).toBe((16_384 + 3) * 10_000);
    // No minimum, no deadline of the rate's; nor one that isn't a whole number.
    expect(new StreamCounter({ minBytes: 0, windowMs: 10 }).deadlineMs(5)).toBeUndefined();
    expect(
      new StreamCounter({ minBytes: 1, windowMs: 2 ** 40 }).deadlineMs(2 ** 40),
    ).toBeUndefined();
  });

  it("refuses a rate it can't keep", () => {
    expect(() => new StreamCounter({ minBytes: -1, windowMs: 10 })).toThrow(RangeError);
    expect(() => new StreamCounter({ minBytes: 1, windowMs: 0 })).toThrow(RangeError);
    expect(() => new StreamCounter({ minBytes: 1.5, windowMs: 10 })).toThrow(RangeError);
  });
});

describe("releaseWhenAborted", () => {
  it("releases when the request ends while its handler works, and at once if it already has", () => {
    const counter = new StreamCounter({ minBytes: 0, windowMs: 60_000 });
    const working = new AbortController();
    const release = counter.hold(["client:a"]);
    releaseWhenAborted(working.signal, release);
    expect(counter.count("client:a")).toBe(1);
    working.abort();
    expect(counter.count("client:a")).toBe(0);
    // Released once: the reply's own `ended` afterwards takes nothing more.
    const other = counter.hold(["client:a"]);
    release();
    expect(counter.count("client:a")).toBe(1);
    const gone = new AbortController();
    gone.abort();
    releaseWhenAborted(gone.signal, other);
    expect(counter.count("client:a")).toBe(0);
  });
});

describe("within", () => {
  it("answers work done in time, passes its failure on, and gives up on work too slow", async () => {
    expect(await within(Promise.resolve(7), 1_000)).toBe(7);
    await expect(within(Promise.reject(new Error("no")), 1_000)).rejects.toThrow("no");
    // A failure that isn't an Error is made one, naming nothing of it.
    const odd = {
      then: (_done: unknown, failed: (reason: unknown) => void): void => {
        failed("text");
      },
    } as unknown as Promise<number>;
    await expect(within(odd, 1_000)).rejects.toThrow("the work failed");
    const never = new Promise<number>(() => undefined);
    await expect(within(never, 20)).rejects.toBeInstanceOf(WaitTimeout);
    // Work that fails after the wait gave up is dropped, not left unhandled.
    let fail: (error: Error) => void = () => undefined;
    const late = new Promise<number>((_resolve, reject) => {
      fail = reject;
    });
    await expect(within(late, 10)).rejects.toBeInstanceOf(WaitTimeout);
    fail(new Error("late"));
    await new Promise((resolve) => setImmediate(resolve));
  });
});

// S-101b: a request that ended freed its count at once while its lookup
// went on, so a client that left and came back had no bound on its lookups.
describe("releaseWhenAbandoned", () => {
  const counted = () => {
    let released = 0;
    return {
      release: () => {
        released += 1;
      },
      get released() {
        return released;
      },
    };
  };

  it("keeps the count of a request that ended until its lookup settles", () => {
    const a = counted();
    const gone = new AbortController();
    const settled = releaseWhenAbandoned(gone.signal, a.release);
    gone.abort();
    expect(a.released).toBe(0);
    settled();
    expect(a.released).toBe(1);
  });

  it("frees at once when the request ends after the lookup settled", () => {
    const a = counted();
    const later = new AbortController();
    const settled = releaseWhenAbandoned(later.signal, a.release);
    settled();
    // The request goes on (a reply is being sent): the count is the reply's.
    expect(a.released).toBe(0);
    later.abort();
    expect(a.released).toBe(1);
  });

  it("handles a request already over, and never frees one that never ended", () => {
    const a = counted();
    const over = new AbortController();
    over.abort();
    const settled = releaseWhenAbandoned(over.signal, a.release);
    expect(a.released).toBe(0);
    settled();
    expect(a.released).toBe(1);
    const b = counted();
    releaseWhenAbandoned(new AbortController().signal, b.release)();
    expect(b.released).toBe(0);
  });
});

describe("HungChecks", () => {
  it("lets no new check start while the limit of given-up checks are still running", async () => {
    const checks = new HungChecks(2);
    const back: (() => void)[] = [];
    const hung = (fail = false) =>
      new Promise<void>((resolve, reject) => {
        back.push(() => {
          if (fail) reject(new Error("the mount came back with an error"));
          else resolve();
        });
      });
    expect(checks.free).toBe(true);
    checks.gaveUp(hung());
    expect(checks.free).toBe(true);
    checks.gaveUp(hung(true));
    expect(checks.free).toBe(false);
    // One comes back, with an error: a check may start again.
    back[1]?.();
    await new Promise((r) => setImmediate(r));
    expect(checks.free).toBe(true);
    back[0]?.();
    await new Promise((r) => setImmediate(r));
    expect(checks.free).toBe(true);
    expect(() => new HungChecks(0)).toThrow(RangeError);
  });
});
