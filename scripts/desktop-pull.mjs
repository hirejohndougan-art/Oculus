// start-oculus.cmd's "get the latest from GitHub" step (D-221). Run with
// Node alone, before anything is installed: it uses only Node's own modules.
//
// The launcher runs it only when Oculus isn't running (its probe said so, or
// nothing is built yet), just before desktop-update.mjs installs and builds
// what changed. It runs `git pull --ff-only` in the Oculus folder, so the
// copy follows the branch it was cloned from (main).
//
// It never stops Oculus from starting: with no git, no internet, a folder
// that isn't a git clone, a branch with no upstream, local changes in the
// way, or "updateFromGitHub": false in desktop.json, it says why (or nothing,
// when turned off) and Oculus starts the version it has. Always exits 0.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** How long a pull may take before it's given up on (a slow or stuck connection). */
export const PULL_TIMEOUT_MS = 120_000;

/** The settings folder, as packages/api/src/desktop.ts finds it. */
export function settingsFolder(env = process.env, platform = process.platform) {
  if (env.OCULUS_DESKTOP_HOME?.trim()) return env.OCULUS_DESKTOP_HOME;
  if (platform === "win32")
    return join(env.APPDATA || join(homedir(), "AppData", "Roaming"), "Oculus");
  if (platform === "darwin") return join(homedir(), "Library", "Application Support", "Oculus");
  const xdg = env.XDG_CONFIG_HOME;
  return join(xdg?.startsWith("/") ? xdg : join(homedir(), ".config"), "oculus");
}

/**
 * Whether desktop.json allows pulling: true unless it says
 * `"updateFromGitHub": false`. A file that can't be read doesn't pull (the
 * launcher reports what's wrong with it when it starts).
 */
export function pullAllowed(folder) {
  const file = join(folder, "desktop.json");
  if (!existsSync(file)) return true;
  try {
    // Notepad may start the file with a byte-order mark (S-1862).
    const value = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    return value?.updateFromGitHub !== false;
  } catch {
    return false;
  }
}

/** Runs git with fixed arguments in `root`; never asks for a password. */
function runGit(root, args, { show = false } = {}) {
  const result = spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: show ? ["ignore", "inherit", "inherit"] : ["ignore", "pipe", "pipe"],
    timeout: PULL_TIMEOUT_MS,
    windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return {
    ok: result.error === undefined && result.status === 0,
    stdout: typeof result.stdout === "string" ? result.stdout.trim() : "",
  };
}

/** Gets the latest commits from GitHub if it can; resolves with 0 always. */
export function runPull({
  root,
  env = process.env,
  out = console.log,
  git = (args, options) => runGit(root, args, options),
  folder = settingsFolder(env),
}) {
  if (!pullAllowed(folder)) return 0;
  if (!git(["--version"]).ok) {
    out(
      "Git isn't installed, so Oculus can't get updates from GitHub. Starting the version you have.",
    );
    return 0;
  }
  const top = git(["rev-parse", "--show-toplevel"]);
  if (!top.ok || resolve(top.stdout) !== resolve(root)) {
    out(
      "This Oculus folder isn't a git clone, so it can't get updates from GitHub. Starting the version you have.",
    );
    return 0;
  }
  if (!git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]).ok) {
    out(
      "This copy of Oculus isn't following a branch on GitHub, so it isn't updated. Starting the version you have.",
    );
    return 0;
  }
  const before = git(["rev-parse", "--short", "HEAD"]).stdout;
  out("Checking GitHub for a newer Oculus...");
  if (!git(["pull", "--ff-only", "--quiet"], { show: true }).ok) {
    out(
      "Couldn't get the update from GitHub (no internet, or changes made in this folder are in the way). Starting the version you have.",
    );
    return 0;
  }
  const after = git(["rev-parse", "--short", "HEAD"]).stdout;
  out(
    before === after
      ? "Oculus is up to date."
      : `Updated Oculus from GitHub (${before} to ${after}).`,
  );
  return 0;
}

// Its real path: Node loads it by that when the Oculus folder is reached
// through a link or a junction (S-1862).
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  process.exitCode = runPull({ root });
}
