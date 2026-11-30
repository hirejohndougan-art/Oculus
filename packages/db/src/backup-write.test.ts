// Tests for writeAll (S-034c item 12): a full pipe that is destroyed never
// emits 'drain', so a restore whose pg_restore exits exactly at a chunk
// boundary must not wait for it forever.
import { spawn } from "node:child_process";
import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { writeAll } from "./backup.js";

/** A pipe that holds everything written to it and never reads it. */
function stuckPipe(): Writable {
  return new Writable({
    highWaterMark: 4,
    write(_chunk, _encoding, _callback) {
      // Never calls back: the reader stopped reading.
    },
  });
}

describe("writeAll", () => {
  it("resolves at once when the pipe has room", async () => {
    const seen: Buffer[] = [];
    const pipe = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        seen.push(chunk);
        callback();
      },
    });
    await writeAll(pipe, Buffer.from("abc"));
    expect(Buffer.concat(seen).toString()).toBe("abc");
  });

  it("waits for 'drain' and then resolves", async () => {
    let release: (() => void) | undefined;
    const pipe = new Writable({
      highWaterMark: 4,
      write(_chunk, _encoding, callback) {
        release = callback;
      },
    });
    let done = false;
    const writing = writeAll(pipe, Buffer.alloc(16)).then(() => {
      done = true;
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(done).toBe(false);
    release?.();
    await writing;
    expect(done).toBe(true);
    expect(pipe.listenerCount("drain")).toBe(0);
    expect(pipe.listenerCount("close")).toBe(0);
  });

  it("rejects when a full pipe is destroyed without an error (no 'drain' ever comes)", async () => {
    const pipe = stuckPipe();
    const writing = writeAll(pipe, Buffer.alloc(16));
    await new Promise((r) => setTimeout(r, 10));
    pipe.destroy();
    await expect(writing).rejects.toMatchObject({ code: "EPIPE" });
  });

  it("rejects with the pipe's error when it fails while full", async () => {
    const pipe = stuckPipe();
    pipe.on("error", () => undefined);
    const writing = writeAll(pipe, Buffer.alloc(16));
    await new Promise((r) => setTimeout(r, 10));
    pipe.destroy(Object.assign(new Error("broken"), { code: "EPIPE" }));
    await expect(writing).rejects.toThrow("broken");
  });

  it("rejects at once on a pipe that is already destroyed or ended", async () => {
    const destroyed = stuckPipe();
    destroyed.destroy();
    await expect(writeAll(destroyed, Buffer.from("x"))).rejects.toMatchObject({ code: "EPIPE" });
    const ended = new Writable({
      write(_chunk, _encoding, callback) {
        callback();
      },
    });
    ended.end();
    await expect(writeAll(ended, Buffer.from("x"))).rejects.toMatchObject({ code: "EPIPE" });
  });

  it("ends when a real child exits without reading its full stdin", async () => {
    if (process.platform === "win32") return;
    // The tool reads nothing and exits once its stdin pipe is full, the way
    // pg_restore can stop exactly at a chunk boundary.
    const child = spawn("/bin/sh", ["-c", "sleep 0.2"], { stdio: ["pipe", "ignore", "ignore"] });
    child.stdin.on("error", () => undefined);
    child.on("exit", () => {
      child.stdin.destroy();
    });
    const chunk = Buffer.alloc(256 * 1024);
    const feeding = (async () => {
      for (;;) await writeAll(child.stdin, chunk);
    })();
    await expect(feeding).rejects.toBeInstanceOf(Error);
  }, 10_000);
});
