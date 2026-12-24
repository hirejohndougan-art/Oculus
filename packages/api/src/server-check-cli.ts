/**
 * `npm run server:check` (S-176, T-051): one read-only look at what is left
 * to set up on a shared host, in plain words (docs/SERVER-CHECK.md):
 *
 *   node ~/oculus-app/packages/api/dist/server-check-cli.js
 *
 * It reads `~/oculus.env` itself, since a setting joined onto another line
 * can only be seen in the file. `--settings <file>` names another file;
 * `--days <n>` is how far back a crash counts as new (7).
 *
 * Exit codes: 0 everything is fine, 1 something needs a look, 2 it couldn't
 * run (bad usage, or no settings file).
 */
import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { runServerCheck, serverCheckLines, type ServerCheckInput } from "./server-check.js";

export interface ServerCheckIo {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

const USAGE = "Usage: server-check-cli.js [--settings <file>] [--days <1 to 365>]";

export async function runServerCheckCli(
  args: readonly string[],
  home: string,
  io: ServerCheckIo,
  options: Partial<Pick<ServerCheckInput, "now" | "open" | "findTools" | "deps">> = {},
): Promise<number> {
  let file: string | undefined;
  let days = 7;
  for (let i = 0; i < args.length; i += 2) {
    const value = args[i + 1];
    if (args[i] === "--settings" && value !== undefined) file = value;
    else if (args[i] === "--days" && /^[1-9]\d{0,2}$/.test(value ?? "") && Number(value) <= 365) {
      days = Number(value);
    } else {
      io.err(USAGE);
      return 2;
    }
  }
  const settingsPath = file ?? "~/oculus.env";
  let settingsText: string;
  try {
    settingsText = readFileSync(file ?? join(home, "oculus.env"), "utf8");
  } catch {
    io.err(
      `Can't read the settings file ${settingsPath}. Run this on the server, signed in as the account Oculus runs in.`,
    );
    return 2;
  }
  let restoreText: string | undefined;
  try {
    restoreText = readFileSync(join(home, "oculus-restore.env"), "utf8");
  } catch {
    // Most installs have no spare database.
  }
  const findings = await runServerCheck({
    home,
    settingsText,
    settingsPath,
    days,
    ...(restoreText === undefined ? {} : { restoreText }),
    ...options,
  });
  for (const line of serverCheckLines(findings)) io.out(line);
  return findings.every((f) => f.status === "ok") ? 0 : 1;
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  process.exitCode = await runServerCheckCli(process.argv.slice(2), homedir(), {
    out: (line) => {
      console.log(line);
    },
    err: (line) => {
      console.error(line);
    },
  });
}
