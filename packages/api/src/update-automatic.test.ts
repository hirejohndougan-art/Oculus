// Automatic updates (T-106b, D-208), in a throwaway updates folder with the
// release scripts stubbed and a fake GitHub (no network): off by default
// and outside the window nothing happens; a release that doesn't change the
// database is downloaded, checked and installed as "automatic"; one that
// does is downloaded and checked but never installed, even when the
// manifest published beside it said it changes nothing; a failed step is
// recorded, written to the change log, and not retried at once; and the
// settings refuse anything but whole hours and a yes or no.
import { readlink, rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildRelease } from "./release-cli.js";
import {
  AutomaticUpdates,
  RETRY_DOWNLOAD_MS,
  RETRY_INSTALL_MS,
  inWindow,
} from "./update-automatic.js";
import type { AutomaticChangeLog } from "./update-change-log.js";
import { GitHubReleases, UpdateChecker } from "./update-github.js";
import {
  FakeGitHub,
  OWNER,
  REPO,
  runningRelease,
  signedRelease,
} from "./update-github.fixtures.js";
import {
  UpdateManager,
  UpdateRefusal,
  type HistoryEntry,
  type RunScript,
} from "./update-manager.js";
import {
  BUILT_AT,
  releaseFiles,
  tempDir,
  testKey,
  testPackage,
  writeTemp,
  type TestKey,
} from "./update.fixtures.js";

const MANAGER = "33333333-3333-4333-8333-333333333333";
let home: string;
let scratch: string;
let key: TestKey;
let github: FakeGitHub;
let now: number;
let hourNow: number;
let scripts: string[];
let logged: { kind: string; version: string; from: string | null }[];
let settings: { userId: string; enabled: boolean }[];
let history: HistoryEntry[];

const runScript: RunScript = (script) => {
  scripts.push(script);
  return Promise.resolve({ code: 0, output: "" });
};
const changeLog: AutomaticChangeLog = {
  step: (kind, version, from) => {
    logged.push({ kind, version, from });
    return Promise.resolve();
  },
  setting: (userId, enabled) => {
    settings.push({ userId, enabled });
    return Promise.resolve();
  },
};

function manager(): UpdateManager {
  return new UpdateManager({
    home,
    keys: key.trusted,
    runScript,
    runningRoot: join(home, "current"),
    changeLog: (entry) => {
      history.push(entry);
      return Promise.resolve();
    },
  });
}

let m: UpdateManager;
let checker: UpdateChecker;

function automatic(): AutomaticUpdates {
  return new AutomaticUpdates({
    manager: m,
    checker,
    changeLog,
    clock: () => now,
    hourOf: () => hourNow,
    timeZone: "America/Chicago",
  });
}

beforeEach(async () => {
  home = await tempDir("update-automatic");
  scratch = await tempDir("update-automatic-scratch");
  key = testKey();
  github = new FakeGitHub();
  now = Date.parse("2026-12-01T09:00:00Z");
  hourNow = 3;
  scripts = [];
  logged = [];
  settings = [];
  history = [];
  // 1.0.0 installed and running from the updates folder.
  const first = manager();
  await first.verifyInto(await writeTemp(scratch, "first.zip", testPackage(key, "1.0.0")));
  await first.install("1.0.0", "release-cli", undefined, {
    requireRunningFromCurrent: false,
    fallbackUrl: "postgresql://owner@db.example.org/invented",
    fallbackWriterRole: "oculus_writer",
  });
  scripts = [];
  history = [];
  m = manager();
  checker = new UpdateChecker({
    releases: new GitHubReleases({ owner: OWNER, repo: REPO, get: github.get }),
    keys: key.trusted,
    home,
    runningRoot: join(home, "current"),
    maxPackageBytes: m.maxPackageBytes,
  });
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
  await rm(scratch, { recursive: true, force: true });
});

async function on(a: AutomaticUpdates, windowStart = 2, windowEnd = 5) {
  return a.set(MANAGER, { enabled: true, windowStart, windowEnd });
}

describe("automatic updates", () => {
  it("are off by default and do nothing", async () => {
    github.releases = [signedRelease(key, "1.1.0")];
    await checker.check();
    const a = automatic();
    expect(await a.status()).toMatchObject({ enabled: false, windowStart: 2, windowEnd: 5 });
    const seen = github.seen.length;
    await a.tick();
    expect(github.seen.length).toBe(seen);
    expect((await m.status()).pending).toBeNull();
  });

  it("install a release that doesn't change the database, in the window, as automatic", async () => {
    github.releases = [signedRelease(key, "1.1.0")];
    await checker.check();
    const a = automatic();
    await on(a);
    expect(settings).toEqual([{ userId: MANAGER, enabled: true }]);
    hourNow = 12;
    await a.tick();
    expect((await m.status()).pending).toBeNull();
    hourNow = 3;
    await a.tick();
    expect(await readlink(join(home, "current"))).toBe(join("releases", "1.1.0"));
    expect(history).toEqual([
      expect.objectContaining({
        kind: "install",
        version: "1.1.0",
        from: "1.0.0",
        by: "automatic",
      }),
    ]);
    expect((await a.status()).last).toMatchObject({ version: "1.1.0", outcome: "installed" });
    // No backup, migration or grant: the database is unchanged.
    expect(scripts).toEqual([]);
    expect(logged).toEqual([]);
    // Nothing more for that version.
    await a.tick();
    expect(history).toHaveLength(1);
  });

  it("don't put back a release a person installed and went back from (S-1861)", async () => {
    github.releases = [signedRelease(key, "1.1.0")];
    await checker.check();
    const a = automatic();
    await on(a);
    await checker.startDownload(m, "1.1.0");
    await m.idle();
    m.startInstall("1.1.0", MANAGER);
    await m.idle();
    m = manager();
    m.startRollback("1.0.0", MANAGER);
    await m.idle();
    expect(await readlink(join(home, "current"))).toBe(join("releases", "1.0.0"));
    const next = automatic();
    await next.tick();
    expect(await readlink(join(home, "current"))).toBe(join("releases", "1.0.0"));
    expect((await m.status()).pending).toBeNull();
    // The release after it is installed as usual.
    github.releases = [signedRelease(key, "1.2.0", { firstId: 200 })];
    await checker.check();
    await next.tick();
    expect(await readlink(join(home, "current"))).toBe(join("releases", "1.2.0"));
  });

  it("leave a newer package a person uploaded waiting (S-1861)", async () => {
    await m.verifyInto(await writeTemp(scratch, "newer.zip", testPackage(key, "2.0.0")));
    github.releases = [signedRelease(key, "1.1.0")];
    await checker.check();
    const a = automatic();
    await on(a);
    await a.tick();
    expect((await m.status()).pending?.version).toBe("2.0.0");
    expect(await readlink(join(home, "current"))).toBe(join("releases", "1.0.0"));
  });

  it("never install a release that changes the database: it waits for the command", async () => {
    github.releases = [
      signedRelease(key, "1.1.0", { migrations: ["0001_start.sql", "0002_more.sql"] }),
    ];
    await checker.check();
    const a = automatic();
    await on(a);
    await a.tick();
    const status = await m.status();
    expect(status.pending).toMatchObject({ version: "1.1.0", newMigrations: ["0002_more.sql"] });
    expect(await readlink(join(home, "current"))).toBe(join("releases", "1.0.0"));
    expect(scripts).toEqual([]);
    expect(history).toEqual([]);
    expect(await a.lastFor("1.1.0")).toMatchObject({ outcome: "waiting_for_command" });
    expect(logged).toEqual([{ kind: "update_downloaded", version: "1.1.0", from: "1.0.0" }]);
    await a.tick();
    expect(logged).toHaveLength(1);
  });

  it("decide from the checked package, not the manifest published beside it", async () => {
    // The same version signed twice: the published manifest says no
    // database change, the package itself brings a migration.
    const quiet = buildRelease(releaseFiles("1.1.0"), {
      version: "1.1.0",
      builtAt: BUILT_AT,
      notes: "Nothing to see.",
      key: key.pem,
    });
    const loud = buildRelease(releaseFiles("1.1.0", ["0001_start.sql", "0002_more.sql"]), {
      version: "1.1.0",
      builtAt: BUILT_AT,
      notes: "Nothing to see.",
      key: key.pem,
    });
    github.releases = [
      {
        tag: "v1.1.0",
        assets: [
          { id: 1, name: "oculus-1.1.0.zip", data: loud.zip },
          { id: 2, name: "oculus-1.1.0.update.json", data: quiet.manifest },
          { id: 3, name: "oculus-1.1.0.update.sig", data: quiet.signature },
        ],
      },
    ];
    await checker.check();
    expect((await checker.state()).available?.changesDatabase).toBe(false);
    const a = automatic();
    await on(a);
    await a.tick();
    expect(await readlink(join(home, "current"))).toBe(join("releases", "1.0.0"));
    expect(await a.lastFor("1.1.0")).toMatchObject({ outcome: "waiting_for_command" });
    expect(scripts).toEqual([]);
  });

  it("do nothing on a server not running from the updates folder (review)", async () => {
    github.releases = [signedRelease(key, "1.1.0")];
    await checker.check();
    const elsewhere = await runningRelease(join(scratch, "elsewhere"), "1.0.0");
    m = new UpdateManager({ home, keys: key.trusted, runScript, runningRoot: elsewhere });
    const a = automatic();
    await on(a);
    const seen = github.seen.length;
    await a.tick();
    expect(github.seen.length).toBe(seen);
    expect((await m.status()).pending).toBeNull();
    expect(await a.lastFor("1.1.0")).toBeNull();
    expect(logged).toEqual([]);
  });

  it("record a failed install, write it to the change log, and wait before trying again", async () => {
    github.releases = [signedRelease(key, "1.1.0")];
    await checker.check();
    // The waiting release's record vanishes as the install starts: it fails (`not_pending`).
    const a = automatic();
    await on(a);
    const original = m.startInstall.bind(m);
    m.startInstall = (version: unknown, by: string) => {
      void rm(join(home, "releases", "1.1.0.verified.json"), { force: true });
      original(version, by);
    };
    await a.tick();
    expect(await a.lastFor("1.1.0")).toMatchObject({
      outcome: "failed",
      step: "install",
      code: "not_pending",
    });
    expect(await readlink(join(home, "current"))).toBe(join("releases", "1.0.0"));
    expect(logged).toEqual([{ kind: "update_failed", version: "1.1.0", from: "1.0.0" }]);
    m.startInstall = original;
    await a.tick();
    expect(logged).toHaveLength(1);
    // A day later it is downloaded again and installed.
    now += RETRY_INSTALL_MS + 1;
    await a.tick();
    expect(await readlink(join(home, "current"))).toBe(join("releases", "1.1.0"));
  });

  it("record a failed download and try again after an hour", async () => {
    const r = signedRelease(key, "1.1.0");
    github.releases = [r];
    await checker.check();
    github.assetHost = "https://evil.example.org";
    const a = automatic();
    await on(a);
    await a.tick();
    expect(await a.lastFor("1.1.0")).toMatchObject({
      outcome: "failed",
      step: "download",
      code: "not_github",
    });
    github.assetHost = "https://objects.githubusercontent.com";
    await a.tick();
    expect((await m.status()).pending).toBeNull();
    now += RETRY_DOWNLOAD_MS + 1;
    await a.tick();
    expect(await readlink(join(home, "current"))).toBe(join("releases", "1.1.0"));
  });

  it("don't install when turned off or the window closed while it downloaded (review)", async () => {
    const r = signedRelease(key, "1.1.0");
    github.releases = [r];
    await checker.check();
    const a = automatic();
    await on(a);
    github.overrides.set("https://objects.githubusercontent.com/assets/100?signed=1", () => {
      hourNow = 12;
      return { status: 200, headers: { "content-length": String(r.zip.length) }, body: r.zip };
    });
    await a.tick();
    expect((await m.status()).pending?.version).toBe("1.1.0");
    expect(await readlink(join(home, "current"))).toBe(join("releases", "1.0.0"));
    expect(history).toEqual([]);
  });

  it("the install itself refuses an automatic install that changes the database (review)", async () => {
    const withOwner = new UpdateManager({
      home,
      keys: key.trusted,
      runScript,
      runningRoot: join(home, "current"),
      migrateUrl: "postgresql://owner@db.example.org/invented",
      writerRole: "oculus_writer",
    });
    await withOwner.verifyInto(
      await writeTemp(
        scratch,
        "more.zip",
        testPackage(key, "1.1.0", ["0001_start.sql", "0002_more.sql"]),
      ),
    );
    let code = "accepted";
    try {
      await withOwner.install("1.1.0", "automatic");
    } catch (error) {
      if (error instanceof UpdateRefusal) code = error.code;
    }
    expect(code).toBe("automatic_needs_command");
    expect(scripts).toEqual([]);
    expect(await readlink(join(home, "current"))).toBe(join("releases", "1.0.0"));
  });

  it("leave a person's job alone", async () => {
    github.releases = [signedRelease(key, "1.1.0")];
    await checker.check();
    const a = automatic();
    await on(a);
    await m.startUpload(1000);
    await a.tick();
    expect((await m.status()).pending).toBeNull();
    expect(await a.lastFor("1.1.0")).toBeNull();
  });

  it("keep their settings in the updates folder, and log turning on and off only", async () => {
    const a = automatic();
    await on(a, 22, 4);
    await a.set(MANAGER, { enabled: true, windowStart: 1, windowEnd: 3 });
    await a.set(MANAGER, { enabled: false, windowStart: 1, windowEnd: 3 });
    expect(settings).toEqual([
      { userId: MANAGER, enabled: true },
      { userId: MANAGER, enabled: false },
    ]);
    expect(await automatic().status()).toMatchObject({
      enabled: false,
      windowStart: 1,
      windowEnd: 3,
      changedBy: MANAGER,
      timeZone: "America/Chicago",
    });
  });

  it.each([
    [{ enabled: "yes", windowStart: 1, windowEnd: 3 }, "invalid_setting"],
    [{ enabled: true, windowStart: 1, windowEnd: 1 }, "invalid_window"],
    [{ enabled: true, windowStart: -1, windowEnd: 3 }, "invalid_window"],
    [{ enabled: true, windowStart: 1, windowEnd: 24 }, "invalid_window"],
    [{ enabled: true, windowStart: 1.5, windowEnd: 3 }, "invalid_window"],
    [{ enabled: true, windowStart: "1", windowEnd: 3 }, "invalid_window"],
  ])("refuse %j", async (body, code) => {
    let got = "accepted";
    try {
      await automatic().set(MANAGER, body);
    } catch (error) {
      if (error instanceof UpdateRefusal) got = error.code;
    }
    expect(got).toBe(code);
  });

  it("windows may run over midnight", () => {
    expect(inWindow(23, 22, 4)).toBe(true);
    expect(inWindow(3, 22, 4)).toBe(true);
    expect(inWindow(4, 22, 4)).toBe(false);
    expect(inWindow(12, 22, 4)).toBe(false);
    expect(inWindow(2, 2, 5)).toBe(true);
    expect(inWindow(5, 2, 5)).toBe(false);
  });
});
