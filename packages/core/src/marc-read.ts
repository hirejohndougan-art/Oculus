/**
 * Reading MARC 21 (T-135b, D-325): one bibliographic record, as MARCXML or
 * ISO 2709 (`.mrc`, UTF-8), read into the finding-aid model, the reverse of
 * T-135a's crosswalk, so the EAD import (its dry run, drafts only, never
 * overwriting, the original kept and scanned) can make the records.
 *
 * Safe on any input: MARCXML through `parseXml` (no DTD, no entities beyond
 * XML's own, size and depth limits); ISO 2709 by its directory, every
 * length and offset checked against the bytes. One record a file: a file of
 * many records is refused (`one_record_only`). MARC-8 (leader position 9
 * blank) is read only when every byte is ASCII.
 *
 * Nothing is dropped silently: a field Oculus has no place for becomes a
 * note headed with its tag ("MARC 024"), and `notices` lists those tags.
 * Local notes (590) become staff-only notes, as T-135a writes staff-only
 * values; so do a library's own fields (59X, 9XX), its holdings (841-878)
 * and every subfield MARC calls nonpublic (S-1810).
 */
import type {
  EadAccessElement,
  EadAccessPoint,
  EadDate,
  EadExtent,
  EadLanguage,
  EadLink,
  EadName,
  EadNameElement,
  EadNote,
  EadNoteKind,
  EadUnit,
  FindingAid,
} from "./ead-model.js";
import { MAX_EAD_TEXT_LENGTH } from "./ead-model.js";
import { issue, type Issue, type Validated } from "./issues.js";
import { LANGUAGE_CODES, MARCXML_NAMESPACE, marcText, type MarcRecord } from "./marc-export.js";
import type { ArchivalLevel } from "./records.js";
import { webUrlProblem } from "./templates.js";
import { parseXml, type XmlElement } from "./xml-tree.js";
import { writeEad } from "./ead-write.js";

/** The largest MARC file read, in bytes (a record is at most 99,999 in ISO 2709). */
export const MAX_MARC_FILE_BYTES = 4 * 2 ** 20;
/** The most fields one record may have. */
export const MAX_MARC_FIELDS = 2_000;

export interface MarcRead {
  readonly findingAid: FindingAid;
  /** Tags with no place in Oculus, kept as notes headed with their tag; and other warnings. */
  readonly notices: readonly Issue[];
}

const SUBFIELD = 0x1f;
const FIELD_END = 0x1e;
const RECORD_END = 0x1d;

function fail<T>(code: string, message: string): Validated<T> {
  return { ok: false, issues: [issue([], code, message)] };
}

function ascii(bytes: Uint8Array, from: number, to: number): string {
  let s = "";
  for (let i = from; i < to; i++) s += String.fromCharCode(bytes[i] ?? 0);
  return s;
}

/** An ISO 2709 record: leader, directory, fields, every length checked. */
function readIso2709(bytes: Uint8Array): Validated<MarcRecord> {
  if (bytes.byteLength < 26) return fail("not_marc", "This isn't a MARC record.");
  const leader = ascii(bytes, 0, 24);
  if (!/^\d{5}[ -~]{7}\d{5}[ -~]{3}4500$/.test(leader)) {
    return fail("not_marc", "This isn't a MARC record: its leader can't be read.");
  }
  const length = Number(leader.slice(0, 5));
  const base = Number(leader.slice(12, 17));
  if (length !== bytes.byteLength) {
    if (length < bytes.byteLength && bytes[length - 1] === RECORD_END) {
      // Anything after the first record but whitespace means more records.
      for (let i = length; i < bytes.byteLength; i++) {
        const b = bytes[i];
        if (b !== 0x0a && b !== 0x0d && b !== 0x20) {
          return fail(
            "one_record_only",
            "This file holds more than one record; import one at a time.",
          );
        }
      }
    } else {
      return fail("not_marc", "The record's length doesn't match the file.");
    }
  }
  if (
    base < 25 ||
    base > length ||
    bytes[base - 1] !== FIELD_END ||
    bytes[length - 1] !== RECORD_END
  ) {
    return fail("not_marc", "The record's directory can't be read.");
  }
  const utf8 = leader[9] === "a";
  if (!utf8) {
    for (let i = 0; i < length; i++) {
      if ((bytes[i] ?? 0) > 0x7f) {
        return fail(
          "marc8_not_read",
          "This record is in MARC-8, which Oculus doesn't read. Save it as UTF-8 (MARC 21 with Unicode) and try again.",
        );
      }
    }
  }
  const directory = ascii(bytes, 24, base - 1);
  if (directory.length % 12 !== 0 || directory.length / 12 > MAX_MARC_FIELDS) {
    return fail("not_marc", "The record's directory can't be read.");
  }
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const control: { tag: string; value: string }[] = [];
  const data: {
    tag: string;
    ind1: string;
    ind2: string;
    subfields: { code: string; value: string }[];
  }[] = [];
  // No two fields share bytes: a directory pointing many entries at one
  // field would make a small file read as a huge one (the review).
  const spans: [number, number][] = [];
  for (let i = 0; i < directory.length; i += 12) {
    const entry = directory.slice(i, i + 12);
    const at = base + Number(entry.slice(7, 12));
    spans.push([at, at + Number(entry.slice(3, 7))]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < spans.length; i++) {
    if ((spans[i]?.[0] ?? 0) < (spans[i - 1]?.[1] ?? 0)) {
      return fail("not_marc", "The record's directory points two fields at the same bytes.");
    }
  }
  for (let i = 0; i < directory.length; i += 12) {
    const entry = directory.slice(i, i + 12);
    if (!/^[0-9A-Za-z]{3}\d{9}$/.test(entry))
      return fail("not_marc", "The record's directory can't be read.");
    const tag = entry.slice(0, 3);
    const size = Number(entry.slice(3, 7));
    const start = base + Number(entry.slice(7, 12));
    const end = start + size;
    if (size < 1 || end > length - 1 || bytes[end - 1] !== FIELD_END) {
      return fail("not_marc", `Field ${tag} runs past the record.`);
    }
    let text: string;
    try {
      text = decoder.decode(bytes.subarray(start, end - 1));
    } catch {
      return fail("not_marc", `Field ${tag} isn't valid UTF-8.`);
    }
    if (/^00\d$/.test(tag)) {
      control.push({ tag, value: text });
      continue;
    }
    const parts = text.split(String.fromCharCode(SUBFIELD));
    const indicators = parts[0] ?? "";
    const subfields = parts
      .slice(1)
      .filter((p) => p.length > 0)
      .map((p) => ({ code: p.slice(0, 1), value: p.slice(1) }));
    data.push({
      tag,
      ind1: indicators[0] ?? " ",
      ind2: indicators[1] ?? " ",
      subfields,
    });
  }
  return { ok: true, value: { leader, controlFields: control, dataFields: data } };
}

function attr(el: XmlElement, name: string): string | undefined {
  return el.attributes.find((a) => a.name === name && a.ns === "")?.value;
}

function textOf(el: XmlElement): string {
  return el.children.map((c) => (typeof c === "string" ? c : textOf(c))).join("");
}

/** MARCXML: a `record`, or a `collection` of exactly one. */
function readMarcXml(bytes: Uint8Array): Validated<MarcRecord> {
  const parsed = parseXml(bytes);
  if (!parsed.ok) return parsed;
  const root = parsed.value;
  if (root.ns !== MARCXML_NAMESPACE && root.ns !== "") {
    return fail("not_marc", "This XML file isn't MARCXML.");
  }
  let record: XmlElement | undefined;
  if (root.name === "record") record = root;
  else if (root.name === "collection") {
    const records = root.children.filter(
      (c): c is XmlElement => typeof c !== "string" && c.name === "record",
    );
    if (records.length !== 1) {
      return records.length === 0
        ? fail("not_marc", "This MARCXML file holds no record.")
        : fail("one_record_only", "This file holds more than one record; import one at a time.");
    }
    record = records[0];
  }
  if (record === undefined) return fail("not_marc", "This XML file isn't MARCXML.");
  return recordFromXml(record);
}

/** One MARCXML `record` element read. */
export function recordFromXml(record: XmlElement): Validated<MarcRecord> {
  let leader = "";
  const control: { tag: string; value: string }[] = [];
  const data: {
    tag: string;
    ind1: string;
    ind2: string;
    subfields: { code: string; value: string }[];
  }[] = [];
  for (const child of record.children) {
    if (typeof child === "string" || child.ns !== record.ns) continue;
    if (control.length + data.length >= MAX_MARC_FIELDS) {
      return fail("not_marc", "This record has too many fields.");
    }
    if (child.name === "leader") leader = textOf(child);
    else if (child.name === "controlfield") {
      control.push({ tag: attr(child, "tag") ?? "", value: textOf(child) });
    } else if (child.name === "datafield") {
      data.push({
        tag: attr(child, "tag") ?? "",
        ind1: attr(child, "ind1") ?? " ",
        ind2: attr(child, "ind2") ?? " ",
        subfields: child.children
          .filter((c): c is XmlElement => typeof c !== "string" && c.name === "subfield")
          .map((s) => ({ code: attr(s, "code") ?? "", value: textOf(s) })),
      });
    }
  }
  return { ok: true, value: { leader, controlFields: control, dataFields: data } };
}

/** The most records `readMarcRecords` reads from one file. */
export const MAX_MARC_RECORDS = 2_000;

/**
 * Every bibliographic record in a file (T-149c, D-477): a MARCXML `record`
 * or `collection`, or ISO 2709 records one after another (whitespace
 * between them allowed), each read as `readMarcRecord` reads one, each
 * answered on its own so one bad record doesn't stop the rest. The file
 * itself refused (empty, too large, not MARC, more than `MAX_MARC_RECORDS`)
 * answers as a whole. An ISO 2709 record whose length can't be read ends
 * the reading there, with that record's refusal last.
 */
export function readMarcRecords(bytes: Uint8Array): Validated<readonly Validated<MarcRecord>[]> {
  if (bytes.byteLength === 0) return fail("not_marc", "The file is empty.");
  if (bytes.byteLength > MAX_MARC_FILE_BYTES) {
    return fail("file_too_large", "A MARC file can be at most 4 MB.");
  }
  let i = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3;
  const space = (b: number | undefined) => b === 0x09 || b === 0x0a || b === 0x0d || b === 0x20;
  while (i < bytes.byteLength && space(bytes[i])) i++;
  const tooMany = () =>
    fail<readonly Validated<MarcRecord>[]>(
      "too_many_records",
      `A file can hold at most ${String(MAX_MARC_RECORDS)} records; split it.`,
    );
  if (bytes[i] === 0x3c) {
    const parsed = parseXml(bytes);
    if (!parsed.ok) return parsed;
    const root = parsed.value;
    if (root.ns !== MARCXML_NAMESPACE && root.ns !== "") {
      return fail("not_marc", "This XML file isn't MARCXML.");
    }
    if (root.name === "record") return { ok: true, value: [recordFromXml(root)] };
    if (root.name !== "collection") return fail("not_marc", "This XML file isn't MARCXML.");
    const records = root.children.filter(
      (c): c is XmlElement => typeof c !== "string" && c.name === "record" && c.ns === root.ns,
    );
    if (records.length === 0) return fail("not_marc", "This MARCXML file holds no record.");
    if (records.length > MAX_MARC_RECORDS) return tooMany();
    return { ok: true, value: records.map((r) => recordFromXml(r)) };
  }
  const out: Validated<MarcRecord>[] = [];
  while (i < bytes.byteLength) {
    if (out.length >= MAX_MARC_RECORDS) return tooMany();
    const head = ascii(bytes, i, Math.min(i + 5, bytes.byteLength));
    const length = /^\d{5}$/.test(head) ? Number(head) : 0;
    if (length < 26 || i + length > bytes.byteLength) {
      if (out.length === 0) return fail("not_marc", "This isn't a MARC file.");
      out.push(
        fail("not_marc", "This record's length can't be read; the rest of the file wasn't read."),
      );
      break;
    }
    out.push(readIso2709(bytes.subarray(i, i + length)));
    i += length;
    while (i < bytes.byteLength && space(bytes[i])) i++;
  }
  if (out.length === 0) return fail("not_marc", "This isn't a MARC file.");
  return { ok: true, value: out };
}

/** A MARC record from a file, MARCXML or ISO 2709. */
export function readMarcRecord(bytes: Uint8Array): Validated<MarcRecord> {
  if (bytes.byteLength === 0) return fail("not_marc", "The file is empty.");
  if (bytes.byteLength > MAX_MARC_FILE_BYTES) {
    return fail("file_too_large", "A MARC file can be at most 4 MB.");
  }
  let i = 0;
  // A UTF-8 byte order mark, then whitespace.
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3;
  while (i < bytes.byteLength && [0x09, 0x0a, 0x0d, 0x20].includes(bytes[i] ?? 0)) i++;
  return bytes[i] === 0x3c ? readMarcXml(bytes) : readIso2709(bytes.subarray(i));
}

// ---------------------------------------------------------------------------
// The reverse crosswalk

type Field = MarcRecord["dataFields"][number];

/** One line of text, cut to what the model takes; undefined when empty. */
/** Set while a record is read: whether any text had to be cut. */
const reading = { cut: false };

function textWasCut(): boolean {
  return reading.cut;
}

function clean(text: string | undefined): string | undefined {
  if (text === undefined) return undefined;
  let value = marcText(text);
  if (value.length > MAX_EAD_TEXT_LENGTH) {
    reading.cut = true;
    value = value.slice(0, MAX_EAD_TEXT_LENGTH).trim();
  }
  return value === "" ? undefined : value;
}

/** ISBD's closing punctuation off a heading or title. */
function bare(text: string | undefined): string | undefined {
  const value = clean(text);
  return value === undefined
    ? undefined
    : clean(value.replace(/\s*[/:;,=]\s*$/, "").replace(/(?<![A-Z])\.$/, ""));
}

function subs(field: Field, codes: string): string[] {
  return field.subfields.filter((s) => codes.includes(s.code)).map((s) => s.value);
}

function first(field: Field, code: string): string | undefined {
  return field.subfields.find((s) => s.code === code)?.value;
}

/** A URI or authority number: one token. */
function token(text: string | undefined): string | undefined {
  const value = clean(text);
  return value === undefined || /\s/.test(value) || value.length > 1000 ? undefined : value;
}

/** A vocabulary code EAD's `@source` can hold. */
function source(text: string | undefined): string | undefined {
  const value = token(text);
  return value !== undefined && /^[\p{L}\p{N}._:-]+$/u.test(value) ? value : undefined;
}

/** A date without the punctuation that ends its field: "1916-1981." is "1916-1981", "n.d." stays. */
function dateText(text: string): string | undefined {
  return clean(
    clean(text)
      ?.replace(/\s*[/:;,]$/, "")
      .replace(/(?<=\d)\.$/, ""),
  );
}

/** "1900-1950" or "1900" as EAD's normal form. */
function normal(text: string): string | undefined {
  const m = /^(?:circa\s+|ca\.\s*)?(\d{4})(?:\s*[-–]\s*(\d{4}))?$/i.exec(text.trim());
  if (m === null) return undefined;
  return m[2] === undefined ? m[1] : `${m[1] ?? ""}/${m[2]}`;
}

/** Codes `LANGUAGE_CODES` gives one language for, but which stand for many: read as what they say. */
const LANGUAGE_GROUPS: readonly (readonly [string, string])[] = [
  ["nai", "North American Indian languages"],
  ["sgn", "Sign languages"],
];

/** 008's kinds of date (position 6) whose two dates are the ends of one span. */
const SPAN_DATES = "cdikmqu";

/** The date or dates in 008, by the kind it says they are; a reprint's or a copyright date isn't an end. */
function dateFrom008(f008: string): EadDate | undefined {
  const [kind, from, to] = [f008.slice(6, 7), f008.slice(7, 11), f008.slice(11, 15)];
  if (!/^\d{4}$/.test(from)) return undefined;
  if (SPAN_DATES.includes(kind) && /^\d{4}$/.test(to) && to > from) {
    // 9999: still being added to. EDTF's open range, which the import reads.
    return to === "9999"
      ? { text: `${from}/..`, type: "inclusive" }
      : { text: `${from}-${to}`, normal: `${from}/${to}`, type: "inclusive" };
  }
  return { text: from, normal: from, type: "inclusive" };
}

/**
 * A field that is a library's own (59X, 9XX) or its holdings (841 to 878,
 * but for its location and links): prices, barcodes and notes for staff, in
 * places no standard names. Never public by itself.
 */
function isLibraryOwn(tag: string): boolean {
  if (/^(?:59|9)/.test(tag)) return true;
  const n = Number(tag);
  return n >= 841 && n <= 878 && tag !== "852" && tag !== "856";
}

const NOTE_FOR_TAG: Readonly<Record<string, EadNoteKind>> = {
  "500": "odd",
  "506": "accessrestrict",
  "524": "prefercite",
  "530": "altformavail",
  "535": "originalsloc",
  "538": "phystech",
  "540": "userestrict",
  "541": "acqinfo",
  "545": "bioghist",
  "555": "otherfindaid",
  "561": "custodhist",
  "581": "bibliography",
  "583": "appraisal",
  "584": "accruals",
};

/** Tags read into a place of their own (or deliberately left out: cataloguing data). */
const HANDLED = new Set([
  "035",
  "040",
  "041",
  "049",
  "050",
  "090",
  "092",
  "099",
  "100",
  "110",
  "111",
  "245",
  "300",
  "351",
  "520",
  "544",
  "546",
  "590",
  "600",
  "610",
  "611",
  "630",
  "650",
  "651",
  "653",
  "655",
  "656",
  "657",
  "700",
  "710",
  "711",
  "720",
  "852",
  "856",
  ...Object.keys(NOTE_FOR_TAG),
]);

function nameOf(field: Field): EadName | undefined {
  const tag = field.tag.slice(1);
  let element: EadNameElement;
  let parts: string[];
  if (field.tag === "720") {
    element = "name";
    parts = subs(field, "a");
  } else if (tag === "00") {
    element = field.ind1 === "3" ? "famname" : "persname";
    parts = subs(field, "abcdq");
  } else {
    element = "corpname";
    parts = subs(field, "abcdn");
  }
  const label = bare(parts.join(" "));
  if (label === undefined) return undefined;
  const identifier = token(first(field, "0")) ?? token(first(field, "1"));
  const role = bare(first(field, "e"));
  return {
    element,
    label,
    ...(identifier === undefined ? {} : { identifier }),
    ...(identifier?.includes("id.loc.gov/authorities/names") === true ? { source: "lcnaf" } : {}),
    ...(role === undefined ? {} : { role }),
  };
}

const ACCESS_FOR_TAG: Readonly<Record<string, EadAccessElement>> = {
  "600": "persname",
  "610": "corpname",
  "611": "corpname",
  "630": "title",
  "650": "subject",
  "651": "geogname",
  "653": "subject",
  "655": "genreform",
  "656": "occupation",
  "657": "function",
};

function accessOf(field: Field): EadAccessPoint | undefined {
  let element = ACCESS_FOR_TAG[field.tag];
  if (element === undefined) return undefined;
  if (field.tag === "600" && field.ind1 === "3") element = "famname";
  const head = subs(
    field,
    field.tag === "600" ? "abcdq" : field.tag.startsWith("61") ? "abcdn" : "a",
  ).join(" ");
  const label = bare(
    [bare(head) ?? "", ...subs(field, "vxyz")].filter((p) => p.trim() !== "").join("--"),
  );
  if (label === undefined) return undefined;
  const identifier = token(first(field, "0"));
  const vocabulary =
    field.ind2 === "0"
      ? field.tag.startsWith("6") && ["600", "610", "611"].includes(field.tag)
        ? "lcnaf"
        : "lcsh"
      : field.ind2 === "7"
        ? source(first(field, "2"))
        : undefined;
  return {
    element,
    label,
    ...(identifier === undefined ? {} : { identifier }),
    ...(vocabulary === undefined ? {} : { source: vocabulary }),
  };
}

function note(
  kind: EadNoteKind,
  field: Field,
  codes: string,
  head?: string,
  internal = false,
): EadNote | undefined {
  const text = clean(subs(field, codes).join(" "));
  if (text === undefined) return undefined;
  return { kind, paragraphs: [text], internal, ...(head === undefined ? {} : { head }) };
}

/** Every subfield's text of a field Oculus has no place for, as one line. */
function wholeText(field: Field): string | undefined {
  return clean(field.subfields.map((s) => s.value).join(" "));
}

/**
 * The finding aid of one MARC record: its top unit only (a collection,
 * `c`; a file, `d`; anything else an item). Refused only when the record
 * has no title at all.
 */
export function findingAidFromMarc(record: MarcRecord): Validated<MarcRead> {
  reading.cut = false;
  const notices: Issue[] = [];
  const fields = record.dataFields;
  const byTag = (tag: string): Field[] => fields.filter((f) => f.tag === tag);
  const title245 = byTag("245")[0];
  const title = bare(title245 === undefined ? undefined : subs(title245, "abnp").join(" "));
  if (title === undefined) {
    return fail(
      "no_title",
      "This record has no title (245), so there is nothing to call the unit.",
    );
  }
  const levelCode = record.leader[7];
  const level: ArchivalLevel =
    levelCode === "c" ? "collection" : levelCode === "d" ? "file" : "item";

  const f008 = record.controlFields.find((c) => c.tag === "008")?.value ?? "";
  const dates: EadDate[] = [];
  if (title245 !== undefined) {
    for (const f of subs(title245, "f")) {
      // T-135a joins dates with ", "; a date like "March 3, 1901" stays whole.
      const split = f.split(/\s*,\s*/);
      const parts = split.every((p) =>
        /^(?:\d{4}(?:\s*[-–]\s*\d{4})?|undated|n\.d\.)$/i.test(p.trim()),
      )
        ? split
        : [f];
      for (const part of parts) {
        const text = dateText(part);
        if (text === undefined) continue;
        const n = normal(text);
        dates.push({ text, type: "inclusive", ...(n === undefined ? {} : { normal: n }) });
      }
    }
    for (const g of subs(title245, "g")) {
      const text = dateText(g.replace(/^\s*bulk\s*/i, ""));
      if (text === undefined) continue;
      const n = normal(text);
      dates.push({ text, type: "bulk", ...(n === undefined ? {} : { normal: n }) });
    }
  }
  if (dates.length === 0) {
    const date = dateFrom008(f008);
    if (date !== undefined) dates.push(date);
  }

  const extents: EadExtent[] = [];
  for (const f of byTag("300")) {
    const text = clean(subs(f, "afc").join(" "));
    if (text !== undefined) extents.push({ text });
  }

  const creators: EadName[] = [];
  for (const tag of ["100", "110", "111", "700", "710", "711", "720"]) {
    for (const f of byTag(tag)) {
      const name = nameOf(f);
      if (name !== undefined) creators.push(name);
    }
  }

  const languages: EadLanguage[] = [];
  const extraNotes: EadNote[] = [];
  const names = new Map([
    ...[...LANGUAGE_CODES].map(
      ([name, code]) => [code, name.replace(/\b\w/g, (x) => x.toUpperCase())] as const,
    ),
    ...LANGUAGE_GROUPS,
  ]);
  const addLanguage = (code: string): void => {
    if (!languages.some((l) => l.code === code)) {
      languages.push({ label: names.get(code) ?? code, code });
    }
  };
  for (const f of byTag("041")) {
    for (const code of subs(f, "a")) {
      const c = clean(code)?.toLowerCase();
      // Before 2002 several codes ran together in one subfield ("engfre").
      if (c === undefined || !/^(?:[a-z]{3})+$/.test(c)) continue;
      for (const one of c.match(/.{3}/g) ?? []) addLanguage(one);
    }
  }
  const from041 = languages.length > 0;
  for (const f of byTag("546")) {
    const text = clean(subs(f, "ab").join(" "));
    if (text === undefined) continue;
    if (!from041) languages.push({ label: text.replace(/\.$/, "") });
    else {
      // Codes came from 041; the note's words (other languages, scripts) stay a note.
      const codesSay = languages.map((l) => l.label).join(", ");
      if (text.replace(/\.$/, "") !== codesSay) {
        // (pushed below, with the other notes)
        extraNotes.push({ kind: "odd", head: "Language", paragraphs: [text], internal: false });
      }
    }
  }

  // Most records name their one language only here.
  const language008 = f008.slice(35, 38);
  if (
    languages.length === 0 &&
    /^[a-z]{3}$/.test(language008) &&
    !["und", "zxx", "mul", "mis"].includes(language008)
  ) {
    addLanguage(language008);
  }

  const identifiers: string[] = [];
  for (const tag of ["099", "090", "092", "050"]) {
    for (const f of byTag(tag)) {
      const id = clean(subs(f, "ab").join(" "));
      if (id !== undefined && !identifiers.includes(id)) identifiers.push(id);
    }
  }

  const notes: EadNote[] = [];
  const abstracts: string[] = [];
  const add = (n: EadNote | undefined): void => {
    if (n !== undefined) notes.push(n);
  };
  for (const f of fields) {
    const kind = NOTE_FOR_TAG[f.tag];
    if (kind !== undefined) {
      // First indicator 0 on 541, 561 and 583 is MARC's "private": staff-only.
      const isPrivate = ["541", "561", "583"].includes(f.tag) && f.ind1 === "0";
      // 541 $h (purchase price) and 583 $x (nonpublic note) are staff-only always.
      const hidden = f.tag === "541" ? "h" : f.tag === "583" ? "x" : "";
      const codes = "abcdefghijklmnopqrstuvwxyz3".replace(hidden, "");
      add(note(kind, f, codes, undefined, isPrivate));
      if (hidden !== "") {
        add(note(kind, f, hidden, f.tag === "541" ? "Purchase price" : "Nonpublic note", true));
      }
      continue;
    }
    switch (f.tag) {
      case "351":
        add(note("arrangement", f, "abc"));
        break;
      case "520":
        if (f.ind1 === "3") {
          const text = clean(subs(f, "ab").join(" "));
          if (text !== undefined) abstracts.push(text);
        } else add(note("scopecontent", f, "ab"));
        break;
      case "544":
        add(note(f.ind1 === "0" ? "separatedmaterial" : "relatedmaterial", f, "abcden"));
        break;
      case "590": {
        // T-135a writes staff-only values here, "Staff only (label): text".
        const text = clean(subs(f, "a").join(" "));
        if (text === undefined) break;
        const m = /^Staff only(?: \(([^)]{1,200})\))?: (.*)$/s.exec(text);
        notes.push({
          kind: "odd",
          internal: true,
          head: m?.[1] ?? "Local note",
          paragraphs: [m?.[2] ?? text],
        });
        break;
      }
      default:
        if (!HANDLED.has(f.tag) && !/^00\d$/.test(f.tag)) {
          const text = wholeText(f);
          if (text !== undefined) {
            notes.push({
              kind: "odd",
              head: `MARC ${f.tag}`,
              paragraphs: [text],
              internal: isLibraryOwn(f.tag),
            });
            notices.push(
              issue(
                [f.tag],
                "kept_as_note",
                `Field ${f.tag} has no place of its own, so it is kept as a note.`,
              ),
            );
          }
        }
    }
  }

  const accessPoints: EadAccessPoint[] = [];
  for (const f of fields) {
    // 653 holds one keyword in each $a, however many it has.
    const each =
      f.tag === "653"
        ? f.subfields.filter((s) => s.code === "a").map((s) => ({ ...f, subfields: [s] }))
        : [f];
    for (const one of each) {
      const point = accessOf(one);
      if (point !== undefined) accessPoints.push(point);
    }
  }

  const links: EadLink[] = [];
  for (const f of byTag("856")) {
    for (const url of subs(f, "u")) {
      const u = token(url);
      if (u === undefined || webUrlProblem(u) !== undefined) {
        notices.push(
          issue(["856"], "link_left_out", "A link that isn't a web address was left out."),
        );
        continue;
      }
      const label = clean(first(f, "3") ?? first(f, "z") ?? first(f, "y"));
      links.push({ url: u, ...(label === undefined ? {} : { label }) });
    }
  }

  const repository = clean(byTag("852").flatMap((f) => subs(f, "a"))[0]);
  // Subfields of fields read above that have no place of their own: kept as
  // notes headed with the tag and codes, never dropped (the review).
  const READ: Readonly<Record<string, string>> = {
    "245": "abnpfg6",
    "300": "afc",
    "100": "abcdqe01",
    "700": "abcdqe01",
    "110": "abcdne01",
    "710": "abcdne01",
    "111": "abcdne01",
    "711": "abcdne01",
    "720": "ae",
    "041": "a",
    "520": "ab",
    "351": "abc",
    "544": "abcden",
    "852": "a",
    "856": "u3zy",
    "099": "ab",
    "090": "ab",
    "092": "ab",
    "050": "ab",
    // Subjects: vocabularies, authority numbers and a library's own $9 aren't words to keep.
    "600": "abcdqvxyz012456789",
    "610": "abcdnvxyz012456789",
    "611": "abcdnvxyz012456789",
    "630": "avxyz012456789",
    "650": "avxyz012456789",
    "651": "avxyz012456789",
    "653": "a012456789",
    "655": "avxyz012456789",
    "656": "avxyz012456789",
    "657": "avxyz012456789",
  };
  for (const f of fields) {
    const read = READ[f.tag];
    if (read === undefined) continue;
    const seconds = f.tag === "245" && f !== title245;
    const left = f.subfields.filter((s) => seconds || !read.includes(s.code));
    // $x is MARC's nonpublic note on a location and on a link. A location
    // with one is staff-only whole; a link's other parts aren't.
    const hidden = f.tag === "852" || f.tag === "856" ? left.filter((s) => s.code === "x") : [];
    const groups =
      hidden.length === 0 || f.tag === "852"
        ? [{ rest: left, internal: hidden.length > 0 }]
        : [
            { rest: left.filter((s) => s.code !== "x"), internal: false },
            { rest: hidden, internal: true },
          ];
    let kept = false;
    for (const { rest, internal } of groups) {
      const text = clean(rest.map((s) => s.value).join(" "));
      if (text === undefined) continue;
      kept = true;
      const codes = [...new Set(rest.map((s) => s.code))].join("");
      extraNotes.push({
        kind: "odd",
        head: `MARC ${f.tag} ${codes}`.trim(),
        paragraphs: [text],
        internal,
      });
    }
    if (!kept) continue;
    notices.push(
      issue(
        [f.tag],
        "kept_as_note",
        `Part of field ${f.tag} has no place of its own, so it is kept as a note.`,
      ),
    );
  }
  notes.push(...extraNotes);
  const unit: EadUnit = {
    level,
    internal: false,
    identifiers,
    title,
    dates,
    extents,
    creators,
    languages,
    ...(repository === undefined ? {} : { repository }),
    containers: [],
    physicalLocations: [],
    abstracts,
    notes,
    accessPoints,
    links,
    children: [],
  };
  const id = clean(record.controlFields.find((c) => c.tag === "001")?.value);
  if (textWasCut()) {
    notices.push(
      issue(
        [],
        "text_cut",
        `Text longer than ${String(MAX_EAD_TEXT_LENGTH)} characters was cut to fit.`,
      ),
    );
  }
  return {
    ok: true,
    value: {
      findingAid: {
        header: {
          ...(id === undefined || /\s/.test(id) ? {} : { id }),
          title,
          notes: ["Made from a MARC 21 record by Oculus."],
        },
        archdesc: unit,
      },
      notices,
    },
  };
}

/**
 * A MARC file as an EAD 2002 file for the EAD import (T-135b): the same
 * bytes for the same record, so importing it twice is noticed as the EAD
 * import notices a file imported before.
 */
export function marcToEad(
  bytes: Uint8Array,
): Validated<{ xml: string; notices: readonly Issue[] }> {
  const record = readMarcRecord(bytes);
  if (!record.ok) return record;
  const read = findingAidFromMarc(record.value);
  if (!read.ok) return read;
  // EAD 2002 leaves the time out of the file, so the bytes depend on the record alone.
  const written = writeEad(read.value.findingAid, {
    version: "ead2002",
    generatedAt: "2026-01-01T00:00:00Z",
  });
  if (!written.ok) return written;
  return {
    ok: true,
    value: { xml: written.value.xml, notices: [...read.value.notices, ...written.value.warnings] },
  };
}
