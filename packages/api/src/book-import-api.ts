/**
 * MARC import of books over HTTP (T-149c, D-477): a MARCXML or `.mrc` file
 * of many bibliographic records, checked first and then made as draft
 * book records (objects) of the working site.
 *
 * - `POST /api/book-imports/plan?template=<key>[&type=<record type>]`: the
 *   file (an upload, at most `MAX_MARC_FILE_BYTES`) read and checked,
 *   nothing saved. The answer: how many would be made and refused, and for
 *   each record (at most `MAX_BOOKS_LISTED`) its title, whether it would be
 *   made, and why not or what was left out.
 * - `POST /api/book-imports?...[&skipRefused=1]`: the same file checked
 *   again, then each record made as a draft through the service's
 *   `createRecord`: every check, and the permission to make records there,
 *   of a hand-made record. Never published, never over an existing record.
 *   A recent sign-in; a file with refused records answers `409
 *   has_refused_records` unless `&skipRefused=1`; at most `MAX_BOOKS_SAVED`
 *   at once (`413 too_many_records`). Saved one by one: one the service
 *   refuses is reported and the rest go on. The same file saved on the site
 *   before, or stopped partway, is `409 same_file` unless `&again=1`
 *   (S-1461, import-once.ts); the plan says so too (`alreadySaved`).
 *
 * The template must apply to objects. Counted in the session's `import`
 * bucket; at most two run at once in a process. MARC's reader is its own
 * entry point (`@oculus/core/marc`), loaded only here (S-188b).
 */
import type { RecordService, ServiceContext } from "@oculus/service";
import { isTemplateKey } from "@oculus/core";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { queryText, recentSignIn, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

/** The largest upload, in bytes: core's `MAX_MARC_FILE_BYTES`. */
export const MAX_BOOK_FILE_BYTES = 4 * 2 ** 20;
/** The most records a plan lists. */
export const MAX_BOOKS_LISTED = 500;
/** The most records one request saves. */
export const MAX_BOOKS_SAVED = 500;
/** Imports and checks running at once in this process, at most. */
export const BOOK_IMPORTS_AT_ONCE = 2;

async function bytesOf(request: OculusRequest): Promise<Uint8Array> {
  const upload = request.upload;
  if (upload === undefined) throw new Refusal(400, "bad_body");
  if (upload.declaredBytes === 0) throw new Refusal(400, "empty_file");
  if (upload.declaredBytes !== undefined && upload.declaredBytes > MAX_BOOK_FILE_BYTES) {
    throw new Refusal(413, "payload_too_large");
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of upload.chunks()) {
    size += chunk.byteLength;
    if (size > MAX_BOOK_FILE_BYTES) throw new Refusal(413, "payload_too_large");
    parts.push(chunk);
  }
  if (size === 0) throw new Refusal(400, "empty_file");
  return Buffer.concat(parts, size);
}

export function bookImportApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  let running = 0;
  async function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
    if (running >= BOOK_IMPORTS_AT_ONCE) throw new Refusal(503, "busy");
    running++;
    try {
      return await work();
    } finally {
      running--;
    }
  }

  /** The file read and checked against the template, or a reply. */
  async function plan(request: OculusRequest, reply: OculusReply, context: ServiceContext) {
    const key = queryText(request, "template");
    if (key === undefined || !isTemplateKey(key)) throw new Refusal(400, "bad_query");
    const type = queryText(request, "type");
    if (type !== undefined && !isTemplateKey(type)) throw new Refusal(400, "bad_query");
    const read = await service.readTemplate(context, key);
    if (!read.ok) return { reply: refused(read, reply, log) };
    const template = read.value.template;
    if (!template.appliesTo.includes("object")) {
      reply.status(422);
      return {
        reply: {
          error: "invalid",
          issues: [
            {
              path: ["template"],
              code: "not_for_objects",
              message: "Books are objects: choose a template for objects.",
            },
          ],
        },
      };
    }
    const bytes = await bytesOf(request);
    const marc = await import("@oculus/core/marc");
    const records = marc.readMarcRecords(bytes);
    if (!records.ok) {
      reply.status(422);
      return { reply: { error: "invalid", issues: records.issues } };
    }
    const { sha256Of } = await import("./import-once.js");
    return {
      rows: marc.planBookImport(records.value, template),
      templateKey: template.key,
      type,
      sha256: sha256Of(bytes),
    };
  }

  return [
    {
      method: "POST",
      path: "/api/book-imports/plan",
      upload: { maxBytes: MAX_BOOK_FILE_BYTES },
      handler: signedIn("import", true, (request, reply, { context }) =>
        oneAtATime(async () => {
          const planned = await plan(request, reply, context);
          if ("reply" in planned) return planned.reply;
          const rows = planned.rows;
          const before = await service.spreadsheetFileSaved(context, planned.sha256);
          return {
            alreadySaved: before.ok ? before.value : null,
            wouldCreate: rows.filter((r) => r.status === "create").length,
            refused: rows.filter((r) => r.status === "refused").length,
            recordCount: rows.length,
            rows: rows.slice(0, MAX_BOOKS_LISTED).map((r) => ({
              record: r.record,
              status: r.status,
              ...(r.title === undefined ? {} : { title: r.title }),
              problems: r.problems,
            })),
          };
        }),
      ),
    },
    {
      method: "POST",
      path: "/api/book-imports",
      upload: { maxBytes: MAX_BOOK_FILE_BYTES },
      handler: signedIn("import", true, (request, reply, { session, context }) =>
        oneAtATime(async () => {
          // Many records at once: a recent sign-in, as other bulk changes.
          recentSignIn(session);
          const skipRefused = queryText(request, "skipRefused");
          if (skipRefused !== undefined && skipRefused !== "1") throw new Refusal(400, "bad_query");
          const again = queryText(request, "again");
          if (again !== undefined && again !== "1") throw new Refusal(400, "bad_query");
          const planned = await plan(request, reply, context);
          if ("reply" in planned) return planned.reply;
          const rows = planned.rows;
          const refusedCount = rows.filter((r) => r.status === "refused").length;
          const wouldCreate = rows.length - refusedCount;
          if (refusedCount > 0 && skipRefused !== "1") {
            reply.status(409);
            return { error: "has_refused_records", refused: refusedCount, wouldCreate };
          }
          if (wouldCreate > MAX_BOOKS_SAVED) {
            reply.status(413);
            return { error: "too_many_records", max: MAX_BOOKS_SAVED, wouldCreate };
          }
          // The same file imported here before, or partway: only when it is meant (S-1461).
          const { startSaving } = await import("./import-once.js");
          const once = await startSaving(
            service,
            context,
            planned.sha256,
            again === "1",
            reply,
            (result) => refused(result, reply, log),
          );
          if ("reply" in once) return once.reply;
          const { saving } = once;
          try {
            const saved: { record: number; recordId?: string; problems?: readonly string[] }[] = [];
            for (const row of rows) {
              if (row.status !== "create" || row.title === undefined) continue;
              const result = await service.createRecord(context, {
                kind: "object",
                title: row.title,
                templateKey: planned.templateKey,
                ...(planned.type === undefined ? {} : { recordTypeKey: planned.type }),
                fields: row.fields ?? {},
              });
              if (result.ok) {
                await saving.made();
                saved.push({ record: row.record, recordId: result.value.record.id });
                continue;
              }
              // Nobody may make records here: the plain refusal, nothing saved.
              if (saved.length === 0 && result.issues.some((i) => i.code === "not_permitted")) {
                return refused(result, reply, log);
              }
              saved.push({ record: row.record, problems: result.issues.map((i) => i.message) });
              if (result.issues.some((i) => i.code === "not_permitted")) break;
            }
            reply.status(201);
            return {
              created: saved.filter((s) => s.recordId !== undefined).length,
              skippedRefused: refusedCount,
              records: saved,
            };
          } finally {
            await saving.end();
          }
        }),
      ),
    },
  ];
}
