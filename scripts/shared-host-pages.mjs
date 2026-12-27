// How long the main pages and tasks take on a shared host, on this computer
// (review run 3): the real front (deploy/siteground/index.php) run by PHP,
// which starts Node once for every request it can't answer from a copy
// (one-request mode), held to what the Society's plan allows one process
// (measured on the live account, 2026-12-25): 2,025,138 KB of memory, 120
// seconds of processor time and 4,096 open files; and at most 80 processes
// and threads, which are counted, not enforced (the build machine is root).
//
//   npm run build && node scripts/shared-host-pages.mjs [--records 1000] [--times 7] [--cores 2]
//
// Next to each time it prints what the request asked the database (how many
// statements, and their time) and the most memory Node used. Everything is
// invented, in a throwaway PostgreSQL, and deleted at the end. It is not
// SiteGround: read the numbers against each other, not as the live site's.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { Buffer } from "node:buffer";
import {
  copyFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { clearInterval, setInterval } from "node:timers";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { HOST_LIMIT_KB } from "./many-pages.mjs";
import { findPostgresBin, startTestDatabase } from "./test-database.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = join(ROOT, "packages", "api", "src", "shared-host-pages.fixtures.ts");
const AGENT = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";

/** `--name value`, a whole number. */
export function optionsFrom(args) {
  const number = (name, or, most) => {
    const at = args.indexOf(`--${name}`);
    if (at < 0) return or;
    const value = Number(args[at + 1]);
    if (!Number.isInteger(value) || value < 1 || value > most) {
      throw new Error(`--${name} is a whole number from 1 to ${String(most)}.`);
    }
    return value;
  };
  return {
    records: number("records", 1000, 100_000),
    times: number("times", 7, 100),
    cores: number("cores", 1, 64),
  };
}

/** The statements PostgreSQL logged in `text`, and their time together in ms. */
export function statementsIn(text) {
  let count = 0;
  let ms = 0;
  for (const line of text.split("\n")) {
    const found = /duration: ([\d.]+) ms {2}(statement|parse|bind|execute)\b/.exec(line);
    if (found === null) continue;
    ms += Number(found[1]);
    if (found[2] === "statement" || found[2] === "execute") count += 1;
  }
  return { count, ms };
}

export const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;

const freePort = () =>
  new Promise((done, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });

/** A real photograph-sized JPEG, drawn by PHP. */
function drawnJpeg(file) {
  execFileSync("php", [
    "-r",
    `$i=imagecreatetruecolor(1600,1200);for($n=0;$n<900;$n++){imagefilledellipse($i,mt_rand(0,1600),mt_rand(0,1200),mt_rand(9,200),mt_rand(9,200),mt_rand(0,0xffffff));}imagejpeg($i,$argv[1],85);`,
    file,
  ]);
  return readFileSync(file);
}

/** Every process and thread started under `pid`. */
function threadsUnder(pid) {
  const parents = new Map();
  for (const name of readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const stat = readFileSync(`/proc/${name}/stat`, "utf8");
      const rest = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      parents.set(Number(name), { parent: Number(rest[1]), threads: Number(rest[17]) });
    } catch {
      // Ended meanwhile.
    }
  }
  let total = 0;
  for (const [id, one] of parents) {
    for (let at = id; at > 1; at = parents.get(at)?.parent ?? 0) {
      if (at === pid) {
        total += one.threads;
        break;
      }
    }
  }
  return total;
}

export async function measurePages(options, say = console.log) {
  if (!existsSync(join(ROOT, "packages/api/dist/cgi.bundle.js"))) {
    throw new Error("Build first: npm run build");
  }
  const bin = findPostgresBin();
  if (bin === undefined) throw new Error("PostgreSQL isn't installed here.");
  const database = startTestDatabase({ bin });
  process.env.OCULUS_TEST_DATABASE_URL = database.url;
  const home = mkdtempSync(join(tmpdir(), "oculus-shared-pages-"));
  // Beside the packages, so the bundled fixtures find them.
  const bundled = join(
    ROOT,
    "packages/api/dist",
    `shared-host-pages.${randomBytes(4).toString("hex")}.mjs`,
  );
  let php;
  let host;
  try {
    const { build } = await import("esbuild");
    await build({
      entryPoints: [FIXTURES],
      outfile: bundled,
      bundle: true,
      platform: "node",
      format: "esm",
      packages: "external",
      logLevel: "error",
      tsconfigRaw: "{}",
      // Everything but the fixtures themselves is the built server's own copy.
      plugins: [
        {
          name: "built",
          setup(on) {
            on.onResolve({ filter: /^\.\.?\// }, (found) =>
              found.path.endsWith(".fixtures.js") || found.kind === "entry-point"
                ? undefined
                : {
                    path: resolve(found.resolveDir, found.path).replace("/src/", "/dist/"),
                    external: true,
                  },
            );
          },
        },
      ],
    });
    const { inventedHost, FAKE_TEST_SECRET_KEY } = await import(pathToFileURL(bundled).href);
    const { csrfTokenFor } = await import("@oculus/core");
    const { openDatabase, sql } = await import("@oculus/db");
    const filesDir = join(home, "oculus-files");
    mkdirSync(filesDir, { mode: 0o700 });
    const picture = drawnJpeg(join(home, "drawn.jpg"));
    say(`Making ${String(options.records)} invented records…`);
    host = await inventedHost({
      filesDir,
      records: options.records,
      pictureEvery: 3,
      // A few bytes of its own, so each is another file.
      jpeg: (n) => Buffer.concat([picture, Buffer.from(`<!-- ${String(n)} -->`)]),
    });
    const superuser = openDatabase(database.url, { max: 1 });
    await superuser.execute(sql`ALTER SYSTEM SET log_min_duration_statement = 0`);
    await superuser.execute(sql`SELECT pg_reload_conf()`);
    await superuser.close();
    const pgLog = join(database.dir, "server.log");

    const web = join(home, "www", "oculus", "public_html");
    mkdirSync(web, { recursive: true });
    copyFileSync(join(ROOT, "deploy/siteground/index.php"), join(web, "index.php"));
    // Node with its peak memory noted, once a run.
    const used = join(home, "used.txt");
    const node = join(home, "node");
    writeFileSync(
      node,
      `#!/bin/sh\nexec /usr/bin/time -a -o '${used}' -f '%M %U %S' '${process.execPath}' "$@"\n`,
    );
    chmodSync(node, 0o755);
    // What .htaccess does there: a kept card, picture or file goes out by itself.
    writeFileSync(
      join(home, "router.php"),
      `<?php
$_SERVER['HTTPS'] = 'on';
$u = $_SERVER['REQUEST_URI'];
$c = $_SERVER['DOCUMENT_ROOT'] . '/oculus-cache/';
$f = null;
if (preg_match('#^/([a-z0-9-]+)/site/images/([0-9a-f-]{36})/([0-9a-f-]{36})\\?size=card$#', $u, $m)) $f = $c . $m[1] . '/card/' . $m[2] . '/' . $m[3] . '.jpg';
elseif (preg_match('#^/([a-z0-9-]+)/(site\\.css|site/[a-z-]+\\.(?:js|css))\\?v=([0-9a-f]{16})$#', $u, $m)) $f = $c . $m[1] . '/v/' . $m[3] . '/' . $m[2];
if ($f !== null && $_SERVER['REQUEST_METHOD'] === 'GET' && is_file($f)) { header('X-Kept: 1'); readfile($f); return; }
require $_SERVER['DOCUMENT_ROOT'] . '/index.php';
`,
    );
    const port = await freePort();
    const origin = `https://127.0.0.1:${String(port)}`;
    const settings = {
      OCULUS_NODE_BIN: existsSync("/usr/bin/time") ? node : process.execPath,
      OCULUS_APP_DIR: ROOT,
      // Production asks for a mail server; nothing measured here sends any.
      NODE_ENV: "development",
      OCULUS_DATABASE_URL: host.writerUrl,
      OCULUS_PUBLIC_DATABASE_URL: host.readerUrl,
      OCULUS_ORIGINS: origin,
      OCULUS_ADMIN_ORIGIN: origin,
      OCULUS_PATH_SITES: `archives=${host.w.a1}`,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_FILES_DIR: filesDir,
      OCULUS_WEB_DIR: web,
      OCULUS_ALLOW_HOST_WRITER_CREATE: "on",
    };
    writeFileSync(
      join(home, "oculus.env"),
      Object.entries(settings)
        .map(([name, value]) => `${name}='${value}'\n`)
        .join(""),
      { mode: 0o600 },
    );
    const cores = Array.from({ length: options.cores }, (_, i) => String(i)).join(",");
    php = spawn(
      "sh",
      [
        "-c",
        `ulimit -v ${String(HOST_LIMIT_KB)} -t 120 2>/dev/null || { ulimit -v ${String(HOST_LIMIT_KB)}; ulimit -t 120; }; ulimit -n 4096; exec taskset -c ${cores} php -S 127.0.0.1:${String(port)} -t "$1" "$2"`,
        "sh",
        web,
        join(home, "router.php"),
      ],
      {
        stdio: "ignore",
        env: { PATH: process.env.PATH, HOME: home, PHP_CLI_SERVER_WORKERS: "16" },
        detached: true,
      },
    );
    const base = `http://127.0.0.1:${String(port)}`;
    const session = {
      accept: "application/json",
      origin,
      cookie: `__Host-oculus_session=${host.token}`,
      "x-oculus-csrf": csrfTokenFor(host.token) ?? "",
    };
    const ask = async (uri, { method = "GET", headers = {}, body } = {}) => {
      const start = performance.now();
      const reply = await globalThis.fetch(base + uri, {
        method,
        redirect: "manual",
        headers: {
          accept: "text/html,*/*;q=0.8",
          "user-agent": AGENT,
          ...headers,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const bytes = Buffer.from(await reply.arrayBuffer());
      return {
        ms: performance.now() - start,
        status: reply.status,
        headers: reply.headers,
        text: bytes.toString("utf8"),
        bytes: bytes.length,
      };
    };
    const log = () =>
      existsSync(join(home, "oculus-cgi.log"))
        ? readFileSync(join(home, "oculus-cgi.log"), "utf8").slice(-1500)
        : "(no log)";
    for (let i = 0; ; i += 1) {
      const ready = await ask("/health").catch(() => undefined);
      if (ready?.status === 200) break;
      if (i > 40) throw new Error(`/health answers ${String(ready?.status)}: ${log()}`);
      await wait(250);
    }
    const clear = () => {
      rmSync(join(web, "oculus-cache"), { recursive: true, force: true });
    };
    const rows = [];
    const failures = [];
    // The background job, as the host's cron runs it (README.md there): it
    // makes the lists Browse and search read, so nothing is listed before it.
    const job = (name) => {
      const before = existsSync(used) ? readFileSync(used, "utf8").length : 0;
      const from = statSync(pgLog).size;
      const start = performance.now();
      const done = spawnSync(
        "sh",
        [
          "-c",
          `ulimit -v ${String(HOST_LIMIT_KB)}; ulimit -t 120; ulimit -n 4096; exec taskset -c ${cores} "$0" --v8-pool-size=1 --disable-wasm-trap-handler packages/api/dist/with-env.js "$1" -- "$0" --v8-pool-size=1 --disable-wasm-trap-handler --wasm-max-mem-pages=2048 packages/api/dist/cgi-cron.js`,
          node,
          join(home, "oculus.env"),
        ],
        {
          cwd: ROOT,
          encoding: "utf8",
          env: { PATH: process.env.PATH, HOME: home, UV_THREADPOOL_SIZE: "1" },
        },
      );
      if (done.status !== 0)
        throw new Error(`The job ended ${String(done.status)}: ${done.stderr}`);
      const queries = statementsIn(readFileSync(pgLog).subarray(from).toString("utf8"));
      const [kb = 0, user = 0, system = 0] = readFileSync(used, "utf8")
        .slice(before)
        .trim()
        .split("\n")
        .map((line) => line.split(" ").map(Number))
        .sort((a, b) => b[0] - a[0])[0];
      say(
        `${name.padEnd(44)} ${String(Math.round((performance.now() - start) / 1000))} s, ${(user + system).toFixed(1)} s processor, ${String(queries.count)} statements ${String(Math.round(queries.ms))} ms, ${String(Math.round(kb / 1024))} MB`,
      );
    };
    job("the background job, first run");
    job("the background job, nothing new");
    /** Asks `run(i)` some times, each from no copies unless `kept`. */
    const measure = async (
      name,
      run,
      { kept = false, times = options.times, status = 200 } = {},
    ) => {
      const ms = [];
      let last;
      let queries;
      let kb = 0;
      let cpu = 0;
      if (kept) await run(0);
      for (let i = 0; i < times; i += 1) {
        if (!kept) clear();
        const from = statSync(pgLog).size;
        const before = existsSync(used) ? readFileSync(used, "utf8").length : 0;
        last = await run(i);
        if (last.status !== status) {
          say(
            `${name} answers ${String(last.status)}, not ${String(status)}: ${last.text.slice(0, 120)}`,
          );
          failures.push(name);
          return last;
        }
        ms.push(last.ms);
        queries = statementsIn(readFileSync(pgLog).subarray(from).toString("utf8"));
        for (const line of (existsSync(used) ? readFileSync(used, "utf8").slice(before) : "").split(
          "\n",
        )) {
          const m = /^(\d+) ([\d.]+) ([\d.]+)$/.exec(line);
          if (m === null) continue;
          kb = Math.max(kb, Number(m[1]));
          cpu = Number(m[2]) + Number(m[3]);
        }
      }
      rows.push({
        name,
        ms: Math.round(middle(ms)),
        slow: Math.round(Math.max(...ms)),
        statements: queries.count,
        database: Math.round(queries.ms),
        mb: Math.round(kb / 1024),
        cpu,
        bytes: last.bytes,
      });
      const r = rows.at(-1);
      say(
        `${name.padEnd(44)} ${String(r.ms).padStart(6)} ms (slowest ${String(r.slow)}), ${String(r.statements)} statements ${String(r.database)} ms, ${String(r.mb)} MB, ${String(r.cpu.toFixed(2))} s processor, ${String(Math.round(r.bytes / 1024))} KB`,
      );
      return last;
    };
    const picturesOn = (page) => [
      ...new Set([...page.text.matchAll(/src="([^"]+\?size=card)"/g)].map((m) => m[1])),
    ];
    const plain = host.records.find((id) => !host.pictured.includes(id));
    const pictured = host.pictured[0];
    await measure("start and answer (/health)", () => ask("/health"));
    const home1 = await measure("home, first visit", () => ask("/archives/"));
    await measure("home, kept", () => ask("/archives/"), { kept: true });
    const browse = await measure("Browse, first visit", () => ask("/archives/browse"));
    await measure("Browse, kept", () => ask("/archives/browse"), { kept: true });
    const onPage = new Set(
      [...browse.text.matchAll(/\/records\/([0-9a-f-]{36})/g)].map((m) => m[1]),
    ).size;
    await measure("Browse, last page", () =>
      ask(`/archives/browse?page=${String(Math.ceil(options.records / onPage))}`),
    );
    await measure("Browse, one filter", () => ask("/archives/browse?type=Image"));
    await measure("a record with a picture", () => ask(`/archives/records/${pictured}`));
    await measure("a record without one", () => ask(`/archives/records/${plain}`));
    await measure("a collection of 60, first page", () =>
      ask(`/archives/records/${host.collection}`),
    );
    await measure("a record, kept", () => ask(`/archives/records/${plain}`), { kept: true });
    await measure("search", () => ask("/archives/search?q=lantern"));
    await measure("search, nothing found", () => ask("/archives/search?q=zebra"));
    for (const [name, uri, status] of [
      ["People", "/archives/people"],
      ["Places", "/archives/places"],
      ["Subjects", "/archives/subjects"],
      ["Exhibits", "/archives/exhibits"],
      ["a page that isn't there", "/archives/nothing-here", 404],
      ["sitemap.xml", "/archives/sitemap.xml"],
      ["the news feed", "/archives/feed.xml"],
      ["message form for a record", `/archives/site/messages/${plain}`],
    ]) {
      await measure(name, () => ask(uri), { times: 3, status: status ?? 200 });
    }
    const cards = picturesOn(browse).slice(0, 24);
    say(
      `(${String(picturesOn(home1).length)} pictures on home, ${String(cards.length)} on Browse)`,
    );
    if (cards.length > 0) {
      await measure("one card's picture, first", (i) => ask(cards[i % cards.length]));
      // Asked for once, each is made by the next run of the background job.
      for (const uri of cards) await ask(uri);
      job("the background job, making those cards");
      await measure("one card's picture, made", (i) => ask(cards[i % cards.length]));
      await measure("one card's picture, kept", () => ask(cards[0]), { kept: true });
      clear();
      let most = 0;
      const watching = setInterval(() => {
        most = Math.max(most, threadsUnder(php.pid));
      }, 25);
      const start = performance.now();
      const all = await Promise.all(cards.map((uri) => ask(uri)));
      clearInterval(watching);
      say(
        `every picture of Browse at once: ${String(Math.round(performance.now() - start))} ms, ${String(all.filter((a) => a.status === 200).length)} of ${String(all.length)} answered; ${String(most)} processes and threads at most, ${String(threadsUnder(php.pid))} of them PHP's own workers here`,
      );
    }
    await measure("staff: who am I", () => ask("/api/me", { headers: session }));
    await measure("staff: the record list", () =>
      ask("/api/records?limit=50", { headers: session }),
    );
    await measure("staff: open a record", () => ask(`/api/records/${plain}`, { headers: session }));
    let made;
    await measure(
      "staff: save a new record",
      async (i) => {
        const saved = await ask("/api/records", {
          method: "POST",
          headers: { ...session, "x-oculus-site": host.w.a1 },
          body: {
            kind: "object",
            title: `Invented new ledger ${String(i)}`,
            templateKey: "t-paper",
            fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
          },
        });
        made = JSON.parse(saved.text).record?.id;
        return saved;
      },
      { status: 201 },
    );
    await measure(
      "staff: publish it",
      () =>
        ask(`/api/records/${String(made)}/publish`, {
          method: "POST",
          headers: { ...session, "if-match": '"v1"' },
          body: {},
        }),
      { times: 1 },
    );
    return { rows, failures };
  } finally {
    if (php?.pid !== undefined) {
      try {
        process.kill(-php.pid, "SIGTERM");
      } catch {
        // Ended already.
      }
    }
    if (process.env.KEEP_LOG && existsSync(join(database.dir, "server.log"))) {
      copyFileSync(join(database.dir, "server.log"), process.env.KEEP_LOG);
    }
    await host?.close();
    database.stop();
    rmSync(bundled, { force: true });
    rmSync(home, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await measurePages(optionsFrom(process.argv.slice(2)));
  process.exit(0);
}
