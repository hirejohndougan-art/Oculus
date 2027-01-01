/**
 * The desktop version's icon beside Windows's clock (S-3790, D-1511):
 * `scripts/oculus-tray.ps1`, run by the PowerShell every Windows has, so
 * nothing is added to install (D-088 keeps Electron out). The icon opens
 * Oculus in the person's own browser itself: Windows lets only the program
 * that was just clicked bring a window to the front.
 */
import { spawn as nodeSpawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

export interface Tray {
  /** `stop`: the person chose "Stop Oculus"; `lost`: the icon went by itself. */
  readonly ended: Promise<"stop" | "lost">;
  close(): void;
}

export type StartTray = (input: {
  /** Oculus's own address, `http://127.0.0.1:<port>/`. */
  readonly address: string;
  /** Opens the browser as soon as the icon is there. */
  readonly open: boolean;
}) => Promise<Tray | undefined>;

/**
 * Opens Oculus, already running, in the person's browser and brings it to
 * the front: on Windows with the icon's script, which shows no second icon.
 * The program that calls this stays until that is done: Windows ends its
 * helpers with it, and PowerShell doesn't run detached, with no console.
 */
export function openInFront(
  address: string,
  otherwise: (address: string) => void,
  platform: NodeJS.Platform = process.platform,
  spawn: (command: string, args: readonly string[]) => ChildProcess = (command, args) =>
    nodeSpawn(command, args, { stdio: "ignore", windowsHide: true }),
): void {
  if (platform !== "win32") {
    otherwise(address);
    return;
  }
  let done = false;
  const ended = (code?: unknown): void => {
    if (done) return;
    done = true;
    if (code !== 0) otherwise(address);
  };
  try {
    const child = spawn("powershell.exe", [...trayArgs(address, false, process.pid), "-OnlyOpen"]);
    child.once("error", () => {
      ended();
    });
    child.once("exit", ended);
  } catch {
    ended();
  }
}

/** PowerShell's first start of the day can take a while. */
const READY_WITHIN_MS = 45_000;

/** The PowerShell command's words. */
export function trayArgs(address: string, open: boolean, launcher: number): string[] {
  return [
    "-NoProfile",
    "-NonInteractive",
    "-STA",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    join(ROOT, "scripts", "oculus-tray.ps1"),
    "-Address",
    address,
    "-Icon",
    join(ROOT, "design", "icon", "favicon.ico"),
    "-Launcher",
    String(launcher),
    ...(open ? ["-OpenNow"] : []),
  ];
}

/** Starts the icon; `undefined` when it can't be shown (PowerShell missing or not allowed). */
export function startTrayWith(
  spawn: (command: string, args: readonly string[]) => ChildProcess = (command, args) =>
    nodeSpawn(command, args, { stdio: ["ignore", "pipe", "ignore"], windowsHide: true }),
  readyWithinMs = READY_WITHIN_MS,
): StartTray {
  return ({ address, open }) =>
    new Promise((resolve) => {
      let child: ChildProcess;
      try {
        child = spawn("powershell.exe", trayArgs(address, open, process.pid));
      } catch {
        resolve(undefined);
        return;
      }
      let stopped = false;
      let end: (how: "stop" | "lost") => void = () => undefined;
      const ended = new Promise<"stop" | "lost">((done) => {
        end = done;
      });
      const tooLong = setTimeout(() => {
        child.kill();
        resolve(undefined);
      }, readyWithinMs);
      const gone = (): void => {
        clearTimeout(tooLong);
        end(stopped ? "stop" : "lost");
        // Nothing when it was ready already.
        resolve(undefined);
      };
      child.once("error", gone);
      child.once("exit", gone);
      if (child.stdout === null) return;
      createInterface({ input: child.stdout }).on("line", (line) => {
        if (line.trim() === "stop") {
          stopped = true;
          end("stop");
        }
        if (line.trim() !== "ready") return;
        clearTimeout(tooLong);
        resolve({
          ended,
          close: () => {
            child.kill();
          },
        });
      });
    });
}
