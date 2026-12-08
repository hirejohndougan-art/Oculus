// Serving stored files (M-001, D-089): an active stored type (HTML, SVG,
// XHTML, any XML, scripts, PDF, unknown) is never sent as it is and is only
// ever a download; only plain images, audio and video may be shown; every
// file reply has nosniff, a sandboxing CSP and same-origin CORP, and nothing
// a handler set; names can't break the header or make a path; and a reply
// never sends more or fewer bytes than its Content-Length. Real HTTP via
// inject over the configured server.
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import {
  DOWNLOAD_TYPE,
  FILE_CSP,
  FILE_SECURITY_HEADERS,
  INLINE_FILE_TYPES,
  MAX_FILE_NAME_LENGTH,
  MAX_RANGE_REPLY_BYTES,
  RANGE_TYPES,
  SessionEndedError,
  contentDisposition,
  fileReply,
  isFileReply,
  mayShowInline,
  rangeAsked,
  safeFileName,
  type FileReplyInput,
} from "./file-replies.js";
import { SlowStreamError } from "./download-limits.js";
import { SECURITY_HEADERS } from "./headers.js";
import type { OculusRoute } from "./routes.js";
import { SAME_ORIGIN, testServer } from "./test-server.fixtures.js";

const HTML = Buffer.from("<!doctype html><script>parent.pwned = 1</script>");
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

const ACTIVE = [
  "text/html",
  "TEXT/HTML; charset=utf-8",
  "image/svg+xml",
  "application/xhtml+xml",
  "text/xml",
  "application/xml",
  "application/rss+xml",
  "text/xsl",
  "text/javascript",
  "application/javascript",
  "application/pdf",
  "text/plain",
  "text/css",
  "multipart/x-mixed-replace; boundary=x",
  "message/rfc822",
  "application/x-shockwave-flash",
  "application/octet-stream",
  "",
  "nonsense",
  "image/png\r\nx-evil: 1",
];

let app: FastifyInstance | undefined;
async function stop(): Promise<void> {
  await app?.close();
  app = undefined;
}
afterEach(stop);

async function serve(make: () => FileReplyInput, before?: OculusRoute["handler"]) {
  const route: OculusRoute = {
    method: "GET",
    path: "/stored-file",
    handler: async (request, reply) => {
      await before?.(request, reply);
      return fileReply(make());
    },
  };
  ({ app } = await testServer({}, [route]));
  return app.inject({ method: "GET", url: "/stored-file", headers: SAME_ORIGIN });
}

describe("file replies over HTTP", () => {
  it("never sends an active stored type as it is: a download, as octet-stream", async () => {
    for (const mediaType of ACTIVE) {
      for (const disposition of ["inline", "attachment", undefined] as const) {
        const r = await serve(() => ({
          body: HTML,
          size: HTML.byteLength,
          mediaType,
          fileName: "page.html",
          ...(disposition === undefined ? {} : { disposition }),
        }));
        expect(r.statusCode).toBe(200);
        expect(r.headers["content-type"]).toBe(DOWNLOAD_TYPE);
        expect(String(r.headers["content-disposition"])).toMatch(/^attachment; /);
        expect(r.headers["x-content-type-options"]).toBe("nosniff");
        expect(r.headers["content-security-policy"]).toBe(FILE_CSP);
        expect(r.body).toBe(HTML.toString());
        await stop();
      }
    }
  });

  it("shows only plain media inline, as its bare type", async () => {
    const r = await serve(() => ({
      body: PNG,
      size: PNG.byteLength,
      mediaType: "IMAGE/PNG; name=x",
      fileName: "photo.png",
      disposition: "inline",
    }));
    expect(r.headers["content-type"]).toBe("image/png");
    expect(r.headers["content-disposition"]).toBe(
      `inline; filename="photo.png"; filename*=UTF-8''photo.png`,
    );
    expect(r.rawPayload.equals(PNG)).toBe(true);
  });

  it("sends the file headers in place of the API's, and nothing the handler set", async () => {
    const r = await serve(
      () => ({ body: SVG, size: SVG.byteLength, mediaType: "image/svg+xml", fileName: "a.svg" }),
      (_request, reply) => {
        reply.type("image/png").header("etag", '"x"').status(201);
        reply.setCookie("__Host-oculus_session", "x".repeat(43));
      },
    );
    expect(r.statusCode).toBe(200);
    for (const [name, value] of Object.entries(FILE_SECURITY_HEADERS)) {
      expect(r.headers[name]).toBe(value);
    }
    expect(r.headers["content-type"]).toBe(DOWNLOAD_TYPE);
    expect(r.headers.etag).toBeUndefined();
    expect(r.headers["set-cookie"]).toBeUndefined();
    expect(r.headers["content-length"]).toBe(String(SVG.byteLength));
  });

  it("keeps the API's own headers on every other reply, errors from file routes included", async () => {
    const r = await serve(() => {
      throw new Error("storage is down");
    });
    expect(r.statusCode).toBe(500);
    expect(r.headers["content-security-policy"]).toBe(SECURITY_HEADERS["content-security-policy"]);
    expect(r.headers["content-disposition"]).toBeUndefined();
    const health = await app?.inject({ method: "GET", url: "/health", headers: SAME_ORIGIN });
    expect(health?.headers["content-security-policy"]).toBe(
      SECURITY_HEADERS["content-security-policy"],
    );
  });

  it("answers HEAD with the same headers and no body", async () => {
    await serve(() => ({
      body: PNG,
      size: PNG.byteLength,
      mediaType: "image/png",
      fileName: "p.png",
    }));
    const r = await app?.inject({ method: "HEAD", url: "/stored-file", headers: SAME_ORIGIN });
    expect(r?.statusCode).toBe(200);
    expect(r?.headers["content-type"]).toBe(DOWNLOAD_TYPE);
    expect(r?.headers["content-security-policy"]).toBe(FILE_CSP);
    expect(r?.body).toBe("");
  });

  it("streams a file, and cuts off a stream longer or shorter than its size", async () => {
    const ok = await serve(() => ({
      body: () => Readable.from([PNG.subarray(0, 4), PNG.subarray(4)]),
      size: PNG.byteLength,
      mediaType: "image/png",
      fileName: "p.png",
    }));
    expect(ok.rawPayload.equals(PNG)).toBe(true);
    await stop();
    for (const size of [PNG.byteLength - 1, PNG.byteLength + 5]) {
      let received: number | undefined;
      try {
        const r = await serve(() => ({
          body: () => Readable.from([PNG]),
          size,
          mediaType: "image/png",
          fileName: "p.png",
        }));
        if (r.statusCode === 500) {
          // Stopped before anything was sent: the ordinary error reply.
          expect(JSON.parse(r.body)).toEqual({ error: "internal_error" });
          expect(r.headers["content-disposition"]).toBeUndefined();
          received = undefined;
        } else {
          expect(r.statusCode).toBe(200);
          received = r.rawPayload.byteLength;
        }
      } catch {
        received = undefined; // the connection was cut
      }
      // Either the connection is cut or no more than the claimed bytes arrive.
      if (received !== undefined) {
        expect(received).toBeLessThanOrEqual(Math.min(size, PNG.byteLength));
      }
      await stop();
    }
  });
});

describe("fileReply", () => {
  it("refuses a size that doesn't match, bad sizes and bad bodies", () => {
    const base = { mediaType: "image/png", fileName: "p.png" };
    expect(() => fileReply({ ...base, body: PNG, size: 1 })).toThrow();
    for (const size of [-1, 1.5, Number.NaN, 2 ** 60]) {
      expect(() => fileReply({ ...base, body: PNG, size })).toThrow();
    }
    expect(() => fileReply({ ...base, body: "text" as never, size: 4 })).toThrow();
    expect(() =>
      fileReply({ ...base, body: PNG, size: PNG.byteLength, disposition: "download" as never }),
    ).toThrow();
  });

  it("can't be forged: only its own replies count", () => {
    const real = fileReply({
      body: PNG,
      size: PNG.byteLength,
      mediaType: "image/png",
      fileName: "x",
    });
    expect(isFileReply(real)).toBe(true);
    expect(isFileReply({ ...real })).toBe(false);
    expect(isFileReply({ headers: { "content-type": "text/html" }, body: HTML })).toBe(false);
    expect(Object.isFrozen(real) && Object.isFrozen(real.headers)).toBe(true);
  });

  it("sends a plain object a handler returns that looks like a file as JSON, not as a file", async () => {
    const route: OculusRoute = {
      method: "GET",
      path: "/fake",
      handler: () => ({ headers: { "content-type": "text/html" }, body: "<script>x</script>" }),
    };
    ({ app } = await testServer({}, [route]));
    const r = await app.inject({ method: "GET", url: "/fake", headers: SAME_ORIGIN });
    expect(r.headers["content-type"]).toMatch(/^application\/json/);
  });

  it("shows inline only the listed media types", () => {
    for (const type of INLINE_FILE_TYPES) expect(mayShowInline(type)).toBe(true);
    for (const type of ACTIVE) expect(mayShowInline(type)).toBe(false);
    for (const type of ["image/tiff", "image/bmp", "image/x-icon", "video/quicktime", 5, null]) {
      expect(mayShowInline(type)).toBe(false);
    }
  });
});

describe("byte ranges of recordings (T-141a, D-356)", () => {
  const SIZE = 1000;
  it("reads one range, cuts its end to the file, and ignores everything else", () => {
    const slice = (start: number, end: number) => ({ kind: "slice", slice: { start, end } });
    const whole = { kind: "whole" };
    const unsatisfiable = { kind: "unsatisfiable" };
    const cases: [unknown, unknown, unknown][] = [
      ["bytes=0-0", undefined, slice(0, 0)],
      ["bytes=0-", undefined, slice(0, 999)],
      ["bytes=500-1500", undefined, slice(500, 999)],
      ["bytes=-1", undefined, slice(999, 999)],
      ["bytes=-5000", undefined, slice(0, 999)],
      [" Bytes=1-2 ", undefined, slice(1, 2)],
      ["bytes=1000-", undefined, unsatisfiable],
      ["bytes=1000-2000", undefined, unsatisfiable],
      ["bytes=-0", undefined, unsatisfiable],
      ["bytes=5-4", undefined, whole],
      ["bytes=-", undefined, whole],
      ["bytes=0-1,3-4", undefined, whole],
      ["bytes = 0-1", undefined, whole],
      ["bytes=0 - 1", undefined, whole],
      ["bytes=+1-2", undefined, whole],
      ["bytes=0x10-20", undefined, whole],
      ["bytes=1e3-", undefined, whole],
      ["bytes=0-1;x", undefined, whole],
      ["items=0-1", undefined, whole],
      ["bytes=1234567890123456-", undefined, whole],
      [`bytes=0-1${" ".repeat(200)}`, undefined, whole],
      ["bytes=0-1", '"etag"', whole],
      ["bytes=0-1", "", whole],
      [undefined, undefined, whole],
      [42, undefined, whole],
      [["bytes=0-1"], undefined, whole],
    ];
    for (const [header, ifRange, expected] of cases) {
      expect(rangeAsked(header, ifRange, SIZE), String(header)).toEqual(expected);
    }
    // At most MAX_RANGE_REPLY_BYTES a reply, whatever was asked (review).
    const big = 100 * MAX_RANGE_REPLY_BYTES;
    const cap = MAX_RANGE_REPLY_BYTES;
    expect(rangeAsked("bytes=0-", undefined, big)).toEqual(slice(0, cap - 1));
    expect(rangeAsked("bytes=10-", undefined, big)).toEqual(slice(10, cap + 9));
    expect(rangeAsked(`bytes=5-${String(big)}`, undefined, big)).toEqual(slice(5, cap + 4));
    expect(rangeAsked(`bytes=-${String(big)}`, undefined, big)).toEqual(slice(0, cap - 1));
    expect(rangeAsked("bytes=-10", undefined, big)).toEqual(slice(big - 10, big - 1));
    // An empty file has no byte to range over; a bad size is never ranged.
    expect(rangeAsked("bytes=0-0", undefined, 0)).toEqual(whole);
    expect(rangeAsked("bytes=0-0", undefined, -1)).toEqual(whole);
    expect(rangeAsked("bytes=0-0", undefined, Number.NaN)).toEqual(whole);
  });

  it("ranges only audio and video shown inline", () => {
    expect([...RANGE_TYPES].every((t) => INLINE_FILE_TYPES.has(t))).toBe(true);
    expect([...RANGE_TYPES].every((t) => /^(audio|video)\//.test(t))).toBe(true);
    const bytes = Buffer.alloc(100, 1);
    const ranges = { range: "bytes=0-9", ifRange: undefined };
    for (const [mediaType, disposition] of [
      ["image/png", "inline"],
      ["text/html", "inline"],
      ["audio/mpeg", "attachment"],
      ["video/mp4", undefined],
      ["application/octet-stream", "inline"],
    ] as const) {
      const reply = fileReply({
        body: bytes,
        size: 100,
        mediaType,
        fileName: "f",
        ranges,
        ...(disposition === undefined ? {} : { disposition }),
      });
      expect(reply.status, mediaType).toBe(200);
      expect(reply.headers["content-range"]).toBeUndefined();
      expect(reply.headers["accept-ranges"]).toBeUndefined();
      expect(reply.headers["content-length"]).toBe("100");
    }
    const played = fileReply({
      body: bytes,
      size: 100,
      mediaType: "audio/mpeg",
      fileName: "f",
      disposition: "inline",
      ranges,
    });
    expect(played.status).toBe(206);
    expect(played.headers["content-range"]).toBe("bytes 0-9/100");
    expect(played.headers["content-length"]).toBe("10");
    expect(played.headers["accept-ranges"]).toBe("bytes");
  });

  it("needs openSlice for a streamed range, and never opens the whole file for one", () => {
    const base = {
      size: 100,
      mediaType: "video/webm",
      fileName: "f",
      disposition: "inline" as const,
    };
    expect(() =>
      fileReply({
        ...base,
        body: () => Readable.from([Buffer.alloc(100)]),
        ranges: { range: "bytes=0-9", ifRange: undefined },
      }),
    ).toThrow(/openSlice/);
    expect(() =>
      fileReply({
        ...base,
        body: () => Readable.from([Buffer.alloc(100)]),
        ranges: { range: "bytes=0-9", ifRange: undefined, openSlice: "x" as never },
      }),
    ).toThrow(/openSlice/);
    expect(() =>
      fileReply({ ...base, body: Buffer.alloc(100), ranges: "bytes=0-1" as never }),
    ).toThrow(/ranges/);
    const asked: unknown[] = [];
    let wholeOpened = false;
    const reply = fileReply({
      ...base,
      body: () => {
        wholeOpened = true;
        return Readable.from([Buffer.alloc(100)]);
      },
      ranges: {
        range: "bytes=-10",
        ifRange: undefined,
        openSlice: (slice) => {
          asked.push(slice);
          return Readable.from([Buffer.alloc(10)]);
        },
      },
    });
    expect(reply.status).toBe(206);
    if (typeof reply.body !== "function") throw new Error("not streamed");
    reply.body();
    expect(asked).toEqual([{ start: 90, end: 99 }]);
    expect(wholeOpened).toBe(false);
  });

  it("streams a slice over HTTP and cuts off an opener that gives the wrong length", async () => {
    const DATA = Buffer.from(Array.from({ length: 300 }, (_, i) => i % 256));
    const make = (honest: boolean) => () => ({
      body: () => Readable.from([DATA]),
      size: DATA.length,
      mediaType: "audio/mpeg",
      fileName: "a.mp3",
      disposition: "inline" as const,
      ranges: {
        range: "bytes=100-149",
        ifRange: undefined,
        openSlice: ({ start, end }: { start: number; end: number }) =>
          Readable.from([honest ? DATA.subarray(start, end + 1) : DATA]),
      },
    });
    const ok = await serve(make(true));
    expect(ok.statusCode).toBe(206);
    expect(ok.headers["content-range"]).toBe("bytes 100-149/300");
    expect(ok.headers["content-security-policy"]).toBe(FILE_CSP);
    expect(ok.rawPayload.equals(DATA.subarray(100, 150))).toBe(true);
    await stop();
    let received: number | undefined;
    try {
      const r = await serve(make(false));
      received = r.statusCode === 500 ? undefined : r.rawPayload.byteLength;
    } catch {
      received = undefined;
    }
    if (received !== undefined) expect(received).toBeLessThanOrEqual(50);
  });
});

describe("file names in Content-Disposition", () => {
  it("never makes a path, a broken header or a hidden direction change", () => {
    const names = [
      "../../etc/passwd",
      "..\\..\\boot.ini",
      'a"; filename="evil.html',
      "line\r\nx-evil: 1",
      "nul\u0000byte",
      "rtl\u202Egpj.exe",
      "zero\u200Bwidth",
      "...hidden",
      "trailing. . .",
      "   ",
      "",
    ];
    for (const name of names) {
      const safe = safeFileName(name);
      expect(safe).not.toMatch(/[/\\"\r\n]/);
      for (const hidden of ["\u0000", "\u202E", "\u200B"])
        expect(safe.includes(hidden)).toBe(false);
      expect(safe.startsWith(".")).toBe(false);
      expect(safe).not.toMatch(/[ .]$/);
      const header = contentDisposition("attachment", name);
      expect(header).toMatch(/^[\x20-\x7e]+$/);
      expect(header.split(";")).toHaveLength(3);
    }
    expect(safeFileName("")).toBe("file");
    expect(safeFileName(42)).toBe("file");
  });

  it("keeps non-ASCII names in filename* and an ASCII fallback", () => {
    expect(contentDisposition("attachment", "Señora Muñoz 1909 (1).jpg")).toBe(
      `attachment; filename="Se_ora Mu_oz 1909 (1).jpg"; filename*=UTF-8''Se%C3%B1ora%20Mu%C3%B1oz%201909%20%281%29.jpg`,
    );
  });

  it("keeps the extension of a long name, turns tabs into spaces, and guards device names", () => {
    const long = safeFileName(`${"x".repeat(146)}.html`);
    expect(long.endsWith(".html")).toBe(true);
    expect(Array.from(long)).toHaveLength(MAX_FILE_NAME_LENGTH);
    expect(safeFileName("a\tb")).toBe("a b");
    expect(safeFileName("c\uFEFFd")).toBe("cd");
    expect(Array.from(safeFileName(`con.${"x".repeat(200)}`)).length).toBeLessThanOrEqual(
      MAX_FILE_NAME_LENGTH,
    );
    expect(safeFileName("CONIN$")).toBe("_CONIN$");
    expect(safeFileName("CON")).toBe("_CON");
    expect(safeFileName("nul.txt")).toBe("_nul.txt");
    expect(safeFileName("console.txt")).toBe("console.txt");
    expect(contentDisposition("attachment", "📷.jpg")).toBe(
      `attachment; filename="_.jpg"; filename*=UTF-8''%F0%9F%93%B7.jpg`,
    );
  });

  it("caps long names", () => {
    expect(Array.from(safeFileName("é".repeat(1000)))).toHaveLength(MAX_FILE_NAME_LENGTH);
  });
});

/** A source that counts its reads, can be slow, and can fail. */
class Source extends Readable {
  reads = 0;
  sent = 0;
  constructor(
    private readonly total: number,
    private readonly options: { chunk?: number; delayMs?: number; failAt?: number } = {},
  ) {
    super();
  }
  override _read(): void {
    this.reads++;
    const chunk = this.options.chunk ?? 16_384;
    const next = (): void => {
      if (this.options.failAt !== undefined && this.sent >= this.options.failAt) {
        this.destroy(new Error("storage failed"));
        return;
      }
      if (this.sent >= this.total) {
        this.push(null);
        return;
      }
      const n = Math.min(chunk, this.total - this.sent);
      this.sent += n;
      this.push(Buffer.alloc(n, 0x41));
    };
    if (this.options.delayMs === undefined) next();
    else setTimeout(next, this.options.delayMs);
  }
}

interface Fetched {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  bytes: number;
  complete: boolean;
}

/** One real HTTP request; `abortAfter` bytes, the client hangs up. */
function fetchOver(
  port: number,
  method: string,
  path: string,
  abortAfter?: number,
): Promise<Fetched> {
  return new Promise((resolve) => {
    const req = httpRequest(
      { host: "127.0.0.1", port, method, path, headers: { origin: "http://localhost" } },
      (res) => {
        let bytes = 0;
        const done = (complete: boolean): void => {
          resolve({ status: res.statusCode ?? 0, headers: res.headers, bytes, complete });
        };
        res.on("data", (chunk: Buffer) => {
          bytes += chunk.byteLength;
          if (abortAfter !== undefined && bytes >= abortAfter) {
            req.destroy();
            done(false);
          }
        });
        res.on("end", () => {
          done(res.complete);
        });
        res.on("error", () => {
          done(false);
        });
        res.on("aborted", () => {
          done(false);
        });
      },
    );
    req.on("error", () => {
      resolve({ status: 0, headers: {}, bytes: 0, complete: false });
    });
    req.end();
  });
}

const logLines: string[] = [];

async function listening(
  handler: OculusRoute["handler"],
  timeouts?: { handler?: number; download?: number },
): Promise<number> {
  logLines.length = 0;
  const logger = { stream: { write: (line: string) => void logLines.push(line) } };
  ({ app } = await testServer(timeouts === undefined ? { logger } : { timeouts, logger }, [
    { method: "GET", path: "/stream", handler },
  ]));
  await app.listen({ host: "127.0.0.1", port: 0 });
  return (app.server.address() as AddressInfo).port;
}

const until = async (check: () => boolean, ms = 3000): Promise<void> => {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
};

describe("streamed file replies over real HTTP", () => {
  const uncaught: unknown[] = [];
  const onUncaught = (error: unknown): void => {
    uncaught.push(error);
  };
  afterEach(() => {
    process.removeListener("uncaughtException", onUncaught);
    expect(uncaught).toEqual([]);
    uncaught.length = 0;
  });
  const watch = (): void => {
    process.on("uncaughtException", onUncaught);
  };

  it("answers a file that can't be read with the ordinary 500, and closes it", async () => {
    watch();
    const source = new Source(100_000, { failAt: 0 });
    const port = await listening(async () => {
      const reply = fileReply({
        body: () => source,
        size: 100_000,
        mediaType: "image/png",
        fileName: "p",
      });
      await new Promise((r) => setTimeout(r, 50)); // an audit write, say
      return reply;
    });
    const r = await fetchOver(port, "GET", "/stream");
    expect(r.status).toBe(500);
    expect(r.complete).toBe(true);
    expect(r.headers["content-security-policy"]).toBe(SECURITY_HEADERS["content-security-policy"]);
    expect(r.headers["content-disposition"]).toBeUndefined();
    await until(() => source.destroyed);
    expect(source.destroyed).toBe(true);
    // The connection is still good for the next request.
    expect((await fetchOver(port, "GET", "/health")).status).toBe(200);
  });

  it("answers an opener that throws with the ordinary 500", async () => {
    watch();
    const port = await listening(() =>
      fileReply({
        body: () => {
          throw new Error("ENOENT");
        },
        size: 10,
        mediaType: "image/png",
        fileName: "p",
      }),
    );
    const r = await fetchOver(port, "GET", "/stream");
    expect(r.status).toBe(500);
  });

  it("opens nothing when the handler throws after making a file reply", async () => {
    watch();
    let opened = 0;
    const port = await listening(async () => {
      fileReply({
        body: () => {
          opened++;
          return new Source(10);
        },
        size: 10,
        mediaType: "image/png",
        fileName: "p",
      });
      await new Promise((r) => setTimeout(r, 10));
      throw new Error("the audit write failed");
    });
    for (let i = 0; i < 5; i++) expect((await fetchOver(port, "GET", "/stream")).status).toBe(500);
    expect(opened).toBe(0);
  });

  it("cuts a download off at the download deadline", async () => {
    watch();
    const source = new Source(10_000_000, { chunk: 1024, delayMs: 20 });
    const port = await listening(
      () =>
        fileReply({ body: () => source, size: 10_000_000, mediaType: "image/png", fileName: "p" }),
      { download: 300 },
    );
    const started = Date.now();
    const r = await fetchOver(port, "GET", "/stream");
    expect(r.complete).toBe(false);
    expect(Date.now() - started).toBeLessThan(3000);
    await until(() => source.destroyed);
    expect(source.destroyed).toBe(true);
  });

  // S-081 (5): a route that keeps a minimum rate gives the longest a file
  // of its size can take; the server's own deadline still bounds it.
  it("cuts a download off at the reply's own shorter deadline, never past the server's", async () => {
    watch();
    for (const [deadlineMs, download] of [
      [300, undefined],
      [3_600_000, 300],
    ] as const) {
      const source = new Source(10_000_000, { chunk: 1024, delayMs: 20 });
      let ended = 0;
      const port = await listening(
        () =>
          fileReply({
            body: () => source,
            size: 10_000_000,
            mediaType: "image/png",
            fileName: "p",
            deadlineMs,
            ended: () => ended++,
          }),
        download === undefined ? undefined : { download },
      );
      const started = Date.now();
      const r = await fetchOver(port, "GET", "/stream");
      expect(r.complete).toBe(false);
      expect(Date.now() - started).toBeLessThan(3000);
      await until(() => source.destroyed && ended === 1);
      expect([source.destroyed, ended]).toEqual([true, 1]);
      expect(logLines.some((l) => l.includes("file_stream_deadline"))).toBe(true);
      await stop();
    }
    const base = { body: PNG, size: PNG.byteLength, mediaType: "image/png", fileName: "p.png" };
    for (const deadlineMs of [0, -1, 1.5, Number.NaN, Infinity, "300" as never]) {
      expect(() => fileReply({ ...base, deadlineMs })).toThrow(/deadline/);
    }
    expect(fileReply({ ...base, deadlineMs: 1 }).deadlineMs).toBe(1);
    expect("deadlineMs" in fileReply(base)).toBe(false);
  });

  it("stops downloads in flight when the server closes", async () => {
    watch();
    const source = new Source(10_000_000, { chunk: 1024, delayMs: 20 });
    const port = await listening(() =>
      fileReply({ body: () => source, size: 10_000_000, mediaType: "image/png", fileName: "p" }),
    );
    const fetching = fetchOver(port, "GET", "/stream");
    await until(() => source.sent > 0);
    const started = Date.now();
    await stop();
    expect(Date.now() - started).toBeLessThan(2000);
    expect((await fetching).complete).toBe(false);
    expect(source.destroyed).toBe(true);
  });

  it("sends a slow file whole, past the handler timeout", async () => {
    watch();
    const total = 20 * 4096;
    const port = await listening(
      () =>
        fileReply({
          body: () => new Source(total, { chunk: 4096, delayMs: 50 }),
          size: total,
          mediaType: "video/mp4",
          fileName: "v.mp4",
        }),
      { handler: 300 },
    );
    const started = Date.now();
    const r = await fetchOver(port, "GET", "/stream");
    expect(Date.now() - started).toBeGreaterThan(300);
    expect(r).toMatchObject({ status: 200, bytes: total, complete: true });
    expect(r.headers["content-security-policy"]).toBe(FILE_CSP);
    expect(r.headers["content-type"]).toBe(DOWNLOAD_TYPE);
    expect(r.headers["content-length"]).toBe(String(total));
  });

  it("closes the source when the client goes away", async () => {
    watch();
    const source = new Source(50_000_000, { chunk: 65_536 });
    const port = await listening(() =>
      fileReply({
        body: () => source,
        size: 50_000_000,
        mediaType: "image/png",
        fileName: "big.png",
      }),
    );
    const r = await fetchOver(port, "GET", "/stream", 100_000);
    expect(r.complete).toBe(false);
    await until(() => source.destroyed);
    expect(source.destroyed).toBe(true);
    expect(source.sent).toBeLessThan(50_000_000);
  });

  it("closes the source and sends no more than its size when a stream runs long or short", async () => {
    watch();
    for (const [total, size] of [
      [200_000, 100_000],
      [100_000, 200_000],
    ] as const) {
      const source = new Source(total);
      const port = await listening(() =>
        fileReply({ body: () => source, size, mediaType: "image/png", fileName: "p.png" }),
      );
      const r = await fetchOver(port, "GET", "/stream");
      expect(r.complete).toBe(false);
      expect(r.bytes).toBeLessThanOrEqual(Math.min(total, size));
      await until(() => source.destroyed);
      expect(source.destroyed).toBe(true);
      await stop();
    }
  });

  it("answers HEAD with the headers and reads nothing", async () => {
    watch();
    const source = new Source(131_000_000);
    const port = await listening(() =>
      fileReply({
        body: () => source,
        size: 131_000_000,
        mediaType: "image/png",
        fileName: "p.png",
      }),
    );
    const r = await fetchOver(port, "HEAD", "/stream");
    expect(r.status).toBe(200);
    expect(r.headers["content-length"]).toBe("131000000");
    expect(r.headers["content-security-policy"]).toBe(FILE_CSP);
    expect(source.sent).toBe(0);
    expect(source.reads).toBe(0); // never even opened
  });

  it("opens nothing for a file reply that comes back after the handler timeout", async () => {
    watch();
    let opened = 0;
    const port = await listening(
      async () => {
        await new Promise((r) => setTimeout(r, 400));
        return fileReply({
          body: () => {
            opened++;
            return new Source(100_000);
          },
          size: 100_000,
          mediaType: "image/png",
          fileName: "p",
        });
      },
      { handler: 100 },
    );
    const r = await fetchOver(port, "GET", "/stream");
    expect(r.status).toBe(503);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(opened).toBe(0);
  });

  it("cuts off a stream that gives objects or strings, without crashing", async () => {
    watch();
    for (const make of [
      () => Readable.from([{ a: 1 }]),
      () => Readable.from(["text"], { objectMode: true }),
      () => {
        const r = Readable.from([Buffer.from("abcd")], { objectMode: false });
        r.setEncoding("latin1");
        return r;
      },
    ]) {
      const port = await listening(() =>
        fileReply({ body: make, size: 4, mediaType: "image/png", fileName: "p" }),
      );
      const r = await fetchOver(port, "GET", "/stream");
      expect(r.complete).toBe(false);
      await until(() => logLines.some((l) => l.includes("file_stream_length")));
      expect(logLines.some((l) => l.includes("file_stream_length"))).toBe(true);
      await stop();
    }
  });

  it("logs storage and length failures, and not a client going away", async () => {
    watch();
    const failing = await listening(() =>
      fileReply({
        body: () => new Source(1_000_000, { failAt: 200_000 }),
        size: 1_000_000,
        mediaType: "image/png",
        fileName: "p",
      }),
    );
    expect((await fetchOver(failing, "GET", "/stream")).complete).toBe(false);
    await until(() => logLines.some((l) => l.includes("file_stream_storage")));
    expect(logLines.some((l) => l.includes("file_stream_storage"))).toBe(true);
    await stop();

    const long = await listening(() =>
      fileReply({
        body: () => new Source(200_000),
        size: 100_000,
        mediaType: "image/png",
        fileName: "p",
      }),
    );
    expect((await fetchOver(long, "GET", "/stream")).complete).toBe(false);
    await until(() => logLines.some((l) => l.includes("file_stream_length")));
    expect(logLines.some((l) => l.includes("file_stream_length"))).toBe(true);
    await stop();

    const source = new Source(50_000_000, { chunk: 65_536 });
    const big = await listening(() =>
      fileReply({ body: () => source, size: 50_000_000, mediaType: "image/png", fileName: "p" }),
    );
    await fetchOver(big, "GET", "/stream", 100_000);
    await until(() => source.destroyed);
    await new Promise((r) => setTimeout(r, 100));
    expect(logLines.some((l) => l.includes("file_stream_"))).toBe(false);
  });

  it("answers a download whose session ended before its first byte with a 401, and logs no fault (S-094b)", async () => {
    watch();
    // A source that gives nothing until it is stopped (slow storage).
    const waiting = new Source(100_000, { delayMs: 60_000 });
    const early = await listening(() => {
      setTimeout(() => waiting.destroy(new SessionEndedError()), 100);
      return fileReply({
        body: () => waiting,
        size: 100_000,
        mediaType: "image/png",
        fileName: "p",
      });
    });
    const r = await fetchOver(early, "GET", "/stream");
    expect([r.status, r.complete, r.bytes]).toEqual([401, true, 27]);
    expect(r.headers["content-disposition"]).toBeUndefined();
    expect(r.headers["content-security-policy"]).toBe(SECURITY_HEADERS["content-security-policy"]);
    await until(() => logLines.some((l) => l.includes("file_stream_session")));
    const lines = logLines.filter((l) => l.includes("file_stream_"));
    expect(lines).toHaveLength(1);
    // Its own event, at info (30), not a warning of a storage fault.
    expect(lines[0]).toContain("file_stream_session");
    expect((JSON.parse(lines[0] ?? "{}") as { level?: number }).level).toBe(30);
    expect(logLines.some((l) => l.includes("file_stream_storage"))).toBe(false);
    await stop();

    // Part way through: cut short, and the same event.
    const running = new Source(50_000_000, { chunk: 65_536, delayMs: 5 });
    const late = await listening(() => {
      setTimeout(() => running.destroy(new SessionEndedError()), 200);
      return fileReply({
        body: () => running,
        size: 50_000_000,
        mediaType: "image/png",
        fileName: "p",
      });
    });
    const cut = await fetchOver(late, "GET", "/stream");
    expect([cut.status, cut.complete]).toEqual([200, false]);
    expect(cut.bytes).toBeLessThan(50_000_000);
    await until(() => logLines.some((l) => l.includes("file_stream_session")));
    expect(logLines.filter((l) => l.includes("file_stream_"))).toHaveLength(1);
    expect(logLines.some((l) => l.includes("file_stream_session"))).toBe(true);
    await stop();

    // Only the class counts: a storage error that says the same is a fault.
    const lying = new Source(100_000, { delayMs: 60_000 });
    const named = await listening(() => {
      setTimeout(() => {
        const error = new Error("the session ended");
        error.name = "SessionEndedError";
        lying.destroy(error);
      }, 100);
      return fileReply({ body: () => lying, size: 100_000, mediaType: "image/png", fileName: "p" });
    });
    expect((await fetchOver(named, "GET", "/stream")).status).toBe(500);
    await until(() => logLines.some((l) => l.includes("file_stream_storage")));
    expect(logLines.some((l) => l.includes("file_stream_storage"))).toBe(true);
    expect(logLines.some((l) => l.includes("file_stream_session"))).toBe(false);
  });

  it("logs a reader that stopped reading as slow, not a storage fault; slow storage stays a fault (S-351)", async () => {
    watch();
    // A reader that takes the headers and then stops reading (a paused
    // player): the response fills, and the minimum rate cuts the stream.
    const paused = new Source(50_000_000, { chunk: 65_536 });
    const port = await listening(() => {
      setTimeout(() => paused.destroy(new SlowStreamError()), 1_000);
      return fileReply({
        body: () => paused,
        size: 50_000_000,
        mediaType: "audio/mpeg",
        fileName: "p",
      });
    });
    const stalled = await new Promise<{ end: () => void }>((resolve) => {
      const req = httpRequest({ port, method: "GET", path: "/stream" }, (res) => {
        res.once("data", () => {
          res.pause();
          resolve({ end: () => req.destroy() });
        });
      });
      req.end();
    });
    await until(() => logLines.some((l) => l.includes("file_stream_slow")));
    const lines = logLines.filter((l) => l.includes("file_stream_"));
    expect(lines).toHaveLength(1);
    expect((JSON.parse(lines[0] ?? "{}") as { level?: number }).level).toBe(30);
    stalled.end();
    await stop();

    // Storage that gives too little while the reader keeps reading: a fault.
    const dripping = new Source(50_000_000, { chunk: 1_024, delayMs: 20 });
    const slowStore = await listening(() => {
      setTimeout(() => dripping.destroy(new SlowStreamError()), 300);
      return fileReply({
        body: () => dripping,
        size: 50_000_000,
        mediaType: "audio/mpeg",
        fileName: "p",
      });
    });
    expect((await fetchOver(slowStore, "GET", "/stream")).complete).toBe(false);
    await until(() => logLines.some((l) => l.includes("file_stream_storage")));
    expect(logLines.some((l) => l.includes("file_stream_slow"))).toBe(false);
  });

  it("answers a stream that is already closed, ended or failed with a 500 at once", async () => {
    watch();
    const closed = (): Readable => {
      const r = new Source(10);
      r.destroy();
      return r;
    };
    const ended = (): Readable => {
      const r = Readable.from([]);
      r.resume();
      return r;
    };
    for (const make of [closed, ended]) {
      const port = await listening(() =>
        fileReply({ body: make, size: 10, mediaType: "image/png", fileName: "p" }),
      );
      const started = Date.now();
      const r = await fetchOver(port, "GET", "/stream");
      // At once, and never a whole 200: a 500, or (a stream that ends with no
      // bytes once it is being sent) cut off as too short.
      expect(Date.now() - started).toBeLessThan(2000);
      expect(r.complete && r.status === 200).toBe(false);
      if (make === closed) expect(r.status).toBe(500);
      await stop();
    }
  });

  it("refuses a download that would start while the server is closing", async () => {
    watch();
    let release: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    let opened = 0;
    const port = await listening(async () => {
      await waiting;
      return fileReply({
        body: () => {
          opened++;
          return new Source(10_000_000, { chunk: 1024, delayMs: 20 });
        },
        size: 10_000_000,
        mediaType: "image/png",
        fileName: "p",
      });
    });
    const fetching = fetchOver(port, "GET", "/stream");
    await new Promise((r) => setTimeout(r, 100));
    const closing = stop();
    await new Promise((r) => setTimeout(r, 50));
    release();
    const started = Date.now();
    await closing;
    expect(Date.now() - started).toBeLessThan(2000);
    expect((await fetching).status).toBe(503);
    expect(opened).toBe(0);
  });
});

describe("the server's own fixed files (T-109)", () => {
  const svg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
  );
  it("sends an SVG or icon inline only when it is the server's own, an SVG sandboxed", () => {
    const own = fileReply({
      body: svg,
      size: svg.length,
      mediaType: "image/svg+xml",
      fileName: "oculus-icon.svg",
      disposition: "inline",
      ownAsset: true,
    });
    expect(own.headers["content-type"]).toBe("image/svg+xml");
    expect(own.headers["content-security-policy"]).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    );
    // Without the mark (anything uploaded), an SVG is still only a download.
    const uploaded = fileReply({
      body: svg,
      size: svg.length,
      mediaType: "image/svg+xml",
      fileName: "x.svg",
      disposition: "inline",
    });
    expect(uploaded.headers["content-type"]).toBe("application/octet-stream");
    expect(uploaded.headers["content-disposition"]).toMatch(/^attachment/);
    // The mark never widens past the icon's types.
    const html = fileReply({
      body: svg,
      size: svg.length,
      mediaType: "text/html",
      fileName: "x.html",
      disposition: "inline",
      ownAsset: true,
    });
    expect(html.headers["content-type"]).toBe("application/octet-stream");
  });
});
