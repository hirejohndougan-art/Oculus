// S-081 (2): the server calls a file reply's `ended` on every path it
// has; this guards the step between the handler returning and the stream
// being handed over. Nothing there is known to throw, so the test makes
// `sendFileStream` throw: the route's `ended` must still be called (what it
// holds, a client's download count, must not outlive the request), and the
// connection, already taken over for the stream, is closed.
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { fileReply } from "./file-replies.js";
import { testServer } from "./test-server.fixtures.js";

const failing = vi.hoisted(() => ({ on: false, bytes: false }));
vi.mock("./file-replies.js", async (original) => {
  const actual = await original<typeof import("./file-replies.js")>();
  return {
    ...actual,
    // Asked of every reply whose bytes are in hand, before anything is sent.
    isIiifReply: (value: unknown) => {
      if (failing.bytes) throw new Error("an invented failure before the bytes are sent");
      return actual.isIiifReply(value);
    },
    sendFileStream: (...args: Parameters<typeof actual.sendFileStream>) => {
      if (failing.on) throw new Error("an invented failure before the stream is handed over");
      return actual.sendFileStream(...args);
    },
  };
});

let app: FastifyInstance | undefined;
afterEach(async () => {
  failing.on = false;
  failing.bytes = false;
  await app?.close();
  app = undefined;
});

/** The status, or `"closed"` when the connection ends without a reply. */
function statusOf(port: number): Promise<number | "closed"> {
  return new Promise((resolve) => {
    const req = httpRequest(
      { host: "127.0.0.1", port, path: "/stream", headers: { host: "localhost" }, agent: false },
      (res) => {
        res.resume();
        res.on("end", () => {
          resolve(res.statusCode ?? 0);
        });
        res.on("error", () => {
          resolve("closed");
        });
      },
    );
    req.on("error", () => {
      resolve("closed");
    });
    req.end();
  });
}

describe("a failure between the handler and the stream", () => {
  it("still calls the route's ended, once, and closes the connection", async () => {
    const logLines: string[] = [];
    let ended = 0;
    let opened = 0;
    ({ app } = await testServer(
      { logger: { stream: { write: (line: string) => void logLines.push(line) } } },
      [
        {
          method: "GET",
          path: "/stream",
          handler: () =>
            fileReply({
              body: () => {
                opened++;
                return Readable.from([Buffer.from("0123456789")]);
              },
              size: 10,
              mediaType: "image/png",
              fileName: "p",
              ended: () => ended++,
            }),
        },
      ],
    ));
    await app.listen({ host: "127.0.0.1", port: 0 });
    const port = (app.server.address() as AddressInfo).port;
    failing.on = true;
    expect(await statusOf(port)).toBe("closed");
    expect([ended, opened]).toEqual([1, 0]);
    expect(logLines.some((l) => l.includes("file_reply_failed"))).toBe(true);
    // Nothing of the invented failure's text is logged.
    expect(logLines.some((l) => l.includes("invented failure"))).toBe(false);
    // The server carries on: the next download is whole, and ends once too.
    failing.on = false;
    expect(await statusOf(port)).toBe(200);
    expect([ended, opened]).toEqual([2, 1]);
  });

  // S-101a (3): and before the reply is taken over, the ordinary 500.
  it("answers the ordinary 500 and still calls ended when sending bytes in hand fails", async () => {
    const logLines: string[] = [];
    let ended = 0;
    ({ app } = await testServer(
      { logger: { stream: { write: (line: string) => void logLines.push(line) } } },
      [
        {
          method: "GET",
          path: "/stream",
          handler: () =>
            fileReply({
              body: Buffer.from("0123456789"),
              size: 10,
              mediaType: "image/png",
              fileName: "p",
              ended: () => ended++,
            }),
        },
      ],
    ));
    failing.bytes = true;
    const refused = await app.inject({
      method: "GET",
      url: "/stream",
      headers: { host: "localhost" },
    });
    expect([refused.statusCode, refused.json()]).toEqual([500, { error: "internal_error" }]);
    expect(ended).toBe(1);
    // Logged as any handler's 500 is: the server's own summary of the failure.
    expect(logLines.some((l) => l.includes('"statusCode":500') || l.includes("500"))).toBe(true);
    failing.bytes = false;
    const whole = await app.inject({
      method: "GET",
      url: "/stream",
      headers: { host: "localhost" },
    });
    expect([whole.statusCode, whole.body]).toEqual([200, "0123456789"]);
    expect(ended).toBe(2);
  });
});
