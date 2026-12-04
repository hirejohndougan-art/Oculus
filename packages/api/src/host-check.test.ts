// The host check (T-111a, D-234): each probe's result from what the host
// does, with the host's actions replaced; the files folder and the database
// for real. Every name is invented.
import { mkdtemp, mkdir, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  hostReportLines,
  hostSelfCheck,
  imageWorkFromEnv,
  runHostCheck,
  type HostCheckDeps,
  type HostProbe,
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
    // One set up that doesn't answer is a real problem, listed.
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
