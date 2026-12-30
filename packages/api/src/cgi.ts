/**
 * One request at a time (shared hosting, e.g. SiteGround): for hosts that
 * forbid a program from opening a network port, so `npm run admin` can't
 * listen. A PHP front controller (deploy/siteground/index.php) starts this
 * file once per web request, writes the request to its standard input as one
 * JSON object, and sends back the JSON answer this writes to standard output.
 * The server is built, answers through Fastify's `inject` (no port), and is
 * closed again.
 *
 * Request (stdin):  { method, url, headers, body (base64) or bodyFile, remoteAddress, https, phpLimits }
 * Answer (stdout):  { status, headers, body (base64) or bodyFile }
 *
 * A body over 256 KiB comes as `bodyFile` instead of `body`: the path of a
 * file index.php spooled it to, which is checked and streamed into the
 * route, never read whole (S-199, D-282, spooled-body.ts). Likewise, when
 * the front says `answerToFile`, an answer's body over 256 KiB is written to
 * a file in the same folder and its path given as `bodyFile`; index.php
 * sends it a piece at a time and deletes it. Since S-224 (D-312) such an
 * answer is written to that file as the route makes it (a stored file
 * streamed from the file store), never collected whole in Node first.
 *
 * The background jobs (cleanup, two-step alert notices) are off here; the
 * host's cron runs them with `cgi-cron.js` instead.
 *
 * Like `npm run admin` and `cgi-cron.js`, every request refuses to answer
 * unless `OCULUS_DATABASE_URL` connects as the plain writer D-067 asks for
 * (`writerConnectionRefusal`): the check runs alongside the server's build,
 * so it adds one query's time, not a round of its own (D-225). The reason
 * goes to standard error (the host's log), never to the browser.
 *
 * The start-up warning that no virus scanner is set up is left to
 * `cgi-cron.js`, which says it each run: said here, it would go to the log
 * with every page (D-225).
 *
 * Known gaps of this mode (BUILT, NOT REVIEWED — John, 2026-12-01): anything
 * the server keeps in memory between requests starts empty each time, the
 * sign-in rate limits included; every request pays the server's start-up.
 */
import { realpathSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import type { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import { argon2OnMainThread } from "@oculus/core";
import { eadOnCallingThread } from "@oculus/service";
import { pathToFileURL } from "node:url";
import { openDatabase, recordProblem, type Database, type DatabaseOptions } from "@oculus/db";
import { writerConnectionRefusal } from "./admin-cli.js";
import { loadAdminFilesFor } from "./admin-files.js";
import {
  DEFAULT_ADMIN_DIR,
  buildAdminServer,
  defaultLog,
  type AdminServerOptions,
} from "./admin-server.js";
import { pathOf } from "./paths.js";
import { MAIL_WAIT_MS, mailerFromEnv, type Mailer } from "./mail.js";
import {
  loadPathSites,
  pathSitesFromEnv,
  replaceStandIns,
  isRootRobots,
  rewriteAnswer,
  rootRobotsTxt,
  routePathSite,
  withPathSites,
  type PathRoute,
  type PathSites,
} from "./path-sites.js";
import { PUBLIC_DATABASE_URL_ENV } from "./public-sites.js";
import { phpLimitsFrom, type PhpLimits } from "./php-limits.js";
import {
  PATH_SITE_HEADER,
  STATIC_MARK_HEADER,
  CARD_COPY_HEADER,
  UNCHANGED_HEADER,
  isAtItsVersion,
  HIT_KEEP_HEADER,
  PAGE_COPY_HEADER,
  PAGE_KEEP_HEADER,
  cardCopiesDir,
  clearCardCopies,
  isStrayRequest,
  VERSIONED_CACHE_CONTROL,
  pathSiteMark,
  staticMarkOf,
} from "./static-cache.js";
import { publicPoolOptions } from "./public-api.js";
import {
  INLINE_BODY_BYTES,
  bodyDirOf,
  openSpooledBody,
  spoolAnswer,
  takeAnswer,
  AnswerTooLarge,
  type SpooledBody,
  type TakenAnswer,
} from "./spooled-body.js";
import type { ApiLogRecord } from "./staff-api.js";
import { CGI_POOL_SIZE, staffPoolOptions } from "./staff-pool.js";

/**
 * The request's writer pool: the staff pool's time limits (S-063), so one
 * stuck lock or runaway statement ends this request with `503 timeout`
 * instead of holding the host's process (S-063 review: this entry point,
 * added after S-063, had none).
 */
export function cgiPoolOptions(): DatabaseOptions {
  return staffPoolOptions("oculus-cgi", CGI_POOL_SIZE);
}

export interface CgiRequest {
  readonly method: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  /** Base64; empty for none. */
  readonly body?: string;
  /**
   * The body spooled to a file by index.php (S-199, D-282): its path, in
   * the body folder. Never together with `body`.
   */
  readonly bodyFile?: unknown;
  /**
   * The front sends a large answer's body from a file (S-199, D-282): its
   * body folder, from an index.php that does; when it is this process's
   * too, an answer over 256 KiB comes back as `CgiAnswer.bodyFile`, never
   * base64 in the JSON.
   */
  readonly answerToFile?: unknown;
  /** The client's address as the web server saw it. */
  readonly remoteAddress?: string;
  /** Whether the client used HTTPS. */
  readonly https?: boolean;
  /** PHP's limits, as index.php read them (T-111g); checked before use. */
  readonly phpLimits?: unknown;
  /**
   * The front takes `x-oculus-path-site` off and keeps its copies by it
   * (S-233, D-310); only then is it set, so an older index.php never sends
   * it on to a browser.
   */
  readonly pathSiteMarks?: unknown;
  /** The front saves whole pages (S-1004): it takes `PAGE_KEEP_HEADER` off and keeps the copy. */
  readonly pageCopies?: unknown;
  /** True when the front keeps a counted page's messages for the background job (S-1428). */
  readonly keepsHits?: unknown;
  /** The front keeps its copies for an answer with `UNCHANGED_HEADER` and takes it off (S-1425). */
  readonly unchangedMarks?: unknown;
  /**
   * S-560: set by index.php when the one-file bundle died without an answer
   * and this run of the unbundled files is answering the same request again;
   * the number is the bundle's exit status. Recorded as a problem, so a
   * system manager sees that the bundle is off.
   */
  readonly bundleFailed?: unknown;
}

export interface CgiAnswer {
  readonly status: number;
  readonly headers: Record<string, string | string[]>;
  readonly body: string;
  /** The body in a file of the body folder instead (`answerToFile`); `body` is then empty. */
  readonly bodyFile?: string;
}

type InjectMethod = "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS";
export const METHODS: ReadonlySet<string> = new Set<string>([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
]);

/**
 * What a visitor reads when an answer is too large to send back inline and
 * there is no file to put it in (S-438, D-422).
 */
export const TOO_LARGE_TO_SEND =
  "This file is too large to send just now. Please try again later, or ask the archive for a copy.";

export function errorAnswer(status: number, text: string): CgiAnswer {
  return {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
    body: Buffer.from(text).toString("base64"),
  };
}

/** Start-up warnings that last until someone acts: `cgi-cron.js` gives them each run instead. */
const SAID_BY_CRON: ReadonlySet<string> = new Set([
  "files_not_scanned",
  "files_shared_or_restored",
]);

/**
 * The log for one request: everything but the start-up records above (D-225,
 * S-3373), which every page would add again until the log held little else.
 */
export function cgiLog(record: ApiLogRecord): void {
  if (record.event === "startup_warning" && SAID_BY_CRON.has(record.code ?? "")) return;
  defaultLog(record);
}

/**
 * The server's settings behind the PHP front: it sits in front like a proxy
 * on loopback, and path sites' stand-in origins are added (D-230).
 */
export function frontServerEnv(
  env: Readonly<Record<string, string | undefined>>,
  paths: PathSites | undefined,
): Record<string, string | undefined> {
  return {
    OCULUS_TRUSTED_PROXY: "loopback",
    ...(paths === undefined ? env : withPathSites(env, paths)),
  };
}

/**
 * The server behind the PHP front, as one-request mode builds it and the
 * always-running app (S-186b) too: no housekeeping (the host's cron runs it),
 * the limits that must hold across requests in the database (D-236), PHP's
 * upload limits (D-245).
 */
export function frontServerOptions(input: {
  readonly db: Database;
  readonly serverEnv: Readonly<Record<string, string | undefined>>;
  readonly mailer: Mailer;
  readonly phpLimits: PhpLimits | undefined;
  readonly paths: PathSites | undefined;
  readonly publicDb: Database | undefined;
}): AdminServerOptions {
  const { db, paths, phpLimits, publicDb } = input;
  return {
    db,
    env: input.serverEnv,
    logger: false,
    mailer: input.mailer,
    log: cgiLog,
    warn: () => undefined,
    servingMode: "one-request",
    housekeeping: false,
    // PHP's limits cap uploads first here (T-111g, D-245).
    ...(phpLimits === undefined ? {} : { phpLimits }),
    ...(paths === undefined
      ? {}
      : { publicAddress: (origin: string) => replaceStandIns(paths, origin) }),
    ...(publicDb === undefined ? {} : { publicDb, countsDb: db, oaiDb: db }),
  };
}

/**
 * S-560: the one-file bundle died without an answer and index.php answered
 * again with the unbundled files: one problem in the list (the same one each
 * time, counted), with the exit status as its code. Best effort: never
 * keeps the request from being answered.
 */
export async function recordBundleFailure(db: Database, exit: unknown): Promise<void> {
  if (typeof exit !== "number" || !Number.isInteger(exit) || exit < -1 || exit > 255) return;
  try {
    await recordProblem(db, {
      source: "server",
      place: "cgi.bundle.js gave no answer",
      errorName: "BundleNoAnswer",
      errorCode: `exit_${String(exit)}`,
    });
  } catch {
    // The list is a help, not a need.
  }
}

/**
 * How long "send me a link for a new password" is held here (S-1410): long
 * enough to hand one email to a mail server that answers, and the same for
 * every address. An email that takes longer is lost, as the log then says;
 * waiting for it would tell an address with an account from one without.
 */
export const RESET_HOLD_MS = 8_000;

/** Answers one request with a freshly built server, then closes it. */
export async function answerCgiRequest(
  request: CgiRequest,
  env: Readonly<Record<string, string | undefined>>,
  /** Where the writer check's refusal goes; default: standard error. */
  err: (line: string) => void = (line) => {
    process.stderr.write(`${line}
`);
  },
  /** The built admin's files (tests); default: the ones this request could need, from its folder. */
  adminFiles?: AdminServerOptions["adminFiles"],
): Promise<CgiAnswer> {
  // One request per process: password hashing on this thread, never a
  // worker thread, whose V8 shared hosting may refuse memory for (D-241).
  argon2OnMainThread(true);
  // EAD files too, with smaller limits (S-174, D-272).
  eadOnCallingThread(true);
  const method = request.method.toUpperCase();
  if (!METHODS.has(method)) return errorAnswer(405, "Method not allowed");
  const url = env.OCULUS_DATABASE_URL;
  if (url === undefined || url.trim() === "") {
    return errorAnswer(503, "Oculus is not configured (OCULUS_DATABASE_URL is not set).");
  }
  // Public sites at a path on the admin's host (D-230): checked first, and a
  // bare `/<name>` is sent on to `/<name>/` before anything is built.
  let envPaths: PathSites | undefined;
  try {
    envPaths = pathSitesFromEnv(env);
  } catch (error) {
    err(`Oculus refused this request: ${error instanceof Error ? error.message : "bad settings"}`);
    return errorAnswer(503, "Oculus can't answer until its settings are fixed.");
  }
  // Both pools before anything is asked of them: nothing connects yet, and an
  // address the driver can't use is the settings' fault, never the visitor's
  // (S-1542: it was answered "400 Bad request", with nothing in the log).
  let db: Database;
  let publicDb: Database | undefined;
  try {
    db = openDatabase(url, cgiPoolOptions());
    const publicUrl = env[PUBLIC_DATABASE_URL_ENV];
    if (publicUrl !== undefined && publicUrl.trim() !== "") {
      publicDb = openDatabase(publicUrl, publicPoolOptions());
    }
  } catch (error) {
    // The message never shows a value (S-017).
    err(`Oculus refused this request: ${error instanceof Error ? error.message : "bad settings"}`);
    return errorAnswer(503, "Oculus can't answer until its settings are fixed.");
  }
  // With the names kept in Oculus (S-197, D-289): one small query.
  const names = { unread: false };
  const paths = await loadPathSites(env, envPaths, db, (line) => {
    names.unread = true;
    err(line);
  });
  const route: PathRoute =
    paths === undefined ? { kind: "other" } : routePathSite(paths, request.url, request.headers);
  if (route.kind === "redirect") {
    await db.close().catch(() => undefined);
    return {
      status: 308,
      headers: { location: route.location, "cache-control": "no-store" },
      body: "",
    };
  }
  await recordBundleFailure(db, request.bundleFailed);
  const serverEnv = frontServerEnv(env, paths);
  // A spooled body (S-199, D-282): checked and opened before the server is built.
  const spooled = await requestBodyFile(request, env, err);
  if (spooled === "refused") {
    await db.close().catch(() => undefined);
    return errorAnswer(503, "Oculus could not read this request's body.");
  }
  const phpLimits = phpLimitsFrom(request.phpLimits);
  let mailer: Mailer | undefined;
  let app: Awaited<ReturnType<typeof buildAdminServer>> | undefined;
  try {
    const madeMailer = mailerFromEnv(serverEnv, { log: cgiLog });
    mailer = madeMailer;
    // Only the admin's own pages come from its build (S-1423): a public
    // site's request reads none of it.
    const adminPart = () =>
      adminFiles ??
      (route.kind === "site"
        ? new Map()
        : loadAdminFilesFor(DEFAULT_ADMIN_DIR, pathOf(request.url)));
    // Read inside the build, so a missing admin build never hides the refusal below.
    const build = async () =>
      buildAdminServer({
        ...frontServerOptions({ db, serverEnv, mailer: madeMailer, phpLimits, paths, publicDb }),
        signIn: { resetHoldMs: RESET_HOLD_MS },
        endsWithAnswer: true,
        // The address asked below, as `answerRouted` asks it (S-1423).
        onlyFor: route.kind === "site" ? route.url : request.url,
        adminFiles: adminPart(),
      });
    // The writer check (S-062, D-067) alongside the build: one query's time.
    const [refusal, built] = await Promise.allSettled([writerConnectionRefusal(db, env), build()]);
    if (built.status === "fulfilled") app = built.value;
    // The refusal first, even if the build failed too.
    if (refusal.status === "fulfilled" && refusal.value !== undefined) {
      err(`Oculus refused this request: ${refusal.value}`);
      return errorAnswer(503, "Oculus can't answer until its database account is fixed.");
    }
    // Never answer unchecked.
    if (refusal.status === "rejected") throw refusal.reason;
    if (built.status === "rejected") throw built.reason;
    if (app === undefined) throw new Error("The server was not built.");
    return await answerWithServer(
      app,
      paths,
      route,
      method,
      // Names that couldn't be read say nothing about who holds a name (S-233).
      names.unread ? { ...request, pathSiteMarks: false } : request,
      spooled,
      answerDirFor(request, env),
    );
  } catch (error) {
    defaultLog({
      event: "service_error",
      operation: "cgi",
      name: error instanceof Error ? error.name : "unknown",
    } as never);
    return errorAnswer(503, "Oculus could not answer this request.");
  } finally {
    await spooled?.close();
    await app?.close().catch(() => undefined);
    // The outbox ends with this process: what the request handed it goes
    // first (S-1410). Not for a password link: its answer has waited already,
    // and more would show that there was an email to send.
    // Nor is that one kept for later: keeping it would take time too.
    // The path as the server reads it: `/api/password-reset#x` was answered as
    // this address but not held as it, so its time told who has an account (S-1543).
    if (pathOf(request.url) === "/api/password-reset") {
      await mailer?.close().catch(() => undefined);
    } else {
      await mailer?.flush(MAIL_WAIT_MS);
      // One the mail server didn't take is tried again by the cron run (S-1412).
      await mailer
        ?.close(async (left) => (await import("./mail-later.js")).keepForLater(db, env, left))
        .catch(() => undefined);
    }
    await Promise.allSettled([db.close(), publicDb?.close()]);
  }
}

/**
 * The request's spooled body (S-199, D-282), opened: undefined when the
 * body came inline (or there is none), "refused" when `bodyFile` is given
 * but fails a check (or comes with an inline body too); the reason goes to
 * `err` (the host's log), never the path.
 */
export async function requestBodyFile(
  request: Pick<CgiRequest, "body" | "bodyFile">,
  env: Readonly<Record<string, string | undefined>>,
  err: (line: string) => void,
): Promise<SpooledBody | "refused" | undefined> {
  if (request.bodyFile === undefined || request.bodyFile === null) return undefined;
  if (request.body !== undefined && request.body !== "") {
    err("Oculus refused a request: it had a body and a body file.");
    return "refused";
  }
  const opened = await openSpooledBody(request.bodyFile, bodyDirOf(env));
  if (!opened.ok) {
    err(`Oculus refused a request's body file: ${opened.reason}.`);
    return "refused";
  }
  return opened.body;
}

/**
 * One request answered by a built server: what cgi.ts does once the server
 * is built and checked, shared with the always-running app (S-186b), which
 * builds its server once. Path sites (D-230) are routed and rewritten here,
 * and a public site's fixed files are marked for the web server's copy
 * (S-186a, D-254, `staticMarkOf`).
 */
export async function answerWithServer(
  app: FastifyInstance,
  paths: PathSites | undefined,
  route: PathRoute,
  method: string,
  request: CgiRequest,
  spooled?: SpooledBody,
  answerDir?: string,
  /** The settings (`OCULUS_WEB_DIR`, S-258); default this process's. */
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<CgiAnswer> {
  let unchanged = false;
  try {
    const answer = await answerRouted(app, paths, route, method, request, spooled, answerDir);
    const { [UNCHANGED_HEADER]: mark, ...headers } = answer.headers;
    unchanged = mark === "1";
    return unchanged && request.unchangedMarks !== true ? { ...answer, headers } : answer;
  } finally {
    // S-258 (D-390): any change takes the web server's card copies away
    // once Oculus has finished it (its transaction committed), whatever
    // happens to the PHP front meanwhile; index.php also does, around it.
    if (!unchanged && !isStrayRequest(request.url, method)) {
      const web = cardCopiesDir(env);
      if (web !== undefined) clearCardCopies(web);
    }
  }
}

async function answerRouted(
  app: FastifyInstance,
  paths: PathSites | undefined,
  route: PathRoute,
  method: string,
  request: CgiRequest,
  /** The body spooled to a file (S-199, D-282), already opened; then `request.body` is unused. */
  spooled?: SpooledBody,
  /** The body folder, when a large answer may go back in a file (`answerToFile`). */
  answerDir?: string,
): Promise<CgiAnswer> {
  // The admin host's own robots.txt gathers the sites' (S-173): crawlers
  // read only the root one, never /<name>/robots.txt.
  if (
    paths !== undefined &&
    route.kind === "other" &&
    (method === "GET" || method === "HEAD") &&
    isRootRobots(request.url)
  ) {
    const perSite = [];
    for (const site of paths.sites) {
      const one = await app.inject({
        method: "GET",
        url: "/robots.txt",
        headers: { host: new URL(site.standIn).host, "x-forwarded-proto": "https" },
        remoteAddress: "127.0.0.1",
      });
      // A site that doesn't answer (locked, unknown) is left out, never guessed.
      if (one.statusCode === 200) perSite.push({ site, text: one.body });
    }
    const text = rootRobotsTxt(paths, perSite);
    return {
      status: 200,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "public, max-age=3600",
        "x-content-type-options": "nosniff",
      },
      body: method === "HEAD" ? "" : Buffer.from(text).toString("base64"),
    };
  }
  let headers: Record<string, string> =
    route.kind === "site" ? { ...route.headers } : { ...request.headers };
  if (request.remoteAddress !== undefined) headers["x-forwarded-for"] = request.remoteAddress;
  headers["x-forwarded-proto"] = request.https === false ? "http" : "https";
  let body: Buffer | Readable | undefined;
  if (spooled !== undefined) {
    // Streamed from the file a piece at a time, never read whole (S-199):
    // its length is the file's, whatever the client said.
    body = spooled.stream;
    const kept = Object.entries(headers).filter(([name]) => {
      const lower = name.toLowerCase();
      return lower !== "content-length" && lower !== "transfer-encoding";
    });
    headers = { ...Object.fromEntries(kept), "content-length": String(spooled.size) };
  } else if (request.body !== undefined && request.body !== "") {
    body = Buffer.from(request.body, "base64");
  }
  const injectOptions = {
    method: method as InjectMethod,
    url: route.kind === "site" ? route.url : request.url,
    headers,
    remoteAddress: "127.0.0.1",
    ...(body === undefined ? {} : { payload: body }),
  };
  let taken: TakenAnswer;
  // The answer is read as Oculus makes it (S-224, D-312): with a folder
  // from the front, past 256 KiB it is written straight to a file, never
  // collected whole here; a text answer a path site's addresses are
  // rewritten in is still read whole. Without a folder (or a file) it is
  // kept in memory only up to MAX_INLINE_ANSWER_BYTES (S-438, D-422).
  const reply = await app.inject({ ...injectOptions, payloadAsStream: true });
  const status = reply.statusCode;
  const rawHeaders = reply.headers;
  try {
    taken = await takeAnswer(
      reply.stream(),
      answerDir,
      paths !== undefined && mayBeRewritten(rawHeaders),
    );
  } catch (error) {
    // The answer file failed (a full disk) or the stream did: end the
    // route's side too, so a stored file's stream (its descriptor and
    // download slot) isn't held until the download deadline in the
    // always-running app, whose server stays up (S-224 review).
    (reply.raw.res as { destroy?: (error?: Error) => void }).destroy?.();
    if (error instanceof AnswerTooLarge) {
      // Refused plainly, never a 502 from a process the host stopped (S-438).
      defaultLog({
        event: "service_error",
        operation: "cgi_answer",
        name: "answer_too_large",
      } as never);
      return errorAnswer(503, TOO_LARGE_TO_SEND);
    }
    throw error;
  }
  const replyHeaders: Record<string, string | string[]> = {};
  for (const [name, value] of Object.entries(rawHeaders)) {
    if (value === undefined) continue;
    replyHeaders[name] = Array.isArray(value) ? value.map(String) : String(value);
  }
  // A public site's fixed file, marked before its rewriting: its version is
  // of the bytes Oculus sent (S-186a, D-254). An answer already in a file is
  // never a versioned one (those are text, read whole above); a fixed one
  // needs only its first bytes.
  const mark =
    route.kind === "site"
      ? staticMarkOf({
          method,
          url: route.url,
          status,
          headers: replyHeaders,
          body: taken.kind === "bytes" ? taken.body : taken.head,
        })
      : undefined;
  // A file at its own version is kept by the browser for good, whether or not
  // the web server may keep a copy of it (S-1290: not a locked site's look).
  const versioned =
    mark === "versioned" ||
    mark === "style" ||
    (route.kind === "site" &&
      method === "GET" &&
      status === 200 &&
      taken.kind === "bytes" &&
      !Object.keys(replyHeaders).some((name) => name.toLowerCase() === "set-cookie") &&
      isAtItsVersion(route.url, taken.body));
  // Only the marks decide the web server's copy, whatever the server said.
  const outHeaders: Record<string, string | string[]> = {};
  for (const [name, value] of Object.entries(replyHeaders)) {
    const lower = name.toLowerCase();
    if (lower === STATIC_MARK_HEADER || lower === PATH_SITE_HEADER || lower === CARD_COPY_HEADER) {
      continue;
    }
    // A page the front may save (S-1004): told only to a front that saves
    // pages, as its own header; an older one gets the page alone.
    if (lower === PAGE_KEEP_HEADER) continue;
    if (lower === PAGE_COPY_HEADER) {
      if (mark === "page" && request.pageCopies === true) outHeaders[PAGE_KEEP_HEADER] = value;
      continue;
    }
    // Told only to a front that keeps a page's messages (S-1428).
    if (lower === HIT_KEEP_HEADER && request.keepsHits !== true) continue;
    if (versioned && lower === "cache-control") continue;
    outHeaders[name] = value;
  }
  if (mark !== undefined && (mark !== "page" || request.pageCopies === true)) {
    outHeaders[STATIC_MARK_HEADER] = mark;
  }
  // Which site holds this name now, for the web server's copies (S-233,
  // D-310): index.php keeps them by it and clears them when it changes;
  // "none" when the request was routed and no path site holds its path.
  if (request.pathSiteMarks === true) {
    outHeaders[PATH_SITE_HEADER] = route.kind === "site" ? pathSiteMark(route.site) : "none";
  }
  if (versioned) outHeaders["cache-control"] = VERSIONED_CACHE_CONTROL;
  const whole = taken.kind === "bytes" ? taken.body : Buffer.alloc(0);
  const answer =
    paths === undefined
      ? { status, headers: outHeaders, body: whole }
      : rewriteAnswer(paths, route.kind === "site" ? route.site : undefined, {
          status,
          headers: outHeaders,
          body: whole,
        });
  // Already in a file (S-224): only its headers were rewritten (an empty
  // body is left as it is). index.php sets the length from the file.
  if (taken.kind === "file") {
    return { status: answer.status, headers: answer.headers, body: "", bodyFile: taken.path };
  }
  // A large answer (a PDF, a scan) goes back in a file the front sends a
  // piece at a time (S-199, D-282); inline if the file can't be written.
  if (answerDir !== undefined && answer.body.length > INLINE_BODY_BYTES) {
    const bodyFile = await spoolAnswer(answerDir, answer.body);
    if (bodyFile !== undefined) {
      return { status: answer.status, headers: answer.headers, body: "", bodyFile };
    }
  }
  return {
    status: answer.status,
    headers: answer.headers,
    body: answer.body.toString("base64"),
  };
}

/**
 * Whether a path site's addresses may be rewritten in this answer
 * (`rewriteAnswer`): any text (HTML, CSS, scripts, JSON, XML), or an answer
 * with no type. Such an answer is read whole; a file (a PDF, a picture, a
 * download) never is (S-224). Kept wider than `rewriteAnswer`'s own test,
 * so nothing it would change is ever left in a file unrewritten.
 */
export function mayBeRewritten(
  headers: Readonly<Record<string, string | number | string[] | undefined>>,
): boolean {
  let type: string | undefined;
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() === "content-type" && value !== undefined) {
      type = (Array.isArray(value) ? value.join(",") : String(value)).toLowerCase();
    }
  }
  if (type === undefined) return true;
  const bare = type.split(";")[0]?.trim() ?? "";
  if (bare === "" || bare.startsWith("text/")) return true;
  return /json|xml|javascript|ecmascript|html|css/.test(bare);
}

/**
 * The body folder for a request's answer: only when its front takes answers
 * in a file and names the same body folder as this process's (an
 * always-running app with other settings answers inline instead, never in a
 * file the front would refuse).
 */
export function answerDirFor(
  request: Pick<CgiRequest, "answerToFile">,
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const own = bodyDirOf(env);
  const front = request.answerToFile;
  if (typeof front !== "string" || !isAbsolute(front) || !isAbsolute(own)) return undefined;
  return resolve(front) === resolve(own) ? own : undefined;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  let request: CgiRequest | undefined;
  try {
    request = JSON.parse(await readStdin()) as CgiRequest;
  } catch {
    // Not a request: 400 below.
  }
  let answer: CgiAnswer;
  try {
    answer =
      typeof request?.url === "string" && typeof request.method === "string"
        ? await answerCgiRequest(request, process.env)
        : errorAnswer(400, "Bad request");
  } catch (error) {
    // Oculus's own fault, never the visitor's: said in the log and answered
    // so that a search robot comes back (S-1542).
    process.stderr.write(
      `Oculus could not answer this request: ${error instanceof Error ? error.name : "unknown"}\n`,
    );
    answer = errorAnswer(503, "Oculus could not answer this request.");
  }
  // Exit only once the whole answer has reached the pipe: PHP reads it
  // through one, and Node writes to pipes in pieces, so exiting straight
  // after write() cut every answer over 64 KiB short (the admin's script,
  // a 502 and a blank page).
  await new Promise<void>((resolve) => {
    process.stdout.write(JSON.stringify(answer), () => {
      resolve();
    });
  });
  // Workers or timers left by a build must not keep the PHP request waiting.
  process.exit(0);
}
