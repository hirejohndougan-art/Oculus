/**
 * Runs a program the operator installed and named by its full path, by
 * D-113's rules (S-591, S-592): a separate program, never bundled; no shell;
 * a fixed argument list; an environment of `PATH`, `LC_ALL` and what the
 * caller adds, never the server's own settings; a time limit; a cap on what
 * it may print. It runs in a process group of its own, killed whole, since
 * some programs (LibreOffice) are a script that starts another. Loaded only
 * by the background job's passes.
 */
import { spawn } from "node:child_process";

export interface ToolLimits {
  readonly timeoutMs: number;
  /** Kills it when aborted. */
  readonly signal?: AbortSignal;
  /** The most it may print (default 2 MiB). */
  readonly maxOutput?: number;
}

export interface ToolInput {
  /** A file open for reading, given as its standard input. */
  readonly fd?: number;
  /** Where it runs (a private folder). */
  readonly cwd?: string;
  /** Settings of its own (a home folder made for it, say). */
  readonly env?: Readonly<Record<string, string>>;
  /** Exit codes besides 0 whose output counts (a validator that says "no" by its code). */
  readonly alsoOk?: readonly number[];
}

const MAX_OUTPUT = 2 * 1024 * 1024;

/** What the program printed; rejects when it fails, is killed or prints too much. */
export function runOperatorTool(
  command: string,
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  input: ToolInput,
  limits: ToolLimits,
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (limits.signal?.aborted === true) {
      reject(new Error("The job is closing."));
      return;
    }
    const group = process.platform !== "win32";
    const child = spawn(command, [...args], {
      stdio: [input.fd ?? "ignore", "pipe", "ignore"],
      ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
      env: { PATH: env.PATH ?? "/usr/local/bin:/usr/bin:/bin", LC_ALL: "C", ...input.env },
      shell: false,
      windowsHide: true,
      detached: group,
    });
    const kill = () => {
      try {
        if (group && child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        // It had already ended.
      }
    };
    const timer = setTimeout(kill, limits.timeoutMs);
    limits.signal?.addEventListener("abort", kill, { once: true });
    const max = limits.maxOutput ?? MAX_OUTPUT;
    const parts: Buffer[] = [];
    let size = 0;
    child.stdout?.on("data", (part: Buffer) => {
      size += part.length;
      if (size > max) kill();
      else parts.push(part);
    });
    const done = () => {
      clearTimeout(timer);
      limits.signal?.removeEventListener("abort", kill);
    };
    child.once("error", (error) => {
      done();
      reject(error);
    });
    child.once("close", (code) => {
      done();
      const ok = code === 0 || (code !== null && input.alsoOk?.includes(code) === true);
      if (ok && size <= max) resolve(Buffer.concat(parts).toString("utf8"));
      else reject(new Error("The program failed."));
    });
  });
}
