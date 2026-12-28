/**
 * Serving stored files safely (M-001, D-089). The only way a handler sends a
 * file's bytes is to return `fileReply(...)`; the server (server.ts) then
 * sends exactly the headers made here, and `FILE_SECURITY_HEADERS` in place
 * of the API's, whatever the handler set with `type()` or `header()`.
 *
 * - **The stored media type is never sent as it is.** A file is shown in
 *   the browser (`inline`) only if its type is one of `INLINE_FILE_TYPES`:
 *   raster images, audio and video a browser plays without running
 *   anything. It is then sent as that bare type, without parameters. Every
 *   other file, HTML, SVG, XML, scripts, PDF, text and unknown types
 *   included, is sent as `application/octet-stream` with
 *   `Content-Disposition: attachment`, so a browser only ever downloads it.
 * - **Every file reply** carries `X-Content-Type-Options: nosniff`, a
 *   Content-Security-Policy that loads nothing and adds `sandbox` (a
 *   document opened from it has an opaque origin, no script, no forms, no
 *   plugins), `Cross-Origin-Resource-Policy: same-origin` (another site
 *   can't embed it), no framing, no Referer and `Cache-Control: private,
 *   no-store`.
 * - **The file name** is never a path: it goes only into
 *   `Content-Disposition` (RFC 6266), as an ASCII fallback and as RFC 8187
 *   `filename*`, with control, format and bidirectional characters, path
 *   separators and quotes taken out.
 * - **The length** is fixed: `size` must match the bytes given, and a
 *   stream that runs long or short is cut off with an error, so a reply can
 *   never send more than its Content-Length says.
 * - **Streams** are opened only when the reply goes out (`sendFileStream`),
 *   so a reply that is never sent (the handler threw later, the request
 *   ended) opens nothing; then sent outside the handler timeout, through
 *   `pipeline`, within a deadline, so a storage error, a wrong length, a
 *   client that goes away or the server closing closes the source. A file
 *   that can't be read before its first byte is the ordinary 500. HEAD
 *   opens nothing.
 *
 * - **Byte ranges** (T-141a, D-356) only where a route asks for them
 *   (`ranges`), and only for audio and video shown inline (`RANGE_TYPES`),
 *   so a recording starts at once and seeks without downloading it all:
 *   exactly one range (`bytes=a-b`, `bytes=a-`, `bytes=-n`) is a 206 with
 *   `Content-Range`; one past the end is a 416; anything else (several
 *   ranges, a malformed header, an `If-Range`, which no validator of ours
 *   can match) is ignored and the whole file sent, as RFC 9110 §14.2
 *   allows. Never a multipart reply.
 *
 * Where files are served from (an origin of their own, apart from the public
 * sites) is T-050's; caching is S-188d's.
 */
import type { ServerResponse } from "node:http";
import { Readable, Transform, pipeline, type TransformCallback } from "node:stream";
import { SlowStreamError } from "./download-limits.js";

/**
 * The only types a file may be shown as in the browser (essences, lower
 * case): formats a browser decodes as media, which can't carry script.
 */
export const INLINE_FILE_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
  "audio/mpeg",
  "audio/ogg",
  "audio/wav",
  "audio/webm",
  "audio/flac",
  "audio/mp4",
  "video/mp4",
  "video/webm",
  "video/ogg",
]);

/**
 * The types a reply may send a byte range of (T-141a, D-356): the audio and
 * video of `INLINE_FILE_TYPES`, and only when shown inline.
 */
export const RANGE_TYPES: ReadonlySet<string> = new Set(
  [...INLINE_FILE_TYPES].filter((type) => type.startsWith("audio/") || type.startsWith("video/")),
);

/**
 * The most bytes one 206 sends (T-141a, review): 4 MiB. A browser asks for
 * the rest of a recording (`bytes=N-`) on every start and seek; a shorter
 * `Content-Range` than asked is allowed (RFC 9110 §14.4) and it asks again
 * for the next piece. So a seek never makes the server read, or one-request
 * mode write to its answer file, the whole rest of a long video, and a
 * paused player holds a download slot only for one piece.
 */
export const MAX_RANGE_REPLY_BYTES = 4 * 1024 * 1024;

/** The longest `Range` header read (T-141a); a longer one is ignored. */
export const MAX_RANGE_HEADER_LENGTH = 100;

/** Bytes `start` to `end` of a file, both counted from 0 and included. */
export interface ByteSlice {
  readonly start: number;
  readonly end: number;
}

/** What a request's `Range` asks of a file of a known size (T-141a). */
export type RangeAsked =
  | { readonly kind: "whole" }
  | { readonly kind: "slice"; readonly slice: ByteSlice }
  | { readonly kind: "unsatisfiable" };

const WHOLE: RangeAsked = Object.freeze({ kind: "whole" });

/**
 * Reads a `Range` header (RFC 9110 §14.1.2) for a file of `size` bytes.
 * Only one byte range is honoured; every other header (several ranges,
 * another unit, a malformed or over-long one, numbers past what a file can
 * be) is `whole`, as is any range when an `If-Range` came with it (no reply
 * of ours carries a validator it could match, §13.1.5) or the file is
 * empty. A range starting at or past the end, or a suffix of zero bytes, is
 * `unsatisfiable`. The end is cut to the file's last byte, and to at most
 * `MAX_RANGE_REPLY_BYTES` from the start.
 */
export function rangeAsked(header: unknown, ifRange: unknown, size: number): RangeAsked {
  if (typeof header !== "string" || header.length > MAX_RANGE_HEADER_LENGTH) return WHOLE;
  if (ifRange !== undefined) return WHOLE;
  if (!Number.isSafeInteger(size) || size <= 0) return WHOLE;
  // `bytes` is case-insensitive (§14.1); optional whitespace only around
  // the whole value. Fifteen digits are past any file's size.
  const match = /^[ \t]*bytes=(\d{0,15})-(\d{0,15})[ \t]*$/i.exec(header);
  if (match === null) return WHOLE;
  const first = match[1] ?? "";
  const last = match[2] ?? "";
  if (first === "") {
    // A suffix: the last n bytes.
    if (last === "") return WHOLE;
    const length = Number(last);
    if (length === 0) return Object.freeze({ kind: "unsatisfiable" });
    const from = Math.max(0, size - length);
    return Object.freeze({
      kind: "slice",
      slice: Object.freeze({
        start: from,
        end: Math.min(size - 1, from + MAX_RANGE_REPLY_BYTES - 1),
      }),
    });
  }
  const start = Number(first);
  if (last !== "" && Number(last) < start) return WHOLE;
  if (start >= size) return Object.freeze({ kind: "unsatisfiable" });
  const end = Math.min(
    last === "" ? size - 1 : Number(last),
    size - 1,
    start + MAX_RANGE_REPLY_BYTES - 1,
  );
  return Object.freeze({ kind: "slice", slice: Object.freeze({ start, end }) });
}

/** What every file reply is sent as when it may not be shown. */
export const DOWNLOAD_TYPE = "application/octet-stream";

/** The policy on every file reply: load nothing, and sandbox the document. */
export const FILE_CSP =
  "default-src 'none'; sandbox; frame-ancestors 'none'; form-action 'none'; base-uri 'none'";

/** Set on every file reply in place of the API's `SECURITY_HEADERS`. */
export const FILE_SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-security-policy": FILE_CSP,
  "cross-origin-resource-policy": "same-origin",
  "cache-control": "private, no-store",
});

/** The longest file name kept in `Content-Disposition`, in characters. */
export const MAX_FILE_NAME_LENGTH = 150;

/** The biggest size a file reply may declare (1 TiB; M-002's caps are far lower). */
export const MAX_FILE_REPLY_SIZE = 2 ** 40;

export interface FileReplyInput {
  /**
   * The bytes, or a function that opens a stream of them (M-003 opens the
   * file from storage). It is called only when the reply goes out, so
   * nothing is opened for a reply that is never sent.
   */
  readonly body: Uint8Array | (() => Readable);
  /** The exact number of bytes. */
  readonly size: number;
  /** The stored (sniffed) media type: only decides inline or download. */
  readonly mediaType: string;
  /** The original file name, as stored metadata. */
  readonly fileName: string;
  /** Asked for; `inline` is given only to `INLINE_FILE_TYPES`. Default `attachment`. */
  readonly disposition?: "inline" | "attachment";
  /**
   * The server's own fixed file, shipped with Oculus and never uploaded
   * (T-109: the Oculus icon): sent inline as its `mediaType` when that is
   * one of `OWN_ASSET_TYPES`. Never set it for anything a person supplied.
   */
  readonly ownAsset?: true;
  /**
   * Called once by the server when the reply is over, however it ended:
   * sent whole, cut off, refused, or never sent at all (the client gone,
   * the handler timed out, the server closing, a HEAD). For what a route
   * holds for the length of a download (its count against a client's cap,
   * T-058a). It must not throw.
   */
  readonly ended?: () => void;
  /**
   * The longest this reply's stream may run, in milliseconds, when that is
   * shorter than the server's download deadline (S-081): a route that keeps
   * a minimum rate gives the time a file of this size can take at it
   * (`StreamCounter.deadlineMs`). A whole number from 1; the server never
   * allows longer than its own deadline.
   */
  readonly deadlineMs?: number;
  /**
   * S-188d: how long the visitor's own browser may keep it,
   * for a public site's images and logo, so paging back and forth or the
   * next page doesn't ask Oculus again. `short`: five minutes (as IIIF's,
   * so a withdrawal reaches every viewer within them); `day`: a day, only
   * for an address whose content can't change (a versioned logo). Always
   * `private`: never a shared cache (a site may be behind a password).
   * Left out: `private, no-store`, as every other file.
   */
  readonly browserCache?: "short" | "day";
  /**
   * S-258: a public card the web server may keep a copy of (the route has
   * checked the site is open to everyone); sets the front's internal
   * `x-oculus-card-copy` header, which never leaves the front.
   */
  readonly webServerCopy?: boolean;
  /**
   * T-141a (D-356): the request's `Range` and `If-Range` headers, for a
   * route that lets a recording be played and sought. Honoured only for a
   * `RANGE_TYPES` file shown inline; every such reply then says
   * `Accept-Ranges: bytes`. A streamed body needs `openSlice`, which opens
   * a stream of just those bytes.
   */
  readonly ranges?: {
    readonly range: string | undefined;
    readonly ifRange: string | undefined;
    readonly openSlice?: (slice: ByteSlice) => Readable;
  };
}

/** `FileReplyInput.browserCache`'s headers (S-188d). */
export const BROWSER_CACHE_CONTROL: Readonly<Record<"short" | "day", string>> = Object.freeze({
  short: "private, max-age=300",
  day: "private, max-age=86400",
});

/** A file reply: made only by `fileReply`, sent only by the server. */
export interface FileReply {
  /** 200; 206 for a byte range, 416 for one past the end (T-141a). */
  readonly status: 200 | 206 | 416;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Uint8Array | (() => Readable);
  /** The route's own tidying up, called once when the reply is over (see `FileReplyInput`). */
  readonly ended?: () => void;
  /** The route's own, shorter deadline for a streamed reply (see `FileReplyInput`). */
  readonly deadlineMs?: number;
  /** The `Cache-Control` the server sends in place of `no-store` (see `FileReplyInput.browserCache`). */
  readonly cacheControl?: string;
}

const made = new WeakSet<object>();

/** Whether `value` is a reply `fileReply` made (a copy or a look-alike isn't). */
export function isFileReply(value: unknown): value is FileReply {
  return typeof value === "object" && value !== null && made.has(value);
}

/** The bare essence of a media type, lower case, or `undefined` if malformed. */
function essenceOf(mediaType: unknown): string | undefined {
  if (typeof mediaType !== "string" || mediaType.length > 255) return undefined;
  const essence = (mediaType.split(";")[0] ?? "").trim().toLowerCase();
  return /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(essence)
    ? essence
    : undefined;
}

/** Whether a file of this stored type may be shown in the browser. */
export function mayShowInline(mediaType: unknown): boolean {
  const essence = essenceOf(mediaType);
  return essence !== undefined && INLINE_FILE_TYPES.has(essence);
}

/**
 * The types a server's own fixed file may be sent as inline (T-109): the
 * icon's formats. An SVG is sent with a sandboxing policy too, so opened on
 * its own it can run nothing.
 */
export const OWN_ASSET_TYPES: ReadonlySet<string> = new Set([
  "image/x-icon",
  "image/svg+xml",
  "image/png",
]);

/**
 * A Windows device name (CON, nul.txt, COM1, CONIN$ …), case-insensitive,
 * with or without an extension: such a name can't be saved as a file on
 * Windows. Used here and by the update unpacker's name check (S-050).
 */
export const WINDOWS_DEVICE_NAME =
  /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/iu;

/**
 * A file name fit for `Content-Disposition`: no control, format (bidi,
 * zero-width) or private-use characters, no path separators or quotes, no
 * leading dots or spaces; at most `MAX_FILE_NAME_LENGTH` characters; `file`
 * if nothing is left.
 */
export function safeFileName(name: unknown): string {
  const text = typeof name === "string" ? name.normalize("NFC") : "";
  let cleaned = text
    .replace(/[\p{Cf}]/gu, "") // format characters (bidi, zero-width, U+FEFF) go first
    .replace(/\s+/gu, " ")
    .replace(/[\p{Cc}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/gu, "")
    .replace(/[/\\"*:<>?|]/g, "_")
    .replace(/^[\s.]+/u, "")
    .replace(/[\s.]+$/u, "");
  // Windows device names (CON, nul.txt, COM1, CONIN$ …) can't be saved as they are.
  if (WINDOWS_DEVICE_NAME.test(cleaned)) {
    cleaned = `_${cleaned}`;
  }
  const chars = Array.from(cleaned);
  if (chars.length > MAX_FILE_NAME_LENGTH) {
    // Keep a short extension (`.tiff`, `.html`) and cut the stem instead.
    const dot = cleaned.lastIndexOf(".");
    const extension = dot > 0 ? Array.from(cleaned.slice(dot)) : [];
    const keep = extension.length > 1 && extension.length <= 16 ? extension : [];
    cleaned =
      chars
        .slice(0, MAX_FILE_NAME_LENGTH - keep.length)
        .join("")
        .replace(/[\s.]+$/u, "") + keep.join("");
  }
  return cleaned === "" ? "file" : cleaned;
}

/** RFC 8187 `value-chars`: attr-char as it is, everything else percent-encoded. */
function extValue(text: string): string {
  return encodeURIComponent(text).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** `attachment` or `inline`, with the name as an ASCII fallback and as `filename*` (RFC 6266 §4.3). */
export function contentDisposition(disposition: "inline" | "attachment", name: unknown): string {
  const safe = safeFileName(name);
  const ascii = safe.replace(/[^A-Za-z0-9 ._()+,=@[\]{}~!#$&^-]/gu, "_");
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${extValue(safe)}`;
}

/** Cuts a stream off with an error if it gives more or fewer than `size` bytes. */
export class ExactLength extends Transform {
  private seen = 0;
  /** Set when the stream gave something wrong: not bytes, too many or too few. */
  wrong = false;
  constructor(private readonly size: number) {
    // Object mode on the writable side, so a chunk that isn't bytes (an
    // object, a string from setEncoding) reaches the check below instead of
    // making Writable throw inside the source's data event.
    super({ writableObjectMode: true });
  }
  private refuse(done: TransformCallback, message: string): void {
    this.wrong = true;
    done(new Error(message));
  }
  override _transform(chunk: unknown, _encoding: BufferEncoding, done: TransformCallback): void {
    if (!(chunk instanceof Uint8Array)) {
      this.refuse(done, "a file stream must give bytes");
      return;
    }
    this.seen += chunk.byteLength;
    if (this.seen > this.size) {
      this.refuse(done, "the file stream is longer than its size");
      return;
    }
    done(null, chunk);
  }
  override _flush(done: TransformCallback): void {
    if (this.seen === this.size) done(null);
    else this.refuse(done, "the file stream is shorter than its size");
  }
}

/**
 * Checks a file to send and returns the reply for a handler to return.
 * Throws (a 500) when the input is malformed: a handler bug, never a
 * client's doing.
 */
export function fileReply(input: FileReplyInput): FileReply {
  const { body, size, mediaType, fileName } = input;
  const asked: unknown = input.disposition ?? "attachment";
  if (asked !== "inline" && asked !== "attachment") {
    throw new Error("a file's disposition is inline or attachment");
  }
  if (!Number.isSafeInteger(size) || size < 0 || size > MAX_FILE_REPLY_SIZE) {
    throw new Error("a file's size must be a whole number of bytes");
  }
  let sent: Uint8Array | (() => Readable);
  if (body instanceof Uint8Array) {
    if (body.byteLength !== size) throw new Error("the file's bytes don't match its size");
    sent = Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  } else if (typeof body === "function") {
    sent = body;
  } else {
    throw new Error("a file's body must be bytes or a function that opens a stream");
  }
  const essence = essenceOf(mediaType);
  const own = input.ownAsset === true && essence !== undefined && OWN_ASSET_TYPES.has(essence);
  const inline = asked === "inline" && (mayShowInline(mediaType) || own);
  // T-141a: a byte range, only of audio or video shown inline.
  const ranges: unknown = input.ranges;
  let status: 200 | 206 | 416 = 200;
  let length = size;
  let rangeHeaders: Record<string, string> = {};
  if (ranges !== undefined) {
    if (typeof ranges !== "object" || ranges === null) {
      throw new Error("a file's ranges are the request's Range and If-Range headers");
    }
    const { range, ifRange, openSlice } = ranges as NonNullable<FileReplyInput["ranges"]>;
    if (openSlice !== undefined && typeof openSlice !== "function") {
      throw new Error("a file's openSlice must be a function");
    }
    if (inline && essence !== undefined && RANGE_TYPES.has(essence)) {
      rangeHeaders = { "accept-ranges": "bytes" };
      const wanted = rangeAsked(range, ifRange, size);
      if (wanted.kind === "unsatisfiable") {
        status = 416;
        length = 0;
        sent = new Uint8Array(0);
        rangeHeaders = { ...rangeHeaders, "content-range": `bytes */${String(size)}` };
      } else if (wanted.kind === "slice") {
        const { start, end } = wanted.slice;
        status = 206;
        length = end - start + 1;
        if (sent instanceof Uint8Array) {
          sent = sent.subarray(start, end + 1);
        } else if (openSlice === undefined) {
          throw new Error("a streamed file sends a range only through openSlice");
        } else {
          const slice = Object.freeze({ start, end });
          sent = () => openSlice(slice);
        }
        rangeHeaders = {
          ...rangeHeaders,
          "content-range": `bytes ${String(start)}-${String(end)}/${String(size)}`,
        };
      }
    }
  }
  const headers = Object.freeze({
    "content-type": inline ? (essence ?? DOWNLOAD_TYPE) : DOWNLOAD_TYPE,
    "content-disposition": contentDisposition(inline ? "inline" : "attachment", fileName),
    "content-length": String(length),
    ...rangeHeaders,
    ...(inline && essence === "image/svg+xml"
      ? { "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" }
      : {}),
    ...(input.webServerCopy === true ? { "x-oculus-card-copy": "1" } : {}),
  });
  const ended: unknown = input.ended;
  if (ended !== undefined && typeof ended !== "function") {
    throw new Error("a file's ended must be a function");
  }
  const deadlineMs: unknown = input.deadlineMs;
  if (
    deadlineMs !== undefined &&
    (!Number.isSafeInteger(deadlineMs) || (deadlineMs as number) < 1)
  ) {
    throw new Error("a file's deadline must be a whole number of milliseconds");
  }
  const cache: unknown = input.browserCache;
  if (cache !== undefined && cache !== "short" && cache !== "day") {
    throw new Error("a file's browser cache is short or day");
  }
  let told = false;
  const reply: FileReply = Object.freeze({
    status,
    headers,
    body: sent,
    ...(cache === undefined ? {} : { cacheControl: BROWSER_CACHE_CONTROL[cache] }),
    ...(deadlineMs === undefined ? {} : { deadlineMs: deadlineMs as number }),
    ...(ended === undefined
      ? {}
      : {
          ended: (): void => {
            if (told) return;
            told = true;
            try {
              (ended as () => void)();
            } catch {
              // A route's tidying up never breaks the reply.
            }
          },
        }),
  });
  made.add(reply);
  return reply;
}

/** The longest WebVTT a reply sends (4 MiB, the database's own limit). */
export const MAX_VTT_REPLY = 4 * 1024 * 1024;

/**
 * A recording's track (T-141c, D-363): WebVTT that core wrote out
 * (`writeWebVtt`: times, known settings and WebVTT's own markup only),
 * never a stored file, sent inline as `text/vtt; charset=utf-8` so a
 * browser's `<track>` loads it, with every file reply's headers (nosniff,
 * the sandboxing CSP, same-origin CORP, no-store). Only text starting with
 * the `WEBVTT` line.
 */
export function vttReply(vtt: string): FileReply {
  if (typeof vtt !== "string" || !vtt.startsWith("WEBVTT\n")) {
    throw new Error("a track reply is WebVTT");
  }
  const bytes = Buffer.from(vtt, "utf8");
  if (bytes.byteLength > MAX_VTT_REPLY) throw new Error("a track reply is too long");
  const headers = Object.freeze({
    "content-type": "text/vtt; charset=utf-8",
    "content-disposition": "inline",
    "content-length": String(bytes.byteLength),
  });
  const reply: FileReply = Object.freeze({ status: 200, headers, body: bytes });
  made.add(reply);
  return reply;
}

/** How IIIF images and information may be cached (S-089b2): the viewer's browser only, five minutes. */
export const IIIF_CACHE_CONTROL = "private, max-age=300";

/**
 * Set on IIIF Image API replies (T-058c3, D-136) in place of
 * `FILE_SECURITY_HEADERS`: the same, except that another site may load
 * them (`Cross-Origin-Resource-Policy: cross-origin`, and CORS for anyone,
 * `Access-Control-Allow-Origin: *`, never with credentials), as the
 * Image API asks of level 1 servers (compliance §4: CORS) so that viewers
 * and manifests on other sites can show published images. Only replies made
 * by `iiifImageReply` (a JPEG Oculus rendered itself) and `iiifInfoReply`
 * (an image information document) get them; a stored file never does.
 */
export const IIIF_SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  ...FILE_SECURITY_HEADERS,
  // A viewer's own cache may keep a tile or an image's information for
  // five minutes (S-089b2: a deep-zoom viewer asks for the same tiles again
  // and again); never a shared cache (a site may be behind a password), and
  // a withdrawal reaches every viewer within those five minutes.
  "cache-control": IIIF_CACHE_CONTROL,
  "cross-origin-resource-policy": "cross-origin",
  "access-control-allow-origin": "*",
  link: '<http://iiif.io/api/image/3/level1.json>;rel="profile"',
});

/** The biggest IIIF reply (16 MiB; a 3,000 × 3,000 JPEG is far smaller). */
export const MAX_IIIF_REPLY = 16 * 2 ** 20;

const iiifMade = new WeakSet<object>();

/** Whether `value` is a reply `iiifImageReply` or `iiifInfoReply` made. */
export function isIiifReply(value: unknown): value is FileReply {
  return typeof value === "object" && value !== null && iiifMade.has(value);
}

/**
 * A rendered IIIF image: JPEG bytes Oculus's own decoder process made
 * (T-058c2), never a stored file. Checked to start with a JPEG's SOI and
 * APP0/DQT marker, sent inline as `image/jpeg`.
 */
export function iiifImageReply(jpeg: Uint8Array): FileReply {
  if (
    !(jpeg instanceof Uint8Array) ||
    jpeg.byteLength < 4 ||
    jpeg.byteLength > MAX_IIIF_REPLY ||
    jpeg[0] !== 0xff ||
    jpeg[1] !== 0xd8 ||
    jpeg[2] !== 0xff
  ) {
    throw new Error("a IIIF image reply is a JPEG");
  }
  const headers = Object.freeze({
    "content-type": "image/jpeg",
    "content-disposition": "inline",
    "content-length": String(jpeg.byteLength),
  });
  const reply: FileReply = Object.freeze({
    status: 200,
    headers,
    body: Buffer.from(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength),
  });
  made.add(reply);
  iiifMade.add(reply);
  return reply;
}

/**
 * An image information document (IIIF Image API §5.1): JSON-LD with the
 * Image API's profile, as `application/ld+json`. Only an object whose
 * `type` is `ImageService3` and `@context` the Image API's.
 */
export function iiifInfoReply(info: Readonly<Record<string, unknown>>): FileReply {
  if (
    typeof info !== "object" ||
    info["@context"] !== "http://iiif.io/api/image/3/context.json" ||
    info.type !== "ImageService3"
  ) {
    throw new Error("a IIIF information reply is an ImageService3 document");
  }
  const bytes = Buffer.from(JSON.stringify(info), "utf8");
  if (bytes.byteLength > MAX_IIIF_REPLY) throw new Error("the IIIF information is too large");
  const headers = Object.freeze({
    "content-type": 'application/ld+json;profile="http://iiif.io/api/image/3/context.json"',
    "content-length": String(bytes.byteLength),
  });
  const reply: FileReply = Object.freeze({ status: 200, headers, body: bytes });
  made.add(reply);
  iiifMade.add(reply);
  return reply;
}

/** The start every OAI-PMH reply has: the XML declaration, then OAI-PMH's root element. */
export const OAI_PMH_PROLOGUE =
  '<?xml version="1.0" encoding="UTF-8"?>\n<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/"';

/** The biggest OAI-PMH reply (16 MiB; a page of records is far smaller). */
export const MAX_OAI_PMH_REPLY = 16 * 2 ** 20;

/**
 * An OAI-PMH 2.0 reply (T-050c, D-105): the protocol requires `text/xml`,
 * which D-058 and S-025 refuse as active content everywhere else. Only
 * the OAI-PMH writer (oai-pmh.ts) calls this, and the document must:
 * start with `OAI_PMH_PROLOGUE` (so its root is OAI-PMH's namespace, never
 * XHTML, SVG or XSLT), hold no other processing instruction (no
 * `<?xml-stylesheet?>`) and no `<!` at all (no DOCTYPE, entity, CDATA or
 * comment), and end with the root's end tag. It goes out as `text/xml;
 * charset=utf-8`, inline, with the file replies' headers (nosniff, the
 * sandboxing CSP that loads nothing, same-origin CORP) like any file reply,
 * and nothing the handler set.
 */
export function oaiPmhReply(xml: string): FileReply {
  if (typeof xml !== "string" || !xml.startsWith(OAI_PMH_PROLOGUE)) {
    throw new Error("an OAI-PMH reply must start with its prologue");
  }
  const rest = xml.slice(OAI_PMH_PROLOGUE.length);
  if (rest.includes("<?") || rest.includes("<!") || !/<\/OAI-PMH>\n?$/.test(rest)) {
    throw new Error("an OAI-PMH reply holds no processing instruction or declaration");
  }
  const bytes = Buffer.from(xml, "utf8");
  if (bytes.byteLength > MAX_OAI_PMH_REPLY) throw new Error("the OAI-PMH reply is too large");
  const headers = Object.freeze({
    "content-type": "text/xml; charset=utf-8",
    "content-length": String(bytes.byteLength),
  });
  const reply: FileReply = Object.freeze({ status: 200, headers, body: bytes });
  made.add(reply);
  return reply;
}

/** The start every XML sitemap has: the XML declaration, then sitemaps.org's root element. */
export const SITEMAP_PROLOGUE =
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';

/** The start of a sitemap index (S-440c): the parts of a sitemap too big for one file. */
export const SITEMAP_INDEX_PROLOGUE =
  '<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';

/** The biggest XML sitemap (sitemaps.org: 50 MB uncompressed). */
export const MAX_SITEMAP_REPLY = 50 * 1000 * 1000;

/**
 * A site's XML sitemap (S-440d, D-564): XML, which D-058 and S-025 refuse
 * as active content everywhere else, so it goes out only through this
 * checked maker, as OAI-PMH's replies do. Only the sitemap writer
 * (public-pages.ts) calls it, and the document must start with
 * `SITEMAP_PROLOGUE`, or `SITEMAP_INDEX_PROLOGUE` for the index of a big
 * site's parts (S-440c; its root is sitemaps.org's namespace, never XHTML,
 * SVG or XSLT), hold no other processing instruction and no `<!` at all,
 * and end with the root's end tag. It goes out as `application/xml;
 * charset=utf-8` with the file replies' headers (nosniff, the sandboxing
 * CSP that loads nothing, same-origin CORP). With `cardCopy`, it carries
 * S-440b's mark that the web server may keep it with the cards (the front
 * takes the mark off).
 */
export function sitemapXmlReply(
  xml: string,
  options: { readonly cardCopy?: boolean } = {},
): FileReply {
  const index = typeof xml === "string" && xml.startsWith(SITEMAP_INDEX_PROLOGUE);
  if (typeof xml !== "string" || (!index && !xml.startsWith(SITEMAP_PROLOGUE))) {
    throw new Error("a sitemap must start with its prologue");
  }
  const rest = xml.slice((index ? SITEMAP_INDEX_PROLOGUE : SITEMAP_PROLOGUE).length);
  const end = index ? /<\/sitemapindex>\n?$/ : /<\/urlset>\n?$/;
  if (rest.includes("<?") || rest.includes("<!") || !end.test(rest)) {
    throw new Error("a sitemap holds no processing instruction or declaration");
  }
  const bytes = Buffer.from(xml, "utf8");
  if (bytes.byteLength > MAX_SITEMAP_REPLY) throw new Error("the sitemap is too large");
  const headers = Object.freeze({
    "content-type": "application/xml; charset=utf-8",
    "content-length": String(bytes.byteLength),
    ...(options.cardCopy === true ? { "x-oculus-card-copy": "1" } : {}),
  });
  const reply: FileReply = Object.freeze({ status: 200, headers, body: bytes });
  made.add(reply);
  return reply;
}

/**
 * Why a streamed file reply stopped: `client` (the client went away) isn't a
 * fault, nor is `session` (its session ended while it ran, S-094b), nor
 * `slow` (the reader fell below the minimum rate: a paused player, S-351).
 */
export type FileStreamEnd =
  "done" | "client" | "session" | "slow" | "storage" | "length" | "deadline" | "closing";

/** Why a stream's error stopped it: its session, the minimum rate, or storage. */
function causeOf(error: unknown): FileStreamEnd {
  if (error instanceof SessionEndedError) return "session";
  if (error instanceof SlowStreamError) return "slow";
  return "storage";
}

/**
 * What a route destroys a download's stream with once the session it was
 * started under has ended (S-060b, S-094b): `sendFileStream` then reports
 * `session`, not a storage fault, and answers `401 unauthenticated` if no
 * byte has been sent yet. Nothing else may pass for it: the check is the
 * class itself, never a message or a name a storage error could carry.
 */
export class SessionEndedError extends Error {
  constructor() {
    super("the session ended");
    this.name = "SessionEndedError";
  }
}

/** The longest a streamed download may run (2 hours); `SERVER_TIMEOUTS.download`. */
export const MAX_DOWNLOAD_MS = 7_200_000;

const ERROR_BODY = '{"error":"internal_error"}';
const SESSION_ENDED_BODY = '{"error":"unauthenticated"}';

/**
 * Sends a streamed file reply on the raw response (server.ts, after
 * `reply.hijack()`), outside the handler timeout:
 *
 * - HEAD: the headers only; nothing is opened.
 * - GET: opens the stream, and waits for its first bytes (or its end) before
 *   writing the headers, so a file that can't be read is the ordinary
 *   `500 {"error":"internal_error"}` with `errorHeaders`, not a dropped
 *   connection (or `401 {"error":"unauthenticated"}` when the stream was
 *   stopped with a `SessionEndedError` first). Then `pipeline(source, ExactLength, response)`: a storage
 *   error, a stream of the wrong length or the client going away destroys
 *   the source and the response together (never more than Content-Length).
 * - The whole download must end within `deadlineMs`, and `stop()` (the
 *   server closing) ends it at once.
 *
 * `ended` is called once with why it stopped.
 */
export function sendFileStream(
  response: ServerResponse,
  method: string,
  headers: Readonly<Record<string, string>>,
  errorHeaders: Readonly<Record<string, string>>,
  file: FileReply,
  deadlineMs: number,
  ended: (why: FileStreamEnd) => void,
): { stop: () => void } {
  const open = file.body;
  if (typeof open !== "function") throw new Error("sendFileStream sends streams only");
  if (method === "HEAD") {
    response.writeHead(file.status, headers);
    response.end();
    ended("done");
    return { stop: () => undefined };
  }
  let source: Readable | undefined;
  let finished = false;
  let started = false;
  /** What went wrong first: the source, the length, or the client. */
  let cause: FileStreamEnd | undefined;
  const finish = (why: FileStreamEnd): void => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    source?.destroy();
    if (why !== "done") response.destroy();
    ended(why);
  };
  const failBeforeStart = (): void => {
    if (finished) return;
    if (started || response.headersSent || response.destroyed) {
      finish(cause ?? "storage");
      return;
    }
    finished = true;
    clearTimeout(timer);
    source?.destroy();
    // The session ended before the first byte: the answer any request of
    // an ended session gets, and no storage fault (S-094b).
    const session = cause === "session";
    const body = session ? SESSION_ENDED_BODY : ERROR_BODY;
    response.writeHead(session ? 401 : 500, {
      ...errorHeaders,
      "content-type": "application/json; charset=utf-8",
      "content-length": String(Buffer.byteLength(body)),
    });
    response.end(body);
    ended(session ? "session" : "storage");
  };
  const timer = setTimeout(() => {
    finish("deadline");
  }, deadlineMs);
  response.once("close", () => {
    if (response.writableFinished) return;
    cause ??= "client";
    // Let pipeline's own callback, which runs next, report first.
    setImmediate(() => {
      finish(cause ?? "client");
    });
  });
  try {
    source = open();
    if (!(source instanceof Readable)) throw new Error("the opener must return a readable stream");
  } catch {
    failBeforeStart();
    return { stop: () => undefined };
  }
  const opened = source;
  const size = Number(file.headers["content-length"]);
  opened.on("error", (error) => {
    // Too slow is the reader's doing only while the response is full
    // (the reader stopped reading); otherwise storage was slow (S-351).
    const why = causeOf(error);
    cause ??= why === "slow" && !(started && response.writableNeedDrain) ? "storage" : why;
    if (!started) failBeforeStart();
  });
  const start = (): void => {
    if (finished || started) return;
    if (opened.errored !== null || (opened.destroyed && !opened.readableEnded)) {
      // Stopped before its `error` event has run: still a session's end.
      if (opened.errored instanceof SessionEndedError) cause ??= "session";
      failBeforeStart();
      return;
    }
    // The client left as the first bytes came (S-1460a): its `close` is told a
    // moment later, and `pipeline` throws at a closed response, which would
    // stop the whole server.
    if (response.destroyed) {
      finish(cause ?? "client");
      return;
    }
    started = true;
    response.writeHead(file.status, headers);
    const exact = new ExactLength(size);
    pipeline(opened, exact, response, (error) => {
      if (!error) {
        finish("done");
        return;
      }
      // A wrong length is reported as such even though destroying the
      // response also looks like the client going away.
      finish(exact.wrong ? "length" : (cause ?? "storage"));
    });
  };
  if (opened.errored !== null) {
    failBeforeStart();
  } else if (opened.readableEnded) {
    // Already at its end: right only for an empty file.
    if (size === 0) start();
    else failBeforeStart();
  } else if (opened.destroyed) {
    failBeforeStart();
  } else {
    opened.once("readable", start);
    // Closed before any data or end: nothing will come.
    opened.once("close", () => {
      if (!started) failBeforeStart();
    });
  }
  return {
    stop: () => {
      finish("closing");
    },
  };
}
