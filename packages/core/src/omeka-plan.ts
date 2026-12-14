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
 *   reported, and the rest goes on.
 *
 * Every record carries the Omeka resource ID as a current identifier of type
 * `omeka_id` (the import finds it again by that on a re-run), and its staff
 * notes start with where it came from and when Omeka says it was made and
 * last changed (its history there).
 *
 * Values go where the mapping says (`omeka-mapping.ts`), and **nothing is
 * dropped**: a private value, an unmapped property, a value its field can't
 * take (a date that isn't EDTF, a second value for a single field) goes to
 * the staff notes as `Label: value`, and the report counts it.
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
import {
  omekaRightsStatement,
  templateWithOmekaFields,
  type OmekaMapping,
  type OmekaPropertyTarget,
} from "./omeka-mapping.js";
import type {
  OmekaItem,
  OmekaItemSet,
  OmekaMedia,
  OmekaResourceShape,
  OmekaSite,
  OmekaValue,
} from "./omeka-resources.js";
import type { JsonValue } from "./plain-data.js";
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
  "private_value" | "unmapped" | "does_not_fit" | "extra_value" | "extra_title" | "no_field";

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
  /** Properties with values but no target: every value went to the staff notes. */
  readonly unmappedProperties: readonly { readonly term: string; readonly values: number }[];
  /** Values sent to the staff notes, by why and property. */
  readonly notes: readonly {
    readonly reason: OmekaNoteReason;
    readonly term: string;
    readonly values: number;
  }[];
  /** Public in Omeka but planned as drafts, and why. */
  readonly cannotPublish: readonly { readonly omekaId: number; readonly reason: "no_rights" }[];
  readonly cannotPublishCount: number;
  /** Rights addresses Oculus doesn't take (CC 1.0–3.0, others), kept as notes. */
  readonly unsupportedRights: readonly { readonly omekaId: number; readonly uri: string }[];
  /** Rights texts kept as a note (Q-29 A). */
  readonly rightsNotes: number;
  /** Items in more than one item set: filed in the first. */
  readonly extraItemSets: readonly {
    readonly omekaId: number;
    readonly itemSetIds: readonly number[];
  }[];
  /** Media whose original the snapshot doesn't hold. */
  readonly lostFiles: readonly { readonly mediaId: number; readonly itemOmekaId: number }[];
  readonly lostFileCount: number;
  /** Media whose item isn't in the snapshot: not imported. */
  readonly orphanMedia: number;
  /** Items and item sets with no title: given "Untitled (Omeka …)". */
  readonly untitled: number;
  /** Values Omeka gave that couldn't be read at all. */
  readonly unreadableValues: number;
  /** Past the import's limits: refused. */
  readonly tooMany?: "items" | "item_sets" | "media";
}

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
}

class Tally {
  readonly notes = new Map<string, number>();
  readonly unmapped = new Map<string, number>();
  readonly cannotPublish: { omekaId: number; reason: "no_rights" }[] = [];
  cannotPublishCount = 0;
  readonly unsupportedRights: { omekaId: number; uri: string }[] = [];
  rightsNotes = 0;
  untitled = 0;
  links = 0;

  note(reason: OmekaNoteReason, term: string): void {
    const key = `${reason}\u0000${term}`;
    this.notes.set(key, (this.notes.get(key) ?? 0) + 1);
    if (reason === "unmapped") this.unmapped.set(term, (this.unmapped.get(term) ?? 0) + 1);
  }
}

/** A value as one line of text. */
function valueText(v: OmekaValue): string {
  if (v.kind === "literal") return v.text;
  if (v.kind === "uri") return v.label === undefined ? v.uri : `${v.label} (${v.uri})`;
  return v.title ?? `Omeka resource ${String(v.id)}`;
}

/** HTML's words only: tags, scripts and styles taken out, entities for `&<>"'` read. */
export function omekaHtmlText(html: string): string {
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/giu, " ")
    .replace(/<!--[\s\S]*?-->/gu, " ")
    .replace(/<[^>]*>/gu, " ")
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">")
    .replace(/&quot;/gu, '"')
    .replace(/&#39;|&apos;/gu, "'")
    .replace(/&nbsp;/gu, " ")
    .replace(/&amp;/gu, "&")
    .replace(/\s+/gu, " ")
    .trim();
}

/** A planned value as one line: text as it is, a link or rights value as its address. */
function shownValue(value: JsonValue): string {
  if (typeof value === "string") return value;
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const o = value as Readonly<Record<string, JsonValue>>;
    const address = o.uri ?? o.url;
    if (typeof address === "string") return address;
  }
  return JSON.stringify(value);
}

interface Built {
  readonly title: string | undefined;
  readonly fields: Record<string, JsonValue>;
  readonly links: OmekaPlannedLink[];
  readonly hasRights: boolean;
}

/**
 * One resource's values into a record's title, fields, links and staff
 * notes, by the mapping. `known` holds the Omeka IDs that will be records.
 */
function build(
  resource: OmekaResourceShape,
  what: string,
  input: OmekaPlanInput,
  template: FieldTemplate,
  known: ReadonlySet<number>,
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
  const toNotes = (term: string, v: OmekaValue | string, reason: OmekaNoteReason): void => {
    notes.push(`${labelOf(term)}: ${typeof v === "string" ? v : valueText(v)}`);
    tally.note(reason, term);
  };
  const add = (field: string, term: string, value: JsonValue): void => {
    const list = collected.get(field) ?? [];
    list.push({ term, value });
    collected.set(field, list);
  };
  const rightsNote = (term: string, text: string): void => {
    add(mapping.rights.noteField, term, text);
    tally.rightsNotes += 1;
  };
  for (const [term, values] of Object.entries(resource.values)) {
    const target: OmekaPropertyTarget | undefined = Object.hasOwn(mapping.properties, term)
      ? mapping.properties[term]
      : undefined;
    for (const v of values) {
      if (!v.public) {
        toNotes(term, v, "private_value");
        continue;
      }
      if (target === undefined) {
        toNotes(term, v, "unmapped");
        continue;
      }
      if (target.to === "title") {
        if (title === undefined && v.kind === "literal" && !/[\r\n]/u.test(v.text)) title = v.text;
        else if (title === undefined && v.kind !== "literal") title = valueText(v);
        else toNotes(term, v, "extra_title");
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
      if (v.kind === "resource" && target.resourceField !== undefined && known.has(v.id)) {
        links.push({ field: target.resourceField, omekaId: v.id });
        tally.links += 1;
      } else if (v.kind === "uri" && target.uriField !== undefined) {
        add(
          target.uriField,
          term,
          v.label === undefined ? { url: v.uri } : { url: v.uri, label: v.label },
        );
      } else if (target.field !== undefined) {
        add(target.field, term, valueText(v));
      } else {
        toNotes(term, v, "no_field");
      }
    }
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
      for (const e of entries) toNotes(e.term, shownValue(e.value), "no_field");
      continue;
    }
    const kept: JsonValue[] = [];
    for (const e of entries) {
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
  if (text.length > MAX_LONG_TEXT_LENGTH) text = `${text.slice(0, MAX_LONG_TEXT_LENGTH - 2)}…`;
  if (notesDef !== undefined) fields[mapping.staffNotesField] = notesDef.repeatable ? [text] : text;
  return { title, fields, links, hasRights: fields.rights !== undefined };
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

  // Media first: which become files, which lines on their item.
  const mediaLines = new Map<number, { publicLines: string[]; privateLines: string[] }>();
  const assetMedia: { m: OmekaMedia; item: OmekaItem; order: number; file: OmekaFileEntry }[] = [];
  const lostFiles: { mediaId: number; itemOmekaId: number }[] = [];
  let lostFileCount = 0;
  let orphanMedia = 0;
  let mediaAsText = 0;
  for (const m of media) {
    const item = m.itemId === undefined ? undefined : itemById.get(m.itemId);
    if (item === undefined) {
      orphanMedia += 1;
      continue;
    }
    const position = item.mediaIds.indexOf(m.id);
    const order = position === -1 ? item.mediaIds.length + m.id : position;
    if (m.originalUrl !== undefined) {
      const file = input.files[String(m.id)];
      if (file === undefined) {
        lostFileCount += 1;
        if (lostFiles.length < MAX_OMEKA_REPORT_ENTRIES)
          lostFiles.push({ mediaId: m.id, itemOmekaId: item.id });
      } else {
        assetMedia.push({ m, item, order, file });
      }
      continue;
    }
    const label =
      m.title ?? (m.ingester === "html" ? "Text" : m.ingester === "youtube" ? "Video" : "Media");
    const line =
      m.html !== undefined
        ? `${label}: ${omekaHtmlText(m.html)}`
        : m.source !== undefined && /^https?:\/\//iu.test(m.source)
          ? `${label}: ${m.source}`
          : undefined;
    if (line === undefined || line.length > MAX_LONG_TEXT_LENGTH) {
      lostFileCount += 1;
      if (lostFiles.length < MAX_OMEKA_REPORT_ENTRIES)
        lostFiles.push({ mediaId: m.id, itemOmekaId: item.id });
      continue;
    }
    mediaAsText += 1;
    const lines = mediaLines.get(item.id) ?? { publicLines: [], privateLines: [] };
    (m.public ? lines.publicLines : lines.privateLines).push(line);
    mediaLines.set(item.id, lines);
  }

  const known = new Set<number>([
    ...items.map((i) => i.id),
    ...setIds,
    ...assetMedia.map((a) => a.m.id),
  ]);
  let published = 0;
  let drafts = 0;
  const decide = (omekaId: number, omekaPublic: boolean, hasRights: boolean): boolean => {
    const publish = omekaPublic && hasRights;
    if (omekaPublic && !hasRights) {
      tally.cannotPublishCount += 1;
      if (tally.cannotPublish.length < MAX_OMEKA_REPORT_ENTRIES)
        tally.cannotPublish.push({ omekaId, reason: "no_rights" });
    }
    if (publish) published += 1;
    else drafts += 1;
    return publish;
  };
  const titled = (built: Built, resource: OmekaResourceShape, what: string): string => {
    if (built.title !== undefined) return built.title.slice(0, 1000);
    if (resource.title !== undefined && !/[\r\n]/u.test(resource.title)) return resource.title;
    tally.untitled += 1;
    return `Untitled (Omeka ${what} ${String(resource.id)})`;
  };

  const collections: OmekaCollectionPlan[] = itemSets.map((s) => {
    const built = build(s, "item set", input, template, known, tally);
    return Object.freeze({
      omekaId: s.id,
      title: titled(built, s, "item set"),
      fields: Object.freeze(built.fields),
      omekaPublic: s.public,
      publish: decide(s.id, s.public, built.hasRights),
      links: Object.freeze(built.links),
    });
  });

  const extraItemSets: { omekaId: number; itemSetIds: number[] }[] = [];
  const rightsOfItem = new Map<number, JsonValue>();
  const itemPlans: OmekaItemPlan[] = items.map((item) => {
    const lines = mediaLines.get(item.id);
    const extraLines = (lines?.privateLines ?? []).map((l) => `Private media: ${l}`);
    // Private items keep their media lines private too.
    const publicLines = lines?.publicLines ?? [];
    const extraFieldValues = new Map<string, readonly JsonValue[]>(
      publicLines.length > 0 ? [[input.mapping.mediaField, publicLines]] : [],
    );
    const built = build(item, "item", input, template, known, tally, extraLines, extraFieldValues);
    const sets = item.itemSetIds.filter((id) => setIds.has(id));
    if (sets.length > 1 && extraItemSets.length < MAX_OMEKA_REPORT_ENTRIES) {
      extraItemSets.push({ omekaId: item.id, itemSetIds: sets.slice(1) });
    }
    if (built.fields.rights !== undefined) rightsOfItem.set(item.id, built.fields.rights);
    const collection = sets[0];
    return Object.freeze({
      omekaId: item.id,
      title: titled(built, item, "item"),
      fields: Object.freeze(built.fields),
      omekaPublic: item.public,
      publish: decide(item.id, item.public, built.hasRights),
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
      return Object.freeze({
        omekaId: m.id,
        title: built.title ?? (name.slice(0, 1000) || `Omeka media ${String(m.id)}`),
        fields: Object.freeze(built.fields),
        omekaPublic,
        publish: decide(m.id, omekaPublic, built.hasRights),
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

  const notes = [...tally.notes.entries()]
    .map(([key, values]) => {
      const [reason, term] = key.split("\u0000") as [OmekaNoteReason, string];
      return Object.freeze({ reason, term, values });
    })
    .sort((a, b) => (a.term < b.term ? -1 : a.term > b.term ? 1 : a.reason < b.reason ? -1 : 1));
  const unreadableValues = [...items, ...itemSets, ...media].reduce((n, r) => n + r.skipped, 0);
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
    unmappedProperties: Object.freeze(
      [...tally.unmapped.entries()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([term, values]) => Object.freeze({ term, values })),
    ),
    notes: Object.freeze(notes.slice(0, MAX_OMEKA_REPORT_ENTRIES)),
    cannotPublish: Object.freeze(tally.cannotPublish),
    cannotPublishCount: tally.cannotPublishCount,
    unsupportedRights: Object.freeze(tally.unsupportedRights),
    rightsNotes: tally.rightsNotes,
    extraItemSets: Object.freeze(extraItemSets),
    lostFiles: Object.freeze(lostFiles),
    lostFileCount,
    orphanMedia,
    untitled: tally.untitled,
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
