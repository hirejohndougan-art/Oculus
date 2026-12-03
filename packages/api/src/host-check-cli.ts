/**
 * `npm run host:check` (T-111a, D-234): the host check's report, printed.
 * Reads the same settings the server does (on shared hosting run it through
 * with-env.js so it reads `~/oculus.env` by the same rule):
 *
 *   node packages/api/dist/with-env.js ~/oculus.env -- node packages/api/dist/host-check-cli.js
 *
 * It tries a port itself (`--one-request` says Oculus runs in one-request
 * mode, so the port isn't tried). Prints no setting's value. Exit code 0
 * when nothing stops Oculus here, 1 when something does, 2 on bad usage.
 */
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { openDatabase, type Database } from "@oculus/db";
import { DEFAULT_ADMIN_DIR } from "./admin-server.js";
import { hostReportLines, runHostCheck, type HostCheckDeps } from "./host-check.js";

export interface HostCheckCliIo {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

export async function runHostCheckCli(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  io: HostCheckCliIo,
  options: { readonly adminDir?: string; readonly deps?: Partial<HostCheckDeps> } = {},
): Promise<number> {
  const unknown = args.filter((a) => a !== "--one-request");
  if (unknown.length > 0) {
    io.err("Usage: host-check-cli.js [--one-request]");
    return 2;
  }
  const url = (env.OCULUS_DATABASE_URL ?? "").trim();
  let db: Database | undefined;
  let dbProblem: string | undefined;
  if (url === "") dbProblem = "OCULUS_DATABASE_URL is not set.";
  else {
    try {
      db = openDatabase(url, { applicationName: "oculus-host-check", max: 1 });
    } catch {
      // The parser's message can quote the URL, which may hold a password.
      dbProblem = "OCULUS_DATABASE_URL is not a usable postgresql:// URL (its value is not shown).";
    }
  }
  try {
    const probes = await runHostCheck({
      env,
      ...(db === undefined ? {} : { db }),
      ...(dbProblem === undefined ? {} : { dbProblem }),
      mode: args.includes("--one-request") ? "one-request" : "unknown",
      adminDir: options.adminDir ?? DEFAULT_ADMIN_DIR,
      ...(options.deps === undefined ? {} : { deps: options.deps }),
    });
    for (const line of hostReportLines(probes)) io.out(line);
    return probes.some((p) => p.status === "stop") ? 1 : 0;
  } finally {
    await db?.close();
  }
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  process.exitCode = await runHostCheckCli(process.argv.slice(2), process.env, {
    out: (line) => {
      console.log(line);
    },
    err: (line) => {
      console.error(line);
    },
  });
}
