/**
 * The Omeka S import over HTTP (T-099b, D-528), for system managers, over
 * `omekaImports` (omeka-import-jobs.ts), whose every step checks the person:
 *
 * - `GET /api/omeka-import`: the status (folder set up, snapshot, mapping
 *   saved, report kept, the job running or last run);
 * - `POST /api/omeka-import/read`: starts (or resumes) reading the Omeka S
 *   site into the snapshot: `{ address, keyIdentity?, keyCredential?,
 *   allowPrivate?, pauseMs?, perPage?, downloadFiles? }`. The key is taken
 *   from the body only (never a query, which servers log), handed to the
 *   read and nothing else, and never answered back;
 * - `GET`/`PUT /api/omeka-import/mapping`: the mapping (saved, else the
 *   default) and saving one (`{ mapping }`, checked against its template);
 * - `POST /api/omeka-import/dry-run`: the plan's report, nothing written;
 * - `POST /api/omeka-import/run`: starts the import into the working site;
 * - `POST /api/omeka-import/stop`: asks the running read or import to stop;
 * - `GET /api/omeka-import/report`: the last import's report (JSON), for
 *   download.
 *
 * Starting a read or an import needs a recent sign-in, as other bulk
 * changes; both run after the answer, which is the status (`202`).
 */
import type { FileStore, RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { HoldImport } from "./import-lock.js";
import { omekaImports } from "./omeka-import-jobs.js";
import type { OmekaReadOptions, OmekaReadResult } from "./omeka-snapshot-read.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  recentSignIn,
  refused,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";

/** The variable naming the import folder (D-528). */
export const OMEKA_DIR_ENV = "OCULUS_OMEKA_DIR";

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
  /** `OCULUS_OMEKA_DIR`, or undefined when it isn't set. */
  readonly omekaDir: string | undefined;
  /** Why the folder named can't be used (S-602). */
  readonly folderProblem?: "in_files" | undefined;
  /** One job at a time across servers (S-602). */
  readonly hold?: HoldImport;
  readonly files?: FileStore;
  /** For tests: the reader (the real one reads the Omeka site, checking addresses). */
  readonly read?: (options: OmekaReadOptions) => Promise<OmekaReadResult>;
}

const READ_KEYS = [
  "address",
  "keyIdentity",
  "keyCredential",
  "allowPrivate",
  "pauseMs",
  "perPage",
  "downloadFiles",
] as const;

/** A refusal named by the workspace, as the staff API answers refusals. */
const answer =
  (reply: OculusReply, log: (r: ApiLogRecord) => void) =>
  (
    result: { ok: true; value: unknown } | { ok: false; issues: readonly { code: string }[] },
    status = 200,
  ): unknown => {
    if (!result.ok) {
      const code = result.issues[0]?.code;
      if (code === "not_configured" || code === "server_busy") {
        reply.status(503);
        return { error: code };
      }
      if (code === "job_running" || code === "running_elsewhere") {
        reply.status(409);
        return { error: code };
      }
      return refused(result as Parameters<typeof refused>[0], reply, log);
    }
    reply.status(status);
    return result.value;
  };

export function omekaImportApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const unavailable = {
    receive: () => Promise.reject(new Error("files_unavailable")),
    discard: () => Promise.resolve(),
  } as unknown as Pick<FileStore, "receive" | "discard">;
  const imports = omekaImports({
    root: shared.omekaDir,
    folderProblem: shared.folderProblem,
    hold: shared.hold,
    service,
    files: shared.files ?? unavailable,
    ...(shared.read === undefined ? {} : { read: shared.read }),
  });

  return [
    {
      method: "GET",
      path: "/api/omeka-import",
      handler: signedIn("read", false, async (_request, reply, { context }) =>
        answer(reply, log)(await imports.status(context)),
      ),
    },
    {
      method: "POST",
      path: "/api/omeka-import/read",
      handler: signedIn("import", true, async (request, reply, { session, context }) => {
        recentSignIn(session);
        const body = objectBody(request);
        const extra = onlyKeys(body, READ_KEYS, reply);
        if (extra !== undefined) return extra;
        return answer(reply, log)(await imports.startRead(context, body), 202);
      }),
    },
    {
      method: "GET",
      path: "/api/omeka-import/mapping",
      handler: signedIn("read", false, async (_request, reply, { context }) =>
        answer(reply, log)(await imports.readMapping(context)),
      ),
    },
    {
      method: "PUT",
      path: "/api/omeka-import/mapping",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["mapping"], reply);
        if (extra !== undefined) return extra;
        return answer(reply, log)(await imports.saveMapping(context, body.mapping));
      }),
    },
    {
      method: "POST",
      path: "/api/omeka-import/dry-run",
      handler: signedIn("import", true, async (_request, reply, { context }) =>
        answer(reply, log)(await imports.dryRun(context)),
      ),
    },
    {
      method: "POST",
      path: "/api/omeka-import/run",
      handler: signedIn("import", true, async (_request, reply, { session, context }) => {
        recentSignIn(session);
        if (shared.files === undefined) throw new Refusal(503, "files_unavailable");
        return answer(reply, log)(await imports.startImport(context), 202);
      }),
    },
    {
      method: "POST",
      path: "/api/omeka-import/stop",
      handler: signedIn("write", true, async (_request, reply, { context }) =>
        answer(reply, log)(await imports.stop(context)),
      ),
    },
    {
      method: "GET",
      path: "/api/omeka-import/report",
      handler: signedIn("read", false, async (_request, reply, { context }) =>
        answer(reply, log)(await imports.report(context)),
      ),
    },
  ];
}
