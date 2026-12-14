/**
 * Omeka S resources as the import reads them (T-092 to T-095, D-526): each
 * API resource (JSON-LD, as kept in a snapshot) parsed into a small frozen
 * shape holding only what the import uses, so a whole archive fits in
 * memory (about 2 KB an item).
 *
 * A value (`dcterms:title: [{ type, "@value" … }]`) is one of three things:
 * - `literal`: text, with its language if it has one;
 * - `uri`: an address (`@id`) and its label (`o:label`), as Omeka's `uri`
 *   type and modules' types like Value Suggest's give them;
 * - `resource`: a link to another Omeka resource (`value_resource_id`).
 * Each keeps `is_public` (a private value never goes to a public field).
 *
 * Parsing never throws: a resource without a positive `o:id` is
 * `undefined`; a value that is none of the three, or past the limits, is
 * counted in `skipped` so the report can say so.
 */
import { isPlainObject } from "./issues.js";

/** The most properties one resource keeps, and values one property keeps. */
export const MAX_OMEKA_PROPERTIES = 200;
export const MAX_OMEKA_VALUES = 500;
/** The longest text one value keeps. */
export const MAX_OMEKA_TEXT = 100_000;

export type OmekaValue =
  | {
      readonly kind: "literal";
      readonly text: string;
      readonly language?: string;
      readonly public: boolean;
    }
  | {
      readonly kind: "uri";
      readonly uri: string;
      readonly label?: string;
      readonly public: boolean;
    }
  | {
      readonly kind: "resource";
      readonly id: number;
      readonly title?: string;
      readonly public: boolean;
    };

/** What every item, item set and media has. */
export interface OmekaResourceShape {
  readonly id: number;
  readonly public: boolean;
  /** `o:created` / `o:modified`, as ISO 8601 text, if given. */
  readonly created?: string;
  readonly modified?: string;
  /** Omeka's display title (`o:title`), if any. */
  readonly title?: string;
  readonly templateId?: number;
  /** The property terms in the order Omeka gave them, each with its values. */
  readonly values: Readonly<Record<string, readonly OmekaValue[]>>;
  /** Values that couldn't be read (an unknown shape or past the limits). */
  readonly skipped: number;
}

export interface OmekaItem extends OmekaResourceShape {
  readonly itemSetIds: readonly number[];
  /** In Omeka's order: the order the media are shown in. */
  readonly mediaIds: readonly number[];
  readonly siteIds: readonly number[];
}

export type OmekaItemSet = OmekaResourceShape;

export interface OmekaMedia extends OmekaResourceShape {
  readonly itemId?: number;
  /** `upload`, `url`, `youtube`, `oembed`, `html`, `iiif` … */
  readonly ingester: string;
  readonly renderer?: string;
  /** What it came from: an address (url, youtube, oembed) or the uploaded file's name. */
  readonly source?: string;
  readonly originalUrl?: string;
  readonly sha256?: string;
  readonly mediaType?: string;
  /** The stored file's name in Omeka (`/files/original/<filename>`). */
  readonly filename?: string;
  readonly language?: string;
  readonly altText?: string;
  /** HTML media only: the HTML, as text (it is never run). */
  readonly html?: string;
}

export interface OmekaProperty {
  readonly id: number;
  /** `dcterms:title` */
  readonly term: string;
  readonly label: string;
}

export interface OmekaSite {
  readonly id: number;
  readonly slug: string;
}

const TERM = /^[A-Za-z][A-Za-z0-9_-]{0,63}:[A-Za-z_][A-Za-z0-9_.-]{0,127}$/u;
const SHA256 = /^[0-9a-f]{64}$/u;

function own(o: Record<string, unknown>, key: string): unknown {
  const d = Object.getOwnPropertyDescriptor(o, key);
  return d !== undefined && "value" in d ? (d.value as unknown) : undefined;
}

function positiveId(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function text(value: unknown, max = MAX_OMEKA_TEXT): string | undefined {
  if (typeof value !== "string") return undefined;
  const t = value.trim();
  return t.length === 0 || t.length > max ? undefined : t;
}

/** `{ "o:id": 3 }` or a list of them, as Omeka writes references. */
function refId(value: unknown): number | undefined {
  return isPlainObject(value) ? positiveId(own(value, "o:id")) : undefined;
}

function refIds(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const out: number[] = [];
  for (const v of value.slice(0, 10_000) as unknown[]) {
    const id = refId(v);
    if (id !== undefined && !out.includes(id)) out.push(id);
  }
  return out;
}

/** `o:created`: `{ "@value": "2020-01-02T03:04:05+00:00" }` or plain text. */
function dateTime(value: unknown): string | undefined {
  const raw = isPlainObject(value) ? own(value, "@value") : value;
  const t = text(raw, 64);
  if (t === undefined) return undefined;
  const ms = Date.parse(t);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

function oneValue(raw: unknown): OmekaValue | undefined {
  if (!isPlainObject(raw)) return undefined;
  const isPublic = own(raw, "is_public") !== false;
  const resourceId = positiveId(own(raw, "value_resource_id"));
  if (resourceId !== undefined) {
    const title = text(own(raw, "display_title"), 1000);
    return Object.freeze({
      kind: "resource" as const,
      id: resourceId,
      ...(title === undefined ? {} : { title }),
      public: isPublic,
    });
  }
  const id = text(own(raw, "@id"), 2000);
  if (id !== undefined && /^https?:\/\//iu.test(id)) {
    const label = text(own(raw, "o:label"), 1000);
    return Object.freeze({
      kind: "uri" as const,
      uri: id,
      ...(label === undefined ? {} : { label }),
      public: isPublic,
    });
  }
  const literal = text(own(raw, "@value"));
  if (literal !== undefined) {
    const language = text(own(raw, "@language"), 35);
    return Object.freeze({
      kind: "literal" as const,
      text: literal,
      ...(language === undefined ? {} : { language }),
      public: isPublic,
    });
  }
  return undefined;
}

function shapeOf(raw: Record<string, unknown>, id: number): OmekaResourceShape {
  const values: Record<string, readonly OmekaValue[]> = {};
  let skipped = 0;
  let properties = 0;
  for (const key of Object.keys(raw)) {
    if (key.startsWith("o:") || key.startsWith("@") || !TERM.test(key)) continue;
    const list = own(raw, key);
    if (!Array.isArray(list)) continue;
    if (properties >= MAX_OMEKA_PROPERTIES) {
      skipped += list.length;
      continue;
    }
    const parsed: OmekaValue[] = [];
    for (const v of list as unknown[]) {
      const value = parsed.length < MAX_OMEKA_VALUES ? oneValue(v) : undefined;
      if (value === undefined) skipped += 1;
      else parsed.push(value);
    }
    if (parsed.length > 0) {
      values[key] = Object.freeze(parsed);
      properties += 1;
    }
  }
  const created = dateTime(own(raw, "o:created"));
  const modified = dateTime(own(raw, "o:modified"));
  const title = text(own(raw, "o:title"), 1000);
  const templateId = refId(own(raw, "o:resource_template"));
  return {
    id,
    public: own(raw, "o:is_public") !== false,
    ...(created === undefined ? {} : { created }),
    ...(modified === undefined ? {} : { modified }),
    ...(title === undefined ? {} : { title }),
    ...(templateId === undefined ? {} : { templateId }),
    values: Object.freeze(values),
    skipped,
  };
}

export function parseOmekaItem(raw: unknown): OmekaItem | undefined {
  if (!isPlainObject(raw)) return undefined;
  const id = positiveId(own(raw, "o:id"));
  if (id === undefined) return undefined;
  return Object.freeze({
    ...shapeOf(raw, id),
    itemSetIds: Object.freeze(refIds(own(raw, "o:item_set"))),
    mediaIds: Object.freeze(refIds(own(raw, "o:media"))),
    siteIds: Object.freeze(refIds(own(raw, "o:site"))),
  });
}

export function parseOmekaItemSet(raw: unknown): OmekaItemSet | undefined {
  if (!isPlainObject(raw)) return undefined;
  const id = positiveId(own(raw, "o:id"));
  return id === undefined ? undefined : Object.freeze(shapeOf(raw, id));
}

export function parseOmekaMedia(raw: unknown): OmekaMedia | undefined {
  if (!isPlainObject(raw)) return undefined;
  const id = positiveId(own(raw, "o:id"));
  if (id === undefined) return undefined;
  const itemId = refId(own(raw, "o:item"));
  const ingester = text(own(raw, "o:ingester"), 64) ?? "unknown";
  const renderer = text(own(raw, "o:renderer"), 64);
  const source = text(own(raw, "o:source"), 2000);
  const originalUrl = text(own(raw, "o:original_url"), 2000);
  const sha = text(own(raw, "o:sha256"), 64)?.toLowerCase();
  const mediaType = text(own(raw, "o:media_type"), 255);
  const filename = text(own(raw, "o:filename"), 255);
  const language = text(own(raw, "o:lang"), 35);
  const altText = text(own(raw, "o:alt_text"), 2000);
  const data = own(raw, "data");
  const html = isPlainObject(data) ? text(own(data, "html")) : undefined;
  return Object.freeze({
    ...shapeOf(raw, id),
    ...(itemId === undefined ? {} : { itemId }),
    ingester,
    ...(renderer === undefined ? {} : { renderer }),
    ...(source === undefined ? {} : { source }),
    ...(originalUrl === undefined ? {} : { originalUrl }),
    ...(sha !== undefined && SHA256.test(sha) ? { sha256: sha } : {}),
    ...(mediaType === undefined ? {} : { mediaType }),
    ...(filename === undefined ? {} : { filename }),
    ...(language === undefined ? {} : { language }),
    ...(altText === undefined ? {} : { altText }),
    ...(html === undefined ? {} : { html }),
  });
}

export function parseOmekaProperty(raw: unknown): OmekaProperty | undefined {
  if (!isPlainObject(raw)) return undefined;
  const id = positiveId(own(raw, "o:id"));
  const term = text(own(raw, "o:term"), 200);
  if (id === undefined || term === undefined || !TERM.test(term)) return undefined;
  const label = text(own(raw, "o:label"), 200) ?? term;
  return Object.freeze({ id, term, label });
}

export function parseOmekaSite(raw: unknown): OmekaSite | undefined {
  if (!isPlainObject(raw)) return undefined;
  const id = positiveId(own(raw, "o:id"));
  const slug = text(own(raw, "o:slug"), 190);
  if (id === undefined || slug === undefined || !/^[A-Za-z0-9_-]+$/u.test(slug)) return undefined;
  return Object.freeze({ id, slug });
}

/** True when `term` looks like an Omeka property term (`prefix:local`). */
export function isOmekaTerm(term: unknown): term is string {
  return typeof term === "string" && TERM.test(term);
}
