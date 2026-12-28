/**
 * Templates and identifier types through the service (T-042, D-076, D-079).
 *
 * - **Reading** (`listTemplates`, `readTemplate`, `listIdentifierTypes`):
 *   anyone holding a role in the organization that lets them see records
 *   (`records.view` anywhere) or change definitions (`catalog.definitions`),
 *   and system managers. Definitions hold field names, labels and rules,
 *   never record data.
 * - **Saving** a new version of a template (`saveTemplate`) or a new or
 *   changed identifier type (`saveIdentifierType`) needs
 *   `catalog.definitions`, which only system managers hold (John,
 *   2026-11-24, D-072). Each save is one transaction:
 *   1. the definition is locked: a template's `definition_lock`
 *      exclusively (record saves and publishing take it shared), an
 *      identifier type's row `FOR UPDATE` (record, identifier and publish
 *      checks lock the types `FOR SHARE`), so what is checked stays true
 *      until COMMIT;
 *   2. the version the person started from is compared with the stored
 *      one (`expectedVersion` for templates, 0 for a new key; the type's
 *      `tag` for identifier types, `null` for a new key): a mismatch is
 *      `version_conflict` and nothing is saved;
 *   3. core's change check (`templateChanges` over every record using the
 *      template, `identifierTypeChanges`) lists what needs a person's
 *      confirmation; the save is refused (`needs_confirmation`, one issue
 *      per change, its path `["confirm", code, key]`) until `confirm`
 *      lists exactly those changes;
 *   4. **D-076:** the published records whose public output the change
 *      may alter at once are found in the database: for a template whose
 *      public shape changes (its record kinds, a key added or removed, or
 *      anything in a field's definition but its label and help changed,
 *      `publicShapeChanged`),
 *      every published record using it or below one (`publishedAmong`
 *      with `below`; inherited fields carry values down, D-013); for an
 *      identifier type made public (or a new public one adopting left-over
 *      numbers), every published record holding a number of it or below
 *      one (`publishedHoldingType`, which for a new type also locks those
 *      records `FOR SHARE` so a publication in the meantime waits or is
 *      counted). A superset of the records whose output changes, never
 *      fewer. The person
 *      must hold `records.publish` on every one of them (else
 *      `not_permitted`, with no count) and confirm them explicitly
 *      (`confirmPublished: true`); until then the save is refused with
 *      `publishes_records` and one `published_record_affected` issue per
 *      record (its path `["publishedRecords", id]`, every one a record the
 *      person may publish and so see);
 *      Too many to list are confirmed by their number instead
 *      (`confirmPublishedCount`: S-039, S-118, S-1662);
 *   5. the new version is stored, and a template's Dublin Core mapping loses
 *      the entries of fields it no longer has or no longer shows (S-1660).
 *
 * A template keeps every record kind that its records or a record type
 * starting from it still use (`kind_in_use`, S-1663): without it those
 * records could be neither saved nor shown.
 *
 * A change's message counts every record of the organization it affects,
 * on every site; only system managers, who see every record, save
 * definitions, so this tells nobody anything hidden. The `records.publish`
 * check of step 4 holds for system managers at once; it stays as a second
 * line should definitions ever be granted to a role again.
 */
import { createHash } from "node:crypto";
import {
  IssueList,
  MAX_RECORD_SET,
  holdsAnywhere,
  identifierTypeChanges,
  isPlainObject,
  isRecordTypeKey,
  isTemplateKey,
  issue,
  permits,
  readPlainData,
  recordTypeChanges,
  templateChanges,
  validateIdentifierType,
  validateNewIdentifierType,
  RIGHTS_FIELD_KEY,
  RIGHTS_REQUIRED_KINDS,
  validateDublinCoreMapping,
  mappingFromPreset,
  presetDublinCoreMapping,
  standardPreset,
  templateFromPreset,
  validateRecordType,
  validateTemplate,
  type Access,
  type DublinCoreMapping,
  type FieldTemplate,
  type IdentifierType,
  type Issue,
  type JsonValue,
  type OrganizationId,
  type RecordId,
  type RecordType,
} from "@oculus/core";
import {
  identifierKeyInUse,
  insertIdentifierType,
  insertRecordTypeVersion,
  insertTemplateVersion,
  listRecordTypes,
  listTemplates as listStoredTemplates,
  lockDefinition,
  lockIdentifierType,
  publishedAmong,
  publishedHoldingType,
  countPublishedHoldingType,
  publishedUsingTemplate,
  countPublishedUsingTemplate,
  readIdentifierTypes,
  readRecordPlace,
  readRecordType as readStoredRecordType,
  readRecordsOfRecordType,
  readRecordsUsingTemplate,
  readDublinCoreMapping as readStoredMapping,
  readRecordsForChecks,
  readTemplate as readStoredTemplate,
  updateIdentifierType,
  writeDublinCoreMapping,
  type Queryable,
  type TemplateSummary,
} from "@oculus/db";
import { RecordAccess, actorUser, notPermitted, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceContext, ServiceResult } from "./service.js";

/** The most records one template save compares (core's own limit is higher). */
export const MAX_TEMPLATE_RECORDS = 50_000;

/** A template as read: its current or asked-for version. */
export interface TemplateVersion {
  readonly key: string;
  readonly version: number;
  readonly template: FieldTemplate;
}

/** An identifier type as read, with the tag an edit starts from. */
export interface TaggedIdentifierType {
  readonly type: IdentifierType;
  /** Changes whenever the stored definition changes: what `saveIdentifierType` compares. */
  readonly tag: string;
}

/** A saved template version, with the published records it changed at once (D-076). */
export interface SavedTemplate extends TemplateVersion {
  readonly publishedRecords: readonly RecordId[];
}

/** A saved record type version (T-047b1). */
export interface SavedRecordType {
  readonly key: string;
  readonly version: number;
  readonly recordType: RecordType;
}

/** A saved identifier type, with the published records it changed at once (D-076). */
export interface SavedIdentifierType extends TaggedIdentifierType {
  readonly publishedRecords: readonly RecordId[];
  /**
   * Published records a new format took off the public sites (S-033,
   * D-091): their public number no longer fits it. Confirmed before saving.
   */
  readonly droppedFromPublic?: readonly RecordId[];
}

/** A template's Dublin Core mapping as read (T-050b, D-096): version 0 and `null` when none is stored. */
export interface DublinCoreMappingVersion {
  readonly key: string;
  readonly version: number;
  readonly mapping: unknown;
}

/** A saved mapping, with the published records it changed at once (D-076). */
export interface SavedDublinCoreMapping extends DublinCoreMappingVersion {
  /** The published records it showed on at once, when few enough to list. */
  readonly publishedRecords: readonly RecordId[];
  /** How many there were (more than `publishedRecords` holds past the list's limit, S-039). */
  readonly publishedRecordCount: number;
}

/** A template made from a built-in preset, with its Dublin Core mapping (T-137b, D-292). */
export interface TemplateFromPreset {
  readonly key: string;
  readonly version: number;
  readonly template: FieldTemplate;
  /** The preset's mapping's version, or 0 when the preset has none. */
  readonly mappingVersion: number;
}

export interface DefinitionOperations {
  /** The organization's templates at their current versions. */
  listTemplates(context: ServiceContext): Promise<ServiceResult<readonly TemplateVersion[]>>;
  /** One template: its current version, or `version` if given. */
  readTemplate(
    context: ServiceContext,
    key: string,
    version?: number,
  ): Promise<ServiceResult<TemplateVersion>>;
  /**
   * Stores `template` as the next version of its key (`expectedVersion`:
   * the version the edit started from, 0 for a new key). See the module
   * header for `confirm` and `confirmPublished`.
   */
  saveTemplate(
    context: ServiceContext,
    template: unknown,
    options: unknown,
  ): Promise<ServiceResult<SavedTemplate>>;
  /**
   * Stores `recordType` as the next version of its key (T-047b1, D-037,
   * D-053), for those who may change definitions: `expectedVersion` is the
   * version the edit started from, 0 for a new key. The type is checked by
   * core against its default template as stored. A change of kind that
   * leaves records of the type with another kind (they then fail
   * `wrong_kind` until moved) is refused with `needs_confirmation` until
   * `confirm` names it (`{ code: "kind_changed", key }`). The label,
   * description and default template change nothing a record holds or
   * shows, so they ask nothing; nor does a type change by itself show or
   * hide anything on the public sites, so there is no `confirmPublished`.
   */
  saveRecordType(
    context: ServiceContext,
    recordType: unknown,
    options: unknown,
  ): Promise<ServiceResult<SavedRecordType>>;
  /**
   * A new template copied from one of core's built-in presets
   * (`STANDARD_PRESETS`: DACS, ISAD(G), RAD, Spectrum, Dublin Core) under
   * `key`, with the preset's Dublin Core mapping saved beside it, in one
   * transaction (T-137b, D-292). For those who may change definitions. Only
   * a new key: an existing template is never replaced (`template_exists`).
   * A new template has no records, so nothing published changes.
   */
  createTemplateFromPreset(
    context: ServiceContext,
    input: { readonly preset: unknown; readonly key: unknown; readonly label?: unknown },
  ): Promise<ServiceResult<TemplateFromPreset>>;
  /** A template's stored Dublin Core mapping (T-050b, D-096), for anyone who may read templates. */
  readDublinCoreMapping(
    context: ServiceContext,
    key: string,
  ): Promise<ServiceResult<DublinCoreMappingVersion>>;
  /**
   * Stores a template's Dublin Core mapping (those who may change
   * definitions, D-072), checked against the template's current version,
   * from `expectedVersion` (0 when none is stored). A change that shows
   * values at once on published records using the template needs
   * `confirmPublished` (D-076).
   */
  saveDublinCoreMapping(
    context: ServiceContext,
    key: string,
    mapping: unknown,
    options: unknown,
  ): Promise<ServiceResult<SavedDublinCoreMapping>>;
  /** The organization's identifier types, each with its tag. */
  listIdentifierTypes(
    context: ServiceContext,
  ): Promise<ServiceResult<readonly TaggedIdentifierType[]>>;
  /**
   * Stores a new identifier type (`expectedTag: null`) or replaces one
   * (`expectedTag`: the tag the edit started from). See the module header.
   */
  saveIdentifierType(
    context: ServiceContext,
    type: unknown,
    options: unknown,
  ): Promise<ServiceResult<SavedIdentifierType>>;
}

interface Who {
  organizationId: OrganizationId;
  actor: string;
}

function refusal<T>(path: (string | number)[], code: string, message: string): ServiceResult<T> {
  return { ok: false, issues: [issue(path, code, message)] };
}

/** An own data property, never a getter's result or a proxy trap's. */
function own(input: unknown, key: string): unknown {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const d = Object.getOwnPropertyDescriptor(input, key);
    return d !== undefined && "value" in d ? (d.value as unknown) : undefined;
  } catch {
    return undefined;
  }
}

const DEFINITION_LIMITS = {
  maxDepth: 16,
  maxValues: 200_000,
  maxStringLength: 100_000,
  maxKeyLength: 200,
  maxTotalChars: 2_000_000,
} as const;

/** A plain copy of an untrusted object, or the issues. */
function plainObject(
  input: unknown,
  what: string,
): ServiceResult<Readonly<Record<string, JsonValue>>> {
  const issues = new IssueList();
  let copy: JsonValue | undefined;
  try {
    copy = readPlainData(input, [], DEFINITION_LIMITS, issues);
  } catch {
    return refusal([], "unreadable", `The ${what} could not be read as plain data.`);
  }
  if (copy === undefined || !isPlainObject(copy)) {
    return issues.items.length > 0
      ? { ok: false, issues: issues.items }
      : refusal([], "not_an_object", `The ${what} must be a plain object.`);
  }
  return { ok: true, value: copy };
}

/** Options with only `allowed` keys. */
function readOptions(
  input: unknown,
  allowed: readonly string[],
): ServiceResult<Readonly<Record<string, JsonValue>>> {
  if (input === undefined) return { ok: true, value: {} };
  const copied = plainObject(input, "options");
  if (!copied.ok) return copied;
  for (const key of Object.keys(copied.value)) {
    if (!allowed.includes(key)) {
      return refusal(
        ["options", key],
        "unknown_property",
        `The options are ${allowed.join(", ")}.`,
      );
    }
  }
  return copied;
}

/** `confirm`: a list of `{ code, key }`, as a set of `code\0key`. */
function readConfirm(options: Readonly<Record<string, JsonValue>>): ServiceResult<Set<string>> {
  const list = options.confirm;
  if (list === undefined) return { ok: true, value: new Set() };
  const bad = refusal<Set<string>>(
    ["options", "confirm"],
    "invalid_option",
    "confirm lists the confirmed changes as { code, key }.",
  );
  if (!Array.isArray(list) || list.length > 10_000) return bad;
  const out = new Set<string>();
  for (const item of list as readonly JsonValue[]) {
    if (!isPlainObject(item)) return bad;
    const code = own(item, "code");
    const key = own(item, "key");
    if (typeof code !== "string" || typeof key !== "string") return bad;
    out.add(`${code}\u0000${key}`);
  }
  return { ok: true, value: out };
}

function readConfirmPublished(
  options: Readonly<Record<string, JsonValue>>,
): ServiceResult<boolean> {
  const value = options.confirmPublished;
  if (value === undefined) return { ok: true, value: false };
  if (typeof value !== "boolean") {
    return refusal(
      ["options", "confirmPublished"],
      "invalid_option",
      "confirmPublished is true or false.",
    );
  }
  return { ok: true, value };
}

/** `confirmPublishedCount`: how many published records the person was told a change shows on. */
function readConfirmCount(
  options: Readonly<Record<string, JsonValue>>,
): ServiceResult<number | undefined> {
  const value = options.confirmPublishedCount;
  if (value === undefined) return { ok: true, value: undefined };
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value >= 2 ** 31 - 1) {
    return refusal(
      ["options", "confirmPublishedCount"],
      "invalid_option",
      "confirmPublishedCount is the number of published records the change shows on.",
    );
  }
  return { ok: true, value };
}

/**
 * Too many published records to list (S-039, S-118, S-1662): a first
 * mapping, a type made public or a field added has no smaller steps, so the
 * change is confirmed by its exact count, read under the definition's lock.
 * A count out of date (records published or withdrawn since) asks again.
 * Only a system manager, who may publish every record, may do it: a list
 * can't be checked record by record here. `undefined` when `confirmed` is
 * the count and the save may go on with nothing listed. `what` and `check`
 * are the message's words for what is shown and what to look at first.
 */
async function countedGate(
  checker: RecordAccess,
  count: () => Promise<number>,
  confirmed: number | undefined,
  what: "values" | "numbers",
  check: "mapping" | "type" | "template",
): Promise<ServiceResult<never> | undefined> {
  if (!checker.access.systemManager) {
    return refusal(
      [],
      "not_permitted",
      `This change would show ${what} at once on published records you may not publish.`,
    );
  }
  const counted = await count();
  if (confirmed === counted) return undefined;
  return {
    ok: false,
    issues: [
      issue(
        ["confirmPublishedCount"],
        "publishes_records",
        `This change shows ${what} at once on ${String(counted)} published records, too many to list one by one. Check the ${check}, then confirm that number (confirmPublishedCount).`,
      ),
      issue(
        ["publishedRecordCount", counted],
        "published_records_counted",
        "The number of published records the change shows on.",
      ),
    ],
  };
}

/** Whether records of the template's kinds are published only with their rights (D-012). */
function needsRights(template: FieldTemplate): boolean {
  return template.appliesTo.some((k) => (RIGHTS_REQUIRED_KINDS as readonly string[]).includes(k));
}

const mapsRights = (entries: readonly { readonly field: string; readonly term: string }[]) =>
  entries.some(
    (e) => e.field === RIGHTS_FIELD_KEY && (e.term === "rights" || e.term === "license"),
  );

/**
 * The mapping without the fields `template` no longer has or keeps to staff
 * (S-1660), or `undefined` when it is to be left as it is: nothing goes, it
 * doesn't read as a mapping, or it would lose the rights the records can't
 * be published without (they are off the public sites either way, and back
 * when the field is). Only entries go: nothing new is ever shown.
 */
function mappingFor(template: FieldTemplate, stored: unknown): DublinCoreMapping | undefined {
  const entries = own(stored, "entries");
  if (!Array.isArray(entries)) return undefined;
  const shown = new Set(template.fields.filter((f) => f.visibility === "public").map((f) => f.key));
  const kept = (entries as unknown[]).filter((e) => {
    const field = own(e, "field");
    return typeof field === "string" && shown.has(field);
  });
  if (kept.length === entries.length) return undefined;
  const valid = validateDublinCoreMapping({ ...(stored as object), entries: kept }, template);
  if (!valid.ok || (needsRights(template) && !mapsRights(valid.value.entries))) return undefined;
  return valid.value;
}

/** The changes needing confirmation, unless `confirmed` names exactly those. */
function unconfirmed(
  needed: readonly { code: string; key: string; message: string }[],
  confirmed: ReadonlySet<string>,
): Issue[] {
  const keys = new Set(needed.map((c) => `${c.code}\u0000${c.key}`));
  if (keys.size === confirmed.size && [...keys].every((k) => confirmed.has(k))) return [];
  return needed.map((c) => issue(["confirm", c.code, c.key], "needs_confirmation", c.message));
}

/** Whether the person may read definitions at all. */
function mayRead(access: Access): boolean {
  return (
    holdsAnywhere(access, "records.view") ||
    permits(access, "catalog.definitions", { on: "organization" })
  );
}

function mayChangeDefinitions(access: Access): boolean {
  return permits(access, "catalog.definitions", { on: "organization" });
}

/** JSON with every object's keys sorted, so equal values give equal text whatever their key order. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.keys(value)
      .sort()
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * An identifier type's tag: a digest of its definition (keys sorted, so the
 * stored JSON's own key order doesn't matter). Any change gives a new tag.
 */
export function identifierTypeTag(type: IdentifierType): string {
  return createHash("sha256").update(canonicalJson(type)).digest("base64url").slice(0, 32);
}

const TAG = /^[A-Za-z0-9_-]{32}$/;

const WRONG_ORGANIZATION = "This names another organization than the one you are working in.";

/**
 * @internal Exported for its own test only (not from the package index):
 * today only system managers save definitions, so through the service this
 * check always passes; the test exercises its `records.publish` second line
 * directly with other people's access.
 *
 * D-076: the published records a change makes values public on. Every one
 * must be one the person may publish (`records.publish` where it is), else
 * `not_permitted` with no count; without `confirmPublished`, the refusal
 * lists them. `undefined` when the save may go on.
 */
export async function publishedGate(
  tx: Queryable,
  who: Who,
  checker: RecordAccess,
  affected: readonly RecordId[] | undefined,
  confirmed: boolean,
): Promise<ServiceResult<never> | undefined> {
  if (affected === undefined) {
    return refusal(
      [],
      "too_many_records",
      "This change would show values on too many published records to list. Change it in smaller steps.",
    );
  }
  if (affected.length === 0) return undefined;
  if (!checker.access.systemManager) {
    for (const id of affected) {
      const place = await readRecordPlace(tx, who.organizationId, id);
      const denied =
        place === undefined
          ? notPermitted()
          : await checker.onRecord(
              {
                kind: place.kind,
                id,
                parentId: place.parentId,
                represents: place.represents,
                siteId: place.siteId,
              },
              ["records.publish"],
            );
      if (denied) {
        return refusal(
          [],
          "not_permitted",
          "This change would show values at once on published records you may not publish.",
        );
      }
    }
  }
  if (confirmed) return undefined;
  return {
    ok: false,
    issues: [
      issue(
        ["confirmPublished"],
        "publishes_records",
        `This change shows values at once on ${String(affected.length)} published record(s). Check them, then confirm (confirmPublished).`,
      ),
      ...affected.map((id) =>
        issue(
          ["publishedRecords", id],
          "published_record_affected",
          "This published record would show the change at once.",
        ),
      ),
    ],
  };
}

/**
 * Whether two versions of a template differ in anything that can decide
 * what the public sites show of a record using it or below one: the record
 * kinds it applies to, the set of keys, or anything in a field's definition
 * but its `label` and `help` (visibility, inheritance, kind, repeatability,
 * `maxLength`, list options with their labels, vocabularies, identifier
 * types, record kinds, standards, `required`). Public output drops an
 * inherited value that fails the child's field definition, so a field that
 * accepts more values can put a value that was never public on a published
 * child (review B5): every such change counts.
 */
export function publicShapeChanged(before: FieldTemplate, after: FieldTemplate): boolean {
  const shape = (t: FieldTemplate): string => {
    const fields: Record<string, string> = {};
    for (const f of t.fields) {
      const rest: Record<string, unknown> = { ...f };
      delete rest.label;
      delete rest.help;
      fields[f.key] = canonicalJson(rest);
    }
    return canonicalJson({ appliesTo: [...t.appliesTo].sort(), fields });
  };
  return shape(before) !== shape(after);
}

export function definitionOperations(
  run: Runner,
  settings: { readonly maxListedPublished?: number | undefined } = {},
): DefinitionOperations {
  async function readerAccess(tx: Queryable, who: Who): Promise<ServiceResult<Access>> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!mayRead(access.value)) return notPermitted();
    return { ok: true, value: access.value };
  }

  async function writerAccess(tx: Queryable, who: Who): Promise<ServiceResult<Access>> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!mayChangeDefinitions(access.value)) return notPermitted();
    return { ok: true, value: access.value };
  }

  /** The most published records listed for confirming (tests set fewer). */
  const listLimit =
    settings.maxListedPublished === undefined ? {} : { limit: settings.maxListedPublished };

  /**
   * Refused when `after` leaves out a record kind that `records` (those
   * using the template) or a record type starting from it still have
   * (S-1663): they could then be neither saved nor shown to the public.
   */
  async function keepsKinds(
    tx: Queryable,
    org: OrganizationId,
    before: FieldTemplate,
    after: FieldTemplate,
    records: readonly Record<string, unknown>[],
  ): Promise<ServiceResult<never> | undefined> {
    const gone = new Set<string>(before.appliesTo.filter((k) => !after.appliesTo.includes(k)));
    if (gone.size === 0) return undefined;
    const using = records.filter((r) => typeof r.kind === "string" && gone.has(r.kind)).length;
    if (using > 0) {
      return refusal(
        ["appliesTo"],
        "kind_in_use",
        `${using === 1 ? "1 record" : `${String(using)} records`} of a kind you left out still ${using === 1 ? "uses" : "use"} this template. Move ${using === 1 ? "it" : "them"} to another template first.`,
      );
    }
    const types = (await listRecordTypes(tx, org)).filter(
      (t) => t.defaultTemplateKey === after.key && gone.has(t.kind),
    );
    if (types.length === 0) return undefined;
    return refusal(
      ["appliesTo"],
      "kind_in_use",
      `The record type ${types.map((t) => `“${t.label}”`).join(", ")} starts from this template and is of a kind you left out. Give it another template first.`,
    );
  }

  return {
    async listTemplates(context) {
      return run("listTemplates", context, async (tx, who) => {
        const access = await readerAccess(tx, who);
        if (!access.ok) return access;
        const list: readonly TemplateSummary[] = await listStoredTemplates(tx, who.organizationId);
        return { ok: true, value: list };
      });
    },

    async readTemplate(context, key, version) {
      return run("readTemplate", context, async (tx, who) => {
        const access = await readerAccess(tx, who);
        if (!access.ok) return access;
        const unknown = refusal<TemplateVersion>(
          ["key"],
          "unknown_template",
          "The organization has no such template.",
        );
        if (!isTemplateKey(key)) return unknown;
        if (
          version !== undefined &&
          (!Number.isInteger(version) || version < 1 || version >= 2 ** 31 - 1)
        ) {
          return unknown;
        }
        const stored = await readStoredTemplate(tx, who.organizationId, key, version);
        if (stored === undefined) return unknown;
        if (!stored.ok) {
          return refusal(
            ["key"],
            "unreadable_template",
            "The stored template no longer reads as a template; it needs repair.",
          );
        }
        return {
          ok: true,
          value: Object.freeze({
            key,
            version: stored.value.version,
            template: stored.value.template,
          }),
        };
      });
    },

    async saveTemplate(context, templateInput, saveOptions) {
      return run("saveTemplate", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await writerAccess(tx, who);
        if (!access.ok) return access;
        const changedBy = actorUser(who.actor);
        if (changedBy === undefined) return notPermitted();
        const opts = readOptions(saveOptions, [
          "expectedVersion",
          "confirm",
          "confirmPublished",
          "confirmPublishedCount",
        ]);
        if (!opts.ok) return opts;
        const expected = opts.value.expectedVersion;
        if (
          typeof expected !== "number" ||
          !Number.isInteger(expected) ||
          expected < 0 ||
          expected >= 2 ** 31 - 1
        ) {
          return refusal(
            ["options", "expectedVersion"],
            "invalid_version",
            "Name the version the edit started from: 0 for a new template.",
          );
        }
        const confirm = readConfirm(opts.value);
        if (!confirm.ok) return confirm;
        const confirmPublished = readConfirmPublished(opts.value);
        if (!confirmPublished.ok) return confirmPublished;
        const confirmCount = readConfirmCount(opts.value);
        if (!confirmCount.ok) return confirmCount;
        const copied = plainObject(templateInput, "template");
        if (!copied.ok) return copied;
        const named = copied.value.organizationId;
        if (named !== undefined && named !== org) {
          return refusal(["organizationId"], "wrong_organization", WRONG_ORGANIZATION);
        }
        const valid = validateTemplate({ ...copied.value, organizationId: org });
        if (!valid.ok) return valid;
        const template = valid.value;
        // The arrangement lock first (for scoped grants), as record saves
        // take it before their definition locks (D-065, D-067), so the two
        // never wait for each other in opposite orders.
        const checker = new RecordAccess(tx, org, access.value);
        await checker.settle();
        // Exclusive until COMMIT: record saves and publishing (shared) wait.
        await lockDefinition(tx, org, "template", template.key, true);
        const current = await readStoredTemplate(tx, org, template.key);
        if (current !== undefined && !current.ok) {
          return refusal(
            ["key"],
            "unreadable_template",
            "The stored template no longer reads as a template; it needs repair.",
          );
        }
        const storedVersion = current?.value.version ?? 0;
        if (storedVersion !== expected) {
          return refusal(
            ["options", "expectedVersion"],
            "version_conflict",
            storedVersion === 0
              ? "There is no such template yet; save it as a new one (version 0)."
              : `The template was saved by someone else; it is now at version ${String(storedVersion)}. Read it again.`,
          );
        }
        let affected: readonly RecordId[] | undefined = [];
        let needed: { code: string; key: string; message: string }[] = [];
        if (current !== undefined) {
          const records = await readRecordsUsingTemplate(
            tx,
            org,
            template.key,
            MAX_TEMPLATE_RECORDS,
          );
          if (records === undefined || records.length > MAX_RECORD_SET) {
            return refusal(
              [],
              "too_many_records",
              "Too many records use this template to check the change here.",
            );
          }
          const kept = await keepsKinds(tx, org, current.value.template, template, records);
          if (kept) return kept;
          const compared = templateChanges(current.value.template, template, records);
          if (!compared.ok) return compared;
          const changes = compared.value.changes;
          needed = changes
            .filter((c) => c.needsConfirmation)
            .map((c) => ({ code: c.code, key: c.key, message: c.message }));
          // D-076: what the public sites show of a record depends on its own
          // template and, through inherited fields (D-013), on its ancestors'
          // templates: a key added or removed, or any change to a field's
          // definition but its label and help (public output drops an
          // inherited value the child's field refuses), can change the public
          // output of every record using this template and of every record
          // below one (a new inherited public key shows an ancestor's value
          // on a published child; a removed "stopper" key lets a
          // grandparent's value through). core's change list doesn't report
          // all of these (a new key no record holds is no change to it), so
          // the shapes are compared here, and every published record at or
          // below this template's records counts: a superset of those
          // whose output changes, never fewer.
          if (publicShapeChanged(current.value.template, template)) {
            const ids = records
              .map((r) => r.id)
              .filter((id): id is RecordId => typeof id === "string");
            affected = await publishedAmong(tx, org, ids, { below: true, ...listLimit });
            if (affected === undefined) {
              const counted = await countedGate(
                checker,
                async () =>
                  (await publishedAmong(tx, org, ids, { below: true, all: true }))?.length ?? 0,
                confirmCount.value,
                "values",
                "template",
              );
              if (counted) return counted;
              affected = [];
            }
          }
        }
        const gate = await publishedGate(tx, who, checker, affected, confirmPublished.value);
        if (gate) return gate;
        const notConfirmed = unconfirmed(needed, confirm.value);
        if (notConfirmed.length > 0) return { ok: false, issues: notConfirmed };
        const saved = await insertTemplateVersion(tx, template);
        if (!saved.ok) return saved;
        // Public output refuses a mapping that names a field the template
        // hasn't got or keeps to staff, and with it every published record.
        const mapped = await readStoredMapping(tx, org, template.key, { lock: true });
        const fitting = mapped && mappingFor(template, mapped.mapping);
        if (mapped && fitting) {
          const written = await writeDublinCoreMapping(tx, fitting, mapped.version, changedBy);
          if (!written.ok) return written;
        }
        return {
          ok: true,
          value: Object.freeze({
            key: template.key,
            version: saved.value.version,
            template: saved.value.template,
            publishedRecords: Object.freeze([...(affected ?? [])]),
          }),
        };
      });
    },

    async saveRecordType(context, typeInput, saveOptions) {
      return run("saveRecordType", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await writerAccess(tx, who);
        if (!access.ok) return access;
        const opts = readOptions(saveOptions, ["expectedVersion", "confirm"]);
        if (!opts.ok) return opts;
        const expected = opts.value.expectedVersion;
        if (
          typeof expected !== "number" ||
          !Number.isInteger(expected) ||
          expected < 0 ||
          expected >= 2 ** 31 - 1
        ) {
          return refusal(
            ["options", "expectedVersion"],
            "invalid_version",
            "Name the version the edit started from: 0 for a new record type.",
          );
        }
        const confirm = readConfirm(opts.value);
        if (!confirm.ok) return confirm;
        const copied = plainObject(typeInput, "record type");
        if (!copied.ok) return copied;
        const named = copied.value.organizationId;
        if (named !== undefined && named !== org) {
          return refusal(["organizationId"], "wrong_organization", WRONG_ORGANIZATION);
        }
        const input: Readonly<Record<string, JsonValue>> = { ...copied.value, organizationId: org };
        const key = input.key;
        if (typeof key !== "string" || !isRecordTypeKey(key)) {
          return refusal(
            ["key"],
            "invalid_key",
            "A record type's key is 1 to 64 lower case letters, digits, hyphens and underscores, starting with a letter.",
          );
        }
        // The arrangement lock first, then the type's own, exclusive until
        // COMMIT: record saves, which check against the type (shared), wait.
        const checker = new RecordAccess(tx, org, access.value);
        await checker.settle();
        await lockDefinition(tx, org, "record_type", key, true);
        const current = await readStoredRecordType(tx, org, key);
        if (current !== undefined && !current.ok) {
          return refusal(
            ["key"],
            "unreadable_record_type",
            "The stored record type no longer reads as a record type (its default template may have changed); it needs repair.",
          );
        }
        const storedVersion = current?.value.version ?? 0;
        if (storedVersion !== expected) {
          return refusal(
            ["options", "expectedVersion"],
            "version_conflict",
            storedVersion === 0
              ? "There is no such record type yet; save it as a new one (version 0)."
              : `The record type was saved by someone else; it is now at version ${String(storedVersion)}. Read it again.`,
          );
        }
        // Checked against its default template as stored, before anything
        // is compared or asked: nobody confirms a change that can't be saved.
        // (insertRecordTypeVersion checks again, and stores only if that
        // template is still the one checked.)
        const templateKey = input.defaultTemplateKey;
        const template =
          typeof templateKey === "string" && isTemplateKey(templateKey)
            ? await readStoredTemplate(tx, org, templateKey)
            : undefined;
        if (template?.ok === true) {
          const valid = validateRecordType(input, template.value.template);
          if (!valid.ok) return valid;
        }
        let needed: { code: string; key: string; message: string }[] = [];
        // Only a change of kind can strand records (the key is the path's,
        // so it never changes here); the records are read only then.
        if (current !== undefined && current.value.recordType.kind !== input.kind) {
          const was = current.value.recordType;
          const records = await readRecordsOfRecordType(tx, org, key, MAX_TEMPLATE_RECORDS);
          if (records === undefined || records.length > MAX_RECORD_SET) {
            return refusal(
              [],
              "too_many_records",
              "Too many records use this record type to check the change here.",
            );
          }
          const compared = recordTypeChanges(was, input, { recordTypes: [was], records });
          if (!compared.ok) return compared;
          needed = compared.value.changes
            .filter((c) => c.needsConfirmation)
            .map((c) => ({ code: c.code, key: c.type, message: c.message }));
        }
        const notConfirmed = unconfirmed(needed, confirm.value);
        if (notConfirmed.length > 0) return { ok: false, issues: notConfirmed };
        const saved = await insertRecordTypeVersion(tx, input);
        if (!saved.ok) return saved;
        return {
          ok: true,
          value: Object.freeze({
            key,
            version: saved.value.version,
            recordType: saved.value.recordType,
          }),
        };
      });
    },

    async createTemplateFromPreset(context, input) {
      return run("createTemplateFromPreset", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await writerAccess(tx, who);
        if (!access.ok) return access;
        const changedBy = actorUser(who.actor);
        if (changedBy === undefined) return notPermitted();
        const presetKey = own(input, "preset");
        const preset = standardPreset(presetKey);
        if (preset === undefined) {
          return refusal(
            ["preset"],
            "unknown_preset",
            "There is no built-in preset with that key.",
          );
        }
        const key = own(input, "key");
        if (typeof key !== "string" || !isTemplateKey(key)) {
          return refusal(
            ["key"],
            "invalid_key",
            "A template key is 1 to 64 lower case letters, digits, hyphens and underscores, starting with a letter.",
          );
        }
        const label = own(input, "label");
        if (label !== undefined && typeof label !== "string") {
          return refusal(["label"], "invalid_label", "The label is text.");
        }
        const made = templateFromPreset(
          {
            ...preset,
            key,
            ...(label === undefined || label.trim() === "" ? {} : { label: label.trim() }),
          },
          org,
        );
        if (!made.ok) return made;
        const template = made.value;
        // The locks in the order saveTemplate takes them (D-065, D-067).
        const checker = new RecordAccess(tx, org, access.value);
        await checker.settle();
        await lockDefinition(tx, org, "template", key, true);
        const current = await readStoredTemplate(tx, org, key);
        if (current !== undefined) {
          return refusal(
            ["key"],
            "template_exists",
            "The organization already has a template with this key; choose another.",
          );
        }
        const saved = await insertTemplateVersion(tx, template);
        if (!saved.ok) return saved;
        let mappingVersion = 0;
        const presetMapping = presetDublinCoreMapping(preset.key);
        if (presetMapping !== undefined) {
          // A mapping left over from a template of this key that was never
          // stored can't exist (mappings need their template), so version 0.
          const mapping = mappingFromPreset(presetMapping, saved.value.template);
          if (!mapping.ok) return mapping;
          const written = await writeDublinCoreMapping(tx, mapping.value, 0, changedBy);
          if (!written.ok) return written;
          mappingVersion = written.value.version;
        }
        return {
          ok: true,
          value: Object.freeze({
            key,
            version: saved.value.version,
            template: saved.value.template,
            mappingVersion,
          }),
        };
      });
    },

    async readDublinCoreMapping(context, key) {
      return run("readDublinCoreMapping", context, async (tx, who) => {
        const access = await readerAccess(tx, who);
        if (!access.ok) return access;
        const unknown = refusal<DublinCoreMappingVersion>(
          ["key"],
          "unknown_template",
          "The organization has no such template.",
        );
        if (!isTemplateKey(key)) return unknown;
        const template = await readStoredTemplate(tx, who.organizationId, key);
        if (template === undefined) return unknown;
        const stored = await readStoredMapping(tx, who.organizationId, key);
        return {
          ok: true,
          value: Object.freeze({
            key,
            version: stored?.version ?? 0,
            mapping: stored?.mapping ?? null,
          }),
        };
      });
    },

    async saveDublinCoreMapping(context, key, mappingInput, saveOptions) {
      return run("saveDublinCoreMapping", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await writerAccess(tx, who);
        if (!access.ok) return access;
        const changedBy = actorUser(who.actor);
        if (changedBy === undefined) return notPermitted();
        const opts = readOptions(saveOptions, [
          "expectedVersion",
          "confirmPublished",
          "confirmPublishedCount",
        ]);
        if (!opts.ok) return opts;
        const confirmCount = readConfirmCount(opts.value);
        if (!confirmCount.ok) return confirmCount;
        const expected = opts.value.expectedVersion;
        if (
          typeof expected !== "number" ||
          !Number.isInteger(expected) ||
          expected < 0 ||
          expected >= 2 ** 31 - 1
        ) {
          return refusal(
            ["options", "expectedVersion"],
            "invalid_version",
            "Name the version the edit started from: 0 when the template has no mapping yet.",
          );
        }
        const confirmPublished = readConfirmPublished(opts.value);
        if (!confirmPublished.ok) return confirmPublished;
        const unknown = refusal<SavedDublinCoreMapping>(
          ["key"],
          "unknown_template",
          "The organization has no such template.",
        );
        if (!isTemplateKey(key)) return unknown;
        const copied = plainObject(mappingInput, "mapping");
        if (!copied.ok) return copied;
        const named = copied.value.organizationId;
        if (named !== undefined && named !== org) {
          return refusal(["organizationId"], "wrong_organization", WRONG_ORGANIZATION);
        }
        const namedTemplate = copied.value.template;
        if (namedTemplate !== undefined && namedTemplate !== key) {
          return refusal(["template"], "wrong_key", "The mapping's template is the address's.");
        }
        // The arrangement lock first (scoped grants), then the template's,
        // exclusively: the order record saves and template saves take them
        // in (D-065, D-067), so the template can't change under the check.
        const checker = new RecordAccess(tx, org, access.value);
        await checker.settle();
        await lockDefinition(tx, org, "template", key, true);
        const template = await readStoredTemplate(tx, org, key);
        if (template === undefined) return unknown;
        if (!template.ok) {
          return refusal(
            ["key"],
            "unreadable_template",
            "The stored template no longer reads as a template; it needs repair.",
          );
        }
        const valid = validateDublinCoreMapping(
          { ...copied.value, template: key, organizationId: org },
          template.value.template,
        );
        if (!valid.ok) return valid;
        // Public output refuses a mapping that leaves out the rights for the
        // kinds published only with them (core's `rights_not_mapped`), so
        // saving one would take every such published record off the public
        // sites at once: refused here with the same rule.
        if (needsRights(template.value.template) && !mapsRights(valid.value.entries)) {
          return refusal(
            ["entries"],
            "rights_not_mapped",
            `The mapping must map the ${RIGHTS_FIELD_KEY} field to rights or license: this template's records can't be published without their rights.`,
          );
        }
        const stored = await readStoredMapping(tx, org, key, { lock: true });
        const storedVersion = stored?.version ?? 0;
        if (storedVersion !== expected) {
          return refusal(
            ["options", "expectedVersion"],
            "version_conflict",
            storedVersion === 0
              ? "This template has no mapping yet; save it as a new one (version 0)."
              : `The mapping was changed by someone else; it is now at version ${String(storedVersion)}. Read it again.`,
          );
        }
        // D-076: the mapping decides which public values go out as Dublin
        // Core (and in JSON-LD) for every published record using this
        // template, at once. Any change counts; an identical save doesn't.
        let affected: readonly RecordId[] | undefined = [];
        if (canonicalJson(stored?.mapping ?? null) !== canonicalJson(valid.value)) {
          // IDs only, under the lock (record saves and publishing wait).
          affected = await publishedUsingTemplate(tx, org, key, settings.maxListedPublished);
        }
        // Too many to list: confirmed by their count (`countedGate`).
        let counted = 0;
        if (affected === undefined) {
          const refused = await countedGate(
            checker,
            () => countPublishedUsingTemplate(tx, org, key),
            confirmCount.value,
            "values",
            "mapping",
          );
          if (refused) return refused;
          counted = confirmCount.value ?? 0;
          affected = [];
        }
        const gate = await publishedGate(tx, who, checker, affected, confirmPublished.value);
        if (gate) return gate;
        const saved = await writeDublinCoreMapping(tx, valid.value, expected, changedBy);
        if (!saved.ok) return saved;
        return {
          ok: true,
          value: Object.freeze({
            key,
            version: saved.value.version,
            mapping: valid.value,
            publishedRecords: Object.freeze([...affected]),
            // Their number: the list's length, or the count confirmed (S-039).
            publishedRecordCount: counted > 0 ? counted : affected.length,
          }),
        };
      });
    },

    async listIdentifierTypes(context) {
      return run("listIdentifierTypes", context, async (tx, who) => {
        const access = await readerAccess(tx, who);
        if (!access.ok) return access;
        const types = await readIdentifierTypes(tx, who.organizationId);
        if (!types.ok) {
          return refusal(
            [],
            "unreadable_types",
            "The stored identifier types no longer read as valid; they need repair.",
          );
        }
        return {
          ok: true,
          value: Object.freeze(
            types.value.map((type) => Object.freeze({ type, tag: identifierTypeTag(type) })),
          ),
        };
      });
    },

    async saveIdentifierType(context, typeInput, saveOptions) {
      return run("saveIdentifierType", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await writerAccess(tx, who);
        if (!access.ok) return access;
        const opts = readOptions(saveOptions, [
          "expectedTag",
          "confirm",
          "confirmPublished",
          "confirmPublishedCount",
          "confirmDropped",
        ]);
        if (!opts.ok) return opts;
        const confirmDropped = opts.value.confirmDropped;
        if (
          confirmDropped !== undefined &&
          (!Array.isArray(confirmDropped) ||
            confirmDropped.length > 10_000 ||
            !confirmDropped.every((id) => typeof id === "string"))
        ) {
          return refusal(
            ["options", "confirmDropped"],
            "invalid_option",
            "confirmDropped lists the IDs of the published records the change takes off public sites.",
          );
        }
        const confirmCount = readConfirmCount(opts.value);
        if (!confirmCount.ok) return confirmCount;
        /** Too many published records to list (S-118): confirmed by their count. */
        const typeGate = (key: string): Promise<ServiceResult<never> | undefined> =>
          countedGate(
            checker,
            () => countPublishedHoldingType(tx, org, key),
            confirmCount.value,
            "numbers",
            "type",
          );
        const expectedTag = opts.value.expectedTag;
        if (expectedTag !== null && (typeof expectedTag !== "string" || !TAG.test(expectedTag))) {
          return refusal(
            ["options", "expectedTag"],
            "invalid_version",
            "Name the tag the edit started from, or null for a new identifier type.",
          );
        }
        const confirm = readConfirm(opts.value);
        if (!confirm.ok) return confirm;
        const confirmPublished = readConfirmPublished(opts.value);
        if (!confirmPublished.ok) return confirmPublished;
        const copied = plainObject(typeInput, "identifier type");
        if (!copied.ok) return copied;
        const named = copied.value.organizationId;
        if (named !== undefined && named !== org) {
          return refusal(["organizationId"], "wrong_organization", WRONG_ORGANIZATION);
        }
        const input = { ...copied.value, organizationId: org };
        // The arrangement lock first (scoped grants), then the type: the
        // order record saves take them in (D-067).
        const checker = new RecordAccess(tx, org, access.value);
        await checker.settle();
        if (expectedTag === null) {
          const valid = validateNewIdentifierType(input);
          if (!valid.ok) return valid;
          const type = valid.value;
          // Numbers left under its key are adopted (D-031): confirmed first.
          const adopts = await identifierKeyInUse(tx, org, type.key);
          const neededNew = adopts
            ? [
                {
                  code: "key_adopts_values",
                  key: type.key,
                  message:
                    "Records already hold numbers under this key (from an earlier type); this type takes them over.",
                },
              ]
            : [];
          // A public new type adopts former numbers left under its key
          // (D-031): published records holding them would show them.
          let affected =
            type.public === true
              ? await publishedHoldingType(tx, org, type.key, {
                  lock: true,
                  ...listLimit,
                })
              : [];
          if (affected === undefined) {
            const refused = await typeGate(type.key);
            if (refused) return refused;
            affected = [];
          }
          const gate = await publishedGate(tx, who, checker, affected, confirmPublished.value);
          if (gate) return gate;
          const notConfirmedNew = unconfirmed(neededNew, confirm.value);
          if (notConfirmedNew.length > 0) return { ok: false, issues: notConfirmedNew };
          const saved = await insertIdentifierType(tx, type);
          if (!saved.ok) return saved;
          return {
            ok: true,
            value: Object.freeze({
              type: saved.value,
              tag: identifierTypeTag(saved.value),
              publishedRecords: Object.freeze([...affected]),
            }),
          };
        }
        const valid = validateIdentifierType(input);
        if (!valid.ok) return valid;
        const type = valid.value;
        const conflict = refusal<SavedIdentifierType>(
          ["options", "expectedTag"],
          "version_conflict",
          "The identifier type was changed by someone else (or doesn't exist). Read it again.",
        );
        // Until COMMIT, nothing that locks the types FOR SHARE (record and
        // identifier saves, publishing) runs.
        if (!(await lockIdentifierType(tx, org, type.key))) return conflict;
        const types = await readIdentifierTypes(tx, org);
        if (!types.ok) {
          return refusal(
            [],
            "unreadable_types",
            "The stored identifier types no longer read as valid; they need repair.",
          );
        }
        const old = types.value.find((t) => t.key === type.key);
        if (old === undefined || identifierTypeTag(old) !== expectedTag) return conflict;
        // Called without `existing` on purpose: core then reports every
        // change that could affect records as needing confirmation, and the
        // D-076 list below is built from the database itself. With
        // `existing`, a format removed or a rule loosened on a public type
        // would list no records and slip through unconfirmed (third review).
        const compared = identifierTypeChanges(old, type);
        if (!compared.ok) return compared;
        // S-033 (D-091): a new format takes the published records whose
        // public number no longer fits it off the public sites. Which ones
        // is found from the published holders only (read under the type's
        // lock, which publishing waits on), and listed in the confirmation;
        // the confirmations themselves still come from the call above.
        let dropped: readonly RecordId[] = [];
        let formatSuffix = "";
        if (compared.value.changes.some((c) => c.code === "format_changed")) {
          const holders = await publishedHoldingType(tx, org, type.key);
          if (holders === undefined) {
            return refusal(
              [],
              "too_many_records",
              "Too many published records hold this type to check a new format here.",
            );
          }
          if (holders.length > 0) {
            // Which published records drop off is read from their public
            // fields' `{ type, value }` (core's publishedMisfits), so the
            // records and templates are all it needs; identifier sets would
            // only feed a count of misfits among these records, which isn't
            // asked (the message below keeps core's unchecked wording).
            const records = await readRecordsForChecks(tx, org, holders);
            const templates = (await listStoredTemplates(tx, org)).map((t) => t.template);
            const withUse = identifierTypeChanges(old, type, {
              identifierTypes: types.value,
              identifiers: [],
              records,
              templates,
              published: holders,
            });
            // Fails closed: a list that can't be made refuses the save.
            if (!withUse.ok) return withUse;
            const formatChange = withUse.value.changes.find((c) => c.code === "format_changed");
            dropped = formatChange?.publishedRecordIds ?? [];
          }
          if (dropped.length > 0) {
            const n = dropped.length;
            formatSuffix = ` ${n === 1 ? "1 published record" : `${String(n)} published records`} would show as not available on public sites until ${n === 1 ? "its number is" : "their numbers are"} fixed.`;
          }
        }
        const needed = compared.value.changes
          .filter((c) => c.needsConfirmation)
          .map((c) => ({
            code: c.code,
            key: c.type,
            message: c.code === "format_changed" ? `${c.message}${formatSuffix}` : c.message,
          }));
        // Listed with whichever confirmation is asked first, so the person
        // sees what the save takes off the public sites before any of it.
        const droppedIssues = dropped.map((id) =>
          issue(
            ["droppedFromPublic", id],
            "published_record_dropped",
            "This published record's number doesn't fit the new format; public sites would show it as not available.",
          ),
        );
        const madePublic = compared.value.changes.some((c) => c.code === "made_public");
        let affected = madePublic ? await publishedHoldingType(tx, org, type.key, listLimit) : [];
        // Too many to list: confirmed by their count instead (S-118).
        if (affected === undefined) {
          const refused = await typeGate(type.key);
          if (refused) {
            // With it, as with the list, what a new format takes off.
            return refused.ok || !refused.issues.some((i) => i.code === "publishes_records")
              ? refused
              : { ok: false, issues: [...refused.issues, ...droppedIssues] };
          }
          affected = [];
        }
        const gate = await publishedGate(tx, who, checker, affected, confirmPublished.value);
        if (gate) {
          return gate.ok || !gate.issues.some((i) => i.code === "publishes_records")
            ? gate
            : { ok: false, issues: [...gate.issues, ...droppedIssues] };
        }
        const notConfirmed = unconfirmed(needed, confirm.value);
        if (notConfirmed.length > 0) {
          return { ok: false, issues: [...notConfirmed, ...droppedIssues] };
        }
        // The confirmation is tied to the list: exactly these records,
        // as read now. A confirmation sent before seeing them, or before a
        // record was published meanwhile, asks again.
        const listed = new Set(Array.isArray(confirmDropped) ? confirmDropped : []);
        if (
          dropped.length > 0 &&
          (listed.size !== dropped.length || !dropped.every((id) => listed.has(id)))
        ) {
          return {
            ok: false,
            issues: [
              issue(
                ["confirmDropped"],
                "drops_published_records",
                `This change takes ${String(dropped.length)} published record(s) off the public sites. Check them, then confirm them (confirmDropped).`,
              ),
              ...droppedIssues,
            ],
          };
        }
        const saved = await updateIdentifierType(tx, type);
        if (!saved.ok) return saved;
        return {
          ok: true,
          value: Object.freeze({
            type: saved.value,
            tag: identifierTypeTag(saved.value),
            publishedRecords: Object.freeze([...affected]),
            droppedFromPublic: Object.freeze([...dropped]),
          }),
        };
      });
    },
  };
}
