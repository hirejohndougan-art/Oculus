// Updates from GitHub (T-106, D-207), against a fake GitHub behind the
// transport (update-github.fixtures.ts): no request leaves the process. The
// settings; which addresses count as public; the check (only a release
// whose manifest published beside it is signed by a trusted key and says
// the tag's version is offered; drafts, older versions and pre-releases
// left out; what the notice shows comes from the signed manifest, never
// GitHub's text); every redirect checked (HTTPS, GitHub's hosts, a limit);
// the token sent to the API host only; size, time and stall limits; the
// download into the waiting update through D-092's check, resumed with a
// range; and the notice's dismissal per person.
import { mkdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  GitHubReleases,
  MAX_LIST_BYTES,
  UpdateChecker,
  githubSourceFromEnv,
  httpsGet,
  publicAddress,
  publicLookup,
  updateCheckerFromEnv,
} from "./update-github.js";
import {
  FakeGitHub,
  OWNER,
  REPO,
  runningRelease,
  signedRelease,
} from "./update-github.fixtures.js";
import { UpdateManager, UpdateRefusal, type RunScript } from "./update-manager.js";
import { tempDir, testKey, type TestKey } from "./update.fixtures.js";

let home: string;
let running: string;
let key: TestKey;
let github: FakeGitHub;
const events: { event: string; fields: Readonly<Record<string, string>> }[] = [];
const runScript: RunScript = () => Promise.resolve({ code: 0, output: "" });

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";

beforeEach(async () => {
  home = await tempDir("update-github");
  running = await runningRelease(await tempDir("update-github-running"), "1.0.0");
  key = testKey();
  github = new FakeGitHub();
  events.length = 0;
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
  await rm(running, { recursive: true, force: true });
});

function releases(extra: Partial<ConstructorParameters<typeof GitHubReleases>[0]> = {}) {
  return new GitHubReleases({
    owner: OWNER,
    repo: REPO,
    get: github.get,
    sleep: () => Promise.resolve(),
    ...extra,
  });
}

function checker(
  extra: Partial<Omit<ConstructorParameters<typeof UpdateChecker>[0], "home">> & {
    readonly home?: string | null;
  } = {},
) {
  const { home: kept, ...rest } = extra;
  return new UpdateChecker({
    releases: releases(),
    keys: key.trusted,
    ...(kept === null ? {} : { home: kept ?? home }),
    runningRoot: running,
    maxPackageBytes: 64 * 1024 * 1024,
    log: (event, fields) => events.push({ event, fields }),
    ...rest,
  });
}

function manager(): UpdateManager {
  return new UpdateManager({ home, keys: key.trusted, runScript, runningRoot: running });
}

async function code(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    if (error instanceof UpdateRefusal) return error.code;
    throw error;
  }
  return "accepted";
}

describe("settings", () => {
  it("defaults to this project's releases, once a day, without pre-releases", () => {
    expect(githubSourceFromEnv({})).toEqual({
      owner: "hirejohndougan-art",
      repo: "Oculus",
      intervalMs: 24 * 3_600_000,
      prereleases: false,
    });
  });

  it("takes a fork, a token, an interval and pre-releases; off turns it off", () => {
    expect(
      githubSourceFromEnv({
        OCULUS_UPDATE_SOURCE: "github:another-org/oculus-fork",
        OCULUS_UPDATE_GITHUB_TOKEN: "github_pat_INVENTEDinventedINVENTED0000",
        OCULUS_UPDATE_CHECK_HOURS: "6",
        OCULUS_UPDATE_PRERELEASES: "on",
      }),
    ).toEqual({
      owner: "another-org",
      repo: "oculus-fork",
      token: "github_pat_INVENTEDinventedINVENTED0000",
      intervalMs: 6 * 3_600_000,
      prereleases: true,
    });
    expect(githubSourceFromEnv({ OCULUS_UPDATE_SOURCE: "off" })).toBeUndefined();
  });

  it.each([
    [{ OCULUS_UPDATE_SOURCE: "https://evil.example.org/repo" }, "OCULUS_UPDATE_SOURCE"],
    [{ OCULUS_UPDATE_SOURCE: "github:../etc" }, "OCULUS_UPDATE_SOURCE"],
    [{ OCULUS_UPDATE_SOURCE: "github:a/b/c" }, "OCULUS_UPDATE_SOURCE"],
    [{ OCULUS_UPDATE_SOURCE: "github:owner/.." }, "OCULUS_UPDATE_SOURCE"],
    [{ OCULUS_UPDATE_GITHUB_TOKEN: "token with spaces and more" }, "OCULUS_UPDATE_GITHUB_TOKEN"],
    [{ OCULUS_UPDATE_CHECK_HOURS: "0" }, "OCULUS_UPDATE_CHECK_HOURS"],
    [{ OCULUS_UPDATE_CHECK_HOURS: "1.5" }, "OCULUS_UPDATE_CHECK_HOURS"],
    [{ OCULUS_UPDATE_CHECK_HOURS: "169" }, "OCULUS_UPDATE_CHECK_HOURS"],
    [{ OCULUS_UPDATE_PRERELEASES: "yes" }, "OCULUS_UPDATE_PRERELEASES"],
  ])("refuses %j, naming the variable but not the value", (env, name) => {
    let message = "";
    try {
      githubSourceFromEnv(env);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain(name);
    for (const value of Object.values(env)) expect(message).not.toContain(value);
  });

  it("checks nothing without update keys", () => {
    expect(updateCheckerFromEnv({}, { keys: undefined, maxPackageBytes: 1 })).toBeUndefined();
    expect(updateCheckerFromEnv({}, { keys: key.trusted, maxPackageBytes: 1 })).toBeInstanceOf(
      UpdateChecker,
    );
  });
});

describe("addresses", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "::ffff:127.0.0.1",
    "::ffff:140.82.112.5",
    "64:ff9b::a00:1",
    "2002:7f00:1::",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "ff02::1",
    "not an address",
  ])("%s isn't public", (address) => {
    expect(publicAddress(address)).toBe(false);
  });

  it.each(["140.82.112.5", "185.199.108.133", "2606:50c0:8000::154"])("%s is public", (a) => {
    expect(publicAddress(a)).toBe(true);
  });

  it("a name that resolves to a loopback address is refused before any connection", async () => {
    const error = await new Promise<NodeJS.ErrnoException | null>((done) => {
      publicLookup("localhost", {}, (e) => {
        done(e);
      });
    });
    expect(error?.code).toBe("EOCULUSPRIVATEADDRESS");
    // The real transport uses it: nothing listening matters, it never connects.
    await expect(
      httpsGet(new URL("https://localhost:9/"), {}, AbortSignal.timeout(5000)),
    ).rejects.toMatchObject({ code: "EOCULUSPRIVATEADDRESS" });
  });
});

describe("the check", () => {
  it("offers a newer release whose published manifest is signed, with the manifest's notes", async () => {
    github.releases = [
      signedRelease(key, "1.1.0", {
        notes: "Faster search. <b>bold</b> stays text.",
        body: "<script>alert('GitHub release text')</script>",
      }),
    ];
    const c = checker();
    await c.check();
    const state = await c.state();
    expect(state.lastError).toBeNull();
    expect(state.available).toMatchObject({
      version: "1.1.0",
      notes: "Faster search. <b>bold</b> stays text.",
      changesDatabase: false,
      newMigrations: [],
      keyId: key.keyId,
    });
    // GitHub's own release text is never read into anything shown.
    expect(JSON.stringify(state)).not.toContain("GitHub release text");
    expect(await c.notice(USER_A)).toEqual({
      version: "1.1.0",
      builtAt: "2026-11-24T12:00:00.000Z",
      publishedAt: "2026-11-30T12:00:00.000Z",
      notes: "Faster search. <b>bold</b> stays text.",
      changesDatabase: false,
    });
    expect(events.map((e) => e.event)).toContain("update_available");
  });

  it("says when a release changes the database (migrations the running one lacks)", async () => {
    github.releases = [
      signedRelease(key, "1.1.0", { migrations: ["0001_start.sql", "0002_more.sql"] }),
    ];
    const c = checker();
    await c.check();
    expect((await c.state()).available).toMatchObject({
      changesDatabase: true,
      newMigrations: ["0002_more.sql"],
    });
  });

  it("picks the newest usable release, leaving out drafts, older ones and pre-releases", async () => {
    github.releases = [
      { ...signedRelease(key, "3.0.0", { firstId: 300 }), draft: true },
      signedRelease(key, "2.0.0", { firstId: 200, prerelease: true }),
      signedRelease(key, "1.2.0", { firstId: 120 }),
      signedRelease(key, "0.9.0", { firstId: 90 }),
    ];
    const c = checker();
    await c.check();
    expect((await c.state()).available?.version).toBe("1.2.0");
    const withPre = checker({ prereleases: true, home: null });
    await withPre.check();
    expect((await withPre.state()).available?.version).toBe("2.0.0");
  });

  it("offers nothing when no release is newer, or the server runs a development build", async () => {
    github.releases = [signedRelease(key, "1.0.0"), signedRelease(key, "0.5.0", { firstId: 50 })];
    const c = checker();
    await c.check();
    expect((await c.state()).available).toBeNull();
    const dev = checker({ runningRoot: home, home: null });
    await dev.check();
    expect(await dev.state()).toMatchObject({ available: null, lastError: "development_build" });
  });

  it("a copy run from the repository uses package.json's version, unless it is 0.0.0 (D-209)", async () => {
    github.releases = [signedRelease(key, "1.1.0")];
    const repo = await tempDir("update-github-repo");
    try {
      await writeFile(
        join(repo, "package.json"),
        JSON.stringify({ name: "oculus", version: "0.0.0" }),
      );
      const dev = checker({ runningRoot: repo, home: null });
      await dev.check();
      expect((await dev.state()).lastError).toBe("development_build");
      await writeFile(
        join(repo, "package.json"),
        JSON.stringify({ name: "oculus", version: "1.0.0" }),
      );
      const desktop = checker({ runningRoot: repo, home: null });
      await desktop.check();
      expect((await desktop.state()).available?.version).toBe("1.1.0");
      // Another project's package.json doesn't count.
      await writeFile(
        join(repo, "package.json"),
        JSON.stringify({ name: "other", version: "1.0.0" }),
      );
      const other = checker({ runningRoot: repo, home: null });
      await other.check();
      expect((await other.state()).lastError).toBe("development_build");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  it("refuses a release with no signature published beside it", async () => {
    const r = signedRelease(key, "1.1.0");
    github.releases = [{ ...r, assets: r.assets.filter((a) => !a.name.endsWith(".sig")) }];
    const c = checker();
    await c.check();
    expect(await c.state()).toMatchObject({ available: null, lastError: "not_signed" });
    expect(await c.notice(USER_A)).toBeNull();
  });

  it("refuses a release signed by a key the server doesn't trust", async () => {
    github.releases = [signedRelease(testKey(), "1.1.0")];
    const c = checker();
    await c.check();
    expect(await c.state()).toMatchObject({ available: null, lastError: "unknown_key" });
  });

  it("refuses a published manifest changed after signing", async () => {
    const r = signedRelease(key, "1.1.0", { notes: "Honest notes." });
    const tampered = Buffer.from(r.manifest.toString("utf8").replace("Honest", "Altered"));
    github.releases = [
      {
        ...r,
        assets: r.assets.map((a) =>
          a.name.endsWith(".update.json") ? { ...a, data: tampered } : a,
        ),
      },
    ];
    const c = checker();
    await c.check();
    expect(await c.state()).toMatchObject({ available: null, lastError: "bad_signature" });
  });

  it("refuses a valid signature for an older version under a newer tag", async () => {
    const old = signedRelease(key, "0.9.0");
    github.releases = [
      {
        tag: "v2.0.0",
        assets: [
          { id: 1, name: "oculus-2.0.0.zip", data: old.zip },
          { id: 2, name: "oculus-2.0.0.update.json", data: old.manifest },
          { id: 3, name: "oculus-2.0.0.update.sig", data: old.signature },
        ],
      },
    ];
    const c = checker();
    await c.check();
    expect(await c.state()).toMatchObject({ available: null, lastError: "wrong_version" });
  });

  it("falls back to an older newer release when the newest is refused", async () => {
    const bad = signedRelease(testKey(), "1.3.0", { firstId: 130 });
    github.releases = [bad, signedRelease(key, "1.1.0")];
    const c = checker();
    await c.check();
    expect((await c.state()).available?.version).toBe("1.1.0");
    expect(events).toContainEqual({
      event: "update_release_refused",
      fields: { version: "1.3.0", code: "unknown_key" },
    });
  });

  it("looks past any number of test releases signed with a key it doesn't trust (S-159)", async () => {
    const other = testKey();
    github.releases = [
      ...[1, 2, 3, 4, 5].map((n) =>
        signedRelease(other, `1.${String(n + 1)}.0`, { firstId: 100 + n * 10 }),
      ),
      signedRelease(key, "1.1.0"),
    ];
    const c = checker();
    await c.check();
    expect((await c.state()).available?.version).toBe("1.1.0");
  });

  it("still stops after three candidates refused for anything else (S-159)", async () => {
    const unsigned = [2, 3, 4].map((n) => {
      const r = signedRelease(key, `1.${String(n)}.0`, { firstId: 100 + n * 10 });
      return { ...r, assets: r.assets.filter((a) => !a.name.endsWith(".sig")) };
    });
    github.releases = [...unsigned, signedRelease(key, "1.1.0")];
    const c = checker();
    await c.check();
    expect(await c.state()).toMatchObject({ available: null, lastError: "not_signed" });
  });

  it("refuses a release whose package is larger than Oculus accepts, before downloading it", async () => {
    const r = signedRelease(key, "1.1.0");
    github.releases = [r];
    const c = checker({ maxPackageBytes: r.zip.length - 1 });
    await c.check();
    expect(await c.state()).toMatchObject({ available: null, lastError: "too_large" });
    expect(github.seen.some((s) => s.url.includes("/assets/100"))).toBe(false);
  });

  it("keeps the last good result when GitHub can't be reached, with the error", async () => {
    github.releases = [signedRelease(key, "1.1.0")];
    const c = checker();
    await c.check();
    github.overrides.set(`https://api.github.com/repos/${OWNER}/${REPO}/releases?per_page=30`, {
      status: 503,
    });
    await c.check();
    expect(await c.state()).toMatchObject({
      available: { version: "1.1.0" },
      lastError: "github_unavailable",
    });
    github.overrides.set(`https://api.github.com/repos/${OWNER}/${REPO}/releases?per_page=30`, {
      status: 403,
    });
    await c.check();
    expect((await c.state()).lastError).toBe("github_rate_limited");
    expect(events.some((e) => e.event === "update_check_failed")).toBe(true);
  });

  it("keeps the last good result when a release's files can't be fetched just now (S-1868)", async () => {
    const newest = signedRelease(key, "1.2.0", { firstId: 200 });
    github.releases = [newest, signedRelease(key, "1.1.0")];
    const c = checker();
    await c.check();
    expect((await c.state()).available?.version).toBe("1.2.0");
    const asset = "https://objects.githubusercontent.com/assets/201?signed=1";
    github.overrides.set(asset, { status: 503 });
    await c.check();
    expect(await c.state()).toMatchObject({
      lastError: "github_unavailable",
      available: { version: "1.2.0" },
    });
    // Still kept for the next start.
    expect((await checker().state()).available?.version).toBe("1.2.0");
    // A release taken down is not kept.
    github.releases = [signedRelease(key, "1.1.0")];
    await c.check();
    expect(await c.state()).toMatchObject({ lastError: null, available: { version: "1.1.0" } });
  });

  it("refuses a release list larger than the limit", async () => {
    github.overrides.set(`https://api.github.com/repos/${OWNER}/${REPO}/releases?per_page=30`, {
      status: 200,
      body: () =>
        (async function* () {
          for (;;) {
            await Promise.resolve();
            yield Buffer.alloc(64 * 1024, 32);
          }
        })(),
    });
    const c = checker();
    await c.check();
    expect((await c.state()).lastError).toBe("too_large");
    github.overrides.set(`https://api.github.com/repos/${OWNER}/${REPO}/releases?per_page=30`, {
      status: 200,
      headers: { "content-length": String(MAX_LIST_BYTES + 1) },
      body: Buffer.from("[]"),
    });
    const d = checker({ home: null });
    await d.check();
    expect((await d.state()).lastError).toBe("too_large");
  });

  it("refuses an unreadable release list", async () => {
    github.overrides.set(`https://api.github.com/repos/${OWNER}/${REPO}/releases?per_page=30`, {
      status: 200,
      body: Buffer.from("<html>not json</html>"),
    });
    const c = checker();
    await c.check();
    expect((await c.state()).lastError).toBe("bad_release_list");
  });

  it("a check that runs past its time limit is stopped", async () => {
    github.overrides.set(`https://api.github.com/repos/${OWNER}/${REPO}/releases?per_page=30`, {
      status: 200,
      body: () =>
        (async function* () {
          yield Buffer.from("[");
          await new Promise((done) => setTimeout(done, 10_000));
        })(),
    });
    const c = checker({ checkTimeoutMs: 50 });
    const started = Date.now();
    await c.check();
    expect(Date.now() - started).toBeLessThan(5000);
    expect((await c.state()).lastError).not.toBeNull();
  }, 15_000);

  it("on demand at most once a minute", async () => {
    let now = 1_000_000;
    github.releases = [signedRelease(key, "1.1.0")];
    const c = checker({ clock: () => now });
    expect((await c.checkNow()).available?.version).toBe("1.1.0");
    expect(await code(c.checkNow())).toBe("too_soon");
    now += 61_000;
    expect(await code(c.checkNow())).toBe("accepted");
  });

  it("keeps its result in the updates folder for the next start", async () => {
    github.releases = [signedRelease(key, "1.1.0")];
    await checker().check();
    const again = checker();
    expect((await again.state()).available?.version).toBe("1.1.0");
    // Once that version runs, the kept result is dropped.
    await runningRelease(running, "1.1.0");
    expect((await checker().state()).available).toBeNull();
  });

  it("believes a kept result only when its kept signed manifest still checks out (S-143)", async () => {
    github.releases = [signedRelease(key, "1.1.0", { notes: "Signed notes." })];
    await checker().check();
    const file = join(home, "github-check.json");
    const kept = JSON.parse(await readFile(file, "utf8")) as {
      available: Record<string, unknown>;
    };
    // Edited fields in the JSON are ignored: the signed manifest's win.
    await writeFile(
      file,
      JSON.stringify({
        ...kept,
        available: {
          ...kept.available,
          notes: "<script>edited</script>",
          builtAt: "1999-01-01T00:00:00.000Z",
          keyId: "0000000000000000",
          changesDatabase: false,
        },
      }),
    );
    expect((await checker().state()).available).toMatchObject({
      version: "1.1.0",
      notes: "Signed notes.",
      builtAt: "2026-11-24T12:00:00.000Z",
      keyId: key.keyId,
    });
    // A version the kept manifest doesn't say: dropped.
    await writeFile(
      file,
      JSON.stringify({ ...kept, available: { ...kept.available, version: "9.0.0" } }),
    );
    expect((await checker().state()).available).toBeNull();
    // A tampered manifest: dropped.
    await writeFile(file, JSON.stringify(kept));
    const manifestFile = join(home, "github-check.manifest.json");
    const manifest = await readFile(manifestFile, "utf8");
    await writeFile(manifestFile, manifest.replace("Signed notes.", "Forged notes."));
    expect((await checker().state()).available).toBeNull();
    await writeFile(manifestFile, manifest);
    expect((await checker().state()).available?.version).toBe("1.1.0");
    // The key it was signed with no longer trusted (removed after a theft): dropped.
    const other = testKey();
    expect((await checker({ keys: other.trusted }).state()).available).toBeNull();
    // No kept proof (a file from before S-143): dropped until the next check.
    await rm(join(home, "github-check.manifest.sig"));
    expect((await checker().state()).available).toBeNull();
    expect(events.map((e) => e.event)).toContain("update_check_kept_refused");
  });

  it("drops a kept pre-release once pre-releases are turned off (S-143's review)", async () => {
    github.releases = [signedRelease(key, "2.0.0", { firstId: 200, prerelease: true })];
    await checker({ prereleases: true }).check();
    expect((await checker({ prereleases: true }).state()).available?.version).toBe("2.0.0");
    expect((await checker().state()).available).toBeNull();
  });

  it("refuses a kept manifest that is a link (S-143)", async () => {
    github.releases = [signedRelease(key, "1.1.0")];
    await checker().check();
    const manifestFile = join(home, "github-check.manifest.json");
    const elsewhere = join(home, "elsewhere.json");
    await writeFile(elsewhere, await readFile(manifestFile));
    await rm(manifestFile);
    await symlink(elsewhere, manifestFile);
    expect((await checker().state()).available).toBeNull();
  });
});

describe("redirects and the token", () => {
  const list = `https://api.github.com/repos/${OWNER}/${REPO}/releases?per_page=30`;

  it.each([
    ["another host", "https://evil.example.org/releases", "not_github"],
    ["a look-alike host", "https://api.github.com.evil.example.org/x", "not_github"],
    ["plain HTTP", "http://objects.githubusercontent.com/assets/1", "not_https"],
    ["another port", "https://objects.githubusercontent.com:8443/assets/1", "not_github"],
    ["credentials", "https://user:pass@objects.githubusercontent.com/assets/1", "not_github"],
    ["no address", undefined, "bad_redirect"],
  ])("a redirect to %s is refused", async (_name, location, expected) => {
    github.overrides.set(list, {
      status: 302,
      ...(location === undefined ? {} : { headers: { location } }),
    });
    const c = checker();
    await c.check();
    expect((await c.state()).lastError).toBe(expected);
    expect(github.seen.every((s) => !s.url.includes("evil.example.org"))).toBe(true);
  });

  it("too many redirects are refused", async () => {
    github.overrides.set(list, { status: 302, headers: { location: list } });
    const c = checker();
    await c.check();
    expect((await c.state()).lastError).toBe("too_many_redirects");
    expect(github.seen.length).toBe(6);
  });

  it("the token goes to the API host only, never to where an asset redirects", async () => {
    github.releases = [signedRelease(key, "1.1.0")];
    const c = checker({
      releases: releases({ token: "github_pat_INVENTEDinventedINVENTED0000" }),
    });
    await c.check();
    expect((await c.state()).available?.version).toBe("1.1.0");
    const api = github.seen.filter((s) => s.url.startsWith("https://api.github.com/"));
    const elsewhere = github.seen.filter((s) => !s.url.startsWith("https://api.github.com/"));
    expect(api.length).toBeGreaterThan(0);
    expect(elsewhere.length).toBeGreaterThan(0);
    for (const s of api) {
      expect(s.headers.Authorization).toBe("Bearer github_pat_INVENTEDinventedINVENTED0000");
    }
    for (const s of elsewhere) expect(s.headers.Authorization).toBeUndefined();
    // Nor is it ever logged.
    expect(JSON.stringify(events)).not.toContain("INVENTED");
  });
});

describe("the download", () => {
  async function available(r: ReturnType<typeof signedRelease>, extra = {}) {
    github.releases = [r];
    const c = checker(extra);
    await c.check();
    expect((await c.state()).available?.version).toBe(r.assets[0]?.name.slice(7, -4));
    return c;
  }

  it("downloads and checks the package into the waiting update", async () => {
    const c = await available(signedRelease(key, "1.1.0"));
    const m = manager();
    await c.startDownload(m, "1.1.0");
    await m.idle();
    const status = await m.status();
    expect(status.job).toMatchObject({ kind: "download", state: "done" });
    expect(status.pending?.version).toBe("1.1.0");
    // The download's file is gone once checked.
    await expect(stat(m.downloadFile("1.1.0"))).rejects.toThrow();
  });

  it("only the release the check found can be downloaded", async () => {
    const c = await available(signedRelease(key, "1.1.0"));
    expect(await code(c.startDownload(manager(), "1.2.0"))).toBe("not_available");
    expect(await code(c.startDownload(manager(), "../../x"))).toBe("not_available");
  });

  it("a package changed on GitHub after its manifest was checked is refused by D-092's check", async () => {
    const r = signedRelease(key, "1.1.0");
    const c = await available(r);
    const zip = Buffer.from(r.zip);
    const at = zip.indexOf(Buffer.from("// Oculus 1.1.0"));
    zip.write("// Evil!! 1.1.0", at);
    (r.assets[0] as { data: Buffer }).data = zip;
    const m = manager();
    await c.startDownload(m, "1.1.0");
    await m.idle();
    const status = await m.status();
    expect(status.job).toMatchObject({ kind: "download", state: "failed" });
    expect(status.job?.error).toMatch(/checksum|zip_/);
    expect(status.pending).toBeNull();
  });

  it("an unsigned package under a signed manifest is refused", async () => {
    const r = signedRelease(key, "1.1.0");
    const other = signedRelease(testKey(), "1.1.0");
    (r.assets[0] as { data: Buffer }).data = other.zip;
    // The size GitHub lists matches the swapped package (S-143: another key's
    // package can compress a few bytes differently, and then the download
    // stopped at `wrong_size` before the signature was ever checked).
    (r.assets[0] as { size?: number }).size = other.zip.length;
    const c = await available(r);
    const m = manager();
    await c.startDownload(m, "1.1.0");
    await m.idle();
    expect((await m.status()).job).toMatchObject({ state: "failed", error: "unknown_key" });
    expect((await m.status()).pending).toBeNull();
  });

  it("a package that turns out to be another version is refused", async () => {
    const r = signedRelease(key, "1.1.0");
    const other = signedRelease(key, "1.2.0");
    (r.assets[0] as { data: Buffer; size?: number }).data = other.zip;
    (r.assets[0] as { size?: number }).size = other.zip.length;
    // The release's package was swapped for another version's, signed as well.
    const fresh = await available(r);
    const m = manager();
    await fresh.startDownload(m, "1.1.0");
    await m.idle();
    expect((await m.status()).job).toMatchObject({ state: "failed", error: "wrong_version" });
    expect((await m.status()).pending).toBeNull();
  });

  it("a never-ending download is stopped at the release's size", async () => {
    const r = signedRelease(key, "1.1.0");
    const c = await available(r);
    github.assetHost = "https://release-assets.githubusercontent.com";
    github.overrides.set("https://release-assets.githubusercontent.com/assets/100?signed=1", {
      status: 200,
      body: () =>
        (async function* () {
          for (;;) {
            await Promise.resolve();
            yield Buffer.alloc(64 * 1024, 1);
          }
        })(),
    });
    const m = manager();
    await c.startDownload(m, "1.1.0");
    await m.idle();
    expect((await m.status()).job).toMatchObject({ state: "failed", error: "too_large" });
    expect((await m.status()).pending).toBeNull();
  });

  it("a reply whose length isn't the release's size is refused", async () => {
    const r = signedRelease(key, "1.1.0");
    const c = await available(r);
    github.overrides.set("https://objects.githubusercontent.com/assets/100?signed=1", {
      status: 200,
      headers: { "content-length": String(r.zip.length + 1000) },
      body: r.zip,
    });
    const m = manager();
    await c.startDownload(m, "1.1.0");
    await m.idle();
    expect((await m.status()).job).toMatchObject({ state: "failed", error: "wrong_size" });
  });

  it("a stalled download stops, keeps what arrived, and the next one resumes with a range", async () => {
    const r = signedRelease(key, "1.1.0");
    github.releases = [r];
    const c = checker({ releases: releases({ stallMs: 100 }) });
    await c.check();
    const half = Math.floor(r.zip.length / 2);
    github.overrides.set("https://objects.githubusercontent.com/assets/100?signed=1", {
      status: 200,
      headers: { "content-length": String(r.zip.length) },
      body: () =>
        (async function* () {
          yield r.zip.subarray(0, half);
          await new Promise((done) => setTimeout(done, 2000));
        })(),
    });
    const m = manager();
    await c.startDownload(m, "1.1.0");
    await m.idle();
    expect((await m.status()).job).toMatchObject({ state: "failed", error: "stalled" });
    expect((await stat(m.downloadFile("1.1.0"))).size).toBe(half);

    github.overrides.clear();
    await c.startDownload(m, "1.1.0");
    await m.idle();
    expect((await m.status()).pending?.version).toBe("1.1.0");
    const ranged = github.seen.filter((s) => s.headers.Range !== undefined);
    expect(ranged.at(-1)?.headers.Range).toBe(`bytes=${String(half)}-`);
  }, 15_000);

  it("an upload started meanwhile doesn't throw away a paused download (review)", async () => {
    const r = signedRelease(key, "1.1.0");
    const c = await available(r);
    const m = manager();
    await mkdir(join(home, "downloads"), { recursive: true });
    await writeFile(m.downloadFile("1.1.0"), r.zip.subarray(0, 100));
    const upload = await m.startUpload(1000);
    await m.cancelUpload(upload.uploadId);
    expect((await stat(m.downloadFile("1.1.0"))).size).toBe(100);
    await c.startDownload(m, "1.1.0");
    await m.idle();
    expect((await m.status()).pending?.version).toBe("1.1.0");
    expect(github.seen.at(-1)?.headers.Range).toBe("bytes=100-");
  });

  it("a partial reply that doesn't continue the download is refused", async () => {
    const r = signedRelease(key, "1.1.0");
    const c = await available(r);
    const m = manager();
    await mkdir(join(home, "downloads"), { recursive: true });
    await writeFile(m.downloadFile("1.1.0"), r.zip.subarray(0, 100));
    github.overrides.set("https://objects.githubusercontent.com/assets/100?signed=1", {
      status: 206,
      headers: { "content-range": `bytes 0-${String(r.zip.length - 1)}/${String(r.zip.length)}` },
      body: r.zip,
    });
    await c.startDownload(m, "1.1.0");
    await m.idle();
    expect((await m.status()).job).toMatchObject({ state: "failed", error: "bad_range" });
  });

  it("a server that ignores the range starts again from the beginning", async () => {
    const r = signedRelease(key, "1.1.0");
    const c = await available(r);
    const m = manager();
    await mkdir(join(home, "downloads"), { recursive: true });
    await writeFile(m.downloadFile("1.1.0"), Buffer.alloc(100, 7));
    github.ranges = false;
    await c.startDownload(m, "1.1.0");
    await m.idle();
    expect((await m.status()).pending?.version).toBe("1.1.0");
  });

  it("downloads are paced", async () => {
    const r = signedRelease(key, "1.1.0");
    github.releases = [r];
    const waits: number[] = [];
    const c = checker({
      releases: releases({
        bytesPerSecond: 1024,
        clock: () => 0,
        sleep: (ms) => {
          waits.push(ms);
          return Promise.resolve();
        },
      }),
    });
    await c.check();
    const m = manager();
    await c.startDownload(m, "1.1.0");
    await m.idle();
    expect((await m.status()).pending?.version).toBe("1.1.0");
    expect(waits.length).toBeGreaterThan(0);
    expect(Math.max(...waits)).toBeCloseTo((r.zip.length / 1024) * 1000, -2);
  });

  it("a redirect of the package to another host is refused", async () => {
    const r = signedRelease(key, "1.1.0");
    const c = await available(r);
    github.assetHost = "https://evil.example.org";
    const m = manager();
    await c.startDownload(m, "1.1.0");
    await m.idle();
    expect((await m.status()).job).toMatchObject({ state: "failed", error: "not_github" });
  });
});

describe("the notice", () => {
  it("is hidden per person and per version", async () => {
    github.releases = [signedRelease(key, "1.1.0")];
    const c = checker();
    await c.check();
    await c.dismiss(USER_A, "1.1.0");
    expect(await c.notice(USER_A)).toBeNull();
    expect((await c.notice(USER_B))?.version).toBe("1.1.0");
    // Kept in the updates folder.
    expect(JSON.parse(await readFile(join(home, "update-notices.json"), "utf8"))).toEqual({
      dismissed: { [USER_A]: "1.1.0" },
    });
    expect(await checker().notice(USER_A)).toBeNull();
    // A newer version shows again.
    github.releases = [signedRelease(key, "1.2.0", { firstId: 120 }), ...github.releases];
    await c.check();
    expect((await c.notice(USER_A))?.version).toBe("1.2.0");
    expect(await code(c.dismiss(USER_A, "<b>"))).toBe("invalid_version");
  });

  it("on the desktop (no updates folder), keeps the check and hidden notices in the folder it is given (S-143)", async () => {
    // A copy run from the repository with a real version, and the launcher's
    // own folder (created on first save) instead of an updates folder.
    const repo = await tempDir("update-github-desktop");
    const kept = join(home, "settings", "update-check");
    try {
      await writeFile(
        join(repo, "package.json"),
        JSON.stringify({ name: "oculus", version: "1.0.0" }),
      );
      github.releases = [signedRelease(key, "1.1.0")];
      const first = checker({ runningRoot: repo, home: kept });
      await first.check();
      await first.dismiss(USER_A, "1.1.0");
      const restarted = checker({ runningRoot: repo, home: kept });
      expect((await restarted.state()).available?.version).toBe("1.1.0");
      expect(await restarted.notice(USER_A)).toBeNull();
      expect((await restarted.notice(USER_B))?.version).toBe("1.1.0");
      if (process.platform !== "win32") {
        expect((await stat(kept)).mode & 0o777).toBe(0o700);
        expect((await stat(join(kept, "update-notices.json"))).mode & 0o777).toBe(0o600);
      }
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  it("there is none while nothing newer is available", async () => {
    expect(await checker().notice(USER_A)).toBeNull();
  });
});

describe("the timer", () => {
  it("checks in the background after its first delay, never at once", async () => {
    github.releases = [signedRelease(key, "1.1.0")];
    const c = checker();
    c.start(30);
    expect(github.seen).toHaveLength(0);
    await new Promise((done) => setTimeout(done, 300));
    expect((await c.state()).available?.version).toBe("1.1.0");
    await c.stop();
  });

  it("stopping ends a check in progress", async () => {
    github.overrides.set(`https://api.github.com/repos/${OWNER}/${REPO}/releases?per_page=30`, {
      status: 200,
      body: () =>
        (async function* () {
          yield Buffer.from("[");
          await new Promise((done) => setTimeout(done, 10_000));
        })(),
    });
    const c = checker();
    void c.check();
    const started = Date.now();
    await c.stop();
    expect(Date.now() - started).toBeLessThan(5000);
  }, 15_000);
});
