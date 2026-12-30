// The host check (T-111a, D-234): each probe's result from what the host
// does, with the host's actions replaced; the files folder and the database
// for real. Every name is invented.
import { mkdtemp, mkdir, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  ago,
  cronOverdueSeconds,
  hostReportLines,
  hostSelfCheck,
  jobsProbe,
  uploadsProbe,
  liveJobsOver,
  imageWorkFromEnv,
  runHostCheck,
  type HostCheckDeps,
  type HostProbe,
  defaultHostCheckDeps,
} from "./host-check.js";
import { runHostCheckCli } from "./host-check-cli.js";

const dirs: string[] = [];
afterAll(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true });
});

async function folder(...parts: string[]): Promise<string> {
  const base = await mkdtemp(join(tmpdir(), "oculus-host-"));
  dirs.push(base);
  const dir = join(base, ...parts);
  await mkdir(dir, { recursive: true });
  return dir;
}

const fail = (code: string) => () =>
  Promise.reject(Object.assign(new Error("x /secret/path"), { code }));
const good: HostCheckDeps = {
  tryListen: () => Promise.resolve(),
  tryChild: () => Promise.resolve(),
  pgTools: () => Promise.resolve({ major: 17 }),
  clamdAnswers: () => Promise.resolve(true),
  verifySmtp: () => Promise.resolve(),
  reach: () => Promise.resolve(),
  freeBytes: () => Promise.resolve(50 * 1024 ** 3),
  cronRuns: () =>
    Promise.resolve({ sinceStartSeconds: 60, sinceFinishSeconds: 10, outcome: "ok", runs: 9 }),
  alwaysOnHealth: () => Promise.reject(Object.assign(new Error("x"), { code: "ECONNREFUSED" })),
  ownVersion: () => null,
  tesseract: () => Promise.resolve({ version: "5.3.4", major: 5, languages: ["eng", "spa"] }),
};

/** A database that answers the version (and fails the writer check, as no real writer). */
function fakeDb(versionNum: string, refuse = false) {
  return {
    rows: (query: { text: string }) => {
      if (query.text.includes("server_version_num")) return Promise.resolve([{ v: versionNum }]);
      if (refuse) return Promise.reject(new Error("no"));
      return Promise.resolve([]);
    },
    execute: () => Promise.resolve(0),
  } as never;
}

async function check(
  env: Record<string, string>,
  deps: Partial<HostCheckDeps> = {},
  more: { mode?: "port" | "one-request" | "unknown"; db?: unknown; adminDir?: string } = {},
): Promise<readonly HostProbe[]> {
  const adminDir = more.adminDir ?? (await folder("admin"));
  return runHostCheck({
    env,
    mode: more.mode ?? "unknown",
    adminDir,
    ...(more.db === undefined
      ? { dbProblem: "OCULUS_DATABASE_URL is not set." }
      : { db: more.db as never }),
    deps: { ...good, ...deps },
  });
}

const of = (probes: readonly HostProbe[], feature: string) =>
  probes.find((p) => p.feature === feature);

describe("serving and background jobs", () => {
  it("uses a port when the host allows one, with the server's own timers", async () => {
    const r = await check({});
    expect(of(r, "serving")).toMatchObject({ status: "ok", using: "a port of its own" });
    expect(of(r, "jobs")).toMatchObject({ status: "ok", using: "timers inside the server" });
  });

  it("falls back to one-request mode and the host's cron when the host refuses ports (EPERM)", async () => {
    for (const code of ["EPERM", "EACCES"]) {
      const r = await check({}, { tryListen: fail(code) });
      expect(of(r, "serving")).toMatchObject({
        status: "fallback",
        using: "one-request mode (SH-1)",
      });
      expect(of(r, "jobs")).toMatchObject({ status: "fallback", using: "the host's cron" });
      expect(of(r, "jobs")?.fix).toContain("cgi-cron.js");
      expect(of(r, "restart")).toMatchObject({ status: "ok" });
    }
  });

  it("trusts the mode it is told and doesn't try a port then", async () => {
    let tried = false;
    const r = await check(
      {},
      {
        tryListen: () => {
          tried = true;
          return Promise.resolve();
        },
      },
      { mode: "one-request" },
    );
    expect(tried).toBe(false);
    expect(of(r, "serving")?.status).toBe("fallback");
  });
});

describe("the always-running app (S-186c)", () => {
  const SHA = "0123456789abcdef0123456789abcdef01234567";
  const TOKEN = "test-token-not-a-secret-0123456789abcdef";
  const URL_SET = { OCULUS_ALWAYS_ON_URL: "http://127.0.0.1:3000", OCULUS_ALWAYS_ON_TOKEN: TOKEN };
  async function filesWithMarker(): Promise<{ dir: string; id: string }> {
    const dir = await folder("files");
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(dir, ".oculus-store-id"), "v2.invented\n");
    const { filesIdOf } = await import("./always-on-settings.js");
    return { dir, id: filesIdOf(dir) ?? "" };
  }
  const healthy = (version: string, filesId: string) => () =>
    Promise.resolve({ status: 200, body: { oculus: "always-on", version, filesId } });

  it("isn't checked on a port of its own", async () => {
    expect(of(await check({}), "always-on")).toBeUndefined();
    expect(of(await check(URL_SET, {}, { mode: "port" }), "always-on")).toBeUndefined();
  });

  it("is a fallback with the setup steps when none is set up", async () => {
    const r = of(await check({}, {}, { mode: "one-request" }), "always-on");
    expect(r).toMatchObject({ status: "fallback", using: "none: each request starts Oculus" });
    expect(r?.fix).toContain("Node.js settings");
    expect(r?.fix).toContain("node packages/api/dist/always-on.js");
    expect(r?.fix).toContain("OCULUS_ALWAYS_ON_TOKEN");
  });

  it("warns when its settings are incomplete or it doesn't answer, naming no value", async () => {
    const short = of(
      await check({ ...URL_SET, OCULUS_ALWAYS_ON_TOKEN: "short" }, {}, { mode: "one-request" }),
      "always-on",
    );
    expect(short?.status).toBe("warning");
    expect(JSON.stringify(short)).not.toContain('short"');
    const badUrl = of(
      await check({ ...URL_SET, OCULUS_ALWAYS_ON_URL: "ftp://x" }, {}, { mode: "one-request" }),
      "always-on",
    );
    expect(badUrl?.status).toBe("warning");
    const down = of(await check(URL_SET, {}, { mode: "one-request" }), "always-on");
    expect(down).toMatchObject({ status: "warning" });
    expect(down?.detail).toContain("ECONNREFUSED");
    expect(down?.fix).toContain("restart");
    expect(JSON.stringify(down)).not.toContain(TOKEN);
  });

  it("is ok only for the same version and files folder", async () => {
    const files = await filesWithMarker();
    const env = { ...URL_SET, OCULUS_FILES_DIR: files.dir };
    const ok = of(
      await check(
        env,
        { alwaysOnHealth: healthy(SHA, files.id), ownVersion: () => SHA },
        { mode: "one-request" },
      ),
      "always-on",
    );
    expect(ok).toMatchObject({ status: "ok", using: "the always-running app" });
    const older = of(
      await check(
        env,
        { alwaysOnHealth: healthy("f".repeat(40), files.id), ownVersion: () => SHA },
        { mode: "one-request" },
      ),
      "always-on",
    );
    expect(older?.status).toBe("warning");
    expect(older?.detail).toContain("ffffffff");
    expect(older?.detail).toContain("01234567");
    const unknown = of(
      await check(env, { alwaysOnHealth: healthy(SHA, files.id) }, { mode: "one-request" }),
      "always-on",
    );
    expect(unknown?.status).toBe("warning");
    const otherFiles = of(
      await check(
        env,
        { alwaysOnHealth: healthy(SHA, "0".repeat(16)), ownVersion: () => SHA },
        { mode: "one-request" },
      ),
      "always-on",
    );
    expect(otherFiles?.status).toBe("warning");
    expect(otherFiles?.detail).toContain("files folder");
    const notOculus = of(
      await check(
        env,
        { alwaysOnHealth: () => Promise.resolve({ status: 404, body: { error: "not_found" } }) },
        { mode: "one-request" },
      ),
      "always-on",
    );
    expect(notOculus?.status).toBe("warning");
    expect(notOculus?.detail).toContain("404");
  });
});

describe("when cron hasn't run (T-111e)", () => {
  const oneRequest = { using: "one-request mode (SH-1)" };
  const db = {} as never;
  const runs = (r: Awaited<ReturnType<HostCheckDeps["cronRuns"]>>) => ({
    cronRuns: () => Promise.resolve(r),
  });

  it("is fine on a port, whatever cron did", async () => {
    const p = await jobsProbe({ env: {}, db }, { using: "a port of its own" }, runs(undefined));
    expect(p).toMatchObject({ status: "ok", using: "timers inside the server" });
  });

  it("is a fallback while cron runs on time, saying when it last ran", async () => {
    const p = await jobsProbe(
      { env: {}, db },
      oneRequest,
      runs({ sinceStartSeconds: 240, sinceFinishSeconds: 190, outcome: "ok", runs: 40 }),
    );
    expect(p).toMatchObject({ status: "fallback", using: "the host's cron" });
    expect(p.detail).toContain("last ran 4 minutes ago");
    // A run in progress (its end not yet recorded) is fine too.
    const first = await jobsProbe(
      { env: {}, db },
      oneRequest,
      runs({ sinceStartSeconds: 2, runs: 1 }),
    );
    expect(first.status).toBe("fallback");
  });

  it("warns when cron has never run, with the cron line", async () => {
    const p = await jobsProbe({ env: {}, db }, oneRequest, runs(undefined));
    expect(p).toMatchObject({ status: "warning", using: "none yet" });
    expect(p.fix).toContain("cgi-cron.js");
    expect(p.fix).toContain("cron settings");
  });

  it("warns when the last run is older than three missed runs (at least 15 minutes)", async () => {
    expect(cronOverdueSeconds({})).toBe(900);
    expect(cronOverdueSeconds({ OCULUS_CRON_EVERY_MINUTES: "15" })).toBe(2700);
    expect(cronOverdueSeconds({ OCULUS_CRON_EVERY_MINUTES: "0" })).toBe(900);
    expect(cronOverdueSeconds({ OCULUS_CRON_EVERY_MINUTES: "nonsense" })).toBe(900);
    const late = {
      sinceStartSeconds: 901,
      sinceFinishSeconds: 850,
      outcome: "ok" as const,
      runs: 5,
    };
    const p = await jobsProbe({ env: {}, db }, oneRequest, runs(late));
    expect(p).toMatchObject({ status: "warning", using: "the host's cron (stopped)" });
    expect(p.detail).toContain("15 minutes ago");
    expect(p.detail).toContain("every 5 minutes");
    // A host that runs cron every 15 minutes, as set, isn't late yet.
    const slow = await jobsProbe(
      { env: { OCULUS_CRON_EVERY_MINUTES: "15" }, db },
      oneRequest,
      runs(late),
    );
    expect(slow.status).toBe("fallback");
    // Days late says days.
    const days = await jobsProbe(
      { env: {}, db },
      oneRequest,
      runs({ ...late, sinceStartSeconds: 3 * 86_400 }),
    );
    expect(days.detail).toContain("3 days ago");
  });

  it("warns when runs start but are cut off before their end", async () => {
    const never = await jobsProbe(
      { env: {}, db },
      oneRequest,
      runs({ sinceStartSeconds: 30, runs: 12 }),
    );
    expect(never).toMatchObject({ status: "warning", using: "the host's cron (cut off)" });
    expect(never.fix).toContain("OCULUS_CRON_SECONDS");
    const long = await jobsProbe(
      { env: {}, db },
      oneRequest,
      runs({ sinceStartSeconds: 30, sinceFinishSeconds: 7200, outcome: "ok", runs: 12 }),
    );
    expect(long.status).toBe("warning");
    expect(long.detail).toContain("2 hours");
  });

  it("warns when the last run that finished failed", async () => {
    const p = await jobsProbe(
      { env: {}, db },
      oneRequest,
      runs({ sinceStartSeconds: 30, sinceFinishSeconds: 25, outcome: "failed", runs: 3 }),
    );
    expect(p.status).toBe("warning");
    expect(p.detail).toContain("failed");
  });

  it("warns, naming only the error's code, when the runs can't be read", async () => {
    const p = await jobsProbe({ env: {}, db }, oneRequest, { cronRuns: fail("42P01") });
    expect(p.status).toBe("warning");
    expect(p.detail).toContain("42P01");
    expect(p.detail).not.toContain("/secret/path");
  });

  it("is part of the whole check, and fails on the Problems list when late", async () => {
    const r = await check(
      {},
      { cronRuns: () => Promise.resolve({ sinceStartSeconds: 4000, runs: 2 }) },
      { mode: "one-request", db: fakeDb("170000") },
    );
    const jobs = of(r, "jobs");
    expect(jobs?.status).toBe("warning");
    expect(r[1]?.feature).toBe("jobs");
    if (jobs !== undefined) expect(hostSelfCheck(jobs).ok).toBe(false);
  });

  it("puts the jobs result read now over the saved check, as a change when it differs", () => {
    const saved = [
      {
        feature: "serving",
        label: "Serving pages",
        status: "fallback" as const,
        using: "one-request mode (SH-1)",
        detail: "d",
        checkedAt: "2026-12-03T10:00:00.000Z",
        version: "1.4.0",
      },
      {
        feature: "jobs",
        label: "Background jobs",
        status: "fallback" as const,
        using: "the host's cron",
        detail: "It last ran 2 minutes ago.",
        checkedAt: "2026-12-03T10:00:00.000Z",
        version: "1.4.0",
      },
    ];
    const late: HostProbe = {
      feature: "jobs",
      label: "Background jobs",
      status: "warning",
      using: "the host's cron (stopped)",
      detail: "Late.",
      fix: "Add it.",
    };
    const now = "2026-12-04T10:00:00.000Z";
    const out = liveJobsOver(saved, late, now);
    expect(out[0]).toBe(saved[0]);
    expect(out[1]).toEqual({
      ...late,
      checkedAt: now,
      version: "1.4.0",
      previous: { status: "fallback", using: "the host's cron", at: "2026-12-03T10:00:00.000Z" },
    });
    // The same result again keeps the saved change, if any, and no new one.
    const same = liveJobsOver(saved, { ...late, ...saved[1], detail: "Now." }, now);
    expect(same[1]?.previous).toBeUndefined();
    expect(same[1]?.detail).toBe("Now.");
  });

  it("says spans in plain words", () => {
    expect(ago(1)).toBe("1 second");
    expect(ago(90)).toBe("90 seconds");
    expect(ago(600)).toBe("10 minutes");
    expect(ago(3 * 3600)).toBe("3 hours");
    expect(ago(86_400 * 2)).toBe("2 days");
  });
});

describe("the upload size in one-request mode (T-111g)", () => {
  const MIB = 1024 * 1024;
  const oneRequest = { using: "one-request mode (SH-1)" };

  it("is Oculus's own on a port, whatever PHP says", () => {
    const p = uploadsProbe(
      { env: { OCULUS_FILE_MAX_MIB: "200" }, phpLimits: { postMaxBytes: MIB } },
      { using: "a port of its own" },
    );
    expect(p).toMatchObject({ status: "ok", using: "Oculus's own limit, 200 MiB a file" });
  });

  it("says PHP's limits are read with web requests when cron runs the check", () => {
    const p = uploadsProbe({ env: {} }, oneRequest);
    expect(p.status).toBe("ok");
    expect(p.using).toContain("read with each web request");
  });

  it("names PHP's smaller limit as the real one, with the fix", () => {
    const p = uploadsProbe(
      {
        env: {},
        phpLimits: {
          postMaxBytes: 64 * MIB,
          uploadMaxBytes: 2 * MIB,
          memoryLimitBytes: 256 * MIB,
          maxExecutionSeconds: 120,
        },
      },
      oneRequest,
    );
    expect(p).toMatchObject({
      status: "fallback",
      using:
        "Oculus's own limit, 2048 MiB a file on a record (sent in pieces); PHP's limit, 62 MiB, elsewhere",
    });
    expect(p.detail).toContain("post_max_size 64 MiB");
    expect(p.detail).toContain("upload_max_filesize 2 MiB (not used");
    expect(p.detail).toContain("max_execution_time 120 s");
    expect(p.detail).toContain("up to Oculus's own limit of 2048 MiB");
    expect(p.fix).toContain("host's PHP settings");
    // Small enough to matter: a warning, on the Problems list.
    const tiny = uploadsProbe({ env: {}, phpLimits: { postMaxBytes: 2 * MIB } }, oneRequest);
    expect(tiny.status).toBe("warning");
    expect(hostSelfCheck(tiny).ok).toBe(false);
    // Larger than Oculus's own: Oculus's own, and fine.
    const big = uploadsProbe(
      { env: { OCULUS_FILE_MAX_MIB: "100" }, phpLimits: { postMaxBytes: 0, memoryLimitBytes: -1 } },
      oneRequest,
    );
    expect(big).toMatchObject({ status: "ok", using: "Oculus's own limit, 100 MiB a file" });
    expect(big.detail).toContain("post_max_size none");
  });

  it("counts only post_max_size when index.php spools bodies (S-199), and says so", () => {
    const p = uploadsProbe(
      {
        env: {},
        phpLimits: { postMaxBytes: 64 * MIB, memoryLimitBytes: 128 * MIB, spoolsBodies: true },
      },
      oneRequest,
    );
    expect(p).toMatchObject({
      status: "fallback",
      using:
        "Oculus's own limit, 2048 MiB a file on a record (sent in pieces); PHP's limit, 64 MiB, elsewhere",
    });
    expect(p.detail).toContain("memory_limit 128 MiB (not used for uploads");
    expect(p.fix).toContain("post_max_size");
    expect(p.fix).not.toContain("memory_limit");
  });

  it("is in the whole check, after the files folder", async () => {
    const r = await check({}, {}, { mode: "one-request" });
    const at = r.findIndex((p) => p.feature === "uploads");
    expect(at).toBeGreaterThan(r.findIndex((p) => p.feature === "files"));
  });
});

describe("the database", () => {
  it("stops without a connection, naming the setting only", async () => {
    const r = await check({});
    expect(of(r, "database")).toMatchObject({
      status: "stop",
      detail: "OCULUS_DATABASE_URL is not set.",
    });
  });

  it("stops on PostgreSQL older than 15, naming the version found", async () => {
    const r = await check({}, {}, { db: fakeDb("140010") });
    expect(of(r, "database")).toMatchObject({ status: "stop", using: "PostgreSQL 14" });
    expect(of(r, "database")?.detail).toContain("needs 15 or newer");
  });

  it("stops, never falls back, when the role can't be shown to be the plain writer", async () => {
    const r = await check({}, {}, { db: fakeDb("170002", true) });
    const db = of(r, "database");
    expect(db?.status).toBe("stop");
    expect(db?.fix).toContain("never runs with an owner's or superuser's rights");
  });

  it("warns when pg_dump is missing or older than the server", async () => {
    const missing = await check({}, { pgTools: fail("ENOENT") }, { db: fakeDb("170002") });
    expect(of(missing, "backups")).toMatchObject({ status: "warning", using: "none" });
    const old = await check(
      {},
      { pgTools: () => Promise.resolve({ major: 15 }) },
      { db: fakeDb("170002") },
    );
    expect(of(old, "backups")?.detail).toContain("older than the database");
    const ok = await check({}, {}, { db: fakeDb("170002") });
    expect(of(ok, "backups")).toMatchObject({ status: "ok", using: "pg_dump and pg_restore 17" });
  });

  it("warns when the tools are too new for a restore into the server, and says what to install (S-1150)", async () => {
    const tools = (major: number) => ({ pgTools: () => Promise.resolve({ major }) });
    const fresh = of(await check({}, tools(18), { db: fakeDb("150010") }), "backups");
    expect(fresh).toMatchObject({ status: "warning", using: "pg_dump and pg_restore 18" });
    expect(fresh?.detail).toContain("can't be restored into a PostgreSQL 15 database");
    expect(fresh?.fix).toContain("postgresql-client-15");
    for (const [major, server] of [
      [16, "150010"],
      [18, "170002"],
    ] as const) {
      const fine = await check({}, tools(major), { db: fakeDb(server) });
      expect(of(fine, "backups")?.status).toBe("ok");
    }
  });

  it("asks for tools at least as new as the server, and says what a database update needs without them (S-175)", async () => {
    const asked: number[] = [];
    await check(
      {},
      {
        pgTools: (_env, minMajor) => {
          asked.push(minMajor);
          return Promise.resolve({ major: 17 });
        },
      },
      { db: fakeDb("170002") },
    );
    expect(asked).toEqual([17]);
    const missing = await check({}, { pgTools: fail("ENOENT") }, { db: fakeDb("170002") });
    expect(of(missing, "backups")?.detail).toContain("confirms the host's own backup");
    expect(of(missing, "backups")?.fix).toContain(
      "check that they include the PostgreSQL database",
    );
  });
});

describe("images, scanning, email, outgoing connections", () => {
  // T-111f changed this: a refused child process now falls back to image
  // work in process, with smaller limits, instead of stopping it.
  it("falls back to image work in process when the host refuses child processes (T-111f)", async () => {
    const r = await check({}, { tryChild: fail("EAGAIN") });
    expect(of(r, "images")).toMatchObject({
      status: "warning",
      using: "in Oculus's own process, with smaller limits (T-111f)",
    });
    expect(of(r, "images")?.detail).toContain("EAGAIN");
    expect(of(r, "images")?.detail).toContain("12 MiB and 16 megapixels");
    expect(of(r, "images")?.detail).not.toContain("/secret/path");
    // On the Problems list: made without the decoder process's hard cap.
    const images = of(r, "images");
    if (images !== undefined) expect(hostSelfCheck(images).ok).toBe(false);
  });

  it("tries a child process twice before falling back (one refusal under load isn't enough)", async () => {
    let tries = 0;
    const r = await check(
      {},
      {
        tryChild: () => {
          tries++;
          return tries === 1
            ? Promise.reject(Object.assign(new Error("busy"), { code: "EAGAIN" }))
            : Promise.resolve();
        },
      },
    );
    expect(tries).toBe(2);
    expect(of(r, "images")).toMatchObject({ status: "ok" });
  });

  it("follows OCULUS_IMAGE_WORK: in process without asking, a stop when a process is required and refused", async () => {
    let tried = false;
    const forced = await check(
      { OCULUS_IMAGE_WORK: "in-process" },
      {
        tryChild: () => {
          tried = true;
          return Promise.resolve();
        },
      },
    );
    expect(tried).toBe(false);
    expect(of(forced, "images")).toMatchObject({ status: "fallback" });
    expect(of(forced, "images")?.using).toContain("OCULUS_IMAGE_WORK");
    const required = await check({ OCULUS_IMAGE_WORK: "process" }, { tryChild: fail("EPERM") });
    expect(of(required, "images")).toMatchObject({ status: "stop", using: "none" });
    const fine = await check({ OCULUS_IMAGE_WORK: "process" });
    expect(of(fine, "images")).toMatchObject({ status: "ok" });
    const wrong = await check({ OCULUS_IMAGE_WORK: "threads please" });
    expect(of(wrong, "images")).toMatchObject({ status: "stop" });
    expect(of(wrong, "images")?.detail).not.toContain("threads please");
    expect(imageWorkFromEnv({})).toBe("auto");
    expect(imageWorkFromEnv({ OCULUS_IMAGE_WORK: " auto " })).toBe("auto");
  });

  it("warns with no scanner, or one that doesn't answer; ok when it answers", async () => {
    // No scanner at all is accepted (warn and keep running): off the Problems list.
    expect(of(await check({}), "scanning")).toMatchObject({
      status: "warning",
      using: "none",
      accepted: true,
    });
    const env = { OCULUS_CLAMD_SOCKET: "/run/clamav/clamd.ctl" };
    expect(of(await check(env), "scanning")).toMatchObject({
      status: "ok",
      using: "clamd on its socket",
    });
    expect(
      of(await check(env, { clamdAnswers: () => Promise.resolve(false) }), "scanning"),
    ).toMatchObject({
      status: "warning",
    });
    // As one of Oculus's checks on itself, still accepted: "Run the checks"
    // keeps it off the Problems list too (S-308).
    const none = of(await check({}), "scanning");
    if (none === undefined) throw new Error("no scanning probe");
    expect(hostSelfCheck(none)).toMatchObject({ ok: false, accepted: true });
    // One set up that doesn't answer is a real problem, listed.
    const silent = of(await check(env, { clamdAnswers: () => Promise.resolve(false) }), "scanning");
    if (silent === undefined) throw new Error("no scanning probe");
    expect(hostSelfCheck(silent).accepted).toBeUndefined();
    expect(
      of(await check(env, { clamdAnswers: () => Promise.resolve(false) }), "scanning")?.accepted,
    ).toBeUndefined();
    expect(
      of(await check({ OCULUS_CLAMD_PORT: "x", OCULUS_CLAMD_HOST: "127.0.0.1" }), "scanning")
        ?.status,
    ).toBe("stop");
  });

  const smtp = {
    OCULUS_SMTP_HOST: "mail.invented.example",
    OCULUS_SMTP_PORT: "587",
    OCULUS_SMTP_USER: "invented",
    OCULUS_SMTP_PASSWORD: "invented-secret-value",
    OCULUS_MAIL_FROM: "archives@invented.example",
  };

  it("signs in to the mail server without sending, and names why it failed in plain words", async () => {
    expect(of(await check(smtp), "email")).toMatchObject({
      status: "ok",
      using: "SMTP (STARTTLS)",
    });
    const cases: [string, string][] = [
      ["ECONNREFUSED", "refused the connection"],
      ["ETIMEDOUT", "block outgoing mail"],
      ["EAUTH", "sign-in was refused"],
      ["ENOTFOUND", "name wasn't found"],
    ];
    for (const [code, words] of cases) {
      const p = of(await check(smtp, { verifySmtp: fail(code) }), "email");
      expect(p?.status, code).toBe("warning");
      expect(p?.detail, code).toContain(words);
    }
    // As the mail library really gives them (S-1552): one code for every
    // fault of the connection, the reason in `originalCode`.
    const socket = (originalCode: string) => () =>
      Promise.reject(Object.assign(new Error("x"), { code: "ESOCKET", originalCode }));
    for (const [code, words] of [
      ["ECONNREFUSED", "refused the connection"],
      ["ETIMEDOUT", "block outgoing mail"],
      ["ERR_SSL_WRONG_VERSION_NUMBER", "TLS failed"],
      ["DEPTH_ZERO_SELF_SIGNED_CERT", "certificate"],
      ["ERR_TLS_CERT_ALTNAME_INVALID", "certificate"],
    ] as const) {
      const p = of(await check(smtp, { verifySmtp: socket(code) }), "email");
      expect(p?.detail, code).toContain(words);
    }
    const closed = await check(
      { ...smtp, OCULUS_SMTP_HOST: "127.0.0.1", OCULUS_SMTP_PORT: "1" },
      { verifySmtp: defaultHostCheckDeps.verifySmtp },
    );
    expect(of(closed, "email")?.detail).toContain("refused the connection");
    expect(of(await check({}), "email")).toMatchObject({ status: "warning", using: "none" });
    expect(of(await check({ ...smtp, OCULUS_SMTP_PORT: "nope" }), "email")).toMatchObject({
      status: "stop",
    });
  });

  it("warns when GitHub can't be reached, and needs nothing with updates off", async () => {
    expect(of(await check({}), "outgoing")).toMatchObject({ status: "ok" });
    expect(of(await check({}, { reach: fail("ECONNRESET") }), "outgoing")).toMatchObject({
      status: "warning",
    });
    let asked = false;
    const off = await check(
      { OCULUS_UPDATE_SOURCE: "off" },
      {
        reach: () => {
          asked = true;
          return Promise.reject(new Error("no"));
        },
      },
    );
    expect(asked).toBe(false);
    expect(of(off, "outgoing")).toMatchObject({ status: "ok", using: "none needed" });
  });
});

describe("the files folder", () => {
  it("is ok writable and outside the website's folder, and leaves nothing behind", async () => {
    const dir = await folder("oculus-files");
    const r = await check({ OCULUS_FILES_DIR: dir });
    expect(of(r, "files")).toMatchObject({ status: "ok" });
    expect(await readdir(dir)).toEqual([]);
  });

  it("stops when unset, relative, missing, or inside the website's folder", async () => {
    expect(of(await check({}), "files")?.status).toBe("stop");
    expect(of(await check({ OCULUS_FILES_DIR: "oculus-files" }), "files")?.status).toBe("stop");
    expect(of(await check({ OCULUS_FILES_DIR: "/no/such/oculus/folder" }), "files")?.status).toBe(
      "stop",
    );
    const inside = await folder("public_html", "files");
    const p = of(await check({ OCULUS_FILES_DIR: inside }), "files");
    expect(p?.status).toBe("stop");
    expect(p?.detail).toContain("inside the website's own folder");
  });

  it("warns below the free-space floor", async () => {
    const dir = await folder("files");
    const r = await check(
      { OCULUS_FILES_DIR: dir, OCULUS_FILES_MIN_FREE_MIB: "1024" },
      { freeBytes: () => Promise.resolve(100 * 1024 ** 2) },
    );
    expect(of(r, "files")).toMatchObject({ status: "warning" });
  });

  it("warns before the disk runs low, not only once uploads stop (T-208d)", async () => {
    const dir = await folder("files");
    const free = async (gib: number) =>
      of(
        await check(
          { OCULUS_FILES_DIR: dir },
          { freeBytes: () => Promise.resolve(gib * 1024 ** 3) },
        ),
        "files",
      );
    expect(await free(4.5)).toMatchObject({
      status: "warning",
      detail:
        "The server's disk is filling up: 4.5 GiB is free. Files, records and pages all need room, and uploads stop below 2048 MiB.",
    });
    expect(await free(5.5)).toMatchObject({ status: "ok" });
  });
});

describe("the hosting plan's disk space (T-208d)", () => {
  const holding = (database: number, files: number) => ({
    rows: (query: { text: string }) =>
      Promise.resolve(
        query.text.includes("pg_database_size")
          ? [{ database: String(database * 1024 ** 3), files: String(files * 1024 ** 3) }]
          : [],
      ),
    execute: () => Promise.resolve(0),
  });
  const plan = async (gib: string, db?: unknown) =>
    of(await check({ OCULUS_DISK_LIMIT_GIB: gib }, {}, { db }), "disk");

  it("warns while there is still room, from what the database and the files take", async () => {
    expect(await plan("40", holding(1, 20))).toMatchObject({
      status: "ok",
      detail: expect.stringContaining(
        "uses 21.0 of your plan's 40 GiB (the database 1.0, stored files 20.0)",
      ) as string,
    });
    // A tenth of the plan left, or 3 GiB, whichever is more.
    expect(await plan("40", holding(1, 35.5))).toMatchObject({ status: "warning" });
    expect(await plan("10", holding(1, 6.5))).toMatchObject({ status: "warning" });
    expect(await plan("10", holding(1, 5))).toMatchObject({ status: "ok" });
  });

  it("says nothing unless the plan's space is set, and says when it is set wrong", async () => {
    expect(await plan("", holding(1, 1))).toBeUndefined();
    expect(await plan("40")).toBeUndefined();
    for (const wrong of ["40 GB", "0", "-1", "4.5"]) {
      const said = await plan(wrong, holding(1, 1));
      expect(said).toMatchObject({ status: "warning", using: "unknown" });
      expect(said?.detail).not.toContain(wrong);
    }
  });
});

describe("restart and the admin's build", () => {
  it("restarts by the process manager with OCULUS_UPDATE_RESTART=exit, else by hand", async () => {
    expect(of(await check({ OCULUS_UPDATE_RESTART: "exit" }), "restart")).toMatchObject({
      status: "ok",
    });
    expect(of(await check({}), "restart")).toMatchObject({ status: "warning", using: "by hand" });
  });

  it("stops without the admin's build (shared hosts can't always build it)", async () => {
    const r = await check({}, {}, { adminDir: "/no/such/admin/dist" });
    expect(of(r, "admin")).toMatchObject({ status: "stop" });
    expect(of(r, "admin")?.fix).toContain("upload packages/admin/dist");
  });
});

describe("the report", () => {
  it("never holds a setting's value or an error's message", async () => {
    const secret = "invented-secret-value";
    const r = await check(
      {
        OCULUS_SMTP_HOST: "mail.invented.example",
        OCULUS_SMTP_USER: "invented",
        OCULUS_SMTP_PASSWORD: secret,
        OCULUS_MAIL_FROM: "archives@invented.example",
        OCULUS_FILES_DIR: "/no/such/secret-place",
      },
      { verifySmtp: fail("EAUTH"), tryChild: fail("EPERM"), reach: fail("ENOTFOUND") },
    );
    const text = hostReportLines(r).join("\n");
    expect(text).not.toContain(secret);
    expect(text).not.toContain("secret-place");
    expect(text).not.toContain("/secret/path");
  });

  it("ends with a summary: stops first, then warnings", async () => {
    const dir = await folder("files");
    const admin = await folder("dist");
    await import("node:fs/promises").then((fs) => fs.writeFile(join(admin, "index.html"), ""));
    const lines = hostReportLines(
      await check(
        {
          OCULUS_FILES_DIR: dir,
          OCULUS_UPDATE_RESTART: "exit",
          OCULUS_CLAMD_SOCKET: "/run/clamd.ctl",
          OCULUS_SMTP_HOST: "mail.invented.example",
          OCULUS_MAIL_FROM: "a@invented.example",
        },
        {},
        { db: fakeDb("170002"), adminDir: admin },
      ),
    );
    // The fake database fails the writer check: one stop.
    expect(lines.at(-1)).toBe("1 problem stop Oculus from working here; fix them first.");
  });

  it("the command prints the report and exits 1 on a stop, 2 on bad usage", async () => {
    const out: string[] = [];
    const io = { out: (l: string) => out.push(l), err: (l: string) => out.push(l) };
    expect(await runHostCheckCli(["--nope"], {}, io)).toBe(2);
    out.length = 0;
    const code = await runHostCheckCli([], {}, io, { deps: good, adminDir: "/no/such" });
    expect(code).toBe(1);
    expect(out.some((l) => l.startsWith("STOP     Database"))).toBe(true);
  });
});

describe("as one of Oculus's checks on itself (the Problems screen)", () => {
  it("passes ok and fallback, fails warnings and stops with the fix", () => {
    const probe = (status: HostProbe["status"]): HostProbe => ({
      feature: "files",
      label: "Files folder",
      status,
      using: "the files folder",
      detail: "Found.",
      fix: "Do this.",
    });
    expect(hostSelfCheck(probe("ok"))).toEqual({
      check: "host: files folder",
      ok: true,
      detail: "Using the files folder. Found.",
    });
    expect(hostSelfCheck(probe("fallback"))).toMatchObject({
      ok: true,
      detail: "Using the files folder. Found. Do this.",
    });
    expect(hostSelfCheck(probe("warning")).ok).toBe(false);
    expect(hostSelfCheck({ ...probe("stop"), using: "none" })).toEqual({
      check: "host: files folder",
      ok: false,
      detail: "Found. Do this.",
    });
  });
});

describe("reading text from scans (T-117b, D-401)", () => {
  it("names Tesseract's version and languages when the command is there", async () => {
    const p = of(await check({}), "ocr");
    expect(p).toMatchObject({ status: "ok", detail: "Languages: eng, spa." });
    expect(p?.using).toContain("Tesseract 5.3.4");
  });

  it("says plainly when the host can't, without putting it on the Problems list", async () => {
    const none = of(await check({}, { tesseract: fail("ENOENT") }), "ocr");
    expect(none?.status).toBe("warning");
    expect(none?.detail).toContain("can't read text from scans");
    expect(none?.detail).toContain("ENOENT");
    expect(none?.detail).not.toContain("/secret/path");
    expect(none?.accepted).toBe(true);
    if (none !== undefined) expect(hostSelfCheck(none).accepted).toBe(true);
    const off = of(await check({}, { tesseract: () => Promise.resolve(undefined) }), "ocr");
    expect(off).toMatchObject({ status: "warning", accepted: true });
    const old = of(
      await check(
        {},
        {
          tesseract: () => Promise.resolve({ version: "3.05", major: 3, languages: ["eng"] }),
        },
      ),
      "ocr",
    );
    expect(old?.status).toBe("warning");
    expect(old?.accepted).toBeUndefined();
    const bare = of(
      await check(
        {},
        {
          tesseract: () => Promise.resolve({ version: "5.0", major: 5, languages: [] }),
        },
      ),
      "ocr",
    );
    expect(bare?.detail).toContain("no languages");
  });

  it("says the built-in engine reads scans where there is no command (T-117c)", async () => {
    const p = of(
      await check(
        {},
        {
          tesseract: () =>
            Promise.resolve({
              version: "5 (built in, tesseract.js-core 7.0.0)",
              major: 5,
              languages: ["eng", "spa"],
              engine: "wasm" as const,
            }),
        },
      ),
      "ocr",
    );
    expect(p?.status).toBe("ok");
    expect(p?.using).toContain("built in");
    expect(p?.detail).toContain("built-in engine");
    expect(p?.detail).toContain("eng, spa");
  });

  it("asks the real command, when this machine has one, through the same code the job uses", async () => {
    const { findTesseract, tesseractCommand } = await import("./ocr.js");
    expect(tesseractCommand({ OCULUS_OCR: "off" })).toBeUndefined();
    expect(() => tesseractCommand({ OCULUS_TESSERACT: "tesseract; rm -rf /" })).toThrow(
      "full path",
    );
    expect(() => tesseractCommand({ OCULUS_OCR: "maybe" })).toThrow();
    await expect(findTesseract({ OCULUS_TESSERACT: "/nonexistent/tesseract" })).rejects.toThrow();
    const found = await findTesseract(process.env).catch(() => undefined);
    if (found === undefined) return; // No Tesseract on this machine: nothing more to ask.
    expect(found.major).toBeGreaterThanOrEqual(4);
    expect(found.languages).not.toContain("osd");
  });
});
