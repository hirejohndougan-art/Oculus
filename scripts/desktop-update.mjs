// start-oculus.cmd's install-and-build step (S-034e, D-088). Run with Node
// alone, before anything is installed: it uses only Node's own modules.
//
// It decides from the files themselves, not from git (which a Windows
// computer may not have on PATH, or at all):
// - `npm ci` runs only when node_modules is missing or package-lock.json
//   changed since the last install (`node_modules/.oculus-installed-from`),
//   so an update that changes no dependency builds and starts offline;
// - `npm run build` runs only when the sources that make the build changed
//   since the last one (`packages/api/dist/.built-from`), or after an install.
// One update at a time: a second double-click while one installs or builds
// is told to wait (`.oculus-update.lock` at the repository's root, naming
// the process; a lock whose process is gone, or older than an hour, is stale).
//
// start-oculus.cmd asks the launcher first whether Oculus is already running
// (desktop-probe-cli.js), so this never rebuilds under a running Oculus.
//
// Exit codes: 0 up to date (built if it had to be), 1 failed (the message
// says why), 12 another update is running.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const INSTALL_STAMP = join("node_modules", ".oculus-installed-from");
export const BUILD_STAMP = join("packages", "api", "dist", ".built-from");
export const BUILT_LAUNCHER = join("packages", "api", "dist", "desktop-cli.js");
/** What a start runs or serves: all must be there, or it builds again (S-034e review). */
export const BUILT_OUTPUTS = [
  BUILT_LAUNCHER,
  join("packages", "api", "dist", "desktop-database-cli.js"),
  join("packages", "api", "dist", "desktop-probe-cli.js"),
  join("packages", "admin", "dist", "index.html"),
];
/** A lock file this young with nothing readable in it may still be being written (FAT, exFAT). */
const UNREADABLE_LOCK_GRACE_MS = 60_000;
export const UPDATE_LOCK = ".oculus-update.lock";
export const UPDATE_LOCK_MAX_MS = 60 * 60_000;
export const ANOTHER_UPDATE = 12;

/** Root files the build reads; with every file under SOURCE_FOLDERS. */
const SOURCE_FILES = ["package.json", "package-lock.json", "tsconfig.base.json"];
const SOURCE_FOLDERS = ["packages", "scripts", "design"];
/** Never part of the build's input: installs, outputs and test leftovers. */
const SKIPPED = new Set([
  "node_modules",
  "dist",
  ".gate",
  "coverage",
  "test-results",
  "playwright-report",
]);

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

/** The SHA-256 of package-lock.json, or undefined if it's missing. */
export function lockfileHash(root) {
  const file = join(root, "package-lock.json");
  return existsSync(file) ? sha256(readFileSync(file)) : undefined;
}

/**
 * One SHA-256 over every source file the build reads, by its path (with
 * forward slashes) and contents, in path order: the same on every computer
 * for the same files, and different when any of them changes.
 */
export function sourceFingerprint(root) {
  const files = [];
  const walk = (relative) => {
    const entries = readdirSync(join(root, relative), { withFileTypes: true });
    for (const entry of entries) {
      if (SKIPPED.has(entry.name) || entry.name.endsWith(".tsbuildinfo")) continue;
      const path = relative === "" ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) files.push(path);
    }
  };
  for (const folder of SOURCE_FOLDERS) {
    if (existsSync(join(root, folder))) walk(folder);
  }
  for (const file of SOURCE_FILES) {
    if (existsSync(join(root, file))) files.push(file);
  }
  files.sort();
  const hash = createHash("sha256");
  for (const path of files) {
    const data = readFileSync(join(root, ...path.split("/")));
    hash.update(`${path}\0${String(data.length)}\0`);
    hash.update(data);
  }
  return hash.digest("hex");
}

function readStamp(root, stamp) {
  try {
    return readFileSync(join(root, stamp), "utf8").trim();
  } catch {
    return undefined;
  }
}

/** What has to happen before Oculus can start: an install, a build, or nothing. */
export function updateNeeds(root) {
  const lock = lockfileHash(root);
  const install =
    !existsSync(join(root, "node_modules")) ||
    lock === undefined ||
    readStamp(root, INSTALL_STAMP) !== lock;
  let fingerprint;
  try {
    fingerprint = sourceFingerprint(root);
  } catch {
    // A source file that can't be read now (locked by an editor or a virus
    // scanner, or too large): build, which says what is wrong if it matters.
    fingerprint = undefined;
  }
  const build =
    install ||
    BUILT_OUTPUTS.some((output) => !existsSync(join(root, output))) ||
    fingerprint === undefined ||
    readStamp(root, BUILD_STAMP) !== fingerprint;
  return { install, build };
}

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

/**
 * Takes the update lock, or returns undefined when another live update
 * holds it. The lock is written whole to a private file and hard-linked
 * into place, so of two starts at once only one takes it.
 */
export function takeUpdateLock(root, now = Date.now, alive = pidAlive) {
  const file = join(root, UPDATE_LOCK);
  const mine = { pid: process.pid, token: randomBytes(16).toString("hex"), started: now() };
  for (let attempt = 0; attempt < 3; attempt++) {
    const temporary = `${file}.${mine.token}`;
    writeFileSync(temporary, JSON.stringify(mine), { mode: 0o600 });
    let taken = false;
    try {
      linkSync(temporary, file);
      taken = true;
    } catch (error) {
      if (error.code !== "EEXIST") {
        // A drive without hard links (FAT, exFAT): created exclusively instead.
        try {
          writeFileSync(file, JSON.stringify(mine), { flag: "wx", mode: 0o600 });
          taken = true;
        } catch (fallback) {
          if (fallback.code !== "EEXIST") throw fallback;
        }
      }
    } finally {
      rmSync(temporary, { force: true });
    }
    if (taken) {
      return {
        release() {
          try {
            if (JSON.parse(readFileSync(file, "utf8")).token === mine.token) rmSync(file);
          } catch {
            // Already gone.
          }
        },
      };
    }
    let held;
    try {
      held = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      held = undefined;
    }
    if (held === undefined) {
      // Nothing readable: on a drive without hard links it may be a lock
      // still being written. Young, it counts as held.
      let age;
      try {
        age = now() - statSync(file).mtimeMs;
      } catch {
        continue; // Gone meanwhile: try again.
      }
      if (age < UNREADABLE_LOCK_GRACE_MS) return undefined;
    } else {
      const live =
        Number.isInteger(held.pid) &&
        held.pid > 0 &&
        typeof held.started === "number" &&
        now() - held.started < UPDATE_LOCK_MAX_MS &&
        alive(held.pid);
      if (live) return undefined;
    }
    // Stale: its update was stopped (the window closed, Ctrl+C) or is long
    // dead. Moved aside under a name of this start's own, then checked: if
    // another start took the lock meanwhile, what was moved is its live
    // lock, which goes back (S-034e review: never delete another's lock).
    const aside = `${file}.stale.${mine.token}`;
    try {
      renameSync(file, aside);
    } catch {
      continue; // Someone else moved or removed it first.
    }
    let moved;
    try {
      moved = JSON.parse(readFileSync(aside, "utf8"));
    } catch {
      moved = undefined;
    }
    const same =
      held === undefined ? moved === undefined : moved !== undefined && moved.token === held.token;
    if (!same) {
      try {
        linkSync(aside, file);
      } catch (error) {
        if (error.code !== "EEXIST") {
          // No hard links on this drive: put it back unless a third start took the name.
          try {
            writeFileSync(file, readFileSync(aside), { flag: "wx", mode: 0o600 });
          } catch {
            // A third start holds it now; either way, this one isn't the updater.
          }
        }
      }
      rmSync(aside, { force: true });
      return undefined;
    }
    rmSync(aside, { force: true });
  }
  return undefined;
}

/** Runs `npm` with these arguments in `root`, its output shown; resolves with its exit code. */
function runNpm(root, args) {
  return new Promise((resolve) => {
    // npm is npm.cmd on Windows, which Node starts only through the shell;
    // the arguments are fixed words, never anything typed.
    const windows = process.platform === "win32";
    const child = spawn(windows ? "npm.cmd" : "npm", args, {
      cwd: root,
      stdio: "inherit",
      shell: windows,
    });
    child.once("error", () => resolve(1));
    child.once("exit", (code) => resolve(code ?? 1));
  });
}

/** Installs and builds what changed; resolves with the exit code. */
export async function runUpdate({
  root,
  out = console.log,
  err = console.error,
  npm = (args) => runNpm(root, args),
  now = Date.now,
  alive = pidAlive,
}) {
  if (!existsSync(join(root, "package.json"))) {
    err(`${root} is not the Oculus folder: start-oculus.cmd must stay in its scripts folder.`);
    return 1;
  }
  if (!updateNeeds(root).build) return 0;
  const lock = takeUpdateLock(root, now, alive);
  if (lock === undefined) {
    out(
      "Oculus is being updated in another window. Wait for it to finish; Oculus opens from there.",
    );
    return ANOTHER_UPDATE;
  }
  try {
    // Asked again under the lock: another window may have just finished.
    const needs = updateNeeds(root);
    if (needs.install) {
      const lockHash = lockfileHash(root);
      if (lockHash === undefined) {
        err("package-lock.json is missing. Get Oculus again (git pull, or a fresh download).");
        return 1;
      }
      out(
        existsSync(join(root, "node_modules"))
          ? "This update changes what Oculus needs. Installing it (this needs the internet for a minute)..."
          : "Installing what Oculus needs, the first time only (this needs the internet for a minute)...",
      );
      rmSync(join(root, INSTALL_STAMP), { force: true });
      if ((await npm(["ci"])) !== 0) {
        err("Installing didn't finish. Check the internet connection, then start Oculus again.");
        return 1;
      }
      writeFileSync(join(root, INSTALL_STAMP), `${lockHash}\n`);
    }
    if (needs.build) {
      // Read before building: a file changed while it builds is built next time.
      const sources = sourceFingerprint(root);
      out("Building Oculus (a few minutes)...");
      rmSync(join(root, BUILD_STAMP), { force: true });
      if ((await npm(["run", "build"])) !== 0) {
        err("Building Oculus didn't finish. The messages above say why.");
        return 1;
      }
      mkdirSync(dirname(join(root, BUILD_STAMP)), { recursive: true });
      writeFileSync(join(root, BUILD_STAMP), `${sources}\n`);
    }
    return 0;
  } finally {
    lock.release();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  process.exitCode = await runUpdate({ root });
}
