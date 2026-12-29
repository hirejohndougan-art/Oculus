// start-oculus.cmd's "get the latest from GitHub" step (D-221): it pulls
// fast-forward only, can be turned off in desktop.json, and never stops
// Oculus from starting. git is faked, except in the last test, which pulls
// between two real local repositories (no network).
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { pullAllowed, runPull, settingsFolder } from "./desktop-pull.mjs";

const folders = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function temp(prefix) {
  const folder = mkdtempSync(join(tmpdir(), prefix));
  folders.push(folder);
  return folder;
}

/** A fake git: answers by its first arguments; records each call. */
function fakeGit(root, answers = {}) {
  const calls = [];
  let head = "aaaaaaa";
  const git = (args) => {
    const key = args.join(" ");
    calls.push(key);
    if (key in answers) return answers[key];
    if (key === "--version") return { ok: true, stdout: "git version 2.50.0" };
    if (key === "rev-parse --show-toplevel") return { ok: true, stdout: root };
    if (key.startsWith("rev-parse --abbrev-ref")) return { ok: true, stdout: "origin/main" };
    if (key === "rev-parse --short HEAD") return { ok: true, stdout: head };
    if (args[0] === "pull") {
      head = "bbbbbbb";
      return { ok: true, stdout: "" };
    }
    return { ok: false, stdout: "" };
  };
  return { git, calls };
}

function pull(root, git, folder) {
  const out = [];
  const code = runPull({ root, git, folder, out: (line) => out.push(line) });
  return { code, out };
}

describe("desktop-pull.mjs (D-221)", () => {
  it("pulls fast-forward only and says what changed", () => {
    const root = temp("oculus-pull-");
    const { git, calls } = fakeGit(root);
    const { code, out } = pull(root, git, temp("oculus-settings-"));
    expect(code).toBe(0);
    expect(calls).toContain("pull --ff-only --quiet");
    expect(out.at(-1)).toBe("Updated Oculus from GitHub (aaaaaaa to bbbbbbb).");
  });

  it("says it's up to date when nothing came", () => {
    const root = temp("oculus-pull-");
    const { git } = fakeGit(root, { "pull --ff-only --quiet": { ok: true, stdout: "" } });
    expect(pull(root, git, temp("oculus-settings-")).out.at(-1)).toBe("Oculus is up to date.");
  });

  it('does nothing at all with "updateFromGitHub": false', () => {
    const root = temp("oculus-pull-");
    const folder = temp("oculus-settings-");
    writeFileSync(join(folder, "desktop.json"), '\uFEFF{"updateFromGitHub": false}');
    const { git, calls } = fakeGit(root);
    const { code, out } = pull(root, git, folder);
    expect(code).toBe(0);
    expect(calls).toEqual([]);
    expect(out).toEqual([]);
  });

  it("pulls with no desktop.json or one that doesn't mention it, not with one it can't read", () => {
    const folder = temp("oculus-settings-");
    expect(pullAllowed(folder)).toBe(true);
    writeFileSync(join(folder, "desktop.json"), '{"port": 4780}');
    expect(pullAllowed(folder)).toBe(true);
    writeFileSync(join(folder, "desktop.json"), "{not json");
    expect(pullAllowed(folder)).toBe(false);
  });

  it("reads a desktop.json saved by Notepad, which starts with a byte-order mark (S-1862)", () => {
    const folder = temp("oculus-settings-");
    writeFileSync(join(folder, "desktop.json"), '\uFEFF{"port": 4780}');
    expect(pullAllowed(folder)).toBe(true);
    writeFileSync(join(folder, "desktop.json"), '\uFEFF{"updateFromGitHub": false}');
    expect(pullAllowed(folder)).toBe(false);
  });

  it.skipIf(process.platform === "win32")(
    "runs when its folder is reached through a link (S-1862)",
    () => {
      const root = temp("oculus-pull-");
      mkdirSync(join(root, "scripts"));
      copyFileSync(
        new URL("./desktop-pull.mjs", import.meta.url),
        join(root, "scripts", "desktop-pull.mjs"),
      );
      const link = join(temp("oculus-link-"), "Oculus");
      symlinkSync(root, link);
      const result = spawnSync(process.execPath, [join(link, "scripts", "desktop-pull.mjs")], {
        encoding: "utf8",
        env: { ...process.env, OCULUS_DESKTOP_HOME: temp("oculus-settings-") },
      });
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("isn't a git clone");
    },
  );

  it("starts the version it has, without pulling, when it can't or mustn't pull", () => {
    const root = temp("oculus-pull-");
    const cases = [
      [{ "--version": { ok: false, stdout: "" } }, "Git isn't installed"],
      [{ "rev-parse --show-toplevel": { ok: false, stdout: "" } }, "isn't a git clone"],
      [{ "rev-parse --show-toplevel": { ok: true, stdout: tmpdir() } }, "isn't a git clone"],
      [
        { "rev-parse --abbrev-ref --symbolic-full-name @{u}": { ok: false, stdout: "" } },
        "isn't following a branch",
      ],
    ];
    for (const [answers, message] of cases) {
      const { git, calls } = fakeGit(root, answers);
      const { code, out } = pull(root, git, temp("oculus-settings-"));
      expect(code).toBe(0);
      expect(out.join("\n")).toContain(message);
      expect(calls.some((call) => call.startsWith("pull"))).toBe(false);
    }
  });

  it("starts the version it has when the pull fails (offline, or local changes in the way)", () => {
    const root = temp("oculus-pull-");
    const { git } = fakeGit(root, { "pull --ff-only --quiet": { ok: false, stdout: "" } });
    const { code, out } = pull(root, git, temp("oculus-settings-"));
    expect(code).toBe(0);
    expect(out.at(-1)).toContain("Starting the version you have.");
  });

  it("finds the settings folder as the launcher does", () => {
    expect(settingsFolder({ OCULUS_DESKTOP_HOME: "/x/y" }, "win32")).toBe("/x/y");
    expect(settingsFolder({ APPDATA: "C:\\A" }, "win32")).toBe(join("C:\\A", "Oculus"));
    expect(settingsFolder({ XDG_CONFIG_HOME: "/cfg" }, "linux")).toBe(join("/cfg", "oculus"));
    // Empty or relative settings count as not set, as in the launcher (S-1862).
    const usual = settingsFolder({}, "linux");
    expect(settingsFolder({ XDG_CONFIG_HOME: "" }, "linux")).toBe(usual);
    expect(settingsFolder({ XDG_CONFIG_HOME: "cfg" }, "linux")).toBe(usual);
    expect(settingsFolder({ OCULUS_DESKTOP_HOME: " " }, "linux")).toBe(usual);
  });

  it("really pulls a new commit from a local upstream", () => {
    const git = (cwd, ...args) => {
      const result = spawnSync("git", args, { cwd, encoding: "utf8" });
      if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
      return result.stdout.trim();
    };
    const id = ["-c", "user.name=Test", "-c", "user.email=test@example.invalid"];
    const upstream = temp("oculus-upstream-");
    git(upstream, "init", "--quiet", "--initial-branch=main");
    writeFileSync(join(upstream, "a.txt"), "1\n");
    git(upstream, "add", ".");
    git(upstream, ...id, "commit", "--quiet", "-m", "one");
    const parent = temp("oculus-clone-");
    const clone = join(parent, "Oculus");
    git(parent, "clone", "--quiet", upstream, clone);
    writeFileSync(join(upstream, "a.txt"), "2\n");
    mkdirSync(join(upstream, "b"));
    writeFileSync(join(upstream, "b", "c.txt"), "new\n");
    git(upstream, "add", ".");
    git(upstream, ...id, "commit", "--quiet", "-m", "two");

    const out = [];
    expect(
      runPull({ root: clone, folder: temp("oculus-settings-"), out: (l) => out.push(l) }),
    ).toBe(0);
    expect(git(clone, "rev-parse", "HEAD")).toBe(git(upstream, "rev-parse", "HEAD"));
    expect(out.at(-1)).toMatch(/^Updated Oculus from GitHub/);
  });
});
