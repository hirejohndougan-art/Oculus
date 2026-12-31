/**
 * The newspaper batch import over HTTP (T-118b2, D-614), loaded on first use:
 *
 * - `GET /api/newspaper-import`: whether the folder is set up, the batches
 *   in the organization's folder, which have a report, and the job running
 *   or last run;
 * - `POST /api/newspaper-import/run`: `{ batch, languages? }` starts
 *   importing a batch into the working site (needs a recent sign-in), and
 *   answers the status (`202`); the import runs after the answer;
 * - `POST /api/newspaper-import/stop`: asks the running import to stop;
 * - `GET /api/newspaper-import/report?batch=`: that batch's last report.
 *
 * **The workspace** is a folder the host sets (`OCULUS_NEWSPAPER_DIR`, an
 * absolute path; unset, one beside the files folder, S-3420), with one folder per
 * organization holding the batches as copied there (NDNP or CCS, one folder
 * each) and `_reports/` the last report of each. Never inside
 * `OCULUS_FILES_DIR`, as the Omeka import's (D-528; refused, S-602).
 *
 * **Who:** system managers, and site managers of the working site (the
 * built-in role on its whole catalogue); every write then goes through the
 * service as the person. **One job at a time per organization**, two in
 * the process, and one on every server using the database (`hold`, S-602);
 * kept in memory with its progress; a stop is asked with
 * `stop`. Run again, an import adds only what is missing. Where the process
 * ends with its answer, the import is kept for the host's background job
 * (S-1468, import-queue.ts), which does it a part at a time (`runPart`).
 */
import { mkdir, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { isOrganizationId, isSiteId } from "@oculus/core";
import type { FileStore, RecordService, ServiceContext } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { HoldImport, ImportHold } from "./import-lock.js";
import {
  laterOf,
  partOver,
  type ImportPart,
  type ImportPartEnd,
  type ImportQueue,
} from "./import-queue.js";
import {
  insideFolder,
  runNewspaperImport,
  type NewspaperImportResult,
  type NewspaperImportService,
  type NewspaperImportSoFar,
} from "./newspaper-import.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  recentSignIn,
  redactedError,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";

/** The variable naming the import folder (D-614). */
export const NEWSPAPER_DIR_ENV = "OCULUS_NEWSPAPER_DIR";
/** Imports running at once in the process. */
export const MAX_RUNNING_NEWSPAPER_IMPORTS = 2;
/** The most batches the status lists. */
export const MAX_LISTED_BATCHES = 500;

const REPORTS = "_reports";
const BATCH_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const LANGUAGES = /^[a-z]{3}(_[a-z]{3,4})?(\+[a-z]{3}(_[a-z]{3,4})?){0,3}$/;

export type NewspaperJobState = "running" | "done" | "stopped" | "failed";

export interface NewspaperImportStatus {
  readonly configured: boolean;
  /** Not set up because the folder named is in the files folder (S-602). */
  readonly folderProblem?: "in_files";
  readonly batches: readonly { readonly name: string; readonly reportKept: boolean }[];
  readonly job: {
    readonly batch: string;
    readonly state: NewspaperJobState;
    readonly stopping: boolean;
    readonly startedAt: string;
    readonly finishedAt: string | null;
    readonly done: number;
    readonly total: number;
    readonly code: string | null;
    /** Issues not imported, and problems found, so far. */
    readonly issuesFailed: number;
    readonly problems: number;
    /** The host's background job does it, a part at a time, every few minutes (S-1468). */
    readonly background: boolean;
  } | null;
}

export interface NewspaperImportReport {
  readonly format: "oculus-newspaper-import-report";
  readonly batch: string;
  readonly siteId: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly result: NewspaperImportResult;
}

interface Job {
  batch: string;
  siteId: string;
  issuesFailed: number;
  problems: number;
  state: NewspaperJobState;
  controller: AbortController;
  startedAt: string;
  finishedAt: string | null;
  done: number;
  total: number;
  code: string | null;
  promise: Promise<void>;
}

type Outcome<T> = { ok: true; value: T } | { ok: false; status: number; code: string };

export interface NewspaperImportsOptions {
  readonly root: string | undefined;
  /** Why the folder named can't be used, for the status. */
  readonly folderProblem?: "in_files" | undefined;
  /** One import at a time across servers (S-602); left out (tests), only in this process. */
  readonly hold?: HoldImport | undefined;
  /** The imports kept for the host's background job (S-1468); left out, there are none. */
  readonly queue?: ImportQueue | undefined;
  readonly service: NewspaperImportService &
    Pick<RecordService, "myAccess"> &
    Partial<Pick<RecordService, "noteImport">>;
  readonly files: Pick<FileStore, "receive" | "discard">;
  readonly now?: () => Date;
  /** Where a job's unexpected failure is noted (its class and code only). */
  readonly log?: (error: unknown) => void;
}

export interface NewspaperImports {
  status(context: ServiceContext): Promise<Outcome<NewspaperImportStatus>>;
  start(context: ServiceContext, input: unknown): Promise<Outcome<NewspaperImportStatus>>;
  stop(context: ServiceContext): Promise<Outcome<NewspaperImportStatus>>;
  report(context: ServiceContext, batch: unknown): Promise<Outcome<NewspaperImportReport>>;
  /** One part of an import kept for the background job (S-1468). */
  runPart(part: ImportPart): Promise<ImportPartEnd>;
  /** Waits for the organization's running job to end (tests and shutdown). */
  settled(organizationId: string): Promise<void>;
}

const countOf = (counts: Readonly<Record<string, number>>): number =>
  Object.values(counts).reduce((a, b) => a + b, 0);

/** A result as its report has it: without where a part of it stopped. */
function forReport(result: NewspaperImportResult): NewspaperImportResult {
  const said: { at?: unknown } & NewspaperImportResult = { ...result };
  Reflect.deleteProperty(said, "at");
  return said;
}

const no = <T>(status: number, code: string): Outcome<T> => ({ ok: false, status, code });

async function writeWhole(path: string, text: string): Promise<void> {
  const temporary = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  await writeFile(temporary, text, { mode: 0o600 });
  await rename(temporary, path);
}

/** The import's workspace and jobs (see the module header). */
export function newspaperImports(options: NewspaperImportsOptions): NewspaperImports {
  const { root, service } = options;
  const now = options.now ?? (() => new Date());
  const jobs = new Map<string, Job>();
  const running = (): number => [...jobs.values()].filter((j) => j.state === "running").length;

  /**
   * The organization's folder, after checking who is asking, and which
   * sites' imports they may see and stop: every site's for a system
   * manager, else the sites they manage.
   */
  const folder = async (
    context: ServiceContext,
  ): Promise<Outcome<{ dir: string; may: (siteId: string) => boolean }>> => {
    const access = await service.myAccess(context);
    if (!access.ok) return no(403, "not_permitted");
    const siteId = context.siteId ?? null;
    const manages =
      access.value.systemManager ||
      (siteId !== null &&
        access.value.grants.some(
          (g) =>
            g.role === "site_manager" &&
            g.scope === null &&
            (g.siteId === null || g.siteId === siteId),
        ));
    if (!manages) return no(403, "not_permitted");
    if (root === undefined) return no(503, "not_configured");
    if (!isOrganizationId(context.organizationId)) return no(403, "not_permitted");
    const dir = join(root, context.organizationId);
    await mkdir(join(dir, REPORTS), { recursive: true, mode: 0o700 });
    const grants = access.value.grants;
    const may = (site: string): boolean =>
      access.value.systemManager ||
      grants.some(
        (g) =>
          g.role === "site_manager" && g.scope === null && (g.siteId === null || g.siteId === site),
      );
    return { ok: true, value: { dir, may } };
  };

  /** Where a site's report of a batch is kept: each site's reports apart. */
  const reportFile = (dir: string, siteId: string, batch: string): string =>
    join(dir, REPORTS, siteId, `${batch}.json`);

  const folderView = (names: readonly string[], reports: ReadonlySet<string>) => ({
    configured: true,
    batches: Object.freeze(
      names.map((name) => Object.freeze({ name, reportKept: reports.has(name) })),
    ),
  });

  /** Keeps an ended import's report; false when it couldn't be. */
  const keepReport = async (
    dir: string,
    about: Pick<NewspaperImportReport, "batch" | "siteId" | "startedAt" | "result">,
  ): Promise<boolean> => {
    const report: NewspaperImportReport = {
      format: "oculus-newspaper-import-report",
      batch: about.batch,
      siteId: about.siteId,
      startedAt: about.startedAt,
      finishedAt: now().toISOString(),
      result: about.result,
    };
    try {
      await mkdir(join(dir, REPORTS, about.siteId), { recursive: true, mode: 0o700 });
      await writeWhole(reportFile(dir, about.siteId, about.batch), JSON.stringify(report, null, 2));
      return true;
    } catch (error) {
      // The import itself finished: only its report couldn't be kept.
      options.log?.(error);
      return false;
    }
  };

  const statusOf = async (
    context: ServiceContext,
    place: { dir: string; may: (siteId: string) => boolean },
  ): Promise<NewspaperImportStatus> => {
    const { dir } = place;
    const organizationId = context.organizationId;
    const siteId = context.siteId ?? null;
    const names = (await readdir(dir, { withFileTypes: true }).catch(() => []))
      .filter((e) => e.isDirectory() && BATCH_NAME.test(e.name))
      .map((e) => e.name)
      .sort()
      .slice(0, MAX_LISTED_BATCHES);
    const reports = new Set(
      (siteId === null || !isSiteId(siteId)
        ? []
        : await readdir(join(dir, REPORTS, siteId)).catch(() => [] as string[])
      )
        .filter((n) => n.endsWith(".json"))
        .map((n) => n.slice(0, -".json".length)),
    );
    // Another site's import is not shown to a manager of this one.
    const found = jobs.get(organizationId);
    const kept = await options.queue?.newest(organizationId, "newspaper");
    const which = laterOf(found, kept);
    const job =
      which === "here" && found !== undefined && place.may(found.siteId) ? found : undefined;
    if (which === "kept" && kept !== undefined && place.may(kept.siteId ?? "")) {
      const so = kept.progress as Partial<NewspaperImportSoFar>;
      const ended = kept.result as { issuesFailed?: number; problems?: number } | null;
      return Object.freeze({
        ...folderView(names, reports),
        job: Object.freeze({
          batch: String(kept.input.batch),
          state: kept.state === "waiting" ? ("running" as const) : kept.state,
          stopping: kept.state === "waiting" && kept.stopping,
          startedAt: kept.createdAt,
          finishedAt: kept.finishedAt,
          done: kept.done,
          total: kept.total,
          code: kept.code,
          issuesFailed: ended?.issuesFailed ?? so.issuesFailed ?? 0,
          problems: ended?.problems ?? countOf(so.problemCounts ?? {}),
          background: true,
        }),
      });
    }
    return Object.freeze({
      ...folderView(names, reports),
      job:
        job === undefined
          ? null
          : Object.freeze({
              batch: job.batch,
              state: job.state,
              stopping: job.state === "running" && job.controller.signal.aborted,
              startedAt: job.startedAt,
              finishedAt: job.finishedAt,
              done: job.done,
              total: job.total,
              code: job.code,
              issuesFailed: job.issuesFailed,
              problems: job.problems,
              background: false,
            }),
    });
  };

  return {
    async status(context) {
      const dir = await folder(context);
      if (!dir.ok) {
        return dir.code === "not_configured"
          ? {
              ok: true,
              value: {
                configured: false,
                ...(options.folderProblem === undefined
                  ? {}
                  : { folderProblem: options.folderProblem }),
                batches: [],
                job: null,
              },
            }
          : dir;
      }
      return { ok: true, value: await statusOf(context, dir.value) };
    },

    async start(context, input) {
      const dir = await folder(context);
      if (!dir.ok) return dir;
      const siteId = context.siteId ?? null;
      if (siteId === null || !isSiteId(siteId)) return no(400, "site_required");
      const batch = (input as { batch?: unknown }).batch;
      if (typeof batch !== "string" || !BATCH_NAME.test(batch)) return no(400, "unknown_batch");
      const asked = (input as { languages?: unknown }).languages;
      if (asked !== undefined && (typeof asked !== "string" || !LANGUAGES.test(asked))) {
        return no(400, "invalid_languages");
      }
      const batchDir = await insideFolder(dir.value.dir, join(dir.value.dir, batch));
      const info = batchDir === undefined ? undefined : await stat(batchDir).catch(() => undefined);
      if (batchDir === undefined || info?.isDirectory() !== true) return no(404, "unknown_batch");
      const org = context.organizationId;
      if (jobs.get(org)?.state === "running") return no(409, "job_running");
      if (running() >= MAX_RUNNING_NEWSPAPER_IMPORTS) return no(503, "server_busy");
      let held: ImportHold | undefined;
      if (options.hold !== undefined) {
        held = await options.hold(org, "newspaper");
        if (held === undefined) return no(409, "running_elsewhere");
      }
      const { queue } = options;
      if (queue?.later === true) {
        // No server runs one now, and none starts one while this waits.
        const kept = await queue
          .add({ ...context, siteId }, "newspaper", "import", { batch, languages: asked ?? "eng" })
          .finally(() => held?.release());
        return kept
          ? { ok: true, value: await statusOf(context, dir.value) }
          : no(409, "job_running");
      }
      if ((await queue?.newest(org, "newspaper"))?.state === "waiting") {
        await held?.release();
        return no(409, "job_running");
      }
      const job: Job = {
        batch,
        siteId,
        issuesFailed: 0,
        problems: 0,
        state: "running",
        controller: new AbortController(),
        startedAt: now().toISOString(),
        finishedAt: null,
        done: 0,
        total: 0,
        code: null,
        promise: Promise.resolve(),
      };
      jobs.set(org, job);
      held?.lost.addEventListener("abort", () => {
        job.controller.abort();
      });
      job.promise = (async () => {
        try {
          const result = await runNewspaperImport({
            service,
            context: { ...context, siteId },
            files: options.files,
            batchDir,
            languages: asked ?? "eng",
            signal: job.controller.signal,
            onProgress: (done, total) => {
              job.done = done;
              job.total = total;
            },
          });
          job.issuesFailed = result.issuesFailed;
          job.problems = countOf(result.problemCounts);
          job.code = result.prepareFailed ?? null;
          job.state = result.stopped
            ? "stopped"
            : result.prepareFailed === undefined
              ? "done"
              : "failed";
          const about = { batch, siteId, startedAt: job.startedAt, result: forReport(result) };
          if (!(await keepReport(dir.value.dir, about))) job.code ??= "report_not_kept";
        } catch (error) {
          job.state = "failed";
          job.code = "internal_error";
          options.log?.(error);
        }
        // Stopped because its turn was lost, not because someone asked.
        if (held?.lost.aborted === true && job.state === "stopped") job.code = "lock_lost";
        await held?.release();
        job.finishedAt = now().toISOString();
        // Whoever started it hears how it ended, unless it was stopped (T-202d).
        if (job.state !== "stopped") {
          await service
            .noteImport?.({ ...context, siteId }, { what: "newspaper", ok: job.state === "done" })
            .catch(() => undefined);
        }
      })();
      return { ok: true, value: await statusOf(context, dir.value) };
    },

    async stop(context) {
      const dir = await folder(context);
      if (!dir.ok) return dir;
      const job = jobs.get(context.organizationId);
      const kept = await options.queue?.newest(context.organizationId, "newspaper");
      // Only someone who may see the import may stop it.
      if (job?.state === "running" && dir.value.may(job.siteId)) job.controller.abort();
      else if (kept?.state === "waiting" && dir.value.may(kept.siteId ?? "")) {
        await options.queue?.stop(kept);
      } else return no(409, "no_job");
      return { ok: true, value: await statusOf(context, dir.value) };
    },

    async report(context, batch) {
      const dir = await folder(context);
      if (!dir.ok) return dir;
      if (typeof batch !== "string" || !BATCH_NAME.test(batch)) return no(404, "no_report");
      const siteId = context.siteId ?? null;
      if (siteId === null || !isSiteId(siteId) || !dir.value.may(siteId)) {
        return no(404, "no_report");
      }
      try {
        const text = await readFile(reportFile(dir.value.dir, siteId, batch), "utf8");
        return { ok: true, value: JSON.parse(text) as NewspaperImportReport };
      } catch {
        return no(404, "no_report");
      }
    },

    async runPart({ job, context, signal, advanced, note }) {
      const failed = (code: string): ImportPartEnd => ({ state: "failed", code, tell: true });
      const { siteId } = context;
      const batch = String(job.input.batch);
      if (root === undefined || siteId === null || siteId === undefined) {
        return failed("not_configured");
      }
      // Still theirs to do, and the folder still there.
      const place = await folder(context);
      if (!place.ok) return failed(place.code);
      const { dir } = place.value;
      const batchDir = BATCH_NAME.test(batch)
        ? await insideFolder(dir, join(dir, batch))
        : undefined;
      if (batchDir === undefined) return failed("unknown_batch");
      const from =
        "at" in job.progress ? (job.progress as unknown as NewspaperImportSoFar) : undefined;
      const result = await runNewspaperImport({
        service,
        context: { ...context, siteId },
        files: options.files,
        batchDir,
        languages: String(job.input.languages),
        signal,
        from,
        advanced,
        onProgress: (done, total, so) => {
          note(done, total, { ...so });
        },
      });
      if (result.stopped && partOver(signal)) {
        return { state: "rest", progress: { ...result.at } };
      }
      const kept = await keepReport(dir, {
        batch,
        siteId,
        startedAt: job.createdAt,
        result: forReport(result),
      });
      return {
        state: result.stopped ? "stopped" : result.prepareFailed === undefined ? "done" : "failed",
        code: result.prepareFailed ?? (kept ? null : "report_not_kept"),
        result: {
          issuesFailed: result.issuesFailed,
          problems: countOf(result.problemCounts),
        },
        tell: !result.stopped,
      };
    },

    async settled(organizationId) {
      await jobs.get(organizationId)?.promise;
    },
  };
}

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
  /** `OCULUS_NEWSPAPER_DIR`, or undefined when it isn't set. */
  readonly newspaperDir: string | undefined;
  /** Why the folder named can't be used (S-602). */
  readonly folderProblem?: "in_files" | undefined;
  /** Where an import is kept when the process ends with its answer (S-1468). */
  readonly queue?: ImportQueue | undefined;
  /** One import at a time across servers (S-602). */
  readonly hold?: HoldImport;
  readonly files?: FileStore;
}

/** The answer for an outcome: its value, or `{ error }` with its status. */
function answer<T>(reply: OculusReply, outcome: Outcome<T>, status = 200): unknown {
  if (!outcome.ok) {
    reply.status(outcome.status);
    return { error: outcome.code };
  }
  reply.status(status);
  return outcome.value;
}

export function newspaperImportApiRoutes(shared: Shared): OculusRoute[] {
  const { service, signedIn, log } = shared;
  const unavailable = {
    receive: () => Promise.reject(new Error("files_unavailable")),
    discard: () => Promise.resolve(),
  } as unknown as Pick<FileStore, "receive" | "discard">;
  const imports = newspaperImports({
    root: shared.newspaperDir,
    folderProblem: shared.folderProblem,
    hold: shared.hold,
    queue: shared.queue,
    service,
    files: shared.files ?? unavailable,
    log: (error) => {
      log({ event: "service_error", operation: "newspaperImport", ...redactedError(error) });
    },
  });
  return [
    {
      method: "GET",
      path: "/api/newspaper-import",
      handler: signedIn("read", false, async (_request, reply, { context }) =>
        answer(reply, await imports.status(context)),
      ),
    },
    {
      method: "POST",
      path: "/api/newspaper-import/run",
      handler: signedIn("import", true, async (request, reply, { session, context }) => {
        recentSignIn(session);
        if (shared.files === undefined) throw new Refusal(503, "files_unavailable");
        const body = objectBody(request);
        const extra = onlyKeys(body, ["batch", "languages"], reply);
        if (extra !== undefined) return extra;
        return answer(reply, await imports.start(context, body), 202);
      }),
    },
    {
      method: "POST",
      path: "/api/newspaper-import/stop",
      handler: signedIn("write", true, async (_request, reply, { context }) =>
        answer(reply, await imports.stop(context)),
      ),
    },
    {
      method: "GET",
      path: "/api/newspaper-import/report",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        return answer(reply, await imports.report(context, request.query.batch));
      }),
    },
  ];
}
