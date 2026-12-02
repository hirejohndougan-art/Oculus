/**
 * One request at a time (shared hosting, e.g. SiteGround): for hosts that
 * forbid a program from opening a network port, so `npm run admin` can't
 * listen. A PHP front controller (deploy/siteground/index.php) starts this
 * file once per web request, writes the request to its standard input as one
 * JSON object, and sends back the JSON answer this writes to standard output.
 * The server is built, answers through Fastify's `inject` (no port), and is
 * closed again.
 *
 * Request (stdin):  { method, url, headers, body (base64), remoteAddress, https }
 * Answer (stdout):  { status, headers, body (base64) }
 *
 * The background jobs (cleanup, two-step alert notices) are off here; the
 * host's cron runs them with `cgi-cron.js` instead.
 *
 * Known gaps of this mode (BUILT, NOT REVIEWED — John, 2026-12-01): anything
 * the server keeps in memory between requests starts empty each time, the
 * sign-in rate limits included; every request pays the server's start-up.
 */
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { openDatabase } from "@oculus/db";
import { buildAdminServer, defaultLog } from "./admin-server.js";
import { mailerFromEnv, type Mailer } from "./mail.js";
import { PUBLIC_DATABASE_URL_ENV } from "./public-sites.js";
import { publicPoolOptions } from "./public-api.js";

export interface CgiRequest {
  readonly method: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  /** Base64; empty for none. */
  readonly body?: string;
  /** The client's address as the web server saw it. */
  readonly remoteAddress?: string;
  /** Whether the client used HTTPS. */
  readonly https?: boolean;
}

export interface CgiAnswer {
  readonly status: number;
  readonly headers: Record<string, string | string[]>;
  readonly body: string;
}

type InjectMethod = "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS";
const METHODS = new Set<string>(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

function errorAnswer(status: number, text: string): CgiAnswer {
  return {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
    body: Buffer.from(text).toString("base64"),
  };
}

/** Answers one request with a freshly built server, then closes it. */
export async function answerCgiRequest(
  request: CgiRequest,
  env: Readonly<Record<string, string | undefined>>,
): Promise<CgiAnswer> {
  const method = request.method.toUpperCase();
  if (!METHODS.has(method)) return errorAnswer(405, "Method not allowed");
  const url = env.OCULUS_DATABASE_URL;
  if (url === undefined || url.trim() === "") {
    return errorAnswer(503, "Oculus is not configured (OCULUS_DATABASE_URL is not set).");
  }
  // The PHP front sits in front of this process like a proxy on loopback.
  const serverEnv: Record<string, string | undefined> = {
    OCULUS_TRUSTED_PROXY: "loopback",
    ...env,
  };
  const db = openDatabase(url, { applicationName: "oculus-cgi", max: 2 });
  const publicUrl = env[PUBLIC_DATABASE_URL_ENV];
  const publicDb =
    publicUrl !== undefined && publicUrl.trim() !== ""
      ? openDatabase(publicUrl, publicPoolOptions())
      : undefined;
  let mailer: Mailer | undefined;
  let app: Awaited<ReturnType<typeof buildAdminServer>> | undefined;
  try {
    mailer = mailerFromEnv(serverEnv, { log: defaultLog });
    app = await buildAdminServer({
      db,
      env: serverEnv,
      logger: false,
      mailer,
      log: defaultLog,
      housekeeping: false,
      ...(publicDb === undefined ? {} : { publicDb, countsDb: db, oaiDb: db }),
    });
    const headers: Record<string, string> = { ...request.headers };
    if (request.remoteAddress !== undefined) headers["x-forwarded-for"] = request.remoteAddress;
    headers["x-forwarded-proto"] = request.https === false ? "http" : "https";
    const body =
      request.body === undefined || request.body === ""
        ? undefined
        : Buffer.from(request.body, "base64");
    const reply = await app.inject({
      method: method as InjectMethod,
      url: request.url,
      headers,
      remoteAddress: "127.0.0.1",
      ...(body === undefined ? {} : { payload: body }),
    });
    const outHeaders: Record<string, string | string[]> = {};
    for (const [name, value] of Object.entries(reply.headers)) {
      if (value === undefined) continue;
      outHeaders[name] = Array.isArray(value) ? value.map(String) : String(value);
    }
    return {
      status: reply.statusCode,
      headers: outHeaders,
      body: reply.rawPayload.toString("base64"),
    };
  } catch (error) {
    defaultLog({
      event: "service_error",
      operation: "cgi",
      name: error instanceof Error ? error.name : "unknown",
    } as never);
    return errorAnswer(503, "Oculus could not answer this request.");
  } finally {
    await app?.close().catch(() => undefined);
    await mailer?.close().catch(() => undefined);
    await Promise.allSettled([db.close(), publicDb?.close()]);
  }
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
  let answer: CgiAnswer;
  try {
    const request = JSON.parse(await readStdin()) as CgiRequest;
    answer = await answerCgiRequest(request, process.env);
  } catch {
    answer = errorAnswer(400, "Bad request");
  }
  process.stdout.write(JSON.stringify(answer));
  // Workers or timers left by a build must not keep the PHP request waiting.
  process.exit(0);
}
