/**
 * The always-running app (S-186b, D-254): on shared hosting that offers
 * long-running Node.js apps (SiteGround's GoGeek plan allows ten, Site Tools
 * > Devs > Node.js), Oculus is built once and kept running, so a request no
 * longer pays for a new Node process and database connection (1 to 1.5 s
 * each, measured 2026-12-04).
 *
 * It answers only the PHP front (deploy/siteground/index.php): the front
 * still takes every web request and hands this app the same JSON it gives
 * `cgi.js` in one-request mode (D-222), over HTTP, with a shared token
 * (`OCULUS_ALWAYS_ON_TOKEN`, the same in both settings). Without the token
 * the app answers nothing but a 404, so its own address (a host's
 * temporary domain, a port another account on the server could reach) is
 * no way in.
 *
 * The front falls back to one-request mode whenever this app doesn't answer
 * with an envelope it processed (HTTP 200): not reachable, not ready, a
 * different Oculus version from the front's (an update half done), or a
 * different files folder. So the site never goes dark, and a request is
 * never answered by code that doesn't match the front's version.
 *
 * Built like one-request mode's server (`frontServerOptions`): no
 * housekeeping (the host's cron still runs `cgi-cron.js`), sign-in limits in
 * the database (D-236), passwords hashed on the main thread (D-241), the
 * writer check (D-067, D-226) before every request.
 *
 * Start: `node packages/api/dist/always-on.js` (settings from the
 * environment, and from `OCULUS_ENV_FILE` or `~/oculus.env` when readable;
 * the environment wins). Listens on `PORT` (a host's app manager), else on
 * 127.0.0.1 at `OCULUS_ALWAYS_ON_PORT`, else 3000; `OCULUS_ALWAYS_ON_HOST`
 * sets the address.
 */
import {
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { argon2OnMainThread } from "@oculus/core";
import { eadOnCallingThread } from "@oculus/service";
import { openDatabase, type Database } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { writerConnectionRefusal } from "./admin-cli.js";
import type { AdminFiles } from "./admin-files.js";
import { buildAdminServer, defaultLog } from "./admin-server.js";
import {
  METHODS,
  answerDirFor,
  answerWithServer,
  cgiLog,
  errorAnswer,
  frontServerEnv,
  frontServerOptions,
  requestBodyFile,
  type CgiAnswer,
  type CgiRequest,
} from "./cgi.js";
import { mailerFromEnv, type Mailer } from "./mail.js";
import { loadPathSites, pathSitesFromEnv, routePathSite, type PathSites } from "./path-sites.js";
import { phpLimitsFrom } from "./php-limits.js";
import { publicPoolOptions } from "./public-api.js";
import { PUBLIC_DATABASE_URL_ENV } from "./public-sites.js";
import type { SpooledBody } from "./spooled-body.js";
import { staffPoolOptions } from "./staff-pool.js";
import { parseEnvFile } from "./with-env.js";
import {
  ALWAYS_ON_ANSWER_PATH,
  ALWAYS_ON_HEALTH_PATH,
  ALWAYS_ON_TOKEN_HEADER,
  DEFAULT_ALWAYS_ON_PORT,
  RUNNING_ROOT,
  alwaysOnToken,
  codeVersionOf,
  filesIdOf,
  realpathOr,
  tokenMatches,
} from "./always-on-settings.js";

export * from "./always-on-settings.js";

/** Requests answered at once; more wait in Node's own queue of connections. */
const DEFAULT_MAX_AT_ONCE = 16;
/** The database connections the writer's pool keeps. */
const ALWAYS_ON_POOL_SIZE = 4;
/**
 * The largest envelope taken. The front spools any body over 256 KiB to a
 * file and sends its path (S-199, D-282), so an envelope is small; a larger
 * one (a front of another version) is answered 413 and the front falls back
 * to one-request mode. Sixteen at once stay a few MiB.
 */
export const DEFAULT_MAX_ENVELOPE_BYTES = 4 * 1024 * 1024;

/** What the front sends besides one-request mode's request: who it is. */
export interface AlwaysOnEnvelope extends CgiRequest {
  /** The front's own copy's commit (index.php reads `.git/HEAD`). */
  readonly frontVersion?: unknown;
  /** The front's files folder (`filesIdOf`). */
  readonly filesId?: unknown;
}

/**
 * A built server, kept for requests with the same PHP limits and the same
 * path sites; one no longer current closes once its last request is done.
 */
interface Built {
  readonly key: string;
  readonly app: Promise<FastifyInstance>;
  users: number;
  retired: boolean;
}

/**
 * How long the sites' stored public addresses (D-289) are trusted before
 * they are read again (S-234, D-310): one small query at most this often,
 * and at once after a change answered here.
 */
export const PATH_NAMES_TTL_MS = 5_000;

/** The path sites in force, and the server settings made from them. */
interface Names {
  readonly paths: PathSites | undefined;
  readonly serverEnv: Record<string, string | undefined>;
  readonly key: string;
}

export interface AlwaysOnOptions {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly token: string;
  /** This copy's commit (`codeVersionOf`); null refuses every request (the front falls back). */
  readonly version: string | null;
  /** Where the writer check's refusal and start-up problems go. */
  readonly err?: (line: string) => void;
  readonly maxEnvelopeBytes?: number;
  readonly maxAtOnce?: number;
  /** The admin's build, already read (tests); otherwise read from its folder. */
  readonly adminFiles?: AdminFiles;
  /** The clock, in milliseconds (tests). */
  readonly now?: () => number;
}

export interface AlwaysOn {
  /** The HTTP handler (for `createServer`). */
  readonly handle: (request: IncomingMessage, response: ServerResponse) => void;
  /** Requests being answered now. */
  readonly busy: () => number;
  /** Closes the built servers and the database pools. */
  readonly close: () => Promise<void>;
}

function send(response: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "content-length": String(Buffer.byteLength(text)),
  });
  response.end(text);
}

/**
 * Reads the request body up to `max` bytes; undefined when it is larger
 * (the rest is drained, so the connection can answer).
 */
async function readBody(request: IncomingMessage, max: number): Promise<Buffer | undefined> {
  const declared = Number(request.headers["content-length"] ?? "0");
  if (Number.isFinite(declared) && declared > max) return undefined;
  const chunks: Buffer[] = [];
  let size = 0;
  let over = false;
  for await (const chunk of request) {
    const piece = chunk as Buffer;
    size += piece.length;
    if (size > max) over = true;
    if (!over) chunks.push(piece);
  }
  return over ? undefined : Buffer.concat(chunks);
}

/**
 * The always-running app's request handling. The settings file is read
 * once: a change to it needs a restart (as `npm run admin`). The sites'
 * public addresses kept in Oculus (D-289) are read again every few seconds,
 * and at once after a change answered here, and the server is built again
 * when they differ (S-234, D-310).
 */
export function createAlwaysOn(options: AlwaysOnOptions): AlwaysOn {
  const env = options.env;
  const err =
    options.err ??
    ((line: string) => {
      process.stderr.write(`${line}\n`);
    });
  const maxEnvelope = options.maxEnvelopeBytes ?? DEFAULT_MAX_ENVELOPE_BYTES;
  const maxAtOnce = options.maxAtOnce ?? DEFAULT_MAX_AT_ONCE;
  // One request per process in one-request mode; here, the same reason
  // holds for every request: shared hosting may refuse a worker thread (D-241).
  argon2OnMainThread(true);
  // EAD files too, with smaller limits (S-174, D-272).
  eadOnCallingThread(true);
  const url = env.OCULUS_DATABASE_URL?.trim() ?? "";
  const now = options.now ?? Date.now;
  const envPaths: PathSites | undefined = pathSitesFromEnv(env);
  const namesOf = (paths: PathSites | undefined): Names => ({
    paths,
    serverEnv: frontServerEnv(env, paths),
    key: JSON.stringify(paths ?? null),
  });
  // The settings file's alone until the stored names are first read.
  let names: Names = namesOf(envPaths);
  let namesReadAt: number | undefined;
  let reading: { gen: number; result: Promise<{ names: Names; unread: boolean }> } | undefined;
  /** Bumped by a change answered here: a read begun before it doesn't count as fresh. */
  let namesGen = 0;
  let lastUnread = false;
  const db: Database | undefined =
    url === ""
      ? undefined
      : openDatabase(url, staffPoolOptions("oculus-always-on", ALWAYS_ON_POOL_SIZE));
  const publicUrl = env[PUBLIC_DATABASE_URL_ENV]?.trim() ?? "";
  const publicDb = publicUrl === "" ? undefined : openDatabase(publicUrl, publicPoolOptions());
  // The mail settings don't depend on the path sites' stand-ins.
  const mailer: Mailer = mailerFromEnv(names.serverEnv, { log: cgiLog });
  const ownFiles = (): string | null => filesIdOf(env.OCULUS_FILES_DIR);
  let built: Built | undefined;
  let inFlight = 0;
  const startedAt = new Date().toISOString();

  /**
   * The path sites now: the stored names read again when older than
   * `PATH_NAMES_TTL_MS` (one read at a time, shared by the requests that
   * wait for it). `unread` when they couldn't be read: the last ones known
   * are used, and the answer says nothing about who holds a name (S-233).
   */
  const currentNames = async (): Promise<{ names: Names; unread: boolean }> => {
    if (db === undefined) return { names, unread: false };
    if (namesReadAt !== undefined && now() - namesReadAt < PATH_NAMES_TTL_MS) {
      return { names, unread: lastUnread };
    }
    if (reading !== undefined) {
      if (reading.gen === namesGen) return reading.result;
      // A read begun before a change answered here: wait for it, then read again.
      await reading.result.catch(() => undefined);
      return currentNames();
    }
    const gen = namesGen;
    const result = (async () => {
      const failed = { unread: false };
      const paths = await loadPathSites(env, envPaths, db, (line) => {
        failed.unread = true;
        err(line);
      });
      if (!failed.unread) {
        const next = namesOf(paths);
        if (next.key !== names.key) names = next;
      }
      // Until the next read that works, answers say nothing about who holds
      // a name (S-233).
      lastUnread = failed.unread;
      if (gen === namesGen) namesReadAt = now();
      return { names, unread: failed.unread };
    })();
    const mine = { gen, result };
    reading = mine;
    void result
      .catch(() => undefined)
      .finally(() => {
        if (reading === mine) reading = undefined;
      });
    return mine.result;
  };

  /** Servers no longer current: each closes once its last request is done. */
  const retired = new Set<Built>();
  const closeOne = (one: Built): void => {
    retired.delete(one);
    void one.app.then((a) => a.close()).catch(() => undefined);
  };
  const retire = (old: Built): void => {
    old.retired = true;
    retired.add(old);
    if (old.users === 0) closeOne(old);
  };

  /** The server for these PHP limits and path sites, held until `release`. */
  const serverFor = (phpLimits: ReturnType<typeof phpLimitsFrom>, current: Names): Built => {
    const key = `${JSON.stringify(phpLimits ?? null)}|${current.key}`;
    if (built?.key === key) {
      built.users++;
      return built;
    }
    if (db === undefined) throw new Error("no database");
    // PHP's limits or the path sites changed: a new server for them; the
    // old one closes once the requests it is answering are done.
    const old = built;
    const app = buildAdminServer({
      ...frontServerOptions({
        db,
        serverEnv: current.serverEnv,
        mailer,
        phpLimits,
        paths: current.paths,
        publicDb,
      }),
      ...(options.adminFiles === undefined ? {} : { adminFiles: options.adminFiles }),
    });
    const next: Built = { key, app, users: 1, retired: false };
    built = next;
    if (old !== undefined) retire(old);
    // A failed build is tried again on the next request, not kept.
    app.catch(() => {
      if (built === next) built = undefined;
    });
    return next;
  };

  const release = (one: Built): void => {
    one.users--;
    if (one.retired && one.users === 0) closeOne(one);
  };

  const answer = async (
    envelope: AlwaysOnEnvelope,
    spooled: SpooledBody | undefined,
  ): Promise<CgiAnswer> => {
    const method = envelope.method.toUpperCase();
    if (!METHODS.has(method)) return errorAnswer(405, "Method not allowed");
    if (db === undefined) {
      return errorAnswer(503, "Oculus is not configured (OCULUS_DATABASE_URL is not set).");
    }
    let held: Built | undefined;
    try {
      // The sites' addresses as Oculus keeps them now (S-234, D-310).
      const { unread } = await currentNames();
      // The latest names (another request's read may have just finished):
      // the route and the server below are always made from the same ones.
      const current = names;
      const paths = current.paths;
      const route =
        paths === undefined
          ? ({ kind: "other" } as const)
          : routePathSite(paths, envelope.url, envelope.headers);
      if (route.kind === "redirect") {
        return {
          status: 308,
          headers: { location: route.location, "cache-control": "no-store" },
          body: "",
        };
      }
      held = serverFor(phpLimitsFrom(envelope.phpLimits), current);
      // The writer check (S-062, D-067) before every request, as in
      // one-request mode: anything the writer created since stops the site.
      const [refusal, app] = await Promise.all([writerConnectionRefusal(db, env), held.app]);
      if (refusal !== undefined) {
        err(`Oculus refused this request: ${refusal}`);
        return errorAnswer(503, "Oculus can't answer until its database account is fixed.");
      }
      const answered = await answerWithServer(
        app,
        paths,
        route,
        method,
        // Names that couldn't be read say nothing about who holds a name (S-233).
        unread ? { ...envelope, pathSiteMarks: false } : envelope,
        spooled,
        answerDirFor(envelope, env),
        env,
      );
      // A change answered here (a site's address among them, D-289): the
      // next request reads the names again, so the new address works at
      // once. Any change, refused or not: one small query, no more than the
      // writer check each request already runs.
      if (method !== "GET" && method !== "HEAD") {
        namesReadAt = undefined;
        namesGen++;
      }
      return answered;
    } catch (error) {
      defaultLog({
        event: "service_error",
        operation: "always-on",
        name: error instanceof Error ? error.name : "unknown",
      } as never);
      return errorAnswer(503, "Oculus could not answer this request.");
    } finally {
      if (held !== undefined) release(held);
    }
  };

  const handle = (request: IncomingMessage, response: ServerResponse): void => {
    void (async () => {
      const path = (request.url ?? "").split("?")[0];
      const known = path === ALWAYS_ON_ANSWER_PATH || path === ALWAYS_ON_HEALTH_PATH;
      // Nothing for anyone without the token: not even that this is Oculus.
      if (!known || !tokenMatches(options.token, request.headers[ALWAYS_ON_TOKEN_HEADER])) {
        request.resume();
        send(response, 404, { error: "not_found" });
        return;
      }
      if (path === ALWAYS_ON_HEALTH_PATH) {
        request.resume();
        send(response, 200, {
          oculus: "always-on",
          version: options.version,
          filesId: ownFiles(),
          startedAt,
          busy: inFlight,
        });
        return;
      }
      if (request.method !== "POST") {
        request.resume();
        send(response, 405, { error: "method_not_allowed" });
        return;
      }
      // Anything but a 200 tells the front nothing was done: it answers the
      // request itself, in one-request mode.
      if (inFlight >= maxAtOnce) {
        request.resume();
        send(response, 503, { error: "busy" });
        return;
      }
      inFlight++;
      try {
        const body = await readBody(request, maxEnvelope);
        if (body === undefined) {
          send(response, 413, { error: "too_large" });
          return;
        }
        let envelope: AlwaysOnEnvelope;
        try {
          const parsed: unknown = JSON.parse(body.toString("utf8"));
          if (
            typeof parsed !== "object" ||
            parsed === null ||
            typeof (parsed as { method?: unknown }).method !== "string" ||
            typeof (parsed as { url?: unknown }).url !== "string" ||
            typeof (parsed as { headers?: unknown }).headers !== "object" ||
            (parsed as { headers?: unknown }).headers === null
          ) {
            send(response, 400, { error: "bad_request" });
            return;
          }
          envelope = parsed as AlwaysOnEnvelope;
        } catch {
          send(response, 400, { error: "bad_request" });
          return;
        }
        // The same Oculus as the front, or none: an update switches the
        // front first, and this app follows when restarted.
        if (options.version === null || envelope.frontVersion !== options.version) {
          send(response, 409, { error: "version_mismatch" });
          return;
        }
        const files = ownFiles();
        if (files === null || envelope.filesId !== files) {
          send(response, 409, { error: "files_mismatch" });
          return;
        }
        // A body the front spooled to a file (S-199, D-282): one this app
        // can't open (another body folder, a failed check) is left to the
        // front's one-request mode, as anything else it can't take.
        const spooled = await requestBodyFile(envelope, env, err);
        if (spooled === "refused") {
          send(response, 409, { error: "body_file_unusable" });
          return;
        }
        try {
          send(response, 200, await answer(envelope, spooled));
        } finally {
          await spooled?.close();
        }
      } finally {
        inFlight--;
      }
    })().catch(() => {
      if (!response.headersSent) send(response, 500, { error: "internal_error" });
      else response.destroy();
    });
  };

  return {
    handle,
    busy: () => inFlight,
    close: async () => {
      const apps = [...[...retired].map((b) => b.app), ...(built === undefined ? [] : [built.app])];
      retired.clear();
      built = undefined;
      for (const app of apps) {
        await app.then((a) => a.close()).catch(() => undefined);
      }
      await mailer.close().catch(() => undefined);
      await Promise.allSettled([db?.close(), publicDb?.close()]);
    },
  };
}

/** The settings: the settings file's (when readable), then the environment's over them. */
export function alwaysOnEnv(
  processEnv: Readonly<Record<string, string | undefined>>,
): Record<string, string | undefined> {
  const file =
    nonEmpty(processEnv.OCULUS_ENV_FILE) ?? join(processEnv.HOME ?? homedir(), "oculus.env");
  let fromFile: Record<string, string> = {};
  try {
    fromFile = parseEnvFile(readFileSync(file, "utf8"));
  } catch {
    // No settings file: the environment alone (a host's own settings screen).
  }
  return { ...fromFile, ...processEnv };
}

function nonEmpty(value: string | undefined): string | undefined {
  const text = value?.trim() ?? "";
  return text === "" ? undefined : text;
}

/** Where the app listens: the host's `PORT`, else `OCULUS_ALWAYS_ON_PORT`, else 3000. */
export function alwaysOnPort(env: Readonly<Record<string, string | undefined>>): number {
  for (const raw of [env.PORT, env.OCULUS_ALWAYS_ON_PORT]) {
    const text = raw?.trim() ?? "";
    if (/^\d{1,5}$/.test(text) && Number(text) > 0 && Number(text) < 65536) return Number(text);
  }
  return DEFAULT_ALWAYS_ON_PORT;
}

/**
 * Restart on a new version: update.sh switches `~/oculus-app` to the other
 * copy and sends SIGHUP (or the link check notices within a minute). The app
 * stops taking requests, lets those in hand finish (up to 30 s), and starts
 * again from the link: in the same process where Node can (`process.execve`),
 * else it exits with 75 for the host's process manager to start it again.
 * Meanwhile the front answers in one-request mode.
 */
export function watchForNewVersion(input: {
  readonly appLink: string;
  readonly runningRoot: string;
  readonly onNewVersion: () => void;
  readonly everyMs?: number;
}): () => void {
  const startedFromLink = realpathOr(input.appLink) === input.runningRoot;
  if (!startedFromLink) return () => undefined;
  let done = false;
  const check = (): void => {
    if (done) return;
    if (realpathOr(input.appLink) !== input.runningRoot) {
      done = true;
      input.onNewVersion();
    }
  };
  const timer = setInterval(check, input.everyMs ?? 30_000);
  timer.unref();
  process.on("SIGHUP", check);
  return () => {
    done = true;
    clearInterval(timer);
    process.removeListener("SIGHUP", check);
  };
}

/** This process's id, for update.sh (mode 600; nothing else in it). */
/**
 * The file the app starts again from after an update (S-268 part b): the
 * one-file bundle `always-on.bundle.js` (written by `npm run build`) when it
 * is a real file no older than always-on.js, since Node then reads and
 * compiles one file instead of about 320; always-on.js otherwise (no bundle,
 * a bundle left from an older build, a link, or OCULUS_ALWAYS_ON_BUNDLE=off).
 * The host's own start command is not changed, so a bundle that fails to
 * start leaves the host starting always-on.js as before.
 */
export function alwaysOnRestartScript(
  distDir: string,
  env: Readonly<Record<string, string | undefined>>,
): string {
  const plain = join(distDir, "always-on.js");
  if ((env.OCULUS_ALWAYS_ON_BUNDLE ?? "").trim().toLowerCase() === "off") return plain;
  const bundle = join(distDir, "always-on.bundle.js");
  try {
    const b = lstatSync(bundle);
    if (!b.isFile()) return plain;
    if (b.mtimeMs < lstatSync(plain).mtimeMs) return plain;
    return bundle;
  } catch {
    return plain;
  }
}

export function writePidFile(path: string): void {
  try {
    writeFileSync(`${path}.next`, `${String(process.pid)}\n`, { mode: 0o600 });
    renameSync(`${path}.next`, path);
  } catch {
    // A home folder this app can't write (another container): update.sh says to restart it by hand.
  }
}

function removePidFile(path: string): void {
  try {
    if (readFileSync(path, "utf8").trim() === String(process.pid)) unlinkSync(path);
  } catch {
    // Already gone.
  }
}

function main(): void {
  const env = alwaysOnEnv(process.env);
  const token = alwaysOnToken(env);
  if ("problem" in token) {
    process.stderr.write(
      `Oculus's always-running app can't start: ${token.problem}. Set the same value in ~/oculus.env and in this app's settings (deploy/siteground/README.md).\n`,
    );
    process.exit(78);
  }
  const version = codeVersionOf(RUNNING_ROOT, env);
  if (version === null) {
    process.stderr.write(
      "Oculus's always-running app can't tell which version it is (no .git/HEAD and no OCULUS_VERSION); it will refuse requests and the site stays in one-request mode.\n",
    );
  }
  const alwaysOn = createAlwaysOn({ env, token: token.token, version });
  const server: Server = createServer(alwaysOn.handle);
  server.keepAliveTimeout = 5_000;
  server.requestTimeout = 600_000;
  const port = alwaysOnPort(env);
  // Loopback unless told otherwise, or the host gives the port (its own
  // proxy then reaches the app); the token guards it either way.
  const host =
    nonEmpty(env.OCULUS_ALWAYS_ON_HOST) ??
    (nonEmpty(env.PORT) === undefined ? "127.0.0.1" : undefined);
  const appLink = nonEmpty(env.OCULUS_APP_DIR) ?? join(env.HOME ?? homedir(), "oculus-app");
  // Where update.sh finds this app to ask it to restart (S-186d): only
  // when it runs in the same account, beside the settings file.
  const pidFile = join(env.HOME ?? homedir(), ".oculus-always-on.pid");
  const stop = async (code: number, again: boolean): Promise<void> => {
    server.close();
    removePidFile(pidFile);
    const until = Date.now() + 30_000;
    while (alwaysOn.busy() > 0 && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 200));
    }
    await alwaysOn.close();
    if (again) {
      const script = alwaysOnRestartScript(join(appLink, "packages", "api", "dist"), env);
      const execve = (
        process as { execve?: (file: string, args: string[], env: NodeJS.ProcessEnv) => never }
      ).execve;
      if (typeof execve === "function" && existsSync(script)) {
        try {
          execve.call(
            process,
            process.execPath,
            [process.execPath, ...process.execArgv, script],
            process.env,
          );
        } catch {
          // Not allowed here: exit, for the host to start it again.
        }
      }
    }
    process.exit(code);
  };
  watchForNewVersion({
    appLink,
    runningRoot: RUNNING_ROOT,
    onNewVersion: () => {
      process.stderr.write(
        "Oculus's always-running app: a new version is installed; restarting.\n",
      );
      void stop(75, true);
    },
  });
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => void stop(0, false));
  }
  server.listen(port, host, () => {
    writePidFile(pidFile);
    process.stderr.write(
      `Oculus's always-running app is listening on port ${String(port)} (version ${version ?? "unknown"}).\n`,
    );
  });
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  main();
}
