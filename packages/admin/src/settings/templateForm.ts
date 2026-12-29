/**
 * The template editor's model (T-048a): a stored template as form values
 * and back, and the server's answers read for the screen.
 *
 * Only what the screen edits is replaced: a template's label, description
 * and record kinds, and each field's key (new fields only), label, help,
 * kind, required, repeatable, visibility, inheritance, list options and
 * length limit. Everything else a template or field holds (its
 * organization, standards mappings, vocabularies, identifier types, the
 * record kinds a link may point to) is sent back as it came, so editing a
 * label never drops a setting the screen doesn't show. The organization is
 * sent back too, so a save made after switching organization in another tab
 * is refused (`wrong_organization`) rather than stored in the other one.
 *
 * The server checks everything (core's `validateTemplate`, D-076's
 * confirmations); nothing here decides what is allowed.
 */
import { FIELD_KINDS, RECORD_KINDS, STAFF_ONLY_KINDS, type FieldKind } from "../records/model";
import { t } from "../i18n";

export const KIND_NAMES: Readonly<Record<FieldKind, string>> = {
  get text() {
    return t("admin.settings.template_form.short_text");
  },
  get long_text() {
    return t("admin.settings.template_form.long_text");
  },
  get date() {
    return t("admin.settings.template_form.date_edtf");
  },
  get list() {
    return t("admin.settings.template_form.pick_list");
  },
  get controlled_term() {
    return t("admin.settings.template_form.subject_or_term");
  },
  get identifier() {
    return t("admin.settings.template_form.id_number");
  },
  get link() {
    return t("admin.settings.template_form.web_link");
  },
  get rights() {
    return t("admin.settings.template_form.rights_statement");
  },
  get place() {
    return t("admin.settings.template_form.place");
  },
  get record_link() {
    return t("admin.settings.template_form.link_to_another_record");
  },
  get group() {
    return t("admin.settings.template_form.group_of_fields_filled_in_together");
  },
  get number() {
    return t("admin.settings.template_form.number");
  },
  get measurement() {
    return t("admin.settings.template_form.measurement");
  },
  get money() {
    return t("admin.settings.template_form.money_staff_only");
  },
  get yes_no() {
    return t("admin.settings.template_form.yes_or_no");
  },
  get duration() {
    return t("admin.settings.template_form.length_of_time");
  },
  get coordinates() {
    return t("admin.settings.template_form.map_coordinates");
  },
  get email() {
    return t("admin.settings.template_form.email_address_staff_only");
  },
  get phone() {
    return t("admin.settings.template_form.phone_number_staff_only");
  },
};

/** The kinds a group's part may be (T-155d). */
export const SUBFIELD_KINDS = ["text", "long_text", "date", "list"] as const;
export type SubfieldKind = (typeof SUBFIELD_KINDS)[number];

/** One part of a group, as the editor holds it. */
export interface SubfieldDraft {
  /** The part as stored (left out for a new one): kept for what the form doesn't edit (S-2020). */
  readonly base?: Plain;
  readonly key: string;
  readonly label: string;
  readonly kind: SubfieldKind;
  readonly required: boolean;
  /** A list part's choices, one per line: "stored | shown" (or one word for both). */
  readonly choices: string;
}

/** The settings that belong to one field kind only, dropped when the kind changes. */
const KIND_ONLY: Readonly<Record<string, readonly FieldKind[]>> = {
  options: ["list"],
  vocabularies: ["controlled_term"],
  identifierTypes: ["identifier"],
  maxLength: ["text", "long_text"],
  recordKinds: ["record_link"],
  sortable: ["date", "number", "measurement", "duration"],
  publicOptIn: ["money", "email", "phone"],
  translationOf: ["text", "long_text"],
  subfields: ["group"],
  min: ["number"],
  max: ["number"],
};

/** The kinds a field may be offered as a sort for (S-214, T-192c). */
const SORTABLE_KINDS: ReadonlySet<string> = new Set(["date", "number", "measurement", "duration"]);

type Plain = Readonly<Record<string, unknown>>;

export interface OptionDraft {
  readonly value: string;
  readonly label: string;
}

export interface FieldDraft {
  /** The form's own key for the row (React), never sent. */
  readonly uid: string;
  /** Not yet saved: its key may still be chosen. */
  readonly isNew: boolean;
  /** The field as stored (empty for a new one): kept for what the form doesn't edit. */
  readonly base: Plain;
  readonly key: string;
  readonly label: string;
  readonly help: string;
  readonly kind: FieldKind;
  readonly required: boolean;
  readonly repeatable: boolean;
  readonly visibility: "public" | "staff";
  readonly inherited: boolean;
  readonly options: readonly OptionDraft[];
  /** A whole number as typed, or "" for the default. */
  readonly maxLength: string;
  /** `date` fields: offered as a sort on the public search (S-214); public fields only. */
  readonly sortable: boolean;
  /** `money`, `email` and `phone` fields: may be public (S-296, D-463); staff only without it. */
  readonly publicOptIn: boolean;
  /** `group` fields: the parts of one value (T-155d). */
  readonly subfields: readonly SubfieldDraft[];
  /** `number` fields: the smallest and largest value allowed, as typed, or "" for none (D-335). */
  readonly min: string;
  readonly max: string;
  /** Smart forms (T-194b, D-612): "show only when" as typed; `field` "" for always shown. */
  readonly showWhen: ShowWhenDraft;
  /** Smart forms (T-194b, D-612): "fills itself" as chosen; `kind` "" for typed by hand. */
  readonly calculate: CalculationDraft;
  /** Another field's value, or the title's, in a language (S-468); `field` "" for its own text. */
  readonly translationOf: TranslationDraft;
}

/** What a field translates, in the form (S-468). */
export interface TranslationDraft {
  /** The other field's key, `@title` for the record's title, or "" for none. */
  readonly field: string;
  readonly language: string;
}

export const NO_TRANSLATION: TranslationDraft = { field: "", language: "" };

function translationDraft(value: unknown): TranslationDraft {
  return isPlain(value)
    ? { field: text(value.field), language: text(value.language) }
    : NO_TRANSLATION;
}

/** A field's show-when rule in the form (T-194b). */
export interface ShowWhenDraft {
  /** The other field's key, or "" when the field is always shown. */
  readonly field: string;
  readonly test: string;
  /** `equals` and `not_equals`: the value as typed or chosen. */
  readonly value: string;
  /** `one_of`: the values, one per line. */
  readonly values: string;
}

/** A field's calculation in the form (T-194b). */
export interface CalculationDraft {
  /** `sum`, `years_between`, `days_between`, `join`, or "" for none. */
  readonly kind: string;
  /** The other fields' keys, in order. */
  readonly fields: readonly string[];
  readonly separator: string;
}

export const NO_SHOW_WHEN: ShowWhenDraft = { field: "", test: "filled", value: "", values: "" };
export const NO_CALCULATION: CalculationDraft = { kind: "", fields: [], separator: "" };

function showWhenDraft(value: unknown): ShowWhenDraft {
  if (!isPlain(value) || typeof value.field !== "string") return NO_SHOW_WHEN;
  const v = value.value;
  return {
    field: value.field,
    test: typeof value.test === "string" ? value.test : "filled",
    value:
      typeof v === "boolean" ? (v ? "true" : "false") : typeof v === "number" ? String(v) : text(v),
    values: Array.isArray(value.values) ? (value.values as unknown[]).map(text).join("\n") : "",
  };
}

function calculationDraft(value: unknown): CalculationDraft {
  if (!isPlain(value) || typeof value.kind !== "string") return NO_CALCULATION;
  return {
    kind: value.kind,
    fields: Array.isArray(value.fields) ? (value.fields as unknown[]).map(text) : [],
    separator: text(value.separator),
  };
}

/** A show-when rule as the API takes it, its value typed as the other field's kind (T-194b). */
export function showWhenFromDraft(
  d: ShowWhenDraft,
  sourceKind: FieldKind | undefined,
): Record<string, unknown> | undefined {
  if (d.field === "") return undefined;
  const out: Record<string, unknown> = { field: d.field, test: d.test };
  if (d.test === "equals" || d.test === "not_equals") {
    const typed = d.value.trim();
    if (sourceKind === "number" && /^-?(?:\d+\.?\d*|\.\d+)$/.test(typed)) out.value = Number(typed);
    else if (sourceKind === "yes_no" && (typed === "true" || typed === "false")) {
      out.value = typed === "true";
    } else out.value = typed;
  }
  if (d.test === "one_of") {
    out.values = d.values
      .split("\n")
      .map((v) => v.trim())
      .filter((v) => v !== "");
  }
  return out;
}

/** A calculation as the API takes it (T-194b). */
export function calculationFromDraft(d: CalculationDraft): Record<string, unknown> | undefined {
  if (d.kind === "") return undefined;
  return {
    kind: d.kind,
    fields: d.fields,
    ...(d.kind === "join" && d.separator !== "" ? { separator: d.separator } : {}),
  };
}

export interface TemplateDraft {
  readonly base: Plain;
  readonly label: string;
  readonly description: string;
  readonly appliesTo: readonly string[];
  readonly fields: readonly FieldDraft[];
  /** Simpler forms for some roles (T-155e). */
  readonly screens: readonly ScreenDraft[];
}

/** The most screens a template may have (core's `MAX_TEMPLATE_SCREENS`). */
export const MAX_SCREENS = 10;

/**
 * A screen in the form (T-155e). Its fields are named by the field rows'
 * `uid`s, so renaming a field keeps it on the screen and removing one takes
 * it off.
 */
export interface ScreenDraft {
  readonly uid: string;
  readonly key: string;
  readonly label: string;
  readonly roles: readonly string[];
  readonly fieldUids: readonly string[];
}

/** A calculation's result is of one kind (D-612); a field changed to another kind has none (S-2021). */
const CALCULATION_KINDS: Readonly<Record<string, readonly FieldKind[]>> = {
  sum: ["number"],
  years_between: ["number"],
  days_between: ["number"],
  join: ["text", "long_text"],
};

/** The calculation a field makes, or none when it is one its kind can't make (S-2021). */
export function calculationOf(d: Pick<FieldDraft, "kind" | "calculate">): CalculationDraft {
  const kinds = CALCULATION_KINDS[d.calculate.kind];
  return kinds === undefined || kinds.includes(d.kind) ? d.calculate : NO_CALCULATION;
}

function isPlain(value: unknown): value is Plain {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

function isFieldKind(value: unknown): value is FieldKind {
  return typeof value === "string" && (FIELD_KINDS as readonly string[]).includes(value);
}

let uids = 0;
function nextUid(): string {
  uids += 1;
  return `f${String(uids)}`;
}

export function fieldDraft(field: unknown): FieldDraft {
  const f = isPlain(field) ? field : {};
  const options = Array.isArray(f.options)
    ? (f.options as unknown[]).filter(isPlain).map((o) => ({
        value: text(o.value),
        label: text(o.label),
      }))
    : [];
  return {
    uid: nextUid(),
    isNew: false,
    base: f,
    key: text(f.key),
    label: text(f.label),
    help: text(f.help),
    kind: isFieldKind(f.kind) ? f.kind : "text",
    required: f.required === true,
    repeatable: f.repeatable === true,
    visibility: f.visibility === "public" ? "public" : "staff",
    inherited: f.inherited === true,
    options,
    maxLength: typeof f.maxLength === "number" ? String(f.maxLength) : "",
    sortable: f.sortable === true,
    publicOptIn: f.publicOptIn === true,
    subfields: Array.isArray(f.subfields)
      ? (f.subfields as unknown[]).filter(isPlain).map(subfieldDraft)
      : [],
    min: typeof f.min === "number" ? String(f.min) : "",
    max: typeof f.max === "number" ? String(f.max) : "",
    showWhen: showWhenDraft(f.showWhen),
    calculate: calculationDraft(f.calculate),
    translationOf: translationDraft(f.translationOf),
  };
}

function subfieldDraft(sub: Plain): SubfieldDraft {
  const kind = (SUBFIELD_KINDS as readonly unknown[]).includes(sub.kind)
    ? (sub.kind as SubfieldKind)
    : "text";
  const choices = storedOptions(sub)
    .map((o) => choiceLine(o))
    .join("\n");
  return {
    base: sub,
    key: text(sub.key),
    label: text(sub.label),
    kind,
    required: sub.required === true,
    choices,
  };
}

/** A stored list part's choices. */
function storedOptions(sub: Plain | undefined): readonly OptionDraft[] {
  return Array.isArray(sub?.options)
    ? (sub.options as unknown[])
        .filter(isPlain)
        .map((o) => ({ value: text(o.value), label: text(o.label) }))
    : [];
}

const choiceLine = (o: OptionDraft): string => `${o.value} | ${o.label}`;

/** A group's part as the API takes it. */
export function subfieldFromDraft(d: SubfieldDraft): Record<string, unknown> {
  const base = d.base ?? {};
  const out = without(base, ["key", "label", "kind", "required", "options", "maxLength"]);
  out.key = d.key.trim();
  out.label = d.label.trim();
  out.kind = d.kind;
  // The editor doesn't show a part's length limit: it stays while the part is the same kind (S-2020).
  if (base.maxLength !== undefined && base.kind === d.kind) out.maxLength = base.maxLength;
  if (d.required) out.required = true;
  if (d.kind === "list") {
    // A choice left as it was goes back as it was, whatever characters are in it (S-2020).
    const stored = new Map(storedOptions(d.base).map((o) => [choiceLine(o).trim(), o]));
    out.options = d.choices
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "")
      .map((line) => {
        const same = stored.get(line);
        if (same !== undefined) return same;
        // The first bar parts the two: the words shown may have one of their own.
        const bar = line.indexOf("|");
        const value = bar < 0 ? line : line.slice(0, bar).trim();
        const label = bar < 0 ? "" : line.slice(bar + 1).trim();
        return { value, label: label === "" ? value : label };
      });
  }
  return out;
}

/** A new field: staff only until someone chooses otherwise, so nothing is published by default. */
export function newFieldDraft(): FieldDraft {
  return {
    uid: nextUid(),
    isNew: true,
    base: {},
    key: "",
    label: "",
    help: "",
    kind: "text",
    required: false,
    repeatable: false,
    visibility: "staff",
    inherited: false,
    options: [],
    maxLength: "",
    sortable: false,
    publicOptIn: false,
    subfields: [],
    min: "",
    max: "",
    showWhen: NO_SHOW_WHEN,
    calculate: NO_CALCULATION,
    translationOf: NO_TRANSLATION,
  };
}

export function templateDraft(template: unknown): TemplateDraft {
  const t = isPlain(template) ? template : {};
  const fields = Array.isArray(t.fields) ? (t.fields as unknown[]).map(fieldDraft) : [];
  const uidOf = new Map(fields.map((f) => [f.key, f.uid]));
  const strings = (value: unknown): string[] =>
    Array.isArray(value)
      ? (value as unknown[]).filter((v): v is string => typeof v === "string")
      : [];
  const screens = Array.isArray(t.screens)
    ? (t.screens as unknown[]).filter(isPlain).map((sc): ScreenDraft => ({
        uid: nextUid(),
        key: text(sc.key),
        label: text(sc.label),
        roles: strings(sc.roles),
        fieldUids: strings(sc.fields)
          .map((k) => uidOf.get(k))
          .filter((u): u is string => u !== undefined),
      }))
    : [];
  return {
    base: t,
    label: text(t.label),
    description: text(t.description),
    appliesTo: strings(t.appliesTo),
    fields,
    screens,
  };
}

/** A new template's form: no fields yet. */
export function newTemplateDraft(organizationId: string): TemplateDraft {
  return {
    base: { organizationId },
    label: "",
    description: "",
    appliesTo: [],
    fields: [],
    screens: [],
  };
}

/** A new screen (T-155e): every required field already on it, so its roles can save. */
export function newScreenDraft(
  existing: readonly ScreenDraft[],
  fields: readonly FieldDraft[],
): ScreenDraft {
  const used = new Set(existing.map((s) => s.key));
  let n = existing.length + 1;
  while (used.has(`screen_${String(n)}`)) n += 1;
  return {
    uid: nextUid(),
    key: `screen_${String(n)}`,
    label: "",
    roles: [],
    fieldUids: fields.filter((f) => f.required).map((f) => f.uid),
  };
}

function without(source: Plain, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(source)) if (!keys.includes(k)) out[k] = v;
  return out;
}

/**
 * A translation with what it takes from its original (S-468): its kind, who
 * sees it and whether it is passed down, and no rules of its own.
 */
function followingOriginal(d: FieldDraft, original: FieldDraft | undefined): FieldDraft {
  return {
    ...d,
    kind: original?.kind ?? "text",
    visibility: original?.visibility ?? "public",
    inherited: original?.inherited ?? false,
    required: false,
    repeatable: false,
    showWhen: NO_SHOW_WHEN,
    calculate: NO_CALCULATION,
  };
}

/** The field as the API takes it. */
export function fieldFromDraft(
  d: FieldDraft,
  kinds: ReadonlyMap<string, FieldKind> = new Map(),
): Record<string, unknown> {
  // Settings of another kind go when the kind changes; the edited ones are set below.
  const dropped = Object.entries(KIND_ONLY)
    .filter(([, kinds]) => !kinds.includes(d.kind))
    .map(([k]) => k);
  const out = without(d.base, [
    ...dropped,
    "help",
    "options",
    "maxLength",
    "sortable",
    "publicOptIn",
    "subfields",
    "min",
    "max",
    "showWhen",
    "calculate",
    "translationOf",
    // A translation goes out as its original's standard elements do (S-468).
    ...(d.translationOf.field === "" ? [] : ["standards"]),
  ]);
  out.key = d.key.trim();
  out.label = d.label.trim();
  if (d.help.trim() !== "") out.help = d.help.trim();
  out.kind = d.kind;
  out.required = d.required;
  out.repeatable = d.repeatable;
  // Money, email and phone are staff only unless the field opts in (D-335; S-296, D-463).
  const optedIn = STAFF_ONLY_KINDS.has(d.kind) && d.publicOptIn;
  out.visibility = STAFF_ONLY_KINDS.has(d.kind) && !optedIn ? "staff" : d.visibility;
  if (optedIn) out.publicOptIn = true;
  out.inherited = d.inherited;
  // Sent only when on, and only for a public field (S-214: the server refuses it otherwise).
  if (SORTABLE_KINDS.has(d.kind) && d.sortable && d.visibility === "public") out.sortable = true;
  if (d.kind === "list") {
    out.options = d.options.map((o) => ({ value: o.value.trim(), label: o.label.trim() }));
  }
  if (d.kind === "group") out.subfields = d.subfields.map(subfieldFromDraft);
  // Smart forms (T-194b, D-612): the server checks the rules with the template.
  const showWhen = showWhenFromDraft(d.showWhen, kinds.get(d.showWhen.field));
  if (showWhen !== undefined) out.showWhen = showWhen;
  const calculate = calculationFromDraft(calculationOf(d));
  if (calculate !== undefined) out.calculate = calculate;
  if (d.translationOf.field !== "" && (d.kind === "text" || d.kind === "long_text")) {
    out.translationOf = { field: d.translationOf.field, language: d.translationOf.language };
  }
  const length = d.maxLength.trim();
  if ((d.kind === "text" || d.kind === "long_text") && length !== "") {
    // Not a whole number: sent as typed, so the server says what's wrong.
    out.maxLength = /^[0-9]{1,9}$/.test(length) ? Number(length) : length;
  }
  if (d.kind === "number") {
    for (const bound of ["min", "max"] as const) {
      const typed = d[bound].trim().replace(/,/g, "");
      if (typed === "") continue;
      // Not a number: sent as typed, so the server says what's wrong.
      out[bound] = /^-?(?:\d+\.?\d*|\.\d+)$/.test(typed) ? Number(typed) : d[bound].trim();
    }
  }
  return out;
}

/** The template as the API takes it (its key is the address's). */
export function templateFromDraft(d: TemplateDraft): Record<string, unknown> {
  const out = without(d.base, ["key", "description", "label", "appliesTo", "fields"]);
  out.label = d.label.trim();
  if (d.description.trim() !== "") out.description = d.description.trim();
  out.appliesTo = RECORD_KINDS.filter((k) => d.appliesTo.includes(k));
  const kinds = new Map(d.fields.map((f) => [f.key.trim(), f.kind]));
  const byKey = new Map(d.fields.map((f) => [f.key.trim(), f]));
  out.fields = d.fields.map((f) =>
    fieldFromDraft(
      f.translationOf.field === "" ? f : followingOriginal(f, byKey.get(f.translationOf.field)),
      kinds,
    ),
  );
  delete out.screens;
  if (d.screens.length > 0) {
    const keyOf = new Map(d.fields.map((f) => [f.uid, f.key.trim()]));
    // In the template's field order, so the screen reads as the full form does.
    out.screens = d.screens.map((sc) => ({
      key: sc.key.trim(),
      label: sc.label.trim(),
      roles: sc.roles,
      fields: d.fields
        // A required field is always on: the screen's roles must be able to save.
        .filter((f) => f.required || sc.fieldUids.includes(f.uid))
        .map((f) => keyOf.get(f.uid) ?? f.key),
    }));
  }
  return out;
}

/** Moves the item at `from` by `step` places (-1 up, +1 down), if it can. */
export function moved<T>(items: readonly T[], from: number, step: -1 | 1): readonly T[] {
  const to = from + step;
  if (from < 0 || from >= items.length || to < 0 || to >= items.length) return items;
  const out = [...items];
  const [item] = out.splice(from, 1);
  if (item !== undefined) out.splice(to, 0, item);
  return out;
}

/** The rule core's `isTemplateKey` applies, checked before sending so the address is safe. */
export const TEMPLATE_KEY = /^[a-z][a-z0-9_-]{0,63}$/;

export interface Issue {
  readonly path: readonly (string | number)[];
  readonly code: string;
  readonly message: string;
}

export function issuesOf(body: Readonly<Record<string, unknown>>): readonly Issue[] {
  const list = body.issues;
  if (!Array.isArray(list)) return [];
  return (list as unknown[]).filter(isPlain).map((i) => ({
    path: Array.isArray(i.path)
      ? (i.path as unknown[]).filter(
          (p): p is string | number => typeof p === "string" || typeof p === "number",
        )
      : [],
    code: text(i.code),
    message: text(i.message),
  }));
}

/** A problem as one line, naming the field it is about when it is about one. */
export function issueLine(
  issue: Issue,
  fields: readonly FieldDraft[],
  screens: readonly ScreenDraft[] = [],
): string {
  const [first, index] = issue.path;
  if (first === "screens" && typeof index === "number") {
    const sc = screens[index];
    const label = sc === undefined ? "" : sc.label.trim();
    const name =
      label === "" ? t("admin.settings.template_form.screen_index", { index: index + 1 }) : label;
    return `${name}: ${issue.message}`;
  }
  if (first === "fields" && typeof index === "number") {
    const field = fields[index];
    const name =
      field === undefined
        ? t("admin.settings.template_form.field_index", { index: index + 1 })
        : field.label || field.key;
    return `${name || t("admin.settings.template_form.field_index", { index: index + 1 })}: ${issue.message}`;
  }
  return issue.message;
}

/** What a `409 confirmation_required` asks the person to confirm. */
export interface Confirmation {
  /** The changes core says need confirming, as the server wants them back. */
  readonly confirm: readonly { readonly code: string; readonly key: string }[];
  /** Their messages, for the person. */
  readonly messages: readonly string[];
  /** Published records the change shows values on at once (D-076), or 0. */
  readonly publishedRecords: number;
  /** Those records' IDs, when the server lists them (not when it only counts), for links (S-103c). */
  readonly publishedIds?: readonly string[];
  /**
   * Too many to list: the server counted them, and the save is confirmed
   * by sending that number back (`confirmPublishedCount`, S-039).
   */
  readonly counted?: boolean;
}

export function confirmationOf(issues: readonly Issue[]): Confirmation {
  const confirm: { code: string; key: string }[] = [];
  const messages: string[] = [];
  const publishedIds: string[] = [];
  let published = 0;
  let publishes = false;
  let counted: number | undefined;
  for (const i of issues) {
    if (i.code === "needs_confirmation" && i.path[0] === "confirm") {
      const [, code, key] = i.path;
      if (typeof code === "string" && typeof key === "string") {
        confirm.push({ code, key });
        messages.push(i.message);
      }
    } else if (i.code === "publishes_records") {
      publishes = true;
    } else if (i.code === "published_record_affected") {
      published += 1;
      const id = i.path[1];
      if (i.path[0] === "publishedRecords" && typeof id === "string") publishedIds.push(id);
    } else if (i.code === "published_records_counted") {
      const n = i.path[1];
      if (typeof n === "number" && Number.isInteger(n) && n > 0) counted = n;
    }
  }
  if (publishes && counted !== undefined) {
    return { confirm, messages, publishedRecords: counted, counted: true };
  }
  return {
    confirm,
    messages,
    publishedRecords: publishes ? Math.max(published, 1) : 0,
    ...(publishes && publishedIds.length > 0 ? { publishedIds } : {}),
  };
}
