/**
 * Reading EAD finding aids (D-107, D-110).
 *
 * `readEad` reads EAD 2002 (with its namespace or without, as DTD-era tools
 * wrote it) and every EAD3 1.x release into the one model in `ead-model.ts`.
 * The version comes from the root element and its namespace, never from a
 * file name. A file in an EAD namespace Oculus doesn't know (an EAD4) is
 * refused, not guessed at. An EAD 1.0 file (1998; no namespace either) is
 * read by the 2002 rules with a warning saying so (S-069a), and EAD 2002's
 * `descgrp` is read through: its notes become the unit's own.
 *
 * Nothing is dropped silently. Every element, attribute and piece of text
 * that isn't mapped is listed in the report with its path, markup that is
 * flattened into plain text (links, names inside a paragraph, lists) is
 * listed too, and every level that changed is listed. Text marked
 * `audience="internal"` is never folded into text that isn't: where the
 * model can't mark it staff-only it is left out and listed. The importer
 * keeps the original file, so what the report lists is not lost.
 *
 * Parsing is `parseXml`'s: no DOCTYPE internal subset, no entities beyond
 * XML's five, nothing fetched, and limits on size and nesting. Never throws.
 */
import { MAX_ARRANGEMENT_DEPTH, canFileUnder } from "./arrangement.js";
import {
  EAD2002_NAMESPACE,
  EAD3_NAMESPACE,
  EAD_ACCESS_ELEMENTS,
  EAD_NAME_ELEMENTS,
  EAD_NOTE_KINDS,
  MAX_EAD_TEXT_LENGTH,
  MAX_EAD_UNITS,
  XLINK_NAMESPACE,
  eadDateEdtf,
  levelFromEad,
  normalizeEadText,
  type EadAccessElement,
  type EadAccessPoint,
  type EadContainer,
  type EadDate,
  type EadExtent,
  type EadHeader,
  type EadLanguage,
  type EadLink,
  type EadName,
  type EadNameElement,
  type EadNote,
  type EadNoteKind,
  type EadUnit,
  type EadVersion,
  type FindingAid,
  validateFindingAid,
} from "./ead-model.js";
import { issue, type Validated } from "./issues.js";
import { shown, textProblem, withoutBadText } from "./plain-data.js";
import type { ArchivalLevel } from "./records.js";
import { webUrlProblem } from "./templates.js";
import { MAX_XML_ATTRIBUTE_LENGTH, parseXmlDocument, type XmlElement } from "./xml-tree.js";

export interface EadNotice {
  /** Where in the file, such as `/ead/archdesc/dsc/c01[2]/did/unittitle`. */
  readonly path: string;
  readonly code: string;
  readonly message: string;
}

export interface EadLevelChange {
  readonly path: string;
  /** The level as the file gave it (`@level`, or `otherlevel:<name>`), or "" if none. */
  readonly from: string;
  readonly to: ArchivalLevel;
}

export interface EadReadReport {
  readonly version: EadVersion;
  /** False for an EAD 2002 file with no namespace (DTD-era). */
  readonly namespaced: boolean;
  /** Elements, attributes and text that aren't in the model, and markup flattened into text. */
  readonly unmapped: readonly EadNotice[];
  /** Values that were changed or left out: bad links, cleaned text, dates that aren't EDTF. */
  readonly warnings: readonly EadNotice[];
  readonly levelChanges: readonly EadLevelChange[];
  /** Notices and level changes past the cap of `MAX_EAD_NOTICES` per list, counted but not listed. */
  readonly omitted: number;
}

export interface EadRead {
  readonly findingAid: FindingAid;
  readonly report: EadReadReport;
}

/** The most entries listed in each of `unmapped`, `warnings` and `levelChanges`. */
export const MAX_EAD_NOTICES = 2000;

const C_NAMES: ReadonlySet<string> = new Set([
  "c",
  ...Array.from({ length: 12 }, (_, i) => `c${String(i + 1).padStart(2, "0")}`),
]);
const NOTE_KINDS: ReadonlySet<string> = new Set(EAD_NOTE_KINDS);
const NAME_ELEMENTS: ReadonlySet<string> = new Set(EAD_NAME_ELEMENTS);
const ACCESS_ELEMENTS: ReadonlySet<string> = new Set(EAD_ACCESS_ELEMENTS);
/** Formatting only: its text is kept and nothing else is lost. */
const RENDER_ONLY: ReadonlySet<string> = new Set([
  "emph",
  "lb",
  "abbr",
  "expan",
  "foreign",
  "quote",
  "part",
]);
/**
 * Attributes of inline markup that hold appearance or XML plumbing only
 * (S-069b2): a `render` hint or an `id` loses nothing a reader would miss.
 * Any other attribute of inline markup (`abbr@expan`, `foreign@langcode`,
 * the address of an `extref`) is lost when the markup is flattened to text,
 * and is reported.
 */
const INLINE_PLUMBING: ReadonlySet<string> = new Set([
  "render",
  "altrender",
  "id",
  "audience",
  "xlink:type",
  "xml:space",
  "xlink:show",
  "xlink:actuate",
]);
/** Attributes that are the address of a link. */
const INLINE_ADDRESS: ReadonlySet<string> = new Set(["href", "xlink:href", "target", "entityref"]);
/** Elements whose staff-only mark the model keeps (`internal`), or passes to the units inside. */
const CARRIES_AUDIENCE: ReadonlySet<string> = new Set([
  "eadheader",
  "control",
  "archdesc",
  "dsc",
  // EAD 2002's group of notes: its mark is carried onto each note in it.
  "descgrp",
  ...C_NAMES,
  ...EAD_NOTE_KINDS,
]);
/** Elements that can sit inside a paragraph but read as separate text. */
const BLOCK_LIKE: ReadonlySet<string> = new Set([
  "list",
  "chronlist",
  "table",
  "blockquote",
  "note",
  "address",
  "item",
  "defitem",
  "chronitem",
  "event",
  "head",
  "p",
]);
/**
 * True for an attribute named audience in any case. XML names are
 * case-sensitive and the schemas know only `audience`, but a file that says
 * `AUDIENCE="internal"` meant staff-only, and reading it as public is the
 * one mistake the reader must not make.
 */
function isAudience(name: string): boolean {
  return name.toLowerCase() === "audience";
}

/** XML's NMTOKEN: what codes and sources must be. */
const CODE = /^[\p{L}\p{N}._:-]+$/u;
/** The longest normal date kept from one element: two of them and a "/" still fit an attribute. */
const MAX_NORMAL_LENGTH = Math.floor((MAX_XML_ATTRIBUTE_LENGTH - 1) / 2);
const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";
const XSI_NAMESPACE = "http://www.w3.org/2001/XMLSchema-instance";

type Path = string;

/** The longest path a notice carries. */
export const MAX_EAD_PATH_LENGTH = 1000;

/**
 * A path as a notice shows it: its start and its end, with the middle left
 * out when it is very long (a foreign element's path holds its namespace at
 * every level, so 2,000 notices could otherwise hold gigabytes).
 */
function shortPath(path: Path): Path {
  if (path.length <= MAX_EAD_PATH_LENGTH) return path;
  const half = Math.floor((MAX_EAD_PATH_LENGTH - 1) / 2);
  return `${withoutBadText(path.slice(0, half))}…${withoutBadText(path.slice(-half))}`;
}

/** Characters a title's inner date leaves behind: "Smith papers, <unitdate>". */
const TITLE_TAIL = new Set([" ", ",", ";", ":"]);

/** `text` without the white space and `,;:` at its end. A loop, not a regular expression: `/[\s,;:]+$/` is quadratic on a long run that doesn't reach the end. */
function withoutTitleTail(text: string): string {
  let end = text.length;
  while (end > 0 && TITLE_TAIL.has(text.charAt(end - 1))) end -= 1;
  return text.slice(0, end);
}

/** `text` cut to `max` characters without leaving half of a surrogate pair. */
function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  const code = text.charCodeAt(max - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
}

class Reader {
  readonly unmapped: EadNotice[] = [];
  readonly warnings: EadNotice[] = [];
  readonly levelChanges: EadLevelChange[] = [];
  omitted = 0;
  units = 0;
  /** How many staff-only units the reader is inside; everything there is staff-only already. */
  staffOnly = 0;
  fatal: { code: string; message: string } | undefined;

  constructor(
    readonly version: EadVersion,
    /** The namespace EAD elements are in: "" for DTD-era EAD 2002. */
    readonly ns: string,
  ) {}

  private push(list: EadNotice[], path: Path, code: string, message: string): void {
    if (list.length >= MAX_EAD_NOTICES) this.omitted += 1;
    else list.push({ path: shortPath(path), code, message });
  }
  skip(path: Path, code: string, message: string): void {
    this.push(this.unmapped, path, code, message);
  }
  warn(path: Path, code: string, message: string): void {
    this.push(this.warnings, path, code, message);
  }

  // -------------------------------------------------------------------------
  // Generic helpers.

  /** Attribute key: `name`, `xlink:name`, `xml:name`, or `{ns}name`. */
  private attrKey(name: string, ns: string): string {
    if (ns === "") return name;
    if (ns === XLINK_NAMESPACE) return `xlink:${name}`;
    if (ns === XML_NAMESPACE) return `xml:${name}`;
    if (ns === XSI_NAMESPACE) return `xsi:${name}`;
    return `{${ns}}${name}`;
  }

  /**
   * The attributes of `el` that `known` names, normalized. Every other
   * attribute is reported, except the ones in `ignored`, which are XML
   * plumbing that holds no description (an XLink's fixed `type="simple"`).
   */
  attrs(
    el: XmlElement,
    path: Path,
    known: readonly string[],
    ignored: readonly string[] = [],
  ): Map<string, string> {
    const found = new Map<string, string>();
    for (const a of el.attributes) {
      // Any attribute named audience is the staff-only mark (as internal()
      // reads it), whatever its namespace prefix.
      const key = isAudience(a.name) ? "audience" : this.attrKey(a.name, a.ns);
      if (key === "audience") {
        const value = normalizeEadText(a.value).toLowerCase();
        if (value !== "internal" && value !== "external") {
          this.warn(
            `${path}/@audience`,
            "audience_unknown",
            `The audience ${shown(a.value)} isn't "internal" or "external", so it was treated as staff-only.`,
          );
        }
      }
      if (known.includes(key)) {
        const value = this.clean(a.value, `${path}/@${key}`);
        if (value !== "") found.set(key, value);
      } else if (!ignored.includes(key) && key !== "audience") {
        this.skip(
          `${path}/@${key}`,
          "unmapped_attribute",
          `The attribute ${shown(key)} isn't kept.`,
        );
      }
    }
    return found;
  }

  /** True if `el` is an EAD element (in the file's EAD namespace). */
  isEad(el: XmlElement): boolean {
    return el.ns === this.ns;
  }

  /** Child elements with their paths; stray text is reported unless `reportText` is false. */
  children(el: XmlElement, path: Path, reportText = true): { el: XmlElement; path: Path }[] {
    const counts = new Map<string, number>();
    const out: { el: XmlElement; path: Path }[] = [];
    for (const child of el.children) {
      if (typeof child === "string") {
        if (reportText && child.trim() !== "") {
          this.skip(
            path,
            "unmapped_text",
            `Text directly in ${shown(el.name)} isn't kept: ${shown(child.trim())}.`,
          );
        }
        continue;
      }
      const n = (counts.get(child.name) ?? 0) + 1;
      counts.set(child.name, n);
      const childPath = `${path}/${this.isEad(child) ? child.name : `{${child.ns}}${child.name}`}[${String(n)}]`;
      if (!this.isEad(child)) {
        this.skip(
          childPath,
          "foreign_element",
          `The element ${shown(child.name)} from another namespace (${shown(child.ns)}) isn't kept.`,
        );
        continue;
      }
      // Staff-only text is never read as public. Units and notes carry the
      // mark into the model; anything else marked staff-only is left out.
      if (this.staffOnly === 0 && !CARRIES_AUDIENCE.has(child.name) && this.internal(child)) {
        this.warn(
          childPath,
          "internal_left_out",
          `${shown(child.name)} is marked staff-only (audience="internal") and can't be kept as staff-only here, so it was left out.`,
        );
        continue;
      }
      out.push({ el: child, path: childPath });
    }
    return out;
  }

  /**
   * The attributes of inline markup that flattening to text loses (S-069b2),
   * each reported; an inline link's address is said with its own code. The
   * value is shown cut and escaped, never trusted.
   */
  private inlineAttributesLost(child: XmlElement, childPath: Path): void {
    for (const a of child.attributes) {
      const key = isAudience(a.name) ? "audience" : this.attrKey(a.name, a.ns);
      if (INLINE_PLUMBING.has(key)) continue;
      if (INLINE_ADDRESS.has(key)) {
        this.skip(
          `${childPath}/@${key}`,
          "inline_link_address_lost",
          `The address ${shown(a.value)} of the inline ${shown(child.name)} isn't kept; only its text is.`,
        );
      } else {
        this.skip(
          `${childPath}/@${key}`,
          "inline_attribute_lost",
          `The attribute ${shown(key)} (${shown(a.value)}) of the inline ${shown(child.name)} isn't kept.`,
        );
      }
    }
  }

  /**
   * A display label (`label` on an origination, repository, physdesc or
   * langmaterial) isn't part of the model: said, as a warning, so the
   * sample's quiet `unmapped` list stays about structure (S-069b2).
   */
  private labelNotKept(el: XmlElement, path: Path): void {
    for (const a of el.attributes) {
      if (a.ns === "" && a.name === "label" && a.value.trim() !== "") {
        this.warn(
          `${path}/@label`,
          "label_not_kept",
          `The label ${shown(a.value)} on ${shown(el.name)} isn't kept.`,
        );
      }
    }
  }

  unknown(path: Path, el: XmlElement, where: string): void {
    this.skip(path, "unmapped_element", `The element ${shown(el.name)} in ${where} isn't kept.`);
  }

  /**
   * True if `el` is staff-only: any `audience` other than "external" (in any
   * case), so a misspelt "Internal " is never read as public.
   */
  internal(el: XmlElement): boolean {
    // Any attribute named audience counts, whatever its namespace, so an
    // odd prefix can't make staff-only text public.
    return el.attributes.some(
      (a) => isAudience(a.name) && normalizeEadText(a.value).toLowerCase() !== "external",
    );
  }

  /** A normal date form: kept only without spaces, as the schemas need. */
  normal(value: string | undefined, path: Path): string | undefined {
    if (value === undefined) return value;
    if (!/\s/.test(value) && value.length <= MAX_NORMAL_LENGTH) return value;
    this.warn(
      path,
      "normal_left_out",
      `The normal date ${shown(value)} has spaces or is too long, so it was left out; the date's text was kept.`,
    );
    return undefined;
  }

  /**
   * A code (language, country, source): kept only if it is one token with no
   * spaces, as the schemas need; otherwise left out and reported.
   */
  code(value: string | undefined, path: Path): string | undefined {
    if (value === undefined) return value;
    if (CODE.test(value) && value.length <= MAX_XML_ATTRIBUTE_LENGTH) return value;
    this.warn(
      path,
      "code_left_out",
      `${shown(value)} isn't a code (it has spaces or symbols, or is too long), so it was left out.`,
    );
    return undefined;
  }

  /**
   * An element the model can't mark staff-only: false (and reported) if it
   * is `audience="internal"`, so its text is never treated as public.
   */
  publicOnly(el: XmlElement, path: Path): boolean {
    if (this.staffOnly > 0 || !this.internal(el)) return true;
    this.warn(
      path,
      "internal_left_out",
      `${shown(el.name)} is marked staff-only (audience="internal") and can't be kept as staff-only here, so it was left out.`,
    );
    return false;
  }

  /** Clean text for the model: no control characters, not too long. */
  clean(text: string, path: Path): string {
    let value = normalizeEadText(text);
    if (textProblem(value) !== undefined) {
      value = normalizeEadText(withoutBadText(value));
      this.warn(
        path,
        "text_cleaned",
        "Invisible control or direction-changing characters were removed.",
      );
    }
    return this.fit(value, path);
  }

  /**
   * `value` (already clean) cut to `max` characters, with the cut reported:
   * for text joined from several parts, and for text that will be written
   * into an attribute.
   */
  fit(value: string, path: Path, max = MAX_EAD_TEXT_LENGTH): string {
    if (value.length <= max) return value;
    this.warn(path, "text_cut", `The text was cut to ${String(max)} characters.`);
    return normalizeEadText(cutText(value, max));
  }
  fitOptional(value: string | undefined, path: Path, max: number): string | undefined {
    return value === undefined ? undefined : this.fit(value, path, max);
  }

  /**
   * The text of mixed content, with markup flattened. Formatting (emph, lb)
   * goes quietly; other markup (links, names, dates) is listed as flattened;
   * staff-only markup is left out and listed. `except` elements are skipped
   * (the caller reads them).
   */
  inline(el: XmlElement, path: Path, except: ReadonlySet<string> = new Set()): string {
    const parts: string[] = [];
    const counts = new Map<string, number>();
    for (const child of el.children) {
      if (typeof child === "string") {
        parts.push(child);
        continue;
      }
      const n = (counts.get(child.name) ?? 0) + 1;
      counts.set(child.name, n);
      const childPath = `${path}/${this.isEad(child) ? child.name : `{${child.ns}}${child.name}`}[${String(n)}]`;
      if (this.isEad(child) && except.has(child.name)) continue;
      if (this.staffOnly === 0 && this.internal(child)) {
        this.warn(
          childPath,
          "internal_left_out",
          `Staff-only text (audience="internal") inside ${shown(el.name)} was left out of it.`,
        );
        continue;
      }
      if (child.name === "lb") {
        parts.push(" ");
        continue;
      }
      if (!this.isEad(child)) {
        this.skip(
          childPath,
          "foreign_element",
          `The element ${shown(child.name)} from another namespace isn't kept; its text is.`,
        );
      } else if (!RENDER_ONLY.has(child.name)) {
        this.skip(childPath, "markup_flattened", `${shown(child.name)} was kept as plain text.`);
      }
      if (this.isEad(child)) this.inlineAttributesLost(child, childPath);
      // Inline markup joins its text to the words around it ("Smith<emph>son</emph>'s");
      // only block-like elements inside a paragraph start a new word.
      const gap = BLOCK_LIKE.has(child.name) ? " " : "";
      parts.push(gap, this.inline(child, childPath), gap);
    }
    return parts.join("");
  }

  /** Inline text, cleaned; undefined if empty. */
  textOf(el: XmlElement, path: Path, except?: ReadonlySet<string>): string | undefined {
    const value = this.clean(this.inline(el, path, except), path);
    return value === "" ? undefined : value;
  }

  /** EAD3 names and terms hold their text in `part`s; EAD 2002's are mixed text. */
  termText(el: XmlElement, path: Path): string | undefined {
    if (this.version === "ead2002") return this.textOf(el, path);
    const parts: string[] = [];
    for (const { el: child, path: p } of this.children(el, path)) {
      if (child.name !== "part") {
        this.unknown(p, child, shown(el.name));
        continue;
      }
      if (!this.publicOnly(child, p)) continue;
      this.attrs(child, p, []);
      const text = this.textOf(child, p);
      if (text !== undefined) parts.push(text);
    }
    if (parts.length > 1) {
      this.skip(
        path,
        "parts_joined",
        `The ${String(parts.length)} parts of ${shown(el.name)} were joined into one name.`,
      );
    }
    const joined = this.fit(parts.join(", "), path);
    return joined === "" ? undefined : joined;
  }

  // -------------------------------------------------------------------------
  // The header.

  header(el: XmlElement | undefined, path: Path, rootInternal: boolean): EadHeader {
    const h: { -readonly [K in keyof EadHeader]?: EadHeader[K] } = {};
    const notes: string[] = [];
    if (el === undefined) {
      this.warn(path, "no_header", "The file has no header (eadheader or control).");
      return { notes };
    }
    this.attrs(el, path, [], []);
    let agencyName: string | undefined;
    let sawId = false;
    let sawProfile = false;
    for (const { el: child, path: p } of this.children(el, path)) {
      if ((child.name === "eadid" || child.name === "recordid") && !sawId) {
        sawId = true;
        const a = this.attrs(
          child,
          p,
          child.name === "eadid" ? ["countrycode", "mainagencycode"] : [],
        );
        const id = this.textOf(child, p);
        if (id !== undefined) h.id = id;
        const country = this.code(a.get("countrycode"), `${p}/@countrycode`);
        if (country !== undefined) h.countryCode = country;
        const agency = this.code(a.get("mainagencycode"), `${p}/@mainagencycode`);
        if (agency !== undefined) h.agencyCode = agency;
      } else if (child.name === "filedesc") {
        this.filedesc(child, p, h, notes);
      } else if (child.name === "maintenanceagency" && this.version === "ead3") {
        const a = this.attrs(child, p, ["countrycode"]);
        const country = this.code(a.get("countrycode"), `${p}/@countrycode`);
        if (country !== undefined) h.countryCode = country;
        for (const { el: m, path: mp } of this.children(child, p)) {
          if (m.name === "agencycode" && h.agencyCode === undefined) {
            this.attrs(m, mp, []);
            const code = this.code(this.textOf(m, mp), mp);
            if (code !== undefined) h.agencyCode = code;
          } else if (m.name === "agencyname" && agencyName === undefined) {
            this.attrs(m, mp, []);
            agencyName = this.textOf(m, mp);
          } else this.unknown(mp, m, "maintenanceagency");
        }
      } else if (
        child.name === "profiledesc" &&
        this.version === "ead2002" &&
        !sawProfile &&
        this.publicOnly(child, p)
      ) {
        sawProfile = true;
        this.profiledesc(child, p, h);
      } else if (
        child.name === "languagedeclaration" &&
        this.version === "ead3" &&
        h.descriptionLanguage === undefined &&
        this.publicOnly(child, p)
      ) {
        this.languagedeclaration(child, p, h);
      } else if (this.version === "ead3" && this.ownBookkeeping(child)) {
        // Oculus's own maintenance status and history, written afresh on
        // every export; the words it put with its one event are how the
        // file was made.
        const said = this.ownCreation(child, p);
        if (said !== undefined) h.creation = said;
      } else {
        this.unknown(p, child, shown(el.name));
      }
    }
    if (h.id === undefined)
      this.warn(path, "no_id", "The file has no identifier (eadid or recordid).");
    if (h.title === undefined)
      this.warn(path, "no_file_title", "The file has no title (titleproper).");
    // A staff-only header (the EAD Cookbook marks it so): its notes stay out.
    if (rootInternal || this.internal(el)) {
      this.warn(
        path,
        "internal_left_out",
        'The header is marked staff-only (audience="internal"), so its titles, notes, author and publisher were left out; only its identifier and country and agency codes were kept.',
      );
      notes.length = 0;
      delete h.title;
      delete h.subtitle;
      delete h.author;
      delete h.publisher;
      delete h.creation;
      delete h.descriptionLanguage;
    }
    // EAD3 needs an agency name; Oculus writes the publisher (or the code) there.
    if (
      agencyName !== undefined &&
      agencyName !== h.publisher &&
      agencyName !== h.agencyCode &&
      !(agencyName === "Unknown" && h.publisher === undefined && h.agencyCode === undefined)
    ) {
      this.skip(
        `${path}/maintenanceagency[1]/agencyname[1]`,
        "unmapped_element",
        `The agency name ${shown(agencyName)} isn't kept (the publisher is).`,
      );
    }
    return { ...h, notes };
  }

  /**
   * True (and nothing reported) for what every Oculus EAD3 export writes:
   * `maintenancestatus value="new"` and a history whose events were all
   * made by Oculus. Anyone else's history is reported like any other element.
   */
  private ownBookkeeping(el: XmlElement): boolean {
    const value = (e: XmlElement): string | undefined =>
      e.attributes.find((a) => a.ns === "" && a.name === "value")?.value;
    const kids = (e: XmlElement): XmlElement[] =>
      e.children.filter((c): c is XmlElement => typeof c !== "string");
    if (el.name === "maintenancestatus") {
      return el.attributes.length === 1 && value(el) === "new" && kids(el).length === 0;
    }
    // No text of its own anywhere but the date and the agent's name.
    const onlyElements = (e: XmlElement): boolean =>
      e.children.every((c) => typeof c !== "string" || c.trim() === "");
    if (el.name !== "maintenancehistory" || el.attributes.length > 0 || !onlyElements(el))
      return false;
    const events = kids(el);
    const own = events.every((ev) => {
      if (ev.name !== "maintenanceevent" || ev.attributes.length > 0 || !onlyElements(ev))
        return false;
      const parts = kids(ev);
      const by = (name: string): XmlElement | undefined => parts.find((k) => k.name === name);
      const agent = by("agent");
      const marker = (name: string, wanted: string): boolean => {
        const e = by(name);
        return e?.attributes.length === 1 && value(e) === wanted && e.children.length === 0;
      };
      // Only a date and time, as Oculus writes it: anything else is reported.
      const when = by("eventdatetime");
      const stamp = /^[0-9T:.+\-Z]{1,40}$/;
      const whenOk =
        when !== undefined &&
        when.children.every((c) => typeof c === "string") &&
        stamp.test(when.children.join("").trim()) &&
        when.attributes.every(
          (a) => a.ns === "" && a.name === "standarddatetime" && stamp.test(a.value),
        );
      // The words Oculus puts with its one event (the header's `creation`).
      const said = by("eventdescription");
      const saidOk =
        parts.length === 4 ||
        (parts.length === 5 &&
          events.length === 1 &&
          said?.attributes.length === 0 &&
          said.children.every((c) => typeof c === "string"));
      return (
        saidOk &&
        marker("eventtype", "created") &&
        marker("agenttype", "machine") &&
        whenOk &&
        agent?.attributes.length === 0 &&
        agent.children.length === 1 &&
        typeof agent.children[0] === "string" &&
        agent.children[0].trim() === "Oculus"
      );
    });
    return events.length > 0 && own;
  }

  /** The words with Oculus's own "created" event (see `ownBookkeeping`), if it has any. */
  private ownCreation(el: XmlElement, path: Path): string | undefined {
    if (el.name !== "maintenancehistory") return undefined;
    for (const { el: ev, path: ep } of this.children(el, path, false)) {
      for (const { el: part, path: pp } of this.children(ev, ep, false)) {
        if (part.name === "eventdescription") return this.textOf(part, pp);
      }
    }
    return undefined;
  }

  /** EAD 2002's `profiledesc`: how the file was made and the description's language. */
  private profiledesc(
    el: XmlElement,
    path: Path,
    h: { -readonly [K in keyof EadHeader]?: EadHeader[K] },
  ): void {
    this.attrs(el, path, []);
    for (const { el: child, path: p } of this.children(el, path)) {
      if (child.name === "creation" && h.creation === undefined && this.publicOnly(child, p)) {
        this.attrs(child, p, []);
        const text = this.textOf(child, p);
        if (text !== undefined) h.creation = text;
      } else if (
        child.name === "langusage" &&
        h.descriptionLanguage === undefined &&
        this.publicOnly(child, p)
      ) {
        this.attrs(child, p, []);
        const loose = child.children
          .filter((c) => typeof c === "string")
          .join("")
          .trim();
        const kids = this.children(child, p, false);
        for (const [i, { el: l, path: lp }] of kids.entries()) {
          if (l.name !== "language" || i > 0 || !this.publicOnly(l, lp)) {
            if (l.name !== "language" || i > 0) this.unknown(lp, l, "langusage");
            continue;
          }
          const a = this.attrs(l, lp, ["langcode", "scriptcode"]);
          this.descriptionLanguage(
            h,
            this.textOf(l, lp),
            this.code(a.get("langcode"), `${lp}/@langcode`),
            this.code(a.get("scriptcode"), `${lp}/@scriptcode`),
          );
        }
        if (loose !== "") {
          if (kids.length === 0) {
            const label = this.clean(loose, p);
            if (label !== "") h.descriptionLanguage = { label };
          } else {
            this.skip(p, "unmapped_text", `Text around the language isn't kept: ${shown(loose)}.`);
          }
        }
      } else this.unknown(p, child, "profiledesc");
    }
  }

  /** EAD3's `languagedeclaration`: the description's language and script. */
  private languagedeclaration(
    el: XmlElement,
    path: Path,
    h: { -readonly [K in keyof EadHeader]?: EadHeader[K] },
  ): void {
    this.attrs(el, path, []);
    let label: string | undefined;
    let code: string | undefined;
    let scriptCode: string | undefined;
    let sawLanguage = false;
    let sawScript = false;
    for (const { el: child, path: p } of this.children(el, path)) {
      if (child.name === "language" && !sawLanguage) {
        sawLanguage = true;
        const a = this.attrs(child, p, ["langcode"]);
        code = this.code(a.get("langcode"), `${p}/@langcode`);
        label = this.textOf(child, p);
      } else if (child.name === "script" && !sawScript) {
        sawScript = true;
        const a = this.attrs(child, p, ["scriptcode"]);
        scriptCode = this.code(a.get("scriptcode"), `${p}/@scriptcode`);
        // The script's name in words has no place in the model; its code does.
        const words = this.textOf(child, p);
        if (words !== undefined && words !== scriptCode) {
          this.skip(p, "unmapped_text", `The script's name isn't kept: ${shown(words)}.`);
        }
      } else this.unknown(p, child, "languagedeclaration");
    }
    this.descriptionLanguage(h, label, code, scriptCode);
  }

  private descriptionLanguage(
    h: { -readonly [K in keyof EadHeader]?: EadHeader[K] },
    words: string | undefined,
    code: string | undefined,
    scriptCode: string | undefined,
  ): void {
    const label = words ?? code;
    if (label === undefined) return;
    h.descriptionLanguage = {
      label,
      ...(code === undefined ? {} : { code }),
      ...(scriptCode === undefined ? {} : { scriptCode }),
    };
  }

  private filedesc(
    el: XmlElement,
    path: Path,
    h: { -readonly [K in keyof EadHeader]?: EadHeader[K] },
    notes: string[],
  ): void {
    this.attrs(el, path, []);
    for (const { el: child, path: p } of this.children(el, path)) {
      if (child.name === "titlestmt") {
        this.attrs(child, p, []);
        for (const { el: t, path: tp } of this.children(child, p)) {
          const key =
            t.name === "titleproper"
              ? "title"
              : t.name === "subtitle"
                ? "subtitle"
                : t.name === "author"
                  ? "author"
                  : undefined;
          if (key === undefined || h[key] !== undefined || !this.publicOnly(t, tp)) {
            if (key === undefined || h[key] !== undefined) this.unknown(tp, t, "titlestmt");
            continue;
          }
          this.attrs(t, tp, []);
          const text = this.textOf(t, tp);
          if (text !== undefined) h[key] = text;
        }
      } else if (child.name === "publicationstmt") {
        this.attrs(child, p, []);
        for (const { el: t, path: tp } of this.children(child, p)) {
          if (t.name === "publisher" && h.publisher === undefined && this.publicOnly(t, tp)) {
            this.attrs(t, tp, []);
            const text = this.textOf(t, tp);
            if (text !== undefined) h.publisher = text;
          } else this.unknown(tp, t, "publicationstmt");
        }
      } else if (child.name === "notestmt") {
        this.attrs(child, p, []);
        const noteName = this.version === "ead3" ? "controlnote" : "note";
        for (const { el: n, path: np } of this.children(child, p)) {
          if (n.name !== noteName || !this.publicOnly(n, np)) {
            if (n.name !== noteName) this.unknown(np, n, "notestmt");
            continue;
          }
          this.attrs(n, np, []);
          for (const { el: para, path: pp } of this.children(n, np)) {
            if (para.name !== "p") {
              this.unknown(pp, para, shown(noteName));
              continue;
            }
            if (!this.publicOnly(para, pp)) continue;
            this.attrs(para, pp, []);
            const text = this.textOf(para, pp);
            if (text !== undefined) notes.push(text);
          }
        }
      } else {
        this.unknown(p, child, "filedesc");
      }
    }
  }

  // -------------------------------------------------------------------------
  // Units.

  unit(
    el: XmlElement,
    path: Path,
    depth: number,
    parent: ArchivalLevel | undefined,
    /** True when what holds the unit (a staff-only ead or dsc) makes it staff-only. */
    heldInternal = false,
  ): EadUnit | undefined {
    this.units += 1;
    if (this.units > MAX_EAD_UNITS) {
      this.fatal ??= {
        code: "too_many_units",
        message: `The finding aid has more than ${String(MAX_EAD_UNITS)} components.`,
      };
      return undefined;
    }
    if (depth > MAX_ARRANGEMENT_DEPTH) {
      this.fatal ??= {
        code: "too_deep",
        message: `Components are nested more than ${String(MAX_ARRANGEMENT_DEPTH)} levels deep.`,
      };
      return undefined;
    }
    const a = this.attrs(el, path, ["level", "otherlevel"]);
    const given = a.get("level");
    if (a.has("otherlevel") && given !== "otherlevel") {
      this.skip(
        `${path}/@otherlevel`,
        "unmapped_attribute",
        `The otherlevel ${shown(a.get("otherlevel"))} isn't used, because the level is ${shown(given ?? "")}.`,
      );
    }
    const fallback: ArchivalLevel = depth === 1 ? "collection" : "file";
    const mapped = levelFromEad(given, a.get("otherlevel"), fallback);
    if (mapped.changed) {
      const from =
        given === "otherlevel" ? `otherlevel:${a.get("otherlevel") ?? ""}` : (given ?? "");
      if (this.levelChanges.length >= MAX_EAD_NOTICES) this.omitted += 1;
      else this.levelChanges.push({ path: shortPath(path), from, to: mapped.level });
    }
    if (parent !== undefined && !canFileUnder(mapped.level, parent)) {
      this.warn(
        path,
        "level_order",
        `A ${mapped.level} can't be filed under a ${parent} in Oculus; it will need moving after import.`,
      );
    }

    const u = {
      level: mapped.level,
      internal: heldInternal || this.internal(el),
      identifiers: [] as string[],
      dates: [] as EadDate[],
      extents: [] as EadExtent[],
      creators: [] as EadName[],
      languages: [] as EadLanguage[],
      containers: [] as EadContainer[],
      physicalLocations: [] as string[],
      abstracts: [] as string[],
      notes: [] as EadNote[],
      accessPoints: [] as EadAccessPoint[],
      links: [] as EadLink[],
      children: [] as EadUnit[],
    };
    const optional: { title?: string; repository?: string } = {};
    let sawDid = false;
    if (u.internal) this.staffOnly += 1;
    try {
      for (const { el: child, path: p } of this.children(el, path)) {
        if (this.fatal !== undefined) return undefined;
        const name = child.name;
        if (name === "did" && !sawDid) {
          sawDid = true;
          this.did(child, p, u, optional);
        } else if (NOTE_KINDS.has(name)) {
          const note = this.note(child, p, name as EadNoteKind);
          if (note !== undefined) u.notes.push(note);
        } else if (name === "descgrp" && this.version === "ead2002") {
          this.descgrp(child, p, u, false);
        } else if (name === "controlaccess") {
          this.controlaccess(child, p, u.accessPoints);
        } else if (name === "dsc" && depth === 1) {
          this.attrs(child, p, [], []);
          // A staff-only dsc makes every component in it staff-only.
          const dscInternal = this.staffOnly === 0 && this.internal(child);
          for (const { el: c, path: cp } of this.children(child, p)) {
            if (C_NAMES.has(c.name)) {
              const unit = this.unit(c, cp, depth + 1, mapped.level, dscInternal);
              if (unit !== undefined) u.children.push(unit);
            } else this.unknown(cp, c, "dsc");
          }
        } else if (C_NAMES.has(name) && depth > 1) {
          const unit = this.unit(child, p, depth + 1, mapped.level);
          if (unit !== undefined) u.children.push(unit);
        } else if ((name === "dao" || name === "daogrp") && this.version === "ead2002") {
          this.dao(child, p, u.links);
        } else {
          this.unknown(p, child, depth === 1 ? "archdesc" : "a component");
        }
      }
    } finally {
      if (u.internal) this.staffOnly -= 1;
    }
    if (!sawDid) this.warn(path, "no_did", "The component has no did, so no title or date.");
    if (optional.title === undefined && u.dates.length === 0) {
      this.warn(path, "no_title", "The component has no title and no date.");
    }
    return { ...u, ...optional };
  }

  private did(
    el: XmlElement,
    path: Path,
    u: {
      identifiers: string[];
      dates: EadDate[];
      extents: EadExtent[];
      creators: EadName[];
      languages: EadLanguage[];
      containers: EadContainer[];
      physicalLocations: string[];
      abstracts: string[];
      links: EadLink[];
    },
    optional: { title?: string; repository?: string },
  ): void {
    this.attrs(el, path, []);
    for (const { el: child, path: p } of this.children(el, path)) {
      const name = child.name;
      if (!this.publicOnly(child, p)) continue;
      switch (name) {
        case "unitid": {
          this.attrs(child, p, [], ["audience"]);
          const id = this.textOf(child, p);
          if (id !== undefined) u.identifiers.push(id);
          break;
        }
        case "unittitle": {
          this.attrs(child, p, [], ["audience"]);
          if (optional.title !== undefined) {
            this.unknown(p, child, "did (a second title)");
            break;
          }
          // EAD 2002 lets a date sit inside the title.
          const inner = this.version === "ead2002" ? new Set(["unitdate"]) : new Set<string>();
          const title = this.textOf(child, p, inner);
          const innerDates =
            this.version === "ead2002"
              ? this.children(child, p, false).filter((c) => c.el.name === "unitdate")
              : [];
          // "Smith papers, <unitdate>1900</unitdate>": the comma belonged to the date.
          if (title !== undefined) {
            const cut = innerDates.length > 0 ? withoutTitleTail(title) || title : title;
            if (cut !== title && /[,;:]/.test(title.slice(cut.length))) {
              this.warn(
                p,
                "title_punctuation_cut",
                `The ${shown(title.slice(cut.length).trim())} before the date inside the title was taken off.`,
              );
            }
            optional.title = cut;
          }
          {
            for (const { el: d, path: dp } of innerDates) {
              const date = this.unitdate(d, dp);
              if (date !== undefined) u.dates.push(date);
            }
          }
          break;
        }
        case "unitdate": {
          const date = this.unitdate(child, p);
          if (date !== undefined) u.dates.push(date);
          break;
        }
        case "unitdatestructured":
          if (this.version === "ead3") this.unitdatestructured(child, p, u.dates);
          else this.unknown(p, child, "did");
          break;
        case "physdesc":
          this.physdesc(child, p, u.extents);
          break;
        case "physdescstructured":
        case "physdescset":
          if (this.version !== "ead3") this.unknown(p, child, "did");
          else if (name === "physdescset") {
            this.attrs(child, p, [], ["audience"]);
            this.skip(p, "structure_flattened", "The physdescset was read as separate extents.");
            for (const { el: s, path: sp } of this.children(child, p)) {
              if (s.name === "physdescstructured" && this.publicOnly(s, sp))
                this.physdescstructured(s, sp, u.extents);
              else if (s.name !== "physdescstructured") this.unknown(sp, s, "physdescset");
            }
          } else this.physdescstructured(child, p, u.extents);
          break;
        case "origination":
          this.attrs(child, p, [], ["audience", "label"]);
          this.labelNotKept(child, p);
          for (const { el: n, path: np } of this.children(child, p)) {
            if (!NAME_ELEMENTS.has(n.name)) {
              this.unknown(np, n, "origination");
              continue;
            }
            if (!this.publicOnly(n, np)) continue;
            const name = this.name(n, np);
            if (name !== undefined) u.creators.push(name);
          }
          break;
        case "langmaterial":
          this.langmaterial(child, p, u.languages);
          break;
        case "repository": {
          this.attrs(child, p, [], ["audience", "label"]);
          this.labelNotKept(child, p);
          if (optional.repository !== undefined) {
            this.unknown(p, child, "did (a second repository)");
            break;
          }
          const names = this.children(child, p);
          const first = names.find((n) => NAME_ELEMENTS.has(n.el.name));
          if (first !== undefined) {
            if (this.publicOnly(first.el, first.path)) {
              this.attrs(first.el, first.path, [], ["audience"]);
              const text = this.termText(first.el, first.path);
              if (text !== undefined) optional.repository = text;
            }
            for (const n of names) if (n !== first) this.unknown(n.path, n.el, "repository");
            // Mixed text beside the name in EAD 2002.
            const loose = child.children
              .filter((c) => typeof c === "string")
              .join("")
              .trim();
            if (loose !== "")
              this.skip(
                p,
                "unmapped_text",
                `Text beside the repository name isn't kept: ${shown(loose)}.`,
              );
          } else if (this.version === "ead2002") {
            const text = this.textOf(child, p);
            if (text !== undefined) optional.repository = text;
          } else {
            for (const n of names) this.unknown(n.path, n.el, "repository");
          }
          break;
        }
        case "container": {
          const a = this.attrs(
            child,
            p,
            [this.version === "ead3" ? "localtype" : "type"],
            ["audience"],
          );
          const value = this.textOf(child, p);
          if (value === undefined) {
            this.emptyNameLost(child, p, a);
            break;
          }
          const type = a.get(this.version === "ead3" ? "localtype" : "type");
          u.containers.push(type === undefined ? { value } : { type, value });
          break;
        }
        case "physloc":
        case "abstract": {
          this.attrs(child, p, [], ["audience"]);
          const text = this.textOf(child, p);
          if (text !== undefined)
            (name === "physloc" ? u.physicalLocations : u.abstracts).push(text);
          break;
        }
        case "dao":
        case "daogrp":
        case "daoset":
          if (
            (name === "daogrp" && this.version !== "ead2002") ||
            (name === "daoset" && this.version !== "ead3")
          ) {
            this.unknown(p, child, "did");
          } else this.dao(child, p, u.links);
          break;
        default:
          this.unknown(p, child, "did");
      }
    }
  }

  private unitdate(el: XmlElement, path: Path): EadDate | undefined {
    if (!this.publicOnly(el, path)) return undefined;
    const typeAttr = this.version === "ead3" ? "unitdatetype" : "type";
    const a = this.attrs(el, path, ["normal", typeAttr, "era", "calendar"], ["audience"]);
    for (const [attr, usual] of [
      ["era", "ce"],
      ["calendar", "gregorian"],
    ] as const) {
      const value = a.get(attr);
      if (value !== undefined && value !== usual) {
        this.skip(
          `${path}/@${attr}`,
          "unmapped_attribute",
          `The ${attr} ${shown(value)} isn't kept.`,
        );
      }
    }
    const text = this.textOf(el, path);
    const normal = this.normal(a.get("normal"), `${path}/@normal`);
    if (text === undefined) {
      if (normal === undefined) return undefined;
      this.warn(
        path,
        "date_text_from_normal",
        "The date had no text, so its normal form was used.",
      );
    }
    const date: { text: string; normal?: string; type?: "inclusive" | "bulk" } = {
      text: text ?? normal ?? "",
    };
    if (normal !== undefined) date.normal = normal;
    const type = a.get(typeAttr);
    if (type === "inclusive" || type === "bulk") date.type = type;
    else if (type !== undefined)
      this.skip(
        `${path}/@${typeAttr}`,
        "unmapped_attribute",
        `The date type ${shown(type)} isn't kept.`,
      );
    this.checkDate(date, path);
    return date;
  }

  private checkDate(date: EadDate, path: Path): void {
    const edtf = eadDateEdtf(date);
    if (!edtf.ok) {
      this.warn(
        path,
        "date_not_edtf",
        `The date ${shown(date.text)} can't safely be read as EDTF, so it stays as text: ${edtf.issues[0]?.message ?? ""}`,
      );
    }
  }

  private unitdatestructured(el: XmlElement, path: Path, dates: EadDate[]): void {
    const a = this.attrs(el, path, ["unitdatetype", "era", "calendar"], ["audience"]);
    const type = a.get("unitdatetype");
    const read = (d: XmlElement, p: Path): void => {
      if (!this.publicOnly(d, p)) return;
      if (d.name === "datesingle") {
        const da = this.attrs(d, p, ["standarddate"]);
        const text = this.textOf(d, p);
        const std = this.normal(da.get("standarddate"), `${p}/@standarddate`);
        const t = text ?? std;
        if (t === undefined) return;
        const date: { text: string; normal?: string; type?: "inclusive" | "bulk" } = { text: t };
        if (std !== undefined) date.normal = std;
        if (type === "inclusive" || type === "bulk") date.type = type;
        this.checkDate(date, p);
        dates.push(date);
      } else if (d.name === "daterange") {
        this.attrs(d, p, []);
        let from: { text?: string; std?: string } = {};
        let to: { text?: string; std?: string } = {};
        for (const { el: end, path: ep } of this.children(d, p)) {
          if (end.name !== "fromdate" && end.name !== "todate") {
            this.unknown(ep, end, "daterange");
            continue;
          }
          const ea = this.attrs(end, ep, ["standarddate"]);
          const v: { text?: string; std?: string } = {};
          const text = this.textOf(end, ep);
          if (text !== undefined) v.text = text;
          const std = this.normal(ea.get("standarddate"), `${ep}/@standarddate`);
          if (std !== undefined) v.std = std;
          const taken = end.name === "fromdate" ? from : to;
          if (taken.text !== undefined || taken.std !== undefined) {
            this.unknown(ep, end, `daterange (a second ${end.name})`);
          } else if (end.name === "fromdate") from = v;
          else to = v;
        }
        const f = from.text ?? from.std ?? "";
        const t = to.text ?? to.std ?? "";
        if (f === "" && t === "") return;
        const date: { text: string; normal?: string; type?: "inclusive" | "bulk" } = {
          text: this.fit(f !== "" && t !== "" ? `${f}-${t}` : f !== "" ? `${f}-` : `-${t}`, p),
        };
        if (from.std !== undefined || to.std !== undefined) {
          date.normal = `${from.std ?? ".."}/${to.std ?? ".."}`;
        }
        if (type === "inclusive" || type === "bulk") date.type = type;
        this.skip(p, "structure_flattened", "The date range was kept as one date.");
        this.checkDate(date, p);
        dates.push(date);
      } else this.unknown(p, d, "unitdatestructured");
    };
    for (const { el: d, path: p } of this.children(el, path)) {
      if (d.name === "dateset") {
        this.attrs(d, p, []);
        this.skip(
          p,
          "structure_flattened",
          "The dates in the dateset were kept as separate dates.",
        );
        for (const { el: dd, path: dp } of this.children(d, p)) read(dd, dp);
      } else read(d, p);
    }
  }

  private physdesc(el: XmlElement, path: Path, extents: EadExtent[]): void {
    this.attrs(el, path, [], ["audience", "label"]);
    this.labelNotKept(el, path);
    if (this.version === "ead3") {
      const text = this.textOf(el, path);
      if (text !== undefined) extents.push({ text });
      return;
    }
    // Plain text ("5 boxes") is the extent itself, so it isn't reported as
    // stray; text beside extent elements is.
    if (!el.children.some((c) => typeof c !== "string")) {
      const text = this.textOf(el, path);
      if (text !== undefined) extents.push({ text });
      return;
    }
    for (const { el: k, path: p } of this.children(el, path)) {
      if (k.name !== "extent") {
        this.unknown(p, k, "physdesc");
        continue;
      }
      if (!this.publicOnly(k, p)) continue;
      const a = this.attrs(k, p, ["unit", "type"], ["audience"]);
      const text = this.textOf(k, p);
      if (text === undefined) continue;
      const unit = a.get("unit");
      const type = a.get("type");
      if (unit !== undefined && /^\d+(?:\.\d+)?$/.test(text)) {
        const e: { quantity: string; unit: string; measure?: "carrier" | "materialtype" } = {
          quantity: text,
          unit,
        };
        if (type === "carrier" || type === "materialtype") e.measure = type;
        else if (type !== undefined && type !== "spaceoccupied") {
          this.skip(
            `${p}/@type`,
            "unmapped_attribute",
            `The extent type ${shown(type)} isn't kept.`,
          );
        }
        extents.push(e);
      } else {
        if (unit !== undefined) {
          this.warn(
            p,
            "extent_as_text",
            "The extent isn't a plain number, so it was kept as text with its unit.",
          );
        }
        if (type !== undefined)
          this.skip(
            `${p}/@type`,
            "unmapped_attribute",
            `The extent type ${shown(type)} isn't kept.`,
          );
        extents.push({ text: unit === undefined ? text : this.fit(`${text} ${unit}`, p) });
      }
    }
  }

  private physdescstructured(el: XmlElement, path: Path, extents: EadExtent[]): void {
    const a = this.attrs(el, path, ["coverage", "physdescstructuredtype"], ["audience"]);
    let quantity: string | undefined;
    let unit: string | undefined;
    for (const { el: k, path: p } of this.children(el, path)) {
      if ((k.name === "quantity" || k.name === "unittype") && this.publicOnly(k, p)) {
        this.attrs(k, p, []);
        const text = this.textOf(k, p);
        if ((k.name === "quantity" ? quantity : unit) !== undefined) {
          this.unknown(p, k, `physdescstructured (a second ${k.name})`);
        } else if (k.name === "quantity") quantity = text;
        else unit = text;
      } else if (k.name !== "quantity" && k.name !== "unittype")
        this.unknown(p, k, "physdescstructured");
    }
    if (quantity === undefined || unit === undefined) {
      if (quantity !== undefined || unit !== undefined) {
        extents.push({ text: [quantity, unit].filter((x) => x !== undefined).join(" ") });
        this.warn(
          path,
          "extent_as_text",
          "The extent has no quantity or no unit, so it was kept as text.",
        );
      }
      return;
    }
    const coverage = a.get("coverage");
    if (coverage !== undefined && coverage !== "whole") {
      this.skip(
        `${path}/@coverage`,
        "unmapped_attribute",
        `The coverage ${shown(coverage)} isn't kept.`,
      );
    }
    // The unit of a counted extent is written as an attribute in EAD 2002.
    if (!/^\d+(?:\.\d+)?$/.test(quantity) || unit.length > MAX_XML_ATTRIBUTE_LENGTH) {
      this.warn(
        path,
        "extent_as_text",
        "The quantity isn't a plain number (or the unit is very long), so the extent was kept as text.",
      );
      extents.push({ text: this.fit(`${quantity} ${unit}`, path) });
      return;
    }
    const e: { quantity: string; unit: string; measure?: "carrier" | "materialtype" } = {
      quantity,
      unit,
    };
    const type = a.get("physdescstructuredtype");
    if (type === "carrier" || type === "materialtype") e.measure = type;
    else if (type !== undefined && type !== "spaceoccupied") {
      this.skip(
        `${path}/@physdescstructuredtype`,
        "unmapped_attribute",
        `The extent type ${shown(type)} isn't kept.`,
      );
    }
    extents.push(e);
  }

  private name(el: XmlElement, path: Path): EadName | undefined {
    const v3 = this.version === "ead3";
    const a = this.attrs(
      el,
      path,
      [v3 ? "identifier" : "authfilenumber", "source", v3 ? "relator" : "role"],
      ["audience"],
    );
    const label = this.termText(el, path);
    if (label === undefined) {
      this.emptyNameLost(el, path, a);
      return undefined;
    }
    const n: {
      element: EadNameElement;
      label: string;
      identifier?: string;
      source?: string;
      role?: string;
    } = {
      element: el.name as EadNameElement,
      label,
    };
    const identifier = a.get(v3 ? "identifier" : "authfilenumber");
    if (identifier !== undefined) n.identifier = identifier;
    const source = this.code(a.get("source"), `${path}/@source`);
    if (source !== undefined) n.source = source;
    const role = a.get(v3 ? "relator" : "role");
    if (role !== undefined) n.role = role;
    return n;
  }

  /**
   * A name or access point with attributes and no text
   * (`<persname authfilenumber="n123"/>`) is dropped whole: said, with what
   * it carried (S-069b2). Its identifier is unchecked text and is only shown.
   */
  private emptyNameLost(el: XmlElement, path: Path, kept: Map<string, string>): void {
    if (kept.size === 0) return;
    const carried = [...kept.keys()].map((k) => shown(k)).join(", ");
    this.warn(
      path,
      "name_without_text",
      `The ${shown(el.name)} has no text, so it was left out with its ${carried}.`,
    );
  }

  private langmaterial(el: XmlElement, path: Path, languages: EadLanguage[]): void {
    this.attrs(el, path, [], ["audience", "label"]);
    this.labelNotKept(el, path);
    const read = (l: XmlElement, p: Path): void => {
      if (!this.publicOnly(l, p)) return;
      const a = this.attrs(l, p, ["langcode"]);
      const code = this.code(a.get("langcode"), `${p}/@langcode`);
      const label = this.textOf(l, p) ?? code;
      if (label === undefined) return;
      languages.push(code === undefined ? { label } : { label, code });
    };
    const loose = el.children
      .filter((c) => typeof c === "string")
      .join("")
      .trim();
    if (loose !== "") {
      const kids = el.children.filter((c) => typeof c !== "string");
      if (kids.length === 0) {
        const label = this.clean(loose, path);
        if (label !== "") languages.push({ label });
        return;
      }
      this.skip(path, "unmapped_text", `Text around the languages isn't kept: ${shown(loose)}.`);
    }
    for (const { el: l, path: p } of this.children(el, path, false)) {
      if (l.name === "language") read(l, p);
      else if (l.name === "languageset" && this.version === "ead3") {
        this.attrs(l, p, []);
        for (const { el: ll, path: lp } of this.children(l, p)) {
          if (ll.name === "language") read(ll, lp);
          else this.unknown(lp, ll, "languageset");
        }
      } else this.unknown(p, l, "langmaterial");
    }
  }

  private dao(el: XmlElement, path: Path, links: EadLink[]): void {
    if (!this.publicOnly(el, path)) return;
    const one = (d: XmlElement, p: Path): void => {
      if (!this.publicOnly(d, p)) return;
      let url: string | undefined;
      let label: string | undefined;
      if (this.version === "ead3") {
        const a = this.attrs(d, p, ["href", "linktitle"], ["daotype", "audience"]);
        const daotype = d.attributes.find((x) => x.ns === "" && x.name === "daotype")?.value;
        if (daotype !== undefined && normalizeEadText(daotype).toLowerCase() !== "unknown") {
          this.skip(
            `${p}/@daotype`,
            "unmapped_attribute",
            `The link type ${shown(daotype)} isn't kept; links are written as "unknown".`,
          );
        }
        url = a.get("href");
        label = a.get("linktitle");
      } else {
        const a = this.attrs(
          d,
          p,
          ["href", "xlink:href", "title", "xlink:title"],
          ["xlink:type", "linktype", "audience"],
        );
        url = a.get("xlink:href") ?? a.get("href");
        label = a.get("xlink:title") ?? a.get("title");
        for (const [both, plain] of [
          ["xlink:href", "href"],
          ["xlink:title", "title"],
        ] as const) {
          if (a.has(both) && a.has(plain)) {
            this.skip(
              `${p}/@${plain}`,
              "unmapped_attribute",
              `${shown(plain)} isn't kept: ${shown(both)} is used instead.`,
            );
          }
        }
      }
      for (const { el: k, path: kp } of this.children(d, p)) this.unknown(kp, k, shown(d.name));
      if (url === undefined) {
        this.warn(
          p,
          "link_without_address",
          "The digital object has no address, so it was left out.",
        );
        return;
      }
      // The address as the file gave it: cleaning would quietly change it.
      const usedKey =
        this.version === "ead3"
          ? "href"
          : d.attributes.some((a) => this.attrKey(a.name, a.ns) === "xlink:href")
            ? "xlink:href"
            : "href";
      const raw = d.attributes.find((a) => this.attrKey(a.name, a.ns) === usedKey)?.value;
      const rawBad = raw !== undefined && textProblem(raw) !== undefined;
      if (raw !== undefined && raw !== url && !rawBad && normalizeEadText(raw) === url) {
        this.warn(
          `${p}/@${usedKey}`,
          "link_trimmed",
          "White space around or inside the address was removed.",
        );
      }
      const problem = webUrlProblem(url);
      if (problem !== undefined || textProblem(url) !== undefined || rawBad) {
        this.warn(
          p,
          "bad_url",
          `The digital object's address ${shown(url)} ${problem ?? "has bad characters"}, so it was left out.`,
        );
        return;
      }
      const link: { url: string; label?: string } = { url };
      if (label !== undefined) link.label = this.clean(label, p);
      links.push(link);
    };
    if (el.name === "dao") {
      one(el, path);
      return;
    }
    // daogrp (EAD 2002) or daoset (EAD3): read each link in it.
    this.attrs(el, path, [], ["xlink:type", "audience"]);
    this.skip(
      path,
      "structure_flattened",
      `The links in ${shown(el.name)} were kept as separate links.`,
    );
    for (const { el: d, path: p } of this.children(el, path)) {
      if (
        (el.name === "daogrp" && d.name === "daoloc") ||
        (el.name === "daoset" && d.name === "dao")
      )
        one(d, p);
      else this.unknown(p, d, shown(el.name));
    }
  }

  /**
   * EAD 2002's `descgrp`: a group of notes (Archivists' Toolkit wraps the
   * access, use and acquisition notes in one). Its notes are kept as the
   * unit's own, in order; the grouping and its heading aren't. A staff-only
   * group makes each of its notes staff-only, and its access points, which
   * can't carry the mark, are left out.
   */
  private descgrp(
    el: XmlElement,
    path: Path,
    u: { notes: EadNote[]; accessPoints: EadAccessPoint[] },
    held: boolean,
  ): void {
    const internal = held || this.internal(el);
    this.attrs(el, path, [], ["audience"]);
    this.skip(
      path,
      "structure_flattened",
      "The notes grouped in this descgrp were kept as separate notes; the grouping isn't kept.",
    );
    for (const { el: k, path: p } of this.children(el, path)) {
      if (this.fatal !== undefined) return;
      if (NOTE_KINDS.has(k.name)) {
        const note = this.note(k, p, k.name as EadNoteKind, internal);
        if (note !== undefined) u.notes.push(note);
      } else if (k.name === "descgrp") {
        this.descgrp(k, p, u, internal);
      } else if (k.name === "controlaccess") {
        if (internal && this.staffOnly === 0) {
          this.warn(
            p,
            "internal_left_out",
            `"controlaccess" is in a staff-only descgrp (audience="internal") and can't be kept as staff-only here, so it was left out.`,
          );
        } else this.controlaccess(k, p, u.accessPoints);
      } else this.unknown(p, k, "descgrp");
    }
  }

  private note(
    el: XmlElement,
    path: Path,
    kind: EadNoteKind,
    /** True inside a staff-only `descgrp`: the note is staff-only too. */
    held = false,
  ): EadNote | undefined {
    const internal = held || this.internal(el);
    const inside = internal || this.staffOnly > 0;
    this.attrs(el, path, [], ["audience"]);
    let head: string | undefined;
    const paragraphs: string[] = [];
    const walk = (node: XmlElement, p0: Path, nested: boolean): void => {
      for (const { el: k, path: p } of this.children(node, p0)) {
        // Staff-only parts of a public note can't be marked, so they're left out.
        if (!inside && !this.publicOnly(k, p)) continue;
        if (k.name === "head") {
          this.attrs(k, p, [], ["audience"]);
          const text = this.textOf(k, p);
          if (text === undefined) continue;
          if (!nested && head === undefined && paragraphs.length === 0) head = text;
          else {
            paragraphs.push(text);
            this.skip(
              p,
              "structure_flattened",
              "A heading inside the note was kept as a paragraph.",
            );
          }
        } else if (k.name === "p") {
          this.attrs(k, p, [], ["audience"]);
          const text = this.textOf(k, p);
          if (text !== undefined) paragraphs.push(text);
        } else if (
          k.name === "list" ||
          k.name === "chronlist" ||
          k.name === "blockquote" ||
          k.name === kind
        ) {
          this.attrs(k, p, [], ["audience", "type", "listtype", "numeration", "mark"]);
          this.skip(p, "structure_flattened", `The ${shown(k.name)} was kept as paragraphs.`);
          if (k.name === "list") this.listItems(k, p, paragraphs);
          else if (k.name === "chronlist") this.chronItems(k, p, paragraphs);
          else walk(k, p, true);
        } else this.unknown(p, k, shown(kind));
      }
    };
    // Inside a staff-only note every part is staff-only too, so marked parts
    // are kept (under the note's mark) rather than left out.
    if (internal) this.staffOnly += 1;
    try {
      walk(el, path, false);
    } finally {
      if (internal) this.staffOnly -= 1;
    }
    if (paragraphs.length === 0) {
      if (head !== undefined)
        this.skip(
          path,
          "unmapped_element",
          `The ${shown(kind)} has only a heading, so it isn't kept.`,
        );
      return undefined;
    }
    return head === undefined
      ? { kind, paragraphs, internal }
      : { kind, head, paragraphs, internal };
  }

  private listItems(list: XmlElement, path: Path, out: string[]): void {
    for (const { el: k, path: p } of this.children(list, path)) {
      if (k.name === "head" || k.name === "item" || k.name === "listhead") {
        this.attrs(k, p, [], ["audience"]);
        const text = this.textOf(k, p);
        if (text !== undefined) out.push(text);
      } else if (k.name === "defitem") {
        this.attrs(k, p, [], ["audience"]);
        const parts: string[] = [];
        for (const { el: d, path: dp } of this.children(k, p)) {
          // Whatever the part is called: children() trusts its caller with
          // the elements that carry a mark (a note, a component), and here
          // any name is read as text.
          if (!this.publicOnly(d, dp)) continue;
          this.attrs(d, dp, [], ["audience"]);
          const text = this.textOf(d, dp);
          if (text !== undefined) parts.push(text);
        }
        if (parts.length > 0) out.push(this.fit(parts.join(": "), p));
      } else this.unknown(p, k, "list");
    }
  }

  private chronItems(list: XmlElement, path: Path, out: string[]): void {
    for (const { el: k, path: p } of this.children(list, path)) {
      if (k.name === "head") {
        this.attrs(k, p, [], ["audience"]);
        const text = this.textOf(k, p);
        if (text !== undefined) out.push(text);
      } else if (k.name === "chronitem" || k.name === "listhead") {
        this.attrs(k, p, [], ["audience"]);
        const parts: string[] = [];
        for (const { el: d, path: dp } of this.children(k, p)) {
          if (!this.publicOnly(d, dp)) continue; // any name is read as text here, as in a list
          this.attrs(d, dp, [], ["audience"]);
          if (d.name === "eventgrp" || d.name === "chronitemset") {
            for (const { el: e, path: ep } of this.children(d, dp)) {
              if (!this.publicOnly(e, ep)) continue;
              this.attrs(e, ep, [], ["audience"]);
              const text = this.textOf(e, ep);
              if (text !== undefined) parts.push(text);
            }
          } else {
            const text = this.textOf(d, dp);
            if (text !== undefined) parts.push(text);
          }
        }
        if (parts.length > 0)
          out.push(
            this.fit(
              parts.length > 1
                ? `${parts[0] ?? ""}: ${parts.slice(1).join("; ")}`
                : (parts[0] ?? ""),
              p,
            ),
          );
      } else this.unknown(p, k, "chronlist");
    }
  }

  private controlaccess(el: XmlElement, path: Path, out: EadAccessPoint[]): void {
    if (!this.publicOnly(el, path)) return;
    this.attrs(el, path, [], ["audience"]);
    const v3 = this.version === "ead3";
    for (const { el: k, path: p } of this.children(el, path)) {
      if (k.name === "controlaccess") {
        this.controlaccess(k, p, out);
      } else if (ACCESS_ELEMENTS.has(k.name)) {
        if (!this.publicOnly(k, p)) continue;
        const a = this.attrs(k, p, [v3 ? "identifier" : "authfilenumber", "source"], ["audience"]);
        const label = this.termText(k, p);
        if (label === undefined) {
          this.emptyNameLost(k, p, a);
          continue;
        }
        const term: {
          element: EadAccessElement;
          label: string;
          identifier?: string;
          source?: string;
        } = {
          element: k.name as EadAccessElement,
          label,
        };
        const identifier = a.get(v3 ? "identifier" : "authfilenumber");
        if (identifier !== undefined) term.identifier = identifier;
        const source = this.code(a.get("source"), `${p}/@source`);
        if (source !== undefined) term.source = source;
        out.push(term);
      } else this.unknown(p, k, "controlaccess");
    }
  }
}

/** Elements only EAD 1.0 has, directly in an archdesc or a component. */
const EAD1_ONLY: ReadonlySet<string> = new Set(["admininfo", "add", "organization"]);

/**
 * Whether a file with no namespace is EAD 1.0 (1998): its DOCTYPE says so
 * (the public identifier ends "(EAD) Version 1.0)//EN", or names
 * `ead.dtd` of version 1.0), or its archdesc holds an element only that
 * version has. EAD 2002 has no namespace either when it is DTD-era.
 */
function isEad1(root: XmlElement, doctype: string | undefined): boolean {
  if (doctype !== undefined && /\(EAD\)\s+Version\s+1\.0\b/i.test(doctype)) return true;
  if (doctype !== undefined && /\bVersion\s+2002\b/i.test(doctype)) return false;
  // The archdesc, its dsc and every component below, however deep: a loop
  // with its own list, so a deep file can't run the stack out.
  const within: XmlElement[] = [];
  for (const child of root.children) {
    if (typeof child !== "string" && child.name === "archdesc") {
      within.push(child);
      break;
    }
  }
  for (let unit = within.pop(); unit !== undefined; unit = within.pop()) {
    for (const child of unit.children) {
      if (typeof child === "string") continue;
      if (EAD1_ONLY.has(child.name)) return true;
      if (child.name === "dsc" || C_NAMES.has(child.name)) within.push(child);
    }
  }
  return false;
}

function refuse(code: string, message: string): Validated<EadRead> {
  return { ok: false, issues: [issue([], code, message)] };
}

/** Which EAD a root element is, or why it can't be read. */
function versionOf(
  root: XmlElement,
): { version: EadVersion; ns: string } | { code: string; message: string } {
  if (root.name !== "ead") {
    return {
      code: "not_ead",
      message: `This isn't an EAD file: its root element is ${shown(root.name)}, not "ead".`,
    };
  }
  if (root.ns === EAD2002_NAMESPACE) return { version: "ead2002", ns: root.ns };
  if (root.ns === EAD3_NAMESPACE) return { version: "ead3", ns: root.ns };
  if (root.ns === "") {
    const hasControl = root.children.some((c) => typeof c !== "string" && c.name === "control");
    if (hasControl) {
      return {
        code: "ead3_without_namespace",
        message: `This looks like EAD3 without its namespace. Add xmlns="${EAD3_NAMESPACE}" to the ead element and try again.`,
      };
    }
    return { version: "ead2002", ns: "" };
  }
  // Any other namespace of the standard's keepers, or one that names a
  // numbered EAD ("ead4", "ead/v4", "ead-4"), is an EAD Oculus doesn't know
  // yet; anything else isn't EAD at all.
  const later =
    /(^|[^a-z])ead[^a-z0-9]{0,3}v?\d|^https?:\/\/([a-z0-9-]+\.)*archivists\.org\/|^https?:\/\/(www\.)?loc\.gov\/ead\//i.exec(
      root.ns,
    );
  if (later !== null) {
    return {
      code: "unsupported_version",
      message: `This file is in a version of EAD that Oculus can't read yet (namespace ${shown(root.ns, 100)}). Oculus reads EAD 2002 and EAD3 1.x.`,
    };
  }
  return {
    code: "not_ead",
    message: `This isn't an EAD file: its namespace is ${shown(root.ns, 100)}.`,
  };
}

/**
 * Read an EAD file (text or bytes) into the finding-aid model with a report
 * of everything not mapped. Refuses what isn't safe XML, isn't EAD, or is a
 * version Oculus doesn't know. Never throws.
 */
export function readEad(input: string | Uint8Array): Validated<EadRead> {
  const parsed = parseXmlDocument(input);
  if (!parsed.ok) return parsed;
  const { root, doctype } = parsed.value;
  const found = versionOf(root);
  if ("code" in found) return refuse(found.code, found.message);
  const r = new Reader(found.version, found.ns);
  if (found.ns === "" && isEad1(root, doctype)) {
    r.warn(
      "/ead",
      "ead_1_0",
      "This file is EAD version 1.0 (1998). It was read by the EAD 2002 rules: what version 1.0 names differently (admininfo, add, organization and others) isn't kept, and each such element is listed in this report.",
    );
  }

  try {
    r.attrs(root, "/ead", [], ["xsi:schemaLocation"]);
    // A staff-only ead makes the whole finding aid staff-only.
    const rootInternal = r.internal(root);
    let headerEl: XmlElement | undefined;
    let headerPath = "/ead/eadheader[1]";
    let archdesc: { el: XmlElement; path: Path } | undefined;
    const headerName = found.version === "ead3" ? "control" : "eadheader";
    for (const child of r.children(root, "/ead")) {
      if (child.el.name === headerName && headerEl === undefined) {
        headerEl = child.el;
        headerPath = child.path;
      } else if (child.el.name === "archdesc" && archdesc === undefined) {
        archdesc = child;
      } else r.unknown(child.path, child.el, "ead");
    }
    if (archdesc === undefined)
      return refuse("no_archdesc", "The file has no archdesc, so there is nothing to read.");
    const header = r.header(headerEl, headerPath, rootInternal);
    const unit = r.unit(archdesc.el, archdesc.path, 1, undefined, rootInternal);
    if (r.fatal !== undefined) return refuse(r.fatal.code, r.fatal.message);
    if (unit === undefined) return refuse("no_archdesc", "The archdesc couldn't be read.");
    // What the reader returns always passes validateFindingAid (D-110). Each
    // value is fitted as it is read; this is the net under that, so a gap in
    // it refuses the file instead of handing on a model the writer and the
    // import would refuse later with no word about why.
    const findingAid: FindingAid = { header, archdesc: unit };
    const checked = validateFindingAid(findingAid);
    if (!checked.ok) {
      const first = checked.issues[0];
      return refuse(
        "unreadable",
        `The file couldn't be read into a finding aid Oculus can keep${
          first === undefined ? "" : ` (${first.path.join("/")}: ${first.message})`
        }.`,
      );
    }
    return {
      ok: true,
      value: {
        findingAid,
        report: {
          version: found.version,
          namespaced: found.ns !== "",
          unmapped: r.unmapped,
          warnings: r.warnings,
          levelChanges: r.levelChanges,
          omitted: r.omitted,
        },
      },
    };
  } catch (err) {
    // Deep recursion is bounded by MAX_XML_DEPTH; this is a last resort.
    return refuse(
      "unreadable",
      `The file couldn't be read: ${err instanceof Error ? err.message : "unknown error"}.`,
    );
  }
}
