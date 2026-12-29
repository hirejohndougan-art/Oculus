/**
 * EAC-CPF for people, families and organizations (T-136a, D-302): reading
 * and writing authority records in Encoded Archival Context – Corporate
 * Bodies, Persons and Families, and mapping them to and from agent records
 * made from the `isaar-cpf-agent` preset (D-295).
 *
 * **Versions.** EAC-CPF 2.0 (2022; root `eac`, namespace
 * `https://archivists.org/ns/eac/v2`) and 1.x (1.0 of 2010 and 1.1 of 2018;
 * root `eac-cpf`, namespace `urn:isbn:1-931666-33-4`), as the Society of
 * American Archivists' schemas define them (github.com/SAA-SDT/eac-cpf-schema,
 * CC0, read 2026-12-07). Both are read into one model (`EacCpf`) and either
 * can be written. Any other namespace, such as a later major version, is
 * refused (`unsupported_version`), never guessed at.
 *
 * **Safe reading.** Through xml-tree's parser (no DTD entities, nothing
 * fetched, size and depth limits; D-107), and at most `MAX_EAC_CPF_BYTES`.
 * Every text is one tidy line or paragraphs of plain text; control and
 * direction-changing characters are taken out (`withoutBadText`).
 *
 * **Nothing dropped silently.** Elements the model doesn't hold are listed
 * in `notices` (`not_imported`, by name and count), as are values the
 * mapping can't place. The mapping to a draft (`eacCpfToAgentDraft`) only
 * fills fields the template has with a kind that holds the value; the rest
 * is reported. Relationships come back as names only (`relations`): they
 * name other records, which staff link by hand (T-136b).
 *
 * **Functions** (S-635, D-683) described in records of their own (ISDF,
 * linked to the agent by `carried_out_by`) go out as `function` elements
 * with their dates and description (`describedFunctions`); a file's come
 * back as drafts of such records (`eacCpfFunctionDrafts`).
 *
 * **What a file says** comes from the record's fields: an export for the
 * public (`agentToEacCpf` with `publicOnly`) holds the public fields only,
 * and leaves out staff-only relationship fields, sources, notes and the
 * description's control details.
 */
import { isEdtf } from "./edtf.js";
import { issue, type Validated } from "./issues.js";
import { withoutBadText } from "./plain-data.js";
import { newRecordId } from "./record-id.js";
import { MAX_TITLE_LENGTH, validateRecord, type AgentType, type FieldValue } from "./records.js";
import {
  MAX_LONG_TEXT_LENGTH,
  MAX_SHORT_TEXT_LENGTH,
  MAX_TEXT_LENGTH,
  checkRecordAgainstTemplate,
  type FieldDefinition,
  type FieldTemplate,
} from "./templates.js";
import { parseXml, type XmlElement } from "./xml-tree.js";

export const EAC_CPF_2_NS = "https://archivists.org/ns/eac/v2";
export const EAC_CPF_1_NS = "urn:isbn:1-931666-33-4";
const XLINK_NS = "http://www.w3.org/1999/xlink";

/** The largest EAC-CPF file read: authority records are small. */
export const MAX_EAC_CPF_BYTES = 5 * 1024 * 1024;
/** At most this many values in each list of the model. */
export const MAX_EAC_CPF_VALUES = 500;
/** The longest text kept from one element, in characters. */
export const MAX_EAC_CPF_TEXT = 100_000;
/** At most this many notices. */
export const MAX_EAC_CPF_NOTICES = 200;

/** The relationship kinds, as the agent preset's fields name them (D-297). */
export const EAC_RELATION_FIELDS = [
  "parents",
  "children",
  "spouses",
  "siblings",
  "member_of",
  "members",
  "predecessors",
  "successors",
  "related_agents",
] as const;
export type EacRelationField = (typeof EAC_RELATION_FIELDS)[number];

const RELATION_WORDS: Readonly<Record<EacRelationField, string>> = {
  parents: "parent",
  children: "child",
  spouses: "spouse",
  siblings: "sibling",
  member_of: "member of",
  members: "member",
  predecessors: "predecessor",
  successors: "successor",
  related_agents: "related",
};

/** EAC-CPF 1.x's `cpfRelationType` for each kind. */
const V1_RELATION_TYPE: Readonly<Record<EacRelationField, string>> = {
  parents: "family",
  children: "family",
  spouses: "family",
  siblings: "family",
  member_of: "hierarchical-parent",
  members: "hierarchical-child",
  predecessors: "temporal-earlier",
  successors: "temporal-later",
  related_agents: "associative",
};

export interface EacCpfRelation {
  /** The other entity's name, as the file gives it. */
  readonly name: string;
  /** Its kind, when the file says one Oculus knows; otherwise `related_agents`. */
  readonly field: EacRelationField;
  /** The other entity's web address in the file (2.0 `valueURI`, 1.x `xlink:href`), if any. */
  readonly href?: string;
}

/** A function told in more than its name (S-635): an ISDF function record's, or a file's. */
export interface EacCpfFunction {
  readonly term: string;
  /** When it was carried out, as EDTF. */
  readonly dates?: string;
  /** What it was, in paragraphs. */
  readonly note?: string;
  /** Its web address (2.0 only: 1.x has no place for one). */
  readonly href?: string;
}

/** One authority record, whichever version it came from or goes to. */
export interface EacCpf {
  readonly recordId?: string;
  readonly entityType: AgentType;
  readonly authorizedName: string;
  readonly variantNames: readonly string[];
  readonly parallelNames: readonly string[];
  /** Identifiers that are web addresses (LCNAF, VIAF, Wikidata …). */
  readonly identifierUris: readonly string[];
  /** Other identifiers, as text. */
  readonly identifiers: readonly string[];
  /** Dates of existence as EDTF, when the file's standard dates make one. */
  readonly existDates?: string;
  /** Dates of existence as the file words them. */
  readonly existDatesText?: string;
  readonly history?: string;
  readonly places: readonly string[];
  readonly legalStatus?: string;
  /** Functions and occupations given by name alone. */
  readonly functions: readonly string[];
  readonly describedFunctions: readonly EacCpfFunction[];
  readonly mandates?: string;
  readonly structure?: string;
  readonly generalContext?: string;
  readonly relations: readonly EacCpfRelation[];
  readonly sources: readonly string[];
  readonly conventions: readonly string[];
  readonly languages: readonly string[];
  readonly detailLevel?: "minimal" | "partial" | "full";
  /** Each maintenance event as one line: what, when, who. */
  readonly maintenance: readonly string[];
}

export interface EacCpfNotice {
  readonly code: string;
  readonly message: string;
}

export interface EacCpfRead {
  readonly version: "1" | "2";
  readonly record: EacCpf;
  readonly notices: readonly EacCpfNotice[];
}

// ---------------------------------------------------------------------------
// Reading.

const isElement = (c: XmlElement | string): c is XmlElement => typeof c !== "string";

function kids(el: XmlElement | undefined, name?: string): XmlElement[] {
  if (el === undefined) return [];
  return el.children.filter(isElement).filter((c) => name === undefined || c.name === name);
}
function kid(el: XmlElement | undefined, name: string): XmlElement | undefined {
  return kids(el, name)[0];
}
function attr(el: XmlElement | undefined, name: string, ns = ""): string | undefined {
  return el?.attributes.find((a) => a.name === name && a.ns === ns)?.value;
}
/** Markup inside a sentence: its words join the ones around it. Any other element's stand apart. */
const INLINE = new Set(["span", "reference", "abbr", "expan", "emph", "foreign", "quote"]);
function rawText(el: XmlElement | undefined): string {
  if (el === undefined) return "";
  return el.children
    .map((c) => (typeof c === "string" ? c : INLINE.has(c.name) ? rawText(c) : ` ${rawText(c)} `))
    .join("");
}
/** At most `max` characters, never splitting a surrogate pair, trimmed. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  return Array.from(text.slice(0, max + 1))
    .join("")
    .slice(0, max)
    .replace(/[\uD800-\uDBFF]$/, "")
    .trim();
}
/** One line of plain text, or undefined when empty. */
function line(el: XmlElement | undefined): string | undefined {
  const text = withoutBadText(rawText(el)).replace(/\s+/g, " ").trim();
  if (text === "") return undefined;
  return cut(text, MAX_EAC_CPF_TEXT);
}
/** Paragraphs (`p` children, else the whole text), blank line between. */
function paragraphs(el: XmlElement | undefined): string | undefined {
  if (el === undefined) return undefined;
  const ps = deep(el, "p")
    .map((p) => line(p))
    .filter((p): p is string => p !== undefined);
  const text = ps.length > 0 ? ps.join("\n\n") : line(el);
  if (text === undefined) return undefined;
  return cut(text, MAX_EAC_CPF_TEXT);
}
/** Every descendant named `name`, in document order. */
function deep(el: XmlElement | undefined, name: string): XmlElement[] {
  const out: XmlElement[] = [];
  const walk = (e: XmlElement): void => {
    for (const c of kids(e)) {
      if (c.name === name) out.push(c);
      walk(c);
    }
  };
  if (el !== undefined) walk(el);
  return out;
}
function isWebAddress(x: string): boolean {
  return /^https?:\/\/[^\s]+$/i.test(x) && x.length <= 2000;
}
function capped<T>(list: T[]): T[] {
  return list.slice(0, MAX_EAC_CPF_VALUES);
}
function unique(list: (string | undefined)[]): string[] {
  return capped([...new Set(list.filter((x): x is string => x !== undefined))]);
}

/** A name entry's parts, joined in document order with ", ". */
function nameOf(entry: XmlElement): string | undefined {
  const parts = kids(entry, "part")
    .map((p) => line(p))
    .filter((p): p is string => p !== undefined);
  return parts.length === 0 ? undefined : parts.join(", ");
}

const ENTITY_TYPES: Readonly<Record<string, AgentType>> = {
  person: "person",
  family: "family",
  corporateBody: "organization",
};

/** A standard date as EDTF's year, year-month or day, or undefined. */
function standardDate(el: XmlElement | undefined): string | undefined {
  const value = attr(el, "standardDate")?.trim();
  if (value === undefined) return undefined;
  return /^-?\d{4}(-\d{2}(-\d{2})?)?$/.test(value) && isEdtf(value) ? value : undefined;
}

/** One side of a range of dates: the standard form, else words that are EDTF, else undefined. */
function dateWords(el: XmlElement | undefined): string | undefined {
  const words = line(el);
  return standardDate(el) ?? (words !== undefined && isEdtf(words) ? words : undefined);
}

function existDatesOf(el: XmlElement | undefined): { edtf?: string; text?: string } {
  if (el === undefined) return {};
  const text = line(el);
  const range = deep(el, "dateRange")[0];
  if (range !== undefined) {
    const from = kid(range, "fromDate");
    const to = kid(range, "toDate");
    // A date that can't be read is unknown (EDTF's empty side); one not
    // given at all is open (`..`).
    const f = from === undefined ? ".." : (dateWords(from) ?? "");
    const t = to === undefined ? ".." : (dateWords(to) ?? "");
    const edtf = [f, t].some((d) => d !== "" && d !== "..") ? `${f}/${t}` : undefined;
    return {
      ...(edtf !== undefined && isEdtf(edtf) ? { edtf } : {}),
      ...(text === undefined ? {} : { text }),
    };
  }
  const single = dateWords(deep(el, "date")[0]);
  return {
    ...(single === undefined ? {} : { edtf: single }),
    ...(text === undefined ? {} : { text }),
  };
}

/** Whether a range has a side the file gives only in words Oculus can't read (`/1950`). */
function halfRead(edtf: string): boolean {
  return edtf.startsWith("/") || edtf.endsWith("/");
}

/**
 * A `function` element with a date, a note or a web address. Dates that
 * don't read as EDTF are kept in the note, in the file's words.
 */
function describedFunction(el: XmlElement): EacCpfFunction | undefined {
  const term = line(kid(el, "term"));
  if (term === undefined) return undefined;
  const range = deep(el, "dateRange")[0];
  const set = kid(el, "dateSet");
  const single = deep(el, "date")[0];
  let dates: string | undefined;
  if (range !== undefined) {
    const [from, to] = [kid(range, "fromDate"), kid(range, "toDate")];
    const f = from === undefined ? ".." : dateWords(from);
    const t = to === undefined ? ".." : dateWords(to);
    if (f !== undefined && t !== undefined && isEdtf(`${f}/${t}`)) dates = `${f}/${t}`;
  } else dates = dateWords(single);
  // A set of several dates is more than one value: its words are kept too.
  const whole = set ?? range ?? single;
  const words =
    whole === undefined || (dates !== undefined && set === undefined) ? undefined : line(whole);
  const note = joined([
    paragraphs(kid(el, "descriptiveNote")),
    words === undefined ? undefined : `Dates: ${words}`,
  ]);
  const href = attr(el, "valueURI");
  const uri = href !== undefined && isWebAddress(href) ? href : undefined;
  if (dates === undefined && note === undefined && uri === undefined) return undefined;
  return Object.freeze({
    term,
    ...optional("dates", dates),
    ...optional("note", note === undefined ? undefined : cut(note, MAX_EAC_CPF_TEXT)),
    ...optional("href", uri),
  });
}

/** The kind a relation names, from 2.0's `relationType` or 1.x's attribute and note. */
function relationField(words: readonly (string | undefined)[], v1Type?: string): EacRelationField {
  for (const w of words) {
    if (w === undefined) continue;
    const said = w
      .toLowerCase()
      .replace(/[^a-z ]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    for (const field of EAC_RELATION_FIELDS) {
      const word = RELATION_WORDS[field];
      if (said === word || said === `${word}s` || said === field.replace("_", " ")) return field;
    }
  }
  if (v1Type === "temporal-earlier") return "predecessors";
  if (v1Type === "temporal-later") return "successors";
  if (v1Type === "hierarchical-parent") return "member_of";
  if (v1Type === "hierarchical-child") return "members";
  return "related_agents";
}

/** The elements the reader takes in, by version; anything else is reported. */
const KNOWN = new Set([
  // shared
  "control",
  "recordId",
  "maintenanceAgency",
  "agencyName",
  "agencyCode",
  "maintenanceHistory",
  "maintenanceEvent",
  "eventDateTime",
  "agent",
  "eventDescription",
  "sources",
  "source",
  "conventionDeclaration",
  "languageDeclaration",
  "language",
  "script",
  "cpfDescription",
  "identity",
  "entityType",
  "nameEntry",
  "part",
  "useDates",
  "description",
  "existDates",
  "dateRange",
  "fromDate",
  "toDate",
  "date",
  "dateSet",
  "biogHist",
  "p",
  "places",
  "place",
  "placeName",
  "placeEntry",
  "function",
  "functions",
  "occupation",
  "occupations",
  "term",
  "legalStatus",
  "legalStatuses",
  "mandate",
  "mandates",
  "structureOrGenealogy",
  "generalContext",
  "relations",
  "descriptiveNote",
  "abbreviation",
  "citation",
  "reference",
  "shortCode",
  "span",
  "head",
  // 1.x
  "eac-cpf",
  "maintenanceStatus",
  "publicationStatus",
  "eventType",
  "agentType",
  "entityId",
  "authorizedForm",
  "alternativeForm",
  "preferredForm",
  "nameEntryParallel",
  "cpfRelation",
  "resourceRelation",
  "relationEntry",
  "sourceEntry",
  // 2.0
  "eac",
  "identityId",
  "nameEntrySet",
  "relation",
  "targetEntity",
  "relationType",
  "targetRole",
]);

export function readEacCpf(input: string | Uint8Array): Validated<EacCpfRead> {
  const size = typeof input === "string" ? Buffer.byteLength(input, "utf8") : input.byteLength;
  if (size > MAX_EAC_CPF_BYTES) {
    return { ok: false, issues: [issue([], "too_large", "An EAC-CPF file is at most 5 MB.")] };
  }
  const parsed = parseXml(input);
  if (!parsed.ok) return parsed;
  const root = parsed.value;
  let version: "1" | "2";
  if (root.name === "eac" && root.ns === EAC_CPF_2_NS) version = "2";
  else if (root.name === "eac-cpf" && root.ns === EAC_CPF_1_NS) version = "1";
  else {
    return {
      ok: false,
      issues: [
        issue(
          [],
          "unsupported_version",
          "This isn't an EAC-CPF 2.0 or 1.x file (its root element or namespace is another).",
        ),
      ],
    };
  }
  const notices: EacCpfNotice[] = [];
  const notice = (code: string, message: string): void => {
    if (notices.length < MAX_EAC_CPF_NOTICES) notices.push(Object.freeze({ code, message }));
  };
  const others = new Map<string, number>();
  const walk = (e: XmlElement): void => {
    for (const c of kids(e)) {
      if (c.ns !== root.ns || !KNOWN.has(c.name)) {
        const key = c.ns === root.ns ? c.name : `{${c.ns}}${c.name}`;
        others.set(key, (others.get(key) ?? 0) + 1);
        continue;
      }
      walk(c);
    }
  };
  walk(root);
  for (const [name, count] of [...others].slice(0, 50)) {
    notice(
      "not_imported",
      `<${withoutBadText(name).slice(0, 100)}> (${String(count)}) isn't read into Oculus.`,
    );
  }
  const control = kid(root, "control");
  const cpf = kid(root, "cpfDescription");
  const status =
    version === "2" ? attr(control, "maintenanceStatus") : line(kid(control, "maintenanceStatus"));
  if (status !== undefined && /^(deleted|cancelled)/.test(status)) {
    notice(
      "marked_deleted",
      `The file marks this record "${status}": check before keeping the draft.`,
    );
  }
  for (const [name, what] of [
    ["biogHist", "history"],
    ["existDates", "dates of existence"],
    ["legalStatus", "legal status"],
    ["dateRange", "date range of the dates of existence"],
  ] as const) {
    const within = kid(cpf, "description");
    // Places and functions have dates too: only those of existence count here.
    const n = deep(name === "dateRange" ? deep(within, "existDates")[0] : within, name).length;
    if (n > 1) {
      notice(
        "only_first",
        `Only the first ${what} of ${String(n)} is read; the rest isn't imported.`,
      );
    }
  }
  for (const [name, what, parts] of [
    ["place", "A place's", ["date", "dateRange", "descriptiveNote"]],
    ["occupation", "An occupation's", ["date", "dateRange", "descriptiveNote"]],
    ["legalStatus", "A legal status's", ["date", "dateRange", "descriptiveNote"]],
    ["relation", "A relation's", ["date", "dateRange", "descriptiveNote"]],
    // Its note says what the relation is, so it is read.
    ["cpfRelation", "A relation's", ["date", "dateRange"]],
  ] as const) {
    if (deep(cpf, name).some((el) => parts.some((part) => deep(el, part).length > 0))) {
      notice("not_imported", `${what} dates and notes aren't read into Oculus.`);
    }
  }
  for (const name of ["useDates", "targetRole", "dateSet"]) {
    if (deep(root, name).length > 0) {
      notice("not_imported", `<${name}> isn't read into Oculus.`);
    }
  }
  if (cpf === undefined) {
    return {
      ok: false,
      issues: [
        issue(
          [],
          "no_description",
          "The file has no <cpfDescription> (a file of several identities isn't imported).",
        ),
      ],
    };
  }
  const identity = kid(cpf, "identity");
  const typeEl = kid(identity, "entityType");
  const typeWord = version === "2" ? attr(typeEl, "value") : line(typeEl);
  const entityType = typeWord === undefined ? undefined : ENTITY_TYPES[typeWord];
  if (entityType === undefined) {
    return {
      ok: false,
      issues: [
        issue(
          ["entityType"],
          "unknown_entity_type",
          "The entity type must be person, family or corporateBody.",
        ),
      ],
    };
  }
  // Names: the authorized one, the others as variants; parallel forms apart.
  const entries: { name: string; authorized: boolean; parallel: boolean }[] = [];
  for (const c of kids(identity)) {
    const group = c.name === "nameEntrySet" || c.name === "nameEntryParallel";
    const list = group ? kids(c, "nameEntry") : c.name === "nameEntry" ? [c] : [];
    list.forEach((entry, i) => {
      const name = nameOf(entry);
      if (name === undefined) return;
      const authorized =
        version === "2"
          ? attr(entry, "status") === "authorized" ||
            (group && i === 0 && attr(c, "status") === "authorized")
          : kid(entry, "authorizedForm") !== undefined ||
            (group && kid(c, "authorizedForm") !== undefined && i === 0);
      entries.push({ name, authorized, parallel: group && i > 0 });
    });
  }
  const chosen = entries.find((e) => e.authorized) ?? entries[0];
  if (chosen === undefined) {
    return { ok: false, issues: [issue(["nameEntry"], "no_name", "The file gives no name.")] };
  }
  const ids = (version === "2" ? kids(identity, "identityId") : kids(identity, "entityId"))
    .map((e) => line(e))
    .filter((x): x is string => x !== undefined);
  const isUri = isWebAddress;
  const description = kid(cpf, "description");
  const dates = existDatesOf(deep(description, "existDates")[0]);
  const termsOf = (name: string): string[] =>
    deep(description, name).flatMap((e) =>
      kids(e, "term")
        .map((t) => line(t))
        .filter((x): x is string => x !== undefined),
    );
  const places = deep(description, "place").map((p) =>
    line(version === "2" ? kid(p, "placeName") : kid(p, "placeEntry")),
  );
  const functionTerms: (string | undefined)[] = [];
  const describedFunctions: EacCpfFunction[] = [];
  for (const el of deep(description, "function")) {
    const described = describedFunction(el);
    if (described !== undefined) describedFunctions.push(described);
    functionTerms.push(
      ...kids(el, "term")
        .slice(described === undefined ? 0 : 1)
        .map((t) => line(t)),
    );
    if (deep(el, "placeName").length + deep(el, "placeEntry").length > 0) {
      notice("not_imported", "A function's place isn't read into Oculus.");
    }
  }
  if (describedFunctions.length > MAX_EAC_CPF_VALUES) {
    notice(
      "not_imported",
      `Only the first ${String(MAX_EAC_CPF_VALUES)} functions with dates or a description are read.`,
    );
  }
  const relationsEl = kid(cpf, "relations");
  const relations: EacCpfRelation[] = [];
  if (version === "2") {
    for (const r of kids(relationsEl, "relation")) {
      const target = kid(r, "targetEntity");
      const targetType = attr(target, "targetType");
      if (targetType === "resource" || targetType === "function") {
        notice("not_imported", "A relation to a resource or function isn't imported.");
        continue;
      }
      const name = nameOf(target ?? r);
      if (name === undefined) continue;
      const href = attr(target, "valueURI");
      relations.push({
        name,
        field: relationField(kids(r, "relationType").map((t) => line(t))),
        ...(href === undefined || !isUri(href) ? {} : { href }),
      });
    }
  } else {
    for (const r of kids(relationsEl, "cpfRelation")) {
      const name = line(kid(r, "relationEntry"));
      if (name === undefined) continue;
      const href = attr(r, "href", XLINK_NS);
      relations.push({
        name,
        field: relationField(
          deep(kid(r, "descriptiveNote"), "p").map((p) => line(p)),
          attr(r, "cpfRelationType"),
        ),
        ...(href === undefined || !isUri(href) ? {} : { href }),
      });
    }
    const resources = kids(relationsEl, "resourceRelation").length;
    if (resources > 0) {
      notice(
        "not_imported",
        `${String(resources)} relation(s) to resources (records) aren't imported: link the records by hand.`,
      );
    }
  }
  const sources = kids(kid(control, "sources"), "source").map((s) =>
    version === "2" ? line(kid(s, "reference")) : (line(kid(s, "sourceEntry")) ?? line(s)),
  );
  const conventions = kids(control, "conventionDeclaration").map(
    (c) => line(kid(c, version === "2" ? "reference" : "citation")) ?? line(c),
  );
  const languages = kids(control, "languageDeclaration").map(
    (l) => line(kid(l, "language")) ?? attr(l, "languageCode"),
  );
  const detail = attr(control, "detailLevel");
  const maintenance = deep(kid(control, "maintenanceHistory"), "maintenanceEvent").map((m) => {
    const what = version === "2" ? attr(m, "maintenanceEventType") : line(kid(m, "eventType"));
    return [what, line(kid(m, "eventDateTime")), line(kid(m, "agent"))]
      .filter((x) => x !== undefined)
      .join(" · ");
  });
  const recordId = line(kid(control, "recordId"));
  const record: EacCpf = {
    ...(recordId === undefined ? {} : { recordId }),
    entityType,
    authorizedName: chosen.name,
    variantNames: unique(
      entries
        .filter((e) => e !== chosen && !e.parallel && e.name !== chosen.name)
        .map((e) => e.name),
    ),
    parallelNames: unique(
      entries
        .filter((e) => e !== chosen && e.parallel && e.name !== chosen.name)
        .map((e) => e.name),
    ),
    identifierUris: unique(ids.filter(isUri)),
    identifiers: unique(ids.filter((x) => !isUri(x))),
    ...(dates.edtf === undefined ? {} : { existDates: dates.edtf }),
    ...(dates.text === undefined ? {} : { existDatesText: dates.text }),
    ...optional("history", paragraphs(deep(description, "biogHist")[0])),
    places: unique(places),
    ...optional("legalStatus", termsOf("legalStatus")[0]),
    functions: unique([...functionTerms, ...termsOf("occupation")]),
    describedFunctions: capped(describedFunctions),
    ...optional("mandates", joined(deep(description, "mandate").map((m) => line(m)))),
    ...optional("structure", paragraphs(deep(description, "structureOrGenealogy")[0])),
    ...optional("generalContext", paragraphs(deep(description, "generalContext")[0])),
    relations: capped(relations),
    sources: unique(sources),
    conventions: unique(conventions),
    languages: unique(languages),
    ...(detail === "minimal"
      ? { detailLevel: "minimal" as const }
      : detail === "basic"
        ? { detailLevel: "partial" as const }
        : detail === "extended"
          ? { detailLevel: "full" as const }
          : {}),
    maintenance: unique(maintenance.map((m) => (m === "" ? undefined : m))),
  };
  if (dates.text !== undefined && dates.edtf === undefined) {
    notice(
      "dates_as_words",
      "The dates of existence have no standard dates Oculus can read as EDTF; their words are kept with the history.",
    );
  } else if (dates.text !== undefined && dates.edtf !== undefined && halfRead(dates.edtf)) {
    notice(
      "dates_as_words",
      "One of the dates of existence can't be read as EDTF; the file's words are kept with the history.",
    );
  }
  if (record.identifiers.length > 0) {
    notice(
      "kept_in_notes",
      "Identifiers that aren't web addresses are kept in the maintenance notes.",
    );
  }
  return {
    ok: true,
    value: Object.freeze({
      version,
      record: Object.freeze(record),
      notices: Object.freeze(notices),
    }),
  };
}

function optional<K extends string>(key: K, value: string | undefined): Partial<Record<K, string>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, string>);
}
function joined(list: (string | undefined)[]): string | undefined {
  const parts = list.filter((x): x is string => x !== undefined);
  return parts.length === 0 ? undefined : parts.join("\n\n");
}

// ---------------------------------------------------------------------------
// Writing.

function esc(text: string): string {
  return withoutBadText(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

class Xml {
  private readonly out: string[] = [];
  private depth = 0;
  open(name: string, attrs: Record<string, string | undefined> = {}): this {
    this.out.push(`${"  ".repeat(this.depth)}<${name}${attrText(attrs)}>`);
    this.depth++;
    return this;
  }
  close(name: string): this {
    this.depth--;
    this.out.push(`${"  ".repeat(this.depth)}</${name}>`);
    return this;
  }
  leaf(name: string, text: string, attrs: Record<string, string | undefined> = {}): this {
    this.out.push(`${"  ".repeat(this.depth)}<${name}${attrText(attrs)}>${esc(text)}</${name}>`);
    return this;
  }
  empty(name: string, attrs: Record<string, string | undefined> = {}): this {
    this.out.push(`${"  ".repeat(this.depth)}<${name}${attrText(attrs)}/>`);
    return this;
  }
  toString(): string {
    return `<?xml version="1.0" encoding="UTF-8"?>\n${this.out.join("\n")}\n`;
  }
}
function attrText(attrs: Record<string, string | undefined>): string {
  return Object.entries(attrs)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}="${esc(v ?? "")}"`)
    .join("");
}

export interface EacCpfWriteOptions {
  readonly version: "1" | "2";
  /** The organization keeping the record (`maintenanceAgency/agencyName`). */
  readonly agencyName: string;
  /** When the file is made, ISO 8601. */
  readonly now: string;
  /** Said in the maintenance event after "Exported from Oculus." (e.g. that relationships are left out). */
  readonly note?: string;
}

const V2_TYPE: Readonly<Record<AgentType, string>> = {
  person: "person",
  family: "family",
  organization: "corporateBody",
};

/** EDTF dates of existence as a date range, or a single date. */
function writeDates(x: Xml, edtf: string): void {
  const slash = edtf.indexOf("/");
  const from = slash < 0 ? edtf : edtf.slice(0, slash);
  const to = slash < 0 ? undefined : edtf.slice(slash + 1);
  const std = (d: string | undefined) =>
    d !== undefined && /^-?\d{4}(-\d{2}(-\d{2})?)?$/.test(d) ? d : undefined;
  if (to === undefined) {
    x.leaf("date", edtf, { standardDate: std(from) });
    return;
  }
  x.open("dateRange");
  if (from !== "" && from !== "..") {
    x.leaf("fromDate", from, { standardDate: std(from) });
  }
  if (to !== "" && to !== "..") x.leaf("toDate", to, { standardDate: std(to) });
  x.close("dateRange");
}

export function writeEacCpf(record: EacCpf, options: EacCpfWriteOptions): string {
  const v2 = options.version === "2";
  const x = new Xml();
  x.open(v2 ? "eac" : "eac-cpf", {
    xmlns: v2 ? EAC_CPF_2_NS : EAC_CPF_1_NS,
    "xmlns:xlink": v2 ? undefined : XLINK_NS,
  });
  const detail =
    record.detailLevel === undefined
      ? undefined
      : { minimal: "minimal", partial: "basic", full: "extended" }[record.detailLevel];
  x.open("control", v2 ? { maintenanceStatus: "new", detailLevel: detail } : {});
  x.leaf("recordId", record.recordId ?? "oculus-export");
  if (!v2) x.leaf("maintenanceStatus", "new");
  x.open("maintenanceAgency").leaf("agencyName", options.agencyName).close("maintenanceAgency");
  if (!v2) {
    for (const c of record.conventions) {
      x.open("conventionDeclaration").leaf("citation", c).close("conventionDeclaration");
    }
  }
  x.open("maintenanceHistory").open(
    "maintenanceEvent",
    v2 ? { maintenanceEventType: "created" } : {},
  );
  if (!v2) x.leaf("eventType", "created");
  // 2.0: agent, then the date; 1.x: the date, then agentType and agent.
  if (v2) x.leaf("agent", "Oculus", { agentType: "machine" });
  x.leaf("eventDateTime", options.now, { standardDateTime: options.now });
  if (!v2) x.leaf("agentType", "machine").leaf("agent", "Oculus");
  x.leaf(
    "eventDescription",
    options.note === undefined ? "Exported from Oculus." : `Exported from Oculus. ${options.note}`,
  );
  x.close("maintenanceEvent").close("maintenanceHistory");
  if (record.sources.length > 0) {
    x.open("sources");
    for (const s of record.sources) {
      x.open("source")
        .leaf(v2 ? "reference" : "sourceEntry", s)
        .close("source");
    }
    x.close("sources");
  }
  if (v2) {
    for (const c of record.conventions) {
      x.open("conventionDeclaration").leaf("reference", c).close("conventionDeclaration");
    }
  }
  x.close("control");

  x.open("cpfDescription").open("identity");
  if (!v2)
    for (const id of [...record.identifierUris, ...record.identifiers]) x.leaf("entityId", id);
  if (v2) x.empty("entityType", { value: V2_TYPE[record.entityType] });
  else x.leaf("entityType", V2_TYPE[record.entityType]);
  x.open("nameEntry", v2 ? { status: "authorized" } : {}).leaf("part", record.authorizedName);
  if (!v2) x.leaf("authorizedForm", "local");
  x.close("nameEntry");
  for (const n of record.variantNames) {
    x.open("nameEntry", v2 ? { status: "alternative" } : {}).leaf("part", n);
    if (!v2) x.leaf("alternativeForm", "local");
    x.close("nameEntry");
  }
  if (record.parallelNames.length > 0) {
    x.open(v2 ? "nameEntrySet" : "nameEntryParallel");
    x.open("nameEntry").leaf("part", record.authorizedName).close("nameEntry");
    for (const n of record.parallelNames) x.open("nameEntry").leaf("part", n).close("nameEntry");
    x.close(v2 ? "nameEntrySet" : "nameEntryParallel");
  }
  if (v2)
    for (const id of [...record.identifierUris, ...record.identifiers]) x.leaf("identityId", id);
  x.close("identity");

  const hasDescription =
    record.existDates !== undefined ||
    record.existDatesText !== undefined ||
    record.history !== undefined ||
    record.places.length > 0 ||
    record.legalStatus !== undefined ||
    record.functions.length > 0 ||
    record.describedFunctions.length > 0 ||
    record.mandates !== undefined ||
    record.structure !== undefined ||
    record.generalContext !== undefined;
  if (hasDescription) {
    x.open("description");
    const narrative = (name: string, text: string | undefined) => {
      if (text === undefined) return;
      x.open(name);
      for (const p of text.split(/\n\s*\n/)) x.leaf("p", p.replace(/\s+/g, " ").trim());
      x.close(name);
    };
    const terms = (wrap: string, one: string, list: readonly string[]) => {
      if (list.length === 0) return;
      if (v2) x.open(wrap);
      for (const t of list) x.open(one).leaf("term", t).close(one);
      if (v2) x.close(wrap);
    };
    if (!v2 && (record.existDates !== undefined || record.existDatesText !== undefined)) {
      x.open("existDates");
      if (record.existDates === undefined) x.leaf("date", record.existDatesText ?? "");
      else writeDates(x, record.existDates);
      x.close("existDates");
    }
    if (!v2 && record.places.length > 0) {
      x.open("places");
      for (const p of record.places) x.open("place").leaf("placeEntry", p).close("place");
      x.close("places");
    }
    // A function named in the agent's own field and described in a record is written once.
    const described = record.describedFunctions;
    const named = record.functions.filter((t) => !described.some((d) => d.term === t));
    if (v2 && named.length + described.length > 0) x.open("functions");
    for (const t of named) x.open("function").leaf("term", t).close("function");
    for (const d of described) {
      x.open("function", { valueURI: v2 ? d.href : undefined }).leaf("term", d.term);
      if (d.dates !== undefined) writeDates(x, d.dates);
      narrative("descriptiveNote", d.note);
      x.close("function");
    }
    if (v2 && named.length + described.length > 0) x.close("functions");
    terms(
      "legalStatuses",
      "legalStatus",
      record.legalStatus === undefined ? [] : [record.legalStatus],
    );
    terms("mandates", "mandate", record.mandates === undefined ? [] : [record.mandates]);
    if (v2 && record.places.length > 0) {
      x.open("places");
      for (const p of record.places) x.open("place").leaf("placeName", p).close("place");
      x.close("places");
    }
    if (v2 && (record.existDates !== undefined || record.existDatesText !== undefined)) {
      x.open("existDates");
      if (record.existDates === undefined) x.leaf("date", record.existDatesText ?? "");
      else writeDates(x, record.existDates);
      x.close("existDates");
    }
    narrative("structureOrGenealogy", record.structure);
    narrative("generalContext", record.generalContext);
    narrative("biogHist", record.history);
    x.close("description");
  }
  if (record.relations.length > 0) {
    x.open("relations");
    for (const r of record.relations) {
      if (v2) {
        x.open("relation");
        x.open("targetEntity", { targetType: "agent", valueURI: r.href })
          .leaf("part", r.name)
          .close("targetEntity");
        x.leaf("relationType", RELATION_WORDS[r.field]);
        x.close("relation");
      } else {
        x.open("cpfRelation", {
          cpfRelationType: V1_RELATION_TYPE[r.field],
          "xlink:type": r.href === undefined ? undefined : "simple",
          "xlink:href": r.href,
        });
        x.leaf("relationEntry", r.name);
        x.open("descriptiveNote").leaf("p", RELATION_WORDS[r.field]).close("descriptiveNote");
        x.close("cpfRelation");
      }
    }
    x.close("relations");
  }
  x.close("cpfDescription").close(v2 ? "eac" : "eac-cpf");
  return x.toString();
}

// ---------------------------------------------------------------------------
// Mapping to and from agent records (the `isaar-cpf-agent` preset's keys).

export interface AgentDraft {
  readonly title: string;
  readonly agentType: AgentType;
  readonly fields: Readonly<Record<string, FieldValue>>;
  /** What the template had no place for, and relationships to link by hand. */
  readonly notices: readonly EacCpfNotice[];
}

function fieldIn(
  template: FieldTemplate,
  key: string,
  kinds: readonly string[],
): FieldDefinition | undefined {
  const f = template.fields.find((x) => x.key === key);
  return f !== undefined && kinds.includes(f.kind) ? f : undefined;
}

/**
 * Every value is checked as the service will check the draft: one the
 * template refuses is left out, with a notice, never saved half-right.
 */
function leaveOutRefused(
  draft: Readonly<Record<string, unknown>>,
  fields: Record<string, FieldValue>,
  template: FieldTemplate,
  notices: EacCpfNotice[],
): void {
  const probe = validateRecord({
    ...draft,
    id: newRecordId(),
    organizationId: template.organizationId,
    templateKey: template.key,
    createdAt: "2000-01-01T00:00:00.000Z",
    updatedAt: "2000-01-01T00:00:00.000Z",
    fields,
  });
  const refused = new Set<string>();
  if (!probe.ok) {
    for (const i of probe.issues) if (i.path[0] === "fields") refused.add(String(i.path[1]));
  } else {
    for (const i of checkRecordAgainstTemplate(probe.value, template)) {
      if (i.path[0] === "fields" && typeof i.path[1] === "string" && i.code !== "required") {
        refused.add(i.path[1]);
      }
    }
  }
  for (const key of refused) {
    if (!Object.hasOwn(fields, key)) continue;
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- keys from the template's own field list
    delete fields[key];
    if (notices.length < MAX_EAC_CPF_NOTICES) {
      notices.push({
        code: "value_refused",
        message: `The file's value for "${key}" doesn't fit the template's field, so it isn't imported.`,
      });
    }
  }
}

/** The field a function's record names its agents in (`isdf-function`, D-633). */
export const CARRIED_OUT_BY_FIELD = "carried_out_by";
/** The most function records one import makes, and one export reads. */
export const MAX_EAC_CPF_FUNCTIONS = 50;

/** Whether records of this template can be functions carried out by an agent. */
export function isFunctionTemplate(template: FieldTemplate): boolean {
  const f = fieldIn(template, CARRIED_OUT_BY_FIELD, ["record_link"]);
  return (
    template.appliesTo.includes("event") &&
    f !== undefined &&
    (f.recordKinds === undefined || f.recordKinds.includes("agent"))
  );
}

export interface FunctionDraft {
  readonly title: string;
  readonly fields: Readonly<Record<string, FieldValue>>;
  readonly notices: readonly EacCpfNotice[];
}

/**
 * Draft function records from a file's described functions, each carried
 * out by `agent`, for a template `isFunctionTemplate` accepts; the first
 * `MAX_EAC_CPF_FUNCTIONS`.
 */
export function eacCpfFunctionDrafts(
  read: EacCpfRead,
  template: FieldTemplate,
  agent: { readonly id: string; readonly title: string },
): readonly FunctionDraft[] {
  return read.record.describedFunctions.slice(0, MAX_EAC_CPF_FUNCTIONS).map((d) => {
    const title = cut(d.term, MAX_TITLE_LENGTH);
    const notices: EacCpfNotice[] = [];
    const link = { recordId: agent.id, label: cut(agent.title, MAX_SHORT_TEXT_LENGTH) };
    const by = fieldIn(template, CARRIED_OUT_BY_FIELD, ["record_link"]);
    const fields: Record<string, FieldValue> = {};
    const put = (key: string, kinds: readonly string[], value: string | undefined): void => {
      if (value === undefined) return;
      const f = fieldIn(template, key, kinds);
      if (f === undefined) {
        notices.push({
          code: "no_field",
          message: `"${cut(title, 300)}": the template has no field "${key}".`,
        });
        return;
      }
      const text =
        f.kind === "date"
          ? value
          : cut(value, f.maxLength ?? (f.kind === "text" ? MAX_TEXT_LENGTH : MAX_LONG_TEXT_LENGTH));
      fields[key] = f.repeatable ? [text] : text;
    };
    put("dates", ["date"], d.dates);
    put("description", ["long_text"], d.note);
    put(
      "maintenance_notes",
      ["long_text", "text"],
      d.href === undefined ? undefined : `EAC-CPF function address: ${d.href}`,
    );
    leaveOutRefused({ kind: "event", title }, fields, template, notices);
    // Added after: only the service can check a link to a record.
    fields[CARRIED_OUT_BY_FIELD] = by?.repeatable === true ? [link] : link;
    return Object.freeze({
      title,
      fields: Object.freeze(fields),
      notices: Object.freeze(notices),
    });
  });
}

/** A function record as a file's function: its title, dates and description, those given. */
export function functionToEacCpf(
  title: string,
  fields: Readonly<Record<string, unknown>>,
  href?: string,
): EacCpfFunction {
  const text = (key: string): string | undefined => {
    const slot = Object.getOwnPropertyDescriptor(fields, key);
    const given: unknown = slot !== undefined && "value" in slot ? slot.value : undefined;
    const v: unknown = Array.isArray(given) ? given[0] : given;
    return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
  };
  return Object.freeze({
    term: title,
    ...optional("dates", text("dates")),
    ...optional("note", text("description")),
    ...optional("href", href),
  });
}

/**
 * A draft agent record's title, type and fields from a read file, for the
 * template given. Fills only fields the template has with a kind that
 * holds the value; the rest, and every relationship, is in `notices`.
 */
export function eacCpfToAgentDraft(
  read: EacCpfRead,
  template: FieldTemplate,
  options: {
    /** The described functions become records of their own (`eacCpfFunctionDrafts`), not names here. */
    readonly functionRecords?: boolean;
  } = {},
): AgentDraft {
  const r = read.record;
  const fields: Record<string, FieldValue> = {};
  const notices: EacCpfNotice[] = [...read.notices];
  const missing = (what: string) => {
    if (notices.length < MAX_EAC_CPF_NOTICES) {
      notices.push({ code: "no_field", message: `${what}: the template has no field for it.` });
    }
  };
  const text = (key: string, value: string | undefined, what: string, long = true) => {
    if (value === undefined) return;
    const f = fieldIn(template, key, long ? ["long_text", "text"] : ["text", "long_text"]);
    if (f === undefined) {
      missing(what);
      return;
    }
    const max = f.maxLength ?? (f.kind === "text" ? MAX_TEXT_LENGTH : MAX_LONG_TEXT_LENGTH);
    fields[key] = cut(f.kind === "text" ? value.replace(/\s+/g, " ").trim() : value, max);
  };
  const list = (
    key: string,
    values: readonly string[],
    what: string,
    as: "text" | "term" | "place" | "link",
  ) => {
    if (values.length === 0) return;
    const kind = { text: "text", term: "controlled_term", place: "place", link: "link" }[as];
    const f = fieldIn(template, key, [kind]);
    if (f === undefined) {
      missing(what);
      return;
    }
    const made = values.map((v): FieldValue =>
      as === "text"
        ? cut(v, f.maxLength ?? MAX_TEXT_LENGTH)
        : as === "link"
          ? { url: v }
          : { label: cut(v, MAX_SHORT_TEXT_LENGTH) },
    );
    fields[key] = f.repeatable ? made : (made[0] ?? null);
  };
  list("variant_names", r.variantNames, "Variant names", "text");
  list("parallel_names", r.parallelNames, "Parallel names", "text");
  list("authority_uris", r.identifierUris, "Identifier URIs", "link");
  if (r.existDates !== undefined) {
    if (fieldIn(template, "dates_of_existence", ["date"]) !== undefined) {
      fields.dates_of_existence = r.existDates;
    } else missing("Dates of existence");
  }
  const history = [
    r.history,
    r.existDatesText !== undefined && (r.existDates === undefined || halfRead(r.existDates))
      ? `Dates of existence: ${r.existDatesText}`
      : undefined,
  ]
    .filter((x) => x !== undefined)
    .join("\n\n");
  text("history", history === "" ? undefined : history, "History or biography");
  list("places", r.places, "Places", "place");
  text("legal_status", r.legalStatus, "Legal status", false);
  const described = options.functionRecords === true ? [] : r.describedFunctions;
  list(
    "functions",
    unique([...r.functions, ...described.map((d) => d.term)]),
    "Functions and occupations",
    "term",
  );
  for (const d of described) {
    if (notices.length >= MAX_EAC_CPF_NOTICES) break;
    if (d.dates === undefined && d.note === undefined) continue;
    notices.push({
      code: "function_details",
      message: `The function "${cut(d.term, 300)}" is kept by name only: its dates and description aren't imported.`,
    });
  }
  text("mandates", r.mandates, "Mandates");
  text("internal_structure", r.structure, "Internal structure or genealogy");
  text("general_context", r.generalContext, "General context");
  text(
    "description_rules",
    r.conventions.length === 0 ? undefined : r.conventions.join("; "),
    "Rules or conventions",
    false,
  );
  if (r.detailLevel !== undefined) {
    const f = fieldIn(template, "level_of_detail", ["list"]);
    if (f?.options?.some((o) => o.value === r.detailLevel) === true)
      fields.level_of_detail = r.detailLevel;
    else missing("Level of detail");
  }
  text(
    "description_dates",
    r.maintenance.length === 0 ? undefined : r.maintenance.join("\n"),
    "Maintenance history",
  );
  list("description_languages", r.languages, "Languages of the description", "term");
  text("sources", r.sources.length === 0 ? undefined : r.sources.join("\n\n"), "Sources");
  const kept = [
    r.recordId === undefined ? undefined : `EAC-CPF record ID: ${r.recordId}`,
    ...r.identifiers.map((i) => `Identifier: ${i}`),
  ].filter((x): x is string => x !== undefined);
  text(
    "maintenance_notes",
    kept.length === 0 ? undefined : kept.join("\n"),
    "The file's record ID and identifiers",
  );
  for (const rel of r.relations.slice(0, 100)) {
    if (notices.length >= MAX_EAC_CPF_NOTICES) break;
    notices.push({
      code: "relation_to_link",
      message: `Link by hand: ${RELATION_WORDS[rel.field]} ${cut(rel.name, 300)}${rel.href === undefined ? "" : ` (${cut(rel.href, 300)})`}.`,
    });
  }
  const title = cut(r.authorizedName, MAX_TITLE_LENGTH);
  leaveOutRefused({ kind: "agent", agentType: r.entityType, title }, fields, template, notices);
  return Object.freeze({
    title,
    agentType: r.entityType,
    fields: Object.freeze(fields),
    notices: Object.freeze(notices),
  });
}

/** What `agentToEacCpf` reads of a record. */
export interface AgentForEacCpf {
  readonly id: string;
  readonly title: string;
  readonly agentType: AgentType;
  readonly fields: Readonly<Record<string, unknown>>;
}

/**
 * The model for an agent record, from the template's fields. With
 * `publicOnly`, only public fields are read: what a public export may hold.
 * `titleOf` gives a linked agent's title (relationships), or undefined to
 * leave that link out (an unpublished or unseen record, for the public).
 */
export function agentToEacCpf(
  record: AgentForEacCpf,
  template: FieldTemplate,
  options: {
    readonly publicOnly: boolean;
    readonly titleOf: (id: string) => string | undefined;
    /** The functions it carried out, from records of their own; the caller gives only those its reader may see. */
    readonly functions?: readonly EacCpfFunction[];
  },
): EacCpf {
  const readable = (key: string): unknown => {
    const f = template.fields.find((x) => x.key === key);
    if (f === undefined || (options.publicOnly && f.visibility !== "public")) return undefined;
    const slot = Object.getOwnPropertyDescriptor(record.fields, key);
    return slot !== undefined && "value" in slot ? (slot.value as unknown) : undefined;
  };
  const values = (key: string): unknown[] => {
    const v = readable(key);
    return v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];
  };
  const str = (v: unknown, part?: string): string | undefined => {
    const raw =
      part === undefined
        ? v
        : typeof v === "object" && v !== null
          ? (v as Record<string, unknown>)[part]
          : undefined;
    return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : undefined;
  };
  const texts = (key: string, part?: string) => unique(values(key).map((v) => str(v, part)));
  const one = (key: string) => texts(key)[0];
  const relations: EacCpfRelation[] = [];
  for (const field of EAC_RELATION_FIELDS) {
    for (const v of values(field)) {
      const id = str(v, "recordId");
      const name = id === undefined ? undefined : options.titleOf(id);
      if (name !== undefined) relations.push({ name, field });
    }
  }
  const dates = one("dates_of_existence");
  const level = one("level_of_detail");
  const rules = one("description_rules");
  const sources = one("sources");
  return Object.freeze({
    recordId: `oculus-${record.id}`,
    entityType: record.agentType,
    authorizedName: record.title,
    variantNames: texts("variant_names"),
    parallelNames: texts("parallel_names"),
    identifierUris: texts("authority_uris", "url").filter((u) => /^https?:\/\//i.test(u)),
    identifiers: texts("corporate_identifiers"),
    ...(dates === undefined ? {} : { existDates: dates }),
    ...optional("history", one("history")),
    places: texts("places", "label"),
    ...optional("legalStatus", one("legal_status")),
    functions: texts("functions", "label"),
    describedFunctions: capped([...(options.functions ?? [])]),
    ...optional("mandates", one("mandates")),
    ...optional("structure", one("internal_structure")),
    ...optional("generalContext", one("general_context")),
    relations: capped(relations),
    sources: sources === undefined ? [] : [sources],
    conventions: rules === undefined ? [] : [rules],
    languages: texts("description_languages", "label"),
    ...(level === "minimal" || level === "partial" || level === "full"
      ? { detailLevel: level }
      : {}),
    maintenance: [],
  });
}
