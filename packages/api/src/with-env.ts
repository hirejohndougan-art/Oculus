/**
 * Shared hosting's settings file (`~/oculus.env`, D-225): one rule, read the
 * same way by `deploy/siteground/index.php` (each web request) and by this
 * launcher (cron, and commands run by hand), so a value never means one
 * thing to the web and another to the background jobs. Nothing sources the
 * file with a shell any more: bash would split a value at a space and expand
 * `$`, `!` and backquotes.
 *
 * The rule, line by line:
 * - blank lines and lines starting with `#` (after leading spaces) are skipped;
 * - otherwise `NAME=value`: the name is what comes before the first `=`,
 *   trimmed, and must be letters, digits and `_`, not starting with a digit
 *   (other lines are skipped);
 * - the value is the rest, trimmed; if it then starts and ends with `'`,
 *   that one pair of quotes is removed and nothing else changes. No escapes,
 *   no `$` expansion, no comments after a value: `#`, `$`, `!`, `&`, `@` and
 *   spaces are kept as they are.
 * Values are written `NAME='value'` (the setup wizard design's format, PR #2), with no `'` or line
 * break inside, so the file still means the same if someone sources it.
 * A password inside `OCULUS_DATABASE_URL` is still a URL's: characters other
 * than `A-Za-z0-9-._~` are percent-encoded (`@` is `%40`, `#` is `%23`).
 *
 *   node packages/api/dist/with-env.js ~/oculus.env -- node packages/api/dist/cgi-cron.js
 *
 * `-` as the file reads the settings from standard input instead (T-126,
 * D-308: the owner's settings, which update.sh holds in memory and pipes in,
 * so they never reach a file); the command then gets no standard input.
 *
 * runs the command with the file's values added to (and over) the current
 * environment, and exits with its exit code. No value is ever printed.
 */
import { spawn } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** PHP's `trim()`: spaces, tabs, line breaks, NUL and vertical tabs only (not JavaScript's wider set). */
function phpTrim(text: string): string {
  const trimmed = (c: string | undefined): boolean =>
    c !== undefined && " \t\n\r\0\u000b".includes(c);
  let start = 0;
  let end = text.length;
  while (start < end && trimmed(text[start])) start++;
  while (end > start && trimmed(text[end - 1])) end--;
  return text.slice(start, end);
}

/** The settings in an env file's text, by the rule above. */
export function parseEnvFile(text: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = phpTrim(raw);
    if (line === "" || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const name = phpTrim(line.slice(0, eq));
    if (!NAME.test(name)) continue;
    let value = phpTrim(line.slice(eq + 1));
    if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1);
    }
    values[name] = value;
  }
  return values;
}

/**
 * The most one WebAssembly memory may take in the background jobs: 128 MB, in
 * 64 KB pages. As worker-memory.ts's, kept here too: this file runs alone.
 */
export const JOBS_WASM_PAGES = 2048;
const WASM_PAGES = /^--wasm-max-mem-pages=(\d+)$/;

/**
 * The JavaScript heap the background jobs may use, in MB (S-3810). Left
 * alone, Node sizes it by the whole machine's memory, so a run doing ordinary
 * work let its heap grow until it stood at SiteGround's limit of 1,977 MB of
 * address space, where the next small request ended every job ("Fatal
 * process out of memory: Zone"). Node takes about 1,040 MB before any work;
 * with this much more it collects its garbage instead of growing.
 */
export const JOBS_HEAP_MB = 768;
const HEAP_FLAG = /^--max[-_]old[-_]space[-_]size(?:=|$)/;

/**
 * The background jobs' command with a smaller `--wasm-max-mem-pages` than
 * the host's cron line asks for (S-1001, D-982). Node reserves the whole
 * amount for a small helper of its own in the main thread, and for each
 * thread's WebAssembly: at the 1 GB the line said, a run reading a page
 * passed SiteGround's limit and died. 128 MB reads a letter page at 600 dpi.
 * Changed here because the cron line is typed in the host's own panel. An
 * install that sets `OCULUS_OCR_MEMORY_MB` keeps that flag as it is. The
 * heap's limit (`JOBS_HEAP_MB`) is added unless the line or `NODE_OPTIONS`
 * says one.
 */
export function jobsCommand(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): readonly string[] {
  const script = args.findIndex((a) => !a.startsWith("-"));
  if (script < 0 || !/(?:^|[\\/])cgi-cron\.js$/.test(args[script] ?? "")) return args;
  const heapSaid = [...args.slice(0, script), ...(env.NODE_OPTIONS ?? "").split(/\s+/)].some((a) =>
    HEAP_FLAG.test(a),
  );
  const command = heapSaid ? args : [`--max-old-space-size=${String(JOBS_HEAP_MB)}`, ...args];
  if ((env.OCULUS_OCR_MEMORY_MB ?? "").trim() !== "") return command;
  return command.map((a, i) => {
    const pages = i < script + (heapSaid ? 0 : 1) ? WASM_PAGES.exec(a)?.[1] : undefined;
    return pages !== undefined && Number(pages) > JOBS_WASM_PAGES
      ? `--wasm-max-mem-pages=${String(JOBS_WASM_PAGES)}`
      : a;
  });
}

/** Runs `with-env <file> -- <command> [args…]`; resolves with the exit code. */
export async function runWithEnv(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  err: (line: string) => void,
): Promise<number> {
  const [file, dashes, command, ...rest] = args;
  if (file === undefined || dashes !== "--" || command === undefined) {
    err("Usage: with-env.js <settings file> -- <command> [arguments…]");
    return 2;
  }
  let text: string;
  try {
    text = readFileSync(file === "-" ? 0 : file, "utf8");
  } catch {
    err(`with-env: can't read the settings file ${file}.`);
    return 2;
  }
  const merged: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined) merged[name] = value;
  }
  Object.assign(merged, parseEnvFile(text));
  return new Promise((resolve) => {
    const child = spawn(command, jobsCommand(rest, merged), {
      env: merged,
      stdio: file === "-" ? ["ignore", "inherit", "inherit"] : "inherit",
    });
    child.on("error", () => {
      err(`with-env: couldn't start ${command}.`);
      resolve(127);
    });
    child.on("exit", (code, signal) => {
      resolve(code ?? (signal === null ? 1 : 128));
    });
  });
}

/**
 * Run as the command (`node with-env.js …`), not imported. Under `node -e`
 * or `-p` (update.sh reads one setting with `parseEnvFile` that way), the
 * first argument after the code is not the script being run, even when it is
 * this file's path: before S-329 that printed a stray "Usage: with-env.js …"
 * line before each update's backup.
 */
export function runAsCommand(
  argv: readonly string[],
  execArgv: readonly string[],
  moduleUrl: string,
): boolean {
  const evaluating = execArgv.some(
    (flag) => /^(?:-e|--eval|-p|--print)(?:=|$)/.test(flag) || /^-[a-z]*[ep]$/i.test(flag),
  );
  const script = argv[1];
  if (evaluating || script === undefined) return false;
  try {
    return moduleUrl === pathToFileURL(realpathSync(script)).href;
  } catch {
    return false;
  }
}

if (runAsCommand(process.argv, process.execArgv, import.meta.url)) {
  process.exitCode = await runWithEnv(process.argv.slice(2), process.env, (line) => {
    console.error(line);
  });
}
