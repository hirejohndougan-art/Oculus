/**
 * PastPerfect import over HTTP (S-554, D-720), for system managers.
 *
 * - `GET /api/pastperfect-imports`: the working site's imports, with how
 *   much each made and how much an undo took back.
 * - `POST /api/pastperfect-imports/plan?head=N`: the files checked, nothing
 *   saved: what would be made, what is here already, what can't be made and
 *   why, and where every column goes. The body is the choices (JSON, N
 *   bytes) and the files after them (pastperfect-files.ts). `importId` is
 *   the import to run: the one these files were started with before, or new.
 * - `POST /api/pastperfect-imports/:id/run?head=N&stage=records|registers&after=N`:
 *   does some of the stage and answers where to go on (`next`), and what was
 *   refused. The same body again on every call: no file is kept here.
 * - `POST /api/pastperfect-imports/:id/undo`: takes back some, the newest
 *   first; `remaining` says how much is left to do.
 *
 * Saving and undoing need a recent sign-in. Counted in the session's
 * `import` bucket for a plan and its `write` one for each call after; one
 * import at a time in a process (S-188).
 */
import { newRecordId } from "@oculus/core";
import type { RecordService, ServiceContext, ServiceRefusal } from "@oculus/service";
import { Refusal } from "./errors.js";
import {
  MAX_PASTPERFECT_BYTES,
  MAX_PASTPERFECT_HEAD,
  readPastPerfectUpload,
} from "./pastperfect-files.js";
import { PastPerfectImport, undoPastPerfect } from "./pastperfect-import.js";
import type { RateBucket } from "./rate-limit.js";
import { batchLimitsFor } from "./record-batch.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  queryNumber,
  queryText,
  recentSignIn,
  refused,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
  readonly servingMode?: string | undefined;
}

const MOST = MAX_PASTPERFECT_BYTES + MAX_PASTPERFECT_HEAD;

async function uploadOf(request: OculusRequest) {
  const head = queryNumber(request, "head", MAX_PASTPERFECT_HEAD);
  const upload = request.upload;
  if (upload === undefined || head === undefined) throw new Refusal(400, "bad_body");
  if ((upload.declaredBytes ?? 0) > MOST) throw new Refusal(413, "payload_too_large");
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of upload.chunks()) {
    size += chunk.byteLength;
    if (size > MOST) throw new Refusal(413, "payload_too_large");
    parts.push(chunk);
  }
  return readPastPerfectUpload(Buffer.concat(parts, size), head);
}

export function pastPerfectImportApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const limits = batchLimitsFor(shared.servingMode);
  let running = false;
  async function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
    if (running) throw new Refusal(503, "busy");
    running = true;
    try {
      return await work();
    } finally {
      running = false;
    }
  }
  const no = (result: ServiceRefusal, reply: OculusReply): unknown => {
    if (result.issues.some((i) => i.code === "unknown_import")) throw new Refusal(404, "not_found");
    return refused(result, reply, log);
  };

  /** Who may import, before a byte of the files is read. */
  const listed = (context: ServiceContext) => service.listPastPerfectImports(context);

  return [
    {
      method: "GET",
      path: "/api/pastperfect-imports",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await listed(context);
        return result.ok ? { imports: result.value.imports } : no(result, reply);
      }),
    },
    {
      method: "POST",
      path: "/api/pastperfect-imports/plan",
      upload: { maxBytes: MOST },
      handler: signedIn("import", true, (request, reply, { context }) =>
        oneAtATime(async () => {
          const site = await listed(context);
          if (!site.ok) return no(site, reply);
          const upload = await uploadOf(request);
          // The same files begun before: the same import, gone on with.
          const before = site.value.imports.find(
            (i) => i.sha256 === upload.sha256 && i.undoneAt === null,
          );
          const steps =
            before === undefined
              ? undefined
              : await service.openPastPerfectImport(context, before.id, upload.sha256);
          if (steps?.ok === false) return no(steps, reply);
          const opened = await PastPerfectImport.open(
            service,
            context,
            upload,
            { today: site.value.today, repository: site.value.siteName },
            steps?.value ?? [],
          );
          if (!opened.ok) return no(opened, reply);
          const checked = await opened.value.check();
          if (!checked.ok) return no(checked, reply);
          return {
            importId: before?.id ?? newRecordId(),
            begun: before === undefined ? null : { startedAt: before.startedAt, made: before.made },
            files: upload.files,
            plan: checked.value,
          };
        }),
      ),
    },
    {
      method: "POST",
      path: "/api/pastperfect-imports/:id/run",
      upload: { maxBytes: MOST },
      handler: signedIn("write", true, (request, reply, { session, context }) =>
        oneAtATime(async () => {
          recentSignIn(session);
          const stage = queryText(request, "stage");
          if (stage !== "records" && stage !== "registers") throw new Refusal(400, "bad_query");
          const after = queryNumber(request, "after", 10_000_000) ?? 0;
          const site = await listed(context);
          if (!site.ok) return no(site, reply);
          const upload = await uploadOf(request);
          const id = request.params.id ?? "";
          const steps = await service.openPastPerfectImport(context, id, upload.sha256);
          if (!steps.ok) return no(steps, reply);
          const opened = await PastPerfectImport.open(
            service,
            context,
            upload,
            { today: site.value.today, repository: site.value.siteName },
            steps.value,
          );
          if (!opened.ok) return no(opened, reply);
          const done = await opened.value.run(id, stage, after, limits);
          return done.ok ? done.value : no(done, reply);
        }),
      ),
    },
    {
      method: "POST",
      path: "/api/pastperfect-imports/:id/undo",
      handler: signedIn("write", true, (request, reply, { session, context }) =>
        oneAtATime(async () => {
          recentSignIn(session);
          const extra = onlyKeys(objectBody(request), [], reply);
          if (extra) return extra;
          const done = await undoPastPerfect(service, context, request.params.id ?? "", limits);
          return done.ok ? done.value : no(done, reply);
        }),
      ),
    },
  ];
}
