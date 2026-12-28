/**
 * A PDF's pages for OCR (T-117f, D-442), read apart from pdf-pages.ts
 * by file-job.ts: each page's own text layer, read from its content stream
 * with no outside tool (pdf-lib, MIT, parses the file; the text is put
 * together here), and, for a page with no text, its largest picture written
 * out as an image the OCR engine reads (a JPEG as it is, a CCITT Group 4
 * picture as a one-page TIFF, an 8-bit or 1-bit grey or RGB picture as a
 * PNG). Pictures in other forms (JBIG2, JPEG 2000, colour maps) are left:
 * that page keeps no text.
 *
 * Imports pdf-lib and node built-ins only (from the source, tests run it
 * with type stripping). Bounded: pages, streams (inflated with a cap),
 * operators per page, forms within forms, and each picture's size; the
 * parent caps time and memory. Nothing read is logged.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { deflateSync, inflateSync } from "node:zlib";
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  type PDFObject,
} from "pdf-lib";

export interface PdfLimits {
  readonly maxPages: number;
  readonly maxSide: number;
  readonly maxPixels: number;
}

/** What the parent sends. */
export interface PdfJob {
  readonly path: string;
  /** A private folder for the pictures of pages with no text. */
  readonly outDir: string;
  readonly limits: PdfLimits;
}

/** One page: its text layer's words, or the picture to read, or neither. */
export interface PdfPage {
  readonly page: number;
  readonly text: string;
  /** A picture written to `outDir` when the page has no text of its own. */
  readonly image?: string;
}

export type PdfAnswer =
  | { readonly ok: true; readonly pages: readonly PdfPage[] }
  | { readonly ok: false; readonly code: "unreadable" | "too_large" };

/** The most bytes one stream may inflate to. */
const MAX_STREAM_BYTES = 32 * 1024 * 1024;
/** The most operators read on one page (forms included). */
const MAX_OPERATORS = 2_000_000;
/** How deep forms within forms are followed. */
const MAX_FORM_DEPTH = 4;
/** The most characters one page keeps (the table's limit). */
const MAX_PAGE_TEXT = 100_000;
/** A page with fewer letters or digits than this has no text of its own. */
const MIN_TEXT_CHARACTERS = 3;

// ------------------------------------------------------------- streams

/** A stream's bytes, decoded: Flate with a cap here, the rest by pdf-lib. */
export function streamBytes(stream: PDFObject | undefined): Uint8Array | undefined {
  if (!(stream instanceof PDFRawStream)) return undefined;
  const filter = stream.dict.lookup(PDFName.of("Filter"));
  const filters =
    filter instanceof PDFName
      ? [filter.asString()]
      : filter instanceof PDFArray
        ? filter.asArray().map((f) => (f instanceof PDFName ? f.asString() : "?"))
        : [];
  if (filters.length === 0) return stream.contents;
  if (filters.length === 1 && (filters[0] === "/FlateDecode" || filters[0] === "/Fl")) {
    return inflateSync(stream.contents, { maxOutputLength: MAX_STREAM_BYTES });
  }
  const decoded = decodePDFRawStream(stream).decode();
  if (decoded.length > MAX_STREAM_BYTES) throw new RangeError("stream too large");
  return decoded;
}

// ------------------------------------------------------- content tokens

export type Token =
  | { readonly t: "num"; readonly v: number }
  | { readonly t: "name"; readonly v: string }
  | { readonly t: "str"; readonly v: Uint8Array }
  | { readonly t: "arr"; readonly v: Token[] }
  | { readonly t: "op"; readonly v: string }
  | { readonly t: "dict" };

const WHITE = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37]);

/** Calls `onOp(operator, operands)` for each operator of a content stream. */
export function eachOperator(
  bytes: Uint8Array,
  onOp: (op: string, operands: Token[]) => void,
  budget: { left: number },
): void {
  let i = 0;
  const n = bytes.length;
  const stack: Token[][] = [[]];
  const top = () => stack[stack.length - 1] ?? [];
  while (i < n) {
    const c = bytes[i] ?? 0;
    if (WHITE.has(c)) {
      i++;
      continue;
    }
    if (c === 37) {
      // A comment, to the end of its line.
      while (i < n && bytes[i] !== 10 && bytes[i] !== 13) i++;
      continue;
    }
    if (c === 40) {
      // A literal string: nested brackets and escapes.
      const out: number[] = [];
      let depth = 1;
      i++;
      while (i < n && depth > 0) {
        const b = bytes[i++] ?? 0;
        if (b === 92) {
          const e = bytes[i++] ?? 0;
          const simple: Record<number, number> = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 };
          if (simple[e] !== undefined) out.push(simple[e]);
          else if (e >= 48 && e <= 55) {
            let v = e - 48;
            for (let k = 0; k < 2 && (bytes[i] ?? 0) >= 48 && (bytes[i] ?? 0) <= 55; k++) {
              v = v * 8 + ((bytes[i++] ?? 48) - 48);
            }
            out.push(v & 0xff);
          } else if (e === 13) {
            if (bytes[i] === 10) i++;
          } else if (e !== 10) out.push(e);
        } else if (b === 40) {
          depth++;
          out.push(b);
        } else if (b === 41) {
          depth--;
          if (depth > 0) out.push(b);
        } else out.push(b);
      }
      top().push({ t: "str", v: Uint8Array.from(out) });
      continue;
    }
    if (c === 60 && bytes[i + 1] === 60) {
      // A dictionary (an inline image's or marked content's): its words are skipped.
      let depth = 0;
      while (i < n) {
        if (bytes[i] === 60 && bytes[i + 1] === 60) {
          depth++;
          i += 2;
        } else if (bytes[i] === 62 && bytes[i + 1] === 62) {
          depth--;
          i += 2;
          if (depth === 0) break;
        } else i++;
      }
      top().push({ t: "dict" });
      continue;
    }
    if (c === 60) {
      const end = bytes.indexOf(62, i + 1);
      const stop = end < 0 ? n : end;
      const hex = new TextDecoder("latin1")
        .decode(bytes.subarray(i + 1, stop))
        .replace(/[^0-9a-fA-F]/g, "");
      const padded = hex.length % 2 === 1 ? `${hex}0` : hex;
      const out = new Uint8Array(padded.length / 2);
      for (let k = 0; k < out.length; k++) out[k] = parseInt(padded.slice(k * 2, k * 2 + 2), 16);
      top().push({ t: "str", v: out });
      i = stop + 1;
      continue;
    }
    if (c === 91) {
      stack.push([]);
      i++;
      continue;
    }
    if (c === 93) {
      const arr = stack.length > 1 ? (stack.pop() ?? []) : [];
      top().push({ t: "arr", v: arr });
      i++;
      continue;
    }
    if (c === 47) {
      let j = i + 1;
      while (j < n && !WHITE.has(bytes[j] ?? 0) && !DELIM.has(bytes[j] ?? 0)) j++;
      top().push({ t: "name", v: new TextDecoder("latin1").decode(bytes.subarray(i + 1, j)) });
      i = j;
      continue;
    }
    let j = i;
    while (j < n && !WHITE.has(bytes[j] ?? 0) && !DELIM.has(bytes[j] ?? 0)) j++;
    if (j === i) {
      i++;
      continue;
    }
    const word = new TextDecoder("latin1").decode(bytes.subarray(i, j));
    i = j;
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) {
      top().push({ t: "num", v: Number(word) });
      continue;
    }
    if (word === "ID") {
      // An inline image's bytes, to "EI" between white space.
      while (i < n) {
        if (
          bytes[i] === 69 &&
          bytes[i + 1] === 73 &&
          WHITE.has(bytes[i - 1] ?? 0) &&
          (i + 2 >= n || WHITE.has(bytes[i + 2] ?? 0))
        ) {
          i += 2;
          break;
        }
        i++;
      }
      stack.length = 1;
      stack[0] = [];
      continue;
    }
    if (--budget.left < 0) throw new RangeError("too many operators");
    const operands = stack.length === 1 ? top() : [];
    stack.length = 1;
    stack[0] = [];
    onOp(word, operands);
  }
}

// --------------------------------------------------------------- fonts

/** The two encodings a simple font names whose codes past 127 differ from Latin-1. */
type SimpleEncoding = "windows-1252" | "macintosh";

/** How a font's codes become text. */
interface FontMap {
  /** Bytes per code: 1, or 2 for a composite font. */
  readonly width: 1 | 2;
  /** Codes to text from its ToUnicode map, if any. */
  readonly unicode: Map<number, string> | undefined;
  /** A simple font's own encoding, for the codes its map doesn't hold (default Windows's). */
  readonly encoding?: SimpleEncoding;
}

const ENCODED = new Map<SimpleEncoding, readonly string[]>();

/** What each code of a simple font reads as (S-1722); "" for one that is no character. */
function encoded(name: SimpleEncoding): readonly string[] {
  let table = ENCODED.get(name);
  if (table === undefined) {
    const all = new TextDecoder(name).decode(Uint8Array.from({ length: 256 }, (_, k) => k));
    // One character a code; a control character stands for nothing.
    table = Array.from(all, (c) => (/[\p{Cc}\p{Co}]/u.test(c) ? "" : c));
    ENCODED.set(name, table);
  }
  return table;
}

function hexText(hex: string): string {
  const units: number[] = [];
  for (let k = 0; k + 4 <= hex.length; k += 4) units.push(parseInt(hex.slice(k, k + 4), 16));
  if (hex.length === 2) units.push(parseInt(hex, 16));
  return String.fromCharCode(...units);
}

/** A ToUnicode CMap's `bfchar` and `bfrange` entries (bounded). */
export function readToUnicode(cmap: string): Map<number, string> {
  const map = new Map<number, string>();
  const limit = 65_536;
  for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of (block[1] ?? "").matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) {
      if (map.size >= limit) return map;
      map.set(parseInt(m[1] ?? "0", 16), hexText(m[2] ?? ""));
    }
  }
  for (const block of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    const body = block[1] ?? "";
    for (const m of body.matchAll(
      /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([^\]]*)\])/g,
    )) {
      const lo = parseInt(m[1] ?? "0", 16);
      const hi = Math.min(parseInt(m[2] ?? "0", 16), lo + limit);
      if (m[3] !== undefined) {
        const start = parseInt(m[3], 16);
        const units = m[3].length > 4 ? hexText(m[3]) : undefined;
        for (let code = lo; code <= hi && map.size < limit; code++) {
          map.set(
            code,
            units === undefined
              ? String.fromCharCode(start + code - lo)
              : units.slice(0, -1) +
                  String.fromCharCode(units.charCodeAt(units.length - 1) + code - lo),
          );
        }
      } else {
        const list = [...(m[4] ?? "").matchAll(/<([0-9a-fA-F]*)>/g)];
        list.forEach((d, k) => {
          if (lo + k <= hi && map.size < limit) map.set(lo + k, hexText(d[1] ?? ""));
        });
      }
    }
  }
  return map;
}

/** Whether a simple font says its codes are the Mac's (its encoding, or the one it starts from). */
function macEncoded(font: PDFDict): boolean {
  const encoding = font.lookup(PDFName.of("Encoding"));
  const name = encoding instanceof PDFDict ? encoding.lookup(PDFName.of("BaseEncoding")) : encoding;
  return name instanceof PDFName && name.asString() === "/MacRomanEncoding";
}

function fontMap(font: PDFDict | undefined): FontMap {
  if (font === undefined) return { width: 1, unicode: undefined };
  const subtype = font.lookup(PDFName.of("Subtype"));
  const width = subtype instanceof PDFName && subtype.asString() === "/Type0" ? 2 : 1;
  let unicode: Map<number, string> | undefined;
  try {
    const bytes = streamBytes(font.lookup(PDFName.of("ToUnicode")));
    if (bytes !== undefined) unicode = readToUnicode(new TextDecoder("latin1").decode(bytes));
  } catch {
    unicode = undefined;
  }
  return { width, unicode, ...(macEncoded(font) ? { encoding: "macintosh" as const } : {}) };
}

/** A shown string's text in its font. */
export function decodeShown(bytes: Uint8Array, font: FontMap): string {
  let out = "";
  if (font.width === 2) {
    // A composite font's codes mean nothing without its ToUnicode map.
    if (font.unicode === undefined) return "";
    for (let k = 0; k + 1 < bytes.length; k += 2) {
      out += font.unicode.get(((bytes[k] ?? 0) << 8) | (bytes[k + 1] ?? 0)) ?? "";
    }
    return out;
  }
  // No map: read as Windows's encoding (or the Mac's, when the font says so),
  // which has the curly quotes and dashes Latin-1 lacks (S-1722).
  const table = encoded(font.encoding ?? "windows-1252");
  for (const b of bytes) out += font.unicode?.get(b) ?? table[b] ?? "";
  return out;
}

// ---------------------------------------------------------------- text

function dictOf(value: PDFObject | undefined, doc: PDFDocument): PDFDict | undefined {
  const v = value instanceof PDFRef ? doc.context.lookup(value) : value;
  return v instanceof PDFDict ? v : undefined;
}

/** A PDF's transformation matrix: a, b, c, d, e, f. */
type Matrix = readonly [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
/** `m` applied first, then `n`. */
const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];
/** How deep saved graphics states are kept. */
const MAX_SAVED_STATES = 256;
/** Words this much of the font's size off the line before start a new one; less is a wobble. */
const NEW_LINE = 0.2;

/**
 * A page's or form's text, put together line by line: where each piece of
 * text stands on the page is worked out (S-1722), since a program may write
 * every line as a text block of its own, placed by the block or around it.
 */
function contentText(
  doc: PDFDocument,
  content: Uint8Array,
  resources: PDFDict | undefined,
  depth: number,
  budget: { left: number },
  lines: string[],
  images: { name: string; area: number; stream: PDFRawStream }[],
  start: Matrix = IDENTITY,
): void {
  const fonts = dictOf(resources?.lookup(PDFName.of("Font")), doc);
  const xobjects = dictOf(resources?.lookup(PDFName.of("XObject")), doc);
  const fontCache = new Map<string, FontMap>();
  let font: FontMap = { width: 1, unicode: undefined };
  let fontSize = 1;
  let line = "";
  let ctm = start;
  const saved: { ctm: Matrix; font: FontMap; fontSize: number }[] = [];
  let textLine = IDENTITY;
  /** Placed since the last words shown, and whether a gap goes before the next. */
  let placed = false;
  let gap = false;
  /** Where the last words' line stands, across the way they run. */
  let lastAcross: number | undefined;
  const newLine = () => {
    if (line.trim() !== "") lines.push(line.replace(/\s+/g, " ").trim());
    line = "";
  };
  const show = (s: Uint8Array) => {
    if (placed) {
      const [a, b, c, d, e, f] = times(textLine, ctm);
      const across = (a * f - b * e) / (Math.hypot(a, b) || 1);
      const size = Math.abs(fontSize) * Math.hypot(c, d);
      if (lastAcross !== undefined && Math.abs(across - lastAcross) > NEW_LINE * size) newLine();
      else if (gap && line !== "" && !line.endsWith(" ")) line += " ";
      lastAcross = across;
      placed = false;
      gap = false;
    }
    line += decodeShown(s, font);
  };
  eachOperator(
    content,
    (op, args) => {
      const num = (k: number) => {
        const a = args[k];
        return a?.t === "num" ? a.v : 0;
      };
      switch (op) {
        case "q":
          if (saved.length < MAX_SAVED_STATES) saved.push({ ctm, font, fontSize });
          break;
        case "Q": {
          const before = saved.pop();
          if (before !== undefined) ({ ctm, font, fontSize } = before);
          break;
        }
        case "cm":
          ctm = times([num(0), num(1), num(2), num(3), num(4), num(5)], ctm);
          break;
        case "BT":
          textLine = IDENTITY;
          placed = true;
          gap = true;
          break;
        case "Tf": {
          const name = args[0]?.t === "name" ? args[0].v : "";
          let f = fontCache.get(name);
          if (f === undefined) {
            f = fontMap(dictOf(fonts?.lookup(PDFName.of(name)), doc));
            fontCache.set(name, f);
          }
          font = f;
          fontSize = num(1) || 1;
          break;
        }
        case "Td":
        case "TD":
          textLine = times([1, 0, 0, 1, num(0), num(1)], textLine);
          placed = true;
          if (num(0) > 0) gap = true;
          break;
        case "Tm":
          textLine = [num(0), num(1), num(2), num(3), num(4), num(5)];
          placed = true;
          gap = true;
          break;
        case "T*":
          newLine();
          break;
        case "Tj":
          if (args[0]?.t === "str") show(args[0].v);
          break;
        case "'":
          newLine();
          if (args[0]?.t === "str") show(args[0].v);
          break;
        case '"':
          newLine();
          if (args[2]?.t === "str") show(args[2].v);
          break;
        case "TJ":
          if (args[0]?.t === "arr") {
            for (const part of args[0].v) {
              if (part.t === "str") show(part.v);
              // A gap wider than a fifth of the font's size reads as a space.
              else if (part.t === "num" && part.v < -200 && !line.endsWith(" ")) line += " ";
            }
          }
          break;
        case "Do": {
          const name = args[0]?.t === "name" ? args[0].v : "";
          const ref = xobjects?.get(PDFName.of(name));
          const target = ref instanceof PDFRef ? doc.context.lookup(ref) : ref;
          if (!(target instanceof PDFRawStream)) break;
          const sub = target.dict.lookup(PDFName.of("Subtype"));
          const kind = sub instanceof PDFName ? sub.asString() : "";
          if (kind === "/Image") {
            const w = target.dict.lookup(PDFName.of("Width"));
            const h = target.dict.lookup(PDFName.of("Height"));
            if (w instanceof PDFNumber && h instanceof PDFNumber) {
              images.push({ name, area: w.asNumber() * h.asNumber(), stream: target });
            }
          } else if (kind === "/Form" && depth < MAX_FORM_DEPTH) {
            newLine();
            const bytes = streamBytes(target);
            if (bytes !== undefined) {
              const own = dictOf(target.dict.lookup(PDFName.of("Resources")), doc) ?? resources;
              const placing = target.dict.lookup(PDFName.of("Matrix"));
              const m =
                placing instanceof PDFArray
                  ? placing.asArray().map((v) => (v instanceof PDFNumber ? v.asNumber() : 0))
                  : [];
              const own6: Matrix =
                m.length === 6
                  ? [m[0] ?? 1, m[1] ?? 0, m[2] ?? 0, m[3] ?? 1, m[4] ?? 0, m[5] ?? 0]
                  : IDENTITY;
              contentText(doc, bytes, own, depth + 1, budget, lines, images, times(own6, ctm));
            }
          }
          break;
        }
        default:
          break;
      }
    },
    budget,
  );
  newLine();
}

/** Text as a page keeps it: composed, no control characters, within the limit. */
function plainText(text: string): string {
  return (
    text
      .normalize("NFC")
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
      .slice(0, MAX_PAGE_TEXT)
      .replace(/[\ud800-\udbff]$/, "")
  );
}

// ------------------------------------------------------------ pictures

/** A PNG of 8-bit or 1-bit grey or 8-bit RGB rows (no filter, then deflated). */
export function pngOf(
  width: number,
  height: number,
  bits: 1 | 8,
  channels: 1 | 3,
  raw: Uint8Array,
): Uint8Array | undefined {
  const rowBytes = Math.ceil((width * bits * channels) / 8);
  if (raw.length < rowBytes * height) return undefined;
  const rows = new Uint8Array((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) {
    rows.set(raw.subarray(y * rowBytes, (y + 1) * rowBytes), y * (rowBytes + 1) + 1);
  }
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const h = new DataView(ihdr.buffer);
  h.setUint32(0, width);
  h.setUint32(4, height);
  ihdr[8] = bits;
  ihdr[9] = channels === 3 ? 2 : 0;
  const parts = [
    Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

let CRC_TABLE: Uint32Array | undefined;
function crc32(bytes: Uint8Array): number {
  if (CRC_TABLE === undefined) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const b of bytes) crc = (CRC_TABLE[(crc ^ b) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** A one-page TIFF around CCITT Group 4 data (as the PDF stores it). */
export function tiffOfG4(
  width: number,
  height: number,
  data: Uint8Array,
  blackIs1: boolean,
): Uint8Array {
  const tags: [number, number, number][] = [
    [256, 4, width],
    [257, 4, height],
    [258, 3, 1],
    [259, 3, 4],
    // PDF's default (BlackIs1 false) is 0 for black: WhiteIsZero is 1 for black.
    [262, 3, blackIs1 ? 1 : 0],
    [273, 4, 0],
    [277, 3, 1],
    [278, 4, height],
    [279, 4, data.length],
  ];
  const ifdAt = 8;
  const dataAt = ifdAt + 2 + tags.length * 12 + 4;
  const out = new Uint8Array(dataAt + data.length);
  const dv = new DataView(out.buffer);
  out.set([0x49, 0x49, 42, 0], 0);
  dv.setUint32(4, ifdAt, true);
  dv.setUint16(ifdAt, tags.length, true);
  tags.forEach(([tag, type, value], k) => {
    const e = ifdAt + 2 + k * 12;
    dv.setUint16(e, tag, true);
    dv.setUint16(e + 2, type, true);
    dv.setUint32(e + 4, 1, true);
    if (tag === 273) dv.setUint32(e + 8, dataAt, true);
    else if (type === 3) dv.setUint16(e + 8, value, true);
    else dv.setUint32(e + 8, value, true);
  });
  dv.setUint32(ifdAt + 2 + tags.length * 12, 0, true);
  out.set(data, dataAt);
  return out;
}

/** A page picture as a file the OCR engine reads, or undefined for a form it can't. */
export function pictureFile(
  stream: PDFRawStream,
  doc: PDFDocument,
  limits: PdfLimits,
): { readonly ext: string; readonly bytes: Uint8Array } | "too_large" | undefined {
  const d = stream.dict;
  const w = d.lookup(PDFName.of("Width"));
  const h = d.lookup(PDFName.of("Height"));
  if (!(w instanceof PDFNumber) || !(h instanceof PDFNumber)) return undefined;
  const width = w.asNumber();
  const height = h.asNumber();
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > limits.maxSide ||
    height > limits.maxSide ||
    width * height > limits.maxPixels
  ) {
    return "too_large";
  }
  const filter = d.lookup(PDFName.of("Filter"));
  const names =
    filter instanceof PDFName
      ? [filter.asString()]
      : filter instanceof PDFArray
        ? filter.asArray().map((f) => (f instanceof PDFName ? f.asString() : "?"))
        : [];
  const last = names.at(-1);
  if (last === "/DCTDecode" || last === "/DCT") {
    if (names.length !== 1) return undefined;
    return { ext: "jpg", bytes: stream.contents };
  }
  if (last === "/CCITTFaxDecode" || last === "/CCF") {
    if (names.length !== 1) return undefined;
    const parms = dictOf(d.lookup(PDFName.of("DecodeParms")), doc);
    const k = parms?.lookup(PDFName.of("K"));
    if (!(k instanceof PDFNumber) || k.asNumber() >= 0) return undefined; // Group 4 only
    const black = parms?.lookup(PDFName.of("BlackIs1"));
    return {
      ext: "tif",
      bytes: tiffOfG4(width, height, stream.contents, black?.toString() === "true"),
    };
  }
  if (names.length > 1 || (last !== undefined && last !== "/FlateDecode" && last !== "/Fl")) {
    return undefined;
  }
  const parms = dictOf(d.lookup(PDFName.of("DecodeParms")), doc);
  const predictor = parms?.lookup(PDFName.of("Predictor"));
  if (predictor instanceof PDFNumber && predictor.asNumber() > 1) return undefined;
  const bpc = d.lookup(PDFName.of("BitsPerComponent"));
  const bits = bpc instanceof PDFNumber ? bpc.asNumber() : 0;
  const space = d.lookup(PDFName.of("ColorSpace"));
  const spaceName = space instanceof PDFName ? space.asString() : "";
  const channels =
    spaceName === "/DeviceGray" || spaceName === "/G"
      ? 1
      : spaceName === "/DeviceRGB" || spaceName === "/RGB"
        ? 3
        : 0;
  if (channels === 0 || (bits !== 8 && !(bits === 1 && channels === 1))) return undefined;
  const raw = streamBytes(stream);
  if (raw === undefined) return undefined;
  const png = pngOf(width, height, bits, channels, raw);
  return png === undefined ? undefined : { ext: "png", bytes: png };
}

// ---------------------------------------------------------------- pages

/** Reads a PDF's pages: their own text, else a picture to read (written to `outDir`). */
export async function readPdf(bytes: Uint8Array, job: Omit<PdfJob, "path">): Promise<PdfAnswer> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, {
      ignoreEncryption: true,
      updateMetadata: false,
      throwOnInvalidObject: false,
    });
  } catch {
    return { ok: false, code: "unreadable" };
  }
  const leaves = doc.getPages();
  if (leaves.length === 0) return { ok: false, code: "unreadable" };
  if (leaves.length > job.limits.maxPages) return { ok: false, code: "too_large" };
  const pages: PdfPage[] = [];
  let tooLarge = false;
  for (const [index, leaf] of leaves.entries()) {
    const number = index + 1;
    const lines: string[] = [];
    const images: { name: string; area: number; stream: PDFRawStream }[] = [];
    try {
      const contents = leaf.node.Contents();
      const streams =
        contents instanceof PDFArray
          ? contents.asArray().map((c) => (c instanceof PDFRef ? doc.context.lookup(c) : c))
          : [contents];
      const parts: Uint8Array[] = [];
      for (const s of streams) {
        const b = s instanceof PDFStream ? streamBytes(s) : undefined;
        if (b !== undefined) parts.push(b, Uint8Array.of(10));
      }
      const content = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
      let at = 0;
      for (const p of parts) {
        content.set(p, at);
        at += p.length;
      }
      contentText(doc, content, leaf.node.Resources(), 0, { left: MAX_OPERATORS }, lines, images);
    } catch {
      // A page that can't be read keeps no text; the others still can.
    }
    const text = plainText(lines.join("\n"));
    if ((text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= MIN_TEXT_CHARACTERS) {
      pages.push({ page: number, text });
      continue;
    }
    const largest = images.sort((a, b) => b.area - a.area)[0];
    let picture: ReturnType<typeof pictureFile>;
    try {
      picture = largest === undefined ? undefined : pictureFile(largest.stream, doc, job.limits);
    } catch {
      picture = undefined;
    }
    // A picture past the limits (a map folded into a report) leaves its own page
    // without text, never the others (S-1723).
    if (picture === "too_large") tooLarge = true;
    if (picture === undefined || picture === "too_large") {
      pages.push({ page: number, text: "" });
      continue;
    }
    const file = join(job.outDir, `page-${String(number)}.${picture.ext}`);
    writeFileSync(file, picture.bytes, { mode: 0o600, flag: "wx" });
    pages.push({ page: number, text: "", image: file });
  }
  if (tooLarge && pages.every((p) => p.text === "" && p.image === undefined)) {
    return { ok: false, code: "too_large" };
  }
  return { ok: true, pages };
}

/** One PDF's pages, for file-job.ts. */
export async function runJob(job: PdfJob): Promise<PdfAnswer> {
  try {
    return await readPdf(readFileSync(job.path), job);
  } catch {
    return { ok: false, code: "unreadable" };
  }
}

if (parentPort !== null) {
  const port = parentPort;
  void runJob(workerData as PdfJob).then((answer) => {
    port.postMessage(answer);
  });
}
