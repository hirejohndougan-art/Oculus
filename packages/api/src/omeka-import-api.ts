/**
 * The Omeka S import over HTTP (T-099b, D-528), for system managers, over
 * `omekaImports` (omeka-import-jobs.ts), whose every step checks the person:
 *
 * - `GET /api/omeka-import`: the status (folder set up, snapshot, mapping
 *   saved, report kept, the job running or last run);
 * - `POST /api/omeka-import/read`: starts (or resumes) reading the Omeka S
 *   site into the snapshot: `{ address, keyIdentity?, keyCredential?,
 *   allowPrivate?, pauseMs?, perPage?, downloadFiles?, fresh? }` (`fresh`:
 *   from the start, in place of the snapshot there is). The key is taken
 *   from the body only (never a query, which servers log), handed to the
 *   read and nothing else, and never answered back;
 * - `POST /api/omeka-import/upload`: an offline export instead of a read
 *   (S-525): the snapshot folder's ZIP as the body, at most
 *   `MAX_SNAPSHOT_ZIP_BYTES`, `?replace=1` to take the place of the snapshot
 *   there is (`409 snapshot_exists` without it). Answered once it has
 *   arrived; checked and unpacked after that, as a job;
 * - `GET`/`PUT /api/omeka-import/mapping`: the mapping (saved, else the
 *   default) and saving one (`{ mapping }`, checked against its template);
 * - `POST /api/omeka-import/dry-run`: the plan's report, nothing written, with
 *   the records that may be the same items copied by hand (`copies`, S-1005);
 * - `PUT /api/omeka-import/copies`: whether each is (`{ answers: [{ omekaId,
 *   recordId, same }] }`); the import waits for all of them (`409
 *   copies_unanswered`);
 * - `POST /api/omeka-import/run`: starts the import into the working site;
 * - `POST /api/omeka-import/stop`: asks the running read or import to stop;
 * - `GET /api/omeka-import/report`: the last import's report (JSON), for
 *   download.
 *
 * Starting a read, an upload or an import needs a recent sign-in, as other bulk
 * changes; both run after the answer, which is the status (`202`).
 */
import type { FullSession } from "@oculus/db";
import type { FileStore, RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { HoldImport } from "./import-lock.js";
import { untilAborted } from "./abortable.js";
import { omekaImports } from "./omeka-import-jobs.js";
import { MAX_SNAPSHOT_ZIP_BYTES } from "./omeka-snapshot-zip.js";
import type { OmekaReadOptions, OmekaReadResult } from "./omeka-snapshot-read.js";
import { needsRunningServer } from "./running-server.js";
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
  /** The process ends with its answer (S-1462). */
  readonly endsWithAnswer?: boolean | undefined;
  /** One job at a time across servers (S-602). */
  readonly hold?: HoldImport;
  readonly files?: FileStore;
  /** Tells when a session ends while its upload arrives (S-060b); `staffApiRoutes` gives it. */
  readonly watchSession?: (session: FullSession, stop: () => void) => () => void;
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
  "fresh",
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
      if (
        code === "job_running" ||
        code === "running_elsewhere" ||
        code === "snapshot_exists" ||
        code === "copies_unanswered"
      ) {
        reply.status(409);
        return { error: code };
      }
      if (code === "file_too_large") {
        reply.status(413);
        return { error: "payload_too_large" };
      }
      if (code === "disk_full") {
        reply.status(507);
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
        const no = needsRunningServer(shared.endsWithAnswer, reply);
        if (no !== undefined) return no;
        return answer(reply, log)(await imports.startRead(context, body), 202);
      }),
    },
    {
      method: "POST",
      path: "/api/omeka-import/upload",
      upload: { maxBytes: MAX_SNAPSHOT_ZIP_BYTES },
      handler: signedIn("import", true, async (request, reply, { session, context }) => {
        recentSignIn(session);
        const no = needsRunningServer(shared.endsWithAnswer, reply);
        if (no !== undefined) return no;
        const upload = request.upload;
        if (upload === undefined) throw new Refusal(400, "bad_body");
        const replace = request.query.replace;
        if (replace !== undefined && replace !== "1") throw new Refusal(400, "bad_query");
        if (upload.declaredBytes === 0) throw new Refusal(400, "empty_file");
        const ended = new AbortController();
        const unwatch = shared.watchSession?.(session, () => {
          ended.abort();
        });
        try {
          const result = await imports.startUpload(context, {
            chunks: untilAborted(upload.chunks(), ended.signal),
            declaredBytes: upload.declaredBytes,
            replace: replace === "1",
          });
          if (ended.signal.aborted) throw new Refusal(401, "unauthenticated");
          return answer(reply, log)(result, 202);
        } finally {
          unwatch?.();
        }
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
      method: "PUT",
      path: "/api/omeka-import/copies",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["answers"], reply);
        if (extra !== undefined) return extra;
        return answer(reply, log)(await imports.saveCopies(context, body.answers));
      }),
    },
    {
      method: "POST",
      path: "/api/omeka-import/run",
      handler: signedIn("import", true, async (_request, reply, { session, context }) => {
        recentSignIn(session);
        if (shared.files === undefined) throw new Refusal(503, "files_unavailable");
        const no = needsRunningServer(shared.endsWithAnswer, reply);
        if (no !== undefined) return no;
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
