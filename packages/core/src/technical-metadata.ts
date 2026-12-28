/**
 * A stored file's technical metadata in one structure (S-591, D-771): an
 * image's size, colour and bit depth with the EXIF, IPTC and XMP written in
 * it; a document's page count and version; a recording's length, codecs and
 * frame size. Read by Oculus's own readers here, and by what an operator's
 * exiftool, ffprobe or Ghostscript answered (`fromExiftool`, `fromFfprobe`,
 * `fromPageCount`), laid over them. What couldn't be read is said, by code.
 *
 * **Bounds.** Every length, offset and count is checked against the file and
 * against the caps below before anything is read; at most `MAX_READS` reads
 * a file; every text is cut to `MAX_TEXT` with control characters out; each
 * group holds at most `MAX_TAGS` tags. A broken or hostile file gives what
 * was read before the break, never an error. XMP is read by core's XML
 * reader, which refuses entities.
 *
 * Pure: the bytes come from the caller's `ByteReader`; no clock.
 */
import { parseMediaDetails, type ByteReader } from "./media-details.js";
import { parseXml, type XmlElement } from "./xml-tree.js";

export type { ByteReader };

/** The built-in readers' version: a file read by older ones is read again. */
export const TECHNICAL_READER_VERSION = 2;
export const BUILT_IN_READER = `oculus-technical ${String(TECHNICAL_READER_VERSION)}`;

export const MAX_TEXT = 500;
export const MAX_TAGS = 200;
export const MAX_LIST = 50;
/** The largest metadata kept for one file, as JSON. */
export const MAX_TECHNICAL_JSON = 48 * 1024;
const HEAD = 256 * 1024;
const MAX_READS = 4_000;
const MAX_BLOCK = 1024 * 1024;
const MAX_TIFF_PAGES = 2_000;

export interface ImageDetails {
  readonly width?: number;
  readonly height?: number;
  /** Bits a sample (8 for an ordinary JPEG, 16 for a deep TIFF). */
  readonly bitsPerSample?: number;
  readonly samplesPerPixel?: number;
  /** In words: RGB, greyscale, CMYK, indexed colour, YCbCr, Lab… */
  readonly colorSpace?: string;
  /** The embedded colour profile's name, when one is embedded. */
  readonly colorProfile?: string;
  readonly compression?: string;
  /** Pixels an inch, across and down. */
  readonly xResolution?: number;
  readonly yResolution?: number;
  /** Images in the file, when it can hold several (a TIFF). */
  readonly pages?: number;
}

export interface DocumentDetails {
  readonly pages?: number;
  readonly version?: string;
  readonly title?: string;
  readonly author?: string;
  readonly producer?: string;
  readonly creator?: string;
  readonly encrypted?: boolean;
}

export interface AudioDetails {
  readonly codec?: string;
  readonly sampleRate?: number;
  readonly channels?: number;
  readonly bitsPerSample?: number;
}

export interface VideoDetails {
  readonly codec?: string;
  readonly width?: number;
  readonly height?: number;
  readonly frameRate?: number;
}

export interface RecordingDetails {
  readonly container?: string;
  readonly durationSeconds?: number;
  /** Bits a second, over the whole file. */
  readonly bitRate?: number;
  readonly audio?: AudioDetails;
  readonly video?: VideoDetails;
}

export type TagValue = string | number | readonly (string | number)[];
export type TagGroup = Readonly<Record<string, TagValue>>;

/** What was written inside the file by a camera, a scanner or a person. */
export interface EmbeddedDetails {
  readonly exif?: TagGroup;
  readonly iptc?: TagGroup;
  readonly xmp?: TagGroup;
}

/** What couldn't be read, and why. */
export interface UnreadPart {
  readonly part: "image" | "document" | "recording" | "embedded";
  readonly why: "damaged" | "too_large" | "unsupported" | "tool_failed";
}

export interface TechnicalMetadata {
  readonly image?: ImageDetails;
  readonly document?: DocumentDetails;
  readonly recording?: RecordingDetails;
  readonly embedded?: EmbeddedDetails;
  readonly unread: readonly UnreadPart[];
}

/** Which readers a file of this media type gets, or none (text, a package…). */
export function technicalKind(mediaType: string): "image" | "document" | "recording" | undefined {
  if (mediaType.startsWith("image/") && mediaType !== "image/svg+xml") return "image";
  if (mediaType === "application/pdf") return "document";
  if (/^(audio|video)\//.test(mediaType) || mediaType === "application/ogg") return "recording";
  return undefined;
}

// ------------------------------------------------------------------ values

/** One line of text, cut, control characters out; undefined when empty. */
export function tagText(text: string): string | undefined {
  const t = Array.from(text)
    // eslint-disable-next-line no-control-regex -- the control characters are what is taken out
    .map((c) => (/[\u0000-\u001f\u007f-\u009f\u2028\u2029\ufeff\ufffe\uffff]/.test(c) ? " " : c))
    .filter((c) => !/^[\ud800-\udfff]$/.test(c))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  return t === "" ? undefined : Array.from(t).slice(0, MAX_TEXT).join("");
}

function finite(value: number, digits = 6): number | undefined {
  return Number.isFinite(value) ? Number(value.toFixed(digits)) : undefined;
}

/** A tag group being filled, capped. */
class Tags {
  private readonly values = new Map<string, TagValue>();
  set(name: string, value: string | number | readonly (string | number)[] | undefined): void {
    if (this.values.size >= MAX_TAGS || !/^[A-Za-z0-9_.:-]{1,80}$/.test(name)) return;
    if (value === undefined || this.values.has(name)) return;
    const one = (v: string | number) => (typeof v === "number" ? finite(v) : tagText(v));
    if (Array.isArray(value)) {
      const list = (value as readonly (string | number)[])
        .slice(0, MAX_LIST)
        .map(one)
        .filter((v): v is string | number => v !== undefined);
      if (list.length > 0) this.values.set(name, Object.freeze(list));
      return;
    }
    const v = one(value as string | number);
    if (v !== undefined) this.values.set(name, v);
  }
  add(name: string, value: string): void {
    const before = this.values.get(name);
    const text = tagText(value);
    if (text === undefined) return;
    if (before === undefined) this.set(name, [text]);
    else if (Array.isArray(before) && before.length < MAX_LIST) {
      this.values.set(name, Object.freeze([...(before as readonly (string | number)[]), text]));
    }
  }
  group(): TagGroup | undefined {
    return this.values.size === 0 ? undefined : Object.freeze(Object.fromEntries(this.values));
  }
}

const ascii = (b: Uint8Array, at: number, n: number): string =>
  String.fromCharCode(...b.subarray(Math.max(0, at), Math.max(0, at + n)));

/** UTF-8, else the old single-byte way. */
function words(bytes: Uint8Array): string {
  const nul = bytes.indexOf(0);
  const b = nul < 0 ? bytes : bytes.subarray(0, nul);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return new TextDecoder("latin1").decode(b);
  }
}

const be16 = (b: Uint8Array, at: number): number => ((b[at] ?? 0) << 8) | (b[at + 1] ?? 0);
const be32 = (b: Uint8Array, at: number): number => be16(b, at) * 65536 + be16(b, at + 2);
const le16 = (b: Uint8Array, at: number): number => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
const le32 = (b: Uint8Array, at: number): number => le16(b, at) + le16(b, at + 2) * 65536;
const le24 = (b: Uint8Array, at: number): number => le16(b, at) + (b[at + 2] ?? 0) * 65536;

// --------------------------------------------------------- the file's bytes

/** The caller's reader with its start kept, bounded in reads and length. */
class Source {
  private head = new Uint8Array(0);
  private reads = 0;
  constructor(
    private readonly read: ByteReader,
    readonly size: number,
  ) {}
  async start(): Promise<Uint8Array> {
    if (this.head.length === 0) this.head = Uint8Array.from(await this.take(0, HEAD));
    return this.head;
  }
  /** Up to `length` bytes at `at`; fewer at the end of the file. */
  async bytes(at: number, length: number): Promise<Uint8Array> {
    if (at < 0 || at >= this.size || length <= 0) return new Uint8Array(0);
    const n = Math.min(length, this.size - at, MAX_BLOCK);
    if (at + n <= this.head.length) return this.head.subarray(at, at + n);
    return this.take(at, n);
  }
  private async take(at: number, length: number): Promise<Uint8Array> {
    if (++this.reads > MAX_READS) throw new RangeError("too many reads");
    return this.read(at, Math.min(length, this.size - at));
  }
}

interface Reading {
  image: { -readonly [K in keyof ImageDetails]: ImageDetails[K] };
  readonly exif: Tags;
  readonly iptc: Tags;
  readonly xmp: Tags;
  readonly unread: UnreadPart[];
}

// -------------------------------------------------------------- TIFF, EXIF

const PHOTOMETRIC: Readonly<Record<number, string>> = {
  0: "greyscale",
  1: "greyscale",
  2: "RGB",
  3: "indexed colour",
  4: "mask",
  5: "CMYK",
  6: "YCbCr",
  8: "Lab",
  9: "Lab",
  10: "Lab",
  32803: "camera raw",
  34892: "camera raw",
};
const COMPRESSION: Readonly<Record<number, string>> = {
  1: "none",
  2: "CCITT RLE",
  3: "CCITT Group 3",
  4: "CCITT Group 4",
  5: "LZW",
  6: "JPEG",
  7: "JPEG",
  8: "Deflate",
  32773: "PackBits",
  32946: "Deflate",
  34712: "JPEG 2000",
  34925: "LZMA",
  50000: "Zstandard",
  50001: "WebP",
};
/** EXIF's tags worth keeping, by number, as the standard names them. */
const EXIF_TAGS: Readonly<Record<number, string>> = {
  270: "ImageDescription",
  271: "Make",
  272: "Model",
  274: "Orientation",
  305: "Software",
  306: "DateTime",
  315: "Artist",
  33432: "Copyright",
  33434: "ExposureTime",
  33437: "FNumber",
  34850: "ExposureProgram",
  34855: "ISOSpeedRatings",
  36864: "ExifVersion",
  36867: "DateTimeOriginal",
  36868: "DateTimeDigitized",
  36880: "OffsetTime",
  37377: "ShutterSpeedValue",
  37378: "ApertureValue",
  37380: "ExposureBiasValue",
  37383: "MeteringMode",
  37385: "Flash",
  37386: "FocalLength",
  40961: "ColorSpace",
  40962: "PixelXDimension",
  40963: "PixelYDimension",
  41986: "ExposureMode",
  41987: "WhiteBalance",
  41989: "FocalLengthIn35mmFilm",
  42032: "CameraOwnerName",
  42033: "BodySerialNumber",
  42035: "LensMake",
  42036: "LensModel",
};
/** Exiftool's names for how a TIFF is laid out: in `image` already, or of no use to a reader. */
const LAYOUT_TAGS =
  /^(SubfileType|OldSubfileType|Image(Width|Height)|BitsPerSample|Compression|PhotometricInterpretation|FillOrder|(Strip|Tile)(Offsets|ByteCounts|Width|Length)|RowsPerStrip|SamplesPerPixel|PlanarConfiguration|Predictor|YCbCr\w+|WhitePoint|PrimaryChromaticities|ExtraSamples|SampleFormat|JPEGTables|Thumbnail\w+)$/;
/** Bytes a value of each TIFF type takes. */
const TYPE_BYTES: Readonly<Record<number, number>> = {
  1: 1,
  2: 1,
  3: 2,
  4: 4,
  5: 8,
  6: 1,
  7: 1,
  8: 2,
  9: 4,
  10: 8,
  11: 4,
  12: 8,
  13: 4,
  16: 8,
  17: 8,
  18: 8,
};

/** A TIFF structure's bytes: the file itself, or an Exif block inside another. */
type TiffBytes = (at: number, length: number) => Promise<Uint8Array>;

interface TiffField {
  readonly tag: number;
  readonly type: number;
  readonly count: number;
  /** The first values, as numbers (rationals divided). */
  readonly numbers: () => Promise<number[]>;
  readonly raw: (max: number) => Promise<Uint8Array | undefined>;
}

interface TiffLayout {
  readonly little: boolean;
  readonly big: boolean;
}

function tiffLayout(head: Uint8Array): (TiffLayout & { readonly first: number }) | undefined {
  const order = ascii(head, 0, 2);
  if (order !== "II" && order !== "MM") return undefined;
  const little = order === "II";
  const magic = little ? le16(head, 2) : be16(head, 2);
  if (magic === 42) return { little, big: false, first: little ? le32(head, 4) : be32(head, 4) };
  if (magic === 43 && head.length >= 16) {
    return { little, big: true, first: u64(head, 8, little) };
  }
  return undefined;
}

function u64(b: Uint8Array, at: number, little: boolean): number {
  return little ? le32(b, at) + le32(b, at + 4) * 2 ** 32 : be32(b, at) * 2 ** 32 + be32(b, at + 4);
}

/** One image directory's fields, and where the next one is (0 at the end). */
async function directory(
  bytes: TiffBytes,
  at: number,
  { little, big }: TiffLayout,
): Promise<{ readonly fields: TiffField[]; readonly next: number } | undefined> {
  const n16 = little ? le16 : be16;
  const n32 = little ? le32 : be32;
  const countBytes = big ? 8 : 2;
  const entryBytes = big ? 20 : 12;
  const top = await bytes(at, countBytes);
  if (top.length < countBytes) return undefined;
  const count = big ? u64(top, 0, little) : n16(top, 0);
  if (count === 0 || count > 4096) return undefined;
  const body = await bytes(at + countBytes, count * entryBytes + (big ? 8 : 4));
  if (body.length < count * entryBytes) return undefined;
  const fields: TiffField[] = [];
  for (let i = 0; i < Math.min(count, 500); i++) {
    const p = i * entryBytes;
    const type = n16(body, p + 2);
    const items = big ? u64(body, p + 4, little) : n32(body, p + 4);
    const width = TYPE_BYTES[type];
    if (width === undefined) continue;
    const length = width * items;
    const inline = big ? 8 : 4;
    const valueAt = p + (big ? 12 : 8);
    const raw = async (max: number): Promise<Uint8Array | undefined> => {
      if (length > max) return undefined;
      if (length <= inline) return body.subarray(valueAt, valueAt + length);
      const from = big ? u64(body, valueAt, little) : n32(body, valueAt);
      const found = await bytes(from, length);
      return found.length === length ? found : undefined;
    };
    fields.push({
      tag: n16(body, p),
      type,
      count: items,
      raw,
      numbers: async () => {
        const wanted = Math.min(items, 16);
        const all = await (async () => {
          if (length <= inline) return body.subarray(valueAt, valueAt + length);
          const from = big ? u64(body, valueAt, little) : n32(body, valueAt);
          return bytes(from, wanted * width);
        })();
        const out: number[] = [];
        for (let k = 0; k < wanted && (k + 1) * width <= all.length; k++) {
          const q = k * width;
          if (type === 3) out.push(n16(all, q));
          else if (type === 8) out.push((n16(all, q) << 16) >> 16);
          else if (type === 4 || type === 13) out.push(n32(all, q));
          else if (type === 9) out.push(n32(all, q) | 0);
          else if (type === 5) out.push(n32(all, q) / n32(all, q + 4));
          else if (type === 10) out.push((n32(all, q) | 0) / (n32(all, q + 4) | 0));
          else if (type === 16 || type === 18) out.push(u64(all, q, little));
          else if (type === 1 || type === 7) out.push(all[q] ?? 0);
        }
        return out;
      },
    });
  }
  const end = count * entryBytes;
  const next =
    body.length >= end + (big ? 8 : 4) ? (big ? u64(body, end, little) : n32(body, end)) : 0;
  return { fields, next };
}

/** EXIF's fields worth keeping, from one directory, into `reading.exif`. */
async function exifFields(fields: readonly TiffField[], reading: Reading): Promise<void> {
  for (const f of fields) {
    const name = EXIF_TAGS[f.tag];
    if (name === undefined) continue;
    if (f.type === 2 || (f.type === 7 && f.tag === 36864)) {
      const raw = await f.raw(64 * 1024);
      if (raw !== undefined) reading.exif.set(name, words(raw));
      continue;
    }
    const values = (await f.numbers()).filter((v) => Number.isFinite(v));
    if (values.length === 1) reading.exif.set(name, values[0]);
    else if (values.length > 1) reading.exif.set(name, values);
  }
}

async function gps(
  bytes: TiffBytes,
  at: number,
  layout: TiffLayout,
  reading: Reading,
): Promise<void> {
  const dir = await directory(bytes, at, layout);
  if (dir === undefined) return;
  const field = (tag: number) => dir.fields.find((f) => f.tag === tag);
  const degrees = async (ref: number, value: number): Promise<number | undefined> => {
    const side = await field(ref)?.raw(8);
    const [d, m, s] = (await field(value)?.numbers()) ?? [];
    if (side === undefined || d === undefined) return undefined;
    const total = d + (m ?? 0) / 60 + (s ?? 0) / 3600;
    if (!Number.isFinite(total) || total > 180) return undefined;
    return /[SW]/.test(words(side)) ? -total : total;
  };
  reading.exif.set("GPSLatitude", await degrees(1, 2));
  reading.exif.set("GPSLongitude", await degrees(3, 4));
}

/** An Exif block (a TIFF structure of its own) inside another file. */
async function exifBlock(block: Uint8Array, reading: Reading): Promise<void> {
  const layout = tiffLayout(block);
  if (layout === undefined) return;
  const bytes: TiffBytes = (at, length) => Promise.resolve(block.subarray(at, at + length));
  await exifFrom(bytes, layout, await directory(bytes, layout.first, layout), reading);
}

async function exifFrom(
  bytes: TiffBytes,
  layout: TiffLayout,
  first: Awaited<ReturnType<typeof directory>>,
  reading: Reading,
): Promise<void> {
  if (first === undefined) return;
  await exifFields(first.fields, reading);
  if (reading.image.xResolution === undefined) {
    // An Exif block says the resolution where JFIF's own header is left out.
    const one = async (tag: number) =>
      (await first.fields.find((f) => f.tag === tag)?.numbers())?.[0];
    const unit = await one(296);
    const perInch = unit === 2 ? 1 : unit === 3 ? 2.54 : undefined;
    resolution(reading.image, await one(282), await one(283), perInch);
  }
  const pointer = async (tag: number) =>
    (await first.fields.find((f) => f.tag === tag)?.numbers())?.[0];
  const exif = await pointer(34665);
  if (exif !== undefined) {
    const dir = await directory(bytes, exif, layout);
    if (dir !== undefined) await exifFields(dir.fields, reading);
  }
  const place = await pointer(34853);
  if (place !== undefined) await gps(bytes, place, layout, reading);
}

async function readTiff(source: Source, reading: Reading): Promise<void> {
  const layout = tiffLayout(await source.start());
  if (layout === undefined) {
    damaged(reading, "image");
    return;
  }
  const bytes: TiffBytes = (at, length) => source.bytes(at, length);
  const first = await directory(bytes, layout.first, layout);
  if (first === undefined) {
    damaged(reading, "image");
    return;
  }
  const { image } = reading;
  const field = (tag: number) => first.fields.find((f) => f.tag === tag);
  const one = async (tag: number) => (await field(tag)?.numbers())?.[0];
  const width = await one(256);
  const height = await one(257);
  if (width !== undefined && height !== undefined) {
    image.width = width;
    image.height = height;
  }
  image.bitsPerSample = (await one(258)) ?? 1;
  image.samplesPerPixel = (await one(277)) ?? 1;
  const photometric = await one(262);
  const space = photometric === undefined ? undefined : PHOTOMETRIC[photometric];
  if (space !== undefined) image.colorSpace = space;
  const compression = (await one(259)) ?? 1;
  image.compression = COMPRESSION[compression] ?? `number ${String(compression)}`;
  const unit = (await one(296)) ?? 2;
  resolution(image, await one(282), await one(283), unit === 2 ? 1 : unit === 3 ? 2.54 : undefined);
  await exifFrom(bytes, layout, first, reading);
  const xmp = await field(700)?.raw(MAX_BLOCK);
  if (xmp !== undefined) readXmp(words(xmp), reading);
  const iptc = await field(33723)?.raw(MAX_BLOCK);
  if (iptc !== undefined) readIptc(iptc, reading);
  const profile = await field(34675)?.raw(MAX_BLOCK);
  if (profile !== undefined) readProfile(profile, image);
  // Pages: each next directory once, a chain that loops ends there.
  const seen = new Set<number>([layout.first]);
  let next = first.next;
  while (next !== 0 && !seen.has(next) && seen.size < MAX_TIFF_PAGES) {
    seen.add(next);
    const dir = await directory(bytes, next, layout);
    if (dir === undefined) {
      seen.delete(next);
      break;
    }
    next = dir.next;
  }
  image.pages = seen.size;
}

function resolution(
  image: Reading["image"],
  x: number | undefined,
  y: number | undefined,
  perInch: number | undefined,
): void {
  if (perInch === undefined || x === undefined || y === undefined) return;
  const [across, down] = [finite(x * perInch, 2), finite(y * perInch, 2)];
  if (across === undefined || down === undefined || across <= 0 || down <= 0) return;
  image.xResolution = across;
  image.yResolution = down;
}

function damaged(reading: Reading, part: UnreadPart["part"]): void {
  if (!reading.unread.some((u) => u.part === part)) reading.unread.push({ part, why: "damaged" });
}

// ----------------------------------------------------- IPTC, XMP, profiles

const IPTC_TAGS: Readonly<Record<number, string>> = {
  5: "ObjectName",
  25: "Keywords",
  40: "SpecialInstructions",
  55: "DateCreated",
  60: "TimeCreated",
  80: "By-line",
  85: "By-lineTitle",
  90: "City",
  92: "Sub-location",
  95: "Province-State",
  101: "Country",
  103: "OriginalTransmissionReference",
  105: "Headline",
  110: "Credit",
  115: "Source",
  116: "CopyrightNotice",
  118: "Contact",
  120: "Caption-Abstract",
  122: "Writer-Editor",
};
const IPTC_LISTS = new Set([25, 80]);

/** IPTC (IIM record 2) datasets. */
function readIptc(bytes: Uint8Array, reading: Reading): void {
  let at = 0;
  for (let n = 0; n < 2_000 && at + 5 <= bytes.length;) {
    if (bytes[at] !== 0x1c) {
      at++;
      continue;
    }
    n++;
    const length = be16(bytes, at + 3);
    if ((length & 0x8000) !== 0 || at + 5 + length > bytes.length) return;
    const set = bytes[at + 2] ?? 0;
    const name = bytes[at + 1] === 2 ? IPTC_TAGS[set] : undefined;
    if (name !== undefined) {
      const value = words(bytes.subarray(at + 5, at + 5 + length));
      if (IPTC_LISTS.has(set)) reading.iptc.add(name, value);
      else reading.iptc.set(name, value);
    }
    at += 5 + length;
  }
}

/** Photoshop's image resources (a JPEG's APP13, a PSD's own section): IPTC and the resolution. */
function readResources(bytes: Uint8Array, reading: Reading): void {
  let at = 0;
  for (let n = 0; n < 500 && at + 12 <= bytes.length; n++) {
    if (ascii(bytes, at, 4) !== "8BIM") return;
    const id = be16(bytes, at + 4);
    const named = bytes[at + 6] ?? 0;
    let p = at + 6 + ((named + 2) & ~1);
    if (p + 4 > bytes.length) return;
    const size = be32(bytes, p);
    p += 4;
    if (p + size > bytes.length) return;
    const data = bytes.subarray(p, p + size);
    if (id === 0x0404) readIptc(data, reading);
    else if (id === 0x0424) readXmp(words(data), reading);
    else if (id === 0x040f) readProfile(data, reading.image);
    else if (id === 0x03ed && size >= 16 && reading.image.xResolution === undefined) {
      resolution(reading.image, be32(data, 0) / 65536, be32(data, 8) / 65536, 1);
    }
    at = p + size + (size & 1);
  }
}

const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const XMP_NAMES: Readonly<Record<string, string>> = {
  "http://purl.org/dc/elements/1.1/": "dc",
  "http://ns.adobe.com/xap/1.0/": "xmp",
  "http://ns.adobe.com/xap/1.0/rights/": "xmpRights",
  "http://ns.adobe.com/photoshop/1.0/": "photoshop",
  "http://ns.adobe.com/tiff/1.0/": "tiff",
  "http://ns.adobe.com/exif/1.0/": "exif",
  "http://ns.adobe.com/pdf/1.3/": "pdf",
  "http://www.aiim.org/pdfa/ns/id/": "pdfaid",
  "http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/": "Iptc4xmpCore",
  "http://iptc.org/std/Iptc4xmpExt/2008-02-29/": "Iptc4xmpExt",
  "http://creativecommons.org/ns#": "cc",
  "http://ns.adobe.com/exif/1.0/aux/": "aux",
};

function elements(e: XmlElement): XmlElement[] {
  return e.children.filter((c): c is XmlElement => typeof c !== "string");
}

/** The simple values and lists of an XMP packet; structures are left out. */
function readXmp(packet: string, reading: Reading): void {
  const start = packet.indexOf("<rdf:RDF");
  const end = packet.indexOf("</rdf:RDF>", start);
  if (start < 0 || end < 0) return;
  const parsed = parseXml(packet.slice(start, end + "</rdf:RDF>".length));
  if (!parsed.ok) {
    damaged(reading, "embedded");
    return;
  }
  for (const about of elements(parsed.value)) {
    if (about.ns !== RDF || about.name !== "Description") continue;
    for (const a of about.attributes) {
      const prefix = XMP_NAMES[a.ns];
      if (prefix !== undefined) reading.xmp.set(`${prefix}:${a.name}`, a.value);
    }
    for (const e of elements(about)) {
      const prefix = XMP_NAMES[e.ns];
      if (prefix === undefined) continue;
      const name = `${prefix}:${e.name}`;
      const inner = elements(e);
      const list = inner[0];
      if (list === undefined) {
        reading.xmp.set(name, e.children.filter((c) => typeof c === "string").join(""));
      } else if (list.ns === RDF && ["Bag", "Seq", "Alt"].includes(list.name)) {
        const items = elements(list)
          .filter((li) => elements(li).length === 0)
          .map((li) => li.children.filter((c) => typeof c === "string").join(""));
        // An Alt holds one thing in several languages: its first is kept.
        reading.xmp.set(name, list.name === "Alt" ? items[0] : items);
      }
    }
  }
}

/** An ICC profile's description (`desc`), version 2 or 4. */
function readProfile(profile: Uint8Array, image: Reading["image"]): void {
  if (profile.length < 132 || ascii(profile, 36, 4) !== "acsp") return;
  const tags = Math.min(be32(profile, 128), 100);
  for (let i = 0; i < tags && 132 + i * 12 + 12 <= profile.length; i++) {
    const p = 132 + i * 12;
    if (ascii(profile, p, 4) !== "desc") continue;
    const at = be32(profile, p + 4);
    const size = be32(profile, p + 8);
    if (at + size > profile.length || size < 12) return;
    let name: string | undefined;
    if (ascii(profile, at, 4) === "desc") {
      name = tagText(
        words(profile.subarray(at + 12, at + 12 + Math.min(be32(profile, at + 8), size))),
      );
    } else if (ascii(profile, at, 4) === "mluc" && size >= 28) {
      const length = be32(profile, at + 20);
      const from = at + be32(profile, at + 24);
      if (from + length <= profile.length) {
        name = tagText(new TextDecoder("utf-16be").decode(profile.subarray(from, from + length)));
      }
    }
    if (name !== undefined) image.colorProfile = name;
    return;
  }
}

// --------------------------------------------------------------- the images

async function readJpeg(source: Source, reading: Reading): Promise<void> {
  const { image } = reading;
  const profile: Uint8Array[] = [];
  let adobe: number | undefined;
  let components = 0;
  let at = 2;
  for (let n = 0; n < 1_000; n++) {
    const top = await source.bytes(at, 4);
    if (top.length < 4 || top[0] !== 0xff) break;
    const marker = top[1] ?? 0;
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break;
    const length = be16(top, 2);
    if (length < 2) break;
    const frame =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (frame || marker === 0xe0 || marker === 0xe1 || marker === 0xe2 || marker >= 0xed) {
      const data = await source.bytes(at + 4, length - 2);
      if (data.length < length - 2) break;
      if (frame && data.length >= 6) {
        image.bitsPerSample = data[0] ?? 8;
        image.height = be16(data, 1);
        image.width = be16(data, 3);
        components = data[5] ?? 0;
        image.samplesPerPixel = components;
        image.compression =
          marker === 0xc2 ? "JPEG, progressive" : marker === 0xc3 ? "JPEG, lossless" : "JPEG";
      } else if (marker === 0xe0 && ascii(data, 0, 5) === "JFIF\0" && data.length >= 12) {
        const unit = data[7];
        resolution(
          image,
          be16(data, 8),
          be16(data, 10),
          unit === 1 ? 1 : unit === 2 ? 2.54 : undefined,
        );
      } else if (marker === 0xe1 && ascii(data, 0, 6) === "Exif\0\0") {
        await exifBlock(data.subarray(6), reading);
      } else if (marker === 0xe1 && ascii(data, 0, 29) === "http://ns.adobe.com/xap/1.0/\0") {
        readXmp(words(data.subarray(29)), reading);
      } else if (marker === 0xe2 && ascii(data, 0, 12) === "ICC_PROFILE\0") {
        if (profile.length < 64) profile.push(data.subarray(14));
      } else if (marker === 0xed && ascii(data, 0, 14) === "Photoshop 3.0\0") {
        readResources(data.subarray(14), reading);
      } else if (marker === 0xee && ascii(data, 0, 5) === "Adobe" && data.length >= 12) {
        adobe = data[11];
      }
    }
    at += 2 + length;
  }
  if (image.width === undefined) {
    damaged(reading, "image");
    return;
  }
  image.colorSpace =
    components === 1
      ? "greyscale"
      : components === 4
        ? "CMYK"
        : components === 3
          ? adobe === 0
            ? "RGB"
            : "YCbCr"
          : `${String(components)} components`;
  if (profile[0] !== undefined) {
    const whole = new Uint8Array(profile.reduce((sum, p) => sum + p.length, 0));
    let to = 0;
    for (const p of profile) {
      whole.set(p, to);
      to += p.length;
    }
    readProfile(whole, image);
  }
}

async function readPng(source: Source, reading: Reading): Promise<void> {
  const { image } = reading;
  let at = 8;
  for (let n = 0; n < 500; n++) {
    const top = await source.bytes(at, 8);
    if (top.length < 8) break;
    const length = be32(top, 0);
    const type = ascii(top, 4, 4);
    if (type === "IEND") break;
    if (["IHDR", "pHYs", "sRGB", "iCCP", "eXIf", "iTXt"].includes(type) && length <= MAX_BLOCK) {
      const data = await source.bytes(at + 8, length);
      if (data.length < length) break;
      if (type === "IHDR" && length === 13) {
        const kind = data[9] ?? 0;
        image.width = be32(data, 0);
        image.height = be32(data, 4);
        image.bitsPerSample = data[8] ?? 8;
        image.samplesPerPixel = kind === 2 ? 3 : kind === 4 ? 2 : kind === 6 ? 4 : 1;
        image.colorSpace =
          kind === 0 || kind === 4 ? "greyscale" : kind === 3 ? "indexed colour" : "RGB";
        image.compression = "Deflate";
      } else if (type === "pHYs" && length === 9 && data[8] === 1) {
        resolution(image, be32(data, 0), be32(data, 4), 0.0254);
      } else if (type === "sRGB") {
        image.colorProfile = "sRGB";
      } else if (type === "iCCP") {
        const name = tagText(words(data.subarray(0, 80)));
        if (name !== undefined) image.colorProfile = name;
      } else if (type === "eXIf") {
        await exifBlock(data, reading);
      } else if (type === "iTXt" && ascii(data, 0, 18) === "XML:com.adobe.xmp\0") {
        const language = data.indexOf(0, 20);
        const translated = language < 0 ? -1 : data.indexOf(0, language + 1);
        if (data[18] === 0 && translated >= 0) {
          readXmp(words(data.subarray(translated + 1)), reading);
        }
      }
    }
    at += 12 + length;
  }
  if (image.width === undefined) damaged(reading, "image");
}

async function readWebp(source: Source, reading: Reading): Promise<void> {
  const { image } = reading;
  let at = 12;
  for (let n = 0; n < 200; n++) {
    const top = await source.bytes(at, 8);
    if (top.length < 8) break;
    const type = ascii(top, 0, 4);
    const length = le32(top, 4);
    if (type === "VP8X" || type === "VP8L" || type === "VP8 ") {
      const d = await source.bytes(at + 8, 10);
      if (d.length < Math.min(10, length)) break;
      image.bitsPerSample = 8;
      image.samplesPerPixel ??= 3;
      image.colorSpace = "RGB";
      if (type === "VP8X") {
        image.width = le24(d, 4) + 1;
        image.height = le24(d, 7) + 1;
        if (((d[0] ?? 0) & 0x10) !== 0) image.samplesPerPixel = 4;
      } else if (type === "VP8L") {
        image.compression = "WebP, lossless";
        const bits = le32(d, 1);
        image.width ??= (bits & 0x3fff) + 1;
        image.height ??= ((bits >>> 14) & 0x3fff) + 1;
        if (((bits >>> 28) & 1) === 1) image.samplesPerPixel = 4;
      } else {
        image.compression = "WebP, lossy";
        image.width ??= le16(d, 6) & 0x3fff;
        image.height ??= le16(d, 8) & 0x3fff;
      }
    } else if (["EXIF", "XMP ", "ICCP"].includes(type) && length <= MAX_BLOCK) {
      const data = await source.bytes(at + 8, length);
      if (data.length < length) break;
      if (type === "XMP ") readXmp(words(data), reading);
      else if (type === "ICCP") readProfile(data, image);
      else await exifBlock(ascii(data, 0, 6) === "Exif\0\0" ? data.subarray(6) : data, reading);
    }
    at += 8 + length + (length & 1);
  }
  if (image.width === undefined) damaged(reading, "image");
}

/** The boxes of an ISO base media file (JPEG 2000, HEIF, AVIF) between two offsets. */
async function boxes(
  source: Source,
  from: number,
  to: number,
): Promise<{ readonly type: string; readonly start: number; readonly end: number }[]> {
  const out: { type: string; start: number; end: number }[] = [];
  let at = from;
  while (at + 8 <= to && out.length < 200) {
    const top = await source.bytes(at, 16);
    if (top.length < 8) break;
    let size = be32(top, 0);
    let head = 8;
    if (size === 1 && top.length >= 16) {
      size = be32(top, 8) * 2 ** 32 + be32(top, 12);
      head = 16;
    } else if (size === 0) size = to - at;
    if (size < head || at + size > to) break;
    out.push({ type: ascii(top, 4, 4), start: at + head, end: at + size });
    at += size;
  }
  return out;
}

async function readJp2(source: Source, reading: Reading): Promise<void> {
  const { image } = reading;
  const header = (await boxes(source, 0, source.size)).find((b) => b.type === "jp2h");
  if (header !== undefined) {
    for (const box of await boxes(source, header.start, header.end)) {
      const data = await source.bytes(box.start, Math.min(box.end - box.start, 64));
      if (box.type === "ihdr" && data.length >= 14) {
        image.height = be32(data, 0);
        image.width = be32(data, 4);
        image.samplesPerPixel = be16(data, 8);
        if (data[10] !== 255) image.bitsPerSample = ((data[10] ?? 7) & 0x7f) + 1;
        image.compression = "JPEG 2000";
      } else if (box.type === "colr" && data[0] === 1 && data.length >= 7) {
        const space = { 12: "CMYK", 14: "Lab", 16: "RGB", 17: "greyscale", 18: "YCbCr" }[
          be32(data, 3)
        ];
        if (space !== undefined) image.colorSpace = space;
        if (be32(data, 3) === 16) image.colorProfile = "sRGB";
      }
    }
  }
  if (image.width === undefined) damaged(reading, "image");
}

/** HEIF and AVIF: the largest image size named (`ispe`) and its bit depth (`pixi`). */
async function readHeif(source: Source, reading: Reading): Promise<void> {
  const { image } = reading;
  const meta = (await boxes(source, 0, source.size)).find((b) => b.type === "meta");
  const props =
    meta === undefined
      ? undefined
      : (await boxes(source, meta.start + 4, meta.end)).find((b) => b.type === "iprp");
  const all =
    props === undefined
      ? undefined
      : (await boxes(source, props.start, props.end)).find((b) => b.type === "ipco");
  if (all !== undefined) {
    for (const box of await boxes(source, all.start, all.end)) {
      const data = await source.bytes(box.start, Math.min(box.end - box.start, 32));
      if (box.type === "ispe" && data.length >= 12) {
        const [w, h] = [be32(data, 4), be32(data, 8)];
        if (w * h > (image.width ?? 0) * (image.height ?? 0)) {
          image.width = w;
          image.height = h;
        }
      } else if (box.type === "pixi" && data.length >= 6) {
        image.samplesPerPixel ??= data[4] ?? 0;
        image.bitsPerSample ??= data[5] ?? 0;
      }
    }
  }
  if (image.width === undefined) damaged(reading, "image");
}

async function readPsd(source: Source, reading: Reading): Promise<void> {
  const { image } = reading;
  const h = await source.start();
  if (h.length < 34) {
    damaged(reading, "image");
    return;
  }
  image.samplesPerPixel = be16(h, 12);
  image.height = be32(h, 14);
  image.width = be32(h, 18);
  image.bitsPerSample = be16(h, 22);
  const space: Readonly<Record<number, string>> = {
    0: "black and white",
    1: "greyscale",
    2: "indexed colour",
    3: "RGB",
    4: "CMYK",
    7: "multichannel",
    8: "duotone",
    9: "Lab",
  };
  image.colorSpace = space[be16(h, 24)] ?? "unknown";
  const at = 26 + 4 + be32(h, 26);
  const length = be32(await source.bytes(at, 4), 0);
  if (length > 0 && length <= MAX_BLOCK) {
    readResources(await source.bytes(at + 4, length), reading);
  }
}

async function readSmall(source: Source, reading: Reading): Promise<boolean> {
  const { image } = reading;
  const h = await source.start();
  if (ascii(h, 0, 4) === "GIF8" && h.length >= 11) {
    image.width = le16(h, 6);
    image.height = le16(h, 8);
    image.bitsPerSample = ((h[10] ?? 0) & 7) + 1;
    image.samplesPerPixel = 1;
    image.colorSpace = "indexed colour";
    image.compression = "LZW";
    return true;
  }
  if (ascii(h, 0, 2) === "BM" && h.length >= 30) {
    const old = le32(h, 14) === 12;
    image.width = old ? le16(h, 18) : le32(h, 18);
    image.height = old ? le16(h, 20) : Math.abs(le32(h, 22) | 0);
    const bits = le16(h, old ? 24 : 28);
    image.bitsPerSample = bits <= 8 ? bits : bits === 16 ? 5 : 8;
    image.samplesPerPixel = bits <= 8 ? 1 : bits === 32 ? 4 : 3;
    image.colorSpace = bits <= 8 ? "indexed colour" : "RGB";
    if (!old && h.length >= 46) {
      resolution(image, le32(h, 38), le32(h, 42), 0.0254);
    }
    return true;
  }
  if (le32(h, 0) === 0x10000 && h.length >= 22) {
    image.pages = le16(h, 4);
    image.width = 0;
    for (let i = 0; i < Math.min(image.pages, 256) && 6 + i * 16 + 16 <= h.length; i++) {
      const [w, tall] = [h[6 + i * 16] ?? 0, h[7 + i * 16] ?? 0];
      if ((w === 0 ? 256 : w) > image.width) {
        image.width = w === 0 ? 256 : w;
        image.height = tall === 0 ? 256 : tall;
      }
    }
    return true;
  }
  if (ascii(h, 0, 8) === "AT&TFORM") {
    const at = h.length > 24 ? indexOf(h, "INFO") : -1;
    if (at < 0 || at + 16 > h.length) return false;
    image.width = be16(h, at + 8);
    image.height = be16(h, at + 10);
    const dpi = le16(h, at + 14);
    if (dpi > 0) resolution(image, dpi, dpi, 1);
    return true;
  }
  return false;
}

function indexOf(b: Uint8Array, word: string): number {
  for (let at = 0; at + word.length <= Math.min(b.length, 64 * 1024); at++) {
    if (b[at] === word.charCodeAt(0) && ascii(b, at, word.length) === word) return at;
  }
  return -1;
}

async function readImage(source: Source, reading: Reading): Promise<void> {
  const h = await source.start();
  if (h[0] === 0xff && h[1] === 0xd8) return readJpeg(source, reading);
  if (h[0] === 0x89 && ascii(h, 1, 3) === "PNG") return readPng(source, reading);
  if (["II", "MM"].includes(ascii(h, 0, 2)) && tiffLayout(h) !== undefined) {
    return readTiff(source, reading);
  }
  if (ascii(h, 0, 4) === "RIFF" && ascii(h, 8, 4) === "WEBP") return readWebp(source, reading);
  if (ascii(h, 4, 4) === "jP  ") return readJp2(source, reading);
  if (ascii(h, 4, 4) === "ftyp") return readHeif(source, reading);
  if (ascii(h, 0, 4) === "8BPS") return readPsd(source, reading);
  if (!(await readSmall(source, reading))) {
    reading.unread.push({ part: "image", why: "unsupported" });
  }
}

// ---------------------------------------------------------------- recordings

/** A WAVE's or FLAC's sample rate, channels and bits a sample, which media-details leaves out. */
async function soundShape(source: Source): Promise<AudioDetails> {
  const h = await source.start();
  if (ascii(h, 0, 4) === "RIFF" && ascii(h, 8, 4) === "WAVE") {
    let at = 12;
    for (let n = 0; n < 64; n++) {
      const top = await source.bytes(at, 24);
      if (top.length < 8) break;
      if (ascii(top, 0, 4) === "fmt " && top.length === 24) {
        return { channels: le16(top, 10), sampleRate: le32(top, 12), bitsPerSample: le16(top, 22) };
      }
      const length = le32(top, 4);
      at += 8 + length + (length & 1);
    }
  }
  if (ascii(h, 0, 4) === "fLaC" && h.length >= 26 && ((h[4] ?? 1) & 0x7f) === 0) {
    const packed = be32(h, 18);
    return {
      sampleRate: packed >>> 12,
      channels: ((packed >>> 9) & 7) + 1,
      bitsPerSample: ((packed >>> 4) & 31) + 1,
    };
  }
  return {};
}

async function readRecording(
  source: Source,
  reading: Reading,
): Promise<RecordingDetails | undefined> {
  const found = await parseMediaDetails((at, length) => source.bytes(at, length), source.size);
  if (found === undefined) {
    reading.unread.push({ part: "recording", why: "unsupported" });
    return undefined;
  }
  const shape = await soundShape(source);
  const audio: AudioDetails = {
    ...(found.audioCodec === undefined ? {} : { codec: found.audioCodec }),
    ...shape,
  };
  const video: VideoDetails = {
    ...(found.videoCodec === undefined ? {} : { codec: found.videoCodec }),
    ...(found.width === undefined || found.height === undefined
      ? {}
      : { width: found.width, height: found.height }),
  };
  return {
    container: found.container,
    ...(found.durationSeconds === undefined
      ? {}
      : { durationSeconds: finite(found.durationSeconds, 3) ?? 0 }),
    ...(found.bitRate === undefined ? {} : { bitRate: found.bitRate }),
    ...(Object.keys(audio).length === 0 ? {} : { audio }),
    ...(Object.keys(video).length === 0 ? {} : { video }),
  };
}

/** A PDF's version as its first line says; its pages are counted elsewhere (a worker, or Ghostscript). */
async function readPdf(source: Source, reading: Reading): Promise<DocumentDetails> {
  const h = await source.start();
  const version = /%PDF-([0-9]\.[0-9])/.exec(ascii(h, 0, 1024))?.[1];
  if (version === undefined) damaged(reading, "document");
  return version === undefined ? {} : { version };
}

/** What Oculus's own readers find in a file of `mediaType`. */
export async function readTechnical(
  read: ByteReader,
  size: number,
  mediaType: string,
): Promise<TechnicalMetadata> {
  const reading: Reading = {
    image: {},
    exif: new Tags(),
    iptc: new Tags(),
    xmp: new Tags(),
    unread: [],
  };
  const kind = technicalKind(mediaType);
  const source = new Source(read, size);
  let recording: RecordingDetails | undefined;
  let document: DocumentDetails | undefined;
  if (kind !== undefined && size > 0) {
    try {
      if (kind === "image") await readImage(source, reading);
      else if (kind === "recording") recording = await readRecording(source, reading);
      else document = await readPdf(source, reading);
    } catch {
      // What was read before the break is kept.
      damaged(reading, kind);
    }
  }
  const [exif, iptc, xmp] = [reading.exif.group(), reading.iptc.group(), reading.xmp.group()];
  return capped({
    ...(Object.keys(reading.image).length === 0 ? {} : { image: reading.image }),
    ...(document === undefined ? {} : { document }),
    ...(recording === undefined ? {} : { recording }),
    ...(exif === undefined && iptc === undefined && xmp === undefined
      ? {}
      : {
          embedded: {
            ...(exif === undefined ? {} : { exif }),
            ...(iptc === undefined ? {} : { iptc }),
            ...(xmp === undefined ? {} : { xmp }),
          },
        }),
    unread: reading.unread,
  });
}

/** Within `MAX_TECHNICAL_JSON`: what is written in the file is let go first, and said. */
function capped(found: TechnicalMetadata): TechnicalMetadata {
  const size = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
  if (size(found) <= MAX_TECHNICAL_JSON) return Object.freeze(found);
  const { image, document, recording } = found;
  return Object.freeze({
    ...(image === undefined ? {} : { image }),
    ...(document === undefined ? {} : { document }),
    ...(recording === undefined ? {} : { recording }),
    unread: [...found.unread, { part: "embedded" as const, why: "too_large" as const }],
  });
}

// ------------------------------------------------------------ outside tools

type Json = Readonly<Record<string, unknown>>;
const isJson = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

function count(value: unknown, max = 1e12): number | undefined {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) && n > 0 && n <= max ? n : undefined;
}

/** Drops the keys whose value is undefined. */
function known<T extends object>(value: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}

/** One tool's answer: what it found, and how it names itself. */
export interface ToolAnswer {
  readonly reader: string;
  readonly found: Omit<TechnicalMetadata, "unread">;
}

function readerName(name: string, version: unknown): string {
  const v =
    typeof version === "number" ? String(version) : typeof version === "string" ? version : "";
  return /^[0-9A-Za-z][0-9A-Za-z._+~-]{0,39}$/.test(v) ? `${name} ${v}` : name;
}

/** `exiftool -json -G1 -n -` 's answer for one file; undefined when it isn't one. */
export function fromExiftool(json: unknown): ToolAnswer | undefined {
  const top: unknown = Array.isArray(json) ? json[0] : undefined;
  if (!isJson(top) || typeof top["ExifTool:Error"] === "string") return undefined;
  const exif = new Tags();
  const iptc = new Tags();
  const xmp = new Tags();
  for (const [key, value] of Object.entries(top)) {
    const colon = key.indexOf(":");
    if (colon < 0) continue;
    const group = key.slice(0, colon);
    const name = key.slice(colon + 1);
    const plain =
      typeof value === "string" || typeof value === "number"
        ? value
        : Array.isArray(value)
          ? value.filter((v) => typeof v === "string" || typeof v === "number")
          : undefined;
    // Binary values are only said to be there, never shown: left out.
    if (plain === undefined || (typeof plain === "string" && plain.startsWith("(Binary data"))) {
      continue;
    }
    if (group === "IFD0" || group === "ExifIFD") {
      if (!LAYOUT_TAGS.test(name)) exif.set(name, plain);
    } else if (group === "GPS" && !/Ref$|VersionID$/.test(name)) {
      exif.set(name, signedPlace(name, plain, top[`GPS:${name}Ref`]));
    }
    else if (group === "IPTC" && name !== "ApplicationRecordVersion") iptc.set(name, plain);
    else if (group.startsWith("XMP-") && group !== "XMP-x") {
      xmp.set(`${group.slice(4)}:${name}`, plain);
    }
  }
  const first = (...keys: string[]) => keys.map((k) => top[k]).find((v) => v !== undefined);
  const bits = first("File:BitsPerSample", "IFD0:BitsPerSample", "PNG:BitDepth");
  const image = known({
    width: count(first("File:ImageWidth", "IFD0:ImageWidth", "PNG:ImageWidth"), 1e7),
    height: count(first("File:ImageHeight", "IFD0:ImageHeight", "PNG:ImageHeight"), 1e7),
    bitsPerSample: count(typeof bits === "string" ? bits.split(" ")[0] : bits, 128),
    samplesPerPixel: count(first("File:ColorComponents", "IFD0:SamplesPerPixel"), 100),
    colorProfile:
      typeof top["ICC_Profile:ProfileDescription"] === "string"
        ? tagText(top["ICC_Profile:ProfileDescription"])
        : undefined,
  });
  const document = known({
    pages: count(first("PDF:PageCount"), 1e7),
    title: textOf(first("PDF:Title")),
    author: textOf(first("PDF:Author")),
    producer: textOf(first("PDF:Producer")),
    creator: textOf(first("PDF:Creator")),
    ...(top["PDF:Encryption"] === undefined ? {} : { encrypted: true }),
  });
  const embedded = known({ exif: exif.group(), iptc: iptc.group(), xmp: xmp.group() });
  const pdf = top["File:MIMEType"] === "application/pdf";
  return {
    reader: readerName("exiftool", top["ExifTool:ExifToolVersion"]),
    found: {
      ...(!pdf && Object.keys(image).length > 0 ? { image } : {}),
      ...(pdf && Object.keys(document).length > 0 ? { document } : {}),
      ...(Object.keys(embedded).length > 0 ? { embedded } : {}),
    },
  };
}

/**
 * EXIF keeps a place as numbers with no sign, and which side of the line it
 * is on beside them; exiftool's `-n` gives them so. Signed here, as Oculus's
 * own reader has it (S-1702: Texas was in Tibet).
 */
function signedPlace<T>(name: string, value: T, ref: unknown): T | number {
  if (typeof value !== "number") return value;
  const below =
    (/(Latitude|Longitude)$/.test(name) && typeof ref === "string" && /^[SW]/i.test(ref)) ||
    (name === "GPSAltitude" && String(ref) === "1");
  return below ? -Math.abs(value) : value;
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" ? tagText(value) : undefined;
}

/** `ffprobe -print_format json -show_format -show_streams -show_program_version`. */
export function fromFfprobe(json: unknown): ToolAnswer | undefined {
  if (!isJson(json) || !Array.isArray(json.streams)) return undefined;
  const streams = json.streams.filter(isJson);
  const format = isJson(json.format) ? json.format : {};
  // A cover picture inside a sound file is a video stream too: not the film.
  const video = streams.find(
    (s) => s.codec_type === "video" && !(isJson(s.disposition) && s.disposition.attached_pic === 1),
  );
  const audio = streams.find((s) => s.codec_type === "audio");
  if (video === undefined && audio === undefined) return undefined;
  const rate = typeof video?.avg_frame_rate === "string" ? video.avg_frame_rate.split("/") : [];
  const frames = Number(rate[0]) / Number(rate[1] ?? 1);
  const recording = known({
    container: textOf(format.format_long_name),
    durationSeconds: seconds(format.duration) ?? seconds(video?.duration ?? audio?.duration),
    bitRate: count(format.bit_rate),
    audio:
      audio === undefined
        ? undefined
        : known({
            codec: textOf(audio.codec_name),
            sampleRate: count(audio.sample_rate, 1e7),
            channels: count(audio.channels, 1000),
            bitsPerSample: count(audio.bits_per_raw_sample) ?? count(audio.bits_per_sample, 128),
          }),
    video:
      video === undefined
        ? undefined
        : known({
            codec: textOf(video.codec_name),
            width: count(video.width, 1e6),
            height: count(video.height, 1e6),
            frameRate: Number.isFinite(frames) && frames > 0 ? finite(frames, 3) : undefined,
          }),
  });
  const version = isJson(json.program_version) ? json.program_version.version : undefined;
  return { reader: readerName("ffprobe", version), found: { recording } };
}

function seconds(value: unknown): number | undefined {
  const n = count(value, 1e8);
  return n === undefined ? undefined : finite(n, 3);
}

/**
 * One answer laid over another: the tool's values win where it has one, the
 * rest stays. A part the tool read is no longer unread.
 */
export function laidOver(base: TechnicalMetadata, over: ToolAnswer["found"]): TechnicalMetadata {
  const { image, document, recording, embedded } = over;
  const read = (part: UnreadPart["part"]) =>
    (part === "image" && image?.width !== undefined) ||
    (part === "document" && document?.pages !== undefined) ||
    (part === "recording" && recording !== undefined) ||
    (part === "embedded" && embedded !== undefined);
  return capped({
    ...(base.image === undefined && image === undefined
      ? {}
      : { image: { ...base.image, ...image } }),
    ...(base.document === undefined && document === undefined
      ? {}
      : { document: { ...base.document, ...document } }),
    ...(base.recording === undefined && recording === undefined
      ? {}
      : {
          recording: {
            ...base.recording,
            ...recording,
            ...(base.recording?.audio === undefined && recording?.audio === undefined
              ? {}
              : { audio: { ...base.recording?.audio, ...recording?.audio } }),
            ...(base.recording?.video === undefined && recording?.video === undefined
              ? {}
              : { video: { ...base.recording?.video, ...recording?.video } }),
          },
        }),
    ...(base.embedded === undefined && embedded === undefined
      ? {}
      : { embedded: { ...base.embedded, ...embedded } }),
    unread: base.unread.filter((u) => !read(u.part)),
  });
}

/** Says a part couldn't be read, once. */
export function withUnread(found: TechnicalMetadata, unread: UnreadPart): TechnicalMetadata {
  if (found.unread.some((u) => u.part === unread.part)) return found;
  return Object.freeze({ ...found, unread: [...found.unread, unread] });
}
