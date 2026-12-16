/**
 * Ready-made profiles by kind of collection over HTTP (T-177, D-481):
 *
 * - `GET /api/profiles`: every profile with its templates and record types,
 *   and how far this organization has it ("applied", "partly" or
 *   "not_applied"), for anyone who may read templates.
 * - `POST /api/profiles` `{ profiles: ["fine-art", ...] }`: adds what the
 *   named profiles hold that the organization lacks, for those who may
 *   change definitions, with a recent sign-in as any template save needs.
 *   It only adds: an existing template or record type under the same key is
 *   kept as it is and listed, so choosing again is safe and nothing is lost.
 *
 * Made of the ordinary operations (`createTemplateFromPreset` and
 * `saveRecordType`), so every check they make still holds. Each is its own
 * save: a stop halfway leaves whole templates and types, and applying again
 * carries on. The module is loaded on first use (core's `profiles` is a
 * subpath of its own), so it is nowhere in start-up.
 */
import type { RecordService, ServiceResult } from "@oculus/service";
import type { ProfileHoldings } from "@oculus/core/profiles";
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

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

export function profileApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;

  async function holdings(
    context: Parameters<RecordService["listTemplates"]>[0],
  ): Promise<ServiceResult<ProfileHoldings>> {
    const templates = await service.listTemplates(context);
    if (!templates.ok) return templates;
    const types = await service.listRecordTypes(context);
    if (!types.ok) return types;
    return {
      ok: true,
      value: {
        templateKeys: new Set(templates.value.map((t) => t.template.key)),
        recordTypes: new Map(types.value.map((t) => [t.key, t.defaultTemplateKey])),
      },
    };
  }

  return [
    {
      method: "GET",
      path: "/api/profiles",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const have = await holdings(context);
        if (!have.ok) return refused(have, reply, log);
        const { COLLECTION_PROFILES, DEFAULT_PROFILE_KEY, profileStatuses } =
          await import("@oculus/core/profiles");
        const states = new Map(profileStatuses(have.value).map((s) => [s.key, s.state]));
        return {
          default: DEFAULT_PROFILE_KEY,
          profiles: COLLECTION_PROFILES.map((p) => ({
            key: p.key,
            label: p.label,
            description: p.description,
            state: states.get(p.key) ?? "not_applied",
            templates: p.templates,
            recordTypes: p.recordTypes.map((t) => ({
              key: t.key,
              label: t.label,
              kind: t.kind,
            })),
          })),
        };
      }),
    },
    {
      method: "POST",
      path: "/api/profiles",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["profiles"], reply);
        if (extra) return extra;
        // As any template save (S-060a).
        recentSignIn(session);
        const have = await holdings(context);
        if (!have.ok) return refused(have, reply, log);
        const { planProfiles } = await import("@oculus/core/profiles");
        const planned = planProfiles(body.profiles, have.value);
        if (!planned.ok) {
          return refused(
            {
              ok: false,
              issues: [{ path: ["profiles"], code: planned.code, message: planned.message }],
            },
            reply,
            log,
          );
        }
        const { plan } = planned;
        const createdTemplates: string[] = [];
        const keptTemplates = [...plan.keptTemplates];
        for (const key of plan.templates) {
          const made = await service.createTemplateFromPreset(context, { preset: key, key });
          if (made.ok) {
            createdTemplates.push(key);
          } else if (made.issues.some((i) => i.code === "template_exists")) {
            // Made by someone else since the plan: kept, not an error.
            keptTemplates.push(key);
          } else {
            return refused(made, reply, log);
          }
        }
        const createdTypes: string[] = [];
        const keptTypes = plan.keptRecordTypes.map((t) => ({ ...t }));
        for (const t of plan.recordTypes) {
          const saved = await service.saveRecordType(
            context,
            {
              key: t.key,
              label: t.label,
              description: t.description,
              kind: t.kind,
              defaultTemplateKey: t.templateKey,
            },
            { expectedVersion: 0 },
          );
          if (saved.ok) {
            createdTypes.push(t.key);
          } else if (saved.issues.some((i) => i.code === "version_conflict")) {
            keptTypes.push({ key: t.key, different: true });
          } else {
            return refused(saved, reply, log);
          }
        }
        reply.status(201);
        return {
          createdTemplates,
          keptTemplates,
          createdRecordTypes: createdTypes,
          keptRecordTypes: keptTypes,
        };
      }),
    },
  ];
}
