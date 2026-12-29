/**
 * The record editor's model (T-046): the shapes the staff API answers with,
 * a form's values for each field kind (D-073: one input per kind in core's
 * `FIELD_KINDS`), turning a stored record into form values and back into a
 * draft for the API, mapping core's issue paths to the fields they belong
 * to, and the workflow moves of D-075 (display only: the server decides).
 *
 * Nothing here renders HTML from data or builds a link from it, except
 * `safeHref` (http and https only) and `recordPath` (a record ID of the
 * exact UUID form only).
 */

import { t } from "../i18n";
export const FIELD_KINDS = [
  "text",
  "long_text",
  "date",
  "list",
  "controlled_term",
  "identifier",
  "link",
  "rights",
  "place",
  "record_link",
  // T-155d (D-318): fields that repeat together, as one value.
  "group",
  // T-192 (D-335): each with its own input (T-192b); the server checks every value.
  "number",
  "measurement",
  "money",
  "yes_no",
  "duration",
  "coordinates",
  "email",
  "phone",
] as const;
/** The kinds the template editor offers for a new or changed field: all of them (T-192b). */
export const OFFERED_FIELD_KINDS: readonly FieldKind[] = FIELD_KINDS;
/** Kinds a template can't make public (D-335: money, email and phone are staff only). */
export const STAFF_ONLY_KINDS: ReadonlySet<string> = new Set(["money", "email", "phone"]);
/** The units a measurement may be in, as core lists them (D-335), with their words. */
export const MEASUREMENT_UNITS: readonly { readonly id: string; readonly label: string }[] = [
  {
    id: "mm",
    get label() {
      return t("admin.records.model.millimetres_mm");
    },
  },
  {
    id: "cm",
    get label() {
      return t("admin.records.model.centimetres_cm");
    },
  },
  {
    id: "m",
    get label() {
      return t("admin.records.model.metres_m");
    },
  },
  {
    id: "in",
    get label() {
      return t("admin.records.model.inches_in");
    },
  },
  {
    id: "ft",
    get label() {
      return t("admin.records.model.feet_ft");
    },
  },
  {
    id: "g",
    get label() {
      return t("admin.records.model.grams_g");
    },
  },
  {
    id: "kg",
    get label() {
      return t("admin.records.model.kilograms_kg");
    },
  },
  {
    id: "oz",
    get label() {
      return t("admin.records.model.ounces_oz");
    },
  },
  {
    id: "lb",
    get label() {
      return t("admin.records.model.pounds_lb");
    },
  },
  {
    id: "ml",
    get label() {
      return t("admin.records.model.millilitres_ml");
    },
  },
  {
    id: "l",
    get label() {
      return t("admin.records.model.litres_l");
    },
  },
];
export type FieldKind = (typeof FIELD_KINDS)[number];

/** One field inside a group (T-155d). */
export interface GroupSubfield {
  readonly key: string;
  readonly label: string;
  readonly kind: "text" | "long_text" | "date" | "list";
  readonly required?: boolean;
  readonly options?: readonly { readonly value: string; readonly label: string }[];
  readonly maxLength?: number;
}

export const RECORD_KINDS = [
  "object",
  "archival_unit",
  "digital_asset",
  "agent",
  "place",
  "event",
] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

export const KIND_LABELS: Readonly<Record<string, string>> = {
  get object() {
    return t("admin.records.model.object");
  },
  get archival_unit() {
    return t("admin.records.model.archival_unit_fonds_series_file");
  },
  get digital_asset() {
    return t("admin.records.model.scan_or_recording");
  },
  get agent() {
    return t("admin.records.model.person_family_or_organization");
  },
  get place() {
    return t("admin.records.model.place");
  },
  get event() {
    return t("admin.records.model.event");
  },
};

export const LEVELS = ["fonds", "series", "collection", "file", "item"] as const;
export const AGENT_TYPES = ["person", "organization", "family"] as const;

export type WorkflowState = "draft" | "ready_for_review" | "published" | "withdrawn";

export const STATE_LABELS: Readonly<Record<WorkflowState, string>> = {
  get draft() {
    return t("admin.records.model.draft");
  },
  get ready_for_review() {
    return t("admin.records.model.ready_for_review");
  },
  get published() {
    return t("admin.records.model.published");
  },
  get withdrawn() {
    return t("admin.records.model.withdrawn");
  },
};

/** DESIGN.md's pill tones for each state. */
export const STATE_TONES: Readonly<Record<WorkflowState, "gray" | "blue" | "green" | "amber">> = {
  draft: "gray",
  ready_for_review: "blue",
  published: "green",
  withdrawn: "amber",
};

export function isWorkflowState(value: unknown): value is WorkflowState {
  return (
    value === "draft" ||
    value === "ready_for_review" ||
    value === "published" ||
    value === "withdrawn"
  );
}

export interface FieldDefinition {
  readonly key: string;
  readonly label: string;
  readonly help?: string;
  readonly kind: FieldKind;
  readonly required: boolean;
  readonly repeatable: boolean;
  readonly visibility: "public" | "staff";
  readonly inherited: boolean;
  readonly options?: readonly { readonly value: string; readonly label: string }[];
  readonly vocabularies?: readonly string[];
  readonly identifierTypes?: readonly string[];
  readonly maxLength?: number;
  /** `number` fields: the smallest and largest value allowed (D-335). */
  readonly min?: number;
  readonly max?: number;
  readonly recordKinds?: readonly string[];
  /** The standard elements it maps to (Dublin Core's `date`, say), as the template says. */
  readonly standards?: readonly { readonly standard: string; readonly element: string }[];
  /** `group` fields only (T-155d): the parts of one value. */
  readonly subfields?: readonly GroupSubfield[];
  /** Smart forms (T-194, D-612): shown only while another field passes a test. */
  readonly showWhen?: {
    readonly field: string;
    readonly test: string;
    readonly value?: string | number | boolean;
    readonly values?: readonly string[];
  };
  /** Smart forms (T-194, D-612): fills itself from other fields. */
  readonly calculate?: {
    readonly kind: string;
    readonly fields: readonly string[];
    readonly separator?: string;
  };
  /** Another field's value, or the title's, in this language (S-468, D-792). */
  readonly translationOf?: { readonly field: string; readonly language: string };
}

export interface FieldTemplate {
  readonly key: string;
  readonly label: string;
  readonly description?: string;
  readonly appliesTo: readonly string[];
  readonly fields: readonly FieldDefinition[];
  /** Simpler forms for some roles (T-155e). */
  readonly screens?: readonly TemplateScreen[];
}

/** A template's simpler form (T-155e): the roles it is for and the fields they see. */
export interface TemplateScreen {
  readonly key: string;
  readonly label: string;
  readonly roles: readonly string[];
  readonly fields: readonly string[];
}

/**
 * The screen for a new record (T-155e), as the server chooses one for a
 * saved record (core `screenFor`): the one screen listing every role the
 * person holds on the working site; none for no roles (a system manager),
 * a role no screen lists, or roles of two screens.
 */
export function screenForRoles(
  template: FieldTemplate | undefined,
  roles: readonly string[] | undefined,
): RecordScreen | undefined {
  const screens = template?.screens ?? [];
  if (screens.length === 0 || roles === undefined || roles.length === 0) return undefined;
  let found: TemplateScreen | undefined;
  for (const role of roles) {
    const screen = screens.find((s) => s.roles.includes(role));
    if (screen === undefined || (found !== undefined && found !== screen)) return undefined;
    found = screen;
  }
  return found === undefined
    ? undefined
    : { key: found.key, label: found.label, fields: found.fields };
}

export interface TemplateSummary {
  readonly key: string;
  readonly version: number;
  readonly template: FieldTemplate;
}

export interface RecordTypeSummary {
  readonly key: string;
  readonly label: string;
  readonly description?: string;
  readonly kind: string;
  readonly defaultTemplateKey: string;
  /** The artifact icon chosen for the type (T-124i), if any. */
  readonly icon?: string;
}

/** A record as the API answers it (core's `CatalogRecord`). */
export interface StoredRecord {
  readonly id: string;
  readonly organizationId: string;
  readonly siteId?: string;
  readonly kind: string;
  readonly title: string;
  readonly templateKey?: string;
  readonly recordTypeKey?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly level?: string;
  readonly parentId?: string;
  readonly mediaType?: string;
  readonly represents?: string;
  readonly agentType?: string;
  readonly coordinates?: { readonly lat: number; readonly lng: number };
}

export interface RecordAbilities {
  readonly edit: boolean;
  readonly history: boolean;
  readonly publish: boolean;
  readonly delete: boolean;
}

export interface InheritedValue {
  readonly key: string;
  readonly value: unknown;
  readonly from: string;
}

export interface ReadRecordReply {
  readonly record: StoredRecord;
  readonly version: number;
  readonly state: WorkflowState;
  readonly can: RecordAbilities;
  readonly inherited: readonly InheritedValue[];
  /**
   * An imported unit its finding aid marked staff-only (`unit`), or one
   * under such a unit (`above`), that nobody has confirmed reading yet
   * (S-096b, D-188). Left out otherwise.
   */
  readonly staffOnlyImport?: { readonly unit: boolean; readonly above: boolean };
  /**
   * The simpler form the template has for the person's roles (T-155e):
   * the fields it shows, in order. Left out for the full form. Never a
   * permission: the form can always show every field.
   */
  readonly screen?: RecordScreen;
}

/** A template's simpler form for some roles, as a record read names it (T-155e). */
export interface RecordScreen {
  readonly key: string;
  readonly label: string;
  readonly fields: readonly string[];
}

/**
 * The fields a form shows (T-155e): with a screen and not asked for all of
 * them, the screen's fields in its order, then any other field that has an
 * error, so a problem is never hidden; otherwise every field.
 */
export function fieldsShown<F extends { readonly key: string }>(
  fields: readonly F[],
  screen: RecordScreen | undefined,
  showAll: boolean,
  withErrors: ReadonlySet<string> = new Set(),
): readonly F[] {
  if (screen === undefined || showAll) return fields;
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const out: F[] = [];
  for (const key of screen.fields) {
    const f = byKey.get(key);
    if (f !== undefined) out.push(f);
  }
  const listed = new Set(screen.fields);
  for (const f of fields) if (!listed.has(f.key) && withErrors.has(f.key)) out.push(f);
  return out;
}

export interface ListedRecord {
  readonly recordId: string;
  readonly title: string;
  readonly kind: string;
  readonly recordTypeKey: string | null;
  readonly siteId: string | null;
  readonly state: string;
  readonly version: number;
  readonly updatedAt: string;
  /** As `ReadRecordReply.staffOnlyImport` (S-096b2): sent only to those who may edit or publish it. */
  readonly staffOnlyImport?: { readonly unit: boolean; readonly above: boolean };
}

export interface QueueEntry {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  readonly siteId: string | null;
  readonly version: number;
  readonly updatedAt: string;
  /**
   * Files added since it was sent for review (S-112): they aren't held, so
   * the reviewer is told to look. Left out by servers before S-112.
   */
  readonly filesSinceListed?: number;
}

export interface SiteAbilities {
  readonly createKinds: readonly string[];
  /** May edit on the working site (S-315); left out by an older server. */
  readonly edit?: boolean;
  readonly review: boolean;
  /** Whether the person may change this site's look (T-084a2b2); absent from an older server. */
  readonly design?: boolean;
  /** Whether they see the whole working site, for the Authorities link (S-242); absent from an older server. */
  readonly view?: boolean;
  /** The roles they hold on the working site, for a new record's screen (T-155e); absent from an older server. */
  readonly roles?: readonly string[];
  /** Whether they may change donors, accessions and deeds there (S-931c); absent from an older server. */
  readonly donors?: boolean;
  /** Whether they may edit some of the site's exhibits and nothing else of it (T-207f). */
  readonly exhibits?: boolean;
}

export interface Issue {
  readonly path: readonly (string | number)[];
  readonly code: string;
  readonly message: string;
}

export interface VersionSummary {
  readonly version: number;
  readonly actor: string;
  readonly recordedAt: string;
  readonly changedFields: readonly string[];
  readonly reason?: string;
  readonly action: string;
  readonly workflowState: string;
}

export interface Difference {
  readonly name: string;
  readonly change: "added" | "removed" | "changed";
  readonly before?: unknown;
  readonly after?: unknown;
}

/** The record's own properties as people call them. */
export const PROPERTY_LABELS: Readonly<Record<string, string>> = {
  get title() {
    return t("admin.records.model.title");
  },
  get kind() {
    return t("admin.records.model.kind");
  },
  get siteId() {
    return t("admin.records.model.site");
  },
  get templateKey() {
    return t("admin.records.model.template");
  },
  get recordTypeKey() {
    return t("admin.records.model.record_type");
  },
  get workflowState() {
    return t("admin.records.model.status");
  },
  get level() {
    return t("admin.records.model.level");
  },
  get parentId() {
    return t("admin.records.model.filed_under");
  },
  get mediaType() {
    return t("admin.records.model.file_type");
  },
  get represents() {
    return t("admin.records.model.scan_of");
  },
  get agentType() {
    return t("admin.records.model.person_family_or_organization");
  },
  get coordinates() {
    return t("admin.records.model.map_position");
  },
};

/** A difference's name in words: a property's, or the field's label in the template (its key without one). */
export function differenceLabel(name: string, template: FieldTemplate | undefined): string {
  // A change of numbers (S-061): `identifiers.<type key>`.
  if (name.startsWith("identifiers."))
    return t("admin.records.model.id_numbers_name", { name: name.slice(12) });
  if (!name.startsWith("fields.")) return PROPERTY_LABELS[name] ?? name;
  const key = name.slice(7);
  return template?.fields.find((f) => f.key === key)?.label ?? key;
}

/** Whether two JSON values are the same, whatever order their properties come in. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    const other: readonly unknown[] = b;
    return a.every((item, index) => sameValue(item, other[index]));
  }
  const left = a as Readonly<Record<string, unknown>>;
  const right = b as Readonly<Record<string, unknown>>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && sameValue(left[key], right[key]))
  );
}

/** Never compared: they name the record, are the writer's clock, or (the kind) never change. */
const NOT_COMPARED: ReadonlySet<string> = new Set([
  "id",
  "organizationId",
  "createdAt",
  "updatedAt",
  "kind",
  "fields",
]);

/**
 * What a proposed draft would change in the record as it is now (S-098a),
 * named and sorted as the server's comparison of two versions is: a draft
 * is the whole record as it would be saved, so a property or field it
 * leaves out is one it removes. `undefined` when the draft isn't a record
 * at all. The server decides what is saved when the change is approved;
 * this is what the reviewer is shown first.
 */
export function draftDifferences(now: StoredRecord, draft: unknown): Difference[] | undefined {
  if (typeof draft !== "object" || draft === null || Array.isArray(draft)) return undefined;
  const fieldsOf = (value: unknown): Readonly<Record<string, unknown>> =>
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Readonly<Record<string, unknown>>)
      : {};
  const top = (record: Readonly<Record<string, unknown>>): Map<string, unknown> => {
    const map = new Map<string, unknown>();
    for (const [key, value] of Object.entries(record)) {
      if (!NOT_COMPARED.has(key) && value !== undefined && value !== null) map.set(key, value);
    }
    for (const [key, value] of Object.entries(fieldsOf(record.fields))) {
      if (value !== undefined && value !== null) map.set(`fields.${key}`, value);
    }
    return map;
  };
  const from = top(now as unknown as Readonly<Record<string, unknown>>);
  const to = top(draft as Readonly<Record<string, unknown>>);
  const found: Difference[] = [];
  for (const name of new Set([...from.keys(), ...to.keys()])) {
    const before = from.get(name);
    const after = to.get(name);
    if (before === undefined) found.push({ name, change: "added", after });
    else if (after === undefined) found.push({ name, change: "removed", before });
    else if (!sameValue(before, after)) found.push({ name, change: "changed", before, after });
  }
  return found.sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
}

// ---------------------------------------------------------------------------
// Form values

/** One value of a field as the form holds it: text, or the parts of a structured value. */
export type PartValue = string | Readonly<Record<string, string>>;
/** A field's form value: one value, or a list for a repeatable field. */
export type FormValue = PartValue | readonly PartValue[];

/** The parts each structured kind has, in the order the form shows them. */
export const PARTS: Readonly<Partial<Record<FieldKind, readonly string[]>>> = {
  controlled_term: ["label", "uri", "vocabulary"],
  identifier: ["type", "value"],
  link: ["url", "label"],
  rights: ["uri", "note"],
  place: ["label", "uri", "recordId"],
  record_link: ["recordId", "label", "relation", "role", "date", "note"],
  // T-192b: the new kinds with parts (D-335's shapes, held as text while edited).
  measurement: ["d1", "d2", "d3", "unit"],
  money: ["amount", "currency"],
  duration: ["hours", "minutes", "seconds"],
  coordinates: ["lat", "lon"],
};

export const PART_LABELS: Readonly<Record<string, string>> = {
  get label() {
    return t("admin.records.model.name");
  },
  get uri() {
    return t("admin.records.model.link_uri");
  },
  get vocabulary() {
    return t("admin.records.model.vocabulary");
  },
  get type() {
    return t("admin.records.model.number_type");
  },
  get value() {
    return t("admin.records.model.number");
  },
  get url() {
    return t("admin.records.model.web_address");
  },
  get note() {
    return t("admin.records.model.note");
  },
  get recordId() {
    return t("admin.records.model.record_id");
  },
  get relation() {
    return t("admin.records.model.relationship_type_its_key");
  },
  get role() {
    return t("admin.records.model.role_for_example_photographer");
  },
  get date() {
    return t("admin.records.model.date_of_the_link");
  },
  get d1() {
    return t("admin.records.model.size");
  },
  get d2() {
    return t("admin.records.model.second_size_optional");
  },
  get d3() {
    return t("admin.records.model.third_size_optional");
  },
  get unit() {
    return t("admin.records.model.unit");
  },
  get amount() {
    return t("admin.records.model.amount");
  },
  get currency() {
    return t("admin.records.model.currency_three_letters_such_as_usd");
  },
  get hours() {
    return t("admin.records.model.hours");
  },
  get minutes() {
    return t("admin.records.model.minutes");
  },
  get seconds() {
    return t("admin.records.model.seconds");
  },
  get lat() {
    return t("admin.records.model.latitude_90_to_90");
  },
  get lon() {
    return t("admin.records.model.longitude_180_to_180");
  },
};

/** A stored number as typed text (no grouping, no exponent for everyday sizes). */
function numberText(n: unknown): string | undefined {
  return typeof n === "number" && Number.isFinite(n) ? String(n) : undefined;
}

const DURATION = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/;

/**
 * The form's text for a stored value of a new kind (T-192b), or undefined
 * when the value isn't of that shape (it is then shown as it is stored).
 */
function newKindPart(kind: FieldKind, value: unknown): PartValue | undefined {
  const o =
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  switch (kind) {
    case "number":
      return numberText(value);
    case "yes_no":
      return value === true ? "yes" : value === false ? "no" : undefined;
    case "measurement": {
      const dims = Array.isArray(o?.dimensions) ? (o.dimensions as unknown[]) : undefined;
      if (dims === undefined || typeof o?.unit !== "string") return undefined;
      const [d1, d2, d3] = dims.map(numberText);
      if (dims.length > 3 || [d1, d2, d3].slice(0, dims.length).includes(undefined)) {
        return undefined;
      }
      return { d1: d1 ?? "", d2: d2 ?? "", d3: d3 ?? "", unit: o.unit };
    }
    case "money": {
      const amount = numberText(o?.amount);
      if (amount === undefined || typeof o?.currency !== "string") return undefined;
      return { amount, currency: o.currency };
    }
    case "duration": {
      const m = typeof value === "string" ? DURATION.exec(value) : null;
      if (m === null) return undefined;
      return { hours: m[1] ?? "", minutes: m[2] ?? "", seconds: m[3] ?? "" };
    }
    case "coordinates": {
      const lat = numberText(o?.lat);
      const lon = numberText(o?.lon);
      return lat === undefined || lon === undefined ? undefined : { lat, lon };
    }
    default:
      return undefined;
  }
}

/** Commas only where thousands are parted (S-1692), as core reads a spreadsheet's numbers. */
const THOUSANDS = /^-?\d{1,3}(?:,\d{3})+(?:\.\d*)?$/;

/**
 * Typed text as a number when it is one ("1,250.5" too), else the text as
 * typed, so the server says what is wrong with it rather than the form
 * guessing (D-073: the server's check is the one that counts). "12,5" is
 * twelve and a half to many people and is never taken for 125.
 */
export function typedNumber(text: string): number | string {
  const trimmed = text.trim();
  const t = THOUSANDS.test(trimmed) ? trimmed.replace(/,/g, "") : trimmed;
  return /^-?(?:\d+\.?\d*|\.\d+)$/.test(t) && Number.isFinite(Number(t)) ? Number(t) : text;
}

/** A new kind's form value as stored (T-192b); undefined for the other kinds. */
function newKindStored(kind: FieldKind, part: PartValue): unknown {
  const p = (name: string) => (typeof part === "string" ? "" : (part[name] ?? "").trim());
  switch (kind) {
    case "number":
      return typeof part === "string" ? typedNumber(part) : undefined;
    case "yes_no":
      return part === "yes"
        ? true
        : part === "no"
          ? false
          : typeof part === "string"
            ? part
            : undefined;
    case "measurement":
      return {
        dimensions: [p("d1"), p("d2"), p("d3")].filter((d) => d !== "").map(typedNumber),
        unit: p("unit"),
      };
    case "money":
      return { amount: typedNumber(p("amount")), currency: p("currency").toUpperCase() };
    case "duration": {
      const units: [string, string][] = [
        ["hours", "H"],
        ["minutes", "M"],
        ["seconds", "S"],
      ];
      const typed = units.filter(([name]) => p(name) !== "");
      // Whole numbers only; anything else goes as typed, for the server to refuse.
      return `PT${typed.map(([name, letter]) => `${String(/^\d+$/.test(p(name)) ? Number(p(name)) : p(name))}${letter}`).join("")}`;
    }
    case "coordinates":
      return { lat: typedNumber(p("lat")), lon: typedNumber(p("lon")) };
    default:
      return undefined;
  }
}

/** The parts of one value of `field`: its kind's, or a group's subfields (T-155d). */
export function partsOf(
  field: Pick<FieldDefinition, "kind" | "subfields">,
): readonly string[] | undefined {
  if (field.kind === "group") return (field.subfields ?? []).map((sub) => sub.key);
  return PARTS[field.kind];
}

/** An empty single value for a field. */
export function emptyPart(field: Pick<FieldDefinition, "kind" | "subfields">): PartValue {
  const parts = partsOf(field);
  if (parts === undefined) return "";
  return Object.fromEntries(parts.map((p) => [p, ""]));
}

/** Whether a stored value has the shape these parts are read from: at least one of them, or nothing at all. */
function isParts(value: unknown, parts: readonly string[]): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return keys.length === 0 || keys.some((key) => parts.includes(key));
}

/** A stored value as the form holds it (anything unexpected becomes text the person can see). */
function partFrom(field: Pick<FieldDefinition, "kind" | "subfields">, value: unknown): PartValue {
  const known = value === undefined ? undefined : newKindPart(field.kind, value);
  if (known !== undefined) return known;
  const parts = partsOf(field);
  if (parts === undefined) return valueText(value);
  if (value !== undefined && !isParts(value, parts)) {
    // Kept from before the field's kind was changed (S-1693): its words go where
    // the new kind has room for them, in sight, never dropped at the next save.
    const room = ["url", "value", "label", "note"].find((p) => parts.includes(p)) ?? parts[0];
    return Object.fromEntries(parts.map((p) => [p, p === room ? valueText(value) : ""]));
  }
  const out: Record<string, string> = {};
  for (const p of parts) {
    const v =
      typeof value === "object" && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)[p]
        : undefined;
    out[p] = typeof v === "string" ? v : v === undefined ? "" : JSON.stringify(v);
  }
  return out;
}

/** A field's stored value as its form value. */
export function formValueOf(field: FieldDefinition, stored: unknown): FormValue {
  if (field.repeatable) {
    const list = Array.isArray(stored) ? stored : stored === undefined ? [] : [stored];
    return list.length === 0 ? [emptyPart(field)] : list.map((v) => partFrom(field, v));
  }
  // A list from when the field repeated (S-1693): one value is itself, several are said together.
  const one: unknown = Array.isArray(stored) && stored.length < 2 ? stored[0] : stored;
  return partFrom(field, one);
}

function isBlank(part: PartValue): boolean {
  return typeof part === "string"
    ? part.trim() === ""
    : Object.values(part).every((v) => v.trim() === "");
}

/** One form value as stored: empty text and empty parts are left out (core stores no empties). */
function storedPart(kind: FieldKind, part: PartValue): unknown {
  const typed = newKindStored(kind, part);
  if (typed !== undefined) return typed;
  if (typeof part === "string") return kind === "long_text" ? part : part.trim();
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(part)) {
    const t = v.trim();
    if (t !== "") out[k] = t;
  }
  return out;
}

/** A field's form value as stored, or `undefined` when it holds nothing. */
export function storedValueOf(field: FieldDefinition, value: FormValue | undefined): unknown {
  if (value === undefined) return undefined;
  if (Array.isArray(value)) {
    const kept = (value as readonly PartValue[])
      .filter((p) => !isBlank(p))
      .map((p) => storedPart(field.kind, p));
    if (kept.length === 0) return undefined;
    return field.repeatable ? kept : kept[0];
  }
  const part = value as PartValue;
  if (isBlank(part)) return undefined;
  const stored = storedPart(field.kind, part);
  return field.repeatable ? [stored] : stored;
}

/** The editor's whole form: the record's own properties and its template fields. */
export interface Draft {
  readonly kind: string;
  readonly title: string;
  readonly templateKey: string;
  readonly recordTypeKey: string;
  readonly level: string;
  readonly parentId: string;
  readonly mediaType: string;
  readonly represents: string;
  readonly agentType: string;
  readonly lat: string;
  readonly lng: string;
  readonly fields: Readonly<Record<string, FormValue>>;
}

/** A new record's empty form. */
export function newDraft(kind: string, template: FieldTemplate, recordTypeKey = ""): Draft {
  return {
    kind,
    title: "",
    templateKey: template.key,
    recordTypeKey,
    level: kind === "archival_unit" ? "fonds" : "",
    parentId: "",
    mediaType: "",
    represents: "",
    agentType: kind === "agent" ? "person" : "",
    lat: "",
    lng: "",
    fields: Object.fromEntries(template.fields.map((f) => [f.key, formValueOf(f, undefined)])),
  };
}

/** A stored record's form. */
export function draftOf(record: StoredRecord, template: FieldTemplate | undefined): Draft {
  const fields: Record<string, FormValue> = {};
  for (const f of template?.fields ?? []) fields[f.key] = formValueOf(f, record.fields[f.key]);
  return {
    kind: record.kind,
    title: record.title,
    templateKey: record.templateKey ?? "",
    recordTypeKey: record.recordTypeKey ?? "",
    level: record.level ?? "",
    parentId: record.parentId ?? "",
    mediaType: record.mediaType ?? "",
    represents: record.represents ?? "",
    agentType: record.agentType ?? "",
    lat: record.coordinates === undefined ? "" : String(record.coordinates.lat),
    lng: record.coordinates === undefined ? "" : String(record.coordinates.lng),
    fields,
  };
}

/**
 * The draft the API is sent: the record's own properties for its kind, the
 * template's fields that hold something, and (for an edit) the values the
 * record holds for keys its template no longer has, unchanged, so a save
 * never drops them silently.
 */
export function recordDraft(
  draft: Draft,
  template: FieldTemplate | undefined,
  stored?: StoredRecord,
): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  const known = new Set((template?.fields ?? []).map((f) => f.key));
  if (stored !== undefined) {
    for (const [k, v] of Object.entries(stored.fields)) if (!known.has(k)) fields[k] = v;
  }
  for (const f of template?.fields ?? []) {
    const v = storedValueOf(f, draft.fields[f.key]);
    if (v !== undefined) fields[f.key] = v;
  }
  const out: Record<string, unknown> = {
    kind: draft.kind,
    title: draft.title.trim(),
    templateKey: draft.templateKey,
    fields,
  };
  if (draft.recordTypeKey !== "") out.recordTypeKey = draft.recordTypeKey;
  const text = (v: string) => v.trim();
  if (draft.kind === "archival_unit") {
    if (text(draft.level) !== "") out.level = text(draft.level);
    if (text(draft.parentId) !== "") out.parentId = text(draft.parentId);
  }
  // An item keeps the collection it is filed in (S-373, D-373): a save that
  // dropped it would take the item out.
  if (draft.kind === "object" && text(draft.parentId) !== "") out.parentId = text(draft.parentId);
  if (draft.kind === "digital_asset") {
    if (text(draft.mediaType) !== "") out.mediaType = text(draft.mediaType);
    if (text(draft.represents) !== "") out.represents = text(draft.represents);
  }
  if (draft.kind === "agent" && text(draft.agentType) !== "") out.agentType = text(draft.agentType);
  if (draft.kind === "place" && (text(draft.lat) !== "" || text(draft.lng) !== "")) {
    // An empty box is left out for the server to ask for (S-1691): Number("") is 0, a real place at sea.
    out.coordinates = {
      ...(text(draft.lat) === "" ? {} : { lat: Number(text(draft.lat)) }),
      ...(text(draft.lng) === "" ? {} : { lng: Number(text(draft.lng)) }),
    };
  }
  return out;
}

/** Whether two drafts would save the same record. */
export function sameDraft(a: Draft, b: Draft, template: FieldTemplate | undefined): boolean {
  return JSON.stringify(recordDraft(a, template)) === JSON.stringify(recordDraft(b, template));
}

// ---------------------------------------------------------------------------
// Issues

/** The record properties the form shows outside the template fields. */
export const RECORD_PROPS = [
  "title",
  "recordTypeKey",
  "level",
  "parentId",
  "mediaType",
  "represents",
  "agentType",
  "coordinates",
] as const;

/**
 * Where a core issue belongs in the form: `fields.<key>` for a template
 * field, a record property's name, or `form` for anything else.
 */
export function issueTarget(issue: Issue, fieldKeys: ReadonlySet<string>): string {
  const [first, second] = issue.path;
  if (first === "fields" && typeof second === "string" && fieldKeys.has(second)) {
    return `fields.${second}`;
  }
  if (typeof first === "string" && (RECORD_PROPS as readonly string[]).includes(first)) {
    return first;
  }
  return "form";
}

/** Issues grouped by where they show. */
export function issuesByTarget(
  issues: readonly Issue[],
  fieldKeys: ReadonlySet<string>,
): ReadonlyMap<string, readonly string[]> {
  const out = new Map<string, string[]>();
  for (const i of issues) {
    const target = issueTarget(i, fieldKeys);
    const list = out.get(target) ?? [];
    if (!list.includes(i.message)) list.push(i.message);
    out.set(target, list);
  }
  return out;
}

/**
 * A deletion refused only because the record holds ID numbers (S-717): the
 * editor then asks whether to delete it with them.
 */
export function onlyHoldsNumbers(issues: readonly Issue[]): boolean {
  return issues.length > 0 && issues.every((i) => i.code === "holds_identifiers");
}

/** Reads `issues` from an API reply body, keeping only well-formed ones. */
export function issuesIn(body: unknown): readonly Issue[] {
  if (typeof body !== "object" || body === null) return [];
  const list = (body as { issues?: unknown }).issues;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (i): i is Issue =>
      typeof i === "object" &&
      i !== null &&
      Array.isArray((i as Issue).path) &&
      typeof (i as Issue).code === "string" &&
      typeof (i as Issue).message === "string",
  );
}

// ---------------------------------------------------------------------------
// Workflow (D-075): which moves to offer. The server decides.

export type WorkflowMove = "submit-for-review" | "return-to-draft" | "publish" | "withdraw";

export const MOVE_LABELS: Readonly<Record<WorkflowMove, string>> = {
  get "submit-for-review"() {
    return t("admin.records.model.send_for_review");
  },
  get "return-to-draft"() {
    return t("admin.records.model.return_to_draft");
  },
  get publish() {
    return t("admin.records.model.publish");
  },
  get withdraw() {
    return t("admin.records.model.unpublish");
  },
};

const MOVES: Readonly<Record<WorkflowState, readonly WorkflowMove[]>> = {
  draft: ["submit-for-review", "publish"],
  ready_for_review: ["return-to-draft", "publish"],
  published: ["withdraw"],
  withdrawn: ["submit-for-review", "return-to-draft", "publish"],
};

/**
 * The moves the person may be offered from `state`: edit moves need edit,
 * the others publish. While the organization's approval step is on (T-035a,
 * D-137; S-085b), Publish is offered only for a record that is ready for
 * review, as core's `workflowMoves` allows it.
 */
export function offeredMoves(
  state: WorkflowState,
  can: RecordAbilities,
  options: { readonly approvalRequired?: boolean } = {},
): readonly WorkflowMove[] {
  return MOVES[state].filter((m) => {
    if (m === "publish" && options.approvalRequired === true && state !== "ready_for_review") {
      return false;
    }
    return m === "publish" || m === "withdraw" ? can.publish : can.edit;
  });
}

/** Said where Publish is left out because the approval step is on. */
export const REVIEW_FIRST = () =>
  t("admin.records.model.this_organization_reviews_records_before_they");

export const ACTION_LABELS: Readonly<Record<string, string>> = {
  get save() {
    return t("admin.records.model.saved");
  },
  get delete() {
    return t("admin.records.model.deleted");
  },
  get restore() {
    return t("admin.records.model.restored_after_deletion");
  },
  get submit_for_review() {
    return t("admin.records.model.sent_for_review");
  },
  get return_to_draft() {
    return t("admin.records.model.returned_to_draft");
  },
  get publish() {
    return t("admin.records.model.published");
  },
  get withdraw() {
    return t("admin.records.model.unpublished");
  },
};

// ---------------------------------------------------------------------------
// Safe output

const RECORD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SITE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isRecordId(value: unknown): value is string {
  return typeof value === "string" && RECORD_ID.test(value);
}

/** The admin's route of a record, or `undefined` for anything but a well-formed ID. */
export function recordPath(siteId: string, recordId: string): string | undefined {
  if (!SITE_ID.test(siteId) || !isRecordId(recordId)) return undefined;
  return `/sites/${siteId}/records/${recordId}`;
}

/**
 * An `href` for a web address from a record, or `undefined`: only
 * `http:` and `https:` URLs (never `javascript:`, `data:` or the like),
 * as the URL parser reads them.
 */
export function safeHref(text: string): string | undefined {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  if (url.username !== "" || url.password !== "") return undefined;
  return url.href;
}

/** Any stored value as plain text for showing (never as HTML). */
export function valueText(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(valueText).join("; ");
  if (typeof value === "object") {
    const o = value as Record<string, unknown>;
    const main = o.label ?? o.value ?? o.url ?? o.uri ?? o.recordId;
    const rest = Object.entries(o)
      .filter(([, v]) => v !== main)
      .map(([k, v]) => `${k}: ${valueText(v)}`);
    return [main === undefined ? undefined : valueText(main), ...rest]
      .filter((x) => x !== undefined && x !== "")
      .join(" · ");
  }
  return "";
}

/** A date and time for people, in their own locale. */
/**
 * A short date and time for a list on a narrow screen (S-544): "Dec 14,
 * 9:15 AM", with the year only when it isn't this year's.
 */
export function shortWhenText(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  });
}

export function whenText(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/**
 * The key of a place's list saying how sure its map position is: core's
 * `PLACE_CERTAINTY_KEY`, written again so the page doesn't load core's
 * presets for it (a test holds the two together).
 */
export const PLACE_CERTAINTY_KEY = "location_certainty";
