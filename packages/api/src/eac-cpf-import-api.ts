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
 * **Functions** (S-635, D-683). The plan names the file's functions told
 * with dates or a description (`functions`), each with the record here that
 * already has its name, and the template their own records would follow
 * (`functionTemplate`: one for events with `carried_out_by`). With
 * `?functions=<that key>` the import also makes a draft of each that isn't
 * here yet, carried out by the new agent, through the same `createRecord`;
 * one that is refused is said (`functionProblems`), and the rest stay.
 * Without it they are only names in the agent's own field, as before.
 *
 * The body is the file (an upload, `application/octet-stream`), at most
 * `MAX_EAC_CPF_BYTES`; core's `readEacCpf` reads it safely. The file itself
 * isn't kept. Counted in the session's `import` bucket.
 */
import {
  MAX_EAC_CPF_BYTES,
  MAX_EAC_CPF_FUNCTIONS,
  authorityNameKey,
  eacCpfFunctionDrafts,
  eacCpfToAgentDraft,
  isFunctionTemplate,
  isTemplateKey,
  readEacCpf,
  type FieldTemplate,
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

/** Stands in for the agent while a file is only planned: the names are all that is read. */
const NO_AGENT = { id: "", title: "" };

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
    const wanted = queryText(request, "functions");
    if (wanted !== undefined && !isTemplateKey(wanted)) throw new Refusal(400, "bad_query");
    const described = read.value.record.describedFunctions;
    let functionTemplate: FieldTemplate | undefined;
    if (described.length > 0 || wanted !== undefined) {
      const all = await service.listTemplates(context);
      if (!all.ok) return { reply: refused(all, reply, log) };
      const fit = all.value.map((t) => t.template).filter(isFunctionTemplate);
      functionTemplate =
        wanted === undefined
          ? (fit.find((t) => t.key === "isdf-function") ?? fit[0])
          : fit.find((t) => t.key === wanted);
      if (wanted !== undefined && functionTemplate === undefined) {
        reply.status(422);
        return {
          reply: {
            error: "invalid",
            issues: [
              {
                path: ["functions"],
                code: "template_wrong_kind",
                message: "Choose a template for functions, with a Carried out by field.",
              },
            ],
          },
        };
      }
    }
    const draft = eacCpfToAgentDraft(read.value, template.value.template, {
      functionRecords: wanted !== undefined,
    });
    // One draft for each name, whatever the case: the file may tell one twice.
    const drafts =
      functionTemplate === undefined
        ? []
        : [
            ...new Map(
              eacCpfFunctionDrafts(read.value, functionTemplate, NO_AGENT).map(
                (f) => [f.title.toLowerCase(), f.title] as const,
              ),
            ).values(),
          ];
    const here =
      functionTemplate === undefined || drafts.length === 0
        ? undefined
        : await service.eventsNamed(context, functionTemplate.key, drafts);
    if (here?.ok === false) return { reply: refused(here, reply, log) };
    const already = new Map(
      (here?.value ?? []).map((e) => [e.title.toLowerCase(), e.recordId] as const),
    );
    const functions = drafts.map((title) => ({
      title,
      recordId: already.get(title.toLowerCase()) ?? null,
    }));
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
    return {
      draft,
      version: read.value.version,
      duplicates,
      templateKey: key,
      read: read.value,
      functions,
      functionTemplate,
      wanted: wanted !== undefined,
    };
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
            functions: planned.functions,
            functionTemplate:
              planned.functionTemplate === undefined
                ? null
                : { key: planned.functionTemplate.key, label: planned.functionTemplate.label },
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
          const { record: agent } = saved.value;
          const functionProblems: string[] = [];
          let functionsMade = 0;
          if (planned.wanted && planned.functionTemplate !== undefined) {
            const { functionTemplate, functions, read } = planned;
            const left = new Map(functions.map((f) => [f.title, f.recordId] as const));
            for (const f of eacCpfFunctionDrafts(read, functionTemplate, agent)) {
              const here = left.get(f.title);
              if (here === undefined) continue;
              left.delete(f.title);
              if (here !== null) {
                functionProblems.push(`"${f.title}" is already here: add this name to it by hand.`);
                continue;
              }
              const made = await service.createRecord(context, {
                kind: "event",
                title: f.title,
                templateKey: functionTemplate.key,
                fields: f.fields,
              });
              if (made.ok) functionsMade++;
              else {
                functionProblems.push(
                  `"${f.title}" wasn't made: ${made.issues.map((i) => i.message).join(" ")}`,
                );
              }
              functionProblems.push(...f.notices.map((n) => n.message));
            }
            const over = read.record.describedFunctions.length - MAX_EAC_CPF_FUNCTIONS;
            if (over > 0) {
              functionProblems.push(
                `Only the first ${String(MAX_EAC_CPF_FUNCTIONS)} functions are made; ${String(over)} more are in the file.`,
              );
            }
          }
          reply.status(201);
          return {
            recordId: agent.id,
            version: saved.value.version,
            notices: planned.draft.notices,
            duplicates: planned.duplicates,
            functionsMade,
            functionProblems,
          };
        }),
      ),
    },
  ];
}
