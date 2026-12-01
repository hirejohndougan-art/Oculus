/**
 * Writing EAD finding aids (D-107, D-110).
 *
 * `writeEad` writes the finding-aid model as EAD 2002 (namespaced, with
 * XLink, following TARO's tagging guidelines) or as EAD3 1.x. The model is
 * checked first (`validateFindingAid`), so every value written is one line of
 * clean text and every link a web address; all text is escaped. Reading the
 * result with `readEad` gives back the same model.
 *
 * Components are written as unnumbered `c` elements: both versions allow
 * them, and numbered ones stop at 12 levels where Oculus allows 64.
 * `audience="internal"` marks staff-only units and notes; which of those go
 * into a file at all is the exporter's choice (T-059b), not this module's.
 */
import {
  EAD2002_NAMESPACE,
  EAD2002_NORMAL_DATE,
  EAD3_NAMESPACE,
  EAD_VERSIONS,
  XLINK_NAMESPACE,
  validateFindingAid,
  type EadAccessPoint,
  type EadName,
  type EadNote,
  type EadUnit,
  type EadVersion,
  type FindingAid,
} from "./ead-model.js";
import { issue, type Issue, type Validated } from "./issues.js";

export interface EadWriteOptions {
  readonly version: EadVersion;
  /**
   * When the file was made, as an ISO 8601 date (`2026-11-25`) or a date-time
   * with seconds and a time zone (`2026-11-25T10:00:00Z`), a real day and
   * time no later than 2098 (the EAD3 schema stops at 2099). EAD3 requires it in
   * the maintenance history; EAD 2002 leaves it out.
   */
  readonly generatedAt: string;
  /** The agent named in EAD3's maintenance history. */
  readonly agent?: string;
}

export interface EadWritten {
  readonly xml: string;
  /** Values the chosen version can't hold, left out of the file. */
  readonly warnings: readonly Issue[];
}

const XSI = "http://www.w3.org/2001/XMLSchema-instance";
/** ISO 3166-1 alpha-2, as the EAD 2002 schema's country list. */
const COUNTRY = /^[A-Z]{2}$/;
/** ISO 15511 (ISIL), as the EAD 2002 schema's `data.repositorycode` pattern. */
const AGENCY = /^(?:[A-Z]{2}|[a-zA-Z]|[a-zA-Z]{3,4})-[a-zA-Z0-9:/-]{1,11}$/;
/** ISO 639-2b: three lowercase letters. */
const LANGUAGE = /^[a-z]{3}$/;
/** ISO 15924, as the EAD 2002 schema's script codes: `Latn`. */
const SCRIPT = /^[A-Z][a-z]{3}$/;
const NMTOKEN = /^[\p{L}\p{N}._:-]+$/u;
/** The code shapes an EAD 2002 attribute takes; settings are checked against the same ones (S-071b). */
export const EAD_CODES = Object.freeze({
  country: COUNTRY,
  agency: AGENCY,
  language: LANGUAGE,
  script: SCRIPT,
});
const DID_PARTS = [
  "identifiers",
  "dates",
  "extents",
  "creators",
  "languages",
  "containers",
  "physicalLocations",
  "abstracts",
  "links",
] as const;
const DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|[+-](\d{2}):(\d{2})))?$/;
/**
 * True for a date (`2026-11-25`) or a date-time with seconds and a time zone
 * (`2026-11-25T10:00:00Z`) that the EAD3 schema takes as a
 * `standarddatetime` (S-068): a real day and time of day, as `xs:date` and
 * `xs:dateTime` require, in a year up to 2098. The schema's limit is the end
 * of 2099 with no time zone, and a validator can't compare that with a zoned
 * time in the last hours of 2099 (libxml2 refuses `2099-12-31T23:59:59Z`);
 * leaving the whole year out keeps the rule plain. The schema's other
 * forms (a year, a year and month, a time with no zone) are refused: when a
 * file was made is known to the second.
 */
function isGeneratedAt(value: string): boolean {
  const m = DATE_TIME.exec(value);
  if (m === null) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (year < 1 || year > 2098 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  if (day > days) return false;
  if (m[4] === undefined) return true;
  if (Number(m[4]) > 23 || Number(m[5]) > 59 || Number(m[6]) > 59) return false;
  if (m[7] === "Z") return true;
  const [hours, minutes] = [Number(m[8]), Number(m[9])];
  return minutes <= 59 && hours * 60 + minutes <= 14 * 60;
}

function escapeText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttr(text: string): string {
  return escapeText(text).replace(/"/g, "&quot;");
}

type Attrs = readonly (readonly [string, string | undefined])[];

class Xml {
  readonly lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];
  private depth = 0;

  private tag(name: string, attrs: Attrs): string {
    let out = `<${name}`;
    for (const [key, value] of attrs) {
      if (value !== undefined) out += ` ${key}="${escapeAttr(value)}"`;
    }
    return out;
  }
  private pad(): string {
    return "  ".repeat(this.depth);
  }
  open(name: string, attrs: Attrs = []): void {
    this.lines.push(`${this.pad()}${this.tag(name, attrs)}>`);
    this.depth += 1;
  }
  close(name: string): void {
    this.depth -= 1;
    this.lines.push(`${this.pad()}</${name}>`);
  }
  leaf(name: string, text: string, attrs: Attrs = []): void {
    this.lines.push(`${this.pad()}${this.tag(name, attrs)}>${escapeText(text)}</${name}>`);
  }
  empty(name: string, attrs: Attrs = []): void {
    this.lines.push(`${this.pad()}${this.tag(name, attrs)}/>`);
  }
  toString(): string {
    return `${this.lines.join("\n")}\n`;
  }
}

class Writer {
  readonly x = new Xml();
  readonly warnings: Issue[] = [];
  constructor(
    readonly version: EadVersion,
    readonly options: EadWriteOptions,
  ) {}

  /**
   * A code as EAD 2002 needs it (ISO 3166 country, ISO 15511 agency, ISO
   * 639-2b language, one-word type). EAD3 takes any token, so it is kept
   * there; for EAD 2002 a code that doesn't fit is left out with a warning.
   */
  code2002(
    value: string | undefined,
    pattern: RegExp,
    path: (string | number)[],
  ): string | undefined {
    if (value === undefined || this.v3 || pattern.test(value)) return value;
    this.warnings.push(
      issue(
        path,
        "code_left_out",
        `EAD 2002 can't hold ${JSON.stringify(value)} here, so it was left out.`,
      ),
    );
    return undefined;
  }

  get v3(): boolean {
    return this.version === "ead3";
  }

  /** A name or term: mixed text in EAD 2002, a `part` in EAD3. */
  term(name: string, label: string, attrs: Attrs): void {
    if (this.v3) {
      this.x.open(name, attrs);
      this.x.leaf("part", label);
      this.x.close(name);
    } else this.x.leaf(name, label, attrs);
  }

  nameAttrs(n: EadName | EadAccessPoint, role: string | undefined): Attrs {
    return [
      [this.v3 ? "identifier" : "authfilenumber", n.identifier],
      ["source", n.source],
      [this.v3 ? "relator" : "role", role],
    ];
  }

  findingAid(aid: FindingAid): void {
    const { x } = this;
    if (this.v3) {
      x.open("ead", [
        ["xmlns", EAD3_NAMESPACE],
        ["xmlns:xsi", XSI],
        ["xsi:schemaLocation", `${EAD3_NAMESPACE} https://www.loc.gov/ead/ead3.xsd`],
      ]);
    } else {
      x.open("ead", [
        ["xmlns", EAD2002_NAMESPACE],
        ["xmlns:xlink", XLINK_NAMESPACE],
        ["xmlns:xsi", XSI],
        ["xsi:schemaLocation", `${EAD2002_NAMESPACE} https://www.loc.gov/ead/ead.xsd`],
      ]);
    }
    this.header(aid);
    this.unit(aid.archdesc, true, ["archdesc"]);
    x.close("ead");
  }

  header(aid: FindingAid): void {
    const { x } = this;
    const h = aid.header;
    const id = h.id ?? "";
    const title = h.title ?? "";
    x.open(this.v3 ? "control" : "eadheader");
    if (this.v3) x.leaf("recordid", id);
    else {
      x.leaf("eadid", id, [
        ["countrycode", this.code2002(h.countryCode, COUNTRY, ["header", "countryCode"])],
        ["mainagencycode", this.code2002(h.agencyCode, AGENCY, ["header", "agencyCode"])],
      ]);
    }
    x.open("filedesc");
    x.open("titlestmt");
    x.leaf("titleproper", title);
    if (h.subtitle !== undefined) x.leaf("subtitle", h.subtitle);
    if (h.author !== undefined) x.leaf("author", h.author);
    x.close("titlestmt");
    if (h.publisher !== undefined) {
      x.open("publicationstmt");
      x.leaf("publisher", h.publisher);
      x.close("publicationstmt");
    }
    if (h.notes.length > 0) {
      x.open("notestmt");
      for (const note of h.notes) {
        x.open(this.v3 ? "controlnote" : "note");
        x.leaf("p", note);
        x.close(this.v3 ? "controlnote" : "note");
      }
      x.close("notestmt");
    }
    x.close("filedesc");
    const lang = h.descriptionLanguage;
    if (!this.v3 && (h.creation !== undefined || lang !== undefined)) {
      x.open("profiledesc");
      if (h.creation !== undefined) x.leaf("creation", h.creation);
      if (lang !== undefined) {
        const at = ["header", "descriptionLanguage"];
        x.open("langusage");
        x.leaf("language", lang.label, [
          ["langcode", this.code2002(lang.code, LANGUAGE, [...at, "code"])],
          ["scriptcode", this.code2002(lang.scriptCode, SCRIPT, [...at, "scriptCode"])],
        ]);
        x.close("langusage");
      }
      x.close("profiledesc");
    }
    if (this.v3) {
      x.empty("maintenancestatus", [["value", "new"]]);
      x.open("maintenanceagency", [["countrycode", h.countryCode]]);
      if (h.agencyCode !== undefined) x.leaf("agencycode", h.agencyCode);
      x.leaf("agencyname", h.publisher ?? h.agencyCode ?? "Unknown");
      x.close("maintenanceagency");
      if (lang !== undefined) {
        // EAD3 wants a script beside the language: its code names it, and
        // an empty one (which reads back as none) stands in when none is known.
        x.open("languagedeclaration");
        x.leaf("language", lang.label, [["langcode", lang.code]]);
        if (lang.scriptCode === undefined) x.empty("script");
        else x.leaf("script", lang.scriptCode, [["scriptcode", lang.scriptCode]]);
        x.close("languagedeclaration");
      }
      x.open("maintenancehistory");
      x.open("maintenanceevent");
      x.empty("eventtype", [["value", "created"]]);
      x.leaf("eventdatetime", this.options.generatedAt, [
        ["standarddatetime", this.options.generatedAt],
      ]);
      x.empty("agenttype", [["value", "machine"]]);
      x.leaf("agent", this.options.agent ?? "Oculus");
      if (h.creation !== undefined) x.leaf("eventdescription", h.creation);
      x.close("maintenanceevent");
      x.close("maintenancehistory");
    }
    x.close(this.v3 ? "control" : "eadheader");
  }

  unit(u: EadUnit, top: boolean, path: (string | number)[]): void {
    const { x } = this;
    const name = top ? "archdesc" : "c";
    x.open(name, [
      ["level", u.level],
      ["audience", u.internal ? "internal" : undefined],
    ]);
    this.did(u, path);
    for (const note of u.notes) this.note(note);
    if (u.accessPoints.length > 0) {
      x.open("controlaccess");
      for (const t of u.accessPoints) this.term(t.element, t.label, this.nameAttrs(t, undefined));
      x.close("controlaccess");
    }
    if (u.children.length > 0) {
      if (top) x.open("dsc");
      for (const [i, child] of u.children.entries())
        this.unit(child, false, [...path, "children", i]);
      if (top) x.close("dsc");
    }
    x.close(name);
  }

  did(u: EadUnit, path: (string | number)[]): void {
    const { x } = this;
    x.open("did");
    // Both schemas need something in a did; an empty title reads back as no title.
    if (
      DID_PARTS.every((k) => u[k].length === 0) &&
      u.title === undefined &&
      u.repository === undefined
    ) {
      x.leaf("unittitle", "");
    }
    for (const id of u.identifiers) x.leaf("unitid", id);
    if (u.title !== undefined) x.leaf("unittitle", u.title);
    for (const [i, d] of u.dates.entries()) {
      let normal = d.normal;
      if (normal !== undefined && !this.v3 && !EAD2002_NORMAL_DATE.test(normal)) {
        this.warnings.push(
          issue(
            [...path, "dates", i, "normal"],
            "normal_left_out",
            `EAD 2002 can't hold the normal form ${JSON.stringify(normal)}, so only the date's text was written.`,
          ),
        );
        normal = undefined;
      }
      x.leaf("unitdate", d.text, [
        ["normal", normal],
        [this.v3 ? "unitdatetype" : "type", d.type],
      ]);
    }
    for (const e of u.extents) {
      if ("text" in e) {
        if (this.v3) x.leaf("physdesc", e.text);
        else {
          x.open("physdesc");
          x.leaf("extent", e.text);
          x.close("physdesc");
        }
      } else if (this.v3) {
        x.open("physdescstructured", [
          ["coverage", "whole"],
          ["physdescstructuredtype", e.measure ?? "spaceoccupied"],
        ]);
        x.leaf("quantity", e.quantity);
        x.leaf("unittype", e.unit);
        x.close("physdescstructured");
      } else {
        x.open("physdesc");
        x.leaf("extent", e.quantity, [
          ["unit", e.unit],
          ["type", e.measure],
        ]);
        x.close("physdesc");
      }
    }
    if (u.creators.length > 0) {
      x.open("origination");
      for (const n of u.creators) this.term(n.element, n.label, this.nameAttrs(n, n.role));
      x.close("origination");
    }
    if (u.languages.length > 0) {
      x.open("langmaterial");
      for (const [i, l] of u.languages.entries()) {
        const code = this.code2002(l.code, LANGUAGE, [...path, "languages", i, "code"]);
        x.leaf("language", l.label, [["langcode", code]]);
      }
      x.close("langmaterial");
    }
    if (u.repository !== undefined) {
      x.open("repository");
      this.term("corpname", u.repository, []);
      x.close("repository");
    }
    for (const [i, c] of u.containers.entries())
      x.leaf("container", c.value, [
        [
          this.v3 ? "localtype" : "type",
          this.code2002(c.type, NMTOKEN, [...path, "containers", i, "type"]),
        ],
      ]);
    for (const p of u.physicalLocations) x.leaf("physloc", p);
    for (const a of u.abstracts) x.leaf("abstract", a);
    for (const l of u.links) {
      if (this.v3) {
        x.empty("dao", [
          ["daotype", "unknown"],
          ["href", l.url],
          ["linktitle", l.label],
        ]);
      } else {
        x.empty("dao", [
          ["xlink:type", "simple"],
          ["xlink:href", l.url],
          ["xlink:title", l.label],
        ]);
      }
    }
    x.close("did");
  }

  note(n: EadNote): void {
    const { x } = this;
    x.open(n.kind, [["audience", n.internal ? "internal" : undefined]]);
    if (n.head !== undefined) x.leaf("head", n.head);
    for (const p of n.paragraphs) x.leaf("p", p);
    x.close(n.kind);
  }
}

/**
 * Write a finding aid as EAD 2002 or EAD3. Refuses (with every problem) a
 * model that doesn't pass `validateFindingAid`. Never throws.
 */
export function writeEad(aid: unknown, options: EadWriteOptions): Validated<EadWritten> {
  if (typeof options !== "object" || (options as unknown) === null) {
    return {
      ok: false,
      issues: [issue(["version"], "not_allowed", "The version must be ead2002 or ead3.")],
    };
  }
  if (!(EAD_VERSIONS as readonly unknown[]).includes(options.version)) {
    return {
      ok: false,
      issues: [issue(["version"], "not_allowed", "The version must be ead2002 or ead3.")],
    };
  }
  if (typeof options.generatedAt !== "string" || !isGeneratedAt(options.generatedAt)) {
    return {
      ok: false,
      issues: [
        issue(
          ["generatedAt"],
          "not_a_date",
          "generatedAt must be a real ISO 8601 date, or a date-time with seconds and a time zone, no later than 2098.",
        ),
      ],
    };
  }
  if (
    options.agent !== undefined &&
    (typeof options.agent !== "string" || !/^[\p{L}\p{N} ._-]{1,100}$/u.test(options.agent))
  ) {
    return {
      ok: false,
      issues: [issue(["agent"], "not_allowed", "The agent must be a short name.")],
    };
  }
  const checked = validateFindingAid(aid);
  if (!checked.ok) return checked;
  const w = new Writer(options.version, options);
  try {
    w.findingAid(checked.value);
    return { ok: true, value: { xml: w.x.toString(), warnings: w.warnings } };
  } catch (err) {
    // A model within the limits can still be longer, escaped, than one
    // string can hold (about 500 MB): a refusal, never a throw.
    if (!(err instanceof RangeError)) throw err;
    return {
      ok: false,
      issues: [issue([], "too_large", "The finding aid is too large to write as one file.")],
    };
  }
}
