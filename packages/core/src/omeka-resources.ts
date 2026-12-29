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
 * Omeka's modules write values of other kinds, read as follows (T-100): a
 * number or true/false as its words, HTML as its words only, an address that
 * isn't a web address (`urn:isbn:…`) as text. A value with notes of its own
 * (Omeka S 4's `@annotation`) keeps them.
 *
 * Parsing never throws: a resource without a positive `o:id` is
 * `undefined`; a value that is none of the three, or past the limits, is
 * counted in `skipped`, and kept in `odd` as far as it can be written out,
 * so that nothing goes missing unsaid. Characters no record can hold
 * (control characters, broken ones) are taken out of every text.
 */
import { isPlainObject, withoutBadText } from "./issues.js";

/** The most properties one resource keeps, and values one property keeps. */
export const MAX_OMEKA_PROPERTIES = 200;
export const MAX_OMEKA_VALUES = 500;
/** The longest text one value keeps. */
export const MAX_OMEKA_TEXT = 100_000;

/** The longest an unreadable value is written out. */
export const MAX_OMEKA_ODD_TEXT = 2000;

/** A note Omeka keeps on one value: the property it is under and its words. */
export interface OmekaAnnotation {
  readonly term: string;
  readonly text: string;
}

interface OmekaValueShape {
  readonly public: boolean;
  /** Notes on this value (Omeka S 4), if any. */
  readonly annotations?: readonly OmekaAnnotation[];
}

export type OmekaValue =
  | (OmekaValueShape & {
      readonly kind: "literal";
      readonly text: string;
      readonly language?: string;
    })
  | (OmekaValueShape & {
      readonly kind: "uri";
      readonly uri: string;
      readonly label?: string;
    })
  | (OmekaValueShape & {
      readonly kind: "resource";
      readonly id: number;
      readonly title?: string;
    });

/** A value that couldn't be read, written out as well as it can be. */
export interface OmekaOddValue {
  readonly term: string;
  readonly text: string;
  readonly public: boolean;
}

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
  /** Its resource class ("Still Image"), by ID. */
  readonly classId?: number;
  /** It has a thumbnail picture of its own (`o:thumbnail`), which isn't a media. */
  readonly ownThumbnail: boolean;
  /** The property terms in the order Omeka gave them, each with its values. */
  readonly values: Readonly<Record<string, readonly OmekaValue[]>>;
  /** Values that couldn't be read (an unknown shape or past the limits). */
  readonly skipped: number;
  /** Those of them that could be written out. */
  readonly odd: readonly OmekaOddValue[];
}

export interface OmekaItem extends OmekaResourceShape {
  readonly itemSetIds: readonly number[];
  /** In Omeka's order: the order the media are shown in. */
  readonly mediaIds: readonly number[];
  /** The media Omeka shows the item by, when one was chosen. */
  readonly primaryMediaId?: number;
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

/** A resource class, such as Dublin Core's "Still Image". */
export interface OmekaClass {
  readonly id: number;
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
  // A word processor's soft line break is a line break; other control characters go.
  // eslint-disable-next-line no-control-regex
  const t = withoutBadText(value.replace(/[\u000b\u000c]/gu, "\n")).trim();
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

/** HTML's names for the characters 160 to 255, in order. */
const LATIN_NAMES =
  "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml";

const NAMED_CHARACTERS: Readonly<Record<string, string>> = Object.freeze({
  ...Object.fromEntries(LATIN_NAMES.split(" ").map((n, i) => [n, String.fromCodePoint(160 + i)])),
  shy: "",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  lsquo: "\u2018",
  rsquo: "\u2019",
  ldquo: "\u201c",
  rdquo: "\u201d",
  ndash: "\u2013",
  mdash: "\u2014",
  hellip: "\u2026",
  bull: "\u2022",
  amp: "&",
});

/** Tags inside a sentence, which leave no space ("<b>horses</b>."); the others do. */
const INLINE_TAG = /^<\/?(?:a|abbr|b|em|i|s|small|span|strong|sub|sup|u)(?:\s[^>]*)?>$/iu;

/**
 * HTML without its tags, comments, scripts and styles, in one pass: a page of
 * `<` or of comments never closed costs no more than any other (S-1829).
 */
function withoutTags(html: string): string {
  // Where each closing is searched from; past the last one, never again.
  const ends = { script: /<\/script\s*>/giu, style: /<\/style\s*>/giu, comment: /-->/gu };
  const none = new Set<keyof typeof ends>();
  const after = (what: keyof typeof ends, from: number): number | undefined => {
    if (none.has(what)) return undefined;
    ends[what].lastIndex = from;
    if (ends[what].test(html)) return ends[what].lastIndex;
    none.add(what);
    return undefined;
  };
  const out: string[] = [];
  let at = 0;
  for (;;) {
    const open = html.indexOf("<", at);
    if (open === -1) break;
    // Only a letter or one of these begins a mark: "2 < 3" is words.
    if (!/[a-z/!?]/iu.test(html.charAt(open + 1))) {
      out.push(html.slice(at, open + 1));
      at = open + 1;
      continue;
    }
    const close = html.indexOf(">", open);
    if (close === -1) break;
    out.push(html.slice(at, open));
    const tag = html.slice(open, close + 1);
    const block = /^<(script|style)\b/iu.exec(tag.slice(0, 8))?.[1]?.toLowerCase();
    at =
      (tag.startsWith("<!--")
        ? after("comment", open + 4)
        : block === "script" || block === "style"
          ? after(block, close + 1)
          : undefined) ?? close + 1;
    if (!INLINE_TAG.test(tag)) out.push(" ");
  }
  out.push(html.slice(at));
  return out.join("");
}

/** The character `&#…;` names; 128 to 159 are Windows' own, as every browser reads them. */
function characterAt(code: number): string | undefined {
  if (!(code > 0 && code <= 0x10ffff)) return undefined;
  return code >= 0x80 && code <= 0x9f
    ? new TextDecoder("windows-1252").decode(Uint8Array.of(code))
    : String.fromCodePoint(code);
}

/**
 * HTML's words only: tags, comments, scripts and styles taken out, and the
 * characters editors write as `&…;` read once.
 */
export function omekaHtmlText(html: string): string {
  const words = withoutTags(html).replace(
    /&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z][a-z0-9]{1,15}));/giu,
    (all, dec, hex, name) => {
      if (typeof name === "string") {
        return Object.hasOwn(NAMED_CHARACTERS, name) ? (NAMED_CHARACTERS[name] ?? all) : all;
      }
      const code =
        typeof dec === "string" ? Number.parseInt(dec, 10) : Number.parseInt(String(hex), 16);
      return characterAt(code) ?? all;
    },
  );
  return withoutBadText(words).replace(/\s+/gu, " ").trim();
}

/** The notes on a value (Omeka S 4's `@annotation`): each property's values as words. */
function annotationsOf(raw: Record<string, unknown>): readonly OmekaAnnotation[] {
  const notes = own(raw, "@annotation");
  if (!isPlainObject(notes)) return [];
  const out: OmekaAnnotation[] = [];
  for (const term of Object.keys(notes).slice(0, MAX_OMEKA_PROPERTIES)) {
    const list = own(notes, term);
    if (!TERM.test(term) || !Array.isArray(list)) continue;
    for (const v of list.slice(0, MAX_OMEKA_VALUES) as unknown[]) {
      const value = isPlainObject(v) ? plainValue(v) : undefined;
      const words =
        value === undefined
          ? oddText(v)
          : value.kind === "literal"
            ? value.text
            : value.kind === "uri"
              ? value.label === undefined
                ? value.uri
                : `${value.label} (${value.uri})`
              : (value.title ?? `Omeka resource ${String(value.id)}`);
      if (words !== undefined) out.push(Object.freeze({ term, text: words }));
    }
  }
  return Object.freeze(out);
}

/** What can be written out of a value that can't be read, or undefined when it holds nothing. */
function oddText(raw: unknown): string | undefined {
  const inner = isPlainObject(raw) ? own(raw, "@value") : raw;
  if (inner === undefined || inner === null || inner === "") return undefined;
  let words: string | undefined;
  try {
    words = typeof inner === "string" ? inner : JSON.stringify(inner);
  } catch {
    return undefined;
  }
  const t = text(words, Number.MAX_SAFE_INTEGER);
  if (t === undefined || t === "{}" || t === "[]") return undefined;
  return t.length > MAX_OMEKA_ODD_TEXT
    ? `${withoutBadText(t.slice(0, MAX_OMEKA_ODD_TEXT))}\u2026`
    : t;
}

function plainValue(raw: Record<string, unknown>): OmekaValue | undefined {
  const isPublic = own(raw, "is_public") !== false;
  const resourceId = positiveId(own(raw, "value_resource_id"));
  if (resourceId !== undefined) {
    const title = text(own(raw, "display_title"), 1000);
    return {
      kind: "resource",
      id: resourceId,
      ...(title === undefined ? {} : { title }),
      public: isPublic,
    };
  }
  const id = text(own(raw, "@id"), 2000);
  const label = text(own(raw, "o:label"), 1000);
  if (id !== undefined) {
    if (/^https?:\/\//iu.test(id)) {
      return {
        kind: "uri",
        uri: id,
        ...(label === undefined ? {} : { label }),
        public: isPublic,
      };
    }
    // An address Oculus has no link for (urn:isbn:…): its words.
    return {
      kind: "literal",
      text: label === undefined ? id : `${label} (${id})`,
      public: isPublic,
    };
  }
  const inner = own(raw, "@value");
  const datatype = own(raw, "@type");
  const html =
    own(raw, "type") === "html" || (typeof datatype === "string" && datatype.endsWith("#HTML"));
  const literal =
    typeof inner === "number" || typeof inner === "boolean"
      ? String(inner)
      : html && typeof inner === "string"
        ? text(omekaHtmlText(inner))
        : text(inner);
  if (literal !== undefined) {
    const language = text(own(raw, "@language"), 35);
    return {
      kind: "literal",
      text: literal,
      ...(language === undefined ? {} : { language }),
      public: isPublic,
    };
  }
  return undefined;
}

function oneValue(raw: unknown): OmekaValue | undefined {
  if (!isPlainObject(raw)) return undefined;
  const value = plainValue(raw);
  if (value === undefined) return undefined;
  const annotations = annotationsOf(raw);
  return Object.freeze(annotations.length === 0 ? value : { ...value, annotations });
}

function shapeOf(raw: Record<string, unknown>, id: number): OmekaResourceShape {
  const values: Record<string, readonly OmekaValue[]> = {};
  const odd: OmekaOddValue[] = [];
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
      if (value !== undefined) {
        parsed.push(value);
        continue;
      }
      skipped += 1;
      const words = odd.length < MAX_OMEKA_VALUES ? oddText(v) : undefined;
      if (words !== undefined) {
        const isPublic = !isPlainObject(v) || own(v, "is_public") !== false;
        odd.push(Object.freeze({ term: key, text: words, public: isPublic }));
      }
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
  const classId = refId(own(raw, "o:resource_class"));
  return {
    id,
    public: own(raw, "o:is_public") !== false,
    ...(created === undefined ? {} : { created }),
    ...(modified === undefined ? {} : { modified }),
    ...(title === undefined ? {} : { title }),
    ...(templateId === undefined ? {} : { templateId }),
    ...(classId === undefined ? {} : { classId }),
    ownThumbnail: isPlainObject(own(raw, "o:thumbnail")),
    values: Object.freeze(values),
    skipped,
    odd: Object.freeze(odd),
  };
}

export function parseOmekaItem(raw: unknown): OmekaItem | undefined {
  if (!isPlainObject(raw)) return undefined;
  const id = positiveId(own(raw, "o:id"));
  if (id === undefined) return undefined;
  const primaryMediaId = refId(own(raw, "o:primary_media"));
  return Object.freeze({
    ...shapeOf(raw, id),
    ...(primaryMediaId === undefined ? {} : { primaryMediaId }),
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

export function parseOmekaClass(raw: unknown): OmekaClass | undefined {
  if (!isPlainObject(raw)) return undefined;
  const id = positiveId(own(raw, "o:id"));
  const label = text(own(raw, "o:label"), 200) ?? text(own(raw, "o:term"), 200);
  return id === undefined || label === undefined ? undefined : Object.freeze({ id, label });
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
