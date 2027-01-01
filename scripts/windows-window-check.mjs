// Checks the desktop version's Edge window on a real Windows computer
// (S-034f): docs/DESKTOP.md's "Checking the window on a real Windows 11",
// done by a program. .github/workflows/windows-window.yml runs it on
// GitHub's Windows 11 machine, with a PostgreSQL installed there and
// invented data; scripts/windows-window.ps1 does what only Windows can.
//
//   node scripts/windows-window-check.mjs --throwaway-computer [--pictures <folder>]
//
// It starts Oculus the way a person does (scripts\start-oculus.cmd), then
// looks at the real window, clicks its X, presses Alt+F4, uses the taskbar's
// menu, and stops everything at once as a power cut would. It ends every
// Edge on the computer, empties the Oculus window's profile, makes the
// database "oculus" if there is none and sets Edge's machine-wide rules, so
// it only runs with --throwaway-computer. Before it: PostgreSQL running on
// localhost:5432, its `postgres` password in OCULUS_CHECK_POSTGRES_PASSWORD.
//
// Exit codes: 0 every check passed, 1 one failed, 2 it can't run here.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The black window should say "Stopping Oculus…" within this long of the window closing. */
export const STOP_WITHIN_MS = 5_000;
/** And be gone, with no Edge left behind, within this long. */
export const GONE_WITHIN_MS = 15_000;

/** What Edge may show of its own accord, which must never be in Oculus's window. */
const UNWANTED = [
  [/welcome to (microsoft )?edge/i, "Edge's welcome page"],
  [/sign in to (sync|microsoft edge)|sync your (data|browsing)/i, "an offer to sign in and sync"],
  [/default browser/i, "a question about the default browser"],
  [/import (your|browsing|browser) data|import from/i, "an offer to import data"],
  [
    /restore (your )?pages|closed unexpectedly|didn['’]t shut down correctly/i,
    "an offer to restore pages",
  ],
  [/personali[sz]e your (web )?experience/i, "a question about personalizing"],
];

/** Names what in `texts` (everything a window shows) is Edge's own and unwanted. */
export function unwantedIn(texts) {
  return UNWANTED.filter(([pattern]) => texts.some((t) => pattern.test(t))).map(([, what]) => what);
}

/** Whether `texts` are Oculus's sign-in screen's. */
export function isSignIn(texts) {
  return texts.some((t) => /^sign in\b/i.test(t.trim())) && texts.some((t) => /password/i.test(t));
}

/** Whether an Edge command line uses the window profile `profile` (in any letter case, quoted or not). */
export function usesProfile(command, profile) {
  const text = command.toLowerCase();
  const wanted = `--user-data-dir=${profile.toLowerCase()}`;
  for (let from = 0; ;) {
    const at = text.replaceAll('"', "").indexOf(wanted, from);
    if (at < 0) return false;
    const next = text.replaceAll('"', "")[at + wanted.length];
    if (next === undefined || next === " " || next === "\\") return true;
    from = at + 1;
  }
}

/** The visible Edge windows that belong to the processes using `profile`. */
export function windowsOf(windows, processes, profile) {
  const pids = new Set(processes.filter((p) => usesProfile(p.command, profile)).map((p) => p.pid));
  return windows.filter(
    (w) => pids.has(w.pid) && w.class === "Chrome_WidgetWin_1" && w.title !== "",
  );
}

/** Every visible window of those processes, small untitled ones too: Edge asks its questions in them. */
export function allWindowsOf(windows, processes, profile) {
  const pids = new Set(processes.filter((p) => usesProfile(p.command, profile)).map((p) => p.pid));
  return windows.filter((w) => pids.has(w.pid));
}

/** What the launcher printed that must not be there, whatever the step. */
export function wrongLines(output) {
  return [
    [
      /opened in a browser that was already running/,
      "the window was handed to an Edge already running",
    ],
    [/Couldn't open the app window/, "the window didn't open"],
    [/Oculus is already starting/, "it said Oculus was already starting"],
    [/did not start/i, "Oculus did not start"],
  ]
    .filter(([pattern]) => pattern.test(output))
    .map(([, what]) => what);
}

class Failed extends Error {}
/** A step this computer couldn't try, which says nothing of Oculus either way. */
class NotTried extends Error {}
function must(ok, message) {
  if (!ok) throw new Failed(message);
}

/** Asks `look` again until it gives something, or fails after `ms`. */
async function until(look, ms, message, every = 250) {
  const end = Date.now() + ms;
  for (;;) {
    const found = await look();
    if (found) return found;
    if (Date.now() > end) throw new Failed(typeof message === "function" ? message() : message);
    await sleep(every);
  }
}

/** The PowerShell helper: one question, one answer. */
function startHelper(root) {
  const child = spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      join(root, "scripts", "windows-window.ps1"),
    ],
    { stdio: ["pipe", "pipe", "inherit"], windowsHide: true },
  );
  const waiting = [];
  let gone = false;
  createInterface({ input: child.stdout }).on("line", (line) => {
    waiting.shift()?.(line);
  });
  child.once("exit", () => {
    gone = true;
    for (const next of waiting.splice(0)) next(undefined);
  });
  return {
    ask: async (command) => {
      if (gone) throw new Error("The PowerShell helper has stopped.");
      const line = await new Promise((done) => {
        waiting.push(done);
        child.stdin.write(`${JSON.stringify(command)}\n`);
      });
      if (line === undefined) throw new Error("The PowerShell helper has stopped.");
      const answer = JSON.parse(line);
      if (!answer.ok) throw new Error(`${command.do}: ${answer.error}`);
      return answer.value;
    },
    end: () => child.stdin.end(),
  };
}

/** PowerShell's JSON turns a list of one into the thing itself, and of none into null or {}. */
export function list(value) {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value;
  return typeof value === "object" && Object.keys(value).length === 0 ? [] : [value];
}

async function main(args) {
  if (process.platform !== "win32" || !args.includes("--throwaway-computer")) {
    console.error(
      "This check runs on Windows only, and ends every Edge and changes its settings there: run it on a computer nobody uses, with --throwaway-computer.",
    );
    return 2;
  }
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const at = args.indexOf("--pictures");
  const pictures = at < 0 ? undefined : resolve(args[at + 1] ?? "pictures");
  if (pictures !== undefined) mkdirSync(pictures, { recursive: true });
  const env = { ...process.env };
  const postgresPassword = env.OCULUS_CHECK_POSTGRES_PASSWORD ?? "";
  for (const name of Object.keys(env)) if (/^(OCULUS_|PG)/i.test(name)) delete env[name];
  // The window of its own; the last step has the browser and the icon (S-3790).
  env.OCULUS_DESKTOP_OPEN_IN = "window";
  const profile = join(env.LOCALAPPDATA, "Oculus", "window");
  const edge = join(env["ProgramFiles(x86)"], "Microsoft", "Edge", "Application", "msedge.exe");
  must(existsSync(edge), "Edge isn't installed.");
  const helper = startHelper(root);
  const look = async () => {
    const processes = list(await helper.ask({ do: "edge" }));
    const windows = list(await helper.ask({ do: "windows" }));
    return {
      processes,
      windows,
      ours: windowsOf(windows, processes, profile),
      every: allWindowsOf(windows, processes, profile),
    };
  };
  const left = async () =>
    list(await helper.ask({ do: "edge" })).filter((p) => usesProfile(p.command, profile));
  const picture = async (name) => {
    if (pictures !== undefined)
      await helper.ask({ do: "picture", file: join(pictures, `${name}.png`) });
  };
  const endEdge = () =>
    // Again and again: with startup boost on, Edge starts itself anew.
    until(
      async () => {
        spawnSync("taskkill", ["/F", "/T", "/IM", "msedge.exe"], { stdio: "ignore" });
        await sleep(1_000);
        return list(await helper.ask({ do: "edge" })).length === 0;
      },
      30_000,
      "Edge won't end.",
    );
  const rule = (name, value) => {
    const key = "HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge";
    const change =
      value === undefined
        ? ["delete", key, "/v", name, "/f"]
        : ["add", key, "/v", name, "/t", "REG_DWORD", "/d", String(value), "/f"];
    spawnSync("reg", change, { stdio: "ignore" });
  };

  /** Double-clicks start-oculus.cmd, more or less: runs it, keeping what it prints. */
  const start = (answers = [], extra = {}) => {
    const child = spawn("cmd.exe", ["/d", "/c", "scripts\\start-oculus.cmd"], {
      cwd: root,
      env: { ...env, ...extra },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const run = { child, output: "", stoppingAt: undefined, endedAt: undefined, code: undefined };
    const hear = (chunk) => {
      run.output += chunk.toString("utf8");
      if (run.stoppingAt === undefined && run.output.includes("Stopping Oculus")) {
        run.stoppingAt = Date.now();
      }
    };
    child.stdout.on("data", hear);
    child.stderr.on("data", hear);
    child.once("exit", (code) => {
      run.endedAt = Date.now();
      run.code = code;
    });
    child.stdin.on("error", () => {});
    child.stdin.end(answers.map((a) => `${a}\r\n`).join(""));
    runs.push(run);
    return run;
  };
  const runs = [];

  /** Waits for `run`'s window and checks it is only Oculus's sign-in screen. */
  const opened = async (run, name, ms = 120_000) => {
    const from = Date.now();
    await until(
      () => {
        must(run.endedAt === undefined, `start-oculus.cmd ended (code ${String(run.code)}).`);
        return run.output.includes("Oculus is running at");
      },
      ms,
      "Oculus wasn't running in time.",
    );
    const running = Date.now();
    let texts = [];
    let seen = { ours: [], every: [], windows: [] };
    try {
      await until(
        async () => {
          seen = await look();
          if (seen.ours.length === 0) return false;
          texts = [];
          for (const w of seen.every)
            texts.push(...list(await helper.ask({ do: "text", handle: w.handle })));
          return isSignIn(texts);
        },
        60_000,
        () =>
          `No sign-in screen. Windows: ${JSON.stringify(seen.ours.map((w) => w.title))}; in them: ${JSON.stringify(texts.slice(0, 60))}`,
      );
      // Edge's own questions come a moment after the page.
      await sleep(4_000);
      seen = await look();
      texts = [];
      for (const w of seen.every)
        texts.push(...list(await helper.ask({ do: "text", handle: w.handle })));
    } finally {
      await picture(name);
    }
    const unwanted = unwantedIn(texts);
    must(unwanted.length === 0, `Edge showed ${unwanted.join(" and ")}: ${JSON.stringify(texts)}`);
    must(
      seen.ours.length === 1,
      `Expected one window, found ${String(seen.ours.length)}: ${JSON.stringify(seen.ours.map((w) => w.title))}`,
    );
    must(
      !texts.some((t) => /^address and search bar$/i.test(t)),
      `The window shows an address bar: ${JSON.stringify(texts)}`,
    );
    console.log(`    in the window: ${JSON.stringify(texts)}`);
    const wrong = wrongLines(run.output);
    must(wrong.length === 0, `The black window's lines are wrong: ${wrong.join("; ")}.`);
    console.log(
      `    ready ${String(running - from)} ms after the start, sign-in screen up ${String(Date.now() - running)} ms later, title ${JSON.stringify(seen.ours[0].title)}`,
    );
    return seen.ours[0];
  };

  /** Closes the window with `how`, and checks Oculus stops and leaves nothing behind. */
  const closes = async (run, how) => {
    const from = Date.now();
    await how();
    await until(
      () => run.stoppingAt !== undefined,
      30_000,
      'It never said "Stopping Oculus…".',
      50,
    );
    await until(() => run.endedAt !== undefined, 60_000, "The black window stayed open.", 50);
    const said = run.stoppingAt - from;
    const ended = run.endedAt - from;
    await until(
      async () => (await left()).length === 0,
      GONE_WITHIN_MS,
      "Edge processes of Oculus's window were left running.",
    );
    console.log(
      `    said it was stopping after ${String(said)} ms, black window gone after ${String(ended)} ms`,
    );
    must(said <= STOP_WITHIN_MS, `"Stopping Oculus…" took ${String(said)} ms.`);
    must(ended <= GONE_WITHIN_MS, `The black window took ${String(ended)} ms to close.`);
    must(run.code === 0, `start-oculus.cmd ended with code ${String(run.code)}.`);
    const wrong = wrongLines(run.output);
    must(wrong.length === 0, `The black window's lines are wrong: ${wrong.join("; ")}.`);
  };
  /** Whether the mouse and keyboard reach the desktop, or something covers it. */
  const covered = async () => {
    const { front } = await helper.ask({ do: "desk" });
    return /^Windows\.UI\.Core\.CoreWindow \| Microsoft account/.test(front);
  };
  const byX = (w) => async () => {
    const how = await helper.ask({ do: "close-button", handle: w.handle });
    must(how !== "none", "The window has no X to click.");
    if (how === "message") {
      must(await covered(), "The window wouldn't come to the front.");
      console.log(
        "    (Windows's welcome page covers the screen: closed as the X does, without the mouse)",
      );
    }
  };
  const uncovered = async () => {
    if (await covered()) throw new NotTried("Windows's welcome page covers the screen.");
  };
  const byKeys = (w) => async () => {
    must(
      await helper.ask({ do: "alt-f4", handle: w.handle }),
      "The window wouldn't come to the front.",
    );
  };
  const byTaskbar = async () => {
    // Windows names an app window's button after its program, not the page.
    const answer = await helper.ask({
      do: "taskbar",
      name: "Oculus|^Microsoft Edge - \\d+ running",
    });
    if (!answer.done) await picture("taskbar-failed");
    must(
      answer.done,
      `The taskbar: ${answer.why}: ${JSON.stringify(list(answer.names).slice(0, 80))} ${JSON.stringify(list(answer.open))}`,
    );
  };
  /** Opens an ordinary Edge window, as a person's everyday one. */
  const everyday = async () => {
    spawn(edge, ["--no-first-run", "about:blank"], { stdio: "ignore", detached: true }).unref();
    let seen = [];
    return until(
      async () => {
        const { processes, windows } = await look();
        seen = windows.map((w) => `${w.class} ${w.title}`);
        const pids = new Set(
          processes.filter((p) => !usesProfile(p.command, profile)).map((p) => p.pid),
        );
        // A new user's first one can have no title yet: Edge is still asking its own questions.
        return windows.find((w) => pids.has(w.pid) && w.class === "Chrome_WidgetWin_1");
      },
      // A new user's first ordinary Edge sets itself up for a while.
      120_000,
      () => `The everyday Edge didn't open: ${JSON.stringify(seen)}`,
    );
  };
  const stillThere = async (w) => (await look()).windows.some((x) => x.handle === w.handle);

  const steps = [
    [
      "First start ever: makes the database, asks the setup questions, opens at sign-in",
      async () => {
        rmSync(profile, { recursive: true, force: true });
        const secret = `Invented-${randomBytes(9).toString("hex")}`;
        const run = start([
          postgresPassword,
          // Ask people to sign in (S-3790).
          "yes",
          "Invented Historical Society",
          "Invented Archive",
          "Pat Example",
          "pat@example.org",
          "",
          secret,
          secret,
        ]);
        const w = await opened(run, "1-first-start", 300_000);
        await closes(run, byX(w));
      },
    ],
    [
      "A new window profile: straight to sign-in, and the X stops Oculus (steps 1 and 2)",
      async () => {
        rmSync(profile, { recursive: true, force: true });
        const run = start();
        await closes(run, byX(await opened(run, "2-new-profile")));
      },
    ],
    [
      "Alt+F4 stops Oculus (step 5)",
      async () => {
        await uncovered();
        const run = start();
        await closes(run, byKeys(await opened(run, "3-alt-f4")));
      },
    ],
    [
      "The taskbar's Close window stops Oculus (step 5)",
      async () => {
        await uncovered();
        const run = start();
        await opened(run, "4-taskbar");
        await closes(run, byTaskbar);
      },
    ],
    [
      "With Edge's startup boost and background running on (step 3)",
      async () => {
        rule("StartupBoostEnabled", 1);
        rule("BackgroundModeEnabled", 1);
        try {
          // An everyday Edge opened and closed leaves its background processes.
          const mine = await everyday();
          await helper.ask({ do: "close-button", handle: mine.handle });
          await sleep(3_000);
          rmSync(profile, { recursive: true, force: true });
          let run = start();
          await closes(run, byX(await opened(run, "5-background-new-profile")));
          run = start();
          await closes(run, byX(await opened(run, "6-background-again")));
        } finally {
          rule("StartupBoostEnabled", undefined);
          rule("BackgroundModeEnabled", undefined);
          await endEdge();
        }
      },
    ],
    [
      "With the everyday Edge open: each closes without the other (step 4)",
      async () => {
        const mine = await everyday();
        let run = start();
        await closes(run, byX(await opened(run, "7-everyday-edge")));
        must(await stillThere(mine), "Closing Oculus closed the everyday Edge.");
        run = start();
        const w = await opened(run, "8-everyday-edge-again");
        await helper.ask({ do: "close-button", handle: mine.handle });
        await until(
          async () => !(await stillThere(mine)),
          15_000,
          "The everyday Edge didn't close.",
        );
        await sleep(5_000);
        must(
          run.endedAt === undefined && run.stoppingAt === undefined,
          "Closing the everyday Edge stopped Oculus.",
        );
        must(await stillThere(w), "Closing the everyday Edge closed Oculus's window.");
        await closes(run, byX(w));
        await endEdge();
      },
    ],
    [
      "Started twice: a second window on the same Oculus; the last one closed stops it",
      async () => {
        const run = start();
        const first = await opened(run, "9-one-window");
        const again = start();
        await until(() => again.endedAt !== undefined, 60_000, "The second start didn't end.");
        must(again.code === 0, `The second start ended with code ${String(again.code)}.`);
        await until(
          async () => (await look()).ours.length === 2,
          30_000,
          "No second window opened.",
        );
        await byX(first)();
        await until(
          async () => (await look()).ours.length === 1,
          15_000,
          "The first window didn't close.",
        );
        await sleep(3_000);
        must(run.stoppingAt === undefined, "Closing one of two windows stopped Oculus.");
        const [last] = (await look()).ours;
        await closes(run, byX(last));
      },
    ],
    [
      "Everything ended at once with Oculus open, then started again (stands in for step 6)",
      async () => {
        const run = start();
        await opened(run, "10-before-power-cut");
        // Edge saves its session every few seconds; a restart would find it saved.
        await sleep(5_000);
        spawnSync("taskkill", ["/F", "/T", "/PID", String(run.child.pid)], { stdio: "ignore" });
        await endEdge();
        const next = start();
        await closes(next, byX(await opened(next, "11-after-power-cut")));
      },
    ],
    [
      "In the browser, in front, with the icon beside the clock: it opens it again and stops it (S-3790)",
      async () => {
        const browser = { OCULUS_DESKTOP_OPEN_IN: "browser" };
        rule("HideFirstRunExperience", 1);
        const inBrowser = (w) =>
          w.class === "Chrome_WidgetWin_1" && !/^Oculus$/.test(w.title) && /Oculus/.test(w.title);
        /** Oculus's page is up in an ordinary browser window, and that window is in front. */
        const inFront = async (name) => {
          try {
            await until(
              async () => {
                if (!(await look()).windows.some(inBrowser)) return false;
                if (await covered()) return true;
                return /^Chrome_WidgetWin_1 \| .*Oculus/.test(
                  (await helper.ask({ do: "desk" })).front,
                );
              },
              90_000,
              "The browser didn't come to the front with Oculus.",
            );
          } finally {
            await picture(name);
          }
        };
        const closeBrowser = async () => {
          await endEdge();
          spawnSync("taskkill", ["/F", "/T", "/IM", "chrome.exe"], { stdio: "ignore" });
          await until(
            async () => !(await look()).windows.some(inBrowser),
            15_000,
            "The browser didn't close.",
          );
        };
        const stillRuns = async () =>
          must((await helper.ask({ do: "tray", press: "count" })) === 1, "The icon is gone.");
        try {
          const run = start([], browser);
          await until(() => run.endedAt !== undefined, 120_000, "The black window stayed open.");
          must(run.code === 0, `start-oculus.cmd ended with code ${String(run.code)}.`);
          await inFront("12-in-the-browser");
          await closeBrowser();
          await sleep(5_000);
          await stillRuns();
          const pressed = await helper.ask({ do: "tray", press: "open" });
          must(pressed === "done", `Clicking the icon: ${pressed}.`);
          await inFront("13-from-the-icon");
          await closeBrowser();
          const again = start([], browser);
          await until(() => again.endedAt !== undefined, 60_000, "The second start didn't end.");
          must(again.code === 0, `The second start ended with code ${String(again.code)}.`);
          await inFront("14-started-again");
          await stillRuns();
          const stopped = await helper.ask({ do: "tray", press: "stop" });
          if (stopped !== "done") await picture("15-menu-failed");
          must(stopped === "done", `Stopping from the icon: ${stopped}.`);
          const address = /running at (http:\S+)/.exec(run.output)?.[1] ?? "";
          must(address !== "", "The black window didn't say the address.");
          await until(
            () =>
              globalThis.fetch(address).then(
                () => false,
                () => true,
              ),
            30_000,
            "Oculus still answers after Stop Oculus.",
          );
          await until(
            async () => (await helper.ask({ do: "tray", press: "count" })) === 0,
            15_000,
            "The icon stayed after Stop Oculus.",
          );
        } finally {
          rule("HideFirstRunExperience", undefined);
          await endEdge();
          const log = join(env.APPDATA, "Oculus", "oculus.log");
          if (existsSync(log))
            console.log(`    oculus.log: ${readFileSync(log, "utf8").slice(-1500)}`);
        }
      },
    ],
  ];

  const failed = [];
  const notTried = [];
  try {
    console.log(`On the screen: ${JSON.stringify(await helper.ask({ do: "desk" }), undefined, 1)}`);
    for (const [name, step] of steps) {
      console.log(`\n--- ${name}`);
      const before = runs.length;
      try {
        await step();
        console.log("    PASS");
      } catch (error) {
        if (error instanceof NotTried) {
          notTried.push(name);
          console.log(`    NOT TRIED HERE: ${error.message}`);
          continue;
        }
        failed.push(name);
        const reason = error instanceof Failed ? error.message : (error.stack ?? String(error));
        console.log(`    FAIL: ${reason}`);
        for (const run of runs.slice(before)) {
          console.log(
            `    The black window's last lines:\n${run.output.split("\n").slice(-15).join("\n")}`,
          );
        }
        await picture(`failed-${String(failed.length)}`).catch(() => {});
        await helper
          .ask({ do: "desk" })
          .then((desk) => console.log(`    On the screen: ${JSON.stringify(desk, undefined, 1)}`))
          .catch(() => {});
        // The next step starts from nothing running.
        for (const run of runs) {
          if (run.endedAt === undefined) {
            spawnSync("taskkill", ["/F", "/T", "/PID", String(run.child.pid)], { stdio: "ignore" });
          }
        }
        await endEdge().catch(() => {});
      }
    }
  } finally {
    helper.end();
  }
  console.log(
    `\n${String(steps.length - failed.length - notTried.length)} of ${String(steps.length)} checks passed.${failed.length === 0 ? "" : ` Failed: ${failed.join("; ")}.`}${notTried.length === 0 ? "" : ` Not tried here: ${notTried.join("; ")}.`}`,
  );
  return failed.length === 0 ? 0 : 1;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
