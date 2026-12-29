/**
 * MODS (Metadata Object Description Schema) 3.8 for a public record
 * (T-160a, D-483): the Library of Congress's XML description for
 * library-style digital objects, written from the same public Dublin Core
 * values the record's page, JSON-LD and OAI-PMH record are written from
 * (`PublicOutput.dublinCore`), so it holds exactly what those hold and
 * nothing a site keeps staff-only. Pure: no reading, no clock.
 *
 * Its own entry point (`@oculus/core/mods`, as MARC is): the one-request
 * start-up and the admin never load it.
 *
 * Mapping (each Dublin Core term to the MODS element a cataloger would
 * choose; MODS 3.8's own crosswalk from Dublin Core, LoC 2006, is the guide):
 * - `title` → `titleInfo/title`; `alternative` → `titleInfo type="alternative"`
 * - `creator` → `name/namePart` with `role/roleTerm` "creator"; `contributor`
 *   with "contributor"
 * - `type`: a DCMI Type that has a MODS resource type is `typeOfResource`
 *   (`Collection` is `mixed material` with `collection="yes"`); any other
 *   value is a `genre`
 * - `date` → `originInfo/dateIssued`, `created` → `dateCreated`, `publisher`
 * - `extent`, `medium` and `format` → `physicalDescription` (`extent`, `form`,
 *   and `internetMediaType` for a media type)
 * - `abstract` → `abstract`; `description` → `note`; `provenance` → `note
 *   type="ownership"`; `bibliographicCitation` → `note type="preferred
 *   citation"`
 * - `subject` → `subject/topic`; `spatial` and `coverage` →
 *   `subject/geographic`; `temporal` → `subject/temporal`
 * - `identifier` → `identifier`; the record's address → `location/url` and
 *   `identifier type="uri"`
 * - `language` → `language/languageTerm type="text"`
 * - `rights`, `license` and `rightsHolder` → `accessCondition type="use and
 *   reproduction"`; `accessRights` → `accessCondition type="restriction on
 *   access"`
 * - `isPartOf` → `relatedItem type="host"`; `hasPart` → `constituent`;
 *   `source` → `original`; `isFormatOf`, `hasFormat` → `otherFormat`;
 *   `replaces` → `preceding`; `isReplacedBy` → `succeeding`; `relation` →
 *   `relatedItem` with no type. Each related item holds a `titleInfo/title`
 *   with the value's text.
 *
 * Validated in the tests against the Library of Congress's MODS 3.8 schema
 * (`vendor/mods/`). The file never carries `xlink` or `xml` attributes.
 */
import type { DublinCoreValues } from "./public-output.js";
import { issue, type Validated } from "./issues.js";

export const MODS_NAMESPACE = "http://www.loc.gov/mods/v3";
const MODS_SCHEMA = "http://www.loc.gov/standards/mods/v3/mods-3-8.xsd";

/** The most characters one MODS record may hold. */
export const MAX_MODS_CHARS = 1_000_000;

export interface ModsOptions {
  /** The record's own public address, written as `location/url` and a `uri` identifier. */
  readonly url?: string;
  /** The organization holding it, written as `recordInfo/recordContentSource`. */
  readonly source?: string;
  /** When the record was made (`recordInfo/recordCreationDate`), an ISO 8601 date or time. */
  readonly recordedAt?: string;
}

/** DCMI Type Vocabulary names that are a MODS `typeOfResource`. */
const RESOURCE_TYPES: ReadonlyMap<string, string> = new Map([
  ["text", "text"],
  ["stillimage", "still image"],
  ["image", "still image"],
  ["movingimage", "moving image"],
  ["sound", "sound recording"],
  ["physicalobject", "three dimensional object"],
  ["software", "software, multimedia"],
  ["interactiveresource", "software, multimedia"],
  ["dataset", "software, multimedia"],
  ["collection", "mixed material"],
]);

const ACCESS_USE = ["rights", "license", "rightsHolder"] as const;

const RELATED: readonly (readonly [string, string | undefined])[] = [
  ["isPartOf", "host"],
  ["hasPart", "constituent"],
  ["source", "original"],
  ["isFormatOf", "otherFormat"],
  ["hasFormat", "otherFormat"],
  ["replaces", "preceding"],
  ["isReplacedBy", "succeeding"],
  ["relation", undefined],
];

const MEDIA_TYPE = /^[a-z]+\/[a-z0-9][a-z0-9.+-]*$/i;

// Characters XML 1.0 cannot hold. With `u`, a surrogate is only one that stands alone.
// eslint-disable-next-line no-control-regex
const NOT_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿\ud800-\udfff]/gu;

function esc(text: string): string {
  return text
    .replace(NOT_XML, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\r/g, "&#13;");
}

function clean(values: readonly string[] | undefined): string[] {
  return (values ?? []).map((v) => v.trim()).filter((v) => v !== "");
}

/** `<tag>text</tag>` for each text, indented. */
function each(tag: string, texts: readonly string[], attrs = ""): string[] {
  return texts.map((t) => `  <${tag}${attrs}>${esc(t)}</${tag}>`);
}

/**
 * The MODS record of a public record's Dublin Core values, as an XML document.
 * Refused when the record has no title (MODS has nothing to say without one)
 * or the text is over `MAX_MODS_CHARS`. Never throws.
 */
export function modsFromDublinCore(
  dublinCore: DublinCoreValues,
  options: ModsOptions = {},
): Validated<string> {
  try {
    const titles = clean(dublinCore.title);
    if (titles.length === 0) {
      return {
        ok: false,
        issues: [issue(["title"], "no_title", "A MODS record needs the record's title.")],
      };
    }
    const lines: string[] = [];
    const first = titles[0] ?? "";
    lines.push(`  <titleInfo><title>${esc(first)}</title></titleInfo>`);
    for (const t of [...titles.slice(1), ...clean(dublinCore.alternative)]) {
      lines.push(`  <titleInfo type="alternative"><title>${esc(t)}</title></titleInfo>`);
    }
    for (const [term, role] of [
      ["creator", "creator"],
      ["contributor", "contributor"],
    ] as const) {
      for (const name of clean(dublinCore[term])) {
        lines.push(
          `  <name><namePart>${esc(name)}</namePart><role><roleTerm type="text">${role}</roleTerm></role></name>`,
        );
      }
    }
    // The resource type, then genres.
    const genres: string[] = [];
    let collection = false;
    let resource: string | undefined;
    for (const type of clean(dublinCore.type)) {
      const known = RESOURCE_TYPES.get(type.toLowerCase().replace(/\s+/g, ""));
      if (known !== undefined && resource === undefined) {
        resource = known;
        collection = type.toLowerCase() === "collection";
      } else {
        genres.push(type);
      }
    }
    if (resource !== undefined) {
      lines.push(
        `  <typeOfResource${collection ? ' collection="yes"' : ""}>${resource}</typeOfResource>`,
      );
    }
    lines.push(...each("genre", genres));
    // Where and when it was made or published.
    const issued = clean(dublinCore.date);
    const created = clean(dublinCore.created);
    const publisher = clean(dublinCore.publisher);
    if (issued.length + created.length + publisher.length > 0) {
      lines.push("  <originInfo>");
      for (const p of publisher) lines.push(`    <publisher>${esc(p)}</publisher>`);
      for (const d of issued) lines.push(`    <dateIssued>${esc(d)}</dateIssued>`);
      for (const d of created) lines.push(`    <dateCreated>${esc(d)}</dateCreated>`);
      lines.push("  </originInfo>");
    }
    for (const l of clean(dublinCore.language)) {
      lines.push(`  <language><languageTerm type="text">${esc(l)}</languageTerm></language>`);
    }
    // What it looks like.
    const formats = clean(dublinCore.format);
    const media = formats.filter((f) => MEDIA_TYPE.test(f));
    const forms = [...clean(dublinCore.medium), ...formats.filter((f) => !MEDIA_TYPE.test(f))];
    const extents = clean(dublinCore.extent);
    if (media.length + forms.length + extents.length > 0) {
      lines.push("  <physicalDescription>");
      for (const f of forms) lines.push(`    <form>${esc(f)}</form>`);
      for (const m of media) lines.push(`    <internetMediaType>${esc(m)}</internetMediaType>`);
      for (const e of extents) lines.push(`    <extent>${esc(e)}</extent>`);
      lines.push("  </physicalDescription>");
    }
    lines.push(...each("abstract", clean(dublinCore.abstract)));
    lines.push(...each("note", clean(dublinCore.description)));
    lines.push(...each("note", clean(dublinCore.provenance), ' type="ownership"'));
    lines.push(
      ...each("note", clean(dublinCore.bibliographicCitation), ' type="preferred citation"'),
    );
    // Subjects.
    for (const [term, tag] of [
      ["subject", "topic"],
      ["spatial", "geographic"],
      ["coverage", "geographic"],
      ["temporal", "temporal"],
    ] as const) {
      for (const text of clean(dublinCore[term])) {
        lines.push(`  <subject><${tag}>${esc(text)}</${tag}></subject>`);
      }
    }
    // Related items.
    for (const [term, type] of RELATED) {
      for (const text of clean(dublinCore[term as keyof DublinCoreValues])) {
        lines.push(
          `  <relatedItem${type === undefined ? "" : ` type="${type}"`}><titleInfo><title>${esc(text)}</title></titleInfo></relatedItem>`,
        );
      }
    }
    // Identifiers and the address.
    lines.push(...each("identifier", clean(dublinCore.identifier)));
    if (options.url !== undefined) {
      lines.push(`  <identifier type="uri">${esc(options.url)}</identifier>`);
      lines.push(`  <location><url usage="primary display">${esc(options.url)}</url></location>`);
    }
    for (const term of ACCESS_USE) {
      lines.push(
        ...each("accessCondition", clean(dublinCore[term]), ' type="use and reproduction"'),
      );
    }
    lines.push(
      ...each("accessCondition", clean(dublinCore.accessRights), ' type="restriction on access"'),
    );
    if (options.source !== undefined || options.recordedAt !== undefined) {
      lines.push("  <recordInfo>");
      if (options.source !== undefined) {
        lines.push(`    <recordContentSource>${esc(options.source)}</recordContentSource>`);
      }
      if (options.recordedAt !== undefined) {
        lines.push(
          `    <recordCreationDate encoding="iso8601">${esc(options.recordedAt)}</recordCreationDate>`,
        );
      }
      lines.push("  </recordInfo>");
    }
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<mods xmlns="${MODS_NAMESPACE}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" version="3.8" xsi:schemaLocation="${MODS_NAMESPACE} ${MODS_SCHEMA}">`,
      ...lines,
      "</mods>",
      "",
    ].join("\n");
    if (xml.length > MAX_MODS_CHARS) {
      return {
        ok: false,
        issues: [issue([], "too_large", "The MODS record would be too large to write.")],
      };
    }
    return { ok: true, value: xml };
  } catch {
    return {
      ok: false,
      issues: [issue([], "unreadable", "These values could not be read as Dublin Core.")],
    };
  }
}

// Staff MODS (S-491b): the staff download's Dublin Core, and MODS import.
export * from "./mods-read.js";
