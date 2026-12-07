// deploy/siteground/update.sh run for real against two local git copies, with
// a stand-in build (OCULUS_UPDATE_BUILD): what it does to the web folder
// (S-186a, D-254). Skipped where bash or git is missing. Every value is
// invented.
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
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

function runUpdate(env: Record<string, string> = {}) {
  return spawnSync("bash", [UPDATE], {
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: home,
      OCULUS_NODE_BIN: process.execPath,
      OCULUS_WEB_DIR: join(home, "web"),
      OCULUS_ENV_FILE: join(home, "missing.env"),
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
    const fresh = join(cache, "v", "0123456789abcdef", "site.css");
    const old = join(cache, "v", "fedcba9876543210", "site.css");
    for (const f of [font, icon, fresh, old]) {
      mkdirSync(join(f, ".."), { recursive: true });
      writeFileSync(f, "x");
    }
    const longAgo = new Date(Date.now() - 40 * 86_400_000);
    utimesSync(old, longAgo, longAgo);
    commit(join(home, "origin"), "two");
    const run = runUpdate();
    expect(run.stdout).toContain("now running");
    expect(readFileSync(join(home, "web", "react-aria.css"), "utf8")).toBe("a\n");
    expect(existsSync(font)).toBe(false);
    expect(existsSync(icon)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(join(cache, "v", "fedcba9876543210"))).toBe(false);
  });
});
