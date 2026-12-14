/**
 * Custom working stages (roadmap T-193, D-470): an organization's own steps
 * for a kind of record, such as "Needs photography → Photographed →
 * Cataloged → Proofread → Ready to publish", kept beside D-075's four
 * publishing states and never in place of them. Moving a record between
 * stages never publishes, withdraws or sends it for review: publishing still
 * goes through draft, review and the approval step (T-035).
 *
 * A stage set applies to one record kind, and optionally to one record type
 * of it. A record uses the set for its record type when there is one, else
 * the set for its kind with no type (`stageSetFor`).
 *
 * Each stage has a key (kept while its label changes), a label, the roles
 * that may move a record on from it (empty: anyone who may edit the record),
 * checks that must pass before a record moves on past it (fields that must
 * hold a value, an image attached), and an optional note for the people
 * doing the work. Moving back to an earlier stage runs no checks; moving on
 * past several stages at once runs the checks of every stage it passes.
 *
 * Who holds which role, and whether the record holds an image, is the
 * service's: this module only checks a set's shape and says which checks a
 * move needs and whether a record's values pass them. Never throws.
 */
import { type Issue, type Validated } from "./issues.js";
import { BUILT_IN_ROLES, isCustomRoleKey } from "./permissions.js";
import { IssueList } from "./plain-data.js";
import { isRecordKind, isRecordTypeKey, type RecordKind } from "./records.js";

/** The most stages in one set. */
export const MAX_STAGES = 20;
/** The most stage sets an organization keeps. */
export const MAX_STAGE_SETS = 50;
/** The most roles and required fields one stage names. */
export const MAX_STAGE_MOVERS = 20;
export const MAX_STAGE_REQUIRED_FIELDS = 30;
export const MAX_STAGE_LABEL = 100;
export const MAX_STAGE_NOTE = 1_000;

const STAGE_KEY = /^[a-z][a-z0-9_]{0,39}$/;
const FIELD_KEY = /^[a-z][a-z0-9_]{0,63}$/;
const CONTROL = /\p{Cc}/u;

/** One working stage. */
export interface WorkStage {
  /** Kept while the label changes: records name their stage by it. */
  readonly key: string;
  readonly label: string;
  /** Roles that may move a record on from this stage; empty: anyone who may edit it. */
  readonly movers: readonly string[];
  /** Fields that must hold a value before a record moves on past this stage. */
  readonly requiredFields: readonly string[];
  /** Whether an image must be attached before a record moves on past this stage. */
  readonly needsImage: boolean;
  /** A note for the people doing the work. */
  readonly note?: string;
}

/** What a stage set applies to: a record kind, and optionally one record type of it. */
export interface StageSetTarget {
  readonly kind: RecordKind;
  readonly recordType?: string;
}

/** A stage set as stored (its definition). */
export interface StageSetDefinition {
  readonly label: string;
  readonly appliesTo: StageSetTarget;
  readonly stages: readonly WorkStage[];
}

/** A stage key as kept, or undefined. */
export function isStageKey(value: unknown): value is string {
  return typeof value === "string" && STAGE_KEY.test(value);
}

/** A role a stage may name: a built-in role, or a custom role's key. */
export function isStageRole(value: unknown): value is string {
  return (
    (typeof value === "string" && (BUILT_IN_ROLES as readonly string[]).includes(value)) ||
    isCustomRoleKey(value)
  );
}

function label(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  if (text === "" || text.length > max || CONTROL.test(text)) return undefined;
  return text;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function onlyKeys(
  issues: IssueList,
  path: readonly (string | number)[],
  value: Record<string, unknown>,
  allowed: readonly string[],
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) issues.add([...path, key], "unknown_property", "Not allowed here.");
  }
}

function stringList(
  issues: IssueList,
  path: readonly (string | number)[],
  value: unknown,
  max: number,
  ok: (item: unknown) => boolean,
  what: string,
): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    issues.add(path, "not_a_list", `${what} is a list.`);
    return [];
  }
  if (value.length > max) {
    issues.add(path, "too_many", `At most ${String(max)}.`);
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  value.forEach((item, i) => {
    if (!ok(item)) issues.add([...path, i], "invalid_item", `Not ${what.toLowerCase()}.`);
    else if (seen.has(item as string)) issues.add([...path, i], "duplicate", "Named twice.");
    else {
      seen.add(item as string);
      out.push(item as string);
    }
  });
  return out;
}

/**
 * Checks a stage set as sent: `{ label, appliesTo: { kind, recordType? },
 * stages: [{ key, label, movers?, requiredFields?, needsImage?, note? }] }`.
 * Stage keys are unique; at least one stage, at most `MAX_STAGES`.
 */
export function validateStageSet(input: unknown): Validated<StageSetDefinition> {
  const issues = new IssueList();
  if (!isPlainObject(input)) {
    issues.add([], "invalid_stage_set", "A stage set is { label, appliesTo, stages }.");
    return { ok: false, issues: issues.items };
  }
  onlyKeys(issues, [], input, ["label", "appliesTo", "stages"]);
  const setLabel = label(input.label, MAX_STAGE_LABEL);
  if (setLabel === undefined) {
    issues.add(["label"], "invalid_label", "The name is one line of 1 to 100 characters.");
  }
  let appliesTo: StageSetTarget | undefined;
  const target = input.appliesTo;
  if (!isPlainObject(target)) {
    issues.add(["appliesTo"], "invalid_target", "appliesTo is { kind, recordType? }.");
  } else {
    onlyKeys(issues, ["appliesTo"], target, ["kind", "recordType"]);
    if (!isRecordKind(target.kind)) {
      issues.add(["appliesTo", "kind"], "invalid_kind", "Not a record kind.");
    } else if (target.recordType !== undefined && !isRecordTypeKey(target.recordType)) {
      issues.add(["appliesTo", "recordType"], "invalid_record_type", "Not a record type key.");
    } else {
      appliesTo = Object.freeze({
        kind: target.kind,
        ...(target.recordType === undefined ? {} : { recordType: target.recordType }),
      });
    }
  }
  const stages: WorkStage[] = [];
  if (!Array.isArray(input.stages) || input.stages.length === 0) {
    issues.add(["stages"], "no_stages", "A stage set has at least one stage.");
  } else if (input.stages.length > MAX_STAGES) {
    issues.add(["stages"], "too_many", `A stage set has at most ${String(MAX_STAGES)} stages.`);
  } else {
    const keys = new Set<string>();
    input.stages.forEach((raw: unknown, i) => {
      const path = ["stages", i];
      if (!isPlainObject(raw)) {
        issues.add(path, "invalid_stage", "A stage is { key, label, movers?, … }.");
        return;
      }
      onlyKeys(issues, path, raw, [
        "key",
        "label",
        "movers",
        "requiredFields",
        "needsImage",
        "note",
      ]);
      const key = raw.key;
      if (!isStageKey(key)) {
        issues.add(
          [...path, "key"],
          "invalid_key",
          "A stage key is a lowercase letter then up to 39 letters, digits or underscores.",
        );
      } else if (keys.has(key)) {
        issues.add([...path, "key"], "duplicate", "Each stage has its own key.");
      } else keys.add(key);
      const stageLabel = label(raw.label, MAX_STAGE_LABEL);
      if (stageLabel === undefined) {
        issues.add(
          [...path, "label"],
          "invalid_label",
          "A stage's name is one line of 1 to 100 characters.",
        );
      }
      const movers = stringList(
        issues,
        [...path, "movers"],
        raw.movers,
        MAX_STAGE_MOVERS,
        isStageRole,
        "A role",
      );
      const requiredFields = stringList(
        issues,
        [...path, "requiredFields"],
        raw.requiredFields,
        MAX_STAGE_REQUIRED_FIELDS,
        (f) => typeof f === "string" && (FIELD_KEY.test(f) || f === "title"),
        "A field key",
      );
      if (raw.needsImage !== undefined && typeof raw.needsImage !== "boolean") {
        issues.add([...path, "needsImage"], "invalid_flag", "needsImage is true or false.");
      }
      let note: string | undefined;
      if (raw.note !== undefined) {
        if (
          typeof raw.note !== "string" ||
          raw.note.trim() === "" ||
          raw.note.length > MAX_STAGE_NOTE ||
          /[^\P{Cc}\t\n\r]/u.test(raw.note)
        ) {
          issues.add(
            [...path, "note"],
            "invalid_note",
            "A note is text of at most 1,000 characters; leave it out when there is none.",
          );
        } else note = raw.note;
      }
      if (isStageKey(key) && stageLabel !== undefined) {
        stages.push(
          Object.freeze({
            key,
            label: stageLabel,
            movers: Object.freeze(movers),
            requiredFields: Object.freeze(requiredFields),
            needsImage: raw.needsImage === true,
            ...(note === undefined ? {} : { note }),
          }),
        );
      }
    });
  }
  if (issues.count > 0 || setLabel === undefined || appliesTo === undefined) {
    return { ok: false, issues: issues.items };
  }
  return {
    ok: true,
    value: Object.freeze({ label: setLabel, appliesTo, stages: Object.freeze(stages) }),
  };
}

/** Whether two targets are the same kind and record type. */
export function sameStageTarget(a: StageSetTarget, b: StageSetTarget): boolean {
  return a.kind === b.kind && (a.recordType ?? null) === (b.recordType ?? null);
}

/**
 * The set a record of `kind` and `recordType` uses: the one for its record
 * type, else the one for its kind with no type, else undefined.
 */
export function stageSetFor<S extends { readonly definition: StageSetDefinition }>(
  sets: readonly S[],
  kind: string,
  recordType: string | null | undefined,
): S | undefined {
  if (recordType !== null && recordType !== undefined) {
    const typed = sets.find(
      (s) =>
        s.definition.appliesTo.kind === kind && s.definition.appliesTo.recordType === recordType,
    );
    if (typed !== undefined) return typed;
  }
  return sets.find(
    (s) => s.definition.appliesTo.kind === kind && s.definition.appliesTo.recordType === undefined,
  );
}

/** What a move from one stage to another needs, or why it can't be made. */
export type StageMovePlan =
  | {
      readonly ok: true;
      /** The stage whose movers may make the move: the one left, or none when entering. */
      readonly from: WorkStage | undefined;
      readonly to: WorkStage | undefined;
      /** The stages whose checks must pass: every stage passed on the way forward. */
      readonly checks: readonly WorkStage[];
      readonly direction: "enter" | "forward" | "back" | "leave";
    }
  | { readonly ok: false; readonly issue: Issue };

/**
 * Plans a move of a record from stage `from` to stage `to` of `set`
 * (`null`: not in a stage). Entering and leaving run no checks; moving
 * forward runs the checks of every stage from `from` up to, not including,
 * `to`; moving back runs none.
 */
export function planStageMove(
  set: StageSetDefinition,
  from: string | null,
  to: string | null,
): StageMovePlan {
  const index = (key: string | null): number =>
    key === null ? -1 : set.stages.findIndex((s) => s.key === key);
  const f = index(from);
  const t = index(to);
  if (from !== null && f < 0) {
    return {
      ok: false,
      issue: {
        path: ["from"],
        code: "unknown_stage",
        message: "The record's stage is no longer in this set. Move it to one that is.",
      },
    };
  }
  if (to !== null && t < 0) {
    return { ok: false, issue: { path: ["to"], code: "unknown_stage", message: "No such stage." } };
  }
  if (from === to) {
    return {
      ok: false,
      issue: { path: ["to"], code: "no_change", message: "The record is in that stage already." },
    };
  }
  const fromStage = f < 0 ? undefined : set.stages[f];
  const toStage = t < 0 ? undefined : set.stages[t];
  if (from === null) {
    return { ok: true, from: undefined, to: toStage, checks: [], direction: "enter" };
  }
  if (to === null)
    return { ok: true, from: fromStage, to: undefined, checks: [], direction: "leave" };
  if (t < f) return { ok: true, from: fromStage, to: toStage, checks: [], direction: "back" };
  return {
    ok: true,
    from: fromStage,
    to: toStage,
    checks: Object.freeze(set.stages.slice(f, t)),
    direction: "forward",
  };
}

/** Whether a stored field value counts as filled: not missing, blank, or an empty list or group. */
export function stageFieldFilled(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.some((v) => stageFieldFilled(v));
  if (typeof value === "object") {
    return Object.values(value as Record<string, unknown>).some((v) => stageFieldFilled(v));
  }
  return true;
}

/** What a record holds that a stage's checks look at. */
export interface StageCheckFacts {
  readonly title: string;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly hasImage: boolean;
}

/**
 * The checks of `stages` that `facts` fails: one issue per missing field
 * (`missing_field`, the field key in the path) and one for a missing image
 * (`needs_image`). Field values are never quoted.
 */
export function stageCheckIssues(
  stages: readonly WorkStage[],
  facts: StageCheckFacts,
): readonly Issue[] {
  const issues: Issue[] = [];
  const named = new Set<string>();
  let image = false;
  for (const stage of stages) {
    for (const field of stage.requiredFields) {
      if (named.has(field)) continue;
      named.add(field);
      const filled =
        field === "title"
          ? facts.title.trim() !== ""
          : Object.hasOwn(facts.fields, field) && stageFieldFilled(facts.fields[field]);
      if (!filled) {
        issues.push({
          path: ["fields", field],
          code: "missing_field",
          message: `"${stage.label}" needs this field filled before the record moves on.`,
        });
      }
    }
    if (stage.needsImage && !image) {
      image = true;
      if (!facts.hasImage) {
        issues.push({
          path: ["files"],
          code: "needs_image",
          message: `"${stage.label}" needs an image attached before the record moves on.`,
        });
      }
    }
  }
  return Object.freeze(issues);
}

/** The keys of stages in `before` that `after` no longer has. */
export function removedStageKeys(
  before: StageSetDefinition,
  after: StageSetDefinition,
): readonly string[] {
  const kept = new Set(after.stages.map((s) => s.key));
  return Object.freeze(before.stages.map((s) => s.key).filter((k) => !kept.has(k)));
}
