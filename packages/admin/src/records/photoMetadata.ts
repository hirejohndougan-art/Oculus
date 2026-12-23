/**
 * A photo's own details (T-115, D-235): the title, caption, keywords,
 * creator and date someone wrote into the file (XMP, IPTC, and EXIF's text
 * tags), read in the person's browser before a batch upload, to fill a new
 * draft's empty fields.
 *
 * **Where it runs.** Here, in the browser, on the file the person chose: the
 * server never parses these bytes for this (it still stores, sniffs and
 * scans the file as always), and a hostile file can at worst waste this
 * tab's time. Even so the reader is bounded: only the first `READ_BYTES` of
 * a file are read, every length and offset is checked against what was
 * read, at most `MAX_SEGMENTS` segments, `MAX_TAGS` tags, `MAX_XMP_BYTES` of
 * XMP and `MAX_VALUES` values are looked at, and every text is cut to
 * `MAX_TEXT`. Anything that doesn't parse is skipped, never an error.
 *
 * **Which formats.** JPEG (APP1 Exif and XMP, APP13 Photoshop IPTC), TIFF
 * (IFD0's text tags, its XMP and IPTC tags) and PNG (an `iTXt` XMP packet,
 * `eXIf`). Others give nothing.
 *
 * **Which values, and from where** (XMP first, then IPTC, then EXIF):
 * - title: XMP `dc:title`, IPTC Object Name (2:05);
 * - description: XMP `dc:description`, IPTC Caption (2:120), EXIF
 *   ImageDescription (cameras' own boilerplate such as "OLYMPUS DIGITAL
 *   CAMERA" left out);
 * - keywords: XMP `dc:subject`, IPTC Keywords (2:25);
 * - creator: XMP `dc:creator`, IPTC By-line (2:80), EXIF Artist;
 * - date: XMP `photoshop:DateCreated`, IPTC Date Created (2:55), as EDTF
 *   (`1928`, `1928-06`, `1928-06-14`). **Never EXIF's DateTimeOriginal**:
 *   for a scan that is the day it was scanned, not the day the photo was
 *   taken, and an archive's date field means the latter.
 *
 * Copyright notices are read by none of this: a record's rights are a
 * rights statement chosen from a list (D-027), not free text.
 *
 * Recordings (T-141b, D-360) are read by mediaDetails.ts, loaded only when
 * a chosen file looks like audio or video: their title and recording date
 * come back here as a photo's do, and their technical details as `media`.
 */
import type { MediaDetails } from "./mediaDetails";
import { t } from "../i18n";

/** How much of a file is read: metadata sits at the start of JPEG and PNG files. */
export const READ_BYTES = 1024 * 1024;
export const MAX_SEGMENTS = 200;
export const MAX_TAGS = 500;
export const MAX_XMP_BYTES = 512 * 1024;
export const MAX_VALUES = 50;
export const MAX_TEXT = 2000;

export interface PhotoDetails {
  readonly title?: string;
  readonly description?: string;
  /** An EDTF date: `YYYY`, `YYYY-MM` or `YYYY-MM-DD`. */
  readonly date?: string;
  readonly keywords: readonly string[];
  readonly creators: readonly string[];
  /** A recording's technical details (T-141b). */
  readonly media?: MediaDetails;
}

export const NO_DETAILS: PhotoDetails = Object.freeze({ keywords: [], creators: [] });

/** Text cameras write into ImageDescription on their own. */
const CAMERA_BOILERPLATE =
  /^(olympus digital camera|sony dsc|default|untitled|image|picture|digital camera|[a-z0-9 _-]{0,4})$/i;

interface Found {
  title?: string | undefined;
  description?: string | undefined;
  date?: string | undefined;
  keywords: string[];
  creators: string[];
}

interface Sources {
  xmp: Found;
  iptc: Found;
  exif: Found;
}

const empty = (): Found => ({ keywords: [], creators: [] });

function clean(text: string): string | undefined {
  const t = Array.from(text)
    .filter((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return c === 9 || c === 10 || c === 13 || (c >= 32 && c !== 127);
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  if (t === "") return undefined;
  return Array.from(t).slice(0, MAX_TEXT).join("");
}

function addAll(into: string[], values: readonly string[]) {
  for (const v of values) {
    const c = clean(v);
    if (c === undefined) continue;
    if (into.length >= MAX_VALUES) return;
    if (!into.some((x) => x.toLowerCase() === c.toLowerCase())) into.push(c);
  }
}

/** A plain EDTF date from `YYYY`, `YYYY-MM`, `YYYY-MM-DD` or a longer ISO 8601 date-time. */
export function edtfDate(text: string): string | undefined {
  const m = /^\s*(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?(?:[T ].*)?\s*$/.exec(text);
  if (m === null) return undefined;
  const [, y, mo, d] = m;
  if (y === undefined || y === "0000") return undefined;
  if (mo === undefined) return y;
  const month = Number(mo);
  if (month < 1 || month > 12) return y;
  if (d === undefined) return `${y}-${mo}`;
  const day = Number(d);
  const last = new Date(Date.UTC(Number(y), month, 0)).getUTCDate();
  if (day < 1 || day > last) return `${y}-${mo}`;
  return `${y}-${mo}-${d}`;
}

/** IPTC's CCYYMMDD, with zeros for an unknown month or day. */
export function iptcDate(text: string): string | undefined {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(text.trim());
  if (m === null) return undefined;
  const [, y, mo, d] = m;
  if (y === undefined || mo === undefined || d === undefined) return undefined;
  if (mo === "00") return edtfDate(y);
  if (d === "00") return edtfDate(`${y}-${mo}`);
  return edtfDate(`${y}-${mo}-${d}`);
}

function utf8(bytes: Uint8Array): string {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  // Not UTF-8 after all (old IPTC, EXIF): read it as Latin-1 instead.
  if (text.includes("�")) return new TextDecoder("latin1").decode(bytes);
  return text;
}

// ---------------------------------------------------------------------------
// XMP

const NS = {
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  dc: "http://purl.org/dc/elements/1.1/",
  photoshop: "http://ns.adobe.com/photoshop/1.0/",
};

function readXmp(xml: string, into: Found): void {
  if (xml.length > MAX_XMP_BYTES || typeof DOMParser === "undefined") return;
  // A packet is wrapped in processing instructions DOMParser reads as they are.
  const start = xml.indexOf("<x:xmpmeta");
  const rdfStart = start >= 0 ? start : xml.indexOf("<rdf:RDF");
  if (rdfStart < 0) return;
  const endTag = start >= 0 ? "</x:xmpmeta>" : "</rdf:RDF>";
  const end = xml.indexOf(endTag, rdfStart);
  if (end < 0) return;
  // No DOCTYPE is ever needed in XMP: refuse any, so no entity is expanded.
  const packet = xml.slice(rdfStart, end + endTag.length);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return;
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(packet, "application/xml");
  } catch {
    return;
  }
  if (doc.getElementsByTagName("parsererror").length > 0) return;
  const items = (ns: string, name: string): string[] => {
    const out: string[] = [];
    const elements = doc.getElementsByTagNameNS(ns, name);
    for (let i = 0; i < elements.length && out.length < MAX_VALUES; i++) {
      const el = elements[i];
      if (el === undefined) continue;
      const lis = el.getElementsByTagNameNS(NS.rdf, "li");
      if (lis.length > 0) {
        for (let j = 0; j < lis.length && out.length < MAX_VALUES; j++) {
          out.push(lis[j]?.textContent ?? "");
        }
      } else {
        out.push(el.textContent);
      }
    }
    // The short form: a property written as an attribute of rdf:Description.
    const descriptions = doc.getElementsByTagNameNS(NS.rdf, "Description");
    for (let i = 0; i < descriptions.length && out.length < MAX_VALUES; i++) {
      const v = descriptions[i]?.getAttributeNS(ns, name);
      if (v !== null && v !== undefined) out.push(v);
    }
    return out;
  };
  const title = items(NS.dc, "title")[0];
  if (title !== undefined) into.title = clean(title);
  const description = items(NS.dc, "description")[0];
  if (description !== undefined) into.description = clean(description);
  addAll(into.keywords, items(NS.dc, "subject"));
  addAll(into.creators, items(NS.dc, "creator"));
  const date = items(NS.photoshop, "DateCreated")[0];
  if (date !== undefined) {
    const d = edtfDate(date);
    if (d !== undefined) into.date = d;
  }
}

// ---------------------------------------------------------------------------
// IPTC (IIM record 2)

function readIptc(bytes: Uint8Array, into: Found): void {
  let i = 0;
  let seen = 0;
  const keywords: string[] = [];
  const creators: string[] = [];
  while (i + 5 <= bytes.length && seen < MAX_TAGS) {
    if (bytes[i] !== 0x1c) {
      i += 1;
      continue;
    }
    seen += 1;
    const record = bytes[i + 1] ?? 0;
    const dataset = bytes[i + 2] ?? 0;
    const length = ((bytes[i + 3] ?? 0) << 8) | (bytes[i + 4] ?? 0);
    // An extended length (top bit set) holds large binary data: stop there.
    if (length & 0x8000) return;
    const from = i + 5;
    const to = from + length;
    if (to > bytes.length) return;
    if (record === 2) {
      const text = utf8(bytes.subarray(from, to));
      if (dataset === 5) into.title ??= clean(text);
      else if (dataset === 120) into.description ??= clean(text);
      else if (dataset === 25) keywords.push(text);
      else if (dataset === 80) creators.push(text);
      else if (dataset === 55) into.date ??= iptcDate(text);
    }
    i = to;
  }
  addAll(into.keywords, keywords);
  addAll(into.creators, creators);
}

/** The IPTC block inside a Photoshop APP13 segment (image resource 0x0404). */
function readPhotoshop(bytes: Uint8Array, into: Found): void {
  const SIG = "8BIM";
  let i = 0;
  let seen = 0;
  while (i + 12 <= bytes.length && seen < MAX_SEGMENTS) {
    seen += 1;
    if (String.fromCharCode(...bytes.subarray(i, i + 4)) !== SIG) return;
    const id = ((bytes[i + 4] ?? 0) << 8) | (bytes[i + 5] ?? 0);
    const nameLength = bytes[i + 6] ?? 0;
    // A Pascal string padded to an even length (the length byte included).
    let p = i + 6 + ((nameLength + 2) & ~1);
    if (p + 4 > bytes.length) return;
    const size =
      (((bytes[p] ?? 0) << 24) >>> 0) +
      ((bytes[p + 1] ?? 0) << 16) +
      ((bytes[p + 2] ?? 0) << 8) +
      (bytes[p + 3] ?? 0);
    p += 4;
    if (p + size > bytes.length) return;
    if (id === 0x0404) readIptc(bytes.subarray(p, p + size), into);
    i = p + size + (size & 1);
  }
}

// ---------------------------------------------------------------------------
// TIFF and EXIF (IFD0's text tags, and the XMP and IPTC a TIFF holds)

function readTiff(bytes: Uint8Array, sources: Sources): void {
  if (bytes.length < 8) return;
  const little = bytes[0] === 0x49 && bytes[1] === 0x49;
  const big = bytes[0] === 0x4d && bytes[1] === 0x4d;
  if (!little && !big) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at, little);
  const u32 = (at: number) => view.getUint32(at, little);
  if (u16(2) !== 42) return;
  const ifd = u32(4);
  if (ifd + 2 > bytes.length) return;
  const count = Math.min(u16(ifd), MAX_TAGS);
  for (let n = 0; n < count; n++) {
    const entry = ifd + 2 + n * 12;
    if (entry + 12 > bytes.length) return;
    const tag = u16(entry);
    const type = u16(entry + 2);
    const items = u32(entry + 4);
    // ASCII (2), BYTE (1) and UNDEFINED (7) hold one byte an item; LONG (4) four.
    const size = type === 4 ? items * 4 : items;
    if (size > bytes.length) continue;
    const at = size <= 4 ? entry + 8 : u32(entry + 8);
    if (at + size > bytes.length) continue;
    const value = bytes.subarray(at, at + size);
    const nul = value.indexOf(0);
    const text = () => utf8(nul >= 0 ? value.subarray(0, nul) : value);
    if (tag === 270 && type === 2) {
      const d = clean(text());
      if (d !== undefined && !CAMERA_BOILERPLATE.test(d)) sources.exif.description = d;
    } else if (tag === 315 && type === 2) {
      addAll(sources.exif.creators, [text()]);
    } else if (tag === 700) {
      readXmp(utf8(value), sources.xmp);
    } else if (tag === 33723) {
      readIptc(value, sources.iptc);
    }
  }
}

// ---------------------------------------------------------------------------
// Containers

function readJpeg(bytes: Uint8Array, sources: Sources): void {
  let i = 2;
  let seen = 0;
  const XMP_ID = "http://ns.adobe.com/xap/1.0/\u0000";
  while (i + 4 <= bytes.length && seen < MAX_SEGMENTS) {
    seen += 1;
    if (bytes[i] !== 0xff) return;
    const marker = bytes[i + 1] ?? 0;
    // Padding, and markers without a length.
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      i += 2;
      continue;
    }
    // Start of scan or end of image: no more metadata after this.
    if (marker === 0xda || marker === 0xd9) return;
    const length = ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0);
    if (length < 2) return;
    const from = i + 4;
    const to = i + 2 + length;
    if (to > bytes.length) return;
    const data = bytes.subarray(from, to);
    if (marker === 0xe1) {
      if (startsWith(data, "Exif\u0000\u0000")) readTiff(data.subarray(6), sources);
      else if (startsWith(data, XMP_ID)) readXmp(utf8(data.subarray(XMP_ID.length)), sources.xmp);
    } else if (
      marker === 0xed &&
      startsWith(data, t("admin.records.photo_metadata.photoshop_3_0"))
    ) {
      readPhotoshop(data.subarray(14), sources.iptc);
    }
    i = to;
  }
}

function readPng(bytes: Uint8Array, sources: Sources): void {
  let i = 8;
  let seen = 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  while (i + 12 <= bytes.length && seen < MAX_SEGMENTS) {
    seen += 1;
    const length = view.getUint32(i);
    const type = String.fromCharCode(...bytes.subarray(i + 4, i + 8));
    const from = i + 8;
    const to = from + length;
    if (to > bytes.length) return;
    const data = bytes.subarray(from, to);
    if (type === "iTXt" && startsWith(data, "XML:com.adobe.xmp\u0000")) {
      // keyword\0, compression flag, method, language\0, translated keyword\0, text
      let p = "XML:com.adobe.xmp\u0000".length;
      const compressed = data[p] === 1;
      p += 2;
      const lang = data.indexOf(0, p);
      const translated = lang < 0 ? -1 : data.indexOf(0, lang + 1);
      if (!compressed && translated >= 0) readXmp(utf8(data.subarray(translated + 1)), sources.xmp);
    } else if (type === "eXIf") {
      readTiff(data, sources);
    } else if (type === "IDAT" || type === "IEND") {
      return;
    }
    i = to + 4;
  }
}

function startsWith(bytes: Uint8Array, text: string): boolean {
  if (bytes.length < text.length) return false;
  for (let i = 0; i < text.length; i++) if (bytes[i] !== text.charCodeAt(i)) return false;
  return true;
}

/** The details in the start of a file's bytes (`READ_BYTES` of it is enough). */
export function parsePhotoDetails(bytes: Uint8Array): PhotoDetails {
  const sources: Sources = { xmp: empty(), iptc: empty(), exif: empty() };
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xd8) readJpeg(bytes, sources);
    else if (startsWith(bytes, "\u0089PNG\r\n\u001a\n")) readPng(bytes, sources);
    else readTiff(bytes, sources);
  } catch {
    // A broken file gives what was read before the break.
  }
  const order = [sources.xmp, sources.iptc, sources.exif];
  const first = (key: "title" | "description" | "date") =>
    order.map((s) => s[key]).find((v) => v !== undefined);
  const list = (key: "keywords" | "creators") => order.find((s) => s[key].length > 0)?.[key] ?? [];
  const title = first("title");
  const description = first("description");
  const date = first("date");
  return Object.freeze({
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description }),
    ...(date === undefined ? {} : { date }),
    keywords: Object.freeze([...list("keywords")]),
    creators: Object.freeze([...list("creators")]),
  });
}

/** Names and types a browser gives audio and video: only these load the recording reader. */
const RECORDING_NAME = /\.(mp3|m4a|m4b|m4v|mp4|mov|webm|mkv|wav|flac|ogg|oga|ogv|opus|avi)$/i;

/** Whether a chosen file may be a recording, by the browser's type or its name (its bytes decide). */
export function mayBeRecording(file: Blob): boolean {
  const name = typeof (file as Partial<File>).name === "string" ? (file as File).name : "";
  return /^(audio|video)\//i.test(file.type) || RECORDING_NAME.test(name);
}

/** Reads the start of `file` and its details; nothing for a file that can't be read. */
export async function readPhotoDetails(file: Blob): Promise<PhotoDetails> {
  if (mayBeRecording(file)) {
    try {
      // Loaded only for a batch that holds a recording (T-141b).
      const { readMediaDetails } = await import("./mediaDetails");
      const media = await readMediaDetails(file);
      if (media !== undefined) {
        return Object.freeze({
          ...(media.title === undefined ? {} : { title: media.title }),
          ...(media.date === undefined ? {} : { date: media.date }),
          keywords: [],
          creators: [],
          media,
        });
      }
    } catch {
      // Read as any other file below.
    }
  }
  try {
    const part = file.slice(0, READ_BYTES);
    const buffer =
      typeof part.arrayBuffer === "function"
        ? await part.arrayBuffer()
        : await new Response(part).arrayBuffer();
    return parsePhotoDetails(new Uint8Array(buffer));
  } catch {
    return NO_DETAILS;
  }
}

export function hasDetails(d: PhotoDetails): boolean {
  return (
    d.title !== undefined ||
    d.description !== undefined ||
    d.date !== undefined ||
    d.keywords.length > 0 ||
    d.creators.length > 0 ||
    d.media !== undefined
  );
}

/** One line for the plan: what the file says about itself. */
export function detailsText(d: PhotoDetails): string {
  const parts: string[] = [];
  if (d.title !== undefined)
    parts.push(t("admin.records.photo_metadata.title_title", { title: d.title }));
  if (d.date !== undefined)
    parts.push(t("admin.records.photo_metadata.date_date", { date: d.date }));
  if (d.description !== undefined) {
    const short = Array.from(d.description);
    parts.push(
      t("admin.records.photo_metadata.caption_what", {
        what: short.length > 80 ? `${short.slice(0, 80).join("")}…` : d.description,
      }),
    );
  }
  if (d.keywords.length > 0)
    parts.push(
      t("admin.records.photo_metadata.keywords_keywords_what", {
        keywords: d.keywords.slice(0, 6).join(", "),
        what: d.keywords.length > 6 ? "…" : "",
      }),
    );
  if (d.creators.length > 0)
    parts.push(
      t("admin.records.photo_metadata.creator_creators", { creators: d.creators.join(", ") }),
    );
  if (d.media !== undefined) parts.push(technicalText(d.media));
  return parts.length === 0
    ? ""
    : t("admin.records.photo_metadata.from_the_file_parts", { parts: parts.join(" · ") });
}

/** "45 s", "12 min 34 s", "1 h 2 min 3 s" (T-141b). */
export function durationText(seconds: number): string {
  const whole = Math.round(seconds);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  const parts: string[] = [];
  if (h > 0) parts.push(t("admin.records.photo_metadata.value_h", { value: h }));
  if (m > 0) parts.push(t("admin.records.photo_metadata.value_min", { value: m }));
  if (s > 0 || parts.length === 0) parts.push(`${String(s)} s`);
  return parts.join(" ");
}

/** A recording in one line: "MP4 video: H.264 and AAC, 1920 × 1080, 12 min 34 s, 4.2 Mbit/s" (T-141b). */
export function technicalText(d: MediaDetails): string {
  const codecs = [d.videoCodec, d.audioCodec].filter((c) => c !== undefined).join(" and ");
  const parts: string[] = [];
  if (codecs !== "") parts.push(codecs);
  if (d.width !== undefined && d.height !== undefined) {
    parts.push(`${String(d.width)} × ${String(d.height)}`);
  }
  if (d.durationSeconds !== undefined) parts.push(durationText(d.durationSeconds));
  if (d.bitRate !== undefined) {
    parts.push(
      d.bitRate >= 1_000_000
        ? t("admin.records.photo_metadata.to_fixed_mbit_s", {
            toFixed: (d.bitRate / 1_000_000).toFixed(1),
          })
        : t("admin.records.photo_metadata.bit_rate_kbit_s", {
            bitRate: Math.round(d.bitRate / 1000),
          }),
    );
  }
  return `${d.container} ${d.kind}${parts.length === 0 ? "" : `: ${parts.join(", ")}`}`;
}

/** Said in the plan of a recording a browser can't play as it is (T-141b). */
export const NEEDS_CONVERTING = () => t("admin.records.photo_metadata.a_browser_can_t_play_this");

// ---------------------------------------------------------------------------
// Into a template's fields

interface FieldLike {
  readonly key: string;
  readonly kind: string;
  readonly repeatable: boolean;
  readonly maxLength?: number;
  readonly standards?: readonly { readonly standard: string; readonly element: string }[];
}

/** The template's first field mapped to one of these Dublin Core elements, of one of these kinds. */
function fieldFor(
  fields: readonly FieldLike[],
  elements: readonly string[],
  kinds: readonly string[],
): FieldLike | undefined {
  return fields.find(
    (f) =>
      kinds.includes(f.kind) &&
      (f.standards ?? []).some(
        (s) => (s.standard === "dcterms" || s.standard === "dc") && elements.includes(s.element),
      ),
  );
}

function fit(field: FieldLike, text: string): string {
  const max = field.maxLength;
  if (max === undefined) return text;
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max).join("") : text;
}

/**
 * The fields a new draft gets from a file's details: each value goes to the
 * template's field mapped to its Dublin Core element (description or
 * abstract; date or created; subject; creator; a recording's length to
 * extent and its technical line to format or medium), text into text fields
 * and the date into a date field; a list into a repeatable field, or joined with
 * "; " into a single one. Fields the template doesn't map are left out.
 */
export function fieldsFromDetails(
  fields: readonly FieldLike[],
  details: PhotoDetails,
): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  const TEXT = ["text", "long_text"];
  const put = (field: FieldLike | undefined, values: readonly string[]) => {
    if (field === undefined || values.length === 0 || field.key in out) return;
    out[field.key] = field.repeatable
      ? values.map((v) => fit(field, v))
      : fit(field, values.join("; "));
  };
  put(
    fieldFor(fields, ["description", "abstract"], TEXT),
    details.description === undefined ? [] : [details.description],
  );
  put(
    fieldFor(fields, ["date", "created"], ["date"]),
    details.date === undefined ? [] : [details.date],
  );
  put(fieldFor(fields, ["subject"], TEXT), details.keywords);
  put(fieldFor(fields, ["creator"], TEXT), details.creators);
  // A recording (T-141b): its length into an extent field, the whole
  // technical line into a format field.
  const media = details.media;
  if (media !== undefined) {
    put(
      fieldFor(fields, ["extent"], TEXT),
      media.durationSeconds === undefined ? [] : [durationText(media.durationSeconds)],
    );
    put(fieldFor(fields, ["format", "medium"], TEXT), [technicalText(media)]);
  }
  return out;
}
