/**
 * "What do you have?" (S-931d): the first question of "Catalog an item", in
 * plain words, and the kind of record each answer makes. Nobody has to know
 * what an object, an archival unit or an authority is: a photo, a document,
 * a thing to hold and a recording are item (`object`) records with their
 * scan added to them; a box, folder or album is an archival unit; a place
 * and an event are their own kinds; and a person goes on to the "Add a
 * person" wizard. "I'm not sure" asks one or two easy questions, each of
 * which only offers answers this person may make a record of, so it always
 * ends in one.
 *
 * Pure: no React here.
 */
import type {
  FieldDefinition,
  FieldTemplate,
  RecordTypeSummary,
  TemplateSummary,
} from "../records/model";
import { storedValueOf } from "../records/model";
import { t } from "../i18n";

export const HAVES = [
  "photo",
  "document",
  "object",
  "recording",
  "container",
  "person",
  "place",
  "event",
] as const;
export type Have = (typeof HAVES)[number];
export const NOT_SURE = "not_sure";

const KIND_OF: Readonly<Record<Have, string>> = {
  photo: "object",
  document: "object",
  object: "object",
  recording: "object",
  container: "archival_unit",
  person: "agent",
  place: "place",
  event: "event",
};

/** The kind of record an answer makes. */
export function kindOf(have: Have): string {
  return KIND_OF[have];
}

/** The answers that lead somewhere for this person here: a kind they may make, with a template. */
export function havesFor(usable: (kind: string) => boolean): Have[] {
  return HAVES.filter((h) => usable(KIND_OF[h]));
}

export function haveLabel(have: string): string {
  return t(`wizard.have.${have}.label`);
}
export function haveHint(have: string): string {
  return t(`wizard.have.${have}.hint`);
}

/** The easy questions behind "I'm not sure": what it is like, then which it is. */
export type Like = "one" | "many" | "none";
const ONE: readonly Have[] = ["photo", "document", "recording", "object"];
const NONE: readonly Have[] = ["person", "place", "event"];
const UNDER: Readonly<Record<Like, readonly Have[]>> = {
  one: ONE,
  many: ["container"],
  none: NONE,
};

export function likesFor(haves: readonly Have[]): Like[] {
  return (["one", "many", "none"] as const).filter((l) => UNDER[l].some((h) => haves.includes(h)));
}
export function under(like: Like, haves: readonly Have[]): Have[] {
  return UNDER[like].filter((h) => haves.includes(h));
}

/** The first question's answers, as the wizard keeps them. */
export interface HaveAnswer {
  /** One of `HAVES`, "not_sure", or "" before an answer. */
  readonly have: string;
  /** "I'm not sure": what it is like ("" when unanswered). */
  readonly like: string;
  /** "I'm not sure": which of those it is ("" when unanswered). */
  readonly which: string;
}

/** What "I'm not sure" still asks: nothing once it is settled. */
export type Ask = { readonly like: readonly Like[] } | { readonly which: readonly Have[] };

function likeOf(a: HaveAnswer, haves: readonly Have[]): Like | undefined {
  const likes = likesFor(haves);
  // A question with one possible answer isn't asked.
  return likes.length === 1 ? likes[0] : likes.find((l) => l === a.like);
}

/** The questions "I'm not sure" asks so far, in order (none for any other answer). */
export function asksOf(a: HaveAnswer, haves: readonly Have[]): Ask[] {
  if (a.have !== NOT_SURE) return [];
  const likes = likesFor(haves);
  const like = likeOf(a, haves);
  const which = like === undefined ? [] : under(like, haves);
  return [...(likes.length > 1 ? [{ like: likes }] : []), ...(which.length > 1 ? [{ which }] : [])];
}

/** What the person has, once their answers settle it. */
export function haveOf(a: HaveAnswer, haves: readonly Have[]): Have | undefined {
  if (a.have !== NOT_SURE) return haves.find((h) => h === a.have);
  const like = likeOf(a, haves);
  if (like === undefined) return undefined;
  const which = under(like, haves);
  return which.length === 1 ? which[0] : which.find((h) => h === a.which);
}

// ---------------------------------------------------------------------------
// Type and Format, filled in from the answer

const TYPE_KEYS: ReadonlySet<string> = new Set([
  "type",
  "dc_type",
  "resource_type",
  "type_of_resource",
]);
const FORMAT_KEYS: ReadonlySet<string> = new Set(["format", "dc_format"]);

/** Whether a template field is Dublin Core's Type or Format, by its key or its plain name. */
export function fillsAs(field: FieldDefinition): "type" | "format" | undefined {
  if (field.inherited || (field.kind !== "text" && field.kind !== "list")) return undefined;
  const label = field.label.trim().toLowerCase();
  if (TYPE_KEYS.has(field.key) || /^((resource )?type|type of resource)$/.test(label)) {
    return "type";
  }
  if (FORMAT_KEYS.has(field.key) || label === "format") return "format";
  return undefined;
}

/**
 * What a pick list's choice may be called for each answer, its spaces and
 * capitals aside: the DCMI Type names first. A recording has no Type of its
 * own (a tape is Sound, a film Moving Image): the question is left to answer.
 */
const LISTED: Readonly<Record<string, readonly string[]>> = {
  "type.photo": ["stillimage", "photograph", "photo", "image"],
  "type.document": ["text", "document"],
  "type.object": ["physicalobject", "object"],
  "format.photo": ["photograph", "photo", "photographicprint"],
  "format.document": ["document", "paper"],
  "format.recording": ["recording"],
};

const TYPED: ReadonlySet<string> = new Set([
  "type.photo",
  "type.document",
  "type.object",
  "format.photo",
  "format.document",
  "format.recording",
]);

const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** The value an answer gives a Type or Format field, or undefined when it gives none. */
function fillFor(field: FieldDefinition, have: Have | undefined): unknown {
  const as = fillsAs(field);
  if (as === undefined || have === undefined) return undefined;
  const id = `${as}.${have}`;
  if (field.kind === "list") {
    for (const name of LISTED[id] ?? []) {
      const option = field.options?.find((o) => bare(o.value) === name || bare(o.label) === name);
      if (option !== undefined) return option.value;
    }
    return undefined;
  }
  return TYPED.has(id) ? t(`wizard.have.fill.${id}`) : undefined;
}

/** The stored values an answer fills in, by field key (a repeatable field's as a list). */
export function fillsOf(
  template: FieldTemplate,
  have: Have | undefined,
): Readonly<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const f of template.fields) {
    const v = fillFor(f, have);
    if (v !== undefined) out[f.key] = f.repeatable ? [v] : v;
  }
  return out;
}

/** Whether a field's form value is still just what `fills` put there (so another answer may replace it). */
export function stillFilled(
  field: FieldDefinition,
  value: Parameters<typeof storedValueOf>[1],
  fills: Readonly<Record<string, unknown>>,
): boolean {
  return (
    fills[field.key] !== undefined &&
    JSON.stringify(storedValueOf(field, value)) === JSON.stringify(fills[field.key])
  );
}

const TYPE_WORDS: Readonly<Partial<Record<Have, RegExp>>> = {
  photo: /photo|picture|slide|negative|postcard|\bimage|foto|imagen|diapositiva/,
  document: /document|letter|manuscript|paper|\bdeed|\btexts?\b|carta|peri[oó]dico|escritura/,
  object: /\bobject|artifact|artefact|museum|\bthing|\btool|objeto|artefacto/,
  recording: /recording|phonograph|audio|video|film|\btape|oral histor|grabaci[oó]n|cinta/,
};

/** The same for the answers whose type is left to choose: used only to find the right form (S-3160). */
const FORM_WORDS: Readonly<Partial<Record<Have, RegExp>>> = {
  ...TYPE_WORDS,
  container: /collection|archival|fonds|colecci[oó]n|archiv/,
  person: /\bperson|\bpeople|agent/,
  place: /\bplace\b|\blugar/,
  event: /\bevents?\b|evento|acontecimiento/,
};

/** The first of `named` that reads like the answer: one named just that before one that only mentions it. */
function reading<T extends { readonly key: string }>(
  named: readonly T[],
  have: Have | undefined,
  words: Readonly<Partial<Record<Have, RegExp>>>,
  labelOf: (x: T) => string,
): T | undefined {
  const like = have === undefined ? undefined : words[have];
  if (like === undefined) return undefined;
  return (
    named.find((x) => x.key === have) ??
    named.find((x) => like.test(`${x.key} ${labelOf(x)}`.toLowerCase()))
  );
}

/** The site's own type of record that reads like the answer ("Photograph" for a photo), if one does. */
export function typeFor(types: readonly RecordTypeSummary[], have: Have | undefined): string {
  return reading(types, have, TYPE_WORDS, (x) => x.label)?.key ?? "";
}

/**
 * The form for an answer (S-3160): the one its own type of record uses (a
 * photo's the Photograph form, a letter's the Letter form), else a form that
 * reads like it, else the first type's of that kind, else the first form.
 */
export function formFor(
  templates: readonly TemplateSummary[],
  types: readonly RecordTypeSummary[],
  have: Have,
): FieldTemplate | undefined {
  const kind = KIND_OF[have];
  const forms = templates.filter((x) => x.template.appliesTo.includes(kind));
  const own = types.filter(
    (x) => x.kind === kind && forms.some((f) => f.key === x.defaultTemplateKey),
  );
  const of = (type: RecordTypeSummary | undefined) =>
    forms.find((f) => f.key === type?.defaultTemplateKey);
  const found =
    of(reading(own, have, FORM_WORDS, (x) => x.label)) ??
    reading(forms, have, FORM_WORDS, (x) => x.template.label) ??
    of(own[0]) ??
    forms[0];
  return found?.template;
}
