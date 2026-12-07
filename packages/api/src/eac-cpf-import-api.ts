/**
 * EAC-CPF import into a draft agent (T-136b, D-302):
 *
 * - `POST /api/eac-cpf/plan?template=<key>`: the file read and mapped,
 *   nothing written: the draft's title, type and fields, what the file had
 *   that isn't imported, relationships to link by hand, and likely
 *   duplicates among the authorities the person sees on the working site.
 * - `POST /api/eac-cpf?template=<key>`: the same, then one new draft record
 *   on the working site through the service's `createRecord`, with every
 *   check a hand-made record gets (who may make agents there, the template,
 *   the field checks). It never changes an existing record; a likely
 *   duplicate is said, not refused (staff decide, D-293).
 *
 * The body is the file (an upload, `application/octet-stream`), at most
 * `MAX_EAC_CPF_BYTES`; core's `readEacCpf` reads it safely. The file itself
 * isn't kept. Counted in the session's `import` bucket.
 */
import {
  MAX_EAC_CPF_BYTES,
  authorityNameKey,
  eacCpfToAgentDraft,
  isTemplateKey,
  readEacCpf,
} from "@oculus/core";
import type { RecordService, ServiceContext } from "@oculus/service";
import { Refusal } from "./errors.js";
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

/** How many likely duplicates are named, at most. */
const MAX_DUPLICATES = 10;

async function body(request: OculusRequest): Promise<Uint8Array> {
  const upload = request.upload;
  if (upload === undefined) throw new Refusal(400, "bad_body");
  if (upload.declaredBytes === 0) throw new Refusal(400, "empty_file");
  if (upload.declaredBytes !== undefined && upload.declaredBytes > MAX_EAC_CPF_BYTES) {
    throw new Refusal(413, "payload_too_large");
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of upload.chunks()) {
    size += chunk.byteLength;
    if (size > MAX_EAC_CPF_BYTES) throw new Refusal(413, "payload_too_large");
    parts.push(chunk);
  }
  if (size === 0) throw new Refusal(400, "empty_file");
  return Buffer.concat(parts, size);
}

/** EAC-CPF imports and checks running at once in this process, at most (S-188). */
export const EAC_CPF_IMPORTS_AT_ONCE = 2;

export function eacCpfImportApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  let running = 0;
  async function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
    if (running >= EAC_CPF_IMPORTS_AT_ONCE) throw new Refusal(503, "busy");
    running++;
    try {
      return await work();
    } finally {
      running--;
    }
  }

  /** The file read and mapped for the template, with likely duplicates; or a reply. */
  async function plan(request: OculusRequest, reply: OculusReply, context: ServiceContext) {
    const key = queryText(request, "template");
    if (key === undefined || !isTemplateKey(key)) throw new Refusal(400, "bad_query");
    const template = await service.readTemplate(context, key);
    if (!template.ok) return { reply: refused(template, reply, log) };
    if (!template.value.template.appliesTo.includes("agent")) {
      reply.status(422);
      return {
        reply: {
          error: "invalid",
          issues: [
            {
              path: ["template"],
              code: "template_wrong_kind",
              message: "Choose a template for people, families and organizations.",
            },
          ],
        },
      };
    }
    const read = readEacCpf(await body(request));
    if (!read.ok) {
      reply.status(422);
      return { reply: { error: "invalid", issues: read.issues } };
    }
    const draft = eacCpfToAgentDraft(read.value, template.value.template);
    // Likely duplicates: the same name key among the agents seen here,
    // searched by the key's own words (no honorifics).
    const keyOf = authorityNameKey(draft.title);
    const words = keyOf
      .split(" ")
      .filter((w) => w !== "")
      .slice(0, 3);
    const found = await service.listAuthorities(context, {
      kind: "agent",
      ...(words.length === 0 ? {} : { query: words.join(" ").slice(0, 200) }),
      limit: 100,
    });
    const duplicates =
      found.ok && keyOf !== ""
        ? found.value.authorities
            .filter((a) => authorityNameKey(a.title) === keyOf)
            .slice(0, MAX_DUPLICATES)
            .map((a) => ({ recordId: a.recordId, title: a.title }))
        : [];
    return { draft, version: read.value.version, duplicates, templateKey: key };
  }

  return [
    {
      method: "POST",
      path: "/api/eac-cpf/plan",
      upload: { maxBytes: MAX_EAC_CPF_BYTES },
      handler: signedIn("import", true, (request, reply, { context }) =>
        oneAtATime(async () => {
          const planned = await plan(request, reply, context);
          if ("reply" in planned) return planned.reply;
          return {
            version: planned.version,
            title: planned.draft.title,
            agentType: planned.draft.agentType,
            fields: planned.draft.fields,
            notices: planned.draft.notices,
            duplicates: planned.duplicates,
          };
        }),
      ),
    },
    {
      method: "POST",
      path: "/api/eac-cpf",
      upload: { maxBytes: MAX_EAC_CPF_BYTES },
      handler: signedIn("import", true, (request, reply, { context }) =>
        oneAtATime(async () => {
          const planned = await plan(request, reply, context);
          if ("reply" in planned) return planned.reply;
          const saved = await service.createRecord(context, {
            kind: "agent",
            agentType: planned.draft.agentType,
            title: planned.draft.title,
            templateKey: planned.templateKey,
            fields: planned.draft.fields,
          });
          if (!saved.ok) return refused(saved, reply, log);
          reply.status(201);
          return {
            recordId: saved.value.record.id,
            version: saved.value.version,
            notices: planned.draft.notices,
            duplicates: planned.duplicates,
          };
        }),
      ),
    },
  ];
}
