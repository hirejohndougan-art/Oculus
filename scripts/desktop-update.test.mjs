// start-oculus.cmd's install-and-build step (S-034e): `npm ci` only when
// the lockfile changed, a build only when the sources changed, never two
// updates at once, and no git needed. npm is faked: nothing is installed.
import { spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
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
import { afterEach, describe, expect, it } from "vitest";
import {
  ANOTHER_UPDATE,
  BUILD_STAMP,
  BUILT_LAUNCHER,
  BUILT_OUTPUTS,
  INSTALL_STAMP,
  UPDATE_LOCK,
  UPDATE_LOCK_MAX_MS,
  lockfileHash,
  runUpdate,
  sourceFingerprint,
  takeUpdateLock,
  updateNeeds,
} from "./desktop-update.mjs";

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Puts an update lock in place as a start makes it: its folder and owner.json (raw text). */
function writeLock(root, owner) {
  const dir = join(root, UPDATE_LOCK);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "owner.json"), owner);
  return dir;
}

/** A small invented Oculus folder: a lockfile and a source file. */
function tree() {
  const root = mkdtempSync(join(tmpdir(), "oculus-update-"));
  roots.push(root);
  writeFileSync(join(root, "package.json"), '{"name":"oculus"}\n');
  writeFileSync(join(root, "package-lock.json"), '{"lockfileVersion":3}\n');
  mkdirSync(join(root, "packages", "api", "src"), { recursive: true });
  writeFileSync(join(root, "packages", "api", "src", "a.ts"), "export const a = 1;\n");
  return root;
}

/** A fake npm: `ci` makes node_modules, `run build` makes the launcher; records each call. */
function fakeNpm(root, { failOn } = {}) {
  const calls = [];
  const npm = async (args) => {
    calls.push(args.join(" "));
    await Promise.resolve();
    if (args.join(" ") === failOn) return 1;
    if (args[0] === "ci") {
      rmSync(join(root, "node_modules"), { recursive: true, force: true });
      mkdirSync(join(root, "node_modules"));
    } else {
      for (const output of BUILT_OUTPUTS) {
        mkdirSync(join(root, output, ".."), { recursive: true });
        writeFileSync(join(root, output), "// built\n");
      }
    }
    return 0;
  };
  return { npm, calls };
}

async function update(root, npm, over = {}) {
  const out = [];
  const err = [];
  const code = await runUpdate({
    root,
    npm,
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    ...over,
  });
  return { code, out, err };
}

describe("start-oculus.cmd's update step (S-034e)", () => {
  it("installs and builds the first time, then does nothing until something changes", async () => {
    const root = tree();
    const { npm, calls } = fakeNpm(root);
    expect(updateNeeds(root)).toEqual({ install: true, build: true });
    expect((await update(root, npm)).code).toBe(0);
    expect(calls).toEqual(["ci", "run build"]);
    expect(existsSync(join(root, INSTALL_STAMP))).toBe(true);
    expect(readFileSync(join(root, BUILD_STAMP), "utf8").trim()).toBe(sourceFingerprint(root));
    expect(updateNeeds(root)).toEqual({ install: false, build: false });
    expect((await update(root, npm)).code).toBe(0);
    expect(calls).toHaveLength(2);
  });

  it("builds an update that changes only sources without installing: it works offline", async () => {
    const root = tree();
    const { npm, calls } = fakeNpm(root);
    await update(root, npm);
    writeFileSync(join(root, "packages", "api", "src", "a.ts"), "export const a = 2;\n");
    expect(updateNeeds(root)).toEqual({ install: false, build: true });
    expect((await update(root, npm)).code).toBe(0);
    expect(calls).toEqual(["ci", "run build", "run build"]);
    // A new file and a removed one count too; outputs and installs don't.
    writeFileSync(join(root, "packages", "api", "src", "b.ts"), "export const b = 1;\n");
    expect(updateNeeds(root).build).toBe(true);
    await update(root, npm);
    rmSync(join(root, "packages", "api", "src", "b.ts"));
    expect(updateNeeds(root).build).toBe(true);
    await update(root, npm);
    mkdirSync(join(root, "packages", "api", "node_modules"), { recursive: true });
    writeFileSync(join(root, "packages", "api", "node_modules", "x.js"), "1");
    writeFileSync(join(root, "packages", "api", "dist", "other.js"), "1");
    writeFileSync(join(root, "packages", "api", "tsconfig.tsbuildinfo"), "1");
    expect(updateNeeds(root)).toEqual({ install: false, build: false });
  });

  it("installs again only when package-lock.json changed, and then builds", async () => {
    const root = tree();
    const { npm, calls } = fakeNpm(root);
    await update(root, npm);
    writeFileSync(join(root, "package-lock.json"), '{"lockfileVersion":3,"x":1}\n');
    expect(updateNeeds(root)).toEqual({ install: true, build: true });
    const result = await update(root, npm);
    expect(result.code).toBe(0);
    expect(result.out.join("\n")).toMatch(/needs the internet/);
    expect(calls).toEqual(["ci", "run build", "ci", "run build"]);
  });

  it("never counts a failed install or build as done", async () => {
    const root = tree();
    const failing = fakeNpm(root, { failOn: "ci" });
    const first = await update(root, failing.npm);
    expect(first.code).toBe(1);
    expect(first.err.join("\n")).toMatch(/internet connection/);
    expect(existsSync(join(root, INSTALL_STAMP))).toBe(false);
    expect(failing.calls).toEqual(["ci"]);
    const broken = fakeNpm(root, { failOn: "run build" });
    expect((await update(root, broken.npm)).code).toBe(1);
    expect(existsSync(join(root, BUILD_STAMP))).toBe(false);
    expect(updateNeeds(root)).toEqual({ install: false, build: true });
    // The lock is released either way.
    expect(existsSync(join(root, UPDATE_LOCK))).toBe(false);
  });

  it("rebuilds a build from before S-034e (its stamp held a git commit) once", async () => {
    const root = tree();
    const { npm } = fakeNpm(root);
    await update(root, npm);
    writeFileSync(join(root, BUILD_STAMP), "0123456789abcdef0123456789abcdef01234567\n");
    expect(updateNeeds(root)).toEqual({ install: false, build: true });
    rmSync(join(root, BUILT_LAUNCHER));
    writeFileSync(join(root, BUILD_STAMP), `${sourceFingerprint(root)}\n`);
    expect(updateNeeds(root).build).toBe(true);
  });

  it("tells a second window to wait while one updates, and takes over a dead one's lock", async () => {
    const root = tree();
    const { npm, calls } = fakeNpm(root);
    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], {
      stdio: "ignore",
    });
    try {
      writeLock(root, JSON.stringify({ pid: child.pid, token: "x", started: Date.now() }));
      const waiting = await update(root, npm);
      expect(waiting.code).toBe(ANOTHER_UPDATE);
      expect(waiting.out.join("\n")).toMatch(/another window/);
      expect(calls).toEqual([]);
      // Older than an hour: stale even if its PID now names another process.
      writeLock(
        root,
        JSON.stringify({
          pid: child.pid,
          token: "x",
          started: Date.now() - UPDATE_LOCK_MAX_MS - 1,
        }),
      );
      expect((await update(root, npm)).code).toBe(0);
    } finally {
      child.kill();
      await new Promise((resolve) => child.once("exit", resolve));
    }
    // Its process gone (the window was closed mid-build): stale.
    writeFileSync(join(root, "package-lock.json"), '{"lockfileVersion":3,"y":1}\n');
    writeLock(root, JSON.stringify({ pid: 2 ** 22 + 12_345, token: "x", started: Date.now() }));
    expect((await update(root, npm, { alive: () => false })).code).toBe(0);
    expect(existsSync(join(root, UPDATE_LOCK))).toBe(false);
    // Garbage in the lock file is stale too, once it is a minute old...
    writeLock(root, "{");
    const old = new Date(Date.now() - 120_000);
    utimesSync(join(root, UPDATE_LOCK), old, old);
    const lock = takeUpdateLock(root);
    expect(lock).toBeDefined();
    lock.release();
    // ...but a young one with no owner yet may be a lock being made: held.
    mkdirSync(join(root, UPDATE_LOCK));
    expect(takeUpdateLock(root)).toBeUndefined();
    expect(existsSync(join(root, UPDATE_LOCK))).toBe(true);
  });

  it("never removes a lock another start took after this one found the old one stale", () => {
    const root = tree();
    const dead = 2 ** 22 + 1;
    const dir = writeLock(root, JSON.stringify({ pid: dead, token: "dead", started: Date.now() }));
    const theirs = JSON.stringify({ pid: process.pid, token: "theirs", started: Date.now() });
    // While this start decides the old lock is stale, another breaks it and takes its own.
    const alive = (pid) => {
      if (pid !== dead) return true;
      rmSync(dir, { recursive: true });
      writeLock(root, theirs);
      return false;
    };
    expect(takeUpdateLock(root, Date.now, alive)).toBeUndefined();
    expect(readFileSync(join(dir, "owner.json"), "utf8")).toBe(theirs);
  });

  it("waits while another start is breaking a stale lock, and clears a breaker left by a crash", () => {
    const root = tree();
    const dir = writeLock(root, JSON.stringify({ pid: 2 ** 22 + 1, token: "dead", started: 0 }));
    mkdirSync(`${dir}.break`);
    expect(takeUpdateLock(root, Date.now, () => false)).toBeUndefined();
    expect(existsSync(dir)).toBe(true);
    // A breaker a minute old was left by a crash: cleared, and the next start breaks the lock.
    const old = new Date(Date.now() - 120_000);
    utimesSync(`${dir}.break`, old, old);
    expect(takeUpdateLock(root, Date.now, () => false)).toBeUndefined();
    expect(existsSync(`${dir}.break`)).toBe(false);
    const lock = takeUpdateLock(root, Date.now, () => false);
    expect(lock).toBeDefined();
    lock.release();
    expect(existsSync(dir)).toBe(false);
  });

  it("builds again when any output a start needs is missing", () => {
    const root = tree();
    mkdirSync(join(root, "node_modules"));
    writeFileSync(join(root, INSTALL_STAMP), `${lockfileHash(root)}\n`);
    expect(updateNeeds(root)).toEqual({ install: false, build: true });
    for (const output of BUILT_OUTPUTS) {
      mkdirSync(join(root, output, ".."), { recursive: true });
      writeFileSync(join(root, output), "// built\n");
    }
    writeFileSync(join(root, BUILD_STAMP), `${sourceFingerprint(root)}\n`);
    expect(updateNeeds(root)).toEqual({ install: false, build: false });
    // The admin's build gone (say a build stopped halfway), the stamp still there: built again.
    rmSync(join(root, BUILT_OUTPUTS[3]));
    expect(updateNeeds(root)).toEqual({ install: false, build: true });
  });

  it("lets only one of several simultaneous updates take the lock", () => {
    const root = tree();
    const locks = [takeUpdateLock(root), takeUpdateLock(root), takeUpdateLock(root)];
    expect(locks.filter((lock) => lock !== undefined)).toHaveLength(1);
    // Only its owner's release removes it.
    const owner = locks.find((lock) => lock !== undefined);
    writeLock(root, JSON.stringify({ pid: process.pid, token: "other", started: Date.now() }));
    owner.release();
    expect(existsSync(join(root, UPDATE_LOCK))).toBe(true);
  });

  it("refuses a folder that isn't Oculus's", async () => {
    const root = mkdtempSync(join(tmpdir(), "oculus-update-"));
    roots.push(root);
    const { npm, calls } = fakeNpm(root);
    const result = await update(root, npm);
    expect(result.code).toBe(1);
    expect(calls).toEqual([]);
  });

  it("fingerprints by contents and paths, not by file times", () => {
    const root = tree();
    const before = sourceFingerprint(root);
    utimesSync(join(root, "packages", "api", "src", "a.ts"), new Date(0), new Date(0));
    expect(sourceFingerprint(root)).toBe(before);
  });
});

describe("start-oculus.cmd (S-034e)", () => {
  const cmd = readFileSync(join(import.meta.dirname, "start-oculus.cmd"), "utf8");

  it("asks the launcher first, then updates, and reads every exit code the steps give", async () => {
    const probeAt = cmd.indexOf("node packages\\api\\dist\\desktop-probe-cli.js");
    const updateAt = cmd.indexOf("node scripts\\desktop-update.mjs");
    const startAt = cmd.indexOf("node packages\\api\\dist\\desktop-cli.js");
    expect(probeAt).toBeGreaterThan(0);
    expect(updateAt).toBeGreaterThan(probeAt);
    expect(startAt).toBeGreaterThan(updateAt);
    // Only a probe that exists is asked (an older build would have started).
    expect(cmd).toContain('if not exist "packages\\api\\dist\\desktop-probe-cli.js" goto pull');
    expect(
      existsSync(join(import.meta.dirname, "..", "packages", "api", "src", "desktop-probe-cli.ts")),
    ).toBe(true);
    const { NOT_RUNNING, OTHER_DATABASE } =
      await import("../packages/api/src/desktop-probe-cli.ts");
    expect(cmd).toContain(`if "%ERRORLEVEL%"=="${String(OTHER_DATABASE)}" goto failed`);
    // It gets the latest from GitHub only when Oculus surely isn't running
    // (D-221), and just before the install-and-build step.
    expect(cmd).toContain(`if "%ERRORLEVEL%"=="${String(NOT_RUNNING)}" goto pull`);
    const pullAt = cmd.indexOf("node scripts\\desktop-pull.mjs");
    expect(pullAt).toBeGreaterThan(cmd.indexOf(":pull"));
    expect(cmd.indexOf(":pull")).toBeGreaterThan(probeAt);
    expect(updateAt).toBeGreaterThan(pullAt);
    expect(cmd.slice(pullAt, updateAt)).not.toMatch(/errorlevel/i);
    // cmd reads a batch file from disk line by line, and the pull may replace
    // this one: the jump on the pull's own line is read before it, and looks
    // for its label in the file as it is after it (S-2037).
    expect(cmd.slice(pullAt).split(/\r?\n/)[0]).toBe(
      "node scripts\\desktop-pull.mjs & goto update",
    );
    // The launcher that pulled this change reads on from where its own pull
    // line ended: that is the start of a line here too.
    expect(cmd.replace(/\r?\n/g, "\r\n").slice(0, 1511)).toMatch(/& goto update\r\n$/);
    // Below 0 too: a program Windows ended ("errorlevel 1" is 1 or more) (S-2037).
    expect(cmd).not.toMatch(/errorlevel 1\b/i);
    expect(cmd.match(/^if not "%ERRORLEVEL%"=="0" goto failed\r?$/gim)).toHaveLength(3);
    // Any other code (not running, or a probe that crashed after an
    // interrupted install) goes on to the update, never to a dead end.
    const probeBlock = cmd.slice(probeAt, cmd.indexOf(":update"));
    const steps = probeBlock.split(/\r?\n/).filter((line) => /^\s*(if|goto)\b/i.test(line));
    expect(steps.at(-1)?.trim()).toBe("goto update");
    expect(probeBlock).not.toMatch(/errorlevel 1/i);
    expect(cmd).toContain(`if "%ERRORLEVEL%"=="${String(ANOTHER_UPDATE)}" goto wait`);
    // No git and no npm ci of its own any more.
    const commands = cmd.split(/\r?\n/).filter((line) => !/^\s*rem\b/i.test(line));
    expect(commands.filter((line) => /\bgit\b|npm ci/.test(line))).toEqual([]);
  });

  it.skipIf(process.platform === "win32")(
    "runs when its folder is reached through a link (S-1862)",
    () => {
      const root = mkdtempSync(join(tmpdir(), "oculus-update-"));
      const other = mkdtempSync(join(tmpdir(), "oculus-link-"));
      roots.push(root, other);
      mkdirSync(join(root, "scripts"));
      copyFileSync(
        join(import.meta.dirname, "desktop-update.mjs"),
        join(root, "scripts", "desktop-update.mjs"),
      );
      symlinkSync(root, join(other, "Oculus"));
      const result = spawnSync(
        process.execPath,
        [join(other, "Oculus", "scripts", "desktop-update.mjs")],
        { encoding: "utf8" },
      );
      // No package.json here, so it says so: it did run.
      expect(result.stderr).toContain("is not the Oculus folder");
      expect(result.status).toBe(1);
    },
  );
});
