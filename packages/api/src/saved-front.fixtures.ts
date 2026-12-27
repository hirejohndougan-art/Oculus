/**
 * The whole path a visitor's page takes on shared hosting, for the second
 * check of saved copies (S-1004) and for the kept pictures (S-996): PHP's own
 * little web server runs deploy/siteground/index.php, which hands what it
 * can't answer itself to a real Oculus kept running, over a real database.
 * Every value is invented.
 */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { csrfTokenFor, newSiteId, type UserId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  sql,
  writeOaiStamps,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer, type AdminServerOptions } from "./admin-server.js";
import { answerWithServer, type CgiRequest } from "./cgi.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { pathSitesFromEnv, routePathSite, withPathSites } from "./path-sites.js";
import { CSRF_HEADER } from "./staff-api.js";
import {
  actorOf,
  atLocalHour,
  fullSession,
  makeWorld,
  ok,
  type World,
} from "./staff-api.fixtures.js";

const INDEX = fileURLToPath(new URL("../../../deploy/siteground/index.php", import.meta.url));
export const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const TOKEN = "t".repeat(48);

export function hasPhpCurl(): boolean {
  try {
    return execFileSync("php", ["-r", "echo function_exists('curl_init') ? 'y' : 'n';"], {
      encoding: "utf8",
    }).startsWith("y");
  } catch {
    return false;
  }
}

export interface FrontReply {
  readonly status: number;
  readonly body: string;
  readonly headers: Headers;
  /** Whether index.php answered it from a saved page. */
  readonly saved: boolean;
}

export interface SavedFront {
  readonly w: World;
  /** The settings the server was built with. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** public_html. */
  readonly web: string;
  readonly as: { readonly organizationId: World["a"]; readonly actor: ReturnType<typeof actorOf> };
  /** A visitor's request, through index.php. */
  ask(
    uri: string,
    headers?: Readonly<Record<string, string>>,
    method?: string,
  ): Promise<FrontReply>;
  /** A signed-in person's change, through index.php. */
  staff(
    user: UserId,
    method: "GET" | "POST" | "PUT" | "DELETE",
    uri: string,
    body?: unknown,
    headers?: Readonly<Record<string, string>>,
  ): Promise<FrontReply>;
  /** The saved pages of a site now. */
  pages(name?: string): string[];
  /** Runs before Oculus answers the next request asking for this address, once. */
  during(uri: string, run: () => Promise<void>): void;
  /** The requests Oculus itself was asked, by address, since the last look. */
  asked(): string[];
  close(): Promise<void>;
}

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}
async function onServer(statement: string, role: string): Promise<void> {
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, statement, role));
  } finally {
    await server.close();
  }
}
const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createNetServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        resolve(typeof address === "object" && address !== null ? address.port : 0);
      });
    });
  });

/** The first site at /archives/ and the second at /library/, of one organization. */
export async function makeSavedFront(
  options: {
    readonly env?: Readonly<Record<string, string>>;
    readonly server?: Partial<AdminServerOptions>;
    /** Serve the Subjects page's stored counts (S-1310): it needs the counts' connection. */
    readonly counts?: boolean;
  } = {},
): Promise<SavedFront> {
  const w = await makeWorld();
  await atLocalHour(w.db, w.a, 9);
  const role = `oculus_front_reader_${newSiteId().slice(0, 8)}`;
  await onServer("CREATE ROLE %I LOGIN", role);
  await w.db.transaction((q) => grantPublicReaderRole(q, role));
  const url = new URL(w.testDb.url);
  url.username = role;
  const reader: Database = openDatabase(url.toString(), { max: 4 });
  const home = mkdtempSync(join(tmpdir(), "oculus-front-"));
  const web = join(home, "www", "site", "public_html");
  const files = join(home, "files");
  const admin = join(home, "admin");
  for (const dir of [web, files, join(admin, "assets"), join(home, ".git")]) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(join(admin, "index.html"), "<!doctype html><title>Oculus admin</title>");
  writeFileSync(join(home, ".git", "HEAD"), `${"a".repeat(40)}\n`);
  writeFileSync(join(web, "index.php"), readFileSync(INDEX));
  writeFileSync(
    join(home, "router.php"),
    `<?php\n$_SERVER['HTTPS'] = 'on';\nrequire '${web}/index.php';\n`,
  );
  const port = await freePort();
  const origin = `https://127.0.0.1:${String(port)}`;
  const env: Record<string, string | undefined> = {
    NODE_ENV: "development",
    OCULUS_ORIGINS: origin,
    OCULUS_ADMIN_ORIGIN: origin,
    OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
    OCULUS_PATH_SITES: `archives=${w.a1},library=${w.a2}`,
    OCULUS_FILES_DIR: files,
    OCULUS_WEB_DIR: web,
    OCULUS_TRUSTED_PROXY: "loopback",
    ...options.env,
  };
  const paths = pathSitesFromEnv(env);
  if (paths === undefined) throw new Error("no path sites");
  const app: FastifyInstance = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: withPathSites(env, paths),
    adminFiles: loadAdminFiles(admin),
    log: () => undefined,
    warn: () => undefined,
    housekeeping: false,
    ...(options.counts === true ? { countsDb: w.db } : {}),
    ...options.server,
  });

  const asked: string[] = [];
  const waiting = new Map<string, () => Promise<void>>();
  // The always-running app's answers (always-on.ts), with no checks of its own.
  const bridge: Server = createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const request = JSON.parse(Buffer.concat(chunks).toString("utf8")) as CgiRequest;
      asked.push(request.url);
      const route = routePathSite(paths, request.url, request.headers);
      const run = waiting.get(request.url);
      const answer =
        route.kind === "redirect"
          ? { status: 308, headers: { location: route.location }, body: "" }
          : await answerWithServer(
              app,
              paths,
              route,
              request.method,
              request,
              undefined,
              undefined,
              env,
            );
      // The page is drawn: whatever happens now, it is already old.
      if (run !== undefined) {
        waiting.delete(request.url);
        await run();
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(answer));
    })().catch((error: unknown) => {
      res.writeHead(500);
      res.end(String(error));
    });
  });
  await new Promise<void>((resolve) => bridge.listen(0, "127.0.0.1", resolve));
  const at = bridge.address();
  const bridgePort = typeof at === "object" && at !== null ? at.port : 0;
  writeFileSync(
    join(home, "oculus.env"),
    [
      "OCULUS_NODE_BIN='/bin/false'",
      `OCULUS_APP_DIR='${home}'`,
      `OCULUS_FILES_DIR='${files}'`,
      `OCULUS_WEB_DIR='${web}'`,
      `OCULUS_ALWAYS_ON_URL='http://127.0.0.1:${String(bridgePort)}'`,
      `OCULUS_ALWAYS_ON_TOKEN='${TOKEN}'`,
      "",
    ].join("\n"),
  );
  const php: ChildProcess = spawn(
    "php",
    ["-S", `127.0.0.1:${String(port)}`, "-t", web, join(home, "router.php")],
    {
      stdio: "ignore",
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", PHP_CLI_SERVER_WORKERS: "6" },
      detached: true,
    },
  );

  const ask: SavedFront["ask"] = async (uri, headers = {}, method = "GET") => {
    const reply = await fetch(`http://127.0.0.1:${String(port)}${uri}`, {
      method,
      redirect: "manual",
      headers: { accept: "text/html,*/*;q=0.8", "user-agent": FIREFOX, ...headers },
    });
    return {
      status: reply.status,
      body: await reply.text(),
      headers: reply.headers,
      saved: reply.headers.get("x-oculus-saved") === "1",
    };
  };
  for (let i = 0; ; i++) {
    try {
      await ask("/health");
      break;
    } catch (error) {
      if (i > 100) throw error;
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  asked.length = 0;

  const as = { organizationId: w.a, actor: actorOf(w.root) };
  for (const template of ["t-object", "t-asset"]) {
    ok(
      await w.service.saveDublinCoreMapping(
        as,
        template,
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
  }
  const tokens = new Map<UserId, string>();
  return {
    w,
    env,
    web,
    as,
    ask,
    async staff(user, method, uri, body, headers = {}) {
      const token = tokens.get(user) ?? (await fullSession(w.db, user, w.a)).token;
      tokens.set(user, token);
      const raw = body instanceof Uint8Array;
      const reply = await fetch(`http://127.0.0.1:${String(port)}${uri}`, {
        method,
        redirect: "manual",
        headers: {
          accept: "application/json",
          origin,
          cookie: `${OCULUS_COOKIES.session}=${token}`,
          [CSRF_HEADER]: csrfTokenFor(token) ?? "",
          ...(body === undefined
            ? {}
            : { "content-type": raw ? "application/octet-stream" : "application/json" }),
          ...headers,
        },
        ...(body === undefined ? {} : { body: raw ? Buffer.from(body) : JSON.stringify(body) }),
      });
      return {
        status: reply.status,
        body: await reply.text(),
        headers: reply.headers,
        saved: reply.headers.get("x-oculus-saved") === "1",
      };
    },
    pages(name = "archives") {
      try {
        return readdirSync(join(web, "oculus-cache", name, "card", "page"));
      } catch {
        return [];
      }
    },
    during(uri, run) {
      waiting.set(uri, run);
    },
    asked: () => asked.splice(0),
    async close() {
      try {
        if (php.pid !== undefined) process.kill(-php.pid);
      } catch {
        // Gone already.
      }
      await new Promise((resolve) => {
        bridge.close(resolve);
        bridge.closeAllConnections();
      });
      await app.close();
      await reader.close();
      await w.db.close();
      await w.testDb.drop();
      await onServer("DROP ROLE IF EXISTS %I", role);
      rmSync(home, { recursive: true, force: true });
    },
  };
}

/** Lists these published records on the site's Browse page, as the background pass would. */
export async function listOnBrowse(front: SavedFront, ids: readonly string[]): Promise<void> {
  const { w } = front;
  await writeOaiStamps(w.db, w.a, w.a1, new Map(ids.map((id) => [id, "e".repeat(64)])));
}
