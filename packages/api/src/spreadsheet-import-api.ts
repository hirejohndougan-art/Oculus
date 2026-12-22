/**
 * Spreadsheet import over HTTP (T-116, D-378): a CSV, or an Excel workbook
 * (.xlsx, its first sheet, read by xlsx-read.ts), with one row per record,
 * checked first and then saved as drafts.
 *
 * - `GET /api/spreadsheet-imports/template?template=<key>`: the heading row
 *   of a template spreadsheet (`{ heading }`, CSV text), for staff to
 *   download and fill in.
 * - `POST /api/spreadsheet-imports/plan?template=<key>&kind=<kind>`: the file
 *   (an upload, at most `MAX_SHEET_BYTES`) read and checked, nothing saved.
 *   `kind` is `object`, `event` or `archival_unit` (then `&level=`), `&type=`
 *   is an optional record type key, and `&mapping=` (JSON, column heading to
 *   `title` or a field key) the staff's mapping; left out, the headings that
 *   match a field are mapped (`suggested: true`). The answer: the header, the
 *   mapping used, the columns skipped, and for each row (at most
 *   `MAX_ROWS_LISTED`) whether it would be made or refused and why.
 * - `POST /api/spreadsheet-imports?...`: the same file checked again, then
 *   each row made as a draft through the service's `createRecord`: every
 *   check, and the permission to make records there, of a hand-made record.
 *   Never published, never over an existing record. It needs a recent
 *   sign-in, refuses a file with refused rows (`409 has_refused_rows`)
 *   unless `&skipRefused=1`, and at most `MAX_ROWS_SAVED` rows at once
 *   (`413 too_many_rows`). Rows are saved one by one, so one that the
 *   database refuses is reported and the rest go on; the answer lists each
 *   row's new record ID or why not. The same file (by SHA-256) saved on
 *   the site before is refused (`409 same_file`, with when and how many)
 *   unless `&again=1`; the plan says so too (`alreadySaved`).
 *
 * Names in term, place and record-link columns (T-116 part) are looked up
 * on the working site first (the service's `sheetMatches`) and the check
 * uses what was found: a term or place already used in that field, or the
 * one record a link's title, ID number or record ID names.
 *
 * Nothing is evaluated: a cell is only ever text (core's parser). Counted in
 * the session's `import` bucket; at most two run at once in a process.
 */
import { createHash } from "node:crypto";
import type { RecordService, ServiceContext } from "@oculus/service";
import type { SheetMatch } from "@oculus/core/spreadsheet-import";
import { isTemplateKey, issue, type ArchivalLevel, type Issue } from "@oculus/core";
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

/** The largest upload, in bytes (a CSV of 5,000,000 characters, some of them multi-byte). */
export const MAX_SHEET_BYTES = 8 * 1024 * 1024;
/** The most rows a plan lists. */
export const MAX_ROWS_LISTED = 500;
/** The most rows one request saves. */
export const MAX_ROWS_SAVED = 500;
/** Imports and checks running at once in this process, at most (S-188). */
export const SHEET_IMPORTS_AT_ONCE = 2;
/** The longest `mapping` query, in characters, and the most entries and the longest target in it. */
const MAX_MAPPING_CHARS = 8000;

/** The upload as CSV text: a UTF-8 CSV as sent, or an .xlsx workbook's first sheet (or why not); and its SHA-256. */
async function body(
  request: OculusRequest,
): Promise<{ readonly text: string; readonly sha256: string } | { readonly issues: Issue[] }> {
  const upload = request.upload;
  if (upload === undefined) throw new Refusal(400, "bad_body");
  if (upload.declaredBytes === 0) throw new Refusal(400, "empty_file");
  if (upload.declaredBytes !== undefined && upload.declaredBytes > MAX_SHEET_BYTES) {
    throw new Refusal(413, "payload_too_large");
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of upload.chunks()) {
    size += chunk.byteLength;
    if (size > MAX_SHEET_BYTES) throw new Refusal(413, "payload_too_large");
    parts.push(chunk);
  }
  if (size === 0) throw new Refusal(400, "empty_file");
  const bytes = Buffer.concat(parts, size);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const xlsx = await import("./xlsx-read.js");
  if (xlsx.looksLikeXlsx(bytes)) {
    // An Excel workbook: its first sheet as CSV text, nothing evaluated.
    try {
      return { text: xlsx.xlsxToCsv(bytes), sha256 };
    } catch (error) {
      if (error instanceof xlsx.XlsxError) {
        return { issues: [issue(["file"], error.code, error.message)] };
      }
      throw error;
    }
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), sha256 };
  } catch {
    throw new Refusal(422, "not_utf8");
  }
}

function mappingOf(request: OculusRequest): Record<string, string> | undefined {
  const text = queryText(request, "mapping");
  if (text === undefined) return undefined;
  if (text.length > MAX_MAPPING_CHARS) throw new Refusal(400, "bad_query");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Refusal(400, "bad_query");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Refusal(400, "bad_query");
  }
  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.length > 100) throw new Refusal(400, "bad_query");
  const mapping: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [heading, target] of entries) {
    if (typeof target !== "string" || target.length > 200) throw new Refusal(400, "bad_query");
    mapping[heading] = target;
  }
  return mapping;
}

export function spreadsheetImportApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  let running = 0;
  async function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
    if (running >= SHEET_IMPORTS_AT_ONCE) throw new Refusal(503, "busy");
    running++;
    try {
      return await work();
    } finally {
      running--;
    }
  }

  async function templateOf(request: OculusRequest, reply: OculusReply, context: ServiceContext) {
    const key = queryText(request, "template");
    if (key === undefined || !isTemplateKey(key)) throw new Refusal(400, "bad_query");
    const read = await service.readTemplate(context, key);
    return read.ok ? { template: read.value.template } : { reply: refused(read, reply, log) };
  }

  /** When this file was saved as drafts on the working site before, or null (also when that can't be told). */
  async function alreadySaved(context: ServiceContext, sha256: string) {
    const seen = await service.spreadsheetFileSaved(context, sha256);
    return seen.ok ? seen.value : null;
  }

  /** The file read and checked, or a reply. */
  async function plan(request: OculusRequest, reply: OculusReply, context: ServiceContext) {
    const got = await templateOf(request, reply, context);
    if ("reply" in got) return { reply: got.reply };
    const { template } = got;
    const kind = queryText(request, "kind");
    if (kind !== "object" && kind !== "event" && kind !== "archival_unit") {
      throw new Refusal(400, "bad_query");
    }
    const level = queryText(request, "level");
    const type = queryText(request, "type");
    if (type !== undefined && !isTemplateKey(type)) throw new Refusal(400, "bad_query");
    const asked = mappingOf(request);
    const read = await body(request);
    if ("issues" in read) {
      reply.status(422);
      return { reply: { error: "invalid", issues: read.issues } };
    }
    const sheet = await import("@oculus/core/spreadsheet-import");
    const table = sheet.parseCsv(read.text);
    if (!table.ok) {
      reply.status(422);
      return { reply: { error: "invalid", issues: table.issues } };
    }
    const mapping = asked ?? sheet.suggestSheetMapping(table.value.header, template);
    // Names in term, place and record-link columns, looked up on the site first.
    const needs = sheet.sheetMatchNeeds(table.value, template, mapping);
    const matches: Record<string, ReadonlyMap<string, SheetMatch>> = Object.create(null) as Record<
      string,
      ReadonlyMap<string, SheetMatch>
    >;
    if (needs.length > 0) {
      const found = await service.sheetMatches(context, needs);
      if (!found.ok) return { reply: refused(found, reply, log) };
      for (const [field, entries] of Object.entries(found.value)) {
        matches[field] = new Map(
          entries.map((e): [string, SheetMatch] => [
            e.key,
            e.ambiguous === true ? { ambiguous: true } : { value: e.value ?? {} },
          ]),
        );
      }
    }
    const planned = sheet.planSpreadsheetImport(table.value, {
      organizationId: template.organizationId,
      template,
      kind,
      ...(type === undefined ? {} : { recordTypeKey: type }),
      ...(level === undefined ? {} : { level: level as ArchivalLevel }),
      mapping,
      matches,
    });
    if (!planned.ok) {
      reply.status(422);
      return { reply: { error: "invalid", issues: planned.issues } };
    }
    return {
      header: table.value.header,
      mapping,
      suggested: asked === undefined,
      plan: planned.value,
      templateKey: template.key,
      kind,
      type,
      sha256: read.sha256,
    };
  }

  return [
    {
      method: "GET",
      path: "/api/spreadsheet-imports/template",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const got = await templateOf(request, reply, context);
        if ("reply" in got) return got.reply;
        const sheet = await import("@oculus/core/spreadsheet-import");
        return { heading: sheet.templateSheetHeading(got.template) };
      }),
    },
    {
      method: "POST",
      path: "/api/spreadsheet-imports/plan",
      upload: { maxBytes: MAX_SHEET_BYTES },
      handler: signedIn("import", true, (request, reply, { context }) =>
        oneAtATime(async () => {
          const planned = await plan(request, reply, context);
          if ("reply" in planned) return planned.reply;
          const p = planned.plan;
          return {
            header: planned.header,
            mapping: planned.mapping,
            suggested: planned.suggested,
            wouldCreate: p.wouldCreate,
            refused: p.refused,
            rowCount: p.rows.length,
            skippedColumns: p.skippedColumns,
            formulaLike: p.formulaLike.slice(0, 200),
            truncated: p.truncated,
            rows: p.rows
              .slice(0, MAX_ROWS_LISTED)
              .map((r) => ({ row: r.row, status: r.status, title: r.title, problems: r.problems })),
            alreadySaved: await alreadySaved(context, planned.sha256),
          };
        }),
      ),
    },
    {
      method: "POST",
      path: "/api/spreadsheet-imports",
      upload: { maxBytes: MAX_SHEET_BYTES },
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
          const p = planned.plan;
          if (p.refused > 0 && skipRefused !== "1") {
            reply.status(409);
            return { error: "has_refused_rows", refused: p.refused, wouldCreate: p.wouldCreate };
          }
          if (p.wouldCreate > MAX_ROWS_SAVED) {
            reply.status(413);
            return { error: "too_many_rows", max: MAX_ROWS_SAVED, wouldCreate: p.wouldCreate };
          }
          // The same file saved here before: only when the person says it is meant.
          const before = await service.spreadsheetFileSaved(context, planned.sha256);
          if (!before.ok) return refused(before, reply, log);
          if (before.value !== null && again !== "1") {
            reply.status(409);
            return { error: "same_file", ...before.value };
          }
          const saved: {
            row: number;
            recordId?: string;
            problems?: readonly string[];
          }[] = [];
          for (const row of p.rows) {
            if (row.record === undefined) continue;
            const r = row.record;
            // The service makes the ID and the times; everything else is the plan's, checked again.
            const result = await service.createRecord(context, {
              kind: r.kind,
              title: r.title,
              templateKey: r.templateKey,
              ...(r.recordTypeKey === undefined ? {} : { recordTypeKey: r.recordTypeKey }),
              ...(r.kind === "archival_unit" ? { level: r.level } : {}),
              fields: r.fields,
            });
            if (result.ok) {
              const recordId = result.value.record.id;
              // Its own position on a map (S-493b), set on the new draft.
              if (row.position !== undefined) {
                const placed = await service.setRecordPosition(context, recordId, {
                  position: row.position,
                });
                if (!placed.ok) {
                  saved.push({
                    row: row.row,
                    recordId,
                    problems: placed.issues.map((i) => i.message),
                  });
                  continue;
                }
              }
              saved.push({ row: row.row, recordId });
              continue;
            }
            // Nobody may make records here: the plain refusal, nothing saved.
            if (saved.length === 0 && result.issues.some((i) => i.code === "not_permitted")) {
              return refused(result, reply, log);
            }
            const problems = result.issues.map((i) => i.message);
            saved.push({ row: row.row, problems });
            // Nobody may make records here: the rest would say the same.
            if (result.issues.some((i) => i.code === "not_permitted")) break;
          }
          const created = saved.filter((s) => s.recordId !== undefined).length;
          if (created > 0) {
            // Noted for the same-file guard; the drafts stand whatever this answers.
            await service.noteSpreadsheetFile(context, planned.sha256, created);
          }
          reply.status(201);
          return {
            created,
            skippedRefused: p.refused,
            rows: saved,
          };
        }),
      ),
    },
  ];
}
