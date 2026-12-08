// T-141a (D-356): a played recording's byte range in one-request mode
// (shared hosting): the 206 or 416, Content-Range and only the asked bytes
// go back through the front's answer, as over HTTP; the Range header reaches
// the route because the front forwards every HTTP_ header. No database;
// invented bytes.
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { answerWithServer } from "./cgi.js";
import { fileReply } from "./file-replies.js";
import { testServer } from "./test-server.fixtures.js";

const DATA = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7) % 256));
let app: FastifyInstance;

beforeAll(async () => {
  ({ app } = await testServer({}, [
    {
      method: "GET",
      path: "/recording",
      handler: (request) =>
        fileReply({
          body: () => Readable.from([DATA]),
          size: DATA.length,
          mediaType: "audio/mpeg",
          fileName: "interview.mp3",
          disposition: "inline",
          ranges: {
            range: request.headers.range,
            ifRange: request.headers["if-range"],
            openSlice: ({ start, end }) => Readable.from([DATA.subarray(start, end + 1)]),
          },
        }),
    },
  ]));
});

afterAll(async () => {
  await app.close();
});

const ask = (headers: Record<string, string>) =>
  answerWithServer(app, undefined, { kind: "other" }, "GET", {
    method: "GET",
    url: "/recording",
    headers: { host: "localhost", ...headers },
  });

describe("byte ranges in one-request mode (T-141a)", () => {
  it("answers one range with a 206 and just those bytes", async () => {
    const answer = await ask({ range: "bytes=1000-1999" });
    expect(answer.status).toBe(206);
    expect(answer.headers["content-range"]).toBe(`bytes 1000-1999/${String(DATA.length)}`);
    expect(answer.headers["accept-ranges"]).toBe("bytes");
    expect(Buffer.from(answer.body, "base64").equals(DATA.subarray(1000, 2000))).toBe(true);
  });

  it("answers a range past the end with a 416 and no file bytes", async () => {
    const answer = await ask({ range: `bytes=${String(DATA.length)}-` });
    expect(answer.status).toBe(416);
    expect(answer.headers["content-range"]).toBe(`bytes */${String(DATA.length)}`);
    expect(answer.body).toBe("");
  });

  it("sends the whole recording without a range, or with several", async () => {
    for (const headers of [{}, { range: "bytes=0-1,4-5" }]) {
      const answer = await ask(headers);
      expect(answer.status).toBe(200);
      expect(Buffer.from(answer.body, "base64").equals(DATA)).toBe(true);
    }
  });
});
