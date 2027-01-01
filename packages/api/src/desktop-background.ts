/**
 * Running the desktop version with no window of its own (S-3790, D-1511):
 * `desktop-cli.js --background`, as start-oculus.cmd runs it on Windows.
 *
 * Three processes, because Windows ends a program's helpers with it, and a
 * program with no console makes every helper open one. The first is the
 * person's black window: it starts the second, waits until Oculus runs and
 * goes, closing the window. The second only holds the third, which is
 * Oculus with a console nobody sees, which its helpers share.
 *
 * What Oculus prints goes to `oculus.log` in the settings folder, secrets
 * already taken out, made new at each start; if it can't start, the black
 * window shows that and its exit code comes through.
 */
import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const LOG_FILE = "oculus.log";
/** Said by Oculus once it answers, and passed along. */
export const RUNNING = "oculus-running";

const message = (value: unknown): value is { readonly [RUNNING]: string } =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Record<string, unknown>)[RUNNING] === "string";

/** The first process: starts the rest, and ends once Oculus runs (0) or couldn't start (its code). */
export function startInBackground(input: {
  /** desktop-cli.js. */
  readonly program: string;
  readonly folder: string;
  readonly env: NodeJS.ProcessEnv;
  readonly out: (line: string) => void;
}): Promise<number> {
  const file = join(input.folder, LOG_FILE);
  const log = openSync(file, "w", 0o600);
  const shown = (): void => {
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      if (line !== "") input.out(line);
    }
  };
  return new Promise((resolve, reject) => {
    const holder = spawn(process.execPath, [input.program, "--hold"], {
      detached: true,
      windowsHide: true,
      env: input.env,
      stdio: ["ignore", log, log, "ipc"],
    });
    closeSync(log);
    holder.once("error", reject);
    holder.on("message", (value) => {
      if (!message(value)) return;
      input.out(`Oculus is running at ${value[RUNNING]}`);
      input.out("It stays on beside the clock: click its icon to open it, right-click to stop it.");
      holder.removeAllListeners("exit");
      holder.disconnect();
      holder.unref();
      resolve(0);
    });
    holder.once("exit", (code) => {
      shown();
      resolve(code ?? 1);
    });
  });
}

/** The second process: holds Oculus, and ends with it. */
export function holdOculus(program: string, env: NodeJS.ProcessEnv): Promise<number> {
  return new Promise((resolve) => {
    const oculus = spawn(process.execPath, [program, "--tray"], {
      windowsHide: true,
      env,
      stdio: ["ignore", "inherit", "inherit", "ipc"],
    });
    oculus.on("message", (value) => {
      // The first process may have gone already.
      if (message(value) && process.connected) process.send?.(value, () => undefined);
    });
    oculus.once("error", () => {
      resolve(1);
    });
    oculus.once("exit", (code) => {
      resolve(code ?? 1);
    });
  });
}
