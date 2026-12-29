/**
 * The Omeka details in staff notes, moved to public fields (S-183, D-281).
 *
 * Two steps, for those who may change definitions (`catalog.definitions`,
 * system managers, D-072), since the move adds fields to a template:
 *
 * - `planOmekaDetails` (a service operation, read-only): which of the
 *   detail fields (core's `OMEKA_DETAIL_FIELDS`) the template lacks, which
 *   Dublin Core entries its mapping lacks, and for each record using the
 *   template whose staff notes name a detail, what would move and which
 *   lines would stay, and why. Nothing is written.
 * - `moveOmekaDetails` (composed of ordinary service operations, never the
 *   database itself): adds the missing fields with `saveTemplate`, the
 *   Dublin Core entries of the fields it added (no value yet, so nothing
 *   new shows) with `saveDublinCoreMapping`, then saves each record
 *   the person named from the plan, at the version the plan showed (so
 *   only what they saw moves), with `updateRecord`. A
 *   published record whose organization reviews changes is proposed for
 *   review instead (`proposeRecordChange`), so the public sees nothing new
 *   until a reviewer approves it. Each record is its own save, so a stop
 *   halfway leaves every record whole; running it again carries on (a
 *   record already moved has nothing left to move).
 *
 * This module also adds the starter template's record-link fields to an
 * organization set up before them (S-371b, D-371; its section below), kept
 * here so one-request mode's start-up loads no more modules.
 *
 * Only the lines core names move (D-281); every other word of a note stays
 * staff-only. Nothing here decides the rights (Q-29): the `rights` field
 * and a `Rights:` line are left as they are.
 */
import {
  OMEKA_DETAIL_FIELDS,
  STARTER_LINK_TERMS,
  fittingStarterLinks,
  withStarterLinkFields,
  PLACE_HISTORY_FIELDS,
  withPlaceHistoryFields,
  isFieldKey,
  isRecordId,
  isSiteId,
  isTemplateKey,
  omekaDetailFieldDefinition,
  permits,
  planOmekaDetails as planRecord,
  validateDublinCoreMapping,
  type DublinCoreEntry,
  type DublinCoreMapping,
  type FieldDefinition,
  type FieldTemplate,
  type JsonValue,
  type OmekaKeptReason,
  type RecordId,
} from "@oculus/core";
import {
  readDublinCoreMapping as readStoredMapping,
  readRecordsForChecks,
  readTemplate as readStoredTemplate,
  sql,
} from "@oculus/db";
import type { OmekaCopyRecord } from "@oculus/core/omeka";
import { notPermitted, readAccess, wholeSites } from "./access.js";
import type { Runner } from "./admin.js";
import type { RecordService, ServiceContext, ServiceResult } from "./service.js";

/** The template the copied Omeka items use, and its staff notes field (the starter's). */
export const OMEKA_DEFAULT_TEMPLATE = "item";
export const OMEKA_DEFAULT_NOTES_FIELD = "staff_notes";
/** The most records one plan reads. More is refused (`too_many_records`). */
export const MAX_OMEKA_PLAN_RECORDS = 5000;
/** The most records one move names; call again for the rest. */
export const MAX_OMEKA_MOVE_RECORDS = 100;
/** The note kept in each record's history. */
export const OMEKA_MOVE_REASON = "Omeka details moved from staff notes to public fields (S-183)";

export interface OmekaDetailsOptions {
  /** The template whose records are read; `item` when left out. */
  readonly templateKey?: string;
  /** The staff-only text field holding the notes; `staff_notes` when left out. */
  readonly notesField?: string;
}

/** One record's planned move. */
export interface OmekaRecordPlan {
  readonly recordId: RecordId;
  readonly title: string;
  /** Its version now: the move saves it only at this version (what was shown). */
  readonly version: number;
  /** A change of it already waits for a reviewer: the move leaves it alone. */
  readonly waitingForReview: boolean;
  /**
   * Its notes say "Omeka" somewhere. The labels are generic ("Type:"), so a
   * record whose notes don't is likely not a copied Omeka item: check its
   * values before naming it to the move.
   */
  readonly mentionsOmeka: boolean;
  /** The values each field gains (only new ones). */
  readonly moves: readonly { readonly field: string; readonly values: readonly JsonValue[] }[];
  /** Lines that name a detail but stay in the notes, with why (line numbers from 1). */
  readonly kept: readonly {
    readonly line: number;
    readonly field: string;
    readonly reason: OmekaKeptReason;
  }[];
  /** False when only `kept` lines were found: nothing would change. */
  readonly changes: boolean;
}

/** What a move would do. */
export interface OmekaDetailsPlan {
  readonly templateKey: string;
  /** The template's version now: pass it to `moveOmekaDetails`. */
  readonly templateVersion: number;
  readonly notesField: string;
  /** Detail fields the template lacks, added public with their Dublin Core term. */
  readonly fieldsToAdd: readonly string[];
  /** Detail fields the template has with another kind or staff-only: never written. */
  readonly fieldsInTheWay: readonly string[];
  /**
   * Detail fields the template lacks but records still hold values under
   * (from an older field of that key): not added, as `StarterLinksPlan`'s
   * are, and their lines stay in the notes (S-1824).
   */
  readonly fieldsHeld: readonly string[];
  /**
   * The Dublin Core entries the mapping gains: detail fields (added now or
   * earlier) that no record of the template holds a value in yet, so no
   * published record shows anything new when they are saved. None when
   * the template has no mapping.
   */
  readonly mappingToAdd: readonly DublinCoreEntry[];
  /**
   * Detail fields the template has as public, unmapped, and holding values
   * in some record: the move leaves the mapping of these to a person
   * (Settings, Dublin Core), as publishing them shows values at once.
   */
  readonly unmappedFields: readonly string[];
  /** False when the template has no stored Dublin Core mapping (set one up first). */
  readonly mappingStored: boolean;
  /** Records whose notes name a detail, oldest ID first. */
  readonly records: readonly OmekaRecordPlan[];
}

/** What happened to one record. */
export interface OmekaRecordMoved {
  readonly recordId: RecordId;
  /**
   * `saved`; `proposed` (waits for a reviewer: published, and the
   * organization reviews changes); `unchanged` (nothing left to move);
   * or the code it was refused with.
   */
  readonly outcome: string;
  readonly fields: readonly string[];
}

export interface OmekaDetailsMoved {
  readonly templateKey: string;
  readonly fieldsAdded: readonly string[];
  readonly templateVersion: number;
  readonly mappingAdded: readonly DublinCoreEntry[];
  readonly records: readonly OmekaRecordMoved[];
}

export interface OmekaDetailOperations {
  /** What `moveOmekaDetails` would do (see the module header). Writes nothing. */
  planOmekaDetails(
    context: ServiceContext,
    options?: unknown,
  ): Promise<ServiceResult<OmekaDetailsPlan>>;
}

function refusal<T>(path: (string | number)[], code: string, message: string): ServiceResult<T> {
  return { ok: false, issues: [{ path, code, message }] };
}

interface ReadOptions {
  readonly templateKey: string;
  readonly notesField: string;
}

function readOptions(options: unknown): ServiceResult<ReadOptions> {
  if (options === undefined || options === null) {
    return {
      ok: true,
      value: { templateKey: OMEKA_DEFAULT_TEMPLATE, notesField: OMEKA_DEFAULT_NOTES_FIELD },
    };
  }
  if (typeof options !== "object" || Array.isArray(options)) {
    return refusal(["options"], "invalid_options", "Options are { templateKey, notesField }.");
  }
  const own = (key: string): unknown => {
    const d = Object.getOwnPropertyDescriptor(options, key);
    return d !== undefined && "value" in d ? (d.value as unknown) : undefined;
  };
  for (const key of Object.keys(options)) {
    if (!["templateKey", "notesField", "expectedTemplateVersion", "records"].includes(key)) {
      return refusal(
        ["options", key],
        "unknown_option",
        "Options are { templateKey, notesField }.",
      );
    }
  }
  const templateKey = own("templateKey") ?? OMEKA_DEFAULT_TEMPLATE;
  const notesField = own("notesField") ?? OMEKA_DEFAULT_NOTES_FIELD;
  if (typeof templateKey !== "string" || !isTemplateKey(templateKey)) {
    return refusal(["options", "templateKey"], "invalid_key", "templateKey is a template's key.");
  }
  if (typeof notesField !== "string" || !isFieldKey(notesField)) {
    return refusal(["options", "notesField"], "invalid_key", "notesField is a field's key.");
  }
  return { ok: true, value: { templateKey, notesField } };
}

/**
 * The template with the detail fields it lacks, added after its last public
 * field, but for those in `held` (records hold values under them already).
 */
export function withDetailFields(
  template: FieldTemplate,
  held: ReadonlySet<string> = new Set(),
): {
  readonly template: FieldTemplate;
  readonly added: readonly string[];
  readonly inTheWay: readonly string[];
} {
  const keys = new Set(template.fields.map((f) => f.key));
  const missing = OMEKA_DETAIL_FIELDS.filter((f) => !keys.has(f.key) && !held.has(f.key)).map(
    omekaDetailFieldDefinition,
  );
  const inTheWay = OMEKA_DETAIL_FIELDS.filter((d) => {
    const f = template.fields.find((x) => x.key === d.key);
    if (f === undefined) return false;
    const kindFits =
      d.kind === "link" ? f.kind === "link" : f.kind === "text" || f.kind === "long_text";
    return f.visibility !== "public" || !kindFits;
  }).map((d) => d.key);
  let lastPublic = -1;
  template.fields.forEach((f, i) => {
    if (f.visibility === "public") lastPublic = i;
  });
  const fields: FieldDefinition[] = [
    ...template.fields.slice(0, lastPublic + 1),
    ...missing,
    ...template.fields.slice(lastPublic + 1),
  ];
  return {
    template: Object.freeze({ ...template, fields: Object.freeze(fields) }),
    added: Object.freeze(missing.map((f) => f.key)),
    inTheWay: Object.freeze(inTheWay),
  };
}

/** The mapping's missing entries for the detail fields the template holds as public. */
export function missingMappingEntries(
  template: FieldTemplate,
  mapping: DublinCoreMapping,
  only?: ReadonlySet<string>,
): readonly DublinCoreEntry[] {
  const mapped = new Set(mapping.entries.map((e) => e.field));
  return Object.freeze(
    OMEKA_DETAIL_FIELDS.filter((d) => {
      if (mapped.has(d.key) || (only !== undefined && !only.has(d.key))) return false;
      const f = template.fields.find((x) => x.key === d.key);
      if (f?.visibility !== "public") return false;
      return d.kind === "link" ? f.kind === "link" : f.kind === "text" || f.kind === "long_text";
    }).map((d) => Object.freeze({ field: d.key, term: d.term })),
  );
}

export function omekaDetailOperations(run: Runner): OmekaDetailOperations {
  return {
    async planOmekaDetails(context, options) {
      return run("planOmekaDetails", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!permits(access.value, "catalog.definitions", { on: "organization" })) {
          return notPermitted();
        }
        const opts = readOptions(options);
        if (!opts.ok) return opts;
        const { templateKey, notesField } = opts.value;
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
        const current = stored.value.template;
        const notes = current.fields.find((f) => f.key === notesField);
        if (
          notes?.visibility !== "staff" ||
          notes.repeatable ||
          (notes.kind !== "long_text" && notes.kind !== "text")
        ) {
          return refusal(
            ["options", "notesField"],
            "not_staff_notes",
            "The notes field must be a staff-only text field of the template.",
          );
        }
        const storedMap = await readStoredMapping(tx, org, templateKey);
        const checked =
          storedMap === undefined
            ? undefined
            : validateDublinCoreMapping(storedMap.mapping, current);
        const mapping = checked?.ok === true ? checked.value : undefined;
        // Only records whose notes are text; their fields read in slices.
        const ids = await tx.rows<{ id: string; version: number; pending: boolean }>(sql`
          SELECT r.id::text AS id, r.version,
                 EXISTS (SELECT 1 FROM public.pending_record_changes p
                         WHERE p.organization_id = r.organization_id AND p.record_id = r.id
                           AND p.state = 'pending') AS pending
          FROM public.records r
          WHERE r.organization_id = ${org}::uuid AND r.template_key = ${templateKey}
            AND jsonb_typeof(r.fields -> ${notesField}) = 'string'
          ORDER BY r.id
          LIMIT ${MAX_OMEKA_PLAN_RECORDS + 1}::integer`);
        const facts = new Map(ids.map((r) => [r.id, r]));
        // The detail fields some record of the template holds a value in.
        const held = new Set(
          (
            await tx.rows<{ key: string }>(sql`
              SELECT k AS key FROM unnest(${OMEKA_DETAIL_FIELDS.map((f) => f.key)}::text[]) AS k
              WHERE EXISTS (
                SELECT 1 FROM public.records r
                WHERE r.organization_id = ${org}::uuid AND r.template_key = ${templateKey}
                  AND (r.fields -> k) IS NOT NULL)`)
          ).map((r) => r.key),
        );
        // A missing field whose key records still hold values under is not
        // added: the template's save would show or reuse those values.
        const there = new Set(current.fields.map((f) => f.key));
        const fieldsHeld = [...held].filter((k) => !there.has(k));
        const planned = withDetailFields(current, new Set(fieldsHeld));
        if (ids.length > MAX_OMEKA_PLAN_RECORDS) {
          return refusal(
            [],
            "too_many_records",
            `More than ${String(MAX_OMEKA_PLAN_RECORDS)} records of this template have staff notes.`,
          );
        }
        const list = ids.map((r) => r.id).filter((id): id is RecordId => isRecordId(id));
        const records: OmekaRecordPlan[] = [];
        for (let i = 0; i < list.length; i += 500) {
          for (const record of await readRecordsForChecks(tx, org, list.slice(i, i + 500))) {
            const fields = record.fields;
            if (typeof fields !== "object" || fields === null || Array.isArray(fields)) continue;
            const plan = planRecord(
              fields as Record<string, JsonValue>,
              planned.template,
              notesField,
            );
            if (plan.moves.length === 0 && plan.kept.length === 0 && !plan.changed) continue;
            records.push(
              Object.freeze({
                recordId: record.id as RecordId,
                title: typeof record.title === "string" ? record.title : "",
                version: facts.get(String(record.id))?.version ?? 0,
                waitingForReview: facts.get(String(record.id))?.pending ?? false,
                mentionsOmeka:
                  (fields as Record<string, unknown>)[notesField]
                    ?.toString()
                    .toLowerCase()
                    .includes("omeka") ?? false,
                moves: plan.moves,
                kept: Object.freeze(
                  plan.kept.map((k) => Object.freeze({ ...k, line: k.line + 1 })),
                ),
                changes: plan.changed,
              }),
            );
          }
        }
        records.sort((a, b) => (a.recordId < b.recordId ? -1 : a.recordId > b.recordId ? 1 : 0));
        return {
          ok: true,
          value: Object.freeze({
            templateKey,
            templateVersion: stored.value.version,
            notesField,
            fieldsToAdd: planned.added,
            fieldsInTheWay: planned.inTheWay,
            fieldsHeld: Object.freeze(fieldsHeld),
            mappingToAdd:
              mapping === undefined
                ? Object.freeze([])
                : Object.freeze(
                    missingMappingEntries(planned.template, mapping).filter(
                      (e) => !held.has(e.field),
                    ),
                  ),
            unmappedFields:
              mapping === undefined
                ? Object.freeze([])
                : Object.freeze(
                    missingMappingEntries(current, mapping)
                      .filter((e) => held.has(e.field))
                      .map((e) => e.field),
                  ),
            mappingStored: mapping !== undefined,
            records: Object.freeze(records),
          }),
        };
      });
    },
  };
}

/** The service operations the move is made of (the whole service fits). */
export type OmekaMoveService = Pick<
  RecordService,
  | "planOmekaDetails"
  | "readTemplate"
  | "saveTemplate"
  | "readDublinCoreMapping"
  | "saveDublinCoreMapping"
  | "readRecord"
  | "updateRecord"
  | "proposeRecordChange"
>;

/** The records a move names: each one's ID and the version the plan showed. */
function readRecordsOption(options: unknown): ServiceResult<Map<string, number>> {
  const list =
    typeof options === "object" && options !== null && !Array.isArray(options)
      ? (Object.getOwnPropertyDescriptor(options, "records")?.value as unknown)
      : undefined;
  const bad = refusal<Map<string, number>>(
    ["options", "records"],
    "invalid_records",
    `records lists up to ${String(MAX_OMEKA_MOVE_RECORDS)} of the plan's records, each { recordId, version } as the plan showed it.`,
  );
  if (!Array.isArray(list) || list.length > MAX_OMEKA_MOVE_RECORDS) return bad;
  const out = new Map<string, number>();
  for (const item of list as unknown[]) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return bad;
    const id = Object.getOwnPropertyDescriptor(item, "recordId")?.value as unknown;
    const version = Object.getOwnPropertyDescriptor(item, "version")?.value as unknown;
    if (typeof id !== "string" || !isRecordId(id) || out.has(id)) return bad;
    if (typeof version !== "number" || !Number.isInteger(version) || version < 1) return bad;
    out.set(id, version);
  }
  return { ok: true, value: out };
}

/**
 * A template saved with new, empty fields Oculus adds: `confirmPublished`,
 * or, with too many published records to list, their number (S-1662).
 */
export async function saveWithNewFields(
  service: Pick<RecordService, "saveTemplate">,
  context: ServiceContext,
  template: unknown,
  expectedVersion: number,
): ReturnType<RecordService["saveTemplate"]> {
  const options = { expectedVersion, confirmPublished: true };
  const saved = await service.saveTemplate(context, template, options);
  const counted = saved.ok
    ? undefined
    : saved.issues.find((i) => i.code === "published_records_counted")?.path[1];
  return typeof counted === "number"
    ? service.saveTemplate(context, template, { ...options, confirmPublishedCount: counted })
    : saved;
}

/**
 * Moves the details (see the module header). `expectedTemplateVersion` is
 * the plan's `templateVersion`, and `records` names the plan's records to
 * move with the version it showed for each (at most 100 a call): a
 * template or record changed since is refused (`version_conflict`), so
 * only what the person was shown is moved. A record already waiting for
 * review is left alone (`waiting_for_review`).
 */
export async function moveOmekaDetails(
  service: OmekaMoveService,
  context: ServiceContext,
  options: unknown,
): Promise<ServiceResult<OmekaDetailsMoved>> {
  const expected =
    typeof options === "object" && options !== null && !Array.isArray(options)
      ? (Object.getOwnPropertyDescriptor(options, "expectedTemplateVersion")?.value as unknown)
      : undefined;
  if (typeof expected !== "number" || !Number.isInteger(expected) || expected < 1) {
    return refusal(
      ["options", "expectedTemplateVersion"],
      "invalid_version",
      "Name the template version the plan showed (planOmekaDetails' templateVersion).",
    );
  }
  const wanted = readRecordsOption(options);
  if (!wanted.ok) return wanted;
  const plan = await service.planOmekaDetails(context, options);
  if (!plan.ok) return plan;
  const { templateKey, notesField } = plan.value;
  if (plan.value.templateVersion !== expected) {
    return refusal(
      ["options", "expectedTemplateVersion"],
      "version_conflict",
      `The template was changed since the plan; it is now at version ${String(plan.value.templateVersion)}. Plan again.`,
    );
  }
  // 1. The fields.
  const read = await service.readTemplate(context, templateKey);
  if (!read.ok) return read;
  let template = read.value.template;
  let templateVersion = read.value.version;
  const withFields = withDetailFields(template, new Set(plan.value.fieldsHeld));
  if (withFields.added.length > 0) {
    const saved = await saveWithNewFields(service, context, withFields.template, templateVersion);
    if (!saved.ok) return saved;
    template = saved.value.template;
    templateVersion = saved.value.version;
  }
  // 2. The Dublin Core entries (none when the template has no mapping yet).
  let mappingAdded: readonly DublinCoreEntry[] = [];
  const mapping = await service.readDublinCoreMapping(context, templateKey);
  if (!mapping.ok) return mapping;
  const checked =
    mapping.value.mapping === null
      ? undefined
      : validateDublinCoreMapping(mapping.value.mapping, read.value.template);
  if (checked?.ok === true) {
    // Only the fields the plan found empty in every record (those added
    // just now among them): publishing them shows nothing new until a
    // record's own save, reviewed as usual. (A record saved with a value in
    // one of them between the plan and this save is published with it: a
    // window of milliseconds, D-281.)
    const empty = new Set(plan.value.mappingToAdd.map((e) => e.field));
    const toAdd = missingMappingEntries(template, checked.value, empty);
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
      mappingAdded = toAdd;
    }
  }
  // 3. The records named, each its own save, only at the version shown.
  const planned = new Map(plan.value.records.map((r) => [r.recordId as string, r]));
  const records: OmekaRecordMoved[] = [];
  for (const [id, version] of wanted.value) {
    const recordId = id as RecordId;
    const entry = planned.get(id);
    const skip = (outcome: string): OmekaRecordMoved =>
      Object.freeze({ recordId, outcome, fields: Object.freeze([]) });
    if (entry?.changes !== true) records.push(skip("unchanged"));
    else if (entry.version !== version) records.push(skip("version_conflict"));
    else if (entry.waitingForReview) records.push(skip("waiting_for_review"));
    else records.push(await moveOne(service, context, recordId, version, template, notesField));
  }
  return {
    ok: true,
    value: Object.freeze({
      templateKey,
      fieldsAdded: withFields.added,
      templateVersion,
      mappingAdded,
      records: Object.freeze(records),
    }),
  };
}

async function moveOne(
  service: OmekaMoveService,
  context: ServiceContext,
  recordId: RecordId,
  version: number,
  template: FieldTemplate,
  notesField: string,
): Promise<OmekaRecordMoved> {
  const done = (outcome: string, fields: readonly string[] = []): OmekaRecordMoved =>
    Object.freeze({ recordId, outcome, fields: Object.freeze([...fields]) });
  const read = await service.readRecord(context, recordId);
  if (!read.ok) return done(read.issues[0]?.code ?? "refused");
  if (read.value.version !== version) return done("version_conflict");
  const record = read.value.record;
  if (record.templateKey !== template.key) return done("unchanged");
  const plan = planRecord(record.fields, template, notesField);
  if (!plan.changed) return done("unchanged");
  const moved = plan.moves.map((m) => m.field);
  const draft = { ...record, fields: plan.fields };
  const options = { expectedVersion: read.value.version, reason: OMEKA_MOVE_REASON };
  const saved = await service.updateRecord(context, recordId, draft, options);
  if (saved.ok) return done("saved", moved);
  if (saved.issues[0]?.code !== "review_required") return done(saved.issues[0]?.code ?? "refused");
  const proposed = await service.proposeRecordChange(context, recordId, draft, options);
  return proposed.ok ? done("proposed", moved) : done(proposed.issues[0]?.code ?? "refused");
}

// ---------------------------------------------------------------------------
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

/** The record kinds the starter links are for. */
const ITEM_KINDS: ReadonlySet<string> = new Set(["object", "archival_unit", "digital_asset"]);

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
   * Link fields the template lacks but records still hold values under (from
   * an older field of that key): not added, since saving them would show or
   * reuse those values. A person settles them in the template editor.
   */
  readonly fieldsHeld: readonly string[];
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

/** What `addPlaceFields` would do (T-210e). */
export interface PlaceFieldsPlan {
  readonly templateKey: string;
  /** The template's version now: pass it to `addPlaceFields`. */
  readonly templateVersion: number;
  /** The dates and certainty fields the template lacks. */
  readonly fieldsToAdd: readonly string[];
  /** Ones it has already, in whatever form: left alone. */
  readonly fieldsThere: readonly string[];
  /** Ones it lacks but records still hold values under: not added. */
  readonly fieldsHeld: readonly string[];
}

export interface PlaceFieldsAdded {
  readonly templateKey: string;
  readonly templateVersion: number;
  readonly fieldsAdded: readonly string[];
}

export interface StarterLinkOperations {
  /** See the module header. `options.templateKey` defaults to `item`. */
  planStarterLinks(context: unknown, options?: unknown): Promise<ServiceResult<StarterLinksPlan>>;
  /**
   * The dates and certainty fields (`PLACE_HISTORY_FIELDS`) a place template
   * lacks (T-210e). Reads only; for those who may change definitions.
   */
  planPlaceFields(context: unknown, options: unknown): Promise<ServiceResult<PlaceFieldsPlan>>;
  /**
   * A site's records with the places they link to and the places their words
   * name (T-210d), `PLACE_LINK_PAGE` at a time. Reads only; for those who may
   * see every record of the site.
   */
  listPlaceLinks(
    context: unknown,
    options: unknown,
  ): Promise<ServiceResult<import("./place-links.js").PlaceLinkPage>>;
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
    async planPlaceFields(context, options) {
      return run("planPlaceFields", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!permits(access.value, "catalog.definitions", { on: "organization" })) {
          return notPermitted();
        }
        const templateKey = own(options, "templateKey");
        if (typeof templateKey !== "string" || !isTemplateKey(templateKey)) {
          return refusal(
            ["options", "templateKey"],
            "invalid_key",
            "templateKey is a template's key.",
          );
        }
        const stored = await readStoredTemplate(tx, org, templateKey);
        if (!stored?.ok) {
          return refusal(
            ["options", "templateKey"],
            stored === undefined ? "unknown_template" : "unreadable_template",
            stored === undefined
              ? "The organization has no such template."
              : "The stored template no longer reads as a template; it needs repair.",
          );
        }
        const { template, version } = stored.value;
        if (!template.appliesTo.includes("place")) {
          return refusal(
            ["options", "templateKey"],
            "not_place_template",
            "The dates and certainty fields are for a template of places.",
          );
        }
        const present = new Set(template.fields.map((f) => f.key));
        const keys = PLACE_HISTORY_FIELDS.map((f) => f.key);
        const absent = keys.filter((k) => !present.has(k));
        const held = (
          await tx.rows<{ key: string }>(sql`
            SELECT k AS key FROM unnest(${absent}::text[]) AS k
            WHERE EXISTS (
              SELECT 1 FROM public.records r
              WHERE r.organization_id = ${org}::uuid AND r.template_key = ${templateKey}
                AND (r.fields -> k) IS NOT NULL)`)
        ).map((r) => r.key);
        return {
          ok: true,
          value: Object.freeze({
            templateKey,
            templateVersion: version,
            fieldsToAdd: withPlaceHistoryFields(template, new Set(held)).added,
            fieldsThere: Object.freeze(keys.filter((k) => present.has(k))),
            fieldsHeld: Object.freeze(held),
          }),
        };
      });
    },

    async listPlaceLinks(context, options) {
      return run("listPlaceLinks", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const siteId = own(options, "siteId");
        if (!isSiteId(siteId)) {
          return refusal(["options", "siteId"], "site_required", "Name the site.");
        }
        // Only a whole site the person sees every record of, as `listItems`.
        const whole = await wholeSites(tx, org, access.value, "records.view");
        if (whole !== "all" && !whole.includes(siteId)) return notPermitted();
        const after = own(options, "after");
        if (after !== undefined && !isRecordId(after)) {
          return refusal(
            ["options", "after"],
            "invalid_after",
            "after is the previous page's next.",
          );
        }
        const { readPlaceLinks } = await import("./place-links.js");
        return { ok: true, value: await readPlaceLinks(tx, org, siteId, after) };
      });
    },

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
        // Items only: the links are an item's creator, place and relations.
        if (!stored.value.template.appliesTo.some((k) => ITEM_KINDS.has(k))) {
          return refusal(
            ["options", "templateKey"],
            "not_item_template",
            "The link fields are for a template of objects, archival units or digital assets.",
          );
        }
        const keys = [...STARTER_LINK_TERMS.keys()];
        // The link keys some record of the template holds a value in (a
        // value left from an earlier field among them).
        const held = new Set(
          (
            await tx.rows<{ key: string }>(sql`
              SELECT k AS key FROM unnest(${keys}::text[]) AS k
              WHERE EXISTS (
                SELECT 1 FROM public.records r
                WHERE r.organization_id = ${org}::uuid AND r.template_key = ${templateKey}
                  AND (r.fields -> k) IS NOT NULL)`)
          ).map((r) => r.key),
        );
        const present = new Set(stored.value.template.fields.map((f) => f.key));
        // A missing field whose key records still hold values under is not
        // added: the template save would publish or reuse those values.
        const blocked = keys.filter((k) => !present.has(k) && held.has(k));
        const planned = withStarterLinkFields(stored.value.template, new Set(blocked));
        const storedMap = await readStoredMapping(tx, org, templateKey);
        const checked =
          storedMap === undefined
            ? undefined
            : validateDublinCoreMapping(storedMap.mapping, stored.value.template);
        const mapped = new Set(
          checked?.ok === true ? checked.value.entries.map((e) => e.field) : [],
        );
        const unmapped = fittingStarterLinks(planned.template).filter((k) => !mapped.has(k));
        const mappingToAdd =
          checked?.ok === true
            ? unmapped
                .filter((k) => !held.has(k))
                .flatMap((field) => {
                  const term = STARTER_LINK_TERMS.get(field);
                  return term === undefined ? [] : [Object.freeze({ field, term })];
                })
            : [];
        return {
          ok: true,
          value: Object.freeze({
            templateKey,
            templateVersion: stored.value.version,
            fieldsToAdd: planned.added,
            fieldsInTheWay: planned.inTheWay,
            fieldsHeld: Object.freeze(blocked),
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
  const withFields = withStarterLinkFields(template, new Set(plan.value.fieldsHeld));
  if (withFields.added.length > 0) {
    // New, empty fields: nothing published changes (D-076's check still runs).
    const saved = await saveWithNewFields(service, context, withFields.template, templateVersion);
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
        if (!saved.ok) {
          // Say what was done before the refusal: the fields stay added.
          return withFields.added.length === 0
            ? saved
            : {
                ok: false,
                issues: [
                  ...saved.issues,
                  {
                    path: ["mapping"],
                    code: "fields_added",
                    message: `The fields ${withFields.added.join(", ")} were added (template version ${String(templateVersion)}), but not their Dublin Core entries. Plan again and add again to add those.`,
                  },
                ],
              };
        }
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

/** The service operations `addPlaceFields` is made of. */
export type PlaceFieldsService = Pick<
  RecordService,
  "planPlaceFields" | "readTemplate" | "saveTemplate"
>;

/**
 * Adds the fields `planPlaceFields` showed (T-210e), with the ordinary
 * `saveTemplate` at the version the plan showed (`expectedTemplateVersion`),
 * so its checks and log apply. Only adds; the fields have no Dublin Core
 * entry, so no published record shows anything new.
 */
export async function addPlaceFields(
  service: PlaceFieldsService,
  context: ServiceContext,
  options: unknown,
): Promise<ServiceResult<PlaceFieldsAdded>> {
  const expected = own(options, "expectedTemplateVersion");
  const plan = await service.planPlaceFields(context, { templateKey: own(options, "templateKey") });
  if (!plan.ok) return plan;
  const { templateKey, templateVersion, fieldsHeld } = plan.value;
  const changed = (): ServiceResult<never> =>
    refusal(
      ["options", "expectedTemplateVersion"],
      "version_conflict",
      `The template is at version ${String(templateVersion)}. Plan again and pass its templateVersion.`,
    );
  if (templateVersion !== expected) return changed();
  if (plan.value.fieldsToAdd.length === 0) {
    return {
      ok: true,
      value: Object.freeze({ templateKey, templateVersion, fieldsAdded: Object.freeze([]) }),
    };
  }
  const read = await service.readTemplate(context, templateKey);
  if (!read.ok) return read;
  if (read.value.version !== expected) return changed();
  const next = withPlaceHistoryFields(read.value.template, new Set(fieldsHeld));
  const saved = await saveWithNewFields(service, context, next.template, read.value.version);
  if (!saved.ok) return saved;
  return {
    ok: true,
    value: Object.freeze({
      templateKey,
      templateVersion: saved.value.version,
      fieldsAdded: next.added,
    }),
  };
}

// ---------------------------------------------------------------------------
/**
 * The Omeka S import's lookup by former Omeka ID (T-093c, D-527), kept here
 * so one-request mode's start-up loads no more modules: which records hold
 * an Omeka resource ID as a current `omeka_id` identifier, IDs only, for
 * system managers (the import is theirs). The import's port then reads each
 * with `readRecord`, which checks it as always.
 */

/** The identifier type's key (core's `OMEKA_ID_TYPE`, which this module doesn't load). */
export const OMEKA_ID_TYPE_KEY = "omeka_id";

/** The most records one Omeka ID may name before the lookup stops (it should name one). */
const MAX_FOUND = 5;

export interface OmekaImportOperations {
  /**
   * The records of the organization holding `omekaId` as a current
   * `omeka_id` identifier, at most a few (the type is unique, so one).
   * System managers only.
   */
  findOmekaRecords(
    context: ServiceContext,
    omekaId: unknown,
  ): Promise<ServiceResult<readonly RecordId[]>>;
  /**
   * Records copied from Omeka by hand before the import (S-1005): those with
   * no `omeka_id` whose words name an Omeka item, item set or media they came
   * from, and `also` (ones confirmed earlier, whatever their notes say now),
   * each with its files; and every `omeka_id` in use. Reads only. System
   * managers only.
   */
  findOmekaCopies(
    context: ServiceContext,
    also?: readonly string[],
  ): Promise<
    ServiceResult<{
      readonly imported: readonly number[];
      readonly records: readonly OmekaCopyRecord[];
    }>
  >;
}

/** The records read at a time while looking for copies, and the most looked at. */
const COPIES_AT_ONCE = 1_000;
const MAX_COPIES = 100_000;

export function omekaImportOperations(run: Runner): OmekaImportOperations {
  return {
    findOmekaRecords(context, omekaId) {
      return run("findOmekaRecords", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!access.value.systemManager) return notPermitted();
        if (typeof omekaId !== "number" || !Number.isSafeInteger(omekaId) || omekaId < 1) {
          return refusal(["omekaId"], "invalid_omeka_id", "An Omeka ID is a positive number.");
        }
        const rows = await tx.rows<{ id: string }>(sql`
          SELECT record_id::text AS id FROM public.record_identifiers
          WHERE organization_id = ${who.organizationId}::uuid
            AND type_key = ${OMEKA_ID_TYPE_KEY}::text AND value = ${String(omekaId)}::text
          ORDER BY record_id LIMIT ${MAX_FOUND}::integer`);
        const ids = rows.map((r) => r.id).filter((id): id is RecordId => isRecordId(id));
        return { ok: true, value: Object.freeze(ids) };
      });
    },
    findOmekaCopies(context, also = []) {
      return run("findOmekaCopies", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!access.value.systemManager) return notPermitted();
        const asked = also.filter((id) => isRecordId(id));
        const known = new Set<string>(asked);
        const org = sql`${who.organizationId}::uuid`;
        const { omekaCopyMentions } = await import("@oculus/core/omeka");
        const held = await tx.rows<{ value: string }>(sql`
          SELECT value FROM public.record_identifiers
          WHERE organization_id = ${org} AND type_key = ${OMEKA_ID_TYPE_KEY}::text`);
        const records: OmekaCopyRecord[] = [];
        for (let after = "00000000-0000-0000-0000-000000000000"; ;) {
          const rows = await tx.rows<{
            id: string;
            title: string;
            kind: string;
            site_id: string | null;
            words: readonly string[] | null;
          }>(sql`
            SELECT r.id::text AS id, r.title, r.kind, r.site_id::text AS site_id,
                   ARRAY(SELECT w #>> '{}'
                         FROM jsonb_path_query(r.fields, 'strict $.** ? (@.type() == "string")') w
                         WHERE w #>> '{}' ILIKE '%omeka%') AS words
            FROM public.records r
            WHERE r.organization_id = ${org} AND r.id > ${after}::uuid
              AND r.kind IN ('object', 'archival_unit')
              AND (r.id = ANY (${asked}::uuid[])
                   OR (r.fields::text ILIKE '%omeka%' AND NOT EXISTS (
                     SELECT 1 FROM public.record_identifiers i
                     WHERE i.organization_id = r.organization_id AND i.record_id = r.id
                       AND i.type_key = ${OMEKA_ID_TYPE_KEY}::text)))
            ORDER BY r.id
            LIMIT ${COPIES_AT_ONCE}::integer`);
          const found = rows
            .map((r) => ({ ...r, mentions: omekaCopyMentions(r.words ?? []) }))
            .filter((r) => r.mentions.length > 0 || known.has(r.id));
          // The files of each, on the record itself and on its scans.
          const files = await tx.rows<{
            item: string;
            asset: string;
            file: string;
            sha256: string;
            words: readonly string[] | null;
          }>(sql`
            SELECT coalesce(a.represents_id, a.id)::text AS item, a.id::text AS asset,
                   f.id::text AS file, f.sha256,
                   ARRAY(SELECT w #>> '{}'
                         FROM jsonb_path_query(a.fields, 'strict $.** ? (@.type() == "string")') w
                         WHERE w #>> '{}' ILIKE '%omeka%') AS words
            FROM public.records a
            JOIN public.stored_files f
              ON f.organization_id = a.organization_id AND f.record_id = a.id
            WHERE a.organization_id = ${org}
              AND (a.id = ANY (${found.map((r) => r.id)}::uuid[])
                   OR a.represents_id = ANY (${found.map((r) => r.id)}::uuid[]))
            ORDER BY f.created_at, f.id`);
          const filesOf = new Map<string, OmekaCopyRecord["files"][number][]>();
          for (const f of files) {
            const mine = filesOf.get(f.item) ?? [];
            mine.push(
              Object.freeze({
                assetId: f.asset,
                fileId: f.file,
                sha256: f.sha256,
                mediaIds: omekaCopyMentions(f.words ?? [])
                  .filter((m) => m.kind === "media")
                  .map((m) => m.omekaId),
              }),
            );
            filesOf.set(f.item, mine);
          }
          for (const r of found) {
            records.push(
              Object.freeze({
                recordId: r.id,
                title: r.title,
                kind: r.kind,
                siteId: r.site_id,
                mentions: r.mentions,
                files: Object.freeze(filesOf.get(r.id) ?? []),
              }),
            );
          }
          const last = rows.at(-1);
          if (last === undefined || rows.length < COPIES_AT_ONCE) break;
          if (records.length >= MAX_COPIES) {
            return refusal([], "too_many_records", "Too many records name an Omeka item.");
          }
          after = last.id;
        }
        return {
          ok: true,
          value: Object.freeze({
            imported: held.map((h) => Number(h.value)).filter((n) => Number.isSafeInteger(n)),
            records: Object.freeze(records),
          }),
        };
      });
    },
  };
}
