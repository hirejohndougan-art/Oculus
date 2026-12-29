/**
 * The Omeka S import's plan (T-093 to T-095, D-526): what the import would
 * make from a snapshot, worked out without writing anything. The dry run
 * shows it; the import (the service's job) carries it out.
 *
 * - **Item sets → collections** (T-094): one archival unit at level
 *   `collection` each.
 * - **Items → records** (T-093): one `object` record each, filed in its
 *   first item set's collection (D-373: one home); its other item sets are
 *   listed in the report.
 * - **Media → digital assets** (T-095): one `digital_asset` record for each
 *   media with an original kept in the snapshot, representing its item, in
 *   the item's media order, its alt text as its description. Media with no
 *   file of their own (YouTube, oEmbed, a web address, HTML) become a line
 *   in the item's media field: an address as `Title: address`, HTML as its
 *   words only, its tags taken out (never run). A media whose original the
 *   snapshot doesn't hold (Omeka lost it, or its checksum didn't match) is
 *   reported, and the rest goes on. What Omeka says of either (a description,
 *   a creator, its alt text) goes to the item's staff notes.
 *
 * Every record carries the Omeka resource ID as a current identifier of type
 * `omeka_id` (the import finds it again by that on a re-run), and its staff
 * notes start with where it came from and when Omeka says it was made and
 * last changed (its history there).
 *
 * Values go where the mapping says (`omeka-mapping.ts`), and **nothing is
 * dropped**: a private value, an unmapped property, a value its field can't
 * take (a second value for a single field), one Oculus can't read, a note on
 * a value and the item's Omeka class go to the staff notes as `Label:
 * value`, and the report counts them, with examples of what isn't private.
 * A date in words ("circa 1910", "May 4, 1912") is read as `edtfFromText`
 * reads it, never guessed, and its own words are kept in the staff notes.
 *
 * **Nothing private is shown.** A private title is never used as one, in
 * the record or in words about it: such a record is "Untitled" and a draft.
 * The name of a private item isn't written into another record's public
 * field when its link can't be kept as a link.
 *
 * **Published or draft.** A record is planned as published only when Omeka
 * shows it publicly (`o:is_public`; a media only when its item is public
 * too) and it has a rights statement (D-011): an asset without rights of its
 * own takes its item's. Everything else is a draft, and the report lists
 * public ones that can't be published and why. Private stays private.
 *
 * Pure. Never throws.
 */
import type { OmekaFileEntry } from "./omeka-snapshot.js";
import { edtfFromText } from "./edtf-text.js";
import {
  omekaRightsStatement,
  templateWithOmekaFields,
  type OmekaMapping,
  type OmekaPropertyTarget,
} from "./omeka-mapping.js";
import { omekaHtmlText } from "./omeka-resources.js";
import type {
  OmekaItem,
  OmekaItemSet,
  OmekaMedia,
  OmekaResourceShape,
  OmekaSite,
  OmekaValue,
} from "./omeka-resources.js";
import type { JsonValue } from "./plain-data.js";
import type { RecordKind } from "./records.js";
import { normalizeRightsUri } from "./rights.js";
import {
  MAX_LONG_TEXT_LENGTH,
  MAX_REPEATS,
  valueFitsField,
  type FieldDefinition,
  type FieldTemplate,
} from "./templates.js";

/** The identifier type the import keys records on (D-526). */
export const OMEKA_ID_TYPE = "omeka_id";
export const OMEKA_ID_LABEL = "Former Omeka ID";
/** The most of each one import takes (D-526). */
export const MAX_OMEKA_ITEMS = 50_000;
export const MAX_OMEKA_ITEM_SETS = 5_000;
export const MAX_OMEKA_MEDIA = 200_000;
/** The most entries each list in the report keeps; the counts go on. */
export const MAX_OMEKA_REPORT_ENTRIES = 1000;
/** The longest a rights statement's note is (D-011). */
const MAX_RIGHTS_NOTE = 2000;
/** The longest a record's title is. */
const MAX_TITLE = 1000;
/** Examples each line of the report gives, and how much of a value one shows. */
export const MAX_OMEKA_EXAMPLES = 3;
const MAX_EXAMPLE_TEXT = 120;
/** The record kinds an import makes: its template must take all three. */
const IMPORTED_KINDS: readonly RecordKind[] = ["archival_unit", "object", "digital_asset"];

/** A link to another Omeka resource, made once both records exist. */
export interface OmekaPlannedLink {
  readonly field: string;
  readonly omekaId: number;
}

/** What every planned record has. */
export interface OmekaRecordPlan {
  readonly omekaId: number;
  readonly title: string;
  readonly fields: Readonly<Record<string, JsonValue>>;
  /** Omeka showed it publicly. */
  readonly omekaPublic: boolean;
  /** It will be published: public in Omeka and it can be (rights). */
  readonly publish: boolean;
  readonly links: readonly OmekaPlannedLink[];
}

export interface OmekaItemPlan extends OmekaRecordPlan {
  /** The item set whose collection it is filed in, if any. */
  readonly collectionOmekaId?: number;
  /** The Omeka sites that showed it (their slugs), for old links (T-098). */
  readonly siteSlugs: readonly string[];
}

export type OmekaCollectionPlan = OmekaRecordPlan;

export interface OmekaAssetPlan extends OmekaRecordPlan {
  readonly itemOmekaId: number;
  /** Its place among the item's files, from 0. */
  readonly order: number;
  readonly file: {
    /** Relative to the snapshot. */
    readonly path: string;
    readonly sha256: string;
    readonly bytes: number;
    readonly mediaType: string;
    /** The name it is stored under. */
    readonly name: string;
    /** Omeka's own file name, for old `/files/…` links (T-098). */
    readonly omekaFilename?: string;
  };
}

export type OmekaNoteReason =
  | "private_value"
  | "private_link"
  | "unmapped"
  | "does_not_fit"
  | "extra_value"
  | "extra_title"
  | "no_field"
  | "unreadable"
  | "annotation";

/** One value a line of the report is about. Never a private one, or one of a private item. */
export interface OmekaExample {
  readonly omekaId: number;
  readonly text: string;
}

export interface OmekaImportReport {
  readonly counts: {
    readonly items: number;
    readonly itemSets: number;
    readonly media: number;
    readonly assets: number;
    readonly mediaAsText: number;
    readonly published: number;
    readonly drafts: number;
    readonly links: number;
  };
  /** What Omeka doesn't show the public: none at all may mean the key couldn't see them. */
  readonly privateInOmeka: {
    readonly items: number;
    readonly itemSets: number;
    readonly media: number;
  };
  /** Kinds of record the import makes that the template isn't for: it can't run. */
  readonly templateLacksKinds: readonly RecordKind[];
  /** Fields the template requires, and how many records would have no value there: not made. */
  readonly missingRequired: readonly {
    readonly field: string;
    readonly label: string;
    readonly records: number;
  }[];
  /** Properties with values but no target: every value went to the staff notes. */
  readonly unmappedProperties: readonly {
    readonly term: string;
    readonly label: string;
    readonly values: number;
  }[];
  /** Values sent to the staff notes, by why and property. */
  readonly notes: readonly {
    readonly reason: OmekaNoteReason;
    readonly term: string;
    readonly label: string;
    readonly values: number;
    /** None for private values. */
    readonly examples: readonly OmekaExample[];
  }[];
  /** Dates written in words and read as dates; the words are in the staff notes too. */
  readonly datesRead: {
    readonly values: number;
    readonly examples: readonly (OmekaExample & { readonly read: string })[];
  };
  /** Public in Omeka but planned as drafts, and why. */
  readonly cannotPublish: readonly {
    readonly omekaId: number;
    readonly title: string;
    readonly reason: OmekaCannotPublish;
  }[];
  readonly cannotPublishCount: number;
  /** Rights addresses Oculus doesn't take (CC 1.0–3.0, others), kept as notes. */
  readonly unsupportedRights: readonly { readonly omekaId: number; readonly uri: string }[];
  /** Rights texts kept as a note (Q-29 A). */
  readonly rightsNotes: number;
  /** Those texts, the commonest first: ones to map to a statement. */
  readonly rightsTexts: readonly { readonly text: string; readonly values: number }[];
  /** Items in more than one item set: filed in the first. */
  readonly extraItemSets: readonly {
    readonly omekaId: number;
    readonly itemSetIds: readonly number[];
  }[];
  readonly extraItemSetCount: number;
  /** Items in an item set that isn't in the snapshot. */
  readonly unknownItemSets: number;
  /** Media whose original the snapshot doesn't hold, and why (the read's code), if it says. */
  readonly lostFiles: readonly {
    readonly mediaId: number;
    readonly itemOmekaId: number;
    /** The file's name when it was uploaded. */
    readonly name?: string;
    readonly why?: string;
  }[];
  readonly lostFileCount: number;
  /** Files past the size this server takes: the record is made, the file isn't. */
  readonly tooLargeFiles: readonly { readonly mediaId: number; readonly bytes: number }[];
  /** Items whose files the public pages, which go by title, show in another order than Omeka. */
  readonly reorderedFiles: number;
  /** Media whose item isn't in the snapshot: not imported. */
  readonly orphanMedia: number;
  /** Items and item sets with no title: given "Untitled (Omeka …)". */
  readonly untitled: number;
  /** Links kept as the other item's name, as their field can't link to it. */
  readonly linksAsText: number;
  /** Omeka classes ("Still Image"), kept in the staff notes. */
  readonly classes: readonly { readonly label: string; readonly resources: number }[];
  /** Items and item sets with a thumbnail picture of their own, which doesn't come over. */
  readonly ownThumbnails: number;
  /** Languages values are marked with: the words are kept, the mark isn't. */
  readonly languages: readonly { readonly language: string; readonly values: number }[];
  /** Records whose staff notes were too long and were cut. */
  readonly notesCut: number;
  /** Values Omeka gave that couldn't be read at all or written out. */
  readonly unreadableValues: number;
  /** Past the import's limits: refused. */
  readonly tooMany?: "items" | "item_sets" | "media";
}

/** Why something public in Omeka lands as a draft. */
export type OmekaCannotPublish = "no_rights" | "private_title";

export interface OmekaImportPlan {
  /** The template the records use: the chosen one with the mapping's new fields added. */
  readonly template: FieldTemplate;
  readonly collections: readonly OmekaCollectionPlan[];
  readonly items: readonly OmekaItemPlan[];
  readonly assets: readonly OmekaAssetPlan[];
  readonly report: OmekaImportReport;
}

export interface OmekaPlanInput {
  readonly items: readonly OmekaItem[];
  readonly itemSets: readonly OmekaItemSet[];
  readonly media: readonly OmekaMedia[];
  readonly sites: readonly OmekaSite[];
  /** Property terms to their Omeka labels. */
  readonly labels: ReadonlyMap<string, string>;
  /** The originals the snapshot holds, by media ID (its manifest's `files`). */
  readonly files: Readonly<Record<string, OmekaFileEntry>>;
  /** Already checked against `template` (`validateOmekaMapping`). */
  readonly mapping: OmekaMapping;
  /** The template chosen for the records (without the new fields: they are added here). */
  readonly template: FieldTemplate;
  /** Resource classes' labels, by ID. */
  readonly classes?: ReadonlyMap<number, string>;
  /** Why an original isn't in the snapshot, by media ID (the read's codes). */
  readonly fileProblems?: ReadonlyMap<number, string>;
  /** The largest file this server takes. */
  readonly maxFileBytes?: number;
}

/** `text` cut to `max` characters, never through the middle of one. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).replace(/[\ud800-\udbff]$/u, "")}…`;
}

const example = (text: string): string => cut(text.replace(/\s+/gu, " "), MAX_EXAMPLE_TEXT);

/** The counts of a map, the largest first, at most the report's most entries. */
function mostFirst(counts: ReadonlyMap<string, number>): (readonly [string, number])[] {
  return [...counts]
    .sort(([a, m], [b, n]) => n - m || (a < b ? -1 : 1))
    .slice(0, MAX_OMEKA_REPORT_ENTRIES);
}

class Tally {
  readonly notes = new Map<string, { values: number; examples: OmekaExample[] }>();
  readonly unmapped = new Map<string, number>();
  readonly cannotPublish: { omekaId: number; title: string; reason: OmekaCannotPublish }[] = [];
  cannotPublishCount = 0;
  readonly unsupportedRights: { omekaId: number; uri: string }[] = [];
  rightsNotes = 0;
  readonly rightsTexts = new Map<string, number>();
  datesRead = 0;
  readonly dateExamples: (OmekaExample & { read: string })[] = [];
  untitled = 0;
  links = 0;
  linksAsText = 0;
  notesCut = 0;
  readonly classes = new Map<string, number>();
  readonly languages = new Map<string, number>();
  readonly missingRequired = new Map<string, number>();

  note(reason: OmekaNoteReason, term: string, omekaId: number, text?: string): void {
    const key = `${reason}\u0000${term}`;
    const n = this.notes.get(key) ?? { values: 0, examples: [] };
    n.values += 1;
    if (text !== undefined && n.examples.length < MAX_OMEKA_EXAMPLES) {
      n.examples.push({ omekaId, text: example(text) });
    }
    this.notes.set(key, n);
    if (reason === "unmapped") this.unmapped.set(term, (this.unmapped.get(term) ?? 0) + 1);
  }

  count(map: Map<string, number>, key: string): void {
    map.set(key, (map.get(key) ?? 0) + 1);
  }
}

/** A value as one line of text. */
function valueText(v: OmekaValue): string {
  if (v.kind === "literal") return v.text;
  if (v.kind === "uri") return v.label === undefined ? v.uri : `${v.label} (${v.uri})`;
  return v.title ?? `Omeka resource ${String(v.id)}`;
}

/** A planned value as one line: text as it is, a link or rights value as its address. */
function shownValue(value: JsonValue): string {
  if (typeof value === "string") return value;
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const o = value as Readonly<Record<string, JsonValue>>;
    const address = o.uri ?? o.url;
    if (typeof address === "string") {
      return typeof o.label === "string" ? `${o.label} (${address})` : address;
    }
  }
  return JSON.stringify(value);
}

/** Whether the resource's title is one Omeka keeps private. */
function privateTitle(resource: OmekaResourceShape, titles: ReadonlySet<string>): boolean {
  const { title, values } = resource;
  let shown = false;
  let hidden = false;
  for (const [term, list] of Object.entries(values)) {
    for (const v of list) {
      if (titles.has(term)) {
        if (v.public) shown = true;
        else hidden = true;
      }
      // Omeka's display title may be any private value (its template's title property).
      if (!v.public && title !== undefined && v.kind === "literal") {
        if (oneLine(v.text) === oneLine(title)) hidden = true;
      }
    }
  }
  return hidden && !shown;
}

const oneLine = (text: string): string => text.replace(/\s+/gu, " ").trim();

/** What `build` needs to know of the other resources. */
interface Known {
  /** Those that will be records, and of which kind. */
  readonly kinds: ReadonlyMap<number, RecordKind>;
  /** Those whose name isn't for the public. */
  readonly hidden: ReadonlySet<number>;
}

interface Built {
  readonly title: string | undefined;
  readonly fields: Record<string, JsonValue>;
  readonly links: OmekaPlannedLink[];
  readonly hasRights: boolean;
}

/**
 * One resource's values into a record's title, fields, links and staff
 * notes, by the mapping.
 */
function build(
  resource: OmekaResourceShape,
  what: string,
  input: OmekaPlanInput,
  template: FieldTemplate,
  known: Known,
  tally: Tally,
  extraLines: readonly string[] = [],
  extraFieldValues: ReadonlyMap<string, readonly JsonValue[]> = new Map(),
): Built {
  const { mapping } = input;
  const defs = new Map<string, FieldDefinition>(template.fields.map((f) => [f.key, f]));
  const collected = new Map<string, { term: string; value: JsonValue }[]>();
  const notes: string[] = [];
  const links: OmekaPlannedLink[] = [];
  let title: string | undefined;
  let rights: JsonValue | undefined;
  const labelOf = (term: string): string => input.labels.get(term) ?? term;
  // The report quotes nothing of what Omeka keeps private.
  const told = resource.public && !known.hidden.has(resource.id);
  const toNotes = (term: string, v: OmekaValue | string, reason: OmekaNoteReason): void => {
    const words = typeof v === "string" ? v : valueText(v);
    notes.push(`${labelOf(term)}: ${words}`);
    const secret = !told || reason === "private_value" || reason === "private_link";
    tally.note(reason, term, resource.id, secret ? undefined : words);
  };
  const add = (field: string, term: string, value: JsonValue): void => {
    const list = collected.get(field) ?? [];
    list.push({ term, value });
    collected.set(field, list);
  };
  const rightsNote = (term: string, text: string): void => {
    add(mapping.rights.noteField, term, text);
    tally.rightsNotes += 1;
    if (told) tally.count(tally.rightsTexts, cut(oneLine(text), 500));
  };
  for (const [term, values] of Object.entries(resource.values)) {
    const target: OmekaPropertyTarget | undefined = Object.hasOwn(mapping.properties, term)
      ? mapping.properties[term]
      : undefined;
    for (const v of values) {
      for (const a of v.annotations ?? []) {
        notes.push(`${labelOf(term)}, note on “${valueText(v)}”: ${labelOf(a.term)}: ${a.text}`);
        tally.note("annotation", term, resource.id, told && v.public ? a.text : undefined);
      }
      if (v.kind === "literal" && v.language !== undefined) {
        tally.count(tally.languages, v.language);
      }
      if (!v.public) {
        toNotes(term, v, "private_value");
        continue;
      }
      if (target === undefined) {
        toNotes(term, v, "unmapped");
        continue;
      }
      if (target.to === "title") {
        if (title !== undefined) {
          toNotes(term, v, "extra_title");
        } else if (v.kind === "resource" && known.hidden.has(v.id)) {
          toNotes(term, v, "private_link");
        } else {
          // A title is one line; one too long is cut, and whole in the staff notes.
          const whole = oneLine(valueText(v));
          title = cut(whole, MAX_TITLE);
          if (title !== whole) toNotes(term, v, "does_not_fit");
        }
        continue;
      }
      if (target.to === "rights") {
        const asAddress =
          v.kind === "uri"
            ? v.uri
            : v.kind === "literal" && /^https?:\/\//iu.test(v.text)
              ? v.text
              : undefined;
        if (asAddress !== undefined) {
          const normalized = normalizeRightsUri(asAddress);
          if (normalized.ok && rights === undefined) {
            rights = { uri: normalized.value.uri };
          } else {
            if (!normalized.ok && tally.unsupportedRights.length < MAX_OMEKA_REPORT_ENTRIES) {
              tally.unsupportedRights.push({ omekaId: resource.id, uri: asAddress.slice(0, 500) });
            }
            rightsNote(term, valueText(v));
          }
          continue;
        }
        const words = valueText(v);
        const statement = omekaRightsStatement(mapping.rights, words);
        if (statement !== undefined && rights === undefined) {
          rights = { uri: statement, note: words.slice(0, MAX_RIGHTS_NOTE) };
        } else {
          rightsNote(term, words);
        }
        continue;
      }
      // A field target.
      const linkField =
        v.kind === "resource" && target.resourceField !== undefined
          ? defs.get(target.resourceField)
          : undefined;
      const linkKind = v.kind === "resource" ? known.kinds.get(v.id) : undefined;
      if (
        v.kind === "resource" &&
        linkField !== undefined &&
        linkKind !== undefined &&
        (linkField.recordKinds === undefined || linkField.recordKinds.includes(linkKind))
      ) {
        links.push({ field: linkField.key, omekaId: v.id });
        tally.links += 1;
      } else if (v.kind === "resource" && known.hidden.has(v.id)) {
        toNotes(term, v, "private_link");
      } else if (v.kind === "uri" && target.uriField !== undefined) {
        add(
          target.uriField,
          term,
          v.label === undefined ? { url: v.uri } : { url: v.uri, label: v.label },
        );
      } else if (target.field !== undefined) {
        if (v.kind === "resource") tally.linksAsText += 1;
        add(target.field, term, valueText(v));
      } else {
        toNotes(term, v, "no_field");
      }
    }
  }
  for (const o of resource.odd) toNotes(o.term, o.text, o.public ? "unreadable" : "private_value");
  if (resource.classId !== undefined) {
    const words = input.classes?.get(resource.classId) ?? `class ${String(resource.classId)}`;
    notes.unshift(`Class in Omeka: ${words}`);
    tally.count(tally.classes, words);
  }
  if (rights !== undefined) add("rights", "dcterms:rights", rights);
  for (const [field, values] of extraFieldValues) {
    for (const value of values) add(field, "", value);
  }
  // Each field's values, checked one by one against the field.
  const fields: Record<string, JsonValue> = {};
  for (const [key, entries] of collected) {
    const def = defs.get(key);
    if (def === undefined) {
      // No term: the import's own value (a file's alt text, an item's media).
      for (const e of entries) toNotes(e.term || key, shownValue(e.value), "no_field");
      continue;
    }
    const kept: JsonValue[] = [];
    for (const entry of entries) {
      let e = entry;
      if (def.kind === "date" && typeof e.value === "string" && !valueFitsField(e.value, def)) {
        const written = e.value;
        const read = edtfFromText(written);
        if (read.ok && kept.length === 0 && valueFitsField(read.value.edtf, def)) {
          e = { term: e.term, value: read.value.edtf };
          notes.push(`${labelOf(e.term)}, as written in Omeka: ${written}`);
          tally.datesRead += 1;
          if (told && tally.dateExamples.length < MAX_OMEKA_EXAMPLES) {
            tally.dateExamples.push({
              omekaId: resource.id,
              text: example(written),
              read: read.value.edtf,
            });
          }
        }
      }
      const fits = valueFitsField(def.repeatable ? [e.value] : e.value, def);
      const room = def.repeatable ? kept.length < MAX_REPEATS : kept.length === 0;
      if (fits && room) kept.push(e.value);
      else {
        const shown = shownValue(e.value);
        toNotes(e.term === "" ? def.label : e.term, shown, fits ? "extra_value" : "does_not_fit");
      }
    }
    if (kept.length > 0) fields[key] = def.repeatable ? kept : (kept[0] as JsonValue);
  }
  // The staff notes: where it came from, its history in Omeka, then the lines.
  const history = [
    `Brought over from Omeka S (${what} ${String(resource.id)}).`,
    ...(resource.created === undefined ? [] : [`Made in Omeka: ${resource.created}.`]),
    ...(resource.modified === undefined ? [] : [`Last changed in Omeka: ${resource.modified}.`]),
  ].join(" ");
  const notesDef = defs.get(mapping.staffNotesField);
  const already = fields[mapping.staffNotesField];
  let text = [
    ...(typeof already === "string"
      ? [already]
      : Array.isArray(already)
        ? already.filter((x): x is string => typeof x === "string")
        : []),
    history,
    ...extraLines,
    ...notes,
  ].join("\n");
  if (text.length > MAX_LONG_TEXT_LENGTH) {
    text = cut(text, MAX_LONG_TEXT_LENGTH);
    tally.notesCut += 1;
  }
  if (notesDef !== undefined) fields[mapping.staffNotesField] = notesDef.repeatable ? [text] : text;
  return { title, fields, links, hasRights: fields.rights !== undefined };
}

/** Counts the fields the template requires that `fields` has no value for. */
function countMissing(
  fields: Readonly<Record<string, JsonValue>>,
  template: FieldTemplate,
  tally: Tally,
): void {
  for (const f of template.fields) {
    // A field shown only for some answers is asked for only then: not counted.
    if (f.required && !f.inherited && f.showWhen === undefined && !Object.hasOwn(fields, f.key)) {
      tally.count(tally.missingRequired, f.key);
    }
  }
}

/**
 * Plans the import of a snapshot's item sets, items and media (see the
 * module's comment). The mapping must already have been checked against
 * `input.template`.
 */
export function planOmekaImport(input: OmekaPlanInput): OmekaImportPlan {
  const template = templateWithOmekaFields(input.template, input.mapping);
  const tally = new Tally();
  const tooMany =
    input.items.length > MAX_OMEKA_ITEMS
      ? ("items" as const)
      : input.itemSets.length > MAX_OMEKA_ITEM_SETS
        ? ("item_sets" as const)
        : input.media.length > MAX_OMEKA_MEDIA
          ? ("media" as const)
          : undefined;
  const items = tooMany === undefined ? input.items : [];
  const itemSets = tooMany === undefined ? input.itemSets : [];
  const media = tooMany === undefined ? input.media : [];
  const itemById = new Map(items.map((i) => [i.id, i]));
  const setIds = new Set(itemSets.map((s) => s.id));
  const slugById = new Map(input.sites.map((s) => [s.id, s.slug]));
  const titleTerms = new Set([
    "dcterms:title",
    ...Object.keys(input.mapping.properties).filter(
      (term) => input.mapping.properties[term]?.to === "title",
    ),
  ]);
  const untold = new Set(
    [...items, ...itemSets, ...media].filter((r) => privateTitle(r, titleTerms)).map((r) => r.id),
  );
  const labelOf = (term: string): string => input.labels.get(term) ?? term;
  const hiddenItems = new Set(
    [...items, ...itemSets, ...media].filter((r) => !r.public || untold.has(r.id)).map((r) => r.id),
  );

  // Media first: which become files, which lines on their item.
  const mediaLines = new Map<number, { publicLines: string[]; privateLines: string[] }>();
  // What Omeka says of media that get no record of their own, for their item's
  // staff notes: a description or a creator would otherwise go with them (S-1815).
  const mediaWords = new Map<number, string[]>();
  const keepWords = (m: OmekaMedia, item: OmekaItem, shown: string | undefined): void => {
    const lines = mediaWords.get(item.id) ?? [];
    const of = `Media ${String(m.id)}`;
    const told = m.public && item.public && !untold.has(m.id) && !untold.has(item.id);
    const keep = (term: string, words: string, reason: OmekaNoteReason): void => {
      lines.push(`${of}, ${labelOf(term)}: ${words}`);
      tally.note(reason, term, item.id, told && reason === "no_field" ? words : undefined);
    };
    for (const [term, values] of Object.entries(m.values)) {
      for (const v of values) {
        // Its title is on its own line already.
        if (shown !== undefined && titleTerms.has(term) && oneLine(valueText(v)) === shown)
          continue;
        const open = v.public && !(v.kind === "resource" && hiddenItems.has(v.id));
        keep(term, valueText(v), open ? "no_field" : "private_value");
        for (const a of v.annotations ?? [])
          keep(term, `note on “${valueText(v)}”: ${labelOf(a.term)}: ${a.text}`, "annotation");
      }
    }
    for (const o of m.odd) keep(o.term, o.text, o.public ? "unreadable" : "private_value");
    if (m.altText !== undefined) lines.push(`${of}, alt text: ${m.altText}`);
    if (lines.length > 0) mediaWords.set(item.id, lines);
  };
  const assetMedia: { m: OmekaMedia; item: OmekaItem; order: number; file: OmekaFileEntry }[] = [];
  const lostFiles: { mediaId: number; itemOmekaId: number; name?: string; why?: string }[] = [];
  let lostFileCount = 0;
  const lost = (m: OmekaMedia, item: OmekaItem): void => {
    lostFileCount += 1;
    if (lostFiles.length >= MAX_OMEKA_REPORT_ENTRIES) return;
    const why = input.fileProblems?.get(m.id);
    // An address may hold a key: only an uploaded file's name is told.
    const own = m.source !== undefined && !/^https?:/iu.test(m.source) ? m.source : m.filename;
    const name = m.public && item.public ? own : undefined;
    lostFiles.push({
      mediaId: m.id,
      itemOmekaId: item.id,
      ...(name === undefined ? {} : { name: example(name) }),
      ...(why === undefined ? {} : { why }),
    });
  };
  let orphanMedia = 0;
  let mediaAsText = 0;
  for (const m of media) {
    const item = m.itemId === undefined ? undefined : itemById.get(m.itemId);
    if (item === undefined) {
      orphanMedia += 1;
      continue;
    }
    const position = item.mediaIds.indexOf(m.id);
    // The media Omeka shows the item by comes first, as staff see an item's files oldest first.
    const order =
      m.id === item.primaryMediaId ? -1 : position === -1 ? item.mediaIds.length + m.id : position;
    if (m.originalUrl !== undefined) {
      const file = input.files[String(m.id)];
      if (file === undefined) {
        lost(m, item);
        keepWords(m, item, undefined);
      } else {
        assetMedia.push({ m, item, order, file });
      }
      continue;
    }
    const label =
      (untold.has(m.id) ? undefined : m.title) ??
      (m.ingester === "html" ? "Text" : m.ingester === "youtube" ? "Video" : "Media");
    const line =
      m.html !== undefined
        ? `${label}: ${omekaHtmlText(m.html)}`
        : m.source !== undefined && /^https?:\/\//iu.test(m.source)
          ? `${label}: ${m.source}`
          : undefined;
    if (line === undefined || line.length > MAX_LONG_TEXT_LENGTH) {
      lost(m, item);
      keepWords(m, item, undefined);
      continue;
    }
    mediaAsText += 1;
    keepWords(m, item, oneLine(label));
    const lines = mediaLines.get(item.id) ?? { publicLines: [], privateLines: [] };
    (m.public ? lines.publicLines : lines.privateLines).push(line);
    mediaLines.set(item.id, lines);
  }

  const known: Known = {
    kinds: new Map<number, RecordKind>([
      ...items.map((i) => [i.id, "object"] as const),
      ...itemSets.map((s) => [s.id, "archival_unit"] as const),
      ...assetMedia.map((a) => [a.m.id, "digital_asset"] as const),
    ]),
    hidden: new Set([
      ...[...items, ...itemSets, ...media].filter((r) => !r.public).map((r) => r.id),
      ...media
        .filter((m) => m.itemId !== undefined && itemById.get(m.itemId)?.public !== true)
        .map((m) => m.id),
      ...untold,
    ]),
  };
  let published = 0;
  let drafts = 0;
  const decide = (
    omekaId: number,
    title: string,
    omekaPublic: boolean,
    hasRights: boolean,
  ): boolean => {
    const reason: OmekaCannotPublish | undefined = !hasRights
      ? "no_rights"
      : untold.has(omekaId)
        ? "private_title"
        : undefined;
    const publish = omekaPublic && reason === undefined;
    if (omekaPublic && reason !== undefined) {
      tally.cannotPublishCount += 1;
      if (tally.cannotPublish.length < MAX_OMEKA_REPORT_ENTRIES)
        tally.cannotPublish.push({ omekaId, title: example(title), reason });
    }
    if (publish) published += 1;
    else drafts += 1;
    return publish;
  };
  const titled = (built: Built, resource: OmekaResourceShape, what: string): string => {
    if (built.title !== undefined) return built.title;
    // Omeka's own display title, unless it is one it keeps private.
    const shown =
      resource.title === undefined || untold.has(resource.id) ? "" : oneLine(resource.title);
    if (shown !== "") return cut(shown, MAX_TITLE);
    tally.untitled += 1;
    return `Untitled (Omeka ${what} ${String(resource.id)})`;
  };

  const collections: OmekaCollectionPlan[] = itemSets.map((s) => {
    const built = build(s, "item set", input, template, known, tally);
    const title = titled(built, s, "item set");
    countMissing(built.fields, template, tally);
    return Object.freeze({
      omekaId: s.id,
      title,
      fields: Object.freeze(built.fields),
      omekaPublic: s.public,
      publish: decide(s.id, title, s.public, built.hasRights),
      links: Object.freeze(built.links),
    });
  });

  const extraItemSets: { omekaId: number; itemSetIds: number[] }[] = [];
  let extraItemSetCount = 0;
  let unknownItemSets = 0;
  const rightsOfItem = new Map<number, JsonValue>();
  const itemPlans: OmekaItemPlan[] = items.map((item) => {
    const lines = mediaLines.get(item.id);
    const extraLines = [
      ...(lines?.privateLines ?? []).map((l) => `Private media: ${l}`),
      ...(mediaWords.get(item.id) ?? []),
    ];
    // Private items keep their media lines private too.
    const publicLines = lines?.publicLines ?? [];
    const extraFieldValues = new Map<string, readonly JsonValue[]>(
      publicLines.length > 0 ? [[input.mapping.mediaField, publicLines]] : [],
    );
    const built = build(item, "item", input, template, known, tally, extraLines, extraFieldValues);
    const sets = item.itemSetIds.filter((id) => setIds.has(id));
    if (sets.length < item.itemSetIds.length) unknownItemSets += 1;
    if (sets.length > 1) {
      extraItemSetCount += 1;
      if (extraItemSets.length < MAX_OMEKA_REPORT_ENTRIES) {
        extraItemSets.push({ omekaId: item.id, itemSetIds: sets.slice(1) });
      }
    }
    const title = titled(built, item, "item");
    countMissing(built.fields, template, tally);
    if (built.fields.rights !== undefined) rightsOfItem.set(item.id, built.fields.rights);
    const collection = sets[0];
    return Object.freeze({
      omekaId: item.id,
      title,
      fields: Object.freeze(built.fields),
      omekaPublic: item.public,
      publish: decide(item.id, title, item.public, built.hasRights),
      links: Object.freeze(built.links),
      ...(collection === undefined ? {} : { collectionOmekaId: collection }),
      siteSlugs: Object.freeze(
        item.siteIds.flatMap((id) => {
          const slug = slugById.get(id);
          return slug === undefined ? [] : [slug];
        }),
      ),
    });
  });

  const assets: OmekaAssetPlan[] = assetMedia
    .sort((a, b) => a.item.id - b.item.id || a.order - b.order)
    .map(({ m, item, order, file }) => {
      const inherited = rightsOfItem.get(item.id);
      const alt =
        m.altText === undefined
          ? undefined
          : new Map<string, readonly JsonValue[]>([["description", [m.altText]]]);
      let built = build(m, "media", input, template, known, tally, [], alt);
      if (built.fields.rights === undefined && inherited !== undefined) {
        built = { ...built, fields: { ...built.fields, rights: inherited }, hasRights: true };
      }
      const name =
        (m.source !== undefined && !/^https?:\/\//iu.test(m.source) ? m.source : undefined) ??
        m.filename ??
        `omeka-media-${String(m.id)}`;
      const omekaPublic = m.public && item.public;
      const title = built.title ?? cut(oneLine(name) || `Omeka media ${String(m.id)}`, MAX_TITLE);
      countMissing(built.fields, template, tally);
      return Object.freeze({
        omekaId: m.id,
        title,
        fields: Object.freeze(built.fields),
        omekaPublic,
        publish: decide(m.id, title, omekaPublic, built.hasRights),
        links: Object.freeze(built.links),
        itemOmekaId: item.id,
        order,
        file: Object.freeze({
          path: `files/${String(m.id)}`,
          sha256: file.sha256,
          bytes: file.bytes,
          mediaType: m.mediaType ?? "application/octet-stream",
          name,
          ...(m.filename === undefined ? {} : { omekaFilename: m.filename }),
        }),
      });
    });
  // Each asset's order among its item's files, from 0.
  const nextOrder = new Map<number, number>();
  const ordered = assets.map((a) => {
    const n = nextOrder.get(a.itemOmekaId) ?? 0;
    nextOrder.set(a.itemOmekaId, n + 1);
    return a.order === n ? a : Object.freeze({ ...a, order: n });
  });

  // The public pages list an item's files by title (S-878).
  const titlesOf = new Map<number, string[]>();
  for (const a of ordered) {
    titlesOf.set(a.itemOmekaId, [...(titlesOf.get(a.itemOmekaId) ?? []), a.title]);
  }
  const reorderedFiles = [...titlesOf.values()].filter((titles) =>
    titles.some((title, i) => i > 0 && title < (titles[i - 1] ?? "")),
  ).length;

  const notes = [...tally.notes.entries()]
    .map(([key, { values, examples }]) => {
      const [reason, term] = key.split("\u0000") as [OmekaNoteReason, string];
      return Object.freeze({
        reason,
        term,
        label: labelOf(term),
        values,
        examples: Object.freeze(examples),
      });
    })
    .sort((a, b) => (a.term < b.term ? -1 : a.term > b.term ? 1 : a.reason < b.reason ? -1 : 1));
  const all = [...items, ...itemSets, ...media];
  const unreadableValues = all.reduce((n, r) => n + r.skipped - r.odd.length, 0);
  const hiddenOf = (list: readonly OmekaResourceShape[]): number =>
    list.filter((x) => !x.public).length;
  const { maxFileBytes } = input;
  const report: OmekaImportReport = Object.freeze({
    counts: Object.freeze({
      items: itemPlans.length,
      itemSets: collections.length,
      media: media.length,
      assets: ordered.length,
      mediaAsText,
      published,
      drafts,
      links: tally.links,
    }),
    privateInOmeka: Object.freeze({
      items: hiddenOf(items),
      itemSets: hiddenOf(itemSets),
      media: hiddenOf(media),
    }),
    templateLacksKinds: Object.freeze(
      IMPORTED_KINDS.filter((kind) => !template.appliesTo.includes(kind)),
    ),
    missingRequired: Object.freeze(
      mostFirst(tally.missingRequired).map(([field, records]) =>
        Object.freeze({
          field,
          label: template.fields.find((f) => f.key === field)?.label ?? field,
          records,
        }),
      ),
    ),
    unmappedProperties: Object.freeze(
      [...tally.unmapped.entries()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([term, values]) => Object.freeze({ term, label: labelOf(term), values })),
    ),
    notes: Object.freeze(notes.slice(0, MAX_OMEKA_REPORT_ENTRIES)),
    datesRead: Object.freeze({
      values: tally.datesRead,
      examples: Object.freeze(tally.dateExamples),
    }),
    cannotPublish: Object.freeze(tally.cannotPublish),
    cannotPublishCount: tally.cannotPublishCount,
    unsupportedRights: Object.freeze(tally.unsupportedRights),
    rightsNotes: tally.rightsNotes,
    rightsTexts: Object.freeze(
      mostFirst(tally.rightsTexts).map(([text, values]) => Object.freeze({ text, values })),
    ),
    extraItemSets: Object.freeze(extraItemSets),
    extraItemSetCount,
    unknownItemSets,
    lostFiles: Object.freeze(lostFiles),
    lostFileCount,
    tooLargeFiles: Object.freeze(
      maxFileBytes === undefined
        ? []
        : ordered
            .filter((a) => a.file.bytes > maxFileBytes)
            .slice(0, MAX_OMEKA_REPORT_ENTRIES)
            .map((a) => Object.freeze({ mediaId: a.omekaId, bytes: a.file.bytes })),
    ),
    reorderedFiles,
    orphanMedia,
    untitled: tally.untitled,
    linksAsText: tally.linksAsText,
    classes: Object.freeze(
      mostFirst(tally.classes).map(([label, resources]) => Object.freeze({ label, resources })),
    ),
    ownThumbnails: [...items, ...itemSets].filter((x) => x.ownThumbnail).length,
    languages: Object.freeze(
      mostFirst(tally.languages).map(([language, values]) => Object.freeze({ language, values })),
    ),
    notesCut: tally.notesCut,
    unreadableValues,
    ...(tooMany === undefined ? {} : { tooMany }),
  });
  return Object.freeze({
    template,
    collections: Object.freeze(collections),
    items: Object.freeze(itemPlans),
    assets: Object.freeze(ordered),
    report,
  });
}
