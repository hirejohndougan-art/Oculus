/**
 * The admin's one way to the server (D-073): a small fetch wrapper.
 *
 * - Same origin only (`credentials: "same-origin"`); the session cookie is
 *   HttpOnly and never read here.
 * - Every change carries `X-Oculus-CSRF`, the CSRF token of the current
 *   session, which the server serves only in same-origin `no-store` JSON
 *   replies (D-069). It is kept in this module's memory only, never in
 *   storage, and replaced whenever a reply carries a new one (a sign-in, a
 *   code, a switch of organization each make a new session token).
 * - `site` sends the working site in `X-Oculus-Site` (D-079).
 * - `ifMatch` sends `If-Match` for edits (D-079: `"v<version>"`), so an edit
 *   made on an old copy is refused with 412 instead of overwriting;
 *   `ifNoneMatch` sends `If-None-Match: *` for a first version, and
 *   `liveVersion` with it the live version a first draft was made from
 *   (`X-Oculus-Live-Version`, S-1459a).
 * - A reply `{ "error": code, ... }` becomes an `ApiError` carrying the
 *   status, the code and the rest of the body; nothing is retried here.
 *   A success that isn't JSON is a web host's own page, not an answer: an
 *   `ApiError` too (`unexpected_reply`, S-2010).
 * - `background` marks a read the person didn't ask for (polling, checking
 *   the session is still alive) with `X-Oculus-Background: 1`, so it isn't a
 *   use of the session and never holds off the idle limit (T-062, D-098).
 *   Every other request whose reply shows the server counted it (`countedUse`:
 *   a success, or a refusal made after the session was looked up) is a use:
 *   its send time goes to `onSessionUse` listeners (the idle timer), which
 *   is never later than the moment the server counted it.
 */

import { t } from "./i18n";
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly body: Readonly<Record<string, unknown>>;

  constructor(status: number, code: string, body: Readonly<Record<string, unknown>>) {
    super(code);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

let csrfToken: string | undefined;

/** Sets the CSRF token (from a reply that carries one), or forgets it. */
export function setCsrfToken(token: string | null | undefined): void {
  csrfToken = typeof token === "string" && token !== "" ? token : undefined;
}

/** The current CSRF token (tests). */
export function currentCsrfToken(): string | undefined {
  return csrfToken;
}

export interface RequestOptions {
  readonly method?: "GET" | "POST" | "PUT" | "DELETE";
  readonly body?: unknown;
  /** The version an edit started from: sent as `If-Match: "v<n>"`. */
  readonly ifMatch?: number;
  /** The tag an identifier type edit started from: sent as `If-Match: "t-<tag>"` (T-047a). */
  readonly ifMatchTag?: string;
  /** A site's design drafts' tag (S-413, D-423): sent as `If-Match: "<tag>"`. */
  readonly ifMatchDraft?: string;
  /** A first change of something with no version yet: sent as `If-None-Match: *`. */
  readonly ifNoneMatch?: boolean;
  /** The live version a first draft was made from (0: none yet): `X-Oculus-Live-Version`. */
  readonly liveVersion?: number | undefined;
  /** The working site (D-079's `X-Oculus-Site`), for the staff API. */
  readonly site?: string;
  readonly signal?: AbortSignal;
  /** A read that isn't a use of the session (GET only; T-062, D-098). */
  readonly background?: boolean;
  /**
   * The CSRF token to send instead of the current one: signing out after
   * the screen has already forgotten the session (T-062).
   */
  readonly csrfToken?: string;
  /**
   * A file sent as the whole body (`application/octet-stream`, its name
   * percent-encoded in `X-Oculus-File-Name`), for upload routes that answer
   * JSON without progress (T-059c4's EAD import). Not with `body`.
   */
  readonly file?: { readonly content: Blob; readonly name: string };
}

/**
 * Whether a reply shows that the server looked the session up with a use
 * (T-062, D-098): every success, and every refusal but those made before
 * the session was read or meaning there is none (401; a CSRF or Origin
 * refusal; a malformed request, `400 bad_request`; a rate limit, which the
 * sign-in routes apply before the session; a server failure). Erring
 * towards "not counted" only makes this tab's timer end sooner than the
 * server's, never later.
 */
export function countedUse(status: number, code: string | undefined): boolean {
  if (status >= 200 && status < 300) return true;
  if (status < 400 || status >= 500) return false;
  if (status === 401 || status === 429) return false;
  if (status === 403 && (code === "csrf_failed" || code === "cross_origin")) return false;
  if (status === 400 && code === "bad_request") return false;
  return true;
}

type UseListener = (sentAt: number) => void;
const useListeners = new Set<UseListener>();

/**
 * Calls `listener` with the send time (`Date.now()`) of every request that
 * counted as a use of the session. Returns the way to stop.
 */
export function onSessionUse(listener: UseListener): () => void {
  useListeners.add(listener);
  return () => {
    useListeners.delete(listener);
  };
}

type RefusalListener = (error: ApiError, path: string) => void;
const refusalListeners = new Set<RefusalListener>();

/**
 * Calls `listener` with every refusal the server gives a request that isn't
 * a background read (S-099: the frame asks which sites are locked again,
 * since a site locked a moment ago answers like one that isn't there).
 * Not for a request that never reached the server. Returns the way to stop.
 */
export function onRefusal(listener: RefusalListener): () => void {
  refusalListeners.add(listener);
  return () => {
    refusalListeners.delete(listener);
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Picks up a CSRF token from a reply (`csrfToken`, or `session.csrfToken`). */
function rememberCsrf(body: unknown): void {
  if (!isRecord(body)) return;
  if (typeof body.csrfToken === "string") setCsrfToken(body.csrfToken);
  const session = body.session;
  if (isRecord(session) && typeof session.csrfToken === "string") {
    setCsrfToken(session.csrfToken);
  }
}

/** The JSON in a reply's text: `null` for no text, `undefined` for text that isn't JSON. */
function readJson(text: string): unknown {
  if (text === "") return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Tells the listeners of a request that counted as a use of the session. */
function reportUse(sentAt: number): void {
  for (const listener of [...useListeners]) listener(sentAt);
}

let lastTrouble = "";

/** The last refusal or failure, as its status and code only, for a ticket's technical details (S-3310). */
export function lastError(): string {
  return lastTrouble;
}

/** Tells the listeners of a refusal. */
function reportRefusal(refusal: ApiError, path: string): void {
  lastTrouble = `${String(refusal.status)} ${refusal.code}`;
  for (const listener of [...refusalListeners]) {
    try {
      listener(refusal, path);
    } catch {
      // A listener's own failure never changes what the caller is told.
    }
  }
}

/**
 * A success whose body isn't JSON didn't come from Oculus: a web host's own
 * page ("checking your browser", a maintenance page) sent with 200 or 202.
 * Nothing was saved or read, so it is never taken for an answer (S-2010).
 */
function notOurs(status: number): ApiError {
  return new ApiError(status, "unexpected_reply", {});
}

/** Sends one request to the API and returns its JSON body, or throws an `ApiError`. */
export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (!path.startsWith("/api/")) throw new Error("api() reaches /api/ paths only");
  const file = options.file;
  if (file !== undefined && options.body !== undefined)
    throw new Error("a body or a file, not both");
  const method =
    options.method ?? (options.body === undefined && file === undefined ? "GET" : "POST");
  const headers: Record<string, string> = { accept: "application/json" };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (file !== undefined) {
    headers["content-type"] = "application/octet-stream";
    headers["x-oculus-file-name"] = encodeURIComponent(file.name);
  }
  const csrf = options.csrfToken ?? csrfToken;
  if (method !== "GET" && csrf !== undefined) headers["x-oculus-csrf"] = csrf;
  if (options.ifMatch !== undefined) headers["if-match"] = `"v${String(options.ifMatch)}"`;
  if (options.ifMatchTag !== undefined) {
    if (!/^[A-Za-z0-9_-]{32}$/.test(options.ifMatchTag)) throw new Error("not a type tag");
    headers["if-match"] = `"t-${options.ifMatchTag}"`;
  }
  if (options.ifMatchDraft !== undefined) {
    if (!/^d(-[a-z_]+\.\d+)*$/.test(options.ifMatchDraft)) throw new Error("not a draft tag");
    headers["if-match"] = `"${options.ifMatchDraft}"`;
  }
  if (options.ifNoneMatch === true) headers["if-none-match"] = "*";
  if (options.liveVersion !== undefined) {
    headers["x-oculus-live-version"] = String(options.liveVersion);
  }
  if (options.site !== undefined) headers["x-oculus-site"] = options.site;
  const background = options.background === true;
  if (background) {
    if (method !== "GET") throw new Error("only a read can be background");
    headers["x-oculus-background"] = "1";
  }
  const sentAt = Date.now();
  let response: Response;
  let text: string;
  try {
    response = await fetch(path, {
      method,
      headers,
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      ...(file === undefined ? {} : { body: file.content }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    // The connection can also drop part way through the answer.
    text = await response.text();
  } catch {
    throw new ApiError(0, "network_error", {});
  }
  const body = readJson(text);
  if (response.ok && body === undefined) throw notOurs(response.status);
  const record = isRecord(body) ? body : {};
  const code = typeof record.error === "string" ? record.error : undefined;
  if (!background && countedUse(response.status, code)) reportUse(sentAt);
  if (!response.ok) {
    const refusal = new ApiError(response.status, code ?? "unexpected_reply", record);
    if (!background) reportRefusal(refusal, path);
    throw refusal;
  }
  rememberCsrf(body);
  return body as T;
}

/**
 * Reads a file the API serves (a GET, or a POST with a JSON body) and returns it as a `Blob`, or
 * throws an `ApiError` as `api` does, so a screen can say a refusal in words
 * instead of the browser saving the JSON refusal as the file (S-153). Uses
 * of the session and refusals are reported as `api` reports them.
 */
export async function apiFile(
  path: string,
  options: {
    readonly type?: string;
    /** A JSON body to POST instead of a GET, for files made from a request (T-143c's report CSV). */
    readonly body?: unknown;
    /** The working site (D-079's `X-Oculus-Site`). */
    readonly site?: string;
  } = {},
): Promise<Blob> {
  if (!path.startsWith("/api/")) throw new Error("apiFile() reaches /api/ paths only");
  const post = options.body !== undefined;
  const headers: Record<string, string> = { accept: "*/*" };
  if (post) {
    headers["content-type"] = "application/json";
    if (csrfToken !== undefined) headers["x-oculus-csrf"] = csrfToken;
  }
  if (options.site !== undefined) headers["x-oculus-site"] = options.site;
  const sentAt = Date.now();
  let response: Response;
  try {
    response = await fetch(path, {
      method: post ? "POST" : "GET",
      headers,
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      ...(post ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch {
    throw new ApiError(0, "network_error", {});
  }
  if (response.ok) {
    reportUse(sentAt);
    let bytes: ArrayBuffer;
    try {
      bytes = await response.arrayBuffer();
    } catch {
      throw new ApiError(0, "network_error", {});
    }
    return new Blob([bytes], { type: options.type ?? "application/octet-stream" });
  }
  const body = readJson(await response.text().catch(() => ""));
  const record = isRecord(body) ? body : {};
  const code = typeof record.error === "string" ? record.error : undefined;
  if (countedUse(response.status, code)) reportUse(sentAt);
  const refusal = new ApiError(response.status, code ?? "unexpected_reply", record);
  reportRefusal(refusal, path);
  throw refusal;
}

/** A plain sentence for an error code the screens don't handle themselves. */
export function problemText(error: unknown): string {
  if (!(error instanceof ApiError)) return t("admin.root.api.something_went_wrong_try_again");
  switch (error.code) {
    case "network_error":
      return t("admin.root.api.oculus_couldn_t_be_reached_check");
    case "rate_limited":
      return t("admin.root.api.too_many_tries_from_here_in");
    case "throttled": {
      const seconds = Number(error.body.retryAfterSeconds);
      return Number.isFinite(seconds) && seconds > 0
        ? t("admin.root.api.too_many_tries_wait_seconds_and", { seconds: waitText(seconds) })
        : t("admin.root.api.too_many_tries_wait_a_little");
    }
    case "unavailable":
    case "retry":
    case "timeout":
    case "busy":
      return t("admin.root.api.oculus_is_busy_just_now_try");
    case "unauthenticated":
      return t("admin.root.api.your_sign_in_has_ended_sign");
    case "reauthentication_required":
      return t("admin.root.api.for_safety_this_needs_a_fresh");
    case "reauthentication_asked":
      // A wizard that shows the re-entry form itself (T-187), then asks to save again.
      return t("admin.root.api.enter_your_password_again_in_the");
    case "csrf_failed":
    case "cross_origin":
      return t("admin.root.api.this_page_is_out_of_date");
    default:
      return t("admin.root.api.something_went_wrong_try_again");
  }
}

/** The server's own words for what is wrong (each issue's message), or `problemText`. */
export function serverWords(error: unknown): string {
  const issues = error instanceof ApiError && error.status === 422 ? error.body.issues : undefined;
  if (Array.isArray(issues)) {
    const words = issues
      .map((i: unknown) =>
        typeof i === "object" && i !== null ? (i as { message?: unknown }).message : undefined,
      )
      .filter((m): m is string => typeof m === "string" && m !== "");
    if (words.length > 0) return [...new Set(words)].slice(0, 5).join(" ");
  }
  return problemText(error);
}

/** "about 2 minutes", "15 seconds". */
export function waitText(seconds: number): string {
  if (seconds < 60) return t("admin.root.api.seconds_seconds", { seconds: Math.ceil(seconds) });
  const minutes = Math.ceil(seconds / 60);
  return t("admin.root.api.about_n_minutes", { minutes });
}

export interface UploadOptions {
  /**
   * The record's version the upload starts from: `If-Match: "v<n>"`. Left
   * out where the route takes none (an accession's deed files, T-066a; a site's logo, T-079c).
   */
  readonly ifMatch?: number;
  /** The working site (`X-Oculus-Site`); left out for the organization's accessions. */
  readonly site?: string;
  /** Called as bytes go out. */
  readonly onProgress?: (sent: number, total: number) => void;
  /** Aborting cancels the upload (`ApiError` with code `cancelled`). */
  readonly signal?: AbortSignal;
  /**
   * Claude's upload, which the person confirmed (T-107b, D-211): sent with
   * `X-Oculus-Assistant: 1`, so the server holds it to the person's Claude level.
   */
  readonly assistant?: boolean;
}

const SIMPLE_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;

/**
 * Uploads one file's bytes (M-002, D-086) to an upload route, with
 * progress: `XMLHttpRequest`, since `fetch` reports no upload progress.
 * The body is the file as it is, `application/octet-stream`; its name goes
 * percent-encoded in `X-Oculus-File-Name` and the browser's guess at its
 * type in `X-Oculus-File-Type` (a hint only: the server sniffs the bytes).
 * Same origin, the CSRF header and `If-Match`, as `api()`.
 */
export function uploadFile<T>(path: string, file: File, options: UploadOptions): Promise<T> {
  if (!path.startsWith("/api/")) throw new Error("uploadFile() reaches /api/ paths only");
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let sentAt = Date.now();
    xhr.open("POST", path);
    xhr.setRequestHeader("accept", "application/json");
    xhr.setRequestHeader("content-type", "application/octet-stream");
    if (csrfToken !== undefined) xhr.setRequestHeader("x-oculus-csrf", csrfToken);
    if (options.ifMatch !== undefined) {
      xhr.setRequestHeader("if-match", `"v${String(options.ifMatch)}"`);
    }
    if (options.site !== undefined) xhr.setRequestHeader("x-oculus-site", options.site);
    if (options.assistant === true) xhr.setRequestHeader("x-oculus-assistant", "1");
    xhr.setRequestHeader("x-oculus-file-name", encodeURIComponent(file.name));
    const type = file.type.toLowerCase();
    if (SIMPLE_TYPE.test(type)) xhr.setRequestHeader("x-oculus-file-type", type);
    xhr.upload.onprogress = (event) => {
      options.onProgress?.(event.loaded, event.lengthComputable ? event.total : file.size);
    };
    const abort = () => {
      xhr.abort();
    };
    options.signal?.addEventListener("abort", abort, { once: true });
    const done = () => {
      options.signal?.removeEventListener("abort", abort);
    };
    xhr.onabort = () => {
      done();
      reject(new ApiError(0, "cancelled", {}));
    };
    xhr.onerror = () => {
      done();
      reject(new ApiError(0, "network_error", {}));
    };
    xhr.onload = () => {
      done();
      const body = readJson(xhr.responseText);
      const record = isRecord(body) ? body : {};
      const code = typeof record.error === "string" ? record.error : undefined;
      const ok = xhr.status >= 200 && xhr.status <= 299;
      if (ok && body === undefined) {
        reject(notOurs(xhr.status));
        return;
      }
      // An upload is the person's use of the session and is refused as any
      // other request is (a site locked meanwhile, S-099): said the same way.
      if (countedUse(xhr.status, code)) reportUse(sentAt);
      if (!ok) {
        const refusal = new ApiError(xhr.status, code ?? "unexpected_reply", record);
        reportRefusal(refusal, path);
        reject(refusal);
        return;
      }
      resolve(body as T);
    };
    if (options.signal?.aborted === true) {
      reject(new ApiError(0, "cancelled", {}));
      return;
    }
    sentAt = Date.now();
    xhr.send(file);
  });
}
