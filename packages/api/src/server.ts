/**
 * The Oculus HTTP server: Fastify 5 with the rules of D-051 and D-058 on top.
 *
 * `buildServer` returns a ready Fastify instance (call `listen` to serve, or
 * `inject` in tests). Its only route of its own is `GET /health`; the
 * application's routes come in `options.routes` as plain `OculusRoute`s
 * (routes.ts). Application code never gets the Fastify instance, request or
 * reply, only a frozen request view and a narrow reply, so it can't add
 * parsers, hooks or error handlers, raise limits, hijack replies, reach the
 * raw socket or server, or write cookies around the writer; handlers return
 * plain data or text only. Every route Fastify adds is checked again in
 * onRoute, and the instance is ready (closed to changes) on return.
 *
 * The rules, each with an attack test in this package:
 * 1. Bodies (body.ts): only Oculus's parsers: exact `application/json`, and
 *    `application/x-www-form-urlencoded` on form routes; 415 for any other
 *    type, a body without a type, and compressed bodies; prototype keys,
 *    repeated JSON keys and form fields, nesting deeper than 64, non-finite
 *    numbers, a byte order mark, bad UTF-8 and bad percent-encoding refused.
 * 2. Limits (body.ts, routes.ts): counted in bytes, chunked bodies included:
 *    1 MiB by default, 8 KiB on credentials routes (sign-in, two-step, site
 *    password); routes can't choose their own. The one exception is an
 *    upload route (M-002, D-086): `upload: { maxBytes }`, only body.ts
 *    `UPLOAD_TYPES` (which no other route takes), the body never parsed or
 *    buffered but streamed to the handler as `request.upload` and refused
 *    with 413 once it passes `maxBytes`; an upload not read to its end gets
 *    `Connection: close`.
 * 3. Paths (paths.ts): encoded slashes, backslashes, dots and unreserved
 *    characters, `.`/`..` segments, NUL and other control characters, double
 *    encoding and `//` refused with 400 in the first onRequest hook, before
 *    any handler. Unknown paths get 404 (an empty `:param` counts as
 *    unknown) and known paths with the wrong method 405 (with `Allow`); the
 *    router is case-sensitive and normalizes nothing.
 * 4. Cookies (cookies.ts): no cookie plugin; only Oculus's own names are
 *    read, an Oculus name sent twice is refused, and every `Set-Cookie` must
 *    be one the writer issued (`__Host-`, Secure, HttpOnly, SameSite Lax or
 *    Strict, Path=/, nothing else) or it is removed and the reply is a 500.
 * 5. Changes (origin.ts): every method other than GET and HEAD needs an
 *    `Origin` listed in `OCULUS_ORIGINS` and naming the request's host, or
 *    `Sec-Fetch-Site: same-origin`; else 403.
 * 6. Proxies (proxy.ts): `trustProxy` is off unless `OCULUS_TRUSTED_PROXY`
 *    names the proxy's addresses, in ranges no wider than D-058 allows.
 * 7. Timeouts: explicit and shorter than Node's and Fastify's defaults
 *    (`SERVER_TIMEOUTS`); options can only shorten them. Upload routes get
 *    their own (`UPLOAD_TIMEOUTS`, D-086: 60 s without a byte, 30 minutes
 *    in all); on a server with one, Node's per-server request limit is the
 *    upload's and every other request keeps its own from a timer here.
 *    After the handler timeout the request view's `signal` fires and the
 *    reply stops working.
 * 8. Errors (errors.ts): `{ "error": "<code>" }` only, never a message or a
 *    stack trace, including requests Node itself can't parse; 5xx details go
 *    to the server log as a fixed-shape record of plain strings. Whatever a
 *    handler throws is replaced by a fresh Refusal before Fastify sees it,
 *    and the error handler can't throw (it falls back to a fixed 500), so
 *    Fastify's default error handler never runs. Every header and cookie the
 *    handler set is dropped from an error reply. The request logger records
 *    the method and path only.
 * 9. Headers (headers.ts): handlers write only the allowlisted headers
 *    (Content-Language, ETag, Last-Modified, Vary, a same-origin Location,
 *    Retry-After, and the Content-Type through `type()`, never `text/html`:
 *    the public home page is the server's own, rule 13, D-109, and pages go out
 *    only as page replies, rule 14), and every reply,
 *    the router's own errors included, carries nosniff, no-referrer, a CSP
 *    that loads nothing and `Cache-Control: no-store`.
 *
 * 10. The built admin (admin-files.ts, T-045, D-081), when `options.admin`
 *    is given: `GET`/`HEAD` on the admin's own origin only, answered from
 *    files read into memory at startup, with the admin's own CSP
 *    (`ADMIN_SECURITY_HEADERS`; a page's also names the map tile
 *    provider's origin for images, D-640) in place of the API's; every other reply
 *    keeps `SECURITY_HEADERS`. When the admin's origin is https, the
 *    replies on it that pass through onSend (all but hijacked file streams
 *    and sendDirect's) also carry `Strict-Transport-Security` (`ADMIN_HSTS`,
 *    S-060a).
 * 12. Hosts (T-050a, D-090), when `options.admin` is given: every `/api`
 *    path is answered only on the admin's own origin; on any other host (a
 *    public site's, an unlisted one) it is `404 not_found`, the reply an
 *    unknown path gets, before any route or cookie is looked at. So a public
 *    site's pages can't reach the staff API through their own host, and the
 *    session cookie (host-only, `__Host-`) is never asked for there.
 *
 * 11. Files (file-replies.ts, M-001, D-089): a handler sends a stored file's
 *    bytes only by returning `fileReply(...)`, which decides the Content-Type
 *    (never an active stored type), the Content-Disposition and the length;
 *    its reply gets `FILE_SECURITY_HEADERS` (nosniff, a sandboxing CSP,
 *    same-origin CORP) and nothing the handler set, cookies included.
 *    OAI-PMH's `text/xml` (T-050c, D-105) goes out the same way, only
 *    through `oaiPmhReply`, which checks the document is an OAI-PMH root. A
 *    streamed file is sent on the hijacked response, outside the handler
 *    timeout but within `timeouts.download`, and closing the server stops it.
 *
 * 13. The public home (public-home.ts, T-070, D-109), when
 *    `options.publicHomes` is given: `GET`/`HEAD` of `/` on a listed public
 *    origin only (never the admin's host) answers that site's fixed page,
 *    made at startup, with `PUBLIC_HOME_SECURITY_HEADERS`. Handlers still
 *    can't send HTML by `type()` or a string (rule 9).
 *
 * 14. Server-built pages (pages.ts, T-080a, D-147): a handler may return a
 *    `pageReply` (made only from `html` markup, every value escaped), and
 *    `options.notFoundPage` may give one for a GET or HEAD no route answers
 *    on a public host. Either goes out with exactly `PAGE_SECURITY_HEADERS`
 *    (a policy that runs no script), whatever the handler set; a failure
 *    after one was chosen is the usual JSON error with the API's headers.
 *
 * Adding another Fastify plugin, parser or error handler is its own decision
 * (D-051).
 */
import type { Socket } from "node:net";
import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
  type FastifyServerOptions,
} from "fastify";
import {
  CREDENTIALS_BODY_LIMIT,
  DEFAULT_BODY_LIMIT,
  bodyHeaderProblem,
  registerBodyParsers,
  UPLOAD_TYPES,
  uploadStreams,
  multipartBoundary,
  isExactMediaType,
  FORM_TYPE,
} from "./body.js";
import {
  ADMIN_SECURITY_HEADERS,
  adminFileFor,
  adminPageHeaders,
  type AdminFile,
  type AdminFiles,
} from "./admin-files.js";
import {
  OCULUS_COOKIES,
  cookieHeaderProblem,
  readOculusCookie,
  replyCookieProblem,
} from "./cookies.js";
import { enterVisitorRequest, type VisitorLanguageRequest } from "./public-words.js";
import {
  Refusal,
  errorReply,
  rebuildThrown,
  summarizeThrown,
  type ThrownSummary,
} from "./errors.js";
import {
  FILE_SECURITY_HEADERS,
  MAX_DOWNLOAD_MS,
  isFileReply,
  isIiifReply,
  IIIF_SECURITY_HEADERS,
  sendFileStream,
  type FileReply,
} from "./file-replies.js";
import { loadArtifactIconDrawings } from "@oculus/core";
import { SECURITY_HEADERS } from "./headers.js";
import { PUBLIC_HOME_SECURITY_HEADERS, publicHomePages, type PublicHome } from "./public-home.js";
import {
  isPageReply,
  wantsPage,
  isScriptAsset,
  pageBodyWith,
  pageSecurityHeaders,
  SCRIPT_SECURITY_HEADERS,
  type PageReply,
  type ScriptAsset,
} from "./pages.js";
import { failsOriginCheck, originsFromEnv } from "./origin.js";
import {
  RouteTable,
  SHARED_REPORT_PREFIX,
  loggedPath,
  previewCss,
  previewSecret,
  pathOf,
  routesFor,
  pathProblem,
  touchCss,
  touchRootOf,
  underPreview,
  underTouch,
} from "./paths.js";
import { trustedProxyFromEnv } from "./proxy.js";
import { untilAborted } from "./abortable.js";
import { PAGE_COPY_HEADER } from "./static-cache.js";
import type { UsageRequest } from "./usage-counter.js";
import {
  checkRoute,
  oculusReply,
  oculusRequest,
  resultBody,
  routeConfig,
  routeOptionsProblem,
  MAX_UPLOAD_BYTES,
  type OculusRoute,
  type OculusUpload,
} from "./routes.js";

/** Milliseconds. Node's defaults: no socket timeout, 300 s request, 60 s headers. */
export interface ServerTimeouts {
  /** Idle socket. */
  readonly connection: number;
  /** The whole request, headers and body, must arrive within this. */
  readonly request: number;
  /** The headers must arrive within this (slow-header attacks). */
  readonly headers: number;
  /** Idle keep-alive connection between requests (Fastify's default is 72 s). */
  readonly keepAlive: number;
  /** A handler that runs longer is answered with 503. */
  readonly handler: number;
  /** A streamed file download (file-replies.ts) is cut off after this. */
  readonly download: number;
}

/**
 * Upload routes only (M-002, D-086), milliseconds: `idle`, the longest a
 * request may go without a byte arriving or leaving (the socket's timeout
 * while it runs); `request`, the whole upload, body and handler. Every
 * other request keeps `SERVER_TIMEOUTS`.
 */
export interface UploadTimeouts {
  readonly idle: number;
  readonly request: number;
}

export const UPLOAD_TIMEOUTS: UploadTimeouts = { idle: 60_000, request: 30 * 60_000 };

export const SERVER_TIMEOUTS: ServerTimeouts = {
  connection: 30_000,
  request: 30_000,
  headers: 10_000,
  keepAlive: 5_000,
  handler: 30_000,
  download: MAX_DOWNLOAD_MS,
};

/** How often Node checks the request and headers timeouts (its default is 30 s). */
const TIMEOUT_CHECK_INTERVAL = 1_000;
const MAX_PARAM_LENGTH = 100;

export interface ServerOptions {
  /** Where `OCULUS_ORIGINS` and `OCULUS_TRUSTED_PROXY` are read; defaults to `process.env`. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /**
   * Log requests (method and path only) and server errors, to standard output
   * or to the given stream. Off by default.
   */
  readonly logger?: boolean | { readonly stream: { write(line: string): void } };
  /** Shorter timeouts, for tests; a longer value is refused. */
  readonly timeouts?: Partial<ServerTimeouts>;
  /** Shorter upload timeouts (`UPLOAD_TIMEOUTS`), for tests; a longer value is refused. */
  readonly uploadTimeouts?: Partial<UploadTimeouts>;
  /** The application's routes (routes.ts); nothing else can add one. */
  readonly routes?: readonly OculusRoute[];
  /**
   * The one address this server will be asked for (S-1423), as one-request
   * mode builds a server for each request: only the routes that could answer
   * it are given to the router, which takes a tenth of a second of processor
   * time to learn all of them. Every answer is as with all of them.
   */
  readonly onlyFor?: string;
  /**
   * The built admin (admin-files.ts): served on `origin` only, which must be
   * one of `OCULUS_ORIGINS`. `imageOrigin` is asked for each time a page
   * (never another file) is sent: the one other origin it may load images
   * from (the map tile provider's, S-493b, D-640), or undefined for none.
   */
  readonly admin?: {
    readonly origin: string;
    readonly files: AdminFiles;
    readonly imageOrigin?: () => Promise<string | undefined>;
  };
  /**
   * The public hosts' home pages until Phase 4 (public-home.ts, D-109): each
   * origin must be one of `OCULUS_ORIGINS` and not on the admin's host.
   */
  readonly publicHomes?: readonly PublicHome[];
  /** Called once when the server closes, after requests have ended (background work, S-038). */
  readonly onClose?: () => Promise<void>;
  /**
   * Told of every request that failed with a 5xx (T-107d, D-212): the
   * route's pattern (never the path asked for), the reply's code, and the
   * error's class name and stack, for the problem recorder, which keeps
   * only code locations. Its own failure changes nothing.
   */
  readonly onFailure?: (failure: {
    readonly route: string;
    readonly code: string;
    readonly name?: string;
    readonly stack: string;
  }) => void;
  /**
   * A public host's page-not-found page (T-080a, D-147): asked for every
   * GET or HEAD no route answers; `undefined` keeps the JSON 404.
   */
  readonly notFoundPage?: (request: {
    readonly protocol: string;
    readonly host: string;
    readonly accept: string | undefined;
    readonly ip: string;
    /** The request's path and query (T-084d3: a site's own page may be there). */
    readonly url?: string;
    /** The Cookie header, for a page that depends on a cookie (T-088g2: closed popups); read only through cookies.ts. */
    readonly cookie?: string;
    /** What tells a person's browser from a program, for counting a page (S-626): never kept. */
    readonly visit?: UsageRequest;
  }) => Promise<PageReply | undefined>;
  /**
   * A page's body as sent (T-087a, D-166: the edit bar on a public host);
   * without it, `pageBodyWith(page)`: the page with no bar. A promise only
   * where a staff session has to be looked up (S-998, D-981).
   */
  readonly pageBody?: (
    request: {
      readonly protocol: string;
      readonly host: string;
      readonly cookie: unknown;
      /** The path and query asked for (T-203: the page as counted). */
      readonly url?: string;
    },
    page: PageReply,
  ) => string | Promise<string>;
  /**
   * What the front is told when a page may be saved for the next visitors
   * (S-1004, `PAGE_COPY_HEADER`), or undefined; `routed` when a route
   * answered, not one of the site's own pages.
   */
  readonly pageCopy?: (
    request: {
      readonly protocol: string;
      readonly host: string;
      readonly url: string;
      readonly cookie: unknown;
      readonly routed: boolean;
    },
    page: PageReply,
  ) => Promise<string | undefined>;
  /**
   * A public host's gate (T-080f3, D-152): asked before every route and the
   * page-not-found page, for every request this server takes. An answer
   * (a page, or JSON with its status) is sent instead of whatever the path
   * would have answered; `undefined` lets the request through. A gate that
   * throws answers `503 unavailable`: a fault never opens a closed site.
   */
  readonly publicGate?: (request: PublicGateRequest) => Promise<PublicGateAnswer | undefined>;
}

/** What a public host's gate sees of a request. */
export interface PublicGateRequest {
  readonly method: string;
  readonly path: string;
  readonly protocol: string;
  readonly host: string;
  readonly accept: string | undefined;
  readonly ip: string;
  /** The raw Cookie header, read only through cookies.ts's `readOculusCookie`. */
  readonly cookie: string | undefined;
}

/** A gate's answer: a page (pages.ts) or a JSON body with its status. */
export type PublicGateAnswer =
  | { readonly page: PageReply }
  | { readonly status: 403 | 429 | 503; readonly json: { readonly error: string } };

function chooseTimeouts(overrides: Partial<ServerTimeouts> = {}): ServerTimeouts {
  const result = { ...SERVER_TIMEOUTS };
  for (const key of Object.keys(SERVER_TIMEOUTS) as (keyof ServerTimeouts)[]) {
    const value = overrides[key];
    if (value === undefined) continue;
    if (!Number.isInteger(value) || value <= 0 || value > SERVER_TIMEOUTS[key]) {
      throw new Error(
        `timeouts.${key} must be a whole number from 1 to ${String(SERVER_TIMEOUTS[key])}`,
      );
    }
    result[key] = value;
  }
  // Node requires the headers timeout to be no longer than the request timeout.
  return { ...result, headers: Math.min(result.headers, result.request) };
}

function chooseUploadTimeouts(overrides: Partial<UploadTimeouts> = {}): UploadTimeouts {
  const result = { ...UPLOAD_TIMEOUTS };
  for (const key of ["idle", "request"] as const) {
    const value = overrides[key];
    if (value === undefined) continue;
    if (!Number.isInteger(value) || value <= 0 || value > UPLOAD_TIMEOUTS[key]) {
      throw new Error(
        `uploadTimeouts.${key} must be a whole number from 1 to ${String(UPLOAD_TIMEOUTS[key])}`,
      );
    }
    result[key] = value;
  }
  return result;
}

/** The first rule an incoming request breaks, checked before routing's handler. */
function requestRefusal(
  request: FastifyRequest,
  origins: ReadonlySet<string>,
): Refusal | undefined {
  if (pathProblem(request.raw.url) !== undefined) return new Refusal(400, "bad_path");
  // The router lets `/items/` reach `/items/:id` with an empty id; treat it as unknown.
  const params = (request.params ?? {}) as Record<string, unknown>;
  for (const [name, value] of Object.entries(params)) {
    if (name !== "*" && value === "") return new Refusal(404, "not_found");
  }
  const refusal = bodyHeaderProblem(request) ?? cookieHeaderProblem(request.headers.cookie);
  if (refusal !== undefined) return refusal;
  if (failsOriginCheck(request, origins)) return new Refusal(403, "cross_origin");
  if (isUploadRoute(request) && uploadTypeProblem(request)) {
    return new Refusal(415, "unsupported_media_type");
  }
  return undefined;
}

function isUploadRoute(request: FastifyRequest): boolean {
  return request.routeOptions.config.oculus?.upload === true;
}

/**
 * On an upload route: a body whose type isn't one of `UPLOAD_TYPES`, bare
 * (or a body with no type). Refused in onRequest, before a byte of it is
 * read and under the usual time limits (review B2); the parsers check again.
 */
function uploadTypeProblem(request: FastifyRequest): boolean {
  const headers = request.headers;
  const hasBody =
    headers["transfer-encoding"] !== undefined ||
    (headers["content-length"] !== undefined && headers["content-length"] !== "0");
  if (!hasBody) return false;
  const type = headers["content-type"];
  // A form with files (T-196c2b): its form posts, or multipart with one boundary.
  if (request.routeOptions.config.oculus?.formFiles === true) {
    return (
      type === undefined ||
      (multipartBoundary(type) === undefined && !isExactMediaType(type, FORM_TYPE))
    );
  }
  return type === undefined || !UPLOAD_TYPES.includes(type.toLowerCase());
}

const CLIENT_ERRORS: Readonly<Record<string, readonly [number, string, string]>> = {
  HPE_HEADER_OVERFLOW: [431, "headers_too_large", "Request Header Fields Too Large"],
  ERR_HTTP_REQUEST_TIMEOUT: [408, "request_timeout", "Request Timeout"],
};

/** Requests Node can't parse: the same `{ "error": code }` shape, then close. */
function clientError(error: { code?: string }, socket: Socket): void {
  if (error.code === "ECONNRESET" || !socket.writable) {
    socket.destroy();
    return;
  }
  const [status, code, reason] = CLIENT_ERRORS[error.code ?? ""] ?? [
    400,
    "bad_request",
    "Bad Request",
  ];
  const body = JSON.stringify({ error: code });
  socket.end(
    `HTTP/1.1 ${String(status)} ${reason}\r\n` +
      "Content-Type: application/json; charset=utf-8\r\n" +
      `Content-Length: ${String(Buffer.byteLength(body))}\r\n` +
      Object.entries(SECURITY_HEADERS)
        .map(([name, value]) => `${name}: ${value}\r\n`)
        .join("") +
      "Connection: close\r\n\r\n" +
      body,
  );
}

/**
 * What the log gets for a 500 a handler caused: a summary of plain strings,
 * never the value. Keyed by the request (not the Refusal), so two requests
 * can never share an entry.
 */
const failures = new WeakMap<FastifyRequest, ThrownSummary>();

/**
 * Logs a failure the client can no longer be told about (the handler timed
 * out and its 503 is sent, or the client has gone): the same fixed-shape
 * record of plain strings, with the method and path only. Never throws.
 */
function logLateFailure(request: FastifyRequest, fresh: Refusal, thrown: unknown): void {
  try {
    request.log.error(
      {
        failure: {
          status: fresh.statusCode,
          code: fresh.code,
          method: request.method,
          path: loggedPath(request.raw.url ?? ""),
          ...summarizeThrown(thrown),
        },
      },
      "request failed after the reply was sent",
    );
  } catch {
    // A logger that fails can't change the reply, which is already sent.
  }
}

/**
 * `Strict-Transport-Security` for the admin's https origin (S-060a, the Phase
 * 2 security review's L3): a year, this host only. The `__Host-` session
 * cookie is Secure already; this stops a first visit over http, or a
 * stripped redirect, from serving a forged admin page. No `includeSubDomains`
 * or `preload`: the admin's host may share a domain with sites Oculus
 * doesn't run. A public site's host is the proxy's to set (T-051's deployment notes).
 */
export const ADMIN_HSTS = "max-age=31536000";

/** The replies of an image service route that carry CORS besides its image and information (S-089b2). */
const IMAGE_SERVICE_CORS_STATUSES: ReadonlySet<number> = new Set([303, 400, 501]);

/** Requests answered with a file (M-001, D-089): they get `FILE_SECURITY_HEADERS` in onSend. */
const fileReplies = new WeakSet<FastifyRequest>();
/** File replies a visitor's browser may keep (S-188d): their `Cache-Control`, set in onSend on a 200. */
const fileCacheControls = new WeakMap<FastifyRequest, string>();
/** Replies made by `iiifImageReply`/`iiifInfoReply` (T-058c3): `IIIF_SECURITY_HEADERS`. */
const iiifReplies = new WeakSet<FastifyRequest>();

/** Requests answered with a server-built page (T-080a, D-147): `PAGE_SECURITY_HEADERS` in onSend. */
const pageReplies = new WeakMap<FastifyRequest, PageReply>();
/** Requests answered with a script of Oculus's own (T-067c2a): `SCRIPT_SECURITY_HEADERS`. */
const scriptReplies = new WeakSet<FastifyRequest>();

/**
 * The upload view of an upload route's body (routes.ts `OculusUpload`): the
 * bytes, counted as they arrive and refused past `maxBytes`, read once. The
 * stream is iterated by hand and never `return`ed: a for-await loop that
 * stopped early would destroy the request and with it the socket, so the
 * 413 could never be sent. Each read races the request's signal (the
 * handler timeout's 503 sent, or the client gone): when it fires the request
 * is destroyed and the read fails at once, so a stalled or trickling client
 * can never leave the reader (and its partial file) waiting forever.
 */
function uploadView(
  request: FastifyRequest,
  maxBytes: number,
  signal: AbortSignal,
): OculusUpload | undefined {
  const stream = uploadStreams.get(request);
  if (stream === undefined) return undefined;
  uploadStreams.delete(request);
  const declared = declaredLength(request.headers["content-length"]);
  const contentType = (request.headers["content-type"] ?? "").toLowerCase();
  const raw = request.raw;
  // The request has ended (the handler timeout, or the client has gone):
  // nothing more is read from it.
  const close = (): void => {
    raw.destroy();
  };
  if (signal.aborted) close();
  else signal.addEventListener("abort", close, { once: true });
  let taken = false;
  return Object.freeze({
    contentType,
    declaredBytes: declared,
    chunks(): AsyncIterable<Uint8Array> {
      if (taken) throw new Error("an upload's bytes can be read once");
      taken = true;
      // Each wait is its own (abortable.ts): one promise raced against every
      // read would keep the whole file in memory until the upload ended.
      const source = untilAborted(
        stream as AsyncIterable<Uint8Array>,
        signal,
        "the request has ended",
      );
      return (async function* bytes() {
        let total = 0;
        for await (const chunk of source) {
          if (!((chunk as unknown) instanceof Uint8Array)) {
            throw new Error("an upload chunk is bytes");
          }
          total += chunk.byteLength;
          if (total > maxBytes) throw new Refusal(413, "payload_too_large");
          yield chunk;
        }
      })();
    },
  });
}

/**
 * A request's declared `Content-Length` as a number, `undefined` without
 * one; throws a 413 for anything over `MAX_UPLOAD_BYTES` or longer than 16
 * digits (Node has already refused a malformed one).
 */
function declaredLength(header: string | undefined): number | undefined {
  if (header === undefined) return undefined;
  if (!/^[0-9]{1,16}$/.test(header)) throw new Refusal(413, "payload_too_large");
  const value = Number(header);
  if (value > MAX_UPLOAD_BYTES) throw new Refusal(413, "payload_too_large");
  return value;
}

/**
 * Registers one application route (already checked and copied by
 * `checkRoute`). Whatever the handler throws or rejects with is caught here
 * and replaced by a fresh Refusal (errors.ts), so no value of the handler's
 * (its getters, a Proxy, a `headers` object) ever reaches Fastify, its
 * default error handler, a diagnostics_channel subscriber or the logger. The
 * request view carries an AbortSignal that fires on the handler timeout or
 * when the client goes away; from then on the reply view throws, and a late
 * result or failure is never handed to Fastify (which would log the request
 * URL, query string included, and the error object).
 */
function addRoute(
  app: FastifyInstance,
  route: OculusRoute,
  downloadMs: number,
  downloads: Set<{ stop: () => void }>,
  downloadsClosed: { value: boolean },
  uploadHandlerMs: number,
  pageBody: (request: FastifyRequest, page: PageReply) => string | Promise<string>,
  pageCopy: (
    request: FastifyRequest,
    page: PageReply,
    routed: boolean,
  ) => Promise<string | undefined>,
): void {
  const credentials = route.credentials === true;
  const handler = route.handler;
  /** Sends a file reply (file-replies.ts): bytes at once, a stream on the raw response. */
  const sendFile = (request: FastifyRequest, reply: FastifyReply, file: FileReply): unknown => {
    // A file (file-replies.ts): exactly its own headers, whatever the
    // handler set, with the file headers; a 200, or the 206 or 416 of a
    // byte range (T-141a).
    for (const name of Object.keys(reply.getHeaders())) reply.removeHeader(name);
    if (file.body instanceof Uint8Array) {
      if (isIiifReply(file)) iiifReplies.add(request);
      else fileReplies.add(request);
      if (file.cacheControl !== undefined) fileCacheControls.set(request, file.cacheControl);
      // Bytes in hand: nothing is held open for them.
      file.ended?.();
      return reply.code(file.status).headers(file.headers).send(file.body);
    }
    // Closing: no new download starts (one already running is stopped).
    if (downloadsClosed.value) {
      file.ended?.();
      return reply.code(503).header("connection", "close").send({ error: "unavailable" });
    }
    // A stream: sent on the raw response, outside the handler timeout,
    // within the download deadline, and stopped if the server closes.
    void reply.hijack();
    const entry: { sending?: { stop: () => void }; over?: true } = {};
    const sending = sendFileStream(
      reply.raw,
      request.method,
      {
        ...file.headers,
        ...FILE_SECURITY_HEADERS,
        ...(file.cacheControl === undefined ? {} : { "cache-control": file.cacheControl }),
      },
      SECURITY_HEADERS,
      file,
      file.deadlineMs === undefined ? downloadMs : Math.min(downloadMs, file.deadlineMs),
      (why) => {
        entry.over = true;
        file.ended?.();
        if (entry.sending !== undefined) downloads.delete(entry.sending);
        // A client going away is ordinary (seeking, leaving the page).
        if (why === "session") {
          // Its session ended (signed out, ended, disabled): wanted, so
          // its own event and no warning of a fault (S-094b).
          request.log.info({ failure: { code: "file_stream_session" } }, "file reply stopped");
        } else if (why === "slow") {
          // The reader fell below the minimum rate: a paused player or a
          // stalled connection, cut off as designed, no fault (S-351).
          request.log.info({ failure: { code: "file_stream_slow" } }, "file reply cut off");
        } else if (why !== "done" && why !== "client") {
          request.log.warn({ failure: { code: `file_stream_${why}` } }, "file reply cut off");
        }
      },
    );
    if (entry.over === undefined) {
      entry.sending = sending;
      downloads.add(sending);
    }
    return undefined;
  };
  app.route({
    method: route.method,
    url: route.path,
    ...(credentials ? { bodyLimit: CREDENTIALS_BODY_LIMIT } : {}),
    // An upload's handler runs while its body arrives: its own, longer limit.
    ...(route.upload === undefined ? {} : { handlerTimeout: uploadHandlerMs }),
    config: routeConfig(route),
    handler: async (request, reply) => {
      const controller = new AbortController();
      let running = true;
      const stop = (): void => {
        running = false;
        if (!controller.signal.aborted) controller.abort(new Error("the request has ended"));
      };
      // The response closes during the handler only when the handler
      // timeout has sent its 503 or the connection is gone. (Fastify's
      // `request.signal` can't be used: it also fires when the request
      // body has been read, while the handler is still working.)
      const response = reply.raw;
      if (response.writableEnded || response.destroyed) stop();
      else response.once("close", stop);
      const ended = (): boolean => controller.signal.aborted || reply.sent;
      const upload =
        route.upload === undefined
          ? undefined
          : uploadView(request, route.upload.maxBytes, controller.signal);
      let body: unknown;
      let file: FileReply | undefined;
      let page: PageReply | undefined;
      let script: ScriptAsset | undefined;
      try {
        const result: unknown = await handler(
          oculusRequest(request, controller.signal, upload),
          oculusReply(reply, () => running),
        );
        if (isFileReply(result)) file = result;
        else if (isPageReply(result)) page = result;
        else if (isScriptAsset(result)) script = result;
        // Copied as plain data before Fastify sees it: a Response, stream or
        // Buffer would skip the header checks below (routes.ts).
        else body = resultBody(result);
      } catch (thrown) {
        const fresh = rebuildThrown(thrown);
        if (ended()) {
          // Too late to answer: Fastify would log `{ err }` (pino's error
          // serializer throws on a frozen Refusal) and then "reply already
          // sent" with the full URL. Log the summary here and stop.
          logLateFailure(request, fresh, thrown);
          return undefined;
        }
        if (fresh.statusCode >= 500) failures.set(request, summarizeThrown(thrown));
        throw fresh;
      } finally {
        running = false;
        response.removeListener("close", stop);
      }
      // Timed out (the 503 is already sent) or the client has gone.
      if (ended()) {
        file?.ended?.();
        return undefined;
      }
      if (page !== undefined) {
        const sent = await pageBody(request, page);
        if (reply.sent || response.destroyed) return undefined;
        // A page (pages.ts): exactly the page headers, whatever the handler set.
        for (const name of Object.keys(reply.getHeaders())) reply.removeHeader(name);
        pageReplies.set(request, page);
        if (page.location !== undefined) void reply.header("location", page.location);
        const copy = await pageCopy(request, page, true);
        if (ended()) return undefined;
        if (copy !== undefined) void reply.header(PAGE_COPY_HEADER, copy);
        return reply.code(page.status).send(sent);
      }
      if (script !== undefined) {
        // A script of Oculus's own (pages.ts): exactly the script headers.
        for (const name of Object.keys(reply.getHeaders())) reply.removeHeader(name);
        scriptReplies.add(request);
        return reply.code(200).send(script.code);
      }
      if (file !== undefined) {
        // Whatever throws between here and the reply being handed over
        // (none is known to), the route's `ended` is still called (S-081):
        // what it holds, its client's count, must not outlive the request.
        try {
          return sendFile(request, reply, file);
        } catch (thrown) {
          file.ended?.();
          if (reply.sent) {
            // Already taken over for a stream: nothing can answer now.
            request.log.warn({ failure: { code: "file_reply_failed" } }, "file reply cut off");
            reply.raw.destroy();
            return undefined;
          }
          const fresh = rebuildThrown(thrown);
          failures.set(request, summarizeThrown(thrown));
          throw fresh;
        }
      }
      return reply.send(body);
    },
  });
}

const FALLBACK_BODY = '{"error":"internal_error"}';

/**
 * The last resort when the error handler itself fails: a fixed 500 written
 * straight to the socket with the security headers, or a closed connection
 * if the reply has already started. Never throws.
 */
function sendFallback(reply: FastifyReply): void {
  try {
    const raw = reply.raw;
    if (raw.headersSent || raw.writableEnded) {
      raw.destroy();
      return;
    }
    void reply.hijack();
    for (const name of raw.getHeaderNames()) raw.removeHeader(name);
    raw.writeHead(500, {
      ...SECURITY_HEADERS,
      "content-type": "application/json; charset=utf-8",
      "content-length": String(Buffer.byteLength(FALLBACK_BODY)),
    });
    raw.end(FALLBACK_BODY);
  } catch {
    try {
      reply.raw.destroy();
    } catch {
      // Nothing is left to try.
    }
  }
}

/** `{ "error": code }` with the security headers, for replies that skip onSend. */
function sendDirect(reply: FastifyReply, status: number, code: string): void {
  try {
    // A body not read to its end never becomes the next request (B2).
    if (!reply.request.raw.complete) void reply.header("connection", "close");
    void reply
      .code(status)
      .headers(SECURITY_HEADERS)
      .type("application/json; charset=utf-8")
      .send(JSON.stringify({ error: code }));
  } catch {
    sendFallback(reply);
  }
}

/** What the log shows for an error object Fastify passes to the logger. */
const OMITTED_ERROR = Object.freeze({ type: "omitted", message: "", stack: "" });

/** Fields a log record may carry; Fastify's own and the `failure` record. */
const LOG_FIELDS: ReadonlySet<string> = new Set([
  "req",
  "res",
  "failure",
  "responseTime",
  "statusCode",
]);

/**
 * A query string (`?` and what follows up to white space) removed from a log
 * message. Fastify writes `request.url` into some messages ("Reply was
 * already sent … in "/x?q=…"", "Route GET:/x?q=… not found").
 */
export function withoutQuery(text: string): string {
  return text.replace(/\?\S+/g, "");
}

/** The merging object of a log call, rebuilt from the allowed fields only. */
function safeLogFields(value: unknown): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  if (typeof value !== "object" || value === null) return fields;
  if (value instanceof Error) {
    fields.err = OMITTED_ERROR;
    return fields;
  }
  for (const key of Object.keys(value)) {
    if (key === "err") fields.err = OMITTED_ERROR;
    else if (LOG_FIELDS.has(key)) fields[key] = (value as Record<string, unknown>)[key];
  }
  return fields;
}

/**
 * pino's `logMethod` hook: every log call (Fastify's and ours) goes out as
 * at most a rebuilt merging object and one message with any query string
 * removed. Error objects are never serialized, their messages never become
 * the log message, and printf-style arguments are dropped.
 */
function safeLogCall(this: unknown, args: unknown[], method: (...args: unknown[]) => void): void {
  const [first, second] = args;
  if (typeof first === "string") {
    method.call(this, withoutQuery(first));
    return;
  }
  const fields = safeLogFields(first);
  // Without a message pino would take `err.message`; give it a fixed one.
  const message = typeof second === "string" ? withoutQuery(second) : "log record";
  method.call(this, fields, message);
}

/** `/api` and everything under it: the staff and sign-in routes (rule 12). */
export function isApiPath(path: string): boolean {
  return path === "/api" || path.startsWith("/api/");
}

/** Staff screens (People) whose address is also a public site's list (`LISTINGS`). */
const SCREENS_SHARED_WITH_SITES: ReadonlySet<string> = new Set(["/people"]);

/** A request's host as `URL.host` writes it for `protocol` (default port dropped), or undefined. */
function normalHost(protocol: string, host: unknown): string | undefined {
  if (typeof host !== "string" || host === "") return undefined;
  try {
    const url = new URL(`${protocol}//${host}`);
    if (url.username !== "" || url.password !== "" || url.pathname !== "/") return undefined;
    return url.host;
  } catch {
    return undefined;
  }
}

/** A request's origin as `URL.origin` writes it (default port dropped), or undefined. */
function requestOrigin(protocol: string, host: unknown): string | undefined {
  if (protocol !== "http" && protocol !== "https") return undefined;
  const normal = normalHost(`${protocol}:`, host);
  return normal === undefined ? undefined : new URL(`${protocol}://${normal}`).origin;
}

/** Builds the configured Oculus server and waits until it is ready. */
export async function buildServer(options: ServerOptions = {}): Promise<FastifyInstance> {
  const timeouts = chooseTimeouts(options.timeouts);
  const uploadTimeouts = chooseUploadTimeouts(options.uploadTimeouts);
  const env = options.env ?? process.env;
  const trustProxy = trustedProxyFromEnv(env);
  const origins = originsFromEnv(env);
  const appRoutes = (options.routes ?? []).map(checkRoute);
  // A page's body as sent (T-087a, D-166): the edit bar for an editor on a public host.
  // Never the reason a page fails (S-1004): one that can't be asked isn't saved.
  const pageCopy = async (
    request: FastifyRequest,
    page: PageReply,
    routed: boolean,
  ): Promise<string | undefined> => {
    if (options.pageCopy === undefined || request.method !== "GET") return undefined;
    // An exhibit's touch screen or a preview's (`rewriteUrl`): never kept, whatever route drew it.
    if (request.originalUrl !== request.raw.url) return undefined;
    try {
      return await options.pageCopy(
        {
          protocol: request.protocol,
          host: request.host,
          url: request.url,
          cookie: request.headers.cookie,
          routed,
        },
        page,
      );
    } catch {
      return undefined;
    }
  };
  const pageBodyOption = options.pageBody;
  const pageBody = (request: FastifyRequest, page: PageReply): string | Promise<string> =>
    pageBodyOption === undefined
      ? pageBodyWith(page)
      : pageBodyOption(
          {
            protocol: request.protocol,
            host: request.host,
            cookie: request.headers.cookie,
            url: request.url,
          },
          page,
        );
  // With an upload route, Node's whole-request limit (one per server) is the
  // upload's, and every other request gets its usual limit from a timer of
  // our own (the onRequest hook below).
  const hasUploads = appRoutes.some((r) => r.upload !== undefined);
  const admin = options.admin;
  if (admin !== undefined && !origins.has(admin.origin)) {
    throw new Error("the admin's origin must be one of OCULUS_ORIGINS");
  }
  const adminHost = admin === undefined ? undefined : new URL(admin.origin).host;
  const adminProtocol = admin === undefined ? undefined : new URL(admin.origin).protocol;
  /** Replies that are admin files: they get the admin's headers in onSend. */
  const adminReplies = new WeakMap<FastifyRequest, Readonly<Record<string, string>>>();
  /** An admin file's headers; a page's name the tile provider's origin too. Never rejects. */
  const adminHeadersFor = async (file: AdminFile): Promise<Readonly<Record<string, string>>> => {
    if (admin?.imageOrigin === undefined || !file.type.startsWith("text/html")) {
      return ADMIN_SECURITY_HEADERS;
    }
    // Not known (a database that can't answer): the page opens without the map's pictures.
    return adminPageHeaders(await admin.imageOrigin().catch(() => undefined));
  };
  const adminHostname = admin === undefined ? undefined : new URL(admin.origin).hostname;
  for (const home of options.publicHomes ?? []) {
    if (!origins.has(home.origin)) {
      throw new Error("a public home's origin must be one of OCULUS_ORIGINS");
    }
    // Hostnames, as public-sites.ts compares them: cookies ignore scheme and port.
    if (adminHostname !== undefined && new URL(home.origin).hostname === adminHostname) {
      throw new Error("a public home can't be on the admin's host");
    }
  }
  const homePages = publicHomePages(options.publicHomes ?? []);
  /** Replies that are a public home page: they get its headers in onSend. */
  const homeReplies = new WeakSet<FastifyRequest>();

  const logger: FastifyServerOptions["logger"] =
    options.logger === undefined || options.logger === false
      ? false
      : {
          level: "info",
          ...(options.logger === true ? {} : { stream: options.logger.stream }),
          serializers: {
            // Method and path only: no query string, headers, cookies or address.
            req: (req) => ({ method: req.method, url: loggedPath(req.url) }),
            // Never looks at the error: pino's own serializer writes to it (and
            // throws on a frozen Refusal) and copies its message, which for
            // Fastify's own errors can hold the URL with its query string.
            err: () => OMITTED_ERROR,
          },
          hooks: { logMethod: safeLogCall },
        };

  const app: FastifyInstance = Fastify({
    logger,
    trustProxy,
    bodyLimit: DEFAULT_BODY_LIMIT,
    onProtoPoisoning: "error",
    onConstructorPoisoning: "error",
    connectionTimeout: timeouts.connection,
    requestTimeout: hasUploads ? uploadTimeouts.request : timeouts.request,
    keepAliveTimeout: timeouts.keepAlive,
    handlerTimeout: timeouts.handler,
    http: {
      headersTimeout: timeouts.headers,
      connectionsCheckingInterval: TIMEOUT_CHECK_INTERVAL,
    },
    requestIdHeader: false,
    exposeHeadRoutes: true,
    return503OnClosing: true,
    allowErrorHandlerOverride: false,
    routerOptions: {
      caseSensitive: true,
      ignoreTrailingSlash: false,
      ignoreDuplicateSlashes: false,
      allowUnsafeRegex: false,
      // useSemicolonDelimiter stays at its default, false (Fastify's types
      // don't list it here); paths.attacks.test.ts checks it.
      maxParamLength: MAX_PARAM_LENGTH,
    },
    frameworkErrors: (_error, _request, reply) => {
      // A URL the router can't decode (`/items/%C0%AF`) or a parameter
      // longer than maxParamLength. These replies skip the onSend hook, so
      // the security headers are set here. The reply type here is generic.
      sendDirect(reply, 400, "bad_request");
    },
    // What an exhibit's touch screen loads is asked for under its own address (T-207q),
    // and what a preview's pages load under its link (T-207l).
    rewriteUrl: (request) => {
      const url = request.url ?? "";
      const reads = request.method === "GET" || request.method === "HEAD";
      return (reads ? (underTouch(url) ?? underPreview(url)) : undefined) ?? url;
    },
    clientErrorHandler: clientError,
  });

  const routes = new RouteTable(MAX_PARAM_LENGTH);

  registerBodyParsers(app);

  app.addHook("onRoute", (route) => {
    const problem = routeOptionsProblem(route);
    if (problem !== undefined) throw new Error(`${route.url}: ${problem}`);
    routes.add(route.method, route.url);
  });

  /** The request came to the admin's own origin (scheme and host), as rule 12 reads it. */
  const onAdminOrigin = (request: FastifyRequest): boolean =>
    admin !== undefined &&
    `${request.protocol}:` === adminProtocol &&
    normalHost(adminProtocol, request.host) === adminHost;

  // Rule 3 first: nothing else looks at a refused path. Then rule 12: with
  // an admin origin, `/api` is the admin host's only.
  app.addHook("onRequest", (request, reply, done) => {
    let refusal = requestRefusal(request, origins);
    if (
      refusal === undefined &&
      admin !== undefined &&
      isApiPath(pathOf(request.raw.url ?? "")) &&
      !onAdminOrigin(request)
    ) {
      refusal = new Refusal(404, "not_found");
    }
    if (hasUploads) {
      if (refusal === undefined && isUploadRoute(request)) uploadLimits(request);
      else usualLimit(request, reply);
    }
    done(refusal);
  });

  // A staff screen whose address a public site's list also has: on the
  // admin's own host it opens the admin, as every other screen's address does.
  app.addHook("onRequest", (request, reply, done) => {
    const path = pathOf(request.raw.url ?? "");
    const file =
      admin !== undefined &&
      SCREENS_SHARED_WITH_SITES.has(path) &&
      (request.method === "GET" || request.method === "HEAD") &&
      onAdminOrigin(request)
        ? adminFileFor(admin.files, path)
        : undefined;
    if (file === undefined) {
      done();
      return;
    }
    void adminHeadersFor(file).then((headers) => {
      adminReplies.set(request, headers);
      void reply.code(200).type(file.type).send(file.body);
    });
  });

  // A public host's request runs in its visitor's language scope (T-139a4b,
  // D-611): the address's `?lang=`, the switcher's cookie and the browser's
  // languages, read by the pages' look wherever it is made. Entered here and
  // again after the body is read (Fastify's body parsing leaves the scope).
  const visitorScopes = new WeakMap<FastifyRequest, ReturnType<typeof enterVisitorRequest>>();
  const visitorAsked = new WeakMap<FastifyRequest, VisitorLanguageRequest>();
  const enterVisitorScope = (request: FastifyRequest, done: () => void): void => {
    if (onAdminOrigin(request) || visitorScopes.has(request)) {
      done();
      return;
    }
    const url = request.raw.url ?? "/";
    const query = url.indexOf("?");
    const langs =
      query === -1 || url.length > 4096
        ? []
        : new URLSearchParams(url.slice(query + 1)).getAll("lang");
    const cookie = request.headers.cookie;
    const accept = request.headers["accept-language"];
    const chosen = readOculusCookie(
      typeof cookie === "string" ? cookie : undefined,
      OCULUS_COOKIES.language,
    );
    const asked: VisitorLanguageRequest = {
      url,
      at: performance.now(),
      ...(request.originalUrl === url ? {} : { touch: request.originalUrl }),
      ...(langs.length === 1 && langs[0] !== undefined ? { lang: langs[0] } : {}),
      ...(chosen === undefined ? {} : { cookie: chosen }),
      ...(typeof accept === "string" ? { acceptLanguage: accept } : {}),
    };
    visitorAsked.set(request, asked);
    visitorScopes.set(request, enterVisitorRequest(asked, done));
  };
  app.addHook("onRequest", (request, _reply, done) => {
    enterVisitorScope(request, done);
  });
  // A page of a site with more than one language says which it is in
  // (S-448): set when the reply's look was made in the visitor's language.
  app.addHook("onSend", (request, reply, payload, done) => {
    const shown = visitorAsked.get(request)?.shown;
    if (shown !== undefined && !reply.hasHeader("content-language")) {
      void reply.header("content-language", shown);
    }
    done(null, payload);
  });
  app.addHook("preValidation", (request, _reply, done) => {
    const scope = visitorScopes.get(request);
    if (scope === undefined) done();
    else scope.runInAsyncScope(done);
  });

  // Every public page has the banner of falling icons above its header
  // (John, 2026-12-10, S-436): the icons' drawings (S-243, a module of their
  // own) load before any page a browser asks for is drawn, once a process.
  app.addHook("preHandler", async (request) => {
    if (
      !onAdminOrigin(request) &&
      !isApiPath(pathOf(request.raw.url ?? "")) &&
      wantsPage(request.headers.accept)
    ) {
      await loadArtifactIconDrawings();
    }
  });

  // A public host's gate (T-080f3, D-152): before every route and the
  // page-not-found page (Fastify runs preHandler hooks for both). A locked
  // or restricted site answers here, the same for every path.
  const publicGate = options.publicGate;
  /** Requests the gate has let through, so it is asked once for each. */
  const letThrough = new WeakSet<FastifyRequest>();
  /** Sends the gate's answer; false when it lets the request through. */
  const answeredByGate = async (request: FastifyRequest, reply: FastifyReply): Promise<boolean> => {
    if (publicGate === undefined || letThrough.has(request)) return false;
    let answer: PublicGateAnswer | undefined;
    try {
      answer = await publicGate({
        method: request.method,
        path: pathOf(request.raw.url ?? ""),
        protocol: request.protocol,
        host: request.host,
        accept: request.headers.accept,
        ip: request.ip,
        cookie: typeof request.headers.cookie === "string" ? request.headers.cookie : undefined,
      });
    } catch {
      answer = { status: 503, json: { error: "unavailable" } };
    }
    if (answer === undefined) {
      letThrough.add(request);
      return false;
    }
    if ("page" in answer) {
      if (!isPageReply(answer.page)) {
        void reply.code(503).send({ error: "unavailable" });
        return true;
      }
      pageReplies.set(request, answer.page);
      // Never the edit bar (S-399): the marker taken out, not sent as it is.
      void reply.code(answer.page.status).send(pageBodyWith(answer.page));
      return true;
    }
    void reply.code(answer.status).send({ error: answer.json.error });
    return true;
  };
  if (publicGate !== undefined) {
    app.addHook("preHandler", async (request, reply) => {
      if (await answeredByGate(request, reply)) return reply;
      return undefined;
    });
  }

  /**
   * An accepted upload (D-086): no byte for `uploadTimeouts.idle` ends it
   * (the socket's own timeout while it runs; Node puts the keep-alive
   * timeout back after the reply). The whole upload is the route's handler
   * timeout and Node's requestTimeout.
   */
  function uploadLimits(request: FastifyRequest): void {
    const socket = request.raw.socket;
    // (`inject`'s stand-in socket has no timeout to set.)
    if (typeof socket.setTimeout === "function") socket.setTimeout(uploadTimeouts.idle);
  }

  /**
   * Every other request on a server with upload routes (whose Node
   * requestTimeout is the upload's): the usual limit from a timer of our
   * own. If the body still hasn't arrived by then, the 408 Node would send,
   * or, when a reply has already gone out (a request refused before its
   * body was read), the connection is closed (review B2).
   */
  function usualLimit(request: FastifyRequest, reply: FastifyReply): void {
    const raw = request.raw;
    const socket = raw.socket;
    if (raw.complete) return;
    const timer = setTimeout(() => {
      if (raw.complete) return;
      if (!reply.raw.headersSent) clientError({ code: "ERR_HTTP_REQUEST_TIMEOUT" }, socket);
      // (`inject`'s stand-in socket has no destroy, as uploadLimits notes.)
      else if (typeof socket.destroy === "function") socket.destroy();
    }, timeouts.request);
    timer.unref();
    const clear = (): void => {
      clearTimeout(timer);
      raw.removeListener("end", clear);
      socket.removeListener("close", clear);
    };
    raw.once("end", clear);
    socket.once("close", clear);
  }

  app.addHook("onSend", async (request, reply, payload) => {
    if (replyCookieProblem(reply, reply.getHeader("set-cookie")) !== undefined) {
      reply.removeHeader("set-cookie");
      throw new Error("a Set-Cookie header broke the cookie rules");
    }
    const headers =
      adminReplies.get(request) ??
      (homeReplies.has(request)
        ? PUBLIC_HOME_SECURITY_HEADERS
        : iiifReplies.has(request)
          ? IIIF_SECURITY_HEADERS
          : fileReplies.has(request)
            ? FILE_SECURITY_HEADERS
            : pageReplies.has(request)
              ? pageSecurityHeaders(
                  pageReplies.get(request),
                  typeof payload === "string" ? payload : undefined,
                )
              : scriptReplies.has(request)
                ? SCRIPT_SECURITY_HEADERS
                : SECURITY_HEADERS);
    // Whatever this reply was before (a failure after an earlier pass
    // through here), CORS comes only from the two places below: the IIIF
    // Image API's own header set (T-058c3) and a marked route's success.
    void reply.removeHeader("access-control-allow-origin");
    for (const [name, value] of Object.entries(headers)) void reply.header(name, value);
    // A report shared outside Oculus is never indexed, its PDF and photographs too (T-176b2).
    if (pathOf(request.raw.url ?? "").startsWith(SHARED_REPORT_PREFIX)) {
      void reply.header("x-robots-tag", "noindex, nofollow, noarchive");
    }
    // Nor is an unpublished exhibit's preview, and nobody keeps a copy (T-207l).
    const preview = previewSecret(request.originalUrl);
    if (preview !== undefined && !onAdminOrigin(request)) {
      void reply.header("x-robots-tag", "noindex, nofollow, noarchive");
    }
    // S-188d: a public image or logo a visitor's browser may keep a while (its 200 only).
    const keep = fileCacheControls.get(request);
    if (keep !== undefined && preview === undefined && reply.statusCode === 200)
      void reply.header("cache-control", keep);
    // A public read any page may fetch (T-058f, D-131): its successful
    // replies only, never an error or another route's.
    if (
      request.routeOptions.config.oculus?.anyOrigin === true &&
      reply.statusCode >= 200 &&
      reply.statusCode < 300
    ) {
      void reply.header("access-control-allow-origin", "*");
    }
    // A IIIF image service's redirect and the spec's refusals (S-089b2):
    // sent only for a file already found public, never a 404, 429 or 503.
    if (
      request.routeOptions.config.oculus?.imageService === true &&
      IMAGE_SERVICE_CORS_STATUSES.has(reply.statusCode)
    ) {
      void reply.header("access-control-allow-origin", "*");
    }
    // Rule 10: HSTS on the admin's origin when it is https (S-060a). Replies
    // that skip onSend (hijacked file streams, sendDirect) go without it;
    // any other reply on the origin sets the policy.
    if (adminProtocol === "https:" && onAdminOrigin(request)) {
      void reply.header("strict-transport-security", ADMIN_HSTS);
    }
    // Any body not read to its end (refused before or while it arrived, on
    // any route): the connection closes after the reply, so the rest never
    // becomes the next request and the client can't hold it open (B2).
    if (!request.raw.complete) void reply.header("connection", "close");
    // A touch screen's stylesheets name their pictures and fonts under its address too (T-207q).
    const type = reply.getHeader("content-type");
    if (
      request.originalUrl !== request.raw.url &&
      typeof payload === "string" &&
      typeof type === "string" &&
      type.startsWith("text/css") &&
      underTouch(request.originalUrl) !== undefined
    ) {
      const css = touchCss(payload, touchRootOf(request.originalUrl));
      void reply.header("content-length", Buffer.byteLength(css));
      return css;
    }
    if (
      preview !== undefined &&
      typeof payload === "string" &&
      String(type).startsWith("text/css")
    ) {
      const css = previewCss(payload, preview);
      void reply.header("content-length", Buffer.byteLength(css));
      return css;
    }
    return payload;
  });

  // The error handler can't throw: if anything in it fails (a logger whose
  // stream throws, say), the fixed fallback is written instead, so Fastify's
  // own default error handler (which sends the message and copies
  // `error.headers`) is never reached. It reads the error only through
  // errorReply and summarizeThrown, which never throw.
  /** What a public host answers where nothing is (T-080a, D-147): the site's page, or the plain JSON. */
  const sendNotFoundPage = (
    request: FastifyRequest,
    reply: FastifyReply,
    notFoundPage: NonNullable<ServerOptions["notFoundPage"]>,
  ): Promise<FastifyReply> => {
    return notFoundPage({
      protocol: request.protocol,
      host: request.host,
      accept: request.headers.accept,
      ip: request.ip,
      url: request.url,
      ...(typeof request.headers.cookie === "string" ? { cookie: request.headers.cookie } : {}),
      visit: {
        method: request.method,
        headers: {
          "user-agent": request.headers["user-agent"],
          referer: request.headers.referer,
          purpose: request.headers.purpose,
          "sec-purpose": request.headers["sec-purpose"],
        },
      },
    }).then(
      async (page) => {
        if (page === undefined || !isPageReply(page)) {
          return reply.code(404).send({ error: "not_found" });
        }
        const sent = await pageBody(request, page);
        pageReplies.set(request, page);
        // A site's redirect from an old link (T-088a, D-167): its target
        // was checked again when the reply was made (`redirectReply`).
        if (page.location !== undefined) void reply.header("location", page.location);
        const copy = await pageCopy(request, page, false);
        if (copy !== undefined) void reply.header(PAGE_COPY_HEADER, copy);
        return reply.code(page.status).send(sent);
      },
      () => reply.code(404).send({ error: "not_found" }),
    );
  };

  /** Logs a failure and tells the problem recorder; never throws. */
  const reportFailure = (
    request: FastifyRequest,
    status: number,
    code: string,
    thrown: ThrownSummary,
  ): void => {
    // A fixed-shape record of plain strings; never the error object itself.
    request.log.error({ failure: { status, code, ...thrown } }, "request failed");
    try {
      const pattern = request.routeOptions.url;
      options.onFailure?.({
        route: `${request.method} ${typeof pattern === "string" && pattern !== "" ? pattern : "unrouted"}`,
        code,
        ...(thrown.name === "" ? {} : { name: thrown.name }),
        stack: thrown.stack,
      });
    } catch {
      // Recording a problem never changes the reply.
    }
  };

  /**
   * The page-not-found page for a request a route or a rule refused (S-1426).
   * A rule refuses before the hooks that follow it: the site's lock is asked
   * here then, or a closed site's own page, with its menus, would answer
   * `/records/` and `/api` (S-1550), and the visitor's language is found.
   * Never rejects: what the error handler throws would reach Fastify's own,
   * whose answer holds the error's message.
   */
  const refusedAsPage = async (
    request: FastifyRequest,
    reply: FastifyReply,
    notFoundPage: NonNullable<ServerOptions["notFoundPage"]>,
  ): Promise<void> => {
    try {
      await new Promise<void>((resolve) => {
        enterVisitorScope(request, resolve);
      });
      const scope = visitorScopes.get(request);
      const draw = async (): Promise<void> => {
        if (!(await answeredByGate(request, reply))) {
          await loadArtifactIconDrawings();
          await sendNotFoundPage(request, reply, notFoundPage);
        }
        // Until the answer is sent: Fastify takes an earlier end for no answer.
        await reply;
      };
      await (scope === undefined ? draw() : scope.runInAsyncScope(draw));
    } catch (thrown) {
      if (reply.sent) return;
      try {
        reportFailure(request, 500, "internal_error", summarizeThrown(thrown));
      } catch {
        // A logger that fails: the plain answer below all the same.
      }
      sendFallback(reply);
    }
  };

  app.setErrorHandler((error, request, reply) => {
    try {
      const { statusCode, body } = errorReply(error);
      if (statusCode >= 500) {
        const thrown = failures.get(request) ?? summarizeThrown(error);
        failures.delete(request);
        reportFailure(request, statusCode, body.error, thrown);
      }
      // Nothing the handler set (headers, cookies, Location) goes out with an error.
      for (const name of Object.keys(reply.getHeaders())) reply.removeHeader(name);
      fileReplies.delete(request);
      homeReplies.delete(request);
      pageReplies.delete(request);
      scriptReplies.delete(request);
      iiifReplies.delete(request);
      // A person at an address of a route's with nothing there, such as a page
      // past the end of Browse, reads the site's page-not-found page, as for
      // any other address, never the JSON a program reads (S-1426).
      if (
        statusCode === 404 &&
        body.error === "not_found" &&
        options.notFoundPage !== undefined &&
        (request.method === "GET" || request.method === "HEAD") &&
        wantsPage(request.headers.accept) &&
        !onAdminOrigin(request)
      ) {
        return refusedAsPage(request, reply, options.notFoundPage);
      }
      return reply.code(statusCode).type("application/json; charset=utf-8").send(body);
    } catch {
      sendFallback(reply);
      return undefined;
    }
  });

  app.setNotFoundHandler((request, reply) => {
    const path = pathOf(request.raw.url ?? "");
    const allowed = routes.allowedMethods(path);
    // The built admin: only on the admin's own origin, only GET and HEAD,
    // only paths no route claims (rule 10).
    if (
      admin !== undefined &&
      allowed.length === 0 &&
      (request.method === "GET" || request.method === "HEAD") &&
      `${request.protocol}:` === adminProtocol &&
      normalHost(adminProtocol, request.host) === adminHost
    ) {
      const file = adminFileFor(admin.files, path);
      if (file !== undefined) {
        return adminHeadersFor(file).then((headers) => {
          adminReplies.set(request, headers);
          return reply.code(200).type(file.type).send(file.body);
        });
      }
    }
    // A public host's home page (rule 13): `/` only, GET and HEAD only.
    if (
      homePages.size > 0 &&
      path === "/" &&
      allowed.length === 0 &&
      (request.method === "GET" || request.method === "HEAD")
    ) {
      const origin = requestOrigin(request.protocol, request.host);
      const page = origin === undefined ? undefined : homePages.get(origin);
      if (page !== undefined) {
        homeReplies.add(request);
        return reply.code(200).type("text/html; charset=utf-8").send(page);
      }
    }
    const wrongMethod = allowed.length > 0 && !allowed.includes(request.method);
    // A public host's page-not-found page (T-080a, D-147), for a request
    // that asks for a page: the same page for every path nothing answers.
    if (
      options.notFoundPage !== undefined &&
      !wrongMethod &&
      (request.method === "GET" || request.method === "HEAD")
    ) {
      return sendNotFoundPage(request, reply, options.notFoundPage);
    }
    if (wrongMethod) reply.header("allow", allowed.join(", "));
    return reply
      .code(wrongMethod ? 405 : 404)
      .send({ error: wrongMethod ? "method_not_allowed" : "not_found" });
  });

  // Streamed downloads in flight (file-replies.ts): stopped when the server
  // closes, so a slow reader can't hold shutdown open.
  const downloads = new Set<{ stop: () => void }>();
  const downloadsClosed = { value: false };
  app.addHook("preClose", (done) => {
    downloadsClosed.value = true;
    for (const download of [...downloads]) download.stop();
    done();
  });
  const health = checkRoute({ method: "GET", path: "/health", handler: () => ({ status: "ok" }) });
  addRoute(
    app,
    health,
    timeouts.download,
    downloads,
    downloadsClosed,
    uploadTimeouts.request,
    pageBody,
    pageCopy,
  );
  for (const route of options.onlyFor === undefined
    ? appRoutes
    : routesFor(appRoutes, options.onlyFor, MAX_PARAM_LENGTH)) {
    addRoute(
      app,
      route,
      timeouts.download,
      downloads,
      downloadsClosed,
      uploadTimeouts.request,
      pageBody,
      pageCopy,
    );
  }

  const onClose = options.onClose;
  if (onClose !== undefined) {
    app.addHook("onClose", async () => {
      await onClose();
    });
  }

  await app.ready();
  return app;
}
