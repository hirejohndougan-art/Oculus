// S-560: the one-file bundle must never need more memory than the unbundled
// files for any step. On 2026-12-15 every sign-in code on the Society's
// SiteGround install ended with `terminate called after throwing an instance
// of 'St9bad_alloc'` when the bundle answered it, and with the files it did
// not. This runs a real sign-in (the password, then an authenticator code)
// through cgi.js and through a bundle built here, each started as index.php
// starts Node (its flags), and reads each process's peak memory from /proc
// as it ends. The bundle's peaks may not pass the unbundled run's by more
// than a small margin, and neither may pass a fixed ceiling, so a change that
// loads more at start (or reserves more) fails the gate. Linux only (reads
// /proc); skipped where dist/cgi.js isn't built. Every person and value is
// invented, and the files folder is a new temporary one.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { totpAt } from "@oculus/core";
import { grantWriterRole, openDatabase, sql } from "@oculus/db";
import {
  FAKE_TEST_SECRET_KEY,
  giveTestFactor,
  testKeyring,
} from "../../db/src/second-factor.fixtures.js";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { TEST_PASSWORD } from "../../service/src/people.fixtures.js";
import { makeWorld, type World } from "./staff-api.fixtures.js";

const DIST = fileURLToPath(new URL("../dist/", import.meta.url));
const PLAIN = join(DIST, "cgi.js");
const BUNDLE = join(DIST, "cgi.memory-test.bundle.js");
const BUNDLER = fileURLToPath(new URL("../../../scripts/bundle-cgi.mjs", import.meta.url));
const runnable = process.platform === "linux" && existsSync(PLAIN);

/**
 * The ceilings (MB), measured on Linux with Node 22 and index.php's flags:
 * about 160 MB resident and 1.0 GB of address space at the password step
 * (S-3370; it was 4.2 GB). The address space must stay well under the 2 GB
 * SiteGround gives a process.
 */
const MAX_PEAK_RSS_MB = 320;
const MAX_PEAK_VM_MB = 1500;
/** How far the bundle may pass the unbundled files, on top of equal. */
const MARGIN_RSS_MB = 40;
const MARGIN_VM_MB = 128;

let w: World;
let work: string;
let env: Record<string, string>;
let writer: string;

beforeAll(async () => {
  if (!runnable) return;
  const bundler = (await import(pathToFileURL(BUNDLER).href)) as {
    bundleCgi: (o: { entry: string; outfile: string }) => Promise<unknown>;
  };
  await bundler.bundleCgi({ entry: PLAIN, outfile: BUNDLE });
  work = mkdtempSync(join(tmpdir(), "oculus-cgi-memory-"));
  writeFileSync(
    join(work, "peak.cjs"),
    [
      'process.on("exit", () => {',
      '  const fs = require("fs");',
      '  const text = fs.readFileSync("/proc/self/status", "utf8");',
      "  const kb = (name) => Number((new RegExp(name + ':\\\\s+(\\\\d+)').exec(text) || [])[1] || 0);",
      '  fs.appendFileSync(process.env.PEAK_FILE, kb("VmHWM") + " " + kb("VmPeak") + "\\n");',
      "});",
      "",
    ].join("\n"),
  );
  w = await makeWorld();
  writer = `oculus_w_${w.testDb.name.slice(-10)}`;
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.rows(sql`SELECT set_config('oculus_test.role', ${writer}, false)`);
    await server.execute(
      sql`DO $$ BEGIN EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L', current_setting('oculus_test.role'), 'invented-writer'); END $$`,
    );
  } finally {
    await server.close();
  }
  await w.db.transaction((q) => grantWriterRole(q, writer));
  const url = new URL(w.testDb.url);
  url.username = writer;
  url.password = "invented-writer";
  env = {
    NODE_ENV: "development",
    OCULUS_ORIGINS: "http://localhost",
    OCULUS_ADMIN_ORIGIN: "http://localhost",
    OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
    OCULUS_FILES_DIR: mkdtempSync(join(work, "files-")),
    OCULUS_DATABASE_URL: url.toString(),
  };
});

afterAll(async () => {
  if (!runnable) return;
  rmSync(BUNDLE, { force: true });
  rmSync(`${BUNDLE}.map`, { force: true });
  rmSync(work, { recursive: true, force: true });
  await w.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server
      .execute(
        sql`DO $$ BEGIN EXECUTE format('DROP ROLE IF EXISTS %I', current_setting('oculus_test.role', true)); END $$`,
      )
      .catch(() => undefined);
  } finally {
    await server.close();
  }
});

interface Peak {
  readonly status: number | undefined;
  readonly body: string;
  readonly headers: Record<string, string | string[]>;
  readonly rssMb: number;
  readonly vmMb: number;
}

/** Starts `script` as index.php does, answers one request, reads its peak memory. */
function answer(script: string, name: string, request: Record<string, unknown>): Peak {
  const peakFile = join(work, `${name}.peak`);
  const run = spawnSync(
    process.execPath,
    [
      "-r",
      join(work, "peak.cjs"),
      "--v8-pool-size=1",
      "--disable-wasm-trap-handler",
      "--wasm-max-mem-pages=2048",
      script,
    ],
    {
      input: JSON.stringify({ remoteAddress: "192.0.2.7", https: false, ...request }),
      encoding: "utf8",
      env: {
        PATH: process.env.PATH ?? "",
        PEAK_FILE: peakFile,
        // As index.php sets them.
        MALLOC_ARENA_MAX: "1",
        UV_THREADPOOL_SIZE: "1",
        ...env,
      },
      maxBuffer: 1 << 26,
    },
  );
  const parsed = JSON.parse(run.stdout || "{}") as {
    status?: number;
    body?: string;
    headers?: Record<string, string | string[]>;
  };
  const [rss, vm] = readFileSync(peakFile, "utf8").trim().split(" ").map(Number);
  return {
    status: parsed.status,
    body: Buffer.from(parsed.body ?? "", "base64").toString(),
    headers: parsed.headers ?? {},
    rssMb: Math.round((rss ?? 0) / 1024),
    vmMb: Math.round((vm ?? 0) / 1024),
  };
}

const headers = {
  "content-type": "application/json",
  origin: "http://localhost",
  host: "localhost",
};

/** Password step then authenticator-code step for one person, through `script`. */
async function signIn(script: string, label: string, userId: string) {
  const rows = await w.db.rows<{ email: string }>(
    sql`SELECT email FROM public.users WHERE id = ${userId}::uuid`,
  );
  const factor = await giveTestFactor(w.db, testKeyring(), userId as never, 3);
  const first = answer(script, `${label}-password`, {
    method: "POST",
    url: "/api/sign-in",
    headers,
    body: Buffer.from(JSON.stringify({ email: rows[0]?.email, password: TEST_PASSWORD })).toString(
      "base64",
    ),
  });
  expect(first.status).toBe(200);
  const setCookie = first.headers["set-cookie"];
  const cookie = /__Host-oculus_session=[^;]+/.exec(String(setCookie))?.[0];
  const csrf = (JSON.parse(first.body) as { csrfToken: string }).csrfToken;
  const second = answer(script, `${label}-code`, {
    method: "POST",
    url: "/api/sign-in/code",
    headers: { ...headers, cookie: cookie ?? "", "x-oculus-csrf": csrf },
    body: Buffer.from(
      JSON.stringify({ code: totpAt(factor.secret, Math.floor(Date.now() / 1000)) }),
    ).toString("base64"),
  });
  expect(second.status).toBe(200);
  return { password: first, code: second };
}

describe.skipIf(!runnable)("the bundle's memory against the unbundled files (S-560)", () => {
  it("starts Node with the flags index.php gives it", () => {
    const front = readFileSync(
      fileURLToPath(new URL("../../../deploy/siteground/index.php", import.meta.url)),
      "utf8",
    );
    expect(front).toContain(
      "[$node, '--v8-pool-size=1', '--disable-wasm-trap-handler', '--wasm-max-mem-pages=2048', $script]",
    );
  });

  it("signs in with a code through both, and the bundle needs no more than the files", async () => {
    const plain = await signIn(PLAIN, "plain", w.manager);
    const bundled = await signIn(BUNDLE, "bundle", w.cataloger);
    for (const step of ["password", "code"] as const) {
      expect(plain[step].rssMb).toBeGreaterThan(0);
      expect(bundled[step].rssMb).toBeLessThanOrEqual(plain[step].rssMb + MARGIN_RSS_MB);
      expect(bundled[step].vmMb).toBeLessThanOrEqual(plain[step].vmMb + MARGIN_VM_MB);
      expect(bundled[step].rssMb).toBeLessThanOrEqual(MAX_PEAK_RSS_MB);
      expect(bundled[step].vmMb).toBeLessThanOrEqual(MAX_PEAK_VM_MB);
      expect(plain[step].rssMb).toBeLessThanOrEqual(MAX_PEAK_RSS_MB);
      expect(plain[step].vmMb).toBeLessThanOrEqual(MAX_PEAK_VM_MB);
    }
  }, 120_000);
});
