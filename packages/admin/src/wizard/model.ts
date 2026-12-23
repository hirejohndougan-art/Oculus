/**
 * The wizard framework (T-179, D-385): one plain question per step, with a
 * sentence on why it is asked; "not sure" answers that move on instead of
 * stopping; a review step with Edit on every line; and the full form at
 * any time, carrying everything entered. Every wizard is built from these
 * pieces and saves through the ordinary record routes, so nothing a wizard
 * does bypasses the server's checks, permissions, approval step or change
 * log, and nothing it does is unavailable from the full form.
 *
 * A wizard's questions come from the site's template: `stepsFromTemplate`
 * makes one step per field it asks about (the template's own label, help
 * and "required"), so a museum object and an archival letter get different
 * steps. A standard can require a step (Spectrum's minimum for a museum
 * procedure, say): the step then says which standard asks for it.
 *
 * Pure: no React here.
 */
import type { FieldDefinition, FieldTemplate } from "../records/model";
import { isExpertField, plainKeyOf, profileOfTemplate } from "./plain";
import { t } from "../i18n";

/** The key of the review step every wizard ends with. */
export const REVIEW_STEP = "review";

export interface WizardStep {
  /** Unique in the wizard; a field's step is keyed `field-<field key>`. */
  readonly key: string;
  /** The one plain question the step asks. */
  readonly question: string;
  /** A sentence on why it is asked: what the answer decides or helps with. */
  readonly why: string;
  /** The template field this step fills, when it fills one. */
  readonly fieldKey?: string;
  /** A step that must be answered before the record is saved. */
  readonly required: boolean;
  /** The standard that asks for it (as `Spectrum 5.1 minimum`), when one does. */
  readonly standard?: string;
  /** Whether "Not sure" is offered. Every step that isn't required offers it. */
  readonly allowNotSure: boolean;
  /**
   * The plain-words entry for the first-time path (S-543, D-579): the
   * catalog's `wizard.plain.<plainKey>.*` words, which ask the question in
   * everyday words, with the archival name (`question`) second and small.
   */
  readonly plainKey?: string;
  /** The kind of site whose examples the plain words give (S-577): the template's profile. */
  readonly plainProfile?: string;
  /**
   * A detail for experienced archivists (identifiers, authority addresses,
   * description rules): the first-time path keeps it behind one optional
   * step. Never set on a required step.
   */
  readonly expert?: boolean;
}

/** Where a wizard is: the step reached, and the questions answered "not sure". */
export interface WizardPosition {
  readonly step: string;
  readonly notSure: readonly string[];
}

/** Why a field's question is asked, when its template gives no help of its own. */
const WHY_BY_KIND: Readonly<Partial<Record<FieldDefinition["kind"], string>>> = {
  get date() {
    return t("admin.wizard.model.dates_let_people_find_it_by");
  },
  get long_text() {
    return t("admin.wizard.model.a_few_sentences_here_are_what");
  },
  get record_link() {
    return t("admin.wizard.model.linking_to_the_record_of_a");
  },
  get controlled_term() {
    return t("admin.wizard.model.a_term_from_a_shared_list");
  },
};

const DEFAULT_WHY = () => t("admin.wizard.model.it_helps_others_find_and_understand");

/** A field's step key. */
export function fieldStepKey(fieldKey: string): string {
  return `field-${fieldKey.toLowerCase().replace(/[^a-z0-9_-]/g, "-")}`.slice(0, 80);
}

export interface StepsFromTemplateOptions {
  /** Ask only about these fields (by key), in the template's order. Default: every field. */
  readonly only?: (field: FieldDefinition) => boolean;
  /** Fields a standard requires, by field key, with the standard's name. */
  readonly requiredBy?: Readonly<Record<string, string>>;
  /** Field keys to leave out, such as ones an earlier, custom step already asks. */
  readonly skip?: ReadonlySet<string>;
}

/**
 * One step per field of `template` the wizard asks about, in the template's
 * order. Inherited fields (filled from the unit above) and grouped fields
 * (several parts in one value, for the full form) are left out.
 */
export function stepsFromTemplate(
  template: FieldTemplate,
  options: StepsFromTemplateOptions = {},
): WizardStep[] {
  const steps: WizardStep[] = [];
  for (const field of template.fields) {
    if (field.inherited || field.kind === "group") continue;
    if (options.skip?.has(field.key) === true) continue;
    if (options.only !== undefined && !options.only(field)) continue;
    const standard = options.requiredBy?.[field.key];
    const required = field.required || standard !== undefined;
    const plainKey = plainKeyOf(field);
    const plainProfile = profileOfTemplate(template.key);
    steps.push(
      Object.freeze({
        key: fieldStepKey(field.key),
        question: field.label,
        why: field.help ?? WHY_BY_KIND[field.kind] ?? DEFAULT_WHY(),
        fieldKey: field.key,
        required,
        ...(standard === undefined ? {} : { standard }),
        allowNotSure: !required,
        ...(plainKey === undefined ? {} : { plainKey }),
        ...(plainProfile === undefined ? {} : { plainProfile }),
        ...(!required && isExpertField(field) ? { expert: true } : {}),
      }),
    );
  }
  return steps;
}

/** The step after `current` (the review step after the last), or the review step for an unknown key. */
export function nextStep(steps: readonly WizardStep[], current: string): string {
  const i = steps.findIndex((s) => s.key === current);
  if (i < 0 || i + 1 >= steps.length) return REVIEW_STEP;
  return steps[i + 1]?.key ?? REVIEW_STEP;
}

/** The step before `current` (the last step before review), or undefined at the first. */
export function previousStep(steps: readonly WizardStep[], current: string): string | undefined {
  if (current === REVIEW_STEP) return steps[steps.length - 1]?.key;
  const i = steps.findIndex((s) => s.key === current);
  return i > 0 ? steps[i - 1]?.key : undefined;
}

/** The step to show for a stored position: its step if the wizard still has it, else the first. */
export function resumeStep(steps: readonly WizardStep[], step: string): string {
  if (step === REVIEW_STEP || steps.some((s) => s.key === step)) return step;
  return steps[0]?.key ?? REVIEW_STEP;
}

/** "Step 2 of 6", counting the review step as the last. */
export function progressOf(
  steps: readonly WizardStep[],
  current: string,
): { readonly number: number; readonly total: number } {
  const total = steps.length + 1;
  const i = current === REVIEW_STEP ? steps.length : steps.findIndex((s) => s.key === current);
  return { number: (i < 0 ? 0 : i) + 1, total };
}

/** The position with `key` marked (or no longer marked) "not sure". */
export function markNotSure(position: WizardPosition, key: string, on: boolean): WizardPosition {
  const rest = position.notSure.filter((k) => k !== key);
  return { ...position, notSure: on ? [...rest, key] : rest };
}

/**
 * The required steps still to answer before saving: neither answered nor
 * (as a required step can't be) left as "not sure". The wizard never stops
 * on them: the review step lists them, and the person can finish later or
 * go on in the full form.
 */
export function stillNeeded(
  steps: readonly WizardStep[],
  position: WizardPosition,
  answered: (step: WizardStep) => boolean,
): WizardStep[] {
  return steps.filter((s) => s.required && (!answered(s) || position.notSure.includes(s.key)));
}

/** How a step reads on the review page. */
export type ReviewAnswer =
  | { readonly kind: "answer"; readonly text: string }
  | { readonly kind: "not_sure" }
  | { readonly kind: "unanswered" };

export function reviewAnswer(
  step: WizardStep,
  position: WizardPosition,
  text: string,
): ReviewAnswer {
  if (position.notSure.includes(step.key)) return { kind: "not_sure" };
  if (text.trim() === "") return { kind: "unanswered" };
  return { kind: "answer", text };
}

/** A new draft's ID: a version 4 UUID, as the server keeps them. */
export function newWizardDraftId(): string {
  return crypto.randomUUID();
}

/** What a wizard's `save` throws to say what went wrong in its own words. */
export class WizardProblem extends Error {}
