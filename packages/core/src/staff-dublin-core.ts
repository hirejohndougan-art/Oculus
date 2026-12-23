/**
 * A record's Dublin Core for staff (S-593, D-773): the `dc.xml` of a full
 * bag for a record that isn't public, so has no public Dublin Core. The
 * record's title, its ID and its kind, and each field the template's Dublin
 * Core mapping names, as text. A value that isn't text (a structure with no
 * label) is left out: `record.json` beside it holds everything. STAFF ONLY:
 * the public's Dublin Core is public-output.ts's, which checks what may be
 * shown; this checks nothing.
 *
 * Pure; loaded only by the bag builder.
 */
import { isDublinCoreTerm, type DublinCoreTerm } from "./dublin-core.js";

const OAI_DC = "http://www.openarchives.org/OAI/2.0/oai_dc/";
const DC = "http://purl.org/dc/elements/1.1/";

/** The Dublin Core element a refined term is written as; any other is itself. */
const ELEMENT: Partial<Readonly<Record<DublinCoreTerm, string>>> = {
  alternative: "title",
  created: "date",
  abstract: "description",
  extent: "format",
  medium: "format",
  bibliographicCitation: "identifier",
  isPartOf: "relation",
  hasPart: "relation",
  isFormatOf: "relation",
  hasFormat: "relation",
  spatial: "coverage",
  temporal: "coverage",
  accessRights: "rights",
  license: "rights",
  replaces: "relation",
  isReplacedBy: "relation",
};
const ELEMENTS = new Set([
  "title",
  "creator",
  "subject",
  "description",
  "publisher",
  "contributor",
  "date",
  "type",
  "format",
  "identifier",
  "source",
  "language",
  "relation",
  "coverage",
  "rights",
]);

function xml(value: string): string {
  let out = "";
  for (const ch of value) {
    const c = ch.codePointAt(0) ?? 0;
    const allowed =
      c === 0x09 ||
      c === 0x0a ||
      (c >= 0x20 && c < 0xd800) ||
      (c > 0xdfff && c < 0xfffe) ||
      c > 0xffff;
    if (allowed && !(c >= 0x7f && c <= 0x9f)) out += ch;
  }
  return out.trim().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** A stored value as lines of text, where it has any. */
function texts(value: unknown, depth = 0): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "number" || typeof value === "boolean") return [String(value)];
  if (depth > 3 || typeof value !== "object" || value === null) return [];
  if (Array.isArray(value)) return value.flatMap((v) => texts(v, depth + 1));
  const o = value as Readonly<Record<string, unknown>>;
  for (const key of ["label", "text", "name", "value", "edtf", "uri"]) {
    if (typeof o[key] === "string" && o[key].trim() !== "") return [o[key]];
  }
  return [];
}

export function staffDublinCore(
  record: {
    readonly id: string;
    readonly title: string;
    readonly kind: string;
    readonly fields: Readonly<Record<string, unknown>>;
  },
  /** The template's mapping as stored, or undefined when it has none. */
  mapping: unknown,
): string {
  const lines: string[] = [];
  const add = (element: string, value: string) => {
    const text = xml(value);
    if (text !== "") lines.push(`  <dc:${element}>${text}</dc:${element}>`);
  };
  add("title", record.title);
  add("identifier", `urn:uuid:${record.id}`);
  add("type", record.kind.replaceAll("_", " "));
  const entries = (mapping as { readonly entries?: unknown } | undefined)?.entries;
  for (const entry of Array.isArray(entries) ? (entries as unknown[]) : []) {
    const { field, term } = (entry ?? {}) as { readonly field?: unknown; readonly term?: unknown };
    if (typeof field !== "string" || !isDublinCoreTerm(term) || field === "title") continue;
    if (!Object.hasOwn(record.fields, field)) continue;
    const element = ELEMENT[term] ?? term;
    if (!ELEMENTS.has(element)) continue;
    for (const text of texts(record.fields[field])) add(element, text);
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<oai_dc:dc xmlns:oai_dc="${OAI_DC}" xmlns:dc="${DC}">`,
    ...lines,
    "</oai_dc:dc>",
    "",
  ].join("\n");
}
