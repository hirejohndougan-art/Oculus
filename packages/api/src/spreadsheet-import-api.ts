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
 * **ID numbers, files, boxes** (T-116). A new record's own ID number (and
 * the ones its fields show) is saved with it; a number a record here has is
 * refused in the check. `files` in a row's answer are the file names it
 * gives: the screen sends those files to the record afterwards, as a batch
 * upload does. With box or folder columns, `&place=<location ID>` says where
 * the boxes are and `&movedOn=YYYY-MM-DD` the day; the check says which
 * boxes would be made (`boxes`), a row whose box can't be used is refused,
 * and after the save the new records are placed in one go.
 *
 * **Saved columns** (D-646): `GET /api/spreadsheet-imports/mappings`, `PUT`
 * and `DELETE …/mappings/:id` (`{ name, templateKey, mapping,
 * expectedVersion }`; `?version=N`), the working site's.
 *
 * **Updating records already here** (spreadsheet-update.ts):
 * `POST …/updates/plan`, `POST …/updates`, `GET …/updates` and
 * `POST …/updates/:id/undo`.
 *
 * **The guided import** (T-186). `POST …/columns` reads a file's columns: a
 * few of their cells, what each fills by its heading, and what it may fill.
 * `POST …/names?mapping=` lists the names in term, place and record-link
 * columns with what each was matched to. The person's answers for them
 * travel with the file on the plans and the saves: `&answers=N` says the
 * first N bytes of the upload are JSON (core's `readSheetChoices`), the
 * spreadsheet after them; an address couldn't hold a thousand names. A
 * plan's `details` say which column each problem is in, and its `preview`
 * shows the first records as they will look.
 *
 * Nothing is evaluated: a cell is only ever text (core's parser). Counted in
 * the session's `import` bucket; at most two run at once in a process.
 */
import { createHash } from "node:crypto";
import type { RecordService, ServiceContext, ServiceRefusal } from "@oculus/service";
import type {
  SheetMatch,
  SheetMatches,
  SheetTable,
  SpreadsheetImportPlan,
} from "@oculus/core/spreadsheet-import";
import {
  identifierKey,
  isTemplateKey,
  issue,
  type ArchivalLevel,
  type FieldTemplate,
  type Issue,
} from "@oculus/core";
import { Refusal } from "./errors.js";
import { batchLimitsFor } from "./record-batch.js";
import type { RateBucket } from "./rate-limit.js";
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
  /** How Oculus is served (S-424): how many records one update call takes. */
  readonly servingMode?: string | undefined;
}

/** The largest upload, in bytes (a CSV of 5,000,000 characters, some of them multi-byte). */
export const MAX_SHEET_BYTES = 8 * 1024 * 1024;
/** The longest answers sent before a file (`&answers=`), in bytes. */
export const MAX_ANSWER_BYTES = 512 * 1024;
/** What an upload with answers may hold in all. */
const MAX_WITH_ANSWERS = MAX_SHEET_BYTES + MAX_ANSWER_BYTES;
/** How many new records a plan shows as they will look. */
const ROWS_PREVIEWED = 3;
/** The most rows a plan lists. */
export const MAX_ROWS_LISTED = 500;
/** The most rows one request saves. */
export const MAX_ROWS_SAVED = 500;
/** Imports and checks running at once in this process, at most (S-188). */
export const SHEET_IMPORTS_AT_ONCE = 2;
/** The longest `mapping` query, in characters, and the most entries and the longest target in it. */
const MAX_MAPPING_CHARS = 8000;

/**
 * The upload as CSV text: a UTF-8 CSV as sent, or an .xlsx workbook's first
 * sheet (or why not); its SHA-256; and the answers sent before it, unchecked.
 */
async function body(
  request: OculusRequest,
): Promise<
  | { readonly text: string; readonly sha256: string; readonly answers?: unknown }
  | { readonly issues: Issue[] }
> {
  const before = queryNumber(request, "answers", MAX_ANSWER_BYTES) ?? 0;
  const most = MAX_SHEET_BYTES + before;
  const upload = request.upload;
  if (upload === undefined) throw new Refusal(400, "bad_body");
  if (upload.declaredBytes === 0) throw new Refusal(400, "empty_file");
  if (upload.declaredBytes !== undefined && upload.declaredBytes > most) {
    throw new Refusal(413, "payload_too_large");
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of upload.chunks()) {
    size += chunk.byteLength;
    if (size > most) throw new Refusal(413, "payload_too_large");
    parts.push(chunk);
  }
  if (size <= before) throw new Refusal(400, "empty_file");
  const whole = Buffer.concat(parts, size);
  const bytes = whole.subarray(before);
  let answers: unknown;
  if (before > 0) {
    try {
      answers = JSON.parse(whole.toString("utf8", 0, before));
    } catch {
      throw new Refusal(400, "bad_query");
    }
  }
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const xlsx = await import("./xlsx-read.js");
  if (xlsx.looksLikeXlsx(bytes)) {
    // An Excel workbook: its first sheet as CSV text, nothing evaluated.
    try {
      return { text: xlsx.xlsxToCsv(bytes), sha256, answers };
    } catch (error) {
      if (error instanceof xlsx.XlsxError) {
        return { issues: [issue(["file"], error.code, error.message)] };
      }
      throw error;
    }
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), sha256, answers };
  } catch {
    throw new Refusal(422, "not_utf8");
  }
}

/** The kind of record the rows are, from the query. */
function kindOf(request: OculusRequest): "object" | "event" | "archival_unit" {
  const kind = queryText(request, "kind");
  if (kind !== "object" && kind !== "event" && kind !== "archival_unit") {
    throw new Refusal(400, "bad_query");
  }
  return kind;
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

/** Names matched per call to the service, at most (`MAX_SHEET_MATCH_TEXTS`). */
const LOOKUPS_PER_CALL = 1000;

interface Lookup {
  readonly ok: true;
  readonly found: ReadonlyMap<string, SheetMatch>;
}
type Refused = Extract<Awaited<ReturnType<RecordService["sheetMatches"]>>, { ok: false }>;

/** The records on the site that have these ID numbers (or are these record IDs), by `identifierKey`. */
export async function recordsNumbered(
  service: RecordService,
  context: ServiceContext,
  numbers: readonly string[],
  recordKinds?: readonly string[],
): Promise<Lookup | Refused> {
  const { sheetMatchKey } = await import("@oculus/core/spreadsheet-import");
  const byKey = new Map(numbers.map((n) => [identifierKey(n), n]));
  byKey.delete("");
  const texts = [...byKey.values()];
  const found = new Map<string, SheetMatch>();
  for (let i = 0; i < texts.length; i += LOOKUPS_PER_CALL) {
    const some = texts.slice(i, i + LOOKUPS_PER_CALL);
    const got = await service.sheetMatches(context, [
      {
        field: "number",
        kind: "record_link",
        numbersOnly: true,
        texts: some,
        ...(recordKinds === undefined ? {} : { recordKinds }),
      },
    ]);
    if (!got.ok) return got;
    const entries = new Map((got.value.number ?? []).map((e) => [e.key, e]));
    for (const text of some) {
      const entry = entries.get(sheetMatchKey(text));
      if (entry === undefined) continue;
      found.set(
        identifierKey(text),
        entry.ambiguous === true ? { ambiguous: true } : { value: entry.value ?? {} },
      );
    }
  }
  return { ok: true, found };
}

/** What the names in term, place and record-link columns match on the site, the person's own answers first. */
export async function namesMatched(
  service: RecordService,
  context: ServiceContext,
  table: SheetTable,
  template: FieldTemplate,
  mapping: Readonly<Record<string, string>>,
  choices?: SheetMatches,
): Promise<
  { readonly ok: true; readonly matches: Record<string, ReadonlyMap<string, SheetMatch>> } | Refused
> {
  const { sheetMatchNeeds } = await import("@oculus/core/spreadsheet-import");
  const matches = Object.create(null) as Record<string, ReadonlyMap<string, SheetMatch>>;
  const needs = sheetMatchNeeds(table, template, mapping);
  if (needs.length === 0) return { ok: true, matches };
  const found = await service.sheetMatches(context, needs);
  if (!found.ok) return found;
  for (const [field, entries] of Object.entries(found.value)) {
    matches[field] = new Map(
      entries.map((e): [string, SheetMatch] => [
        e.key,
        e.ambiguous === true ? { ambiguous: true } : { value: e.value ?? {} },
      ]),
    );
  }
  for (const [field, answers] of Object.entries(choices ?? {})) {
    matches[field] = new Map([...(matches[field] ?? []), ...answers]);
  }
  return { ok: true, matches };
}

/** The place and day for box and folder columns, from the query. */
export function placingOf(request: OculusRequest): {
  readonly placeId?: string;
  readonly movedOn?: string;
} {
  const placeId = queryText(request, "place");
  const movedOn = queryText(request, "movedOn");
  return {
    ...(placeId === undefined ? {} : { placeId }),
    ...(movedOn === undefined ? {} : { movedOn }),
  };
}

/** What a check says of the boxes: the ones it would make, or that a place and a day are needed first. */
export interface BoxesPlanned {
  readonly placeNeeded: boolean;
  readonly made: readonly string[];
}

export function spreadsheetImportApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const limits = batchLimitsFor(shared.servingMode);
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

  /** The uploaded file as a table, or a reply. */
  async function tableOf(request: OculusRequest, reply: OculusReply, template: FieldTemplate) {
    const read = await body(request);
    const issues = "issues" in read ? read.issues : undefined;
    if ("text" in read) {
      const { parseCsv, readSheetChoices } = await import("@oculus/core/spreadsheet-import");
      const table = parseCsv(read.text);
      const choices = readSheetChoices(read.answers ?? {}, template);
      if (table.ok && choices.ok) {
        return { table: table.value, sha256: read.sha256, choices: choices.value };
      }
      reply.status(422);
      return {
        reply: {
          error: "invalid",
          issues: [...(table.ok ? [] : table.issues), ...(choices.ok ? [] : choices.issues)],
        },
      };
    }
    reply.status(422);
    return { reply: { error: "invalid", issues } };
  }

  /** What an update's plan and save both start from: the file, the template, the kind and the columns. */
  async function updateRequest(
    request: OculusRequest,
    reply: OculusReply,
    context: ServiceContext,
  ) {
    const got = await templateOf(request, reply, context);
    if ("reply" in got) return { reply: got.reply };
    const kind = kindOf(request);
    const asked = mappingOf(request);
    const read = await tableOf(request, reply, got.template);
    if ("reply" in read) return { reply: read.reply };
    const { suggestSheetMapping } = await import("@oculus/core/spreadsheet-import");
    return {
      input: {
        table: read.table,
        template: got.template,
        kind,
        mapping: asked ?? suggestSheetMapping(read.table.header, got.template, "update"),
        suggested: asked === undefined,
        placing: placingOf(request),
        choices: read.choices,
      },
    };
  }

  /** When this file was saved as drafts on the working site before, or null (also when that can't be told). */
  async function alreadySaved(context: ServiceContext, sha256: string) {
    const seen = await service.spreadsheetFileSaved(context, sha256);
    return seen.ok ? seen.value : null;
  }

  /**
   * The rows' boxes and folders checked where they would go: a row whose
   * box can't be used is refused, in the check rather than after its record
   * is made. Without a place or a day yet, the check only says one is needed.
   */
  async function planBoxes(
    context: ServiceContext,
    plan: SpreadsheetImportPlan,
    { placeId, movedOn }: ReturnType<typeof placingOf>,
  ): Promise<{ plan: SpreadsheetImportPlan; boxes?: BoxesPlanned } | ServiceRefusal> {
    const boxed = plan.rows.filter((r) => r.container !== undefined).slice(0, MAX_ROWS_SAVED);
    if (boxed.length === 0) return { plan };
    if (placeId === undefined || movedOn === undefined) {
      return { plan, boxes: { placeNeeded: true, made: [] } };
    }
    const checked = await service.placeFromSheet(context, {
      placeId,
      movedOn,
      apply: false,
      items: boxed.map((r) => ({ recordId: null, text: r.container })),
    });
    if (!checked.ok) return checked;
    const problems = new Map(
      checked.value.items.flatMap((item, i) =>
        item.outcome === "unplaced"
          ? [[boxed[i]?.row, `${boxed[i]?.container ?? ""}: ${item.message}.`] as const]
          : [],
      ),
    );
    const boxes = { placeNeeded: false, made: checked.value.made };
    if (problems.size === 0) return { plan, boxes };
    const rows = plan.rows.map((r) => {
      const problem = problems.get(r.row);
      return problem === undefined
        ? r
        : {
            row: r.row,
            status: "refused" as const,
            title: r.title,
            problems: [problem],
            details: [{ message: problem, about: "container:box" }],
          };
    });
    return {
      plan: {
        ...plan,
        rows,
        wouldCreate: plan.wouldCreate - problems.size,
        refused: plan.refused + problems.size,
      },
      boxes,
    };
  }

  /** The file read and checked, or a reply. */
  async function plan(request: OculusRequest, reply: OculusReply, context: ServiceContext) {
    const got = await templateOf(request, reply, context);
    if ("reply" in got) return { reply: got.reply };
    const { template } = got;
    const kind = kindOf(request);
    const level = queryText(request, "level");
    const type = queryText(request, "type");
    if (type !== undefined && !isTemplateKey(type)) throw new Refusal(400, "bad_query");
    const asked = mappingOf(request);
    const read = await tableOf(request, reply, template);
    if ("reply" in read) return { reply: read.reply };
    const { table } = read;
    const sheet = await import("@oculus/core/spreadsheet-import");
    const mapping = asked ?? sheet.suggestSheetMapping(table.header, template);
    // Names in term, place and record-link columns, looked up on the site first.
    const named = await namesMatched(service, context, table, template, mapping, read.choices);
    if (!named.ok) return { reply: refused(named, reply, log) };
    const types = await service.listIdentifierTypes(context);
    if (!types.ok) return { reply: refused(types, reply, log) };
    const options = {
      organizationId: template.organizationId,
      template,
      kind,
      ...(type === undefined ? {} : { recordTypeKey: type }),
      ...(level === undefined ? {} : { level: level as ArchivalLevel }),
      mapping,
      matches: named.matches,
      numberTypes: types.value.map((t) => t.type),
    } as const;
    let planned = sheet.planSpreadsheetImport(table, options);
    // Numbers a record here already has: its row is refused, never made twice.
    const numbers = planned.ok
      ? planned.value.rows.flatMap((r) => (r.numbers ?? []).map((n) => n.value))
      : [];
    if (numbers.length > 0) {
      const held = await recordsNumbered(service, context, numbers);
      if (!held.ok) return { reply: refused(held, reply, log) };
      if (held.found.size > 0) {
        const numbersInUse = new Map(
          [...held.found].map(([key, m]): [string, string] => [
            key,
            "value" in m && typeof m.value.label === "string" ? m.value.label : "more than one",
          ]),
        );
        planned = sheet.planSpreadsheetImport(table, { ...options, numbersInUse });
      }
    }
    if (!planned.ok) {
      reply.status(422);
      // With the columns, so the person can say what each fills.
      return {
        reply: { error: "invalid", issues: planned.issues, header: table.header, mapping },
      };
    }
    const placing = placingOf(request);
    const boxed = await planBoxes(context, planned.value, placing);
    if ("ok" in boxed) return { reply: refused(boxed, reply, log) };
    return {
      header: table.header,
      mapping,
      suggested: asked === undefined,
      plan: boxed.plan,
      boxes: boxed.boxes,
      placing,
      template,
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
      path: "/api/spreadsheet-imports/columns",
      upload: { maxBytes: MAX_SHEET_BYTES },
      handler: signedIn("write", true, (request, reply, { context }) =>
        oneAtATime(async () => {
          const got = await templateOf(request, reply, context);
          if ("reply" in got) return got.reply;
          const mode = queryText(request, "mode") ?? "create";
          if (mode !== "create" && mode !== "update") throw new Refusal(400, "bad_query");
          const read = await tableOf(request, reply, got.template);
          if ("reply" in read) return read.reply;
          const { sheetColumns } = await import("@oculus/core/spreadsheet-import");
          return {
            columns: sheetColumns(read.table, got.template, mode),
            rowCount: read.table.rows.length,
          };
        }),
      ),
    },
    {
      method: "POST",
      path: "/api/spreadsheet-imports/names",
      upload: { maxBytes: MAX_SHEET_BYTES },
      handler: signedIn("write", true, (request, reply, { context }) =>
        oneAtATime(async () => {
          const got = await templateOf(request, reply, context);
          if ("reply" in got) return got.reply;
          const mapping = mappingOf(request);
          if (mapping === undefined) throw new Refusal(400, "bad_query");
          const read = await tableOf(request, reply, got.template);
          if ("reply" in read) return read.reply;
          const named = await namesMatched(service, context, read.table, got.template, mapping);
          if (!named.ok) return refused(named, reply, log);
          const { MAX_SHEET_MATCH_TEXTS, sheetNames } =
            await import("@oculus/core/spreadsheet-import");
          const names = sheetNames(read.table, got.template, mapping, named.matches);
          return { names, cut: names.length >= MAX_SHEET_MATCH_TEXTS };
        }),
      ),
    },
    {
      method: "POST",
      path: "/api/spreadsheet-imports/plan",
      upload: { maxBytes: MAX_WITH_ANSWERS },
      handler: signedIn("import", true, (request, reply, { context }) =>
        oneAtATime(async () => {
          const planned = await plan(request, reply, context);
          if ("reply" in planned) return planned.reply;
          const p = planned.plan;
          const { sheetRowPreview } = await import("@oculus/core/spreadsheet-import");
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
            rows: p.rows.slice(0, MAX_ROWS_LISTED).map((r) => ({
              row: r.row,
              status: r.status,
              title: r.title,
              problems: r.problems,
              ...(r.details.length === 0 ? {} : { details: r.details }),
              ...(r.files === undefined ? {} : { files: r.files }),
            })),
            preview: p.rows
              .filter((r) => r.status === "create")
              .slice(0, ROWS_PREVIEWED)
              .map((r) => sheetRowPreview(r, planned.template)),
            limit: MAX_ROWS_SAVED,
            ...(planned.boxes === undefined ? {} : { boxes: planned.boxes }),
            alreadySaved: await alreadySaved(context, planned.sha256),
          };
        }),
      ),
    },
    {
      method: "POST",
      path: "/api/spreadsheet-imports",
      upload: { maxBytes: MAX_WITH_ANSWERS },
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
          if (planned.boxes?.placeNeeded === true) {
            reply.status(422);
            return {
              error: "invalid",
              issues: [
                issue(
                  ["place"],
                  "place_required",
                  "Choose the place the boxes are in and the day, or skip the box and folder columns.",
                ),
              ],
            };
          }
          // The same file saved here before, or partway: only when the person says it is meant.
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
            const saved: {
              row: number;
              recordId?: string;
              problems?: readonly string[];
              files?: readonly string[];
            }[] = [];
            const boxed: { at: number; recordId: string; text: string }[] = [];
            for (const row of p.rows) {
              if (row.record === undefined) continue;
              const r = row.record;
              // The service makes the ID and the times; everything else is the plan's, checked again.
              const result = await service.createRecord(
                context,
                {
                  kind: r.kind,
                  title: r.title,
                  templateKey: r.templateKey,
                  ...(r.recordTypeKey === undefined ? {} : { recordTypeKey: r.recordTypeKey }),
                  ...(r.kind === "archival_unit" ? { level: r.level } : {}),
                  fields: r.fields,
                },
                row.numbers === undefined
                  ? {}
                  : {
                      identifiers: {
                        current: row.numbers.map((n, i) => ({ ...n, primary: i === 0 })),
                        former: [],
                      },
                    },
              );
              if (result.ok) {
                await saving.made();
                const recordId = result.value.record.id;
                const problems: string[] = [];
                // Its own position on a map (S-493b), set on the new draft.
                if (row.position !== undefined) {
                  const placed = await service.setRecordPosition(context, recordId, {
                    position: row.position,
                  });
                  if (!placed.ok) problems.push(...placed.issues.map((i) => i.message));
                }
                if (row.container !== undefined) {
                  boxed.push({ at: saved.length, recordId, text: row.container });
                }
                saved.push({
                  row: row.row,
                  recordId,
                  ...(problems.length === 0 ? {} : { problems }),
                  ...(row.files === undefined ? {} : { files: row.files }),
                });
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
            if (boxed.length > 0) {
              // All of them in one save of the storage; the drafts stand whatever it answers.
              const placed = await service.placeFromSheet(context, {
                ...planned.placing,
                apply: true,
                items: boxed.map(({ recordId, text }) => ({ recordId, text })),
              });
              boxed.forEach(({ at, text }, i) => {
                const item = placed.ok ? placed.value.items[i] : undefined;
                const why = placed.ok
                  ? item?.outcome === "unplaced"
                    ? item.message
                    : undefined
                  : (placed.issues[0]?.message ?? "");
                const row = saved[at];
                if (why === undefined || row === undefined) return;
                const said = `It was saved, but not put in ${text}: ${why}`;
                saved[at] = { ...row, problems: [...(row.problems ?? []), said] };
              });
            }
            const created = saved.filter((s) => s.recordId !== undefined).length;
            reply.status(201);
            return {
              created,
              skippedRefused: p.refused,
              rows: saved,
            };
          } finally {
            await saving.end();
          }
        }),
      ),
    },
    {
      method: "GET",
      path: "/api/spreadsheet-imports/mappings",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listSheetMappings(context);
        return result.ok ? { mappings: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/spreadsheet-imports/mappings/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["name", "templateKey", "mapping", "expectedVersion"], reply);
        if (extra) return extra;
        const result = await service.saveSheetMapping(context, request.params.id ?? "", body);
        if (!result.ok) return refused(result, reply, log);
        if (result.value.version === 1) reply.status(201);
        return { mapping: result.value };
      }),
    },
    {
      method: "DELETE",
      path: "/api/spreadsheet-imports/mappings/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const version = queryNumber(request, "version", 2 ** 31 - 2);
        const result = await service.deleteSheetMapping(context, request.params.id ?? "", version);
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.status(204);
        return undefined;
      }),
    },
    {
      method: "GET",
      path: "/api/spreadsheet-imports/updates",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listSheetUpdates(context);
        return result.ok ? { updates: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/spreadsheet-imports/updates/plan",
      upload: { maxBytes: MAX_WITH_ANSWERS },
      handler: signedIn("write", true, (request, reply, { context }) =>
        oneAtATime(async () => {
          const got = await updateRequest(request, reply, context);
          if ("reply" in got) return got.reply;
          const after = queryNumber(request, "after", 1_000_000) ?? 0;
          const { planUpdate } = await import("./spreadsheet-update.js");
          const planned = await planUpdate(service, context, got.input, after, limits);
          if (planned.ok) return planned.value;
          if (planned.issues.every((i) => i.path[0] === "mapping")) {
            const { table, mapping } = got.input;
            reply.status(422);
            return { error: "invalid", issues: planned.issues, header: table.header, mapping };
          }
          return refused(planned, reply, log);
        }),
      ),
    },
    {
      method: "POST",
      path: "/api/spreadsheet-imports/updates",
      upload: { maxBytes: MAX_WITH_ANSWERS },
      handler: signedIn("write", true, (request, reply, { session, context }) =>
        oneAtATime(async () => {
          recentSignIn(session);
          const { applyUpdate, readRowVersions } = await import("./spreadsheet-update.js");
          const rows = readRowVersions(queryText(request, "rows"), limits.perCall);
          const run = queryText(request, "run");
          if (rows === undefined || run === undefined) throw new Refusal(400, "bad_query");
          const got = await updateRequest(request, reply, context);
          if ("reply" in got) return got.reply;
          const fileName = sheetFileName(queryText(request, "file"));
          const done = await applyUpdate(
            service,
            context,
            got.input,
            { rows, run, fileName },
            limits,
          );
          return done.ok ? done.value : refused(done, reply, log);
        }),
      ),
    },
    {
      method: "POST",
      path: "/api/spreadsheet-imports/updates/:id/undo",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        recentSignIn(session);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["movedOn", "after", "confirmPublic"], reply);
        if (extra) return extra;
        const { undoUpdate } = await import("./spreadsheet-update.js");
        const done = await undoUpdate(service, context, request.params.id ?? "", body, limits);
        if (!done.ok) {
          missing(done);
          return refused(done, reply, log);
        }
        return done.value;
      }),
    },
  ];
}

/** Saved columns or an update that isn't there (or isn't the person's): 404. */
function missing(result: ServiceRefusal): void {
  if (result.issues.some((i) => i.code === "unknown_mapping" || i.code === "unknown_update")) {
    throw new Refusal(404, "not_found");
  }
}

/** The spreadsheet's name as the change log says it: one short line, no folders. */
function sheetFileName(text: string | undefined): string {
  const name = (text ?? "")
    .split(/[\\/]/)
    .pop()
    ?.replace(/[\p{Cc}\s]+/gu, " ")
    .trim()
    .slice(0, 200);
  return name === undefined || name === "" ? "spreadsheet" : name;
}
