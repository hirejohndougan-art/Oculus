/**
 * Oculus reporting its own problems (T-107d, D-212): the recorder that
 * turns errors into fixed-shape reports with no private data, the checks
 * Oculus runs on itself, and the GitHub issue a system manager can send.
 *
 * - **What is kept of an error:** where it happened (the service
 *   operation, the route's pattern, the admin's screen, the job or the
 *   check: code names), the error's class name and its SQLSTATE or system
 *   code, and the top frames of its stack reduced to code locations inside
 *   Oculus (`packages/service/src/files.ts:120`, `assets/index-3f2a.js:1:4521`).
 *   **Never** its message, which can quote a value (D-068), a request's
 *   body, query or headers, or anything a person typed.
 * - **Batched:** the recorder counts reports in memory and writes each kind
 *   at most once per `flushMs`, so an error in a loop costs one row update,
 *   and at most `MAX_PENDING` kinds wait at once (more are dropped). Its own
 *   failures are swallowed: recording a problem must never cause one.
 * - **Bug reports** go to the project's GitHub issues only as a link the
 *   system manager opens, reads and sends themselves (`bugReportLink`):
 *   the server sends nothing to GitHub, and the text holds only what the
 *   problem row holds.
 */
import type { Queryable, Problem, ProblemReport } from "@oculus/db";
import { recordProblem } from "@oculus/db";
import type { ApiLogRecord } from "./staff-api.js";

/** Where Oculus's issues are reported (the project's public repository). */
export const ISSUES_URL = "https://github.com/hirejohndougan-art/Oculus/issues/new";
/** How often the recorder writes what it counted. */
export const PROBLEM_FLUSH_MS = 5_000;
/** The most kinds of problem the recorder holds before writing. */
export const MAX_PENDING = 200;

/** The code locations of a stack, inside Oculus only; at most 8. */
export function framesOf(stack: unknown): string[] {
  if (typeof stack !== "string") return [];
  const frames: string[] = [];
  for (const line of stack.split("\n").slice(0, 60)) {
    const found =
      /((?:packages\/[A-Za-z0-9_-]+\/(?:src|dist)|assets)\/[A-Za-z0-9_./-]{1,150}\.(?:[cm]?[jt]sx?)):(\d{1,7})(?::(\d{1,7}))?/.exec(
        line,
      );
    if (found === null) continue;
    const [, path, row, column] = found;
    if (path === undefined || row === undefined || path.includes("..")) continue;
    frames.push(column === undefined ? `${path}:${row}` : `${path}:${row}:${column}`);
    if (frames.length === 8) break;
  }
  return frames;
}

/** An error's class name and code, read as `redactedError` reads them. */
export function errorFacts(
  error: unknown,
  redacted: (error: unknown) => { readonly name?: string; readonly code?: string },
): { errorName?: string; errorCode?: string; frames: string[] } {
  const { name, code } = redacted(error);
  let stack: unknown;
  try {
    stack =
      typeof error === "object" && error !== null
        ? Object.getOwnPropertyDescriptor(error, "stack")?.value
        : undefined;
  } catch {
    stack = undefined;
  }
  return {
    ...(name === undefined ? {} : { errorName: name }),
    ...(code === undefined ? {} : { errorCode: code }),
    frames: framesOf(stack),
  };
}

export interface ProblemRecorder {
  /** Counts one occurrence; written at the next flush. Never throws. */
  report(report: ProblemReport): void;
  /** Writes what is counted now. */
  flush(): Promise<void>;
  /** Writes what is left and stops the timer. */
  stop(): Promise<void>;
}

export function createProblemRecorder(options: {
  readonly db: Queryable;
  /**
   * The running Oculus version, stamped on each problem: the version itself,
   * or a function that finds it (asked once, at the first write, so a
   * server started without `version` still names the release it runs).
   */
  readonly version?: string | (() => Promise<string | null | undefined>);
  readonly flushMs?: number;
}): ProblemRecorder {
  const pending = new Map<string, { report: ProblemReport; times: number }>();
  let flushing: Promise<void> | undefined;
  const flushMs = options.flushMs ?? PROBLEM_FLUSH_MS;
  let version: Promise<string | undefined> | undefined;
  const versionNow = (): Promise<string | undefined> => {
    const given = options.version;
    if (typeof given !== "function") return Promise.resolve(given);
    version ??= given().then(
      (found) => found ?? undefined,
      () => undefined,
    );
    return version;
  };

  async function write(): Promise<void> {
    const batch = [...pending.values()];
    pending.clear();
    const running = await versionNow();
    for (const { report, times } of batch) {
      try {
        const stamped =
          report.version === undefined && running !== undefined
            ? { ...report, version: running }
            : report;
        await recordProblem(options.db, stamped, times);
      } catch {
        // Recording a problem must never cause one.
      }
    }
  }

  function flush(): Promise<void> {
    // What came in while a write was under way is written after it (S-1554):
    // a server that stopped then lost it.
    if (flushing !== undefined) {
      return flushing.then(() => (pending.size > 0 ? flush() : undefined));
    }
    flushing = write().finally(() => {
      flushing = undefined;
    });
    return flushing;
  }

  const timer = setInterval(() => {
    if (pending.size > 0) void flush();
  }, flushMs);
  timer.unref();

  return {
    report(report) {
      try {
        const stamped: ProblemReport = report;
        const key = JSON.stringify([
          stamped.source,
          stamped.place,
          stamped.errorName,
          stamped.errorCode,
          stamped.frames?.[0],
        ]);
        const known = pending.get(key);
        if (known !== undefined) known.times += 1;
        else if (pending.size < MAX_PENDING) pending.set(key, { report: stamped, times: 1 });
      } catch {
        // Never throws.
      }
    },
    flush,
    async stop() {
      clearInterval(timer);
      await flush();
    },
  };
}

/** The GitHub issue a system manager may send for a problem: its title, text and prefilled link. */
export function bugReportLink(problem: Problem): {
  readonly title: string;
  readonly body: string;
  readonly url: string;
} {
  const what = problem.errorName ?? problem.errorCode ?? "error";
  const title = `Problem: ${problem.place} (${what})`.slice(0, 200);
  const body = [
    "Reported from an Oculus install's Problems list. It holds only where the problem happened and the code locations, no records, people or messages.",
    "",
    `- Oculus version: ${problem.oculusVersion ?? "unknown"}`,
    `- Where: ${problem.source} / ${problem.place}`,
    `- Error: ${problem.errorName ?? "-"}${problem.errorCode === null ? "" : ` (${problem.errorCode})`}`,
    `- Happened: ${String(problem.occurrences)} times, first ${problem.firstSeen}, last ${problem.lastSeen}`,
    ...(problem.source === "check" && problem.place.startsWith("fixity: ")
      ? [
          "",
          "A fixity check (T-144b2): which stored files failed or are overdue, and when each was last found unchanged, are on Settings › Fixity checks of the organization named. A failed check is usually about the stored copies (the disk, a backup restore, a move), not a bug in Oculus.",
        ]
      : problem.source === "check" && problem.place.startsWith("preservation copy: ")
        ? [
            "",
            "JHOVE (S-538) says a TIFF Oculus made as a preservation copy isn't valid: a fault in how Oculus writes it, for that kind of image. What JHOVE said is in the file's history. The original is unharmed.",
          ]
        : problem.source === "check"
          ? [
              "",
              "A failed check: what Oculus found and how to fix it are on System settings › Health (not copied here, since they can name the host).",
            ]
          : []),
    "",
    "Code locations:",
    ...(problem.frames.length === 0
      ? ["- (none recorded)"]
      : problem.frames.map((f) => `- \`${f}\``)),
    "",
    "What were you doing when it happened? (Please describe it here without names of people or donors.)",
  ].join("\n");
  const url = `${ISSUES_URL}?${new URLSearchParams({ title, body, labels: "bug" }).toString()}`;
  return { title, body, url };
}

/**
 * The log for background jobs (S-145, D-212): every record goes to `log`
 * as before, and a job's failure (`service_error`, `mail_failed`) is also
 * reported as a problem, by the job's name and the error's class and code.
 */
export function jobProblemLogger(
  log: (record: ApiLogRecord) => void,
  recorder: Pick<ProblemRecorder, "report">,
): (record: ApiLogRecord) => void {
  return (record) => {
    log(record);
    if (record.event !== "service_error" && record.event !== "mail_failed") return;
    recorder.report({
      source: "job",
      place:
        record.operation !== undefined && /^[A-Za-z][A-Za-z0-9_]{0,60}$/.test(record.operation)
          ? record.operation
          : record.event,
      ...(record.name === undefined ? {} : { errorName: record.name }),
      ...(record.code === undefined ? {} : { errorCode: record.code }),
    });
  };
}
