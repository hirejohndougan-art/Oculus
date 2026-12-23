// A stand-in for the shared host, on this computer (S-421b, D-763): the real
// front (deploy/siteground/index.php) run by PHP, which starts Node once for
// every web request (one-request mode), against a throwaway PostgreSQL with
// the plain writer and the public reader a host has. It measures the two
// routes the sign-in screens ask before anyone has signed in:
//
//   npm run build && node scripts/shared-host.mjs [--pictures 24] [--listed 12] [--times 15] [--one-core]
//
// - `GET /api/sign-in-pictures`: the list, `--pictures` chosen (24 at most
//   are looked at), of which the first ones up to `--pictures` minus
//   `--listed` are no longer public, so the list reads as many as it can;
// - `GET /api/sign-in-pictures/:record/:file`: each picture.
//
// Next to them, `GET /health`, which only starts and answers: what is left
// after taking it away is the route's own work, the part a kept list could
// save. `--one-core` puts everything on one processor, as a busy host does.
//
// It is not SiteGround: the disks, the neighbours and PHP's own way of
// running (a module there, PHP's little web server here) differ, so read the
// numbers against each other, not as the live site's. Every record is
// invented, and everything is deleted at the end.
import { Buffer } from "node:buffer";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as wait } from "node:timers/promises";
import { URL, fileURLToPath, pathToFileURL } from "node:url";
import { findPostgresBin, startTestDatabase } from "./test-database.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** `--name value` (a whole number) or `--name` alone. */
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
  const pictures = number("pictures", 24, 24);
  return {
    pictures,
    listed: Math.min(pictures, number("listed", 12, 24)),
    times: number("times", 15, 500),
    oneCore: args.includes("--one-core"),
  };
}

/** The middle and the slow end (9 in 10 are faster) of some times, in whole milliseconds. */
export function summary(times) {
  const sorted = [...times].sort((a, b) => a - b);
  const at = (part) =>
    Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))]);
  return { middle: at(0.5), slow: at(0.9) };
}

/**
 * A baseline JPEG header with a real size and then filler, `bytes` long: the
 * route sends the stored bytes and reads only what kind of file it is.
 */
export function inventedJpeg(bytes) {
  const segment = (marker, data) =>
    Buffer.concat([
      Buffer.from([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 0xff]),
      data,
    ]);
  const head = Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1")),
    segment(0xc0, Buffer.from([8, 0x04, 0x38, 0x07, 0x80, 1, 1, 0x11, 0])),
    segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
  ]);
  const filler = randomBytes(Math.max(0, bytes - head.length - 2)).map((b) => b & 0x7f);
  return Buffer.concat([head, filler, Buffer.from([0xff, 0xd9])]);
}

async function freePort() {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => {
        done(port);
      });
    });
  });
}

const must = (result) => {
  if (!result.ok) throw new Error(JSON.stringify(result.issues ?? result));
  return result.value;
};

/** The invented organization, its site and its chosen pictures. */
async function fill(db, filesDir, { pictures, listed }) {
  const core = await import("@oculus/core");
  const own = await import("@oculus/db");
  const { createService, openFileStore } = await import("@oculus/service");
  const root = must(
    await own.createFirstSystemAdmin(db, {
      email: "root@example.org",
      displayName: "Invented Root",
      password: "Invented river bend lantern 2026",
    }),
  ).userId;
  const store = await openFileStore({ dir: filesDir, maxFileBytes: 8 * 1024 * 1024 });
  const service = createService(db, { files: store });
  must(await service.bindFileStore());
  // An organization chooses at most 12, and the list looks at 24: two of them.
  let left = pictures;
  let hidden = pictures - listed;
  while (left > 0) {
    const chosen = Math.min(12, left);
    left -= chosen;
    const organizationId = core.newOrganizationId();
    must(
      await own.insertOrganization(db, {
        id: organizationId,
        name: `Invented Society ${String(left)}`,
      }),
    );
    const actor = { organizationId, actor: `user:${root}` };
    const site = must(
      await service.createSite(actor, { organizationId, name: `Invented Archive ${String(left)}` }),
    );
    must(
      await own.insertTemplateVersion(db, {
        key: "photo",
        organizationId,
        label: "Photograph",
        appliesTo: ["digital_asset"],
        fields: [
          {
            key: "rights",
            label: "Rights statement",
            kind: "rights",
            required: false,
            repeatable: false,
            visibility: "public",
            inherited: false,
          },
        ],
      }),
    );
    must(
      await own.writeDublinCoreMapping(
        db,
        { template: "photo", organizationId, entries: [{ field: "rights", term: "rights" }] },
        0,
        root,
      ),
    );
    for (let i = 0; i < chosen; i += 1) {
      const { record } = must(
        await service.createRecord(
          { ...actor, siteId: site.id },
          {
            kind: "digital_asset",
            mediaType: "image/jpeg",
            title: `Invented photograph ${String(i + 1)}`,
            templateKey: "photo",
            fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
          },
        ),
      );
      const received = await store.receive(organizationId, [inventedJpeg(300 * 1024)], {
        signal: new globalThis.AbortController().signal,
        usedBytes: 0,
        maxBytes: 8 * 1024 * 1024,
      });
      if (!received.ok) throw new Error(received.code);
      must(
        await service.attachFile(actor, record.id, received.file, {
          expectedVersion: 1,
          name: "invented.jpg",
        }),
      );
      must(await service.publish(actor, record.id, { expectedVersion: 1 }));
      must(await service.setSignInPicture(actor, record.id, { credit: "Invented credit" }));
      // The oldest choices no longer public: looked at each time, never listed.
      if (hidden > 0) {
        must(await service.withdraw(actor, record.id, { expectedVersion: 2 }));
        hidden -= 1;
      }
    }
  }
}

/** The host's folders: the front in public_html, the settings above it, the built server. */
function layOut(home, port, writerUrl, readerUrl, filesDir) {
  const web = join(home, "www", "oculus", "public_html");
  mkdirSync(web, { recursive: true });
  copyFileSync(join(ROOT, "deploy", "siteground", "index.php"), join(web, "index.php"));
  // What .htaccess does there: a file that is there is sent, anything else goes to index.php.
  writeFileSync(
    join(home, "router.php"),
    "<?php\n$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);\n" +
      "if ($path !== '/' && is_file($_SERVER['DOCUMENT_ROOT'] . $path)) return false;\n" +
      "require $_SERVER['DOCUMENT_ROOT'] . '/index.php';\n",
  );
  const origin = `http://localhost:${String(port)}`;
  const settings = {
    OCULUS_NODE_BIN: process.execPath,
    OCULUS_APP_DIR: ROOT,
    // Plain http on this computer only.
    NODE_ENV: "development",
    OCULUS_DATABASE_URL: writerUrl,
    OCULUS_PUBLIC_DATABASE_URL: readerUrl,
    OCULUS_ORIGINS: origin,
    OCULUS_ADMIN_ORIGIN: origin,
    OCULUS_SECRET_KEY: randomBytes(32).toString("base64"),
    OCULUS_FILES_DIR: filesDir,
    OCULUS_ALLOW_HOST_WRITER_CREATE: "on",
  };
  writeFileSync(
    join(home, "oculus.env"),
    Object.entries(settings)
      .map(([name, value]) => `${name}='${value}'\n`)
      .join(""),
    { mode: 0o600 },
  );
  return { web, origin };
}

/** The end of the front's own log, for an answer that isn't what it should be. */
function logEnd(home) {
  const log = join(home, "oculus-cgi.log");
  return existsSync(log) ? readFileSync(log, "utf8").slice(-1500) : "(no log)";
}

async function timed(url) {
  const start = performance.now();
  const reply = await globalThis.fetch(url);
  const body = Buffer.from(await reply.arrayBuffer());
  return { ms: performance.now() - start, status: reply.status, body };
}

/** Runs the whole measurement; `say` gets each line. */
export async function measureSharedHost(options, say = console.log) {
  if (!existsSync(join(ROOT, "packages", "api", "dist", "cgi.bundle.js"))) {
    throw new Error("Build first: npm run build");
  }
  const { grantPublicReaderRole, grantWriterRole, migrate, openDatabase, sql } =
    await import("@oculus/db");
  const bin = findPostgresBin();
  if (bin === undefined) throw new Error("PostgreSQL isn't installed here.");
  const database = startTestDatabase({ bin });
  const home = mkdtempSync(join(tmpdir(), "oculus-shared-host-"));
  let php;
  let db;
  try {
    await migrate({ connectionString: database.url });
    db = openDatabase(database.url, { max: 2 });
    await db.execute(sql`CREATE ROLE oculus_writer LOGIN`);
    await db.execute(sql`CREATE ROLE oculus_reader LOGIN`);
    await db.transaction(async (q) => {
      await grantWriterRole(q, "oculus_writer");
      await grantPublicReaderRole(q, "oculus_reader");
    });
    const filesDir = join(home, "oculus-files");
    mkdirSync(filesDir, { mode: 0o700 });
    await fill(db, filesDir, options);
    const as = (role) => {
      const url = new URL(database.url);
      url.username = role;
      return url.toString();
    };
    const port = await freePort();
    const { web, origin } = layOut(home, port, as("oculus_writer"), as("oculus_reader"), filesDir);
    const command = ["php", "-S", `localhost:${String(port)}`, "-t", web, join(home, "router.php")];
    const [program, ...args] = options.oneCore ? ["taskset", "-c", "0", ...command] : command;
    php = spawn(program, args, {
      stdio: "ignore",
      env: { PATH: process.env.PATH, HOME: home, PHP_CLI_SERVER_WORKERS: "4" },
      detached: true,
    });
    for (let i = 0; ; i += 1) {
      try {
        const ready = await timed(`${origin}/health`);
        if (ready.status === 200) break;
        if (i > 20) throw new Error(`/health answers ${String(ready.status)}: ${logEnd(home)}`);
      } catch (error) {
        if (i > 40) throw error;
      }
      await wait(250);
    }
    const list = await timed(`${origin}/api/sign-in-pictures`);
    const shown = JSON.parse(list.body.toString("utf8")).pictures ?? [];
    if (shown.length !== options.listed) {
      throw new Error(
        `The list names ${String(shown.length)} pictures, not ${String(options.listed)}. ${logEnd(home)}`,
      );
    }
    const routes = {
      health: () => `${origin}/health`,
      list: () => `${origin}/api/sign-in-pictures`,
      picture: (i) => origin + shown[i % shown.length].url,
    };
    const times = { health: [], list: [], picture: [] };
    // One after the other, turn by turn, so a slow moment slows all three.
    for (let i = 0; i < options.times; i += 1) {
      for (const [name, url] of Object.entries(routes)) {
        const reply = await timed(url(i));
        if (reply.status !== 200) throw new Error(`${name} answers ${String(reply.status)}`);
        times[name].push(reply.ms);
      }
    }
    // A sign-in screen opening: the list, then its first picture.
    const opening = [];
    for (let i = 0; i < Math.min(5, options.times); i += 1) {
      const start = performance.now();
      await timed(routes.list());
      await timed(routes.picture(0));
      opening.push(performance.now() - start);
    }
    // A minute's worth from five people at once: what the host has to run.
    const together = performance.now();
    await Promise.all(Array.from({ length: 5 }, () => timed(routes.list())));
    const five = Math.round(performance.now() - together);
    // The pictures of one sign-in screen: all at once, as it asked before
    // S-421b, and two, one after the other, as it asks while someone signs in.
    // `signIn` is what a request of the person's own waits meanwhile.
    const allAtOnce = async (count) => {
      const start = performance.now();
      const pictures = Array.from({ length: count }, (_, i) => timed(routes.picture(i)));
      await wait(300);
      const own = (await timed(routes.health())).ms;
      await Promise.all(pictures);
      return { all: Math.round(performance.now() - start), signIn: Math.round(own) };
    };
    const twelve = await allAtOnce(shown.length);
    const one = await allAtOnce(1);
    const result = {
      twelve,
      one,
      health: summary(times.health),
      list: summary(times.list),
      picture: summary(times.picture),
      opening: summary(opening),
      five,
    };
    say(
      `${String(options.pictures)} chosen, ${String(options.listed)} listed, each asked ${String(options.times)} times${options.oneCore ? ", on one processor" : ""} (middle / slowest tenth):`,
    );
    say(
      `  start and answer (/health)   ${String(result.health.middle)} / ${String(result.health.slow)} ms`,
    );
    say(
      `  the list                     ${String(result.list.middle)} / ${String(result.list.slow)} ms`,
    );
    say(
      `  one picture (300 KB)         ${String(result.picture.middle)} / ${String(result.picture.slow)} ms`,
    );
    say(`  the list's own work          ${String(result.list.middle - result.health.middle)} ms`);
    say(
      `  the picture's own work       ${String(result.picture.middle - result.health.middle)} ms`,
    );
    say(`  list, then first picture     ${String(result.opening.middle)} ms`);
    say(`  five lists at once           ${String(five)} ms`);
    say(
      `  every picture at once        ${String(twelve.all)} ms, and the person's own request meanwhile ${String(twelve.signIn)} ms`,
    );
    say(
      `  one picture at a time        ${String(one.all)} ms each, and the person's own request meanwhile ${String(one.signIn)} ms`,
    );
    return result;
  } finally {
    if (php?.pid !== undefined) {
      try {
        process.kill(-php.pid, "SIGTERM");
      } catch {
        // Already ended.
      }
    }
    await db?.close();
    database.stop();
    rmSync(home, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    execFileSync("php", ["-v"], { stdio: "ignore" });
  } catch {
    console.error("PHP isn't installed here: the front is index.php.");
    process.exit(1);
  }
  await measureSharedHost(optionsFrom(process.argv.slice(2)));
  process.exit(0);
}
