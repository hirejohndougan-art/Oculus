/**
 * MARC 21 for a collection-level record (T-135a, D-291): the top unit of a
 * finding aid as one bibliographic record, so a collection or fonds can go
 * into library catalogues such as WorldCat.
 *
 * Pure mapping, no reading. The caller gives the finding aid `findingAidFromUnits`
 * made (only its top unit is used) and says for whom the file is, as the
 * EAD export does:
 *
 * - **public**: the finding aid came from the public reader, so it holds
 *   only what the site shows. A staff-only value (`internal`) is refused
 *   outright, so a caller's mistake fails closed; physical locations and
 *   containers are never written, whatever the model holds.
 * - **staff**: staff-only notes and physical locations become local notes
 *   (590), each headed "Staff only", never a public note field.
 *
 * The mapping follows the DACS-to-MARC crosswalk (DACS 2nd ed., appendix;
 * the MARC 21 Format for Bibliographic Data): 245 title with $f inclusive
 * and $g bulk dates, 300 extent, 1XX/7XX creators with $e role and $0 URI,
 * 351 arrangement, 506 access, 520 scope and content (and 520 3 abstracts),
 * 524 preferred citation, 530 other formats, 535 originals, 538 technical
 * access, 540 use, 541 acquisition, 544 related and separated material,
 * 545 biographical or historical note, 555 other finding aids, 561
 * custodial history, 581 publications, 583 appraisal and processing, 584
 * accruals, 500 other notes, 041/546 languages, 6XX access points with
 * their vocabulary and URI, 856 links (and the public finding aid's own
 * address, 856 42). Leader: mixed materials (p), collection (c), archival
 * control (a), UTF-8 (a).
 *
 * `writeMarcXml` writes MARCXML (the MARC 21 slim schema); `writeMarc21`
 * writes ISO 2709 (`.mrc`), UTF-8.
 */
import type {
  EadAccessPoint,
  EadDate,
  EadExtent,
  EadName,
  EadNote,
  EadNoteKind,
  EadUnit,
  FindingAid,
} from "./ead-model.js";
import { issue, type Issue, type Validated } from "./issues.js";

export type MarcAudience = "public" | "staff";

export interface MarcSubfield {
  readonly code: string;
  readonly value: string;
}

export interface MarcDataField {
  readonly tag: string;
  readonly ind1: string;
  readonly ind2: string;
  readonly subfields: readonly MarcSubfield[];
}

export interface MarcControlField {
  readonly tag: string;
  readonly value: string;
}

/** One MARC 21 bibliographic record. The leader's lengths are filled in when written. */
export interface MarcRecord {
  readonly leader: string;
  readonly controlFields: readonly MarcControlField[];
  readonly dataFields: readonly MarcDataField[];
}

export interface MarcExportOptions {
  readonly audience: MarcAudience;
  /** The record's own ID: 001. */
  readonly recordId: string;
  /** When the file was made, ISO 8601 with a time (`2026-12-07T15:00:00Z`): 005 and 008. */
  readonly generatedAt: string;
  /** The organization's ISIL or MARC code (EAD settings' `agencyCode`): 003 and 040. */
  readonly agencyCode?: string;
  /** The public finding aid's address (public exports): 555 and 856 42. */
  readonly findingAidUrl?: string;
}

export interface MarcExport {
  readonly record: MarcRecord;
  /** Values left out or shortened, and why. */
  readonly notices: readonly Issue[];
}

/** A field's data in ISO 2709 is at most 9,999 bytes; notes longer than this are cut into pieces. */
const MAX_PIECE_BYTES = 8_000;
/** An ISO 2709 record is at most 99,999 bytes. */
export const MAX_MARC_RECORD_BYTES = 99_999;

const SUBFIELD = "\u001f";
const FIELD_END = "\u001e";
const RECORD_END = "\u001d";

/** What each note kind becomes. `head` notes keep their heading in front of the text. */
const NOTE_FIELDS: Readonly<
  Record<EadNoteKind, { tag: string; ind1: string; code: string; head?: true }>
> = {
  accessrestrict: { tag: "506", ind1: " ", code: "a" },
  accruals: { tag: "584", ind1: " ", code: "a" },
  acqinfo: { tag: "541", ind1: " ", code: "a" },
  altformavail: { tag: "530", ind1: " ", code: "a" },
  appraisal: { tag: "583", ind1: " ", code: "a" },
  arrangement: { tag: "351", ind1: " ", code: "b" },
  bibliography: { tag: "581", ind1: " ", code: "a" },
  bioghist: { tag: "545", ind1: " ", code: "a" },
  custodhist: { tag: "561", ind1: " ", code: "a" },
  fileplan: { tag: "500", ind1: " ", code: "a", head: true },
  odd: { tag: "500", ind1: " ", code: "a", head: true },
  originalsloc: { tag: "535", ind1: "1", code: "a" },
  otherfindaid: { tag: "555", ind1: "8", code: "a" },
  phystech: { tag: "538", ind1: " ", code: "a", head: true },
  prefercite: { tag: "524", ind1: " ", code: "a" },
  processinfo: { tag: "583", ind1: " ", code: "a", head: true },
  relatedmaterial: { tag: "544", ind1: "1", code: "n" },
  scopecontent: { tag: "520", ind1: "2", code: "a" },
  separatedmaterial: { tag: "544", ind1: "0", code: "n" },
  userestrict: { tag: "540", ind1: " ", code: "a" },
};

/** Vocabularies the second indicator names itself (Library of Congress): 0; any other is 7 with $2. */
const LC_SOURCES: ReadonlySet<string> = new Set(["lcsh", "lcnaf", "naf"]);

/** Text fit for a MARC subfield: no control characters (the delimiters among them), one line. */
export function marcText(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f-\u009f￾￿]/g, " ")
      .replace(/[\ud800-\udfff]/g, (c, i: number, s: string) => {
        // Keep only well-formed surrogate pairs.
        const code = c.charCodeAt(0);
        if (code <= 0xdbff) {
          const next = s.charCodeAt(i + 1);
          return next >= 0xdc00 && next <= 0xdfff ? c : "";
        }
        const prev = s.charCodeAt(i - 1);
        return prev >= 0xd800 && prev <= 0xdbff ? c : "";
      })
      .replace(/\s+/g, " ")
      .trim()
  );
}

const ENCODER = new TextEncoder();

/**
 * A control field's text: control characters become spaces, but spaces are
 * kept as they are, since 008's values sit at fixed positions.
 */
function controlText(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f-\u009f\ud800-\udfff\ufffe\uffff]/g, " ");
}

/** ISO 639-2/B codes for language names a catalog is likely to hold (MARC import reads them back, T-135b). */
export const LANGUAGE_CODES: ReadonlyMap<string, string> = new Map([
  ["english", "eng"],
  ["spanish", "spa"],
  ["french", "fre"],
  ["german", "ger"],
  ["italian", "ita"],
  ["portuguese", "por"],
  ["dutch", "dut"],
  ["czech", "cze"],
  ["polish", "pol"],
  ["slovak", "slo"],
  ["latin", "lat"],
  ["greek", "gre"],
  ["russian", "rus"],
  ["ukrainian", "ukr"],
  ["swedish", "swe"],
  ["norwegian", "nor"],
  ["danish", "dan"],
  ["finnish", "fin"],
  ["icelandic", "ice"],
  ["irish", "gle"],
  ["welsh", "wel"],
  ["hungarian", "hun"],
  ["croatian", "hrv"],
  ["serbian", "srp"],
  ["slovenian", "slv"],
  ["romanian", "rum"],
  ["turkish", "tur"],
  ["hebrew", "heb"],
  ["yiddish", "yid"],
  ["arabic", "ara"],
  ["chinese", "chi"],
  ["japanese", "jpn"],
  ["korean", "kor"],
  ["vietnamese", "vie"],
  ["tagalog", "tgl"],
  ["filipino", "fil"],
  ["hindi", "hin"],
  ["urdu", "urd"],
  ["persian", "per"],
  ["thai", "tha"],
  ["lithuanian", "lit"],
  ["latvian", "lav"],
  ["estonian", "est"],
  ["bulgarian", "bul"],
  ["american sign language", "sgn"],
  ["choctaw", "cho"],
  ["cherokee", "chr"],
  ["navajo", "nav"],
  ["comanche", "nai"],
  ["creoles and pidgins, french-based", "cpf"],
  ["no linguistic content", "zxx"],
  ["multiple languages", "mul"],
]);

/**
 * A language's ISO 639-2/B code: the code given; a label that is a code or
 * an id.loc.gov language address; or a known name. Undefined otherwise.
 */
export function languageCode(code: string | undefined, label: string): string | undefined {
  if (code !== undefined && /^[a-z]{3}$/.test(code)) return code;
  const text = label.trim().toLowerCase();
  if (/^[a-z]{3}$/.test(text) && [...LANGUAGE_CODES.values()].includes(text)) return text;
  const uri = /id\.loc\.gov\/vocabulary\/languages\/([a-z]{3})$/.exec(text);
  if (uri !== null) return uri[1];
  return LANGUAGE_CODES.get(text);
}

function bytes(text: string): number {
  return ENCODER.encode(text).byteLength;
}

/** Text cut into pieces of at most `MAX_PIECE_BYTES`, at spaces where it can. */
function pieces(text: string): string[] {
  const out: string[] = [];
  let rest = text;
  while (bytes(rest) > MAX_PIECE_BYTES) {
    // Characters, not bytes: back off until the piece fits.
    let end = Math.min(rest.length, MAX_PIECE_BYTES);
    while (end > 0 && bytes(rest.slice(0, end)) > MAX_PIECE_BYTES) end -= 64;
    const space = rest.lastIndexOf(" ", end);
    let cut = space > end / 2 ? space : end;
    // Never split a surrogate pair.
    const code = rest.charCodeAt(cut - 1);
    if (code >= 0xd800 && code <= 0xdbff) cut -= 1;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest !== "") out.push(rest);
  return out;
}

function field(
  tag: string,
  ind1: string,
  ind2: string,
  subfields: readonly (readonly [string, string | undefined])[],
): MarcDataField | undefined {
  const kept: MarcSubfield[] = [];
  for (const [code, value] of subfields) {
    if (value === undefined) continue;
    const text = marcText(value);
    if (text !== "") kept.push({ code, value: text });
  }
  return kept.length === 0 ? undefined : { tag, ind1, ind2, subfields: kept };
}

/** A year from an EAD normal date part (`1920`, `1920-05`, `1920-05-01`), or undefined. */
function year(part: string | undefined): { year: string; rough: boolean } | undefined {
  // EDTF: a year, month or day, perhaps with ~ ? % (rough) or X digits (unknown, `u` in MARC).
  const m =
    part === undefined ? null : /^([\dX]{4})(?:-[\dX]{2}(?:-[\dX]{2})?)?([~?%]?)$/.exec(part);
  if (m === null) return undefined;
  const digits = m[1] ?? "";
  return { year: digits.replace(/X/g, "u"), rough: m[2] !== "" || digits.includes("X") };
}

/** A date as people read it: an EDTF range `1900/1950` as `1900-1950`, open ends left open. */
function dateText(text: string): string {
  if (!/^[\dX?~%.-]*\/[\dX?~%.-]*$/.test(text)) return text;
  const [from = "", to = ""] = text.split("/");
  const end = (s: string): string => (s === ".." ? "" : s);
  return `${end(from)}-${end(to)}`;
}

/** 008 for mixed materials: 40 characters. */
function field008(generatedAt: string, dates: readonly EadDate[], language: string): string {
  const entered = generatedAt.slice(2, 4) + generatedAt.slice(5, 7) + generatedAt.slice(8, 10);
  // Every date that isn't a bulk date: the earliest start and the latest end.
  const spans = dates
    .filter((d) => d.type !== "bulk")
    .map((d) => (d.normal ?? "").split("/"))
    .map(([from, to]) => ({
      from: year(from),
      to: to === undefined ? year(from) : year(to),
      open: to === ".." || to === "",
    }))
    .filter((s) => s.from !== undefined);
  let type = "n";
  let date1 = "uuuu";
  let date2 = "uuuu";
  const first = spans[0];
  if (first?.from !== undefined) {
    const starts = spans.map((s) => s.from?.year ?? "uuuu").sort();
    const ends = spans.map((s) => (s.open ? "uuuu" : (s.to?.year ?? "uuuu"))).sort();
    date1 = starts[0] ?? "uuuu";
    const last = spans.some((s) => s.open) ? "uuuu" : (ends[ends.length - 1] ?? "uuuu");
    const rough = spans.some((s) => s.from?.rough === true || s.to?.rough === true);
    if (last !== date1 || spans.some((s) => s.open)) {
      // A range: inclusive dates (q when either end is uncertain).
      type = rough ? "q" : "i";
      date2 = last;
    } else {
      type = rough ? "q" : "s";
      date2 = rough ? date1 : "    ";
    }
  }
  const out =
    entered +
    type +
    date1 +
    date2 +
    "xx " + // 15-17 place: unknown
    " ".repeat(5) + // 18-22 undefined for mixed materials
    " " + // 23 form of item
    " ".repeat(11) + // 24-34 undefined
    language + // 35-37
    " " + // 38 modified record
    "d"; // 39 cataloging source: other
  return out;
}

function extentText(extent: EadExtent): string {
  return "text" in extent ? extent.text : `${extent.quantity} ${extent.unit}`;
}

/**
 * Words that mark an organization's name. Creators from a record come as
 * `name`, of no stated kind (the creators field holds a term, not an agent
 * record), so a name with one of these is written as a corporate name (110,
 * 710) and any other as a personal name (100, 700), its authority URI kept.
 * When creators link agent records (T-138), their own kind decides (S-238).
 */
const CORPORATE =
  /\b(?:society|company|co\.?|corporation|corp\.?|inc\.?|ltd\.?|llc|association|church|school|university|college|department|club|bank|museum|library|committee|board|council|county|city|state|united states|government|office|bureau|commission|agency|institute|foundation|hospital|railroad|railway|lodge|union|league|federation|chamber|newspaper|press|archives|parish|diocese|congregation|post|district|navy|army|guard)\b/i;

/** The kind a `name` creator is written as. */
function nameKind(name: EadName): "persname" | "corpname" | "famname" {
  if (name.element !== "name") return name.element;
  const label = name.label.trim();
  // "Smith family", "Smith (Family)": a family.
  if (/\bfamily\)?$/i.test(label)) return "famname";
  // "Dickinson, City of"; "Galveston, Houston and Henderson Railroad": places
  // or partners in a list, which only looks like an inverted name.
  if (
    /, (?:city|town|village|county|state) of$/i.test(label) ||
    (/, .+ (?:and|&) /i.test(label) && CORPORATE.test(label.slice(label.indexOf(",") + 1)))
  ) {
    return "corpname";
  }
  // "Church, Frederic Edwin, 1826-1900": an inverted personal name, whatever the surname.
  if (
    /^[\p{L}'’.-]+(?: [\p{L}'’.-]+)?, [\p{Lu}]/u.test(label) &&
    !/,\s*(?:inc|ltd|llc|co)\b/i.test(label)
  ) {
    return "persname";
  }
  return CORPORATE.test(label) ? "corpname" : "persname";
}

/** 1XX / 7XX for a creator, with $e role and $0 authority URI. */
function nameField(name: EadName, main: boolean): MarcDataField | undefined {
  const role: readonly [string, string | undefined] = ["e", name.role];
  const uri: readonly [string, string | undefined] = ["0", name.identifier];
  switch (nameKind(name)) {
    case "persname":
      return field(main ? "100" : "700", "1", " ", [["a", name.label], role, uri]);
    case "famname":
      return field(main ? "100" : "700", "3", " ", [["a", name.label], role, uri]);
    case "corpname":
      return field(main ? "110" : "710", "2", " ", [["a", name.label], role, uri]);
  }
}

/** The second indicator and $2 for a vocabulary. */
function thesaurus(source: string | undefined): {
  ind2: string;
  two: string | undefined;
} {
  const s = source?.toLowerCase();
  if (s !== undefined && LC_SOURCES.has(s)) return { ind2: "0", two: undefined };
  if (s !== undefined && s !== "") return { ind2: "7", two: source };
  return { ind2: "4", two: undefined };
}

function subjectField(point: EadAccessPoint): MarcDataField | undefined {
  const { ind2, two } = thesaurus(point.source);
  const tail: (readonly [string, string | undefined])[] = [
    ["2", two],
    ["0", point.identifier],
  ];
  switch (point.element) {
    case "subject":
      return field("650", " ", ind2, [["a", point.label], ...tail]);
    case "persname":
      return field("600", "1", ind2, [["a", point.label], ...tail]);
    case "famname":
      return field("600", "3", ind2, [["a", point.label], ...tail]);
    case "corpname":
      return field("610", "2", ind2, [["a", point.label], ...tail]);
    case "geogname":
      return field("651", " ", ind2, [["a", point.label], ...tail]);
    case "title":
      return field("630", "0", ind2, [["a", point.label], ...tail]);
    case "genreform":
      // 655 has no "source not specified": no vocabulary is 7 with "local".
      return ind2 === "4"
        ? field("655", " ", "7", [
            ["a", point.label],
            ["2", "local"],
            ["0", point.identifier],
          ])
        : field("655", " ", ind2, [["a", point.label], ...tail]);
    case "occupation":
    case "function": {
      const tag = point.element === "occupation" ? "656" : "657";
      // 656 and 657 take only a named vocabulary (7 and $2).
      return two === undefined && ind2 !== "0"
        ? field("653", " ", " ", [["a", point.label]])
        : field(tag, " ", "7", [
            ["a", point.label],
            ["2", two ?? point.source],
          ]);
    }
    case "name":
      return field("653", " ", " ", [["a", point.label]]);
  }
}

function noteFields(note: EadNote): MarcDataField[] {
  const spec = NOTE_FIELDS[note.kind];
  const out: MarcDataField[] = [];
  const texts = note.paragraphs.map((p) => marcText(p)).filter((p) => p !== "");
  if (texts.length === 0) return out;
  if (spec.head === true && note.head !== undefined && marcText(note.head) !== "") {
    texts[0] = `${marcText(note.head)}: ${texts[0] ?? ""}`;
  }
  for (const text of texts) {
    for (const piece of pieces(text)) {
      const made = field(spec.tag, spec.ind1, " ", [[spec.code, piece]]);
      if (made !== undefined) out.push(made);
    }
  }
  return out;
}

/** A staff-only value as a 590 local note, headed "Staff only". */
function staffNotes(label: string | undefined, paragraphs: readonly string[]): MarcDataField[] {
  const out: MarcDataField[] = [];
  // Every field says it, so none can be mistaken for a public note.
  const head = `Staff only${label === undefined ? "" : ` (${label})`}: `;
  for (const p of paragraphs) {
    const text = marcText(p);
    if (text === "") continue;
    for (const piece of pieces(text)) {
      const made = field("590", " ", " ", [["a", head + piece]]);
      if (made !== undefined) out.push(made);
    }
  }
  return out;
}

/** An agency code as MARC wants it: a US ISIL (`US-TxDHS`) is the MARC code after `US-`. */
function marcAgency(code: string | undefined): string | undefined {
  if (code === undefined) return undefined;
  const text = marcText(code);
  if (!/^[A-Za-z0-9:/-]{1,16}$/.test(text)) return undefined;
  return text.startsWith("US-") ? text.slice(3) : text;
}

/** ISO 8601 date-time to 005's `yyyymmddhhmmss.f`, or undefined. */
function stamp(generatedAt: string): string | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(generatedAt);
  return m === null ? undefined : `${m.slice(1, 7).join("")}.0`;
}

/** True when anything in the top unit is marked staff-only. */
function holdsStaffOnly(unit: EadUnit): boolean {
  return unit.internal || unit.notes.some((n) => n.internal);
}

/**
 * The MARC record for a finding aid's top unit. Refused when a public export
 * is given a staff-only value, or the options aren't usable.
 */
export function marcFromFindingAid(
  aid: FindingAid,
  options: MarcExportOptions,
): Validated<MarcExport> {
  const fail = (code: string, message: string): Validated<MarcExport> => ({
    ok: false,
    issues: [issue([], code, message)],
  });
  const audience: unknown = options.audience;
  if (audience !== "public" && audience !== "staff") {
    return fail("invalid_options", 'The audience is "public" or "staff".');
  }
  const time = stamp(options.generatedAt);
  if (time === undefined) {
    return fail("invalid_options", "generatedAt is an ISO 8601 date and time.");
  }
  const unit = aid.archdesc;
  const staff = audience === "staff";
  if (!staff && holdsStaffOnly(unit)) {
    return fail("staff_value_in_public", "A public MARC file can't hold a staff-only value.");
  }
  const notices: Issue[] = [];
  const control: MarcControlField[] = [];
  const data: MarcDataField[] = [];
  const add = (made: MarcDataField | undefined): void => {
    if (made !== undefined) data.push(made);
  };

  const recordId = marcText(options.recordId);
  if (recordId !== "") control.push({ tag: "001", value: recordId });
  const agency = marcAgency(options.agencyCode);
  if (agency !== undefined) control.push({ tag: "003", value: agency });
  control.push({ tag: "005", value: time });
  const codes = [
    ...new Set(
      unit.languages
        .map((l) => languageCode(l.code, l.label))
        .filter((c): c is string => c !== undefined),
    ),
  ];
  control.push({
    tag: "008",
    value: field008(options.generatedAt, unit.dates, codes[0] ?? "und"),
  });

  // 040: who catalogued it, in English, by DACS.
  add(
    field("040", " ", " ", [
      ["a", agency],
      ["b", "eng"],
      ["e", "dacs"],
      ["c", agency],
    ]),
  );
  if (codes.length > 0) {
    add(
      field(
        "041",
        "0",
        " ",
        codes.map((c): readonly [string, string] => ["a", c]),
      ),
    );
  }
  // The reference code: a local call number.
  for (const id of unit.identifiers.slice(0, 1)) add(field("099", " ", "9", [["a", id]]));

  const creators = unit.creators;
  const mainCreator = creators[0];
  if (mainCreator !== undefined) add(nameField(mainCreator, true));

  const inclusive = unit.dates.filter((d) => d.type !== "bulk").map((d) => dateText(d.text));
  const bulk = unit.dates.filter((d) => d.type === "bulk").map((d) => dateText(d.text));
  const title = unit.title ?? unit.identifiers[0] ?? "Untitled";
  add(
    field("245", mainCreator === undefined ? "0" : "1", "0", [
      ["a", title],
      ["f", inclusive.length === 0 ? undefined : inclusive.join(", ")],
      ["g", bulk.length === 0 ? undefined : `bulk ${bulk.join(", ")}`],
    ]),
  );
  for (const extent of unit.extents) add(field("300", " ", " ", [["a", extentText(extent)]]));

  // Notes in field order: 351, 5XX.
  const notes: MarcDataField[] = [];
  for (const abstract of unit.abstracts) {
    for (const piece of pieces(marcText(abstract))) {
      const made = field("520", "3", " ", [["a", piece]]);
      if (made !== undefined) notes.push(made);
    }
  }
  for (const note of unit.notes) {
    if (note.internal) {
      // Only a staff export gets here (public refused above).
      notes.push(...staffNotes(note.head, note.paragraphs));
      continue;
    }
    notes.push(...noteFields(note));
  }
  const languageNames = unit.languages.map((l) => marcText(l.label)).filter((l) => l !== "");
  if (languageNames.length > 0) {
    const made = field("546", " ", " ", [["a", `${languageNames.join(", ")}.`]]);
    if (made !== undefined) notes.push(made);
  }
  if (options.findingAidUrl !== undefined) {
    const made = field("555", "0", " ", [
      ["a", "Finding aid available online"],
      ["u", options.findingAidUrl],
    ]);
    if (made !== undefined) notes.push(made);
  }
  if (staff) {
    for (const place of unit.physicalLocations) notes.push(...staffNotes("Location", [place]));
    for (const box of unit.containers) {
      notes.push(...staffNotes("Container", [`${box.type ?? ""} ${box.value}`]));
    }
  } else if (unit.physicalLocations.length > 0 || unit.containers.length > 0) {
    notices.push(
      issue([], "location_left_out", "Locations and containers are never in a public MARC file."),
    );
  }
  notes.sort((a, b) => a.tag.localeCompare(b.tag));
  data.push(...notes);

  // Subjects and added names.
  const subjects: MarcDataField[] = [];
  for (const point of unit.accessPoints) {
    const made = subjectField(point);
    if (made !== undefined) subjects.push(made);
  }
  subjects.sort((a, b) => a.tag.localeCompare(b.tag));
  data.push(...subjects);
  const added: MarcDataField[] = [];
  for (const creator of creators) {
    if (creator === mainCreator) continue;
    const made = nameField(creator, false);
    if (made !== undefined) added.push(made);
  }
  added.sort((a, b) => a.tag.localeCompare(b.tag));
  data.push(...added);
  // The repository, the organization's own public name: a holding location.
  if (unit.repository !== undefined) add(field("852", " ", " ", [["a", unit.repository]]));

  for (const link of unit.links) {
    add(
      field("856", "4", "1", [
        ["u", link.url],
        ["3", link.label],
      ]),
    );
  }
  if (options.findingAidUrl !== undefined) {
    add(
      field("856", "4", "2", [
        ["u", options.findingAidUrl],
        ["z", "Finding aid"],
      ]),
    );
  }

  return {
    ok: true,
    value: {
      record: {
        // Lengths (0-4, 12-16) are filled in by the writers.
        // 7: a collection, or a part of one (d) for a file or item.
        leader: `00000np${unit.level === "file" || unit.level === "item" ? "d" : "c"}aa2200000 c 4500`,
        controlFields: control,
        dataFields: data,
      },
      notices,
    },
  };
}

function isControlTag(tag: string): boolean {
  return /^00[1-9]$/.test(tag);
}

function checkRecord(record: MarcRecord): string | undefined {
  if (record.leader.length !== 24) return "The leader is 24 characters.";
  for (const c of record.controlFields) {
    if (!isControlTag(c.tag)) return `Control field tag ${c.tag} isn't 001 to 009.`;
  }
  for (const d of record.dataFields) {
    if (!/^(0[1-9][0-9]|[1-9][0-9]{2})$/.test(d.tag)) return `Data field tag ${d.tag} isn't valid.`;
    if (!/^[0-9a-z ]$/.test(d.ind1) || !/^[0-9a-z ]$/.test(d.ind2)) {
      return `Field ${d.tag} has an invalid indicator.`;
    }
    if (d.subfields.length === 0) return `Field ${d.tag} has no subfields.`;
    for (const s of d.subfields) {
      if (!/^[0-9a-z]$/.test(s.code)) return `Field ${d.tag} has an invalid subfield code.`;
    }
  }
  return undefined;
}

/** The record as ISO 2709 (`.mrc`), UTF-8: leader, directory, fields. */
export function writeMarc21(record: MarcRecord): Validated<Uint8Array> {
  const problem = checkRecord(record);
  if (problem !== undefined) return { ok: false, issues: [issue([], "invalid_record", problem)] };
  const encoder = new TextEncoder();
  const fields: { tag: string; body: Uint8Array }[] = [];
  for (const c of record.controlFields) {
    fields.push({ tag: c.tag, body: encoder.encode(controlText(c.value) + FIELD_END) });
  }
  for (const d of record.dataFields) {
    const text =
      d.ind1 +
      d.ind2 +
      d.subfields.map((s) => SUBFIELD + s.code + marcText(s.value)).join("") +
      FIELD_END;
    fields.push({ tag: d.tag, body: encoder.encode(text) });
  }
  let directory = "";
  let offset = 0;
  for (const f of fields) {
    if (f.body.byteLength > 9_999) {
      return {
        ok: false,
        issues: [issue([], "too_large", `Field ${f.tag} is longer than MARC allows.`)],
      };
    }
    directory +=
      f.tag + String(f.body.byteLength).padStart(4, "0") + String(offset).padStart(5, "0");
    offset += f.body.byteLength;
  }
  directory += FIELD_END;
  const base = 24 + directory.length;
  const total = base + offset + 1;
  if (total > MAX_MARC_RECORD_BYTES) {
    return {
      ok: false,
      issues: [
        issue([], "too_large", "This record is too big for one MARC record; shorten its notes."),
      ],
    };
  }
  const leader =
    String(total).padStart(5, "0") +
    record.leader.slice(5, 12) +
    String(base).padStart(5, "0") +
    record.leader.slice(17);
  const out = new Uint8Array(total);
  out.set(encoder.encode(leader + directory), 0);
  let at = base;
  for (const f of fields) {
    out.set(f.body, at);
    at += f.body.byteLength;
  }
  out[at] = RECORD_END.charCodeAt(0);
  return { ok: true, value: out };
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export const MARCXML_NAMESPACE = "http://www.loc.gov/MARC21/slim";

/** The record as MARCXML (one `record` in a `collection`), valid against the MARC 21 slim schema. */
export function writeMarcXml(record: MarcRecord): Validated<string> {
  const problem = checkRecord(record);
  if (problem !== undefined) return { ok: false, issues: [issue([], "invalid_record", problem)] };
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<collection xmlns="${MARCXML_NAMESPACE}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="${MARCXML_NAMESPACE} http://www.loc.gov/standards/marcxml/schema/MARC21slim.xsd">`,
    "  <record>",
    `    <leader>${escapeXml(record.leader)}</leader>`,
  ];
  for (const c of record.controlFields) {
    lines.push(
      `    <controlfield tag="${c.tag}">${escapeXml(controlText(c.value))}</controlfield>`,
    );
  }
  for (const d of record.dataFields) {
    lines.push(`    <datafield tag="${d.tag}" ind1="${d.ind1}" ind2="${d.ind2}">`);
    for (const s of d.subfields) {
      lines.push(`      <subfield code="${s.code}">${escapeXml(marcText(s.value))}</subfield>`);
    }
    lines.push("    </datafield>");
  }
  lines.push("  </record>", "</collection>", "");
  return { ok: true, value: lines.join("\n") };
}

/** Both formats' names, for the routes. */
export const MARC_FORMATS = ["marcxml", "mrc"] as const;
export type MarcFormat = (typeof MARC_FORMATS)[number];

/** A record written in a format: the bytes, the media type and the file's extension. */
export function writeMarc(
  record: MarcRecord,
  format: MarcFormat,
): Validated<{ bytes: Uint8Array; mediaType: string; extension: string }> {
  if (format === "mrc") {
    const written = writeMarc21(record);
    return written.ok
      ? {
          ok: true,
          value: { bytes: written.value, mediaType: "application/marc", extension: "mrc" },
        }
      : written;
  }
  // MARCXML's leader carries the same lengths the binary record would.
  const binary = writeMarc21(record);
  const leader = binary.ok ? new TextDecoder().decode(binary.value.slice(0, 24)) : record.leader;
  const written = writeMarcXml({ ...record, leader });
  return written.ok
    ? {
        ok: true,
        value: {
          bytes: new TextEncoder().encode(written.value),
          mediaType: "application/marcxml+xml",
          extension: "xml",
        },
      }
    : written;
}
