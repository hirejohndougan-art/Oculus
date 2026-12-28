/**
 * The narrow route API (D-058).
 *
 * Application code never touches the Fastify instance, request or reply.
 * It hands `buildServer` a list of `OculusRoute`s: a method, a path, two
 * flags and a handler. The handler gets:
 * - an `OculusRequest`: a frozen copy of the method, path, parameters, query,
 *   parsed body, client address, host, scheme, the Oculus cookies and a few
 *   ordinary headers, plus an AbortSignal that fires on the handler timeout
 *   or when the client goes away. Never the Fastify request, its `raw` message, socket
 *   or `server` (from which the raw response and the listening server are
 *   one step away).
 * - an `OculusReply`, which can set the status, the allowlisted headers (headers.ts)
 *   and the content type, and write Oculus cookies through the one cookie
 *   writer. It has no `hijack`, no `raw`, no way to write `Set-Cookie`,
 *   framing, CORS or security headers, and stops working once the handler
 *   has returned or the request has ended.
 * The handler returns `undefined`, a string, or plain JSON data (objects,
 * arrays, strings, finite numbers, booleans, null). Anything else (a Web
 * `Response`, a stream, a Buffer, a Date, a class instance, a getter, a
 * cycle, or a result over the size caps) is refused with a 500 before Fastify sees it: Fastify copies a
 * `Response`'s headers after every check has run. The data is copied as it
 * is checked, so what is sent is what was checked.
 * Nothing in the API adds parsers, hooks, error handlers, body limits or
 * timeouts. The instance is ready before anything else can reach it, and
 * Fastify refuses those additions after that.
 *
 * As a second line, `routeOptionsProblem` checks every route Fastify is
 * asked to add (onRoute) and stops the server from starting when one carries
 * an option outside the small set this module itself uses.
 */
import type { FastifyReply, FastifyRequest, RouteOptions } from "fastify";
import { CREDENTIALS_BODY_LIMIT, type OculusRouteConfig } from "./body.js";
import {
  OCULUS_COOKIES,
  clearOculusCookie,
  readOculusCookie,
  setOculusCookie,
  type CookieWriteOptions,
  type OculusCookieName,
} from "./cookies.js";
import { contentTypeProblem, replyHeaderProblem } from "./headers.js";
import { pathOf } from "./paths.js";

export const ROUTE_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type RouteMethod = (typeof ROUTE_METHODS)[number];

export interface OculusReply {
  /** The status code, 200 to 599. */
  status(code: number): OculusReply;
  /**
   * One of the headers handlers may write (headers.ts `HANDLER_HEADER_NAMES`:
   * Content-Language, ETag, Last-Modified, Vary, a same-origin Location,
   * Retry-After), with a well-formed value; anything else throws.
   */
  header(name: string, value: string): OculusReply;
  /** The Content-Type: a media type with simple parameters. */
  type(contentType: string): OculusReply;
  setCookie(name: OculusCookieName, value: string, options?: CookieWriteOptions): OculusReply;
  clearCookie(name: OculusCookieName): OculusReply;
}

/**
 * The request headers a handler can read; every other header stays with the
 * HTTP layer. `x-oculus-csrf` carries the session's CSRF token on every
 * change and `x-oculus-site` the working site (T-042, D-079);
 * `x-oculus-background: 1` marks a read that isn't a use of the session,
 * and `sec-fetch-site` tells a cross-site request, which isn't one either
 * (T-062, D-098). All are checked by the API's handlers, never trusted as
 * they are.
 */
export const REQUEST_HEADERS = [
  "accept",
  "accept-language",
  "content-type",
  "if-match",
  "if-modified-since",
  "if-none-match",
  // A byte range of a recording (T-141a, D-356): read only by fileReply.
  "if-range",
  "range",
  "user-agent",
  "x-oculus-csrf",
  "x-oculus-site",
  // The live version a first design draft was made from (S-1459a), checked by the handler.
  "x-oculus-live-version",
  // An upload's original file name (percent-encoded UTF-8) and the type the
  // client claims for it (M-002, D-086): metadata, checked by the handler.
  "x-oculus-file-name",
  "x-oculus-file-type",
  "x-oculus-background",
  // `1`: the request is Claude's for the signed-in person (T-107b, D-211);
  // it only ever caps the person's access.
  "x-oculus-assistant",
  // The public deed form's file uploads (T-067c2c2, D-158): the form page's
  // seal and the file block, checked by the handler.
  "x-oculus-form-seal",
  "x-oculus-file-block",
  "sec-fetch-site",
  // A read-only API key (T-162b1, D-350) on the public record routes: it
  // only changes how their requests are counted; checked by the handler.
  "x-oculus-api-key",
  // A sync key (T-162c2b1, D-361) on the sync routes: the only credential
  // they read; checked by the handler.
  "x-oculus-sync-key",
  // The Claude connector's bearer token (T-128, D-240): handed to machine
  // routes only (`OculusRoute.machine`), never to any other handler.
  "authorization",
] as const;
export type RequestHeaderName = (typeof REQUEST_HEADERS)[number];

/** The most an upload route may take in one request: 1 TiB (stored files' own limit). */
export const MAX_UPLOAD_BYTES = 1024 ** 4;

/**
 * An upload route's body (M-002, D-086): its bytes as they arrive, never the
 * stream itself (from which the socket and the server are one step away).
 */
export interface OculusUpload {
  /** The request's Content-Type, lower case: one of body.ts `UPLOAD_TYPES`. */
  readonly contentType: string;
  /** The Content-Length the client declared, if any (chunked bodies have none). */
  readonly declaredBytes: number | undefined;
  /**
   * The body's bytes, in order, once (a second call throws). Throws a 413
   * `payload_too_large` Refusal as soon as the bytes pass the route's
   * `upload.maxBytes`, and an error if the client goes away mid-body.
   * Stopping early (a `break`, or not reading) is allowed: the connection
   * is closed after the reply.
   */
  chunks(): AsyncIterable<Uint8Array>;
}

/** What a handler sees of the request: plain, frozen data. */
export interface OculusRequest {
  readonly method: string;
  /** The path as sent, without the query (already checked by paths.ts). */
  readonly path: string;
  readonly params: Readonly<Record<string, string>>;
  readonly query: Readonly<Record<string, string | readonly string[]>>;
  /** The parsed body (body.ts), or `undefined` without one. */
  readonly body: unknown;
  /** The client's address (from the trusted proxy only, proxy.ts). */
  readonly ip: string;
  /** The host the request was sent to (from the trusted proxy only). */
  readonly host: string;
  /** `http` or `https` (from the trusted proxy only). */
  readonly protocol: string;
  readonly headers: Readonly<Partial<Record<RequestHeaderName, string>>>;
  /** The Oculus cookies sent, well-formed values only (cookies.ts). */
  readonly cookies: Readonly<Partial<Record<OculusCookieName, string>>>;
  /**
   * Aborted when the handler has run out of time (its 503 is already sent)
   * or the client has gone away. From then on the reply throws; a handler
   * with side effects (writes, outbound requests) should stop.
   */
  readonly signal: AbortSignal;
  /** On an upload route only: the body as bytes. */
  readonly upload?: OculusUpload;
}

export interface OculusRoute {
  readonly method: RouteMethod;
  /** Static segments, whole-segment `:name` parameters and a final `*` (paths.ts). */
  readonly path: string;
  /** Takes HTML form posts (`application/x-www-form-urlencoded`). */
  readonly form?: boolean;
  /** A sign-in, two-step or site password post: the 8 KiB body limit. */
  readonly credentials?: boolean;
  /**
   * An upload route (POST or PUT only, not a form or credentials route):
   * the body is one of body.ts `UPLOAD_TYPES`, streamed to the handler as
   * `request.upload`, never parsed or buffered, and refused past `maxBytes`
   * (1 to `MAX_UPLOAD_BYTES`) while it streams.
   */
  readonly upload?: { readonly maxBytes: number };
  /**
   * An HTML form that may carry one file (T-196c2b, D-610): a `form` POST
   * with `upload`, taking either `application/x-www-form-urlencoded`
   * (parsed as any form's) or `multipart/form-data` with one boundary,
   * streamed to the handler as `request.upload` exactly as an upload's,
   * never parsed here. The handler reads the parts.
   */
  readonly formFiles?: boolean;
  /**
   * A public read any web page may fetch (T-058f, D-131): a GET route, not a
   * form or credentials route, whose successful (2xx) replies carry
   * `Access-Control-Allow-Origin: *`. No other way adds CORS (D-058), and
   * `*` never lets a page read a reply with the visitor's cookies.
   */
  readonly anyOrigin?: boolean;
  /**
   * A IIIF Image API route (S-089b2): a GET route, not a form, credentials
   * or upload route. Its image and information replies carry CORS through
   * their own header set (T-058c3); this adds `Access-Control-Allow-Origin: *`
   * to its `303` redirect and the spec's `400` and `501` replies too, which
   * it sends only for a file already found public, so another site's viewer
   * can follow the base URI and read why a request was refused. Never to a
   * 404, 429 or 503.
   */
  readonly imageService?: boolean;
  /**
   * A route for programs, not browsers (T-128, D-240): the Claude
   * connector's MCP endpoint and its OAuth token, registration and
   * revocation endpoints, which Anthropic's servers and Claude's apps call
   * with no `Origin`. A POST here passes the change check only when it
   * carries no `Origin` and no `Sec-Fetch-Site` at all, so no web page can
   * send one; the handler gets no cookies (it can't act on a staff
   * session) and is the only kind that sees `Authorization`. Not a form
   * route's HTML posts (a token request's form body is allowed), and not a
   * credentials or any-origin route; it may be an upload route (T-128d).
   */
  readonly machine?: boolean;
  /**
   * Returns the body to send: plain data is sent as JSON, a string as it is,
   * `undefined` sends nothing. Anything else is a 500.
   */
  readonly handler: (request: OculusRequest, reply: OculusReply) => unknown;
}

const ROUTE_KEYS: ReadonlySet<string> = new Set([
  "method",
  "path",
  "form",
  "credentials",
  "upload",
  "formFiles",
  "anyOrigin",
  "imageService",
  "machine",
  "handler",
]);

/**
 * Checks a route given by application code and returns a frozen copy of its
 * fields, each read exactly once; throws when it isn't a plain `OculusRoute`.
 * The server registers only the copy, so a getter can't pass the check with
 * one value and register another (a `method` that says GET here and TRACE
 * later).
 */
export function checkRoute(route: unknown): OculusRoute {
  if (typeof route !== "object" || route === null) throw new Error("a route must be an object");
  for (const key of Object.keys(route)) {
    if (!ROUTE_KEYS.has(key)) throw new Error(`route option not allowed: ${key}`);
  }
  const r = route as Partial<Record<keyof OculusRoute, unknown>>;
  const method = r.method;
  const path = r.path;
  const form = r.form;
  const credentials = r.credentials;
  const upload = r.upload;
  const formFiles = r.formFiles;
  const anyOrigin = r.anyOrigin;
  const imageService = r.imageService;
  const machine = r.machine;
  const handler = r.handler;
  if (typeof method !== "string" || !ROUTE_METHODS.includes(method as RouteMethod)) {
    throw new Error(`route method not allowed: ${String(method)}`);
  }
  if (typeof path !== "string") throw new Error("route path must be text");
  for (const [flag, value] of [
    ["form", form],
    ["credentials", credentials],
    ["formFiles", formFiles],
    ["anyOrigin", anyOrigin],
    ["imageService", imageService],
    ["machine", machine],
  ] as const) {
    if (value !== undefined && typeof value !== "boolean") {
      throw new Error(`route ${flag} must be true or false`);
    }
  }
  if (typeof handler !== "function") throw new Error("route handler must be a function");
  let maxBytes: number | undefined;
  if (upload !== undefined) {
    if (typeof upload !== "object" || upload === null) throw new Error("route upload is an object");
    const keys = Object.keys(upload);
    if (keys.length !== 1 || keys[0] !== "maxBytes") {
      throw new Error("route upload has maxBytes only");
    }
    const descriptor = Object.getOwnPropertyDescriptor(upload, "maxBytes");
    const value: unknown =
      descriptor !== undefined && "value" in descriptor ? descriptor.value : undefined;
    if (
      typeof value !== "number" ||
      !Number.isSafeInteger(value) ||
      value < 1 ||
      value > MAX_UPLOAD_BYTES
    ) {
      throw new Error(
        `route upload.maxBytes is a whole number from 1 to ${String(MAX_UPLOAD_BYTES)}`,
      );
    }
    if (
      (method !== "POST" && method !== "PUT") ||
      (form === true && formFiles !== true) ||
      credentials === true
    ) {
      throw new Error("an upload route is a POST or PUT, not a form or credentials route");
    }
    maxBytes = value;
  }
  // A form that may carry a file is a POST form route with an upload limit.
  if (
    formFiles === true &&
    (method !== "POST" || form !== true || upload === undefined || machine === true)
  ) {
    throw new Error("a form with files is a POST form route with an upload limit");
  }
  if (
    anyOrigin === true &&
    (method !== "GET" || form === true || credentials === true || upload !== undefined)
  ) {
    throw new Error(
      "only a GET route that isn't a form, credentials or upload route is open to any origin",
    );
  }
  if (
    imageService === true &&
    (method !== "GET" || form === true || credentials === true || upload !== undefined)
  ) {
    throw new Error(
      "only a GET route that isn't a form, credentials or upload route is an image service",
    );
  }
  // A machine upload route (T-128d: the connector's upload address) is allowed:
  // its POST passes only with no Origin and no Sec-Fetch-Site, so no page
  // can send it, and its body is streamed like any upload's.
  if (machine === true && (credentials === true || anyOrigin === true || imageService === true)) {
    throw new Error("a machine route isn't a credentials, any-origin or image route");
  }
  return Object.freeze({
    method: method as RouteMethod,
    path,
    form: form === true,
    credentials: credentials === true,
    ...(maxBytes === undefined ? {} : { upload: Object.freeze({ maxBytes }) }),
    ...(formFiles === true ? { formFiles: true } : {}),
    ...(anyOrigin === true ? { anyOrigin: true } : {}),
    ...(imageService === true ? { imageService: true } : {}),
    ...(machine === true ? { machine: true } : {}),
    handler: handler as OculusRoute["handler"],
  });
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

function textEntries(source: unknown): [string, string | readonly string[]][] {
  if (typeof source !== "object" || source === null) return [];
  const entries: [string, string | readonly string[]][] = [];
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === "string") entries.push([key, value]);
    else if (Array.isArray(value)) {
      entries.push([key, Object.freeze(value.filter((v): v is string => typeof v === "string"))]);
    }
  }
  return entries;
}

/** The frozen request view handed to handlers; holds no reference to Fastify or Node objects. */
export function oculusRequest(
  request: FastifyRequest,
  signal: AbortSignal,
  upload?: OculusUpload,
): OculusRequest {
  const machine = request.routeOptions.config.oculus?.machine === true;
  const headers: Partial<Record<RequestHeaderName, string>> = {};
  for (const name of REQUEST_HEADERS) {
    // `Authorization` reaches machine routes only (T-128).
    if (name === "authorization" && !machine) continue;
    const value: unknown = request.headers[name];
    if (typeof value === "string") headers[name] = value;
  }
  // A machine route never sees cookies: it can't act on a staff session.
  const cookies: Partial<Record<OculusCookieName, string>> = {};
  for (const name of machine ? [] : Object.values(OCULUS_COOKIES)) {
    const value = readOculusCookie(request.headers.cookie, name);
    if (value !== undefined) cookies[name] = value;
  }
  const params = Object.fromEntries(
    textEntries(request.params).filter((e): e is [string, string] => typeof e[1] === "string"),
  );
  return Object.freeze({
    method: request.method,
    path: pathOf(request.raw.url ?? ""),
    params: Object.freeze(params),
    query: Object.freeze(Object.fromEntries(textEntries(request.query))),
    body: deepFreeze(request.body),
    ip: request.ip,
    host: request.host,
    protocol: request.protocol,
    headers: Object.freeze(headers),
    cookies: Object.freeze(cookies),
    signal,
    ...(upload === undefined ? {} : { upload }),
  });
}

/** How deeply a handler's result may nest. */
const MAX_RESULT_DEPTH = 256;
/** The longest array in a handler's result. */
export const MAX_RESULT_ARRAY_LENGTH = 100_000;
/** Values (objects, arrays, strings, numbers…) in a result, counted at every visit. */
export const MAX_RESULT_NODES = 1_000_000;
/** UTF-8 bytes of all strings (keys included) in a result, or of a text result. */
export const MAX_RESULT_TEXT_BYTES = 16 * 1024 * 1024;

interface Budget {
  nodes: number;
  bytes: number;
}

function spendText(text: string, budget: Budget): void {
  budget.bytes += Buffer.byteLength(text, "utf8");
  if (budget.bytes > MAX_RESULT_TEXT_BYTES) throw new Error("handler result: too much text");
}

/**
 * A copy of a handler's result made only of plain JSON data, read once.
 * Throws on anything else: class instances (Response, streams, Buffers,
 * Dates, Maps), functions, symbols, bigints, non-finite numbers, getters,
 * cycles and nesting deeper than `MAX_RESULT_DEPTH`; and on results larger
 * than the caps above. Every visit counts, so an object referenced from
 * many places (which would otherwise be copied again and again, doubling at
 * each level) is counted each time.
 */
export function plainData(
  value: unknown,
  depth = 0,
  seen = new Set<object>(),
  budget: Budget = { nodes: 0, bytes: 0 },
): unknown {
  if (++budget.nodes > MAX_RESULT_NODES) throw new Error("handler result: too many values");
  if (typeof value === "string") {
    spendText(value, budget);
    return value;
  }
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("handler result: non-finite number");
    return value;
  }
  if (typeof value !== "object") throw new Error(`handler result: ${typeof value} is not data`);
  if (depth >= MAX_RESULT_DEPTH) throw new Error("handler result: nested too deeply");
  if (seen.has(value)) throw new Error("handler result: cycle");
  const proto: unknown = Object.getPrototypeOf(value);
  const isArray = Array.isArray(value);
  if (isArray ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) {
    throw new Error("handler result: only plain objects and arrays are data");
  }
  seen.add(value);
  // One descriptor at a time, never all at once: the size is checked before
  // anything is read, so a 3,000,000-item array or a million-key object is
  // refused without building a descriptor for every entry.
  const read = (key: string): unknown => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined) return undefined;
    if (!("value" in descriptor)) throw new Error("handler result: getters are not data");
    return descriptor.value;
  };
  const remaining = MAX_RESULT_NODES - budget.nodes;
  let copy: unknown;
  if (isArray) {
    const length = read("length");
    if (typeof length !== "number") throw new Error("handler result: bad array");
    if (length > MAX_RESULT_ARRAY_LENGTH) throw new Error("handler result: array too long");
    if (length > remaining) throw new Error("handler result: too many values");
    const list: unknown[] = [];
    for (let i = 0; i < length; i++) {
      const item = read(String(i));
      list.push(item === undefined ? null : plainData(item, depth + 1, seen, budget));
    }
    copy = list;
  } else {
    const keys = Reflect.ownKeys(value);
    if (keys.length > remaining) throw new Error("handler result: too many values");
    const object: Record<string, unknown> = {};
    for (const key of keys) {
      if (typeof key !== "string") continue;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor?.enumerable) continue;
      if (!("value" in descriptor)) throw new Error("handler result: getters are not data");
      const item: unknown = descriptor.value;
      if (item === undefined) continue;
      spendText(key, budget);
      // defineProperty, so a "__proto__" key stays an ordinary key.
      Object.defineProperty(object, key, {
        value: plainData(item, depth + 1, seen, budget),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    copy = object;
  }
  seen.delete(value);
  return copy;
}

/**
 * What a handler returned, as the body to send: `undefined`, a string (at
 * most `MAX_RESULT_TEXT_BYTES`), or a `plainData` copy. Throws otherwise.
 */
export function resultBody(result: unknown): unknown {
  if (result === undefined) return undefined;
  if (typeof result === "string") {
    spendText(result, { nodes: 0, bytes: 0 });
    return result;
  }
  return plainData(result);
}

/**
 * The narrow reply handed to handlers. `open` says whether the handler is
 * still running; once it has returned (or timed out, or the client has gone), every method throws.
 */
export function oculusReply(reply: FastifyReply, open: () => boolean = () => true): OculusReply {
  const check = (): void => {
    if (!open())
      throw new Error(
        "the reply can't be changed after the handler has returned or the request has ended",
      );
  };
  const wrapped: OculusReply = Object.freeze({
    status(code: number) {
      check();
      if (!Number.isInteger(code) || code < 200 || code > 599) {
        throw new Error("status must be a whole number from 200 to 599");
      }
      void reply.code(code);
      return wrapped;
    },
    header(name: string, value: string) {
      check();
      const problem = replyHeaderProblem(name, value);
      if (problem !== undefined) throw new Error(problem);
      void reply.header(name, value);
      return wrapped;
    },
    type(contentType: string) {
      check();
      const problem = contentTypeProblem(contentType);
      if (problem !== undefined) throw new Error(problem);
      void reply.type(contentType);
      return wrapped;
    },
    setCookie(name: OculusCookieName, value: string, options?: CookieWriteOptions) {
      check();
      setOculusCookie(reply, name, value, options);
      return wrapped;
    },
    clearCookie(name: OculusCookieName) {
      check();
      clearOculusCookie(reply, name);
      return wrapped;
    },
  });
  return wrapped;
}

/** The frozen `config` a route is registered with; body.ts reads `oculus` from it. */
export function routeConfig(route: OculusRoute): { readonly oculus: OculusRouteConfig } {
  return Object.freeze({
    oculus: Object.freeze({
      form: route.form === true,
      credentials: route.credentials === true,
      ...(route.upload === undefined ? {} : { upload: true }),
      ...(route.formFiles === true ? { formFiles: true } : {}),
      ...(route.anyOrigin === true ? { anyOrigin: true } : {}),
      ...(route.imageService === true ? { imageService: true } : {}),
      ...(route.machine === true ? { machine: true } : {}),
    }),
  });
}

const ROUTE_METHODS_WITH_HEAD: ReadonlySet<string> = new Set([...ROUTE_METHODS, "HEAD"]);

/** Fastify's own keys on a route as onRoute sees it. */
const FASTIFY_ROUTE_KEYS: ReadonlySet<string> = new Set([
  "method",
  "url",
  "path",
  "routePath",
  "prefix",
  "handler",
  "config",
  "logLevel",
  "attachValidation",
  "bodyLimit",
  "onSend",
]);

/**
 * Why a route Fastify is about to add breaks the rules, or `undefined`.
 * Refused: a method other than ours (and HEAD), any option outside the set above (an error handler, hooks other
 * than Fastify's own HEAD `onSend`, a handler timeout, schemas, compilers,
 * constraints), a prefix, and a body limit other than the credentials limit
 * on a credentials route and none elsewhere.
 */
export function routeOptionsProblem(route: RouteOptions): string | undefined {
  // One method per route, one of ours, or the HEAD route Fastify adds for a GET.
  const method: unknown = route.method;
  if (typeof method !== "string" || !ROUTE_METHODS_WITH_HEAD.has(method)) {
    return "route method not allowed";
  }
  const upload = route.config?.oculus?.upload === true;
  for (const [key, value] of Object.entries(route)) {
    if (value === undefined) continue;
    // An upload route's own handler limit (server.ts UPLOAD_TIMEOUTS).
    if (key === "handlerTimeout" && upload && (route.method === "POST" || route.method === "PUT")) {
      if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 30 * 60_000) {
        return "an upload route's handler timeout is at most 30 minutes";
      }
      continue;
    }
    if (!FASTIFY_ROUTE_KEYS.has(key)) return `route option not allowed: ${key}`;
  }
  const prefix = (route as { prefix?: unknown }).prefix;
  if (prefix !== undefined && prefix !== "") return "route prefixes are not allowed";
  if (route.onSend !== undefined && route.method !== "HEAD") return "route hooks are not allowed";
  if (route.attachValidation === true) return "attachValidation is not allowed";
  const credentials = route.config?.oculus?.credentials === true;
  if (credentials ? route.bodyLimit !== CREDENTIALS_BODY_LIMIT : route.bodyLimit !== undefined) {
    return "routes can't choose their body limit";
  }
  return undefined;
}
