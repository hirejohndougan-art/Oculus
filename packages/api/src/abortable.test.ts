// Reading bytes until a signal says stop (S-094b): the chunks come through
// in order; the wait itself is given up when the signal fires; nothing is
// left on the signal; the source is never closed; and chunks already handed
// on aren't kept in memory for as long as the transfer runs.
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { untilAborted } from "./abortable.js";

/** A signal that counts the listeners still on it. */
function counting(): { controller: AbortController; listeners: () => number } {
  const controller = new AbortController();
  let listeners = 0;
  const { signal } = controller;
  const add = signal.addEventListener.bind(signal);
  const remove = signal.removeEventListener.bind(signal);
  signal.addEventListener = ((...args: Parameters<typeof add>) => {
    listeners++;
    add(...args);
  }) as typeof signal.addEventListener;
  signal.removeEventListener = ((...args: Parameters<typeof remove>) => {
    listeners--;
    remove(...args);
  }) as typeof signal.removeEventListener;
  return { controller, listeners: () => listeners };
}

describe("untilAborted", () => {
  it("gives every chunk in order and leaves no listener on the signal", async () => {
    const { controller, listeners } = counting();
    const source = (async function* () {
      for (let i = 0; i < 5; i++) {
        await new Promise((r) => setTimeout(r, 1));
        yield Uint8Array.of(i);
      }
    })();
    const got: number[] = [];
    for await (const chunk of untilAborted(source, controller.signal)) got.push(chunk[0] ?? -1);
    expect(got).toEqual([0, 1, 2, 3, 4]);
    expect(listeners()).toBe(0);
  });

  it("gives up a wait for bytes that never come, and never closes the source", async () => {
    const { controller, listeners } = counting();
    let closed = false;
    const source: AsyncIterable<Uint8Array> = {
      [Symbol.asyncIterator]: () => {
        let sent = false;
        return {
          next: () => {
            if (!sent) {
              sent = true;
              return Promise.resolve({ done: false, value: Uint8Array.of(7) });
            }
            // A client that has stopped sending.
            return new Promise<IteratorResult<Uint8Array>>(() => undefined);
          },
          return: () => {
            closed = true;
            return Promise.resolve({ done: true, value: undefined });
          },
        };
      },
    };
    const reader = untilAborted(source, controller.signal, "stopped here");
    expect((await reader.next()).value).toEqual(Uint8Array.of(7));
    const waiting = reader.next();
    setTimeout(() => {
      controller.abort();
    }, 20);
    await expect(waiting).rejects.toThrow("stopped here");
    // (A listener that has fired was `once`: the signal dropped it itself.)
    expect(listeners()).toBe(1);
    expect(closed).toBe(false);
    // Already stopped: refused at once, with nothing read.
    await expect(untilAborted(source, controller.signal).next()).rejects.toThrow(
      "the transfer was stopped",
    );
  });

  it("stopping early doesn't close the source either", async () => {
    let closed = false;
    const source = (async function* () {
      try {
        for (;;) {
          await Promise.resolve();
          yield Uint8Array.of(1);
        }
      } finally {
        closed = true;
      }
    })();
    let seen = 0;
    for await (const chunk of untilAborted(source, new AbortController().signal)) {
      seen += chunk.byteLength;
      if (seen === 3) break;
    }
    await new Promise((r) => setTimeout(r, 10));
    expect(closed).toBe(false);
  });

  it("passes a failing source's failure on", async () => {
    const source = (async function* (): AsyncGenerator<Uint8Array> {
      await Promise.resolve();
      yield Uint8Array.of(1);
      throw new Error("the socket broke");
    })();
    const reader = untilAborted(source, new AbortController().signal);
    await reader.next();
    await expect(reader.next()).rejects.toThrow("the socket broke");
  });

  it("doesn't keep the chunks it has handed on (the whole file, for a long upload)", async () => {
    setFlagsFromString("--expose-gc");
    const collect = runInNewContext("gc") as () => void;
    const controller = new AbortController();
    const alive: WeakRef<Uint8Array>[] = [];
    let kept = -1;
    const source = (async function* () {
      for (let i = 0; i < 200; i++) {
        await new Promise((r) => setImmediate(r));
        const chunk = new Uint8Array(256 * 1024);
        alive.push(new WeakRef(chunk));
        yield chunk;
      }
      // Still running: the transfer's signal hasn't settled anything yet.
      await new Promise((r) => setTimeout(r, 50));
      collect();
      await new Promise((r) => setTimeout(r, 10));
      collect();
      kept = alive.filter((ref) => ref.deref() !== undefined).length;
    })();
    let bytes = 0;
    for await (const chunk of untilAborted(source, controller.signal)) bytes += chunk.byteLength;
    expect(bytes).toBe(200 * 256 * 1024);
    // Racing each read against one long-lived promise kept all 200.
    expect(kept).toBeGreaterThanOrEqual(0);
    expect(kept).toBeLessThanOrEqual(5);
  });
});
