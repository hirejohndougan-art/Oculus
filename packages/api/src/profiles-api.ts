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
 * Starter stage sets (S-483, D-621): each profile lists the working stage
 * sets it offers, and applying it adds each for a record kind the
 * organization has no stage set for yet (`saveStageSet`, as the Working
 * stages screen saves one); a kind with one keeps it, and it is listed.
 *
 * Ready-made reports (S-489, D-643): each profile lists the reports it
 * brings, and applying it adds each as the organization's own saved report
 * (`addStarterReport`): once, whatever it is called later, and only when the
 * form its record type uses has the fields it names (`unfitReports` else).
 *
 * Made of the ordinary operations (`createTemplateFromPreset`,
 * `saveRecordType` and `saveStageSet`), so every check they make still holds. Each is its own
 * save: a stop halfway leaves whole templates and types, and applying again
 * carries on. The module is loaded on first use (core's `profiles` is a
 * subpath of its own), so it is nowhere in start-up.
 */
import { randomUUID } from "node:crypto";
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
    needStages = false,
  ): Promise<ServiceResult<ProfileHoldings>> {
    const templates = await service.listTemplates(context);
    if (!templates.ok) return templates;
    const types = await service.listRecordTypes(context);
    if (!types.ok) return types;
    // The kinds with a stage set (S-483): to apply, they must be read; to
    // list, a person who can't read them sees the sets as offered.
    // The ready-made reports it has (S-489), to list only: adding one checks again.
    const saved = needStages ? undefined : await service.listSavedReports(context);
    const sets = await service.listStageSets(context);
    if (!sets.ok && needStages) return sets;
    return {
      ok: true,
      value: {
        templateKeys: new Set(templates.value.map((t) => t.template.key)),
        templateFields: new Map(
          templates.value.map((t) => [
            t.template.key,
            new Set(t.template.fields.map((f) => f.key)),
          ]),
        ),
        ...(saved?.ok === true
          ? {
              starterReports: new Set(
                saved.value.reports.flatMap((r) => (r.starterKey === null ? [] : [r.starterKey])),
              ),
            }
          : {}),
        recordTypes: new Map(types.value.map((t) => [t.key, t.defaultTemplateKey])),
        ...(sets.ok
          ? { stageSetKinds: new Set(sets.value.map((x) => x.definition.appliesTo.kind)) }
          : {}),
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
        const {
          COLLECTION_PROFILES,
          DEFAULT_PROFILE_KEY,
          profileStatuses,
          starterReport,
          starterStageSet,
        } = await import("@oculus/core/profiles");
        const kinds = have.value.stageSetKinds;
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
            // The reports it brings, and whether the organization has each (S-489).
            reports: p.reports.flatMap((key) => {
              const starter = starterReport(key);
              return starter === undefined
                ? []
                : [{ key, name: starter.name, has: have.value.starterReports?.has(key) === true }];
            }),
            // The working stages it offers, and whether the kind has a set already.
            stageSets: p.stageSets.flatMap((key) => {
              const set = starterStageSet(key);
              if (set === undefined) return [];
              const { kind } = set.definition.appliesTo;
              return [
                {
                  key,
                  label: set.definition.label,
                  kind,
                  stages: set.definition.stages.map((x) => x.label),
                  kindHasSet: kinds?.has(kind) === true,
                },
              ];
            }),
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
        const have = await holdings(context, true);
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
        // Starter stage sets (S-483): each its own save, for a kind with none.
        const createdStageSets: string[] = [];
        const keptStageSets = [...plan.keptStageSets];
        for (const set of plan.stageSets) {
          const saved = await service.saveStageSet(context, randomUUID(), {
            definition: set.definition,
            expectedVersion: 0,
          });
          if (saved.ok) {
            createdStageSets.push(set.key);
          } else if (saved.issues.some((i) => i.code === "target_taken")) {
            // Made by someone else since the plan: kept, not an error.
            keptStageSets.push(set.key);
          } else {
            return refused(saved, reply, log);
          }
        }
        // Ready-made reports (S-489), last: their record types exist now.
        const createdReports: string[] = [];
        const keptReports = [...plan.keptReports];
        for (const starter of plan.reports) {
          const saved = await service.addStarterReport(context, starter);
          if (!saved.ok) return refused(saved, reply, log);
          (saved.value.added ? createdReports : keptReports).push(starter.key);
        }
        reply.status(201);
        return {
          createdTemplates,
          keptTemplates,
          createdRecordTypes: createdTypes,
          keptRecordTypes: keptTypes,
          createdStageSets,
          keptStageSets,
          createdReports,
          keptReports,
          unfitReports: plan.unfitReports,
        };
      }),
    },
  ];
}
