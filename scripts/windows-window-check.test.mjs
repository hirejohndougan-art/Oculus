// The parts of the Windows window check (S-034f) that need no Windows: what
// it reads from what Windows says. The rest runs on GitHub's Windows
// machines (.github/workflows/windows-window.yml).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { describe, expect, it } from "vitest";
import {
  allWindowsOf,
  isSignIn,
  list,
  unwantedIn,
  usesProfile,
  windowsOf,
  wrongLines,
} from "./windows-window-check.mjs";

const PROFILE = "C:\\Users\\Pat\\AppData\\Local\\Oculus\\window";

describe("whose Edge is it", () => {
  it("knows the window's own profile, quoted or not, in any letter case", () => {
    expect(
      usesProfile(`msedge.exe --app=x --user-data-dir=${PROFILE} --no-first-run`, PROFILE),
    ).toBe(true);
    expect(usesProfile(`"msedge.exe" "--user-data-dir=${PROFILE.toLowerCase()}"`, PROFILE)).toBe(
      true,
    );
    expect(usesProfile(`msedge.exe --user-data-dir="${PROFILE}\\"`, PROFILE)).toBe(true);
    expect(usesProfile("msedge.exe about:blank", PROFILE)).toBe(false);
    expect(usesProfile(`msedge.exe --user-data-dir=${PROFILE}2`, PROFILE)).toBe(false);
  });

  it("keeps only real windows of processes with that profile", () => {
    const processes = [
      { pid: 1, command: `msedge.exe --user-data-dir=${PROFILE}` },
      { pid: 2, command: "msedge.exe" },
    ];
    const window = (pid, title, kind = "Chrome_WidgetWin_1") => ({ pid, title, class: kind });
    expect(
      windowsOf(
        [window(1, "Oculus"), window(1, ""), window(1, "x", "Tooltip"), window(2, "Everyday")],
        processes,
        PROFILE,
      ),
    ).toEqual([window(1, "Oculus")]);
    // But an untitled one is read too: Edge asks its questions in those.
    expect(allWindowsOf([window(1, ""), window(2, "Everyday")], processes, PROFILE)).toEqual([
      window(1, ""),
    ]);
  });
});

describe("what is in the window", () => {
  const signIn = ["Oculus", "Sign in", "Email", "Password", "Forgot your password?"];
  it("knows the sign-in screen, with nothing unwanted in it", () => {
    expect(isSignIn(signIn)).toBe(true);
    expect(isSignIn(["Oculus", "Loading"])).toBe(false);
    expect(unwantedIn(signIn)).toEqual([]);
  });

  it.each([
    "Welcome to Microsoft Edge",
    "Sign in to sync your data",
    "Make Microsoft Edge your default browser",
    "Import your data from Google Chrome",
    "Restore pages",
    "Microsoft Edge closed unexpectedly",
  ])("notices Edge's own: %s", (text) => {
    expect(unwantedIn([...signIn, text])).toHaveLength(1);
  });

  it("notices the launcher's bad news", () => {
    expect(wrongLines("Oculus is running at x\nStopping Oculus…")).toEqual([]);
    expect(wrongLines("The window opened in a browser that was already running.")).toHaveLength(1);
    expect(
      wrongLines("Oculus is already starting. Its window opens when it's ready."),
    ).toHaveLength(1);
  });
});

it("reads PowerShell's lists of none and of one", () => {
  expect([list(null), list({}), list({ pid: 1 }), list([1, 2])]).toEqual([
    [],
    [],
    [{ pid: 1 }],
    [1, 2],
  ]);
});

it("won't run without Windows and --throwaway-computer", () => {
  const script = fileURLToPath(new URL("./windows-window-check.mjs", import.meta.url));
  const run = spawnSync(process.execPath, [script], { encoding: "utf8" });
  expect(run.status).toBe(2);
  expect(run.stderr).toContain("computer nobody uses");
});

it("keeps the PowerShell half in plain ASCII, which Windows PowerShell 5.1 needs", () => {
  const text = readFileSync(new URL("./windows-window.ps1", import.meta.url), "utf8");
  // eslint-disable-next-line no-control-regex
  expect(text).toMatch(/^[\x00-\x7f]*$/);
});
