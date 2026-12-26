/**
 * What `npm run server:check` looks at (S-176, T-051): the parts of a
 * shared host's set-up that only the real server can show, each with what to
 * do in plain words. It changes nothing: files are only opened for reading,
 * the database's transactions are read only, and the always-running app is
 * asked for its health. It never shows a setting's value, a line of a file, a
 * database's or user's name, or an address.
 */
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import {
  contentsOf,
  findToolsFor,
  openDatabase,
  restoreRoleProblems,
  restoresInto,
  sql,
  type Queryable,
} from "@oculus/db";
import {
  ago,
  ALWAYS_ON_SETUP,
  alwaysOnProbe,
  defaultHostCheckDeps,
  MIN_POSTGRES_MAJOR,
  type HostCheckDeps,
} from "./host-check.js";
import { OAI_ADMIN_EMAIL_ENV, oaiAdminEmail } from "./oai-pmh.js";
import { PUBLIC_DATABASE_URL_ENV } from "./public-sites.js";
import { backupConnectionFromEnv } from "./scheduled-backups.js";
import { parseEnvFile } from "./with-env.js";

type Env = Readonly<Record<string, string | undefined>>;

export interface ServerFinding {
  readonly label: string;
  /** `ok`: nothing to do. `do`: `steps` says what. `unknown`: it couldn't be checked, and why. */
  readonly status: "ok" | "do" | "unknown";
  readonly detail: string;
  /** What to do, in order; a line starting with four spaces is one to copy and paste. */
  readonly steps?: readonly string[];
}

export interface ServerCheckInput {
  /** The account's home folder. */
  readonly home: string;
  /** The settings file's text, and its path as the person would type it. */
  readonly settingsText: string;
  readonly settingsPath: string;
  /** Settings for a spare database to restore into (`~/oculus-restore.env`), if there is one. */
  readonly restoreText?: string;
  /** Crashes newer than this many days count as new. */
  readonly days: number;
  readonly now?: () => number;
  readonly open?: (url: string) => ReturnType<typeof openDatabase>;
  readonly findTools?: typeof findToolsFor;
  readonly deps?: Pick<HostCheckDeps, "alwaysOnHealth" | "ownVersion">;
}

const DATABASE_URL = "OCULUS_DATABASE_URL";
const QUICK = { max: 1, connectionTimeoutMillis: 10_000, queryTimeoutMillis: 20_000 } as const;

const openToRead = (url: string) =>
  openDatabase(url, { applicationName: "oculus-server-check", ...QUICK });

/** Runs `work` in a read-only transaction on `url`, so even a mistake here couldn't write. */
async function reading<T>(
  url: string,
  open: NonNullable<ServerCheckInput["open"]>,
  work: (db: Queryable) => Promise<T>,
): Promise<T> {
  const db = open(url);
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`SET TRANSACTION READ ONLY`);
      return work(tx);
    });
  } finally {
    await db.close();
  }
}

/** A failure's code and nothing else: a message can hold an address or a name. */
function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^[A-Z0-9_]{2,40}$/.test(code) ? code : "no code";
}

// ------------------------------------------------------------ PostgreSQL

interface ServerVersion {
  readonly major: number;
  readonly text: string;
}

function versionOf(num: string): ServerVersion {
  const n = Number(num);
  const major = Math.floor(n / 10_000);
  return { major, text: `${String(major)}.${String(n % 10_000)}` };
}

function postgresFinding(server: ServerVersion): ServerFinding {
  const label = "PostgreSQL's version";
  return server.major >= MIN_POSTGRES_MAJOR
    ? {
        label,
        status: "ok",
        detail: `PostgreSQL ${server.text}. Oculus needs ${String(MIN_POSTGRES_MAJOR)} or newer.`,
      }
    : {
        label,
        status: "do",
        detail: `PostgreSQL ${server.text} is too old: Oculus needs ${String(MIN_POSTGRES_MAJOR)} or newer.`,
        steps: [
          `Ask the host's support: "Please move my PostgreSQL databases to version ${String(MIN_POSTGRES_MAJOR)} or newer."`,
        ],
      };
}

// ------------------------------------------------------- the restore user

const RESTORE_ELSEWHERE =
  "Until then, a backup can still be restored on another computer with PostgreSQL (docs/guide/admin/backups-and-restoring.md).";

/** A reason from `restoreRoleProblems` without the names in it. */
function plainReason(reason: string): string {
  const has = / has (CREATEROLE|CREATEDB|REPLICATION|BYPASSRLS)$/.exec(reason)?.[1];
  if (has !== undefined) return `has ${has}`;
  if (reason.endsWith(" is a superuser")) return "is a superuser";
  if (reason.includes(" is a member of ")) return "is a member of another role";
  const on = / has privileges granted on ([a-z -]+) \(\d+\)$/.exec(reason)?.[1];
  return on === undefined ? "acts as another role" : `has rights on ${on}`;
}

const OTHER_DATABASES = "has rights on other databases";

/**
 * Whether a backup could be put back on this host. Judged on the spare
 * database's user when `~/oculus-restore.env` names one, else on the user
 * the host made for Oculus: the host makes every user the same way.
 */
async function restoreFinding(
  input: ServerCheckInput,
  settings: Env,
  open: NonNullable<ServerCheckInput["open"]>,
): Promise<ServerFinding> {
  const label = "Putting a backup back (the restore user)";
  const spare =
    input.restoreText === undefined ? undefined : parseEnvFile(input.restoreText)[DATABASE_URL];
  if (input.restoreText !== undefined && (spare ?? "").trim() === "") {
    return {
      label,
      status: "do",
      detail: `~/oculus-restore.env is there, but has no ${DATABASE_URL}.`,
      steps: [`Add that line for the spare database, as in the guide, or delete the file.`],
    };
  }
  const owner = spare ?? backupConnectionFromEnv(settings);
  const url = owner ?? settings[DATABASE_URL] ?? "";
  let found: { problems: string[]; create: boolean; schema: boolean; filled: number };
  try {
    found = await reading(url, open, async (db) => {
      const problems = await restoreRoleProblems(db);
      const [row] = await db.rows<{ create: boolean; schema: boolean }>(sql`
        SELECT pg_catalog.has_database_privilege(pg_catalog.current_database(), 'CREATE') AS "create",
               COALESCE((SELECT n.nspowner = 'pg_database_owner'::pg_catalog.regrole
                         FROM pg_catalog.pg_namespace n WHERE n.nspname = 'public'), false) AS "schema"`);
      const contents = await contentsOf(db);
      const filled = Object.entries(contents)
        .filter(([kind]) => kind !== "public_schema_changes")
        .reduce((all, [, n]) => all + n, 0);
      // An empty database must be just as PostgreSQL makes one; in the one in
      // use, Oculus's own grants on `public` are expected.
      const schema =
        row?.schema === true &&
        (spare === undefined || contents.public_schema_changes === undefined);
      // The everyday user is meant to have no such right (D-067): it says nothing of the host.
      const create = row?.create === true || owner === undefined;
      return { problems, create, schema, filled };
    });
  } catch (error) {
    return {
      label,
      status: "unknown",
      detail: `The ${spare === undefined ? "database" : "spare database"} didn't answer (${codeOf(error)}), so this couldn't be checked.`,
      ...(spare === undefined
        ? {}
        : { steps: ["Check the user, password and database name in ~/oculus-restore.env."] }),
    };
  }
  const about = spare === undefined ? "The users this host makes" : "The spare database's user";
  // A new user has no rights on other databases yet; the one in use may.
  const reasons = [...new Set(found.problems.map(plainReason))].filter(
    (r) => spare !== undefined || r !== OTHER_DATABASES,
  );
  if (reasons.length > 0) {
    const [only] = reasons;
    return {
      label,
      status: "do",
      detail: `${about} ${spare === undefined ? "have" : "has"} more power than a restore accepts (it ${reasons.join(", ")}), so \`npm run restore\` would refuse. ${RESTORE_ELSEWHERE}`,
      steps: [
        reasons.length === 1 && only === OTHER_DATABASES
          ? "In the host's PostgreSQL screen make a user for the spare database alone, and name it in ~/oculus-restore.env instead."
          : `Ask the host's support: "Can I have a PostgreSQL user that is a member of no other role and has no special attributes, owning one empty database?"`,
      ],
    };
  }
  if (!found.create || !found.schema) {
    return {
      label,
      status: "do",
      detail: `${about} ${spare === undefined ? "are plain ones, as a restore needs, but the host keeps" : "is a plain one, as a restore needs, but the host keeps"} ${found.schema ? "the right to create things in the database" : "the database's `public` part"} for itself, so \`npm run restore\` would refuse this host's databases. ${RESTORE_ELSEWHERE}`,
      steps: [
        `Ask the host's support: "Can my PostgreSQL user own its database and its public schema?" If they say no, plan to restore on another computer; nothing else needs doing here.`,
      ],
    };
  }
  if (spare !== undefined && found.filled > 0) {
    return {
      label,
      status: "do",
      detail: "The spare database isn't empty, and a restore never writes over anything.",
      steps: [
        "Make a new, empty database in the host's PostgreSQL screen, and name it in ~/oculus-restore.env instead.",
      ],
    };
  }
  return {
    label,
    status: "ok",
    detail:
      spare === undefined
        ? "The users this host makes are plain ones and own what a restore needs, so a backup can be put back into a new, empty database here."
        : "The spare database is empty and its user has what a restore needs.",
  };
}

// ------------------------------------------------- pg_dump and pg_restore

/**
 * Whether cron's jobs find tools new enough. Cron starts with almost no
 * settings, so the search is made with only what a cron line gives with-env.js:
 * a bare PATH and the settings file. The proof is a backup cron has made.
 */
async function toolsFinding(
  input: ServerCheckInput,
  settings: Env,
  server: ServerVersion | undefined,
  lastBackup: { readonly okSeconds: number | null; readonly outcome: string | null } | undefined,
): Promise<ServerFinding> {
  const label = "Backups from cron (pg_dump and pg_restore)";
  const cron = { PATH: "/usr/bin:/bin", HOME: input.home, ...settings };
  const find = input.findTools ?? findToolsFor;
  const need = server?.major ?? MIN_POSTGRES_MAJOR;
  const versions: number[] = [];
  for (const tool of ["pg_dump", "pg_restore"]) {
    try {
      versions.push((await find(cron, [tool], need)).major);
    } catch {
      return {
        label,
        status: "do",
        detail: `${tool} wasn't found with the settings cron has, so Oculus can't make its own backups here.`,
        steps: [
          `Ask the host's support: "In which folder are pg_dump and pg_restore for PostgreSQL ${String(need)}, and can cron jobs run them?"`,
          `Then add their folder to ${input.settingsPath} (put the answer in place of /THE/FOLDER):`,
          `    printf '\\n%s\\n' "PG_BIN='/THE/FOLDER'" >> ${input.settingsPath}`,
        ],
      };
    }
  }
  const oldest = Math.min(...versions);
  if (server !== undefined && oldest < server.major) {
    return {
      label,
      status: "do",
      detail: `The newest tools found are version ${String(oldest)}, older than the database (${server.text}), so they can't back it up.`,
      steps: [
        `Ask the host's support: "In which folder are pg_dump and pg_restore version ${String(server.major)} or newer?"`,
        `Then add their folder to ${input.settingsPath} (put the answer in place of /THE/FOLDER):`,
        `    printf '\\n%s\\n' "PG_BIN='/THE/FOLDER'" >> ${input.settingsPath}`,
      ],
    };
  }
  if (server !== undefined && versions.some((v) => !restoresInto(v, server.major))) {
    const v = String(server.major);
    return {
      label,
      status: "do",
      detail: `The tools found (pg_dump ${String(versions[0])}, pg_restore ${String(versions[1])}) are too new for the database (${server.text}): their backups can't be restored into a database like this one.`,
      steps: [
        `Ask the host's support: "In which folder are pg_dump and pg_restore version ${v}, and can cron jobs run them? If they aren't installed, please install the PostgreSQL ${v} client tools."`,
        `Then add their folder to ${input.settingsPath} (put the answer in place of /THE/FOLDER):`,
        `    printf '\\n%s\\n' "PG_BIN='/THE/FOLDER'" >> ${input.settingsPath}`,
      ],
    };
  }
  const tools = `pg_dump ${String(versions[0])} and pg_restore ${String(versions[1])} are found with the settings cron has`;
  if (backupConnectionFromEnv(settings) === undefined) {
    return {
      label,
      status: "do",
      detail: `${tools}, but no database account is set for backups, so none run.`,
      steps: [
        `Set OCULUS_BACKUP_DATABASE_URL in ${input.settingsPath}: docs/guide/admin/settings.md, "Scheduled backups", says how and what the risk is. Or leave backups to the host and skip this.`,
      ],
    };
  }
  if (lastBackup === undefined || lastBackup.okSeconds === null) {
    return {
      label,
      status: "do",
      detail: `${tools}, but cron hasn't finished a backup yet, so it isn't proven.`,
      steps: [
        'In Oculus, open System settings, then Backups, press "Back up now", wait ten minutes and run this check again.',
      ],
    };
  }
  const when = ago(lastBackup.okSeconds);
  return lastBackup.outcome === "failed" || lastBackup.outcome === "interrupted"
    ? {
        label,
        status: "do",
        detail: `${tools}, and cron made a backup ${when} ago, but the newest one didn't finish.`,
        steps: ["In Oculus, open System settings, then Backups: it says why and what to do."],
      }
    : { label, status: "ok", detail: `${tools}, and cron finished a backup ${when} ago.` };
}

async function readLastBackup(
  db: Queryable,
): Promise<{ readonly okSeconds: number | null; readonly outcome: string | null }> {
  const [row] = await db.rows<{ okSeconds: number | null; outcome: string | null }>(sql`
    SELECT (SELECT pg_catalog.floor(EXTRACT(EPOCH FROM now() - finished_at))::pg_catalog.int4
            FROM public.backup_runs WHERE outcome = 'ok'
            ORDER BY finished_at DESC LIMIT 1) AS "okSeconds",
           (SELECT outcome FROM public.backup_runs WHERE finished_at IS NOT NULL
            ORDER BY finished_at DESC LIMIT 1) AS outcome`);
  return row ?? { okSeconds: null, outcome: null };
}

// ----------------------------------------------- the OAI-PMH contact line

export type SettingLine =
  | { readonly kind: "missing" }
  | { readonly kind: "own-line"; readonly times: number }
  /** Joined onto the end of another line; `after` names the setting it is stuck to. */
  | { readonly kind: "joined"; readonly after?: string };

/** Where a setting is in the settings file's text, by with-env.ts's rule. */
export function findSettingLine(text: string, name: string): SettingLine {
  let times = 0;
  let joined: SettingLine | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (new RegExp(`^${name}\\s*=`).test(line)) {
      times++;
      continue;
    }
    // The example file's own line, still commented out.
    if (new RegExp(`^#+\\s*${name}\\s*=`).test(line) || !line.includes(`${name}=`)) continue;
    const after = /^([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)?.[1];
    joined = { kind: "joined", ...(after === undefined ? {} : { after }) };
  }
  return joined ?? (times > 0 ? { kind: "own-line", times } : { kind: "missing" });
}

/** The command that puts a joined setting on a line of its own, keeping a copy of the file first. */
export function splitLineCommand(path: string, name: string): string {
  return `cp -p ${path} ${path}.before-split && sed -i 's/\\([^[:space:]#]\\)[[:space:]]*${name}=/\\1\\n${name}=/' ${path}`;
}

/** The command that adds a setting on a line of its own, whatever the file ends with. */
export function addLineCommand(path: string, name: string, value: string): string {
  return `printf '\\n%s\\n' "${name}='${value}'" >> ${path}`;
}

function oaiFinding(input: ServerCheckInput, settings: Env): ServerFinding {
  const label = "Sharing records with other catalogs (OAI-PMH)";
  const path = input.settingsPath;
  const name = OAI_ADMIN_EMAIL_ENV;
  const restart =
    "If the always-running app is on, restart it in Site Tools > Devs > Node.js. Then run this check again.";
  const at = findSettingLine(input.settingsText, name);
  if (at.kind === "missing") {
    return {
      label,
      status: "do",
      detail: `${name} isn't in ${path}, so sharing is off.`,
      steps: [
        "Add it, with your public contact address in place of info@example.org:",
        `    ${addLineCommand(path, name, "info@example.org")}`,
        restart,
      ],
    };
  }
  if (at.kind === "joined") {
    return {
      label,
      status: "do",
      detail: `${name} is stuck to the end of another line${at.after === undefined ? "" : ` (${at.after}'s, which is spoiled by it too)`}, so Oculus doesn't see it.`,
      steps: [
        "Put it on a line of its own (this keeps a copy of the file beside it, ending in .before-split):",
        `    ${splitLineCommand(path, name)}`,
        restart,
        `When all is well, delete the copy, since it holds passwords:`,
        `    rm ${path}.before-split`,
      ],
    };
  }
  let good = false;
  try {
    good = oaiAdminEmail(settings[name]) !== undefined;
  } catch {
    // Not one plain address: said below, without showing it.
  }
  if (!good) {
    return {
      label,
      status: "do",
      detail: `${name} is on a line of its own, but isn't one plain email address, and Oculus won't start its public pages with it.`,
      steps: [
        `Open the file (nano ${path}), make the line ${name}='info@example.org' with your address, then press Ctrl+O, Enter, Ctrl+X.`,
        restart,
      ],
    };
  }
  if ((settings[PUBLIC_DATABASE_URL_ENV] ?? "").trim() === "") {
    return {
      label,
      status: "do",
      detail: `${name} is right, but ${PUBLIC_DATABASE_URL_ENV} isn't set, so there are no public pages to share from.`,
      steps: ['Follow "Public sites at a path" in deploy/siteground/README.md.'],
    };
  }
  return {
    label,
    status: "ok",
    detail: `${name} is on a line of its own and is a usable address${at.times > 1 ? " (it is there more than once; the last one counts)" : ""}. To see it work, open your public site's address with /oai?verb=Identify after it.`,
  };
}

// ------------------------------------------------------- crashes in the log

export type CrashKind = "memory-code" | "memory-wasm" | "memory" | "processes" | "other" | "silent";

const CRASH_WORDS: Record<CrashKind, string> = {
  "memory-code": "no room for the program's code (CodeRange)",
  "memory-wasm": "no room for picture or password work (WebAssembly memory)",
  memory: "out of memory",
  processes: "too many processes or threads at once",
  other: "another crash of the program",
  silent: "stopped by the host with no reason given",
};

/** The kind of crash a log line reports, if any; each crash writes one such line. */
export function crashKindOf(line: string): CrashKind | undefined {
  // Oculus's own lines, which can quote anything.
  if (line.startsWith("{")) return undefined;
  if (/\bCodeRange\b/.test(line)) return "memory-code";
  if (/WebAssembly\b.*(?:memory|allocat)/i.test(line)) return "memory-wasm";
  if (/^FATAL ERROR:|JavaScript heap out of memory|^# Fatal process out of memory/i.test(line)) {
    return "memory";
  }
  if (/\bnewosproc\b|Resource temporarily unavailable|uv_thread_create/.test(line)) {
    return "processes";
  }
  if (
    /^# (?:Check failed|Fatal JavaScript|unreachable code)|Segmentation fault|^terminate called/.test(
      line,
    )
  ) {
    return "other";
  }
  return undefined;
}

export interface Crash {
  readonly kind: CrashKind;
  /** When, or the first time in the log after it (Node's own lines carry none). */
  readonly at?: number;
}

const FRONT_LINE =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00) index\.php: (?:Oculus|the bundle) gave no answer/;

/**
 * The crashes in the log's lines. Node writes why it died without a time;
 * index.php then writes a line with one, so a crash takes the time of the next
 * such line. An index.php line with no reason before it is a silent stop.
 */
export async function crashesIn(lines: AsyncIterable<string> | Iterable<string>): Promise<Crash[]> {
  const crashes: Crash[] = [];
  let waiting: CrashKind[] = [];
  for await (const line of lines) {
    const kind = crashKindOf(line);
    if (kind !== undefined) {
      waiting.push(kind);
      continue;
    }
    const time = FRONT_LINE.exec(line)?.[1];
    if (time === undefined) continue;
    const at = Date.parse(time);
    for (const k of waiting.length === 0 ? (["silent"] as const) : waiting) {
      crashes.push({ kind: k, at });
    }
    waiting = [];
  }
  return [...crashes, ...waiting.map((kind) => ({ kind }))];
}

const LOG = "oculus-cgi.log";

async function crashFinding(input: ServerCheckInput, now: number): Promise<ServerFinding> {
  const label = `New crashes (~/${LOG})`;
  const file = join(input.home, LOG);
  let changed: number;
  try {
    changed = (await stat(file)).mtimeMs;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? { label, status: "ok", detail: "There is no log, so nothing has gone wrong yet." }
      : { label, status: "unknown", detail: `The log can't be read (${codeOf(error)}).` };
  }
  let crashes: Crash[];
  try {
    crashes = await crashesIn(
      createInterface({ input: createReadStream(file, "utf8"), crlfDelay: Infinity }),
    );
  } catch (error) {
    return { label, status: "unknown", detail: `The log can't be read (${codeOf(error)}).` };
  }
  // One with no time after it is no newer than the log's last change.
  const since = now - input.days * 86_400_000;
  const fresh = crashes.filter((c) => (c.at ?? changed) >= since);
  const span = `the last ${String(input.days)} day${input.days === 1 ? "" : "s"}`;
  const older = crashes.length - fresh.length;
  const olderSaid = older === 0 ? "" : ` (${String(older)} older one${older === 1 ? "" : "s"})`;
  if (fresh.length === 0) {
    return { label, status: "ok", detail: `No crashes in ${span}${olderSaid}.` };
  }
  const counts = new Map<CrashKind, number>();
  for (const c of fresh) counts.set(c.kind, (counts.get(c.kind) ?? 0) + 1);
  const newest = Math.max(...fresh.map((c) => c.at ?? changed));
  return {
    label,
    status: "do",
    detail: `${String(fresh.length)} in ${span}${olderSaid}, the newest ${ago((now - newest) / 1000)} ago: ${[
      ...counts,
    ]
      .sort((a, b) => b[1] - a[1])
      .map(([kind, n]) => `${String(n)} × ${CRASH_WORDS[kind]}`)
      .join("; ")}.`,
    steps: [
      "Copy the line above to Claude; it needs no passwords or files.",
      "To start counting afresh once that is looked at, empty the log:",
      `    : > ~/${LOG}`,
    ],
  };
}

// ------------------------------------------------- the always-running app

async function alwaysOnFinding(
  input: ServerCheckInput,
  settings: Env,
  now: number,
): Promise<ServerFinding> {
  const label = "The always-running app";
  const probe = await alwaysOnProbe(
    { env: settings, mode: "one-request" },
    input.deps ?? defaultHostCheckDeps,
  );
  if (probe === undefined) return { label, status: "unknown", detail: "It couldn't be checked." };
  if (probe.status === "ok") {
    // index.php leaves this note when the app didn't take a request.
    let skipped: number | undefined;
    try {
      skipped = (now - (await stat(join(input.home, ".oculus-always-on-down"))).mtimeMs) / 1000;
    } catch {
      // No note: every request was taken.
    }
    return {
      label,
      status: "ok",
      detail: `${probe.detail}${skipped === undefined ? "" : ` It last missed a request ${ago(skipped)} ago.`}`,
    };
  }
  return {
    label,
    status: "do",
    detail: probe.detail,
    steps:
      probe.fix === ALWAYS_ON_SETUP
        ? [
            "Optional: pages are faster with it, and the site works without it.",
            'Follow "The always-running app" in deploy/siteground/README.md (about 15 minutes, or step by step with Claude).',
          ]
        : [probe.fix ?? "Restart it in Site Tools > Devs > Node.js."],
  };
}

// ---------------------------------------------------------------- all of it

/** Every check, in the order they are shown. Never throws for a host's own faults. */
export async function runServerCheck(input: ServerCheckInput): Promise<ServerFinding[]> {
  const settings = parseEnvFile(input.settingsText);
  const open = input.open ?? openToRead;
  const now = (input.now ?? Date.now)();
  const findings: ServerFinding[] = [];
  let server: ServerVersion | undefined;
  let lastBackup: Awaited<ReturnType<typeof readLastBackup>> | undefined;
  const url = (settings[DATABASE_URL] ?? "").trim();
  if (url === "") {
    findings.push({
      label: "PostgreSQL's version",
      status: "do",
      detail: `${DATABASE_URL} isn't in ${input.settingsPath}, so the database couldn't be asked.`,
      steps: ['Follow "Set up" in deploy/siteground/README.md.'],
    });
  } else {
    try {
      const [row] = await reading(url, open, (db) =>
        db.rows<{ v: string }>(sql`SELECT pg_catalog.current_setting('server_version_num') AS v`),
      );
      server = versionOf(row?.v ?? "0");
      findings.push(postgresFinding(server));
    } catch (error) {
      findings.push({
        label: "PostgreSQL's version",
        status: "unknown",
        detail: `The database didn't answer (${codeOf(error)}).`,
        steps: [
          `If the site works, run this check again in a minute. If it doesn't, check ${DATABASE_URL} in ${input.settingsPath} against the host's PostgreSQL screen.`,
        ],
      });
    }
    if (server !== undefined) {
      try {
        lastBackup = await reading(url, open, readLastBackup);
      } catch {
        // A database from before scheduled backups, or not Oculus's: unproven.
      }
    }
  }
  findings.push(
    server === undefined
      ? {
          label: "Putting a backup back (the restore user)",
          status: "unknown",
          detail: "This needs the database's answer first.",
        }
      : await restoreFinding(input, settings, open),
    await toolsFinding(input, settings, server, lastBackup),
    oaiFinding(input, settings),
    await crashFinding(input, now),
    await alwaysOnFinding(input, settings, now),
  );
  return findings;
}

const MARK = { ok: "FINE ", do: "TO DO", unknown: "NOT CHECKED" } as const;

/** The report's lines. */
export function serverCheckLines(findings: readonly ServerFinding[]): string[] {
  const lines: string[] = [];
  for (const f of findings) {
    lines.push(`${MARK[f.status].trim()}: ${f.label}`);
    lines.push(`   ${f.detail}`);
    let step = 0;
    for (const s of f.steps ?? []) {
      if (s.startsWith("    ")) lines.push("", `   ${s}`, "");
      else {
        step++;
        lines.push(`   ${String(step)}. ${s}`);
      }
    }
    lines.push("");
  }
  const todo = findings.filter((f) => f.status !== "ok").length;
  lines.push(
    todo === 0
      ? "Everything here is fine. Nothing was changed."
      : `${String(findings.length - todo)} of ${String(findings.length)} are fine; ${String(todo)} need${todo === 1 ? "s" : ""} a look (above). Nothing was changed.`,
  );
  return lines;
}
