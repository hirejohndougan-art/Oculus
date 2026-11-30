// Streamed files counted and kept moving (download-limits.ts, S-035,
// T-058a): a stream counts against its keys from when the reply opens it
// until it closes, however it ends; one that sends less than the minimum in
// a window is cut off and its source closed.
import { PassThrough, Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { StreamCounter } from "./download-limits.js";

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

  it("refuses a rate it can't keep", () => {
    expect(() => new StreamCounter({ minBytes: -1, windowMs: 10 })).toThrow(RangeError);
    expect(() => new StreamCounter({ minBytes: 1, windowMs: 0 })).toThrow(RangeError);
    expect(() => new StreamCounter({ minBytes: 1.5, windowMs: 10 })).toThrow(RangeError);
  });
});
