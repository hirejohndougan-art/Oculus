/**
 * The starter template's record-link fields for an organization set up
 * before them (S-371b, D-371; core: starter-links.ts).
 *
 * - `planStarterLinks` (read-only): which of `creator_agent`, `place_link`
 *   and `related_items` the template lacks, which are there in another
 *   form (never touched), and which Dublin Core entries the mapping would
 *   gain. For those who may change definitions (`catalog.definitions` on
 *   the organization), as `planOmekaDetails`.
 * - `addStarterLinks` (made only of ordinary service operations, so every
 *   check and log of theirs applies): adds the missing fields with
 *   `saveTemplate` at the version the plan showed, then their Dublin Core
 *   entries with `saveDublinCoreMapping`, only for link fields no record of
 *   the template holds a value in. A template only gains fields: no field
 *   or value is removed or changed, so nothing is lost and no published
 *   record shows anything new until a record is given a link (and then
 *   only while the linked record is published, D-045).
 */
import {
  STARTER_LINK_TERMS,
  fittingStarterLinks,
  isTemplateKey,
  permits,
  validateDublinCoreMapping,
  withStarterLinkFields,
  type DublinCoreEntry,
  type DublinCoreTerm,
} from "@oculus/core";
import {
  readDublinCoreMapping as readStoredMapping,
  readTemplate as readStoredTemplate,
  sql,
} from "@oculus/db";
import { notPermitted, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { RecordService, ServiceContext, ServiceResult } from "./service.js";

/** The template the starter links go on when none is named. */
export const STARTER_LINKS_DEFAULT_TEMPLATE = "item";

/** What `addStarterLinks` would do. */
export interface StarterLinksPlan {
  readonly templateKey: string;
  /** The template's version now: pass it to `addStarterLinks`. */
  readonly templateVersion: number;
  /** Link fields the template lacks: added public, repeatable, after its last public field. */
  readonly fieldsToAdd: readonly string[];
  /** Link fields the template has in another form (kind, visibility, kinds linked): left alone. */
  readonly fieldsInTheWay: readonly string[];
  /**
   * The Dublin Core entries the mapping gains: link fields (added now or
   * there before) that are unmapped and that no record of the template
   * holds a value in. None when the template has no stored mapping.
   */
  readonly mappingToAdd: readonly DublinCoreEntry[];
  /** Link fields that are unmapped but hold values: left to a person in Dublin Core settings. */
  readonly unmappedFields: readonly string[];
  /** False when the template has no stored Dublin Core mapping. */
  readonly mappingStored: boolean;
}

export interface StarterLinksAdded {
  readonly templateKey: string;
  readonly templateVersion: number;
  readonly fieldsAdded: readonly string[];
  readonly mappingAdded: readonly DublinCoreEntry[];
}

export interface StarterLinkOperations {
  /** See the module header. `options.templateKey` defaults to `item`. */
  planStarterLinks(context: unknown, options?: unknown): Promise<ServiceResult<StarterLinksPlan>>;
}

function refusal<T>(path: (string | number)[], code: string, message: string): ServiceResult<T> {
  return { ok: false, issues: [{ path, code, message }] };
}

function own(options: unknown, key: string): unknown {
  return typeof options === "object" && options !== null && !Array.isArray(options)
    ? (Object.getOwnPropertyDescriptor(options, key)?.value as unknown)
    : undefined;
}

function templateKeyOf(options: unknown): ServiceResult<string> {
  if (options !== undefined && (typeof options !== "object" || options === null)) {
    return refusal(["options"], "invalid_options", "The options are an object.");
  }
  const key = own(options, "templateKey") ?? STARTER_LINKS_DEFAULT_TEMPLATE;
  if (typeof key !== "string" || !isTemplateKey(key)) {
    return refusal(["options", "templateKey"], "invalid_key", "templateKey is a template's key.");
  }
  return { ok: true, value: key };
}

export function starterLinkOperations(run: Runner): StarterLinkOperations {
  return {
    async planStarterLinks(context, options) {
      return run("planStarterLinks", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!permits(access.value, "catalog.definitions", { on: "organization" })) {
          return notPermitted();
        }
        const key = templateKeyOf(options);
        if (!key.ok) return key;
        const templateKey = key.value;
        const stored = await readStoredTemplate(tx, org, templateKey);
        if (stored === undefined) {
          return refusal(
            ["options", "templateKey"],
            "unknown_template",
            "The organization has no such template.",
          );
        }
        if (!stored.ok) {
          return refusal(
            ["options", "templateKey"],
            "unreadable_template",
            "The stored template no longer reads as a template; it needs repair.",
          );
        }
        const planned = withStarterLinkFields(stored.value.template);
        const storedMap = await readStoredMapping(tx, org, templateKey);
        const checked =
          storedMap === undefined
            ? undefined
            : validateDublinCoreMapping(storedMap.mapping, stored.value.template);
        const mapped = new Set(
          checked?.ok === true ? checked.value.entries.map((e) => e.field) : [],
        );
        const unmapped = fittingStarterLinks(planned.template).filter((k) => !mapped.has(k));
        // The link fields some record of the template holds a value in
        // (a value left from an earlier template among them).
        const held = new Set(
          unmapped.length === 0
            ? []
            : (
                await tx.rows<{ key: string }>(sql`
                  SELECT k AS key FROM unnest(${[...unmapped]}::text[]) AS k
                  WHERE EXISTS (
                    SELECT 1 FROM public.records r
                    WHERE r.organization_id = ${org}::uuid AND r.template_key = ${templateKey}
                      AND (r.fields -> k) IS NOT NULL)`)
              ).map((r) => r.key),
        );
        const mappingToAdd =
          checked?.ok === true
            ? unmapped
                .filter((k) => !held.has(k))
                .map((field) =>
                  Object.freeze({
                    field,
                    term: STARTER_LINK_TERMS.get(field) as DublinCoreTerm,
                  }),
                )
            : [];
        return {
          ok: true,
          value: Object.freeze({
            templateKey,
            templateVersion: stored.value.version,
            fieldsToAdd: planned.added,
            fieldsInTheWay: planned.inTheWay,
            mappingToAdd: Object.freeze(mappingToAdd),
            unmappedFields: Object.freeze(unmapped.filter((k) => held.has(k))),
            mappingStored: checked?.ok === true,
          }),
        };
      });
    },
  };
}

/** The service operations `addStarterLinks` is made of. */
export type StarterLinksService = Pick<
  RecordService,
  | "planStarterLinks"
  | "readTemplate"
  | "saveTemplate"
  | "readDublinCoreMapping"
  | "saveDublinCoreMapping"
>;

/**
 * Adds what `planStarterLinks` showed (see the module header).
 * `options.expectedTemplateVersion` is the plan's `templateVersion`: a
 * template changed since is refused (`version_conflict`), so only what the
 * person was shown is done. Running it again adds nothing more.
 */
export async function addStarterLinks(
  service: StarterLinksService,
  context: ServiceContext,
  options: unknown,
): Promise<ServiceResult<StarterLinksAdded>> {
  const expected = own(options, "expectedTemplateVersion");
  if (typeof expected !== "number" || !Number.isInteger(expected) || expected < 1) {
    return refusal(
      ["options", "expectedTemplateVersion"],
      "invalid_version",
      "Name the template version the plan showed (planStarterLinks' templateVersion).",
    );
  }
  const key = templateKeyOf(options);
  if (!key.ok) return key;
  const plan = await service.planStarterLinks(context, { templateKey: key.value });
  if (!plan.ok) return plan;
  const { templateKey } = plan.value;
  if (plan.value.templateVersion !== expected) {
    return refusal(
      ["options", "expectedTemplateVersion"],
      "version_conflict",
      `The template was changed since the plan; it is now at version ${String(plan.value.templateVersion)}. Plan again.`,
    );
  }
  // 1. The fields, at the version the plan read.
  const read = await service.readTemplate(context, templateKey);
  if (!read.ok) return read;
  if (read.value.version !== expected) {
    return refusal(
      ["options", "expectedTemplateVersion"],
      "version_conflict",
      "The template was changed since the plan. Plan again.",
    );
  }
  let template = read.value.template;
  let templateVersion = read.value.version;
  const withFields = withStarterLinkFields(template);
  if (withFields.added.length > 0) {
    // New, empty fields: nothing published changes (D-076's check still runs).
    const saved = await service.saveTemplate(context, withFields.template, {
      expectedVersion: templateVersion,
      confirmPublished: true,
    });
    if (!saved.ok) return saved;
    template = saved.value.template;
    templateVersion = saved.value.version;
  }
  // 2. The Dublin Core entries the plan found empty in every record.
  let mappingAdded: readonly DublinCoreEntry[] = [];
  if (plan.value.mappingToAdd.length > 0) {
    const mapping = await service.readDublinCoreMapping(context, templateKey);
    if (!mapping.ok) return mapping;
    const checked =
      mapping.value.mapping === null
        ? undefined
        : validateDublinCoreMapping(mapping.value.mapping, template);
    if (checked?.ok === true) {
      const mapped = new Set(checked.value.entries.map((e) => e.field));
      const fitting = new Set(fittingStarterLinks(template));
      const toAdd = plan.value.mappingToAdd.filter(
        (e) => !mapped.has(e.field) && fitting.has(e.field),
      );
      if (toAdd.length > 0) {
        const next = { ...checked.value, entries: [...checked.value.entries, ...toAdd] };
        const base = { expectedVersion: mapping.value.version, confirmPublished: true };
        let saved = await service.saveDublinCoreMapping(context, templateKey, next, base);
        // Too many published records to list: confirmed by their count (S-039).
        const counted = saved.ok
          ? undefined
          : saved.issues.find((i) => i.code === "published_records_counted")?.path[1];
        if (!saved.ok && typeof counted === "number") {
          saved = await service.saveDublinCoreMapping(context, templateKey, next, {
            ...base,
            confirmPublishedCount: counted,
          });
        }
        if (!saved.ok) return saved;
        mappingAdded = Object.freeze(toAdd);
      }
    }
  }
  return {
    ok: true,
    value: Object.freeze({
      templateKey,
      templateVersion,
      fieldsAdded: withFields.added,
      mappingAdded,
    }),
  };
}
