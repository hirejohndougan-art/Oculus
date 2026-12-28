// deploy/siteground/update.sh run for real against two local git copies, with
// a stand-in build (OCULUS_UPDATE_BUILD): what it does to the web folder
// (S-186a, D-254). Skipped where bash or git is missing. Every value is
// invented.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const UPDATE = fileURLToPath(new URL("../../../deploy/siteground/update.sh", import.meta.url));

function has(command: string): boolean {
  try {
    execFileSync(command, ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

let home: string;
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.org", ...args], {
    cwd,
    encoding: "utf8",
  });

/** A commit on the origin's main that changes one file (no migrations). */
function commit(origin: string, text: string): void {
  writeFileSync(join(origin, "notes.txt"), text);
  git(origin, "add", "-A");
  git(origin, "commit", "-q", "-m", text);
}

function runUpdate(env: Record<string, string> = {}, umask?: string) {
  // With `umask`, run from a window where it was set first (S-623).
  const args = umask === undefined ? [UPDATE] : ["-c", `umask ${umask}; exec bash "$0"`, UPDATE];
  return spawnSync("bash", args, {
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: home,
      OCULUS_NODE_BIN: process.execPath,
      OCULUS_WEB_DIR: join(home, "web"),
      OCULUS_ENV_FILE: join(home, "missing.env"),
      // The stand-in build every time (S-184's copy of an unchanged admin aside).
      OCULUS_UPDATE_ALWAYS_BUILD_ADMIN: "on",
      OCULUS_UPDATE_BUILD:
        "mkdir -p packages/api/dist packages/admin/dist && : > packages/api/dist/cgi.js && echo '<html></html>' > packages/admin/dist/index.html && echo a > packages/admin/dist/react-aria.css",
      ...env,
    },
    encoding: "utf8",
  });
}

describe.skipIf(!has("git") || !has("bash"))("update.sh and the web folder (S-186a)", () => {
  beforeAll(() => {
    home = mkdtempSync(join(tmpdir(), "oculus-update-"));
    const origin = join(home, "origin");
    mkdirSync(origin);
    git(origin, "init", "-q", "-b", "main");
    mkdirSync(join(origin, "deploy", "siteground"), { recursive: true });
    writeFileSync(join(origin, "deploy", "siteground", "index.php"), "<?php // Oculus\n");
    writeFileSync(join(origin, "deploy", "siteground", "htaccess.txt"), "# Oculus\n");
    commit(origin, "one");
    git(home, "clone", "-q", origin, join(home, "oculus-src"));
    git(home, "clone", "-q", origin, join(home, "oculus-b"));
    symlinkSync(join(home, "oculus-src"), join(home, "oculus-app"));
    const web = join(home, "web");
    mkdirSync(web);
    writeFileSync(join(web, "index.php"), "<?php // Oculus\n");
  });

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  it("copies react-aria.css, and clears the sites' unversioned copies after switching", () => {
    const cache = join(home, "web", "oculus-cache", "archives");
    const font = join(cache, "site", "fonts", "a.woff2");
    const icon = join(cache, "favicon.ico");
    // The page builder's shapes, asked for by a name that doesn't change either (S-1551).
    const shape = join(cache, "site", "blueprint", "wave.svg");
    const fresh = join(cache, "v", "0123456789abcdef", "site.css");
    const old = join(cache, "v", "fedcba9876543210", "site.css");
    // A whole page saved (S-1004): the version before drew it (S-1300).
    const saved = join(cache, "card", "page", `.ht${"a".repeat(64)}.json`);
    for (const f of [font, icon, shape, fresh, old, saved]) {
      mkdirSync(join(f, ".."), { recursive: true });
      writeFileSync(f, "x");
    }
    // A page being drawn by the old version is dropped by it (S-1004's second check).
    const generation = join(home, "web", "oculus-cache", ".cards-gen");
    writeFileSync(generation, "before");
    const longAgo = new Date(Date.now() - 40 * 86_400_000);
    utimesSync(old, longAgo, longAgo);
    commit(join(home, "origin"), "two");
    const run = runUpdate();
    expect(run.stdout).toContain("now running");
    expect(readFileSync(generation, "utf8")).toMatch(/^\d+-\d+$/);
    expect(readFileSync(join(home, "web", "react-aria.css"), "utf8")).toBe("a\n");
    expect(existsSync(font)).toBe(false);
    expect(existsSync(icon)).toBe(false);
    expect(existsSync(shape)).toBe(false);
    expect(existsSync(saved)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(join(cache, "v", "fedcba9876543210"))).toBe(false);
  });

  it("takes over the lock of a run that stopped partway, never a live one's (T-125b)", () => {
    const lock = join(home, ".oculus-update.lock");
    // A run that is still going (this test's own process): left alone.
    mkdirSync(lock);
    writeFileSync(join(lock, "pid"), `${String(process.pid)}\n`);
    commit(join(home, "origin"), "lock-one");
    const busy = runUpdate();
    expect(busy.status).toBe(0);
    expect(busy.stdout).not.toContain("now running");
    expect(existsSync(join(lock, "pid"))).toBe(true);
    // Its process gone (stopped with the request that started it): taken over at once.
    const gone = spawnSync("bash", ["-c", "echo $$"], { encoding: "utf8" });
    writeFileSync(join(lock, "pid"), gone.stdout);
    const run = runUpdate();
    expect(run.stdout).toContain("now running");
    expect(readFileSync(join(home, "oculus-update.log"), "utf8")).toContain(
      "stopped partway; this run takes over",
    );
    // The run let go of the lock, its name and all.
    expect(existsSync(lock)).toBe(false);
  });

  it("never installs a version that needs a newer Node.js than the server has (S-140)", () => {
    const origin = join(home, "origin");
    const needs = (range: string): void => {
      writeFileSync(join(origin, "package.json"), JSON.stringify({ engines: { node: range } }));
      commit(origin, `needs ${range}`);
    };
    const running = (): string => git(join(home, "oculus-app"), "rev-parse", "HEAD");
    const before = running();
    const [major = "", minor = ""] = process.versions.node.split(".");
    for (const range of [
      `>=${String(Number(major) + 1)}`,
      `>=${major}.${String(Number(minor) + 1)}`,
    ]) {
      needs(range);
      const run = runUpdate();
      expect(run.status).toBe(1);
      expect(run.stdout).toContain(
        `needs Node.js ${range.slice(2)} or newer, and this server has ${process.versions.node}`,
      );
      expect(running()).toBe(before);
    }
    for (const range of [`>=${major}.${minor}`, ">=18", "*"]) {
      needs(range);
      const run = runUpdate();
      expect(run.stdout, range).toContain("now running");
    }
    expect(running()).not.toBe(before);
  });

  it("asks an always-running app in this account to restart (S-186d)", async () => {
    const heard = join(home, "heard-hup");
    const child = spawn("bash", [
      "-c",
      `trap 'echo hup > "${heard}"; exit 0' HUP; while true; do sleep 0.1; done`,
    ]);
    try {
      await new Promise((r) => setTimeout(r, 300));
      writeFileSync(join(home, ".oculus-always-on.pid"), `${String(child.pid)}\n`);
      commit(join(home, "origin"), "three");
      const run = runUpdate();
      expect(run.stdout).toContain("asked the always-running app");
      for (let i = 0; i < 30 && !existsSync(heard); i++) {
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(readFileSync(heard, "utf8")).toBe("hup\n");
    } finally {
      child.kill("SIGKILL");
      rmSync(join(home, ".oculus-always-on.pid"), { force: true });
    }
  });

  it("says plainly to restart it in Site Tools when it isn't in reach (S-186d)", () => {
    writeFileSync(join(home, ".oculus-always-on.pid"), "999999999\n");
    commit(join(home, "origin"), "four");
    const run = runUpdate({ OCULUS_ALWAYS_ON_URL: "http://127.0.0.1:3000" });
    expect(run.stdout).toContain("Restart it (or let the host deploy");
    expect(run.stdout).toContain("Site Tools > Devs > Node.js");
    rmSync(join(home, ".oculus-always-on.pid"), { force: true });
    // None set up: nothing said about it.
    commit(join(home, "origin"), "five");
    expect(runUpdate().stdout).not.toContain("always-running");
  });

  it("clears an earlier failed install's notice once a newer version runs (S-348)", () => {
    const progress = join(home, "oculus-update-db-progress.json");
    const failed =
      '{"version":1,"at":"2026-12-07T22:45:00Z","state":"failed","commit":"ba16ea4b","step":"building","backup":"","startedAt":"2026-12-07T22:40:00Z","kind":"code","steps":[]}\n';
    writeFileSync(progress, failed);
    commit(join(home, "origin"), "six");
    expect(runUpdate().stdout).toContain("now running");
    expect(existsSync(progress)).toBe(false);
    // Anything but a failure (a run in progress from the Updates tab) is left alone.
    const working = failed.replace('"state":"failed"', '"state":"updated"');
    writeFileSync(progress, working);
    commit(join(home, "origin"), "seven");
    expect(runUpdate().stdout).toContain("now running");
    expect(readFileSync(progress, "utf8")).toBe(working);
  });

  it("leaves the web folder readable by the web server under umask 077 (S-623)", () => {
    const origin = join(home, "origin");
    const web = join(home, "web");
    const mode = (f: string) => statSync(f).mode & 0o7777;
    // New index.php and .htaccess to put in place, and admin files in a new folder.
    writeFileSync(join(origin, "deploy", "siteground", "index.php"), "<?php // Oculus 2\n");
    writeFileSync(join(origin, "deploy", "siteground", "htaccess.txt"), "# Oculus 2\n");
    commit(origin, "umask-one");
    const run = runUpdate(
      {
        OCULUS_UPDATE_BUILD:
          "mkdir -p packages/api/dist packages/admin/dist/assets && : > packages/api/dist/cgi.js && echo '<html></html>' > packages/admin/dist/index.html && echo a > packages/admin/dist/react-aria.css && echo b > packages/admin/dist/assets/app-1.js",
      },
      "077",
    );
    expect(run.stdout).toContain("now running");
    expect(readFileSync(join(web, "index.php"), "utf8")).toBe("<?php // Oculus 2\n");
    expect(mode(join(web, "index.php"))).toBe(0o644);
    expect(mode(join(web, ".htaccess"))).toBe(0o644);
    expect(mode(join(web, "react-aria.css"))).toBe(0o644);
    expect(mode(join(web, "assets"))).toBe(0o755);
    expect(mode(join(web, "assets", "app-1.js"))).toBe(0o644);
    // The web folder itself keeps its own mode.
    chmodSync(web, 0o711);
    // An index.php left unreadable (copied by hand under umask 077), unchanged
    // by the update: fixed after switching over, and said.
    chmodSync(join(web, "index.php"), 0o600);
    commit(origin, "umask-two");
    const again = runUpdate({}, "077");
    expect(again.stdout).toContain("now running");
    expect(mode(join(web, "index.php"))).toBe(0o644);
    expect(again.stdout).toContain("index.php in");
    expect(again.stdout).toContain("set it to 0644");
    expect(mode(web)).toBe(0o711);
    chmodSync(web, 0o755);
    // Its private files stay private.
    expect(mode(join(home, "oculus-update.log")) & 0o077).toBe(0);
  });
});
