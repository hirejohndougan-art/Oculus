/**
 * MODS for staff (S-491b), the module loaded on first use:
 *
 * - `GET /api/records/:id/mods`: a record the person may view as MODS 3.8,
 *   a download, staff fields included where the template maps or cites a
 *   Dublin Core term for them (the public `/records/:id/mods` holds only
 *   what the public sees). Shares the EAD export's rate bucket.
 * - `POST /api/mods/plan?template=<key>[&kind=<kind>]`: a MODS file read and
 *   mapped by the template's fields' MODS citations, nothing written: the
 *   draft's title and fields and what wasn't imported.
 * - `POST /api/mods?template=<key>[&kind=<kind>]`: the same, then one new
 *   draft record on the working site through the service's `createRecord`,
 *   with every check a hand-made record gets. It never changes an existing
 *   record. Agents are imported as EAC-CPF (T-136b), not here.
 *
 * Uploads are the file itself, at most `MAX_MODS_BYTES`; the file isn't
 * kept. Counted in the session's `import` bucket.
 */
import {
  isDublinCoreTerm,
  isRecordKind,
  isTemplateKey,
  presetDublinCoreMapping,
  type DublinCoreEntry,
  type RecordId,
  type RecordKind,
} from "@oculus/core";
import type { RecordService, ServiceContext } from "@oculus/service";
import { Refusal } from "./errors.js";
import { fileReply } from "./file-replies.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { queryText, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

/** The largest MODS upload (the same as core's `MAX_MODS_BYTES`, kept here for the route table). */
const MAX_BYTES = 5 * 1024 * 1024;

/** MODS imports, checks and downloads running at once in this process, at most (S-188). */
export const MODS_AT_ONCE = 2;

async function body(request: OculusRequest): Promise<Uint8Array> {
  const upload = request.upload;
  if (upload === undefined) throw new Refusal(400, "bad_body");
  if (upload.declaredBytes === 0) throw new Refusal(400, "empty_file");
  if (upload.declaredBytes !== undefined && upload.declaredBytes > MAX_BYTES) {
    throw new Refusal(413, "payload_too_large");
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of upload.chunks()) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) throw new Refusal(413, "payload_too_large");
    parts.push(chunk);
  }
  if (size === 0) throw new Refusal(400, "empty_file");
  return Buffer.concat(parts, size);
}

function invalid(reply: OculusReply, path: string, code: string, message: string) {
  reply.status(422);
  return { error: "invalid", issues: [{ path: [path], code, message }] };
}

/** A stored or preset mapping's entries, read defensively. */
function entriesOf(mapping: unknown): DublinCoreEntry[] {
  if (typeof mapping !== "object" || mapping === null) return [];
  const entries = (mapping as { entries?: unknown }).entries;
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((e: unknown) => {
    if (typeof e !== "object" || e === null) return [];
    const { field, term } = e as { field?: unknown; term?: unknown };
    return typeof field === "string" && isDublinCoreTerm(term) ? [{ field, term }] : [];
  });
}

export function modsApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  let running = 0;
  async function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
    if (running >= MODS_AT_ONCE) throw new Refusal(503, "busy");
    running++;
    try {
      return await work();
    } finally {
      running--;
    }
  }

  async function plan(request: OculusRequest, reply: OculusReply, context: ServiceContext) {
    const key = queryText(request, "template");
    if (key === undefined || !isTemplateKey(key)) throw new Refusal(400, "bad_query");
    const askedKind = queryText(request, "kind");
    if (askedKind !== undefined && !isRecordKind(askedKind)) throw new Refusal(400, "bad_query");
    const template = await service.readTemplate(context, key);
    if (!template.ok) return { reply: refused(template, reply, log) };
    const mods = await import("@oculus/core/mods");
    const t = template.value.template;
    const kind: RecordKind | undefined =
      askedKind ?? t.appliesTo.find((k) => mods.MODS_IMPORT_KINDS.includes(k));
    if (
      kind === undefined ||
      !t.appliesTo.includes(kind) ||
      !mods.MODS_IMPORT_KINDS.includes(kind)
    ) {
      return {
        reply: invalid(
          reply,
          "template",
          "template_wrong_kind",
          "Choose a template for objects, archival units, digital assets, places or events.",
        ),
      };
    }
    const read = mods.readMods(await body(request));
    if (!read.ok) {
      reply.status(422);
      return { reply: { error: "invalid", issues: read.issues } };
    }
    const draft = mods.modsToDraft(read.value, t, kind);
    if (draft.title === "") {
      return { reply: invalid(reply, "title", "no_title", "The MODS file has no title.") };
    }
    return { draft, templateKey: key };
  }

  return [
    {
      method: "GET",
      path: "/api/records/:id/mods",
      handler: signedIn("ead", false, (request, reply, { context }) =>
        oneAtATime(async () => {
          const id = request.params.id as RecordId;
          const read = await service.readRecord(context, id);
          if (!read.ok) return refused(read, reply, log);
          const record = read.value.record;
          const template = await service.readTemplate(context, record.templateKey);
          if (!template.ok) return refused(template, reply, log);
          const stored = await service.readDublinCoreMapping(context, record.templateKey);
          const mods = await import("@oculus/core/mods");
          const entries =
            stored.ok && stored.value.version > 0
              ? entriesOf(stored.value.mapping)
              : entriesOf(presetDublinCoreMapping(record.templateKey));
          const values = mods.staffDublinCore(record, template.value.template, entries);
          const settings = await service.readEadSettings(context);
          const source = settings.ok ? settings.value.settings.agencyName : undefined;
          const made = mods.modsFromDublinCore(values, {
            recordedAt: record.createdAt,
            ...(source === undefined ? {} : { source }),
          });
          if (!made.ok) {
            reply.status(422);
            return { error: "invalid", issues: made.issues };
          }
          const bytes = Buffer.from(made.value, "utf8");
          return fileReply({
            body: bytes,
            size: bytes.byteLength,
            mediaType: "application/xml",
            fileName: `${id}-mods.xml`,
            disposition: "attachment",
          });
        }),
      ),
    },
    {
      method: "POST",
      path: "/api/mods/plan",
      upload: { maxBytes: MAX_BYTES },
      handler: signedIn("import", true, (request, reply, { context }) =>
        oneAtATime(async () => {
          const planned = await plan(request, reply, context);
          if ("reply" in planned) return planned.reply;
          const { draft } = planned;
          return {
            kind: draft.kind,
            title: draft.title,
            fields: draft.fields,
            ...(draft.mediaType === undefined ? {} : { mediaType: draft.mediaType }),
            notices: draft.notices,
          };
        }),
      ),
    },
    {
      method: "POST",
      path: "/api/mods",
      upload: { maxBytes: MAX_BYTES },
      handler: signedIn("import", true, (request, reply, { context }) =>
        oneAtATime(async () => {
          const planned = await plan(request, reply, context);
          if ("reply" in planned) return planned.reply;
          const { draft } = planned;
          const saved = await service.createRecord(context, {
            kind: draft.kind,
            title: draft.title,
            templateKey: planned.templateKey,
            fields: draft.fields,
            ...(draft.mediaType === undefined ? {} : { mediaType: draft.mediaType }),
            ...(draft.level === undefined ? {} : { level: draft.level }),
          });
          if (!saved.ok) return refused(saved, reply, log);
          reply.status(201);
          return {
            recordId: saved.value.record.id,
            version: saved.value.version,
            notices: draft.notices,
          };
        }),
      ),
    },
  ];
}
