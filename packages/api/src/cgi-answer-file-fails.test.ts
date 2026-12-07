// S-224's review: when the answer file can't be written part-way (a full
// disk, a quota), the route's side ends at once too: the stored file's
// stream is closed and its download slot given back, not held until the
// download deadline in the always-running app. No database; invented bytes.
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";

vi.mock("./spooled-body.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./spooled-body.js")>();
  return {
    ...real,
    // Reads a megabyte, then fails as a full disk would.
    takeAnswer: async (stream: AsyncIterable<unknown>) => {
      let read = 0;
      for await (const piece of stream) {
        read += (piece as Buffer).byteLength;
        if (read > 1024 * 1024) throw new Error("ENOSPC");
      }
      throw new Error("ENOSPC");
    },
  };
});

const { answerWithServer } = await import("./cgi.js");
const { fileReply } = await import("./file-replies.js");
const { testServer } = await import("./test-server.fixtures.js");

const root = mkdtempSync(join(tmpdir(), "oculus-cgi-full-"));
const dir = join(root, ".oculus-bodies");
let app: FastifyInstance;
let ended = 0;
let sourceClosed = 0;

beforeAll(async () => {
  mkdirSync(dir, { mode: 0o700 });
  chmodSync(dir, 0o700);
  const size = 64 * 1024 * 1024;
  ({ app } = await testServer({}, [
    {
      method: "GET",
      path: "/stream",
      handler: () =>
        fileReply({
          body: () => {
            const source = Readable.from(
              (function* () {
                for (let at = 0; at < size; at += 65536) yield Buffer.alloc(65536, 1);
              })(),
            );
            source.once("close", () => sourceClosed++);
            return source;
          },
          size,
          mediaType: "application/pdf",
          fileName: "deed.pdf",
          ended: () => ended++,
        }),
    },
  ]));
});

afterAll(async () => {
  await app.close();
  rmSync(root, { recursive: true, force: true });
});

describe("an answer file that fails part-way (S-224)", () => {
  it("fails the request and ends the route's stream at once", async () => {
    await expect(
      answerWithServer(
        app,
        undefined,
        { kind: "other" },
        "GET",
        { method: "GET", url: "/stream", headers: { host: "localhost" } },
        undefined,
        dir,
      ),
    ).rejects.toThrow("ENOSPC");
    // The server stays up (as the always-running app's does), yet the
    // stored file's stream and the download slot are let go.
    await vi.waitFor(
      () => {
        expect(sourceClosed).toBe(1);
        expect(ended).toBe(1);
      },
      { timeout: 2000 },
    );
    expect(readdirSync(dir)).toEqual([]);
  });
});
