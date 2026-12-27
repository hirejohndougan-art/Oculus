/**
 * Public output: Dublin Core and JSON-LD for a published record (T-010,
 * decision D-016).
 *
 * This is the boundary where catalog data leaves for the public, so it trusts
 * nothing it is given and builds output from as little as possible:
 *
 * - **The input is a public view, and only a real one.** `publicOutput` takes
 *   what `publicView(effective)` returned (D-013), recognised by the mark
 *   `effective.ts` keeps beside it (`effective-brand.ts`), never by its shape.
 *   A copy, a Proxy or a hand-made object is refused (`not_public_view`).
 *   From the mark it finds the effective record and runs
 *   `effectivePublishIssues` itself; if that finds anything, nothing is
 *   produced. There is no "publish anyway".
 * - **Only mapped public entries go out.** The caller's Dublin Core mapping is
 *   checked with `validateDublinCoreMapping` against the exact template the
 *   view was built with, every time (a mapping for another template, of
 *   another organization or of none (D-047), or one naming a staff field, is
 *   refused). An object, archival unit or digital
 *   asset must have its `rights` field mapped to `rights` or `license`
 *   (`rights_not_mapped`). Output holds the record's title, its URL, its
 *   DCMI type, and the values of the view's entries that the mapping maps.
 *   Nothing else is read: no notes, no `from`, no ancestors, no labels, no
 *   identifier types, no list option codes, no rights notes.
 * - **Every published value passes the template check.** Own values reach
 *   the view unchecked (D-013), so the view's values are checked with
 *   `checkRecordAgainstTemplate` against the view's template (required
 *   fields aside), with the default checkers and any the caller gives in
 *   `checkers`. Identifier values need `makeIdentifierChecker` (D-015). Any
 *   problem refuses the output, with the check's codes and paths (see
 *   "Issues" below).
 * - **Every view is checked against the catalog as it is now** (D-054).
 *   A view holds the records and templates it was built from (D-020), and
 *   nothing in it says whether it was made a moment ago or kept from
 *   earlier, so every view is treated as kept. `records` (the current set)
 *   and `templateFor` (the current templates) are both required
 *   (`records_unknown`, `templates_unknown` without them): the record's
 *   ancestry is found again and must be the same records with the same
 *   stored content (`record_changed`, D-021), and every template on the way
 *   must be unchanged (`template_changed`, D-020). A caller that builds the
 *   view and publishes it in one step passes the same records and templates
 *   it gave `effectiveRecord`.
 * - **Only public identifier types go out** (D-022). The checker from
 *   `makeIdentifierChecker` refuses a staff type's value in a public field
 *   (`private_identifier_type`), and the identifier value is checked again
 *   here against the public types that checker was made with, reading the
 *   type from the effective record (the public view holds `{ value }` only). A
 *   hand-written identifier checker says nothing about which types are
 *   public, so with one, identifier values are refused, never published.
 * - **Numbers live in `RecordIdentifiers`** (D-038). A view publishes an
 *   identifier value only when the record it came from held it as a current
 *   identifier when the view was built (`effectiveRecord`'s `identifiers`).
 *   A view holding any identifier value also needs `identifiers` here (the
 *   identifier sets as they are now; `identifiers_unknown` without them),
 *   and every number must still be one (`identifier_changed`), so a number
 *   retired or moved since isn't published from a kept view.
 * - **A record whose deed of gift isn't signed is held back** (T-016, D-043).
 *   `accessions` (the organization's register from `indexAccessions`) is
 *   passed to `effectivePublishIssues`, which refuses an object, archival
 *   unit or digital asset without it (`accessions_unknown`) and one an
 *   accession with a deed `missing` or `sent` produced, or produced an
 *   ancestor or the record a digital asset represents (`deed_not_signed`).
 *   An accession's access restriction in force on the register's day holds
 *   back the same records, and links to them, in the same way
 *   (`access_restricted`, T-016a, D-056).
 *   What a digital asset represents is found again in `records`. A link to
 *   an object, archival unit or digital asset goes out only when the linked
 *   record, its ancestry and what it represents, all found in `records` now,
 *   are known to the register and none is held back; otherwise nothing of
 *   it goes out, as if unpublished (so a page published without
 *   `accessions` shows no such links, D-045). The check is only as fresh as the register: make it at
 *   publish time. Nothing of an accession or a donor is read here.
 * - **Publishing is the caller's statement.** Records have no publish state
 *   yet, so the caller passes `published`, the IDs of every record that is
 *   published. The record itself must be in it (`not_published`). Public
 *   values inherited from an unpublished ancestor are published on the
 *   child; the ancestor's title and ID never appear.
 * - **Links to other records go out only when that is safe** (D-016,
 *   D-039, D-045). A `record_link` value, or a place value's `recordId`,
 *   becomes a link (`baseUrl` + ID) only when all of these hold: the record
 *   linked to is in `published`, and not held back by a deed (above); the
 *   checker given for the kind (`checkers.record_link` or `checkers.place`)
 *   was made by `makeRecordLinkChecker` from this record's organization's
 *   records and holds it, so it is the organization's own and not another's
 *   (D-030); it is of a kind the field allows; and it isn't the record
 *   itself. Otherwise a `record_link` value puts out nothing at all: no ID,
 *   no label, no placeholder (a term left with no values is left out), so
 *   output never reveals that an unpublished, held back or another
 *   organization's record exists, its ID, or a label copied from it. A
 *   `record_link` to a record the checker doesn't hold (deleted since) is
 *   left out the same way, instead of refusing the record, and listed in
 *   `staffWarnings` as `link_target_missing` (S-011c, D-045); saving such a
 *   link is still refused (`unknown_record`). A place
 *   value naming a place record keeps its own name (and gazetteer URI),
 *   without the link, only when `checkers.place` was made by
 *   `makeRecordLinkChecker` for this organization and holds that record as
 *   a place; otherwise nothing of the value goes out (D-048). The linked record's
 *   own title and values are never read. The public view holds no
 *   `record_link` values and no linked IDs at all; they are read from the
 *   effective record, for the keys `effectiveRecord` recorded beside the
 *   view.
 * - **Every field kind is handled explicitly, and its shape checked again
 *   here:** text and long text as the text; a date as its EDTF text; a list
 *   choice as its option's label; a controlled term as its label, with its
 *   URI; an identifier as its value only; a link as its URL; rights as the
 *   statement's URI (never the note); a place as its name, with a URI from
 *   its gazetteer URI or a published place record; a record link as its
 *   label with the linked record's URL when it may be named, and otherwise
 *   not at all. URIs must be http(s) and
 *   written exactly as a URL parser writes them back (so only printable
 *   ASCII). Anything off refuses the whole output (`invalid_value`).
 *
 * Three forms come out of one call, from the same checked values:
 * - `dublinCore`: term → list of text, using the DCMI Metadata Terms names
 *   (`title`, `created`, `spatial` …). It starts with the title, the record's
 *   public URL as an `identifier` and its DCMI type as a `type` (when the
 *   kind has one), then the mapped values. It is text only: terms and places
 *   by label, links and rights by URL.
 * - `jsonLd` (and `jsonLdText`): a compacted JSON-LD document with an inline
 *   `@context` for `dcterms:`, `dcmitype:` and `rdfs:`, `@id` from the
 *   caller's base URL plus the record ID, and an `@type` from the record's
 *   kind (see `TYPE_FOR`). Keys are only ever `@context`, `@id`, `@type`,
 *   `rdfs:label` and `dcterms:<term>` from the closed list in
 *   `dublin-core.ts`. Each term is written according to its range in DCMI
 *   Metadata Terms (`RANGE`): literal-range terms get text only (a URL is
 *   a plain string); class-range terms get `{"@id"}` for a URI, otherwise a
 *   node `{"rdfs:label"}`; terms with no range (`type` among them) get `{"@id"}`
 *   for a URI and text otherwise. `jsonLdText` also writes `<`, `>`, `&`,
 *   U+2028 and U+2029 as escapes, so it can sit inside a
 *   `<script type="application/ld+json">` element.
 * - `oaiDcXml`: the OAI-PMH `oai_dc` record (the 15 Dublin Core elements),
 *   with the same text as `dublinCore`. Refined terms are written as the
 *   element they refine (`created` as `dc:date`, `spatial` as
 *   `dc:coverage`); `rightsHolder` and `provenance` refine no element and are
 *   left out of this form only. Text is escaped (`& < > " '`, and carriage
 *   return as `&#13;`), and any character XML 1.0 doesn't allow refuses the
 *   output in every form (`bad_characters`). The declaration says UTF-8, so
 *   the caller must encode the string as UTF-8.
 *
 * Each form is capped at MAX_OUTPUT_CHARS characters as produced (escapes
 * included; `dublinCore` counts its values), and values are counted against
 * the same cap while they are read. Nothing here throws; every problem comes
 * back as issues.
 *
 * **Issues are for staff only** (S-007, D-016). They say why a record isn't
 * published, which is the admin's business: a public site, API or OAI-PMH
 * response shows a record as not available and never passes them on. Even
 * so, no message quotes a stored value, an identifier number or an
 * identifier type key. The template check's issues (its checkers' messages
 * quote numbers, type keys and values: `unknown_type`, `format_mismatch`)
 * and the publish check's issues about a field (a rights value's text) come
 * back with fixed text, keeping their code and path. Messages written here
 * name at most a field's label, an option's name or the base URL, which are
 * configuration, not record data.
 */
import { types } from "node:util";
import { issue, isPlainObject, type Issue, type Validated } from "./issues.js";
import { IssueList, shown, type JsonValue } from "./plain-data.js";
import { checkNewKindValue, dataOnly, isNewFieldKind, newKindText } from "./field-kinds.js";
import { publicViewOrigin } from "./effective-brand.js";
import {
  MAX_RECORD_SET,
  currentAncestry,
  currentRepresented,
  deedIssuesNow,
  effectivePublishIssues,
  linkDeedCheck,
  publicView,
  recordIndex,
  templateFromRegistry,
  type EffectiveRecord,
  type PublicRecord,
  type RecordLookup,
} from "./effective.js";
import {
  DCTERMS_NAMESPACE,
  validateDublinCoreMapping,
  type DublinCoreTerm,
} from "./dublin-core.js";
import { isEdtf, parseEdtf } from "./edtf.js";
import { isOtherOrganizationsChecker, publicIdentifierTypesOf } from "./field-checkers.js";
import { RIGHTS_FIELD_KEY, RIGHTS_REQUIRED_KINDS, rightsTerm } from "./rights.js";
import { isRecordId, type RecordId } from "./record-id.js";
import {
  holdsCurrentIdentifier,
  readIdentifierSets,
  type RecordIdentifiers,
} from "./identifiers.js";
import { mixedOrganizationsIssue } from "./organizations.js";
import {
  isMadeLinkChecker,
  isOtherOrganizationsLinkChecker,
  linkCheckerOrganization,
  linkTargetKind,
  placeNameMayShow,
} from "./record-link-brand.js";
import { RECORD_KINDS, type CatalogRecord, type FieldValue, type RecordKind } from "./records.js";
import {
  MAX_REPEATS,
  MAX_URL_LENGTH,
  RECORD_TITLE,
  checkRecordAgainstTemplate,
  isTemplateRegistry,
  storedTemplateKey,
  subfieldDefinition,
  type TemplateRegistry,
  type FieldDefinition,
  type FieldTemplate,
  type TemplateCheckOptions,
} from "./templates.js";

export const DCMITYPE_NAMESPACE = "http://purl.org/dc/dcmitype/";
export const RDFS_NAMESPACE = "http://www.w3.org/2000/01/rdf-schema#";
export const DC_ELEMENTS_NAMESPACE = "http://purl.org/dc/elements/1.1/";
export const OAI_DC_NAMESPACE = "http://www.openarchives.org/OAI/2.0/oai_dc/";
export const OAI_DC_SCHEMA = "http://www.openarchives.org/OAI/2.0/oai_dc.xsd";

/** The longest a base URL may be. */
export const MAX_BASE_URL_LENGTH = MAX_URL_LENGTH;
/**
 * The most characters each form may hold as produced: `jsonLdText`,
 * `oaiDcXml`, and the values of `dublinCore` added together.
 */
export const MAX_OUTPUT_CHARS = 5_000_000;

export interface PublishOptions {
  /**
   * The URL records are published under, ending in `/`; the record's `@id`
   * is this plus its ID. Must be http or https, with no user name, password,
   * query or fragment, written the way a URL parser writes it back.
   */
  readonly baseUrl: string;
  /** The IDs of every published record. The record itself must be one. */
  readonly published: readonly RecordId[];
  /**
   * Checkers for the template check, as `checkRecordAgainstTemplate` takes
   * them. Identifier values are refused unless the one for `identifier` was
   * made by `makeIdentifierChecker`, and are published only when their type
   * is public. Record links (and a place's `recordId`) are published as
   * links only when the checker for their kind was made by
   * `makeRecordLinkChecker` from this organization's records; make it at
   * publish time. With any other checker, no record link goes out (D-045).
   */
  readonly checkers?: TemplateCheckOptions["checkers"];
  /**
   * Required (D-054): the templates as they are now, a registry from
   * `indexTemplates`, as `effectiveRecord` takes (`templates_unknown` without it). The template of the record and
   * of every ancestor, as they are in `records` now, is found again, and
   * output is refused if any differs from the one the view used
   * (`template_changed`): a field made staff since, the record's own or a
   * parent's, would otherwise still publish its value. The registry finds
   * each template by the record's own `templateKey`, so a different template
   * under that key is `template_changed` too.
   */
  readonly templateFor: TemplateRegistry;
  /**
   * Required (D-054): the records as they are now, a list or a lookup from
   * `indexRecords`, the same kind `effectiveRecord` takes (`records_unknown`
   * without it). The record and its parents are found again in it, and
   * output is refused unless they are the same records, in the same order,
   * with the same stored content as when the view was made
   * (`record_changed`, naming the record that differs, never its values): a
   * record removed, an ancestor's value changed or emptied, or a record
   * moved to another parent or level would otherwise still publish the old
   * values (D-021). Links to objects, archival units and digital assets are
   * deed-checked in it too (D-043, D-045). A list is validated and indexed
   * once per call and every check reads that one index; pass a lookup from
   * `indexRecords`, made at publish time, to index a large set only once
   * for many records.
   */
  readonly records: RecordLookup | readonly CatalogRecord[];
  /**
   * The identifiers (`RecordIdentifiers`) as they are now, of the record and
   * the ancestors its values come from, all of its organization (D-038).
   * Required when the view holds any identifier value (`identifiers_unknown`
   * without it): output is refused unless every identifier value is still
   * one of the current identifiers of the record it came from
   * (`identifier_changed`, naming the field, never the number). The sets
   * must already have passed `validateRecordIdentifiers` and
   * `uniquenessIssues` on the save path; here only the rules one set can be
   * checked for on its own are checked again (one primary, no current
   * number twice: `invalid_identifiers`).
   */
  readonly identifiers?: readonly RecordIdentifiers[];
  /**
   * The organization's accession register from `indexAccessions`, as it is
   * now (D-043). Required for an object, archival unit or digital asset
   * (`accessions_unknown` without it): output is refused for a record held
   * back because a deed of gift it needs isn't signed (`deed_not_signed`)
   * or an access restriction is in force (`access_restricted`),
   * checked against this register, never the one the view was made with.
   */
  readonly accessions?: unknown;
  /**
   * The public fields the site hides for this record's template (T-082b's
   * toggles). The Dublin Core forms never see them (the caller takes them
   * out of the mapping); `bookPlace` leaves them out by this list
   * (T-149e). At most `MAX_HIDDEN_OPTION_KEYS` field keys.
   */
  readonly hiddenFields?: readonly string[];
}

/**
 * The fields a book's "Where to find it" is read from (T-149e, D-472's keys):
 * call numbers by scheme, the copy and the shelf. Only these, and only when
 * the record's template has them as public plain text fields.
 */
export const BOOK_PLACE_KEYS = [
  "lc_call_number",
  "dewey_number",
  "local_call_number",
  "copy_number",
  "shelf_location",
] as const;
export type BookPlaceKey = (typeof BOOK_PLACE_KEYS)[number];
/** The longest value one of them gives, in characters; a longer one is cut. */
export const MAX_BOOK_PLACE_CHARS = 200;
/** The template whose records are dictionary entries (T-175a, D-556). */
export const DICTIONARY_TEMPLATE_KEY = "dictionary-entry";
/** The longest value a dictionary entry's part gives, in characters; a longer one is cut. */
export const MAX_DICTIONARY_CHARS = 300;
/** At most this many translations or other spellings of one entry are given. */
export const MAX_DICTIONARY_VALUES = 20;

/**
 * A dictionary entry's parts the public dictionary shows (T-175b): its part
 * of speech (the list's label), pronunciation, translations and other
 * spellings. Each only when public, not hidden by the site and held.
 */
export interface PublicDictionaryEntry {
  readonly partOfSpeech?: string;
  readonly pronunciation?: string;
  readonly translations?: readonly string[];
  readonly variants?: readonly string[];
}

/**
 * The fields a holding institution's visiting details are read from (S-492):
 * the ISDIAH preset's address, contact line, opening times, access
 * conditions, accessibility and holdings summary (presets.ts), in the order
 * the page block shows them. Only when the template has them as public text.
 */
export const INSTITUTION_KEYS = [
  "institution_address",
  "contact_line",
  "opening_times",
  "access_conditions",
  "accessibility",
  "holdings",
] as const;
export type InstitutionKey = (typeof INSTITUTION_KEYS)[number];
/** The longest value one of them gives, in characters; a longer one is cut. */
export const MAX_INSTITUTION_CHARS = 2000;

/**
 * When a place stood (T-212, D-1201): the public values of the Place
 * preset's date fields and "What became of it" (presets.ts, T-210e). Dates
 * are EDTF as written. For a place's own page and the map by year; never in
 * the three forms.
 */
export interface PublicPlaceHistory {
  readonly opened?: string;
  readonly closed?: string;
  readonly moved?: readonly string[];
  readonly standing?: "standing" | "moved" | "gone" | "unknown";
}
const PLACE_STANDINGS = ["standing", "moved", "gone", "unknown"] as const;
const MAX_PLACE_MOVES = 20;

const MAX_HIDDEN_OPTION_KEYS = 2000;

/** Dublin Core as term → values, in order (see the module header). */
export type DublinCoreValues = Readonly<Partial<Record<DublinCoreTerm, readonly string[]>>>;

export interface PublicOutput {
  /** The record's public URL: `baseUrl` + ID, the JSON-LD `@id`. */
  readonly id: string;
  readonly dublinCore: DublinCoreValues;
  /** A compacted JSON-LD document with an inline context. */
  readonly jsonLd: Readonly<Record<string, JsonValue>>;
  /** `jsonLd` as JSON text, safe inside an HTML script element. */
  readonly jsonLdText: string;
  /** The record as an OAI-PMH `oai_dc:dc` XML document; encode it as UTF-8. */
  readonly oaiDcXml: string;
  /**
   * **Staff only, never published.** What was left out that staff should
   * fix, as fixed-text issues naming a field and position only: today
   * `link_target_missing`, a public `record_link` whose record no longer
   * exists (deleted, or not in the record link checker), left out of every
   * form as an unpublished one is (S-011c, D-045). No form above holds any of
   * it. Empty when there is nothing to report.
   */
  readonly staffWarnings: readonly Issue[];
  /**
   * A book's "Where to find it" (T-149e): the public values of
   * `BOOK_PLACE_KEYS` the record holds, trimmed, each at most
   * `MAX_BOOK_PLACE_CHARS`, minus the fields the site hides. Absent when
   * there are none (any record whose template lacks these fields).
   */
  readonly bookPlace?: Readonly<Partial<Record<BookPlaceKey, string>>>;
  /**
   * A holding institution's visiting details (S-492): the public values of
   * `INSTITUTION_KEYS` the record holds, trimmed, each at most
   * `MAX_INSTITUTION_CHARS`, minus the fields the site hides. Absent when
   * there are none (any record whose template lacks these fields).
   */
  readonly institution?: Readonly<Partial<Record<InstitutionKey, string>>>;
  /** When a place stood (T-212); absent when nothing of it is public, held and shown here. */
  readonly placeHistory?: PublicPlaceHistory;
  /**
   * A dictionary entry's parts (T-175b): only for a record of the
   * `DICTIONARY_TEMPLATE_KEY` template, from its public fields the site
   * doesn't hide. Absent when it has none of them.
   */
  readonly dictionaryEntry?: PublicDictionaryEntry;
  /**
   * The public record links among `dublinCore`'s values that name a
   * relationship type (T-155b3b, D-524): the term, the value's place in that
   * term's list, the type's key and the linked record's URL (the one the
   * JSON-LD already holds). Only links the output already writes (D-045);
   * never in the three forms, so exports don't change. For the public item
   * page, which shows the type's labels. Absent when there are none.
   */
  readonly relations?: readonly PublicLinkRelation[];
  /**
   * The values the record holds in other languages (S-468, D-792): each says
   * which of the values above it is, in which language. The JSON-LD and the
   * OAI-PMH record hold them too, each marked with its language;
   * `dublinCoreIn` gives the Dublin Core in one language. Absent when there
   * are none.
   */
  readonly translations?: readonly PublicTranslation[];
  /**
   * Its TK and BC Labels and Notices from Local Contexts (T-173b, D-600),
   * in the order the record shows them, for the public item page. Their
   * text lines are in `dublinCore.rights` and the JSON-LD's `dcterms:rights`
   * too (`withCulturalLabels`). Absent when there are none.
   */
  readonly culturalLabels?: readonly PublicCulturalLabel[];
}

/** A public value in another language (S-468): of a Dublin Core term's list, or of the details named. */
export type PublicTranslation = {
  /** The language tag, lower case (`es`, `es-mx`). */
  readonly language: string;
  readonly text: string;
} & (
  | { readonly term: DublinCoreTerm; readonly index: number }
  | { readonly of: "bookPlace" | "institution"; readonly key: string }
);

/** One of a public record's Labels or Notices (T-173b): see `PublicOutput.culturalLabels`. */
export interface PublicCulturalLabel {
  readonly code: string;
  /** "TK Seasonal" */
  readonly name: string;
  /** "TK S"; empty for a Notice. */
  readonly abbreviation: string;
  /** The community that applied it; empty for a Notice that names none. */
  readonly community: string;
  /** The community's own wording; empty for none. */
  readonly text: string;
  /** The wording's language tag, or null. */
  readonly language: string | null;
}

/** One public record link's relationship type (T-155b3b): see `PublicOutput.relations`. */
export interface PublicLinkRelation {
  readonly term: DublinCoreTerm;
  /** Its place in `dublinCore[term]`. */
  readonly index: number;
  /** The relationship type's key. */
  readonly relation: string;
  /** The linked record's public URL. */
  readonly url: string;
}

/**
 * The `@type` for each kind (DCMI Type Vocabulary and DCMI Metadata Terms
 * classes). An archival unit above item level is a `Collection`. An archival
 * item and a digital asset could be text, an image, a sound and more, which
 * the kind doesn't say, so they get no `@type`; a mapped `type` field still
 * says what they are.
 */
const TYPE_FOR: ReadonlyMap<RecordKind, string> = new Map<RecordKind, string>([
  ["object", "dcmitype:PhysicalObject"],
  ["archival_unit", "dcmitype:Collection"],
  ["event", "dcmitype:Event"],
  ["agent", "dcterms:Agent"],
  ["place", "dcterms:Location"],
]);

/**
 * How each term's value is written in JSON-LD, from its range in DCMI
 * Metadata Terms: `literal` (rdfs:Literal; description and abstract, which
 * declare no range, are treated as literal), `class` (a non-literal class
 * such as Agent, Location or RightsStatement) or `any` (no range declared;
 * values are often other resources).
 *
 * Checked against https://www.dublincore.org/specifications/dublin-core/dcmi-terms/
 * (DCMI Recommendation, 2020-01-20) on 2026-11-23: every "Has Range" and
 * "Range Includes" below matches. `type` declares no range there (an
 * earlier version of this table gave it a class range), so it is `any`:
 * a term's URI, such as an LCGFT or Nomenclature concept, goes out as
 * `{"@id"}`, as DCMI recommends a controlled vocabulary for it.
 */
type Range = "literal" | "class" | "any";

const RANGE: ReadonlyMap<DublinCoreTerm, Range> = new Map<DublinCoreTerm, Range>([
  ["title", "literal"],
  ["alternative", "literal"],
  ["date", "literal"],
  ["created", "literal"],
  ["description", "literal"],
  ["abstract", "literal"],
  ["identifier", "literal"],
  ["bibliographicCitation", "literal"],
  ["creator", "class"],
  ["contributor", "class"],
  ["publisher", "class"],
  ["rightsHolder", "class"],
  ["format", "class"],
  ["extent", "class"],
  ["medium", "class"],
  ["language", "class"],
  ["coverage", "class"],
  ["spatial", "class"],
  ["temporal", "class"],
  ["rights", "class"],
  ["accessRights", "class"],
  ["license", "class"],
  ["provenance", "class"],
  ["subject", "any"],
  ["type", "any"],
  ["source", "any"],
  ["relation", "any"],
  ["isPartOf", "any"],
  ["hasPart", "any"],
  ["isFormatOf", "any"],
  ["hasFormat", "any"],
  ["replaces", "any"],
  ["isReplacedBy", "any"],
]);

/** The `oai_dc` element each term is written as: itself, or the element it refines. */
const OAI_DC_ELEMENT: ReadonlyMap<DublinCoreTerm, string | undefined> = new Map<
  DublinCoreTerm,
  string | undefined
>([
  ["title", "title"],
  ["alternative", "title"],
  ["creator", "creator"],
  ["contributor", "contributor"],
  ["publisher", "publisher"],
  ["date", "date"],
  ["created", "date"],
  ["description", "description"],
  ["abstract", "description"],
  ["type", "type"],
  ["format", "format"],
  ["extent", "format"],
  ["medium", "format"],
  ["identifier", "identifier"],
  ["bibliographicCitation", "identifier"],
  ["source", "source"],
  ["language", "language"],
  ["relation", "relation"],
  ["isPartOf", "relation"],
  ["hasPart", "relation"],
  ["isFormatOf", "relation"],
  ["hasFormat", "relation"],
  ["replaces", "relation"],
  ["isReplacedBy", "relation"],
  ["coverage", "coverage"],
  ["spatial", "coverage"],
  ["temporal", "coverage"],
  ["subject", "subject"],
  ["rights", "rights"],
  ["accessRights", "rights"],
  ["license", "rights"],
  ["rightsHolder", undefined],
  ["provenance", undefined],
]);

/** The terms a rights field must be mapped to, for kinds that need rights. */
const RIGHTS_TERMS: ReadonlySet<string> = new Set(["rights", "license"]);
const NEEDS_RIGHTS: ReadonlySet<string> = new Set(RIGHTS_REQUIRED_KINDS);

// ---------------------------------------------------------------------------

/** Thrown inside this module only; `publicOutput` turns it into issues. */
class OutputError extends Error {
  constructor(readonly issues: readonly Issue[]) {
    super("public output refused");
  }
}

function fail(path: readonly (string | number)[], code: string, message: string): never {
  throw new OutputError([issue(path, code, message)]);
}

/**
 * One checked value: its text, and an IRI (with the text as its label, or
 * not). Made with a null prototype and every property its own, so nothing on
 * Object.prototype can add an IRI.
 */
interface OutValue {
  readonly text: string;
  readonly iri: string | undefined;
  readonly labelled: boolean;
  /** A DCMI Type Vocabulary name (`StillImage`), for a list choice whose code is one. */
  readonly dcmiType: string | undefined;
  /** A public record link's relationship type key (T-155b3b), for the item page only. */
  readonly relation: string | undefined;
  /** Set when the original is empty and this is a translation standing in for it (S-468). */
  readonly language: string | undefined;
  /** The same value in other languages (S-468). */
  readonly translations: readonly InLanguage[];
}

interface InLanguage {
  readonly language: string;
  readonly text: string;
}

function outValue(
  text: string,
  iri?: string,
  labelled = false,
  dcmiType?: string,
  relation?: string,
): OutValue {
  const value = Object.create(null) as {
    text: string;
    iri: string | undefined;
    labelled: boolean;
    dcmiType: string | undefined;
    relation: string | undefined;
    language: string | undefined;
    translations: readonly InLanguage[];
  };
  value.text = text;
  value.iri = iri;
  value.labelled = labelled;
  value.dcmiType = dcmiType;
  value.relation = relation;
  value.language = undefined;
  value.translations = [];
  return Object.freeze(value);
}

/**
 * A text with its translations (S-468). With no original the first stands in
 * for it, and says which language it is in.
 */
function outText(
  original: OutValue | undefined,
  translations: readonly InLanguage[],
): OutValue | undefined {
  if (translations.length === 0) return original;
  const [first] = translations;
  const base = original ?? outValue(first?.text ?? "");
  return Object.freeze(
    Object.assign(Object.create(null) as object, base, {
      language: original === undefined ? first?.language : undefined,
      translations: Object.freeze([...translations]),
    }),
  );
}

/**
 * A relationship type's key (record-links.ts's `RELATIONSHIP_KEY`, written
 * out here so the public output loads no module more, D-273).
 */
const RELATION_KEY = /^[a-z][a-z0-9_]{0,63}$/;

/** The DCMI Type Vocabulary's classes, as the digital asset preset's type codes use them. */
const DCMI_TYPE_NAMES: ReadonlySet<string> = new Set([
  "Collection",
  "Dataset",
  "Event",
  "Image",
  "InteractiveResource",
  "MovingImage",
  "PhysicalObject",
  "Service",
  "Software",
  "Sound",
  "StillImage",
  "Text",
]);

interface Budget {
  chars: number;
}

/**
 * Dublin Core, JSON-LD and `oai_dc` XML for one published record (see the
 * module header). `view` must be what `publicView` returned, `mapping` a
 * Dublin Core mapping for the template that record uses, and `options` the
 * base URL, the published record IDs and any checkers. Fails, with the
 * issues found, when anything is off. Never throws.
 *
 * **The catalog as it is now is required.** A view records the records and
 * templates it was made with, and a view can't show whether it was made a
 * moment ago, so `records` and `templateFor` must give the records and
 * templates as they are now: the view is refused when the record or any
 * ancestor has been edited, moved or removed since (`record_changed`), or
 * the template of any of them has changed (`template_changed`). Without
 * either, nothing is published (`records_unknown`, `templates_unknown`,
 * D-054).
 *
 * **"Passes the template check" means the configured check.** Checkers given
 * in `checkers` replace the defaults for their kinds (as
 * `checkRecordAgainstTemplate` does), so a caller that passes a lax checker
 * for, say, `controlled_term` publishes what that checker accepts.
 */
export function publicOutput(
  view: PublicRecord,
  mapping: unknown,
  options: PublishOptions,
): Validated<PublicOutput> {
  try {
    return { ok: true, value: build(view, mapping, options) };
  } catch (error) {
    const issues =
      error instanceof OutputError
        ? error.issues
        : [issue([], "unreadable", "The public output could not be made from this data.")];
    return Object.freeze({
      ok: false,
      issues: Object.freeze(issues.map((i) => Object.freeze({ ...i }))),
    });
  }
}

function build(view: PublicRecord, mapping: unknown, options: PublishOptions): PublicOutput {
  const origin = publicViewOrigin(view);
  if (origin === undefined) {
    fail(
      [],
      "not_public_view",
      "This is not a public view from publicView, so it can't be published.",
    );
  }
  const {
    baseUrl,
    published,
    checkers,
    templateFor,
    records,
    identifiers,
    accessions,
    hiddenFields,
  } = readOptions(options);
  if (!published.has(view.id)) {
    fail([], "not_published", "This record is not in the published list, so it can't be output.");
  }
  // The effective record the view was made from, from the mark beside it.
  const effective = origin.effective as EffectiveRecord;
  // The records as they are now, indexed once: every check below reads this
  // one snapshot, so nothing can change what a
  // later check sees.
  const index = indexOnce(records);
  const template = origin.template;
  // Checked again at the boundary: every template the view was built with is
  // the one its record names (D-029).
  for (const step of origin.chain) {
    const named = storedTemplateKey(step.record);
    if (!named.ok || named.value !== step.template.key) {
      fail(
        ["templateKey"],
        "template_mismatch",
        "This public view was made with a template its record doesn't follow, so it can't be published.",
      );
    }
  }
  // Fail closed (D-054): nothing says whether this view was kept from
  // earlier, so it is always checked against the records and templates now,
  // before the deed checks, so unusable options are reported as such.
  const chain = sameAncestry(index, origin.chain);
  sameChainTemplates(templateFor, chain);
  // The deed check fails closed without the register (D-043).
  const blocked = effectivePublishIssues(effective, accessions === undefined ? {} : { accessions });
  if (blocked.length > 0) throw new OutputError(fixedFieldMessages(blocked, PUBLISH_CHECK_MESSAGE));
  // What a digital asset shows is found again in the records as they are now.
  if (effective.record.kind === "digital_asset") {
    const now = deedIssuesNow(effective, accessions, currentRepresented(effective.record, index));
    if (now.length > 0) throw new OutputError(fixedFieldMessages(now, PUBLISH_CHECK_MESSAGE));
  }
  const checked = validateDublinCoreMapping(mapping, template);
  if (!checked.ok) throw new OutputError(checked.issues);
  if (
    NEEDS_RIGHTS.has(view.kind) &&
    !checked.value.entries.some((e) => e.field === RIGHTS_FIELD_KEY && RIGHTS_TERMS.has(e.term))
  ) {
    fail(
      ["entries"],
      "rights_not_mapped",
      `The mapping must map the ${RIGHTS_FIELD_KEY} field to rights or license, because this kind of record can't be published without its rights.`,
    );
  }
  // The view holds identifiers as `{ value }` only (D-022); the template
  // check and the type check below read the full values the view's entries
  // came from, in the effective record.
  const full = fullValues(view, effective, template, origin.links);
  const identifierChecker = isPlainObject(checkers) ? dataProp(checkers, "identifier") : undefined;
  // One organization's checker never vouches for another's numbers (D-030).
  if (isOtherOrganizationsChecker(identifierChecker, effective.record.organizationId)) {
    fail(
      ["checkers", "identifier"],
      "wrong_organization_checker",
      "checkers.identifier was made from another organization's identifier types. Make it from this record's organization's types.",
    );
  }
  const organizationId = effective.record.organizationId;
  const linkCheckers = new Map<string, unknown>();
  for (const kind of LINK_KINDS) {
    const linkChecker = isPlainObject(checkers) ? dataProp(checkers, kind) : undefined;
    // A checker of no organization vouches for nothing: refused outright.
    if (isMadeLinkChecker(linkChecker) && linkCheckerOrganization(linkChecker) === undefined) {
      fail(
        ["checkers", kind],
        "no_organization_checker",
        `checkers.${kind} was made from no records and for no organization. Make it from this record's organization's records, or give makeRecordLinkChecker the organization.`,
      );
    }
    // One organization's records never vouch for another's links (D-030).
    if (isOtherOrganizationsLinkChecker(linkChecker, organizationId)) {
      fail(
        ["checkers", kind],
        "wrong_organization_checker",
        `checkers.${kind} was made from another organization's records. Make it from this record's organization's records.`,
      );
    }
    linkCheckers.set(kind, linkChecker);
  }
  const staffWarnings = templateCheck(effective.record, full, template, checkers);

  const publicIdentifierTypes = publicIdentifierTypesOf(
    identifierChecker,
    effective.record.organizationId,
  );

  const byKey = new Map<string, FieldDefinition>();
  for (const field of template.fields) byKey.set(field.key, field);
  const entries = new Map<string, JsonValue>();
  for (const entry of view.entries) entries.set(entry.key, entry.value);
  // The view holds no record links (D-045); their values come from `full`.
  const linkKeys: ReadonlySet<string> = new Set(origin.links);

  const budget: Budget = { chars: 0 };
  const recordUrl = safeText(baseUrl + view.id, ["id"], budget);
  const terms = new Map<DublinCoreTerm, OutValue[]>();
  // What the view holds in other languages, by the field it translates (S-468).
  const inLanguages = translationsIn(template, entries, hiddenFields, budget);
  const title = outValue(safeText(view.title, ["title"], budget));
  terms.set("title", [outText(title, inLanguages.get(RECORD_TITLE) ?? []) ?? title]);
  // Links are deed-checked against the records as they are now (D-043).
  const deedClears = linkDeedCheck(accessions, index, organizationId);
  const linkable = (def: FieldDefinition, id: RecordId): boolean => {
    // Never the record itself, and only a published record of this
    // organization, of a kind the field allows (D-016, D-030, D-039).
    if (id === view.id || !published.has(id)) return false;
    const kind = linkTargetKind(linkCheckers.get(def.kind), organizationId, id);
    if (kind === undefined || !linkKindsOf(def).includes(kind)) return false;
    // A record a deed holds back, or one above it or that it shows, is
    // treated as unpublished (D-043), and so is one the register or the
    // current records can't vouch for: an object, archival unit or digital
    // asset not found in them is never linked.
    return deedClears(id, kind);
  };
  // A place value's name shows only when its place record, if it names one,
  // is vouched for by this organization's place checker (D-048).
  const placeShows = (place: JsonValue): boolean =>
    placeNameMayShow(place, linkCheckers.get("place"), organizationId, view.id);
  for (const { field, term } of checked.value.entries) {
    const def = byKey.get(field);
    // A translation goes out with its original, whatever the mapping says of it (S-468).
    if (def?.translationOf !== undefined) continue;
    const shownValue = entries.get(field) ?? (linkKeys.has(field) ? full[field] : undefined);
    const others = inLanguages.get(field) ?? [];
    // Not in the view: empty, staff only along the way, or not inherited.
    if (shownValue === undefined) {
      const instead = def?.visibility === "public" ? outText(undefined, others) : undefined;
      if (instead !== undefined) terms.set(term, [...(terms.get(term) ?? []), instead]);
      continue;
    }
    // The mapping check refuses staff fields; checked again here, at the boundary.
    if (def?.visibility !== "public") {
      fail(["fields", field], "staff_field", "Only public template fields can be published.");
    }
    if (def.kind === "identifier") {
      publicTypesOnly(full[field], def, publicIdentifierTypes);
    }
    // The view holds no linked record IDs (D-039); they come from the
    // effective record, checked above with the rest of `full`.
    const value = LINK_KINDS.has(def.kind) ? full[field] : shownValue;
    if (value === undefined) {
      fail(["fields", field], "unreadable", "The public view could not be read.");
    }
    const values = valuesOf(value, def, {
      baseUrl,
      published,
      budget,
      linkable,
      placeShows,
      labelLinks: term === "subject",
    });
    // Every record link that may not be named was left out (D-045).
    if (values.length === 0) continue;
    const [only] = values;
    const translated = others.length > 0 ? outText(only, others) : undefined;
    if (translated !== undefined) values[0] = translated;
    const list = terms.get(term);
    if (list === undefined) terms.set(term, values);
    else list.push(...values);
  }

  // After the type checks, so a staff type is reported as such first.
  stillHeld(identifiers, view, effective, template);
  const types = typesFor(view.kind, origin, terms.get("type") ?? []);
  const { dublinCore, relations, translations } = dublinCoreValues(terms, recordUrl, types);
  const jsonLd = jsonLdDocument(recordUrl, types, terms);
  const jsonLdText = writeJson(jsonLd);
  const bookPlace = bookPlaceOf(entries, byKey, hiddenFields, budget);
  const institution = institutionOf(entries, byKey, hiddenFields, budget);
  const placeHistory =
    view.kind === "place" ? placeHistoryOf(entries, byKey, hiddenFields, budget) : undefined;
  const detail = (of: "bookPlace" | "institution", held: object | undefined, max: number): void => {
    for (const key of Object.keys(held ?? {})) {
      for (const t of inLanguages.get(key) ?? []) {
        translations.push(
          Object.freeze({
            language: t.language,
            text: t.text.trim().slice(0, max).trim(),
            of,
            key,
          }),
        );
      }
    }
  };
  detail("bookPlace", bookPlace, MAX_BOOK_PLACE_CHARS);
  detail("institution", institution, MAX_INSTITUTION_CHARS);
  const dictionaryEntry =
    template.key === DICTIONARY_TEMPLATE_KEY
      ? dictionaryEntryOf(entries, byKey, hiddenFields, budget)
      : undefined;
  return Object.freeze({
    id: recordUrl,
    dublinCore,
    jsonLd,
    jsonLdText,
    oaiDcXml: oaiDc(dublinCore, translations),
    staffWarnings,
    ...(bookPlace === undefined ? {} : { bookPlace }),
    ...(institution === undefined ? {} : { institution }),
    ...(placeHistory === undefined ? {} : { placeHistory }),
    ...(dictionaryEntry === undefined ? {} : { dictionaryEntry }),
    ...(relations.length === 0 ? {} : { relations: Object.freeze(relations) }),
    ...(translations.length === 0 ? {} : { translations: Object.freeze(translations) }),
  });
}

/** The translations a view holds, by the key of what they translate (S-468), less those the site hides. */
function translationsIn(
  template: FieldTemplate,
  entries: ReadonlyMap<string, JsonValue>,
  hidden: ReadonlySet<string>,
  budget: Budget,
): ReadonlyMap<string, readonly InLanguage[]> {
  const found = new Map<string, InLanguage[]>();
  for (const def of template.fields) {
    const of = def.translationOf;
    if (of === undefined || def.visibility !== "public") continue;
    // An original the site hides takes its translations with it.
    if (hidden.has(def.key) || hidden.has(of.field)) continue;
    const value = entries.get(def.key);
    if (typeof value !== "string" || value.trim() === "") continue;
    const list = found.get(of.field) ?? [];
    list.push(
      Object.freeze({ language: of.language, text: safeText(value, ["fields", def.key], budget) }),
    );
    found.set(of.field, list);
  }
  return found;
}

/**
 * What `output` shows a reader of `languages`, best first (S-468): each value
 * in the first of them it is held in, else as it is. `es-mx` also takes an
 * `es` value. The same output when it holds no translation.
 */
export function publicOutputIn<
  T extends Pick<PublicOutput, "dublinCore" | "bookPlace" | "institution" | "translations">,
>(output: T, languages: readonly string[]): T {
  const { translations } = output;
  if (translations === undefined) return output;
  const wanted = [
    ...new Set(languages.map((l) => l.toLowerCase()).flatMap((l) => [l, l.split("-")[0] ?? l])),
  ];
  const lists: Record<string, string[]> = {};
  const details = {
    bookPlace: { ...output.bookPlace } as Record<string, string>,
    institution: { ...output.institution } as Record<string, string>,
  };
  // The least wanted first, so the best is what stays.
  for (const language of wanted.reverse()) {
    for (const t of translations) {
      if (t.language !== language) continue;
      if ("of" in t) details[t.of][t.key] = t.text;
      else (lists[t.term] ??= [...(output.dublinCore[t.term] ?? [])])[t.index] = t.text;
    }
  }
  return {
    ...output,
    dublinCore: Object.freeze({ ...output.dublinCore, ...lists }),
    ...(output.bookPlace === undefined ? {} : { bookPlace: details.bookPlace }),
    ...(output.institution === undefined ? {} : { institution: details.institution }),
  };
}

/** Text with every control character (C0, DEL, C1) turned into a space, then trimmed. */
function oneLine(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f-\u009f\s]+/gu, " ").trim();
}

/**
 * `output` with a record's TK and BC Labels and Notices (T-173b, D-600):
 * `rightsLines` (core's `culturalLabelRightsLines`) added after the
 * record's own Dublin Core `rights` values, in the JSON-LD's
 * `dcterms:rights` and the OAI-PMH record alike, and the Labels themselves
 * as `culturalLabels` for the item page. The same output when there are
 * none. Refused (`too_large`) past `MAX_OUTPUT_CHARS`, as every form is.
 */
export function withCulturalLabels(
  output: PublicOutput,
  labels: readonly PublicCulturalLabel[],
  rightsLines: readonly string[],
): Validated<PublicOutput> {
  if (labels.length === 0 && rightsLines.length === 0) return { ok: true, value: output };
  try {
    const lines = rightsLines.map(oneLine).filter((l) => l !== "");
    const dublinCore = Object.freeze({
      ...output.dublinCore,
      ...(lines.length === 0
        ? {}
        : { rights: Object.freeze([...(output.dublinCore.rights ?? []), ...lines]) }),
    }) as DublinCoreValues;
    let jsonLd = output.jsonLd;
    if (lines.length > 0) {
      const before = output.jsonLd["dcterms:rights"];
      const had: readonly JsonValue[] =
        before === undefined
          ? []
          : Array.isArray(before)
            ? (before as readonly JsonValue[])
            : [before];
      const added = lines.map((text) => jsonLdValue("class", outValue(text)));
      const all = Object.freeze([...had, ...added]);
      const [only] = all;
      jsonLd = nullObject([
        ...Object.entries(output.jsonLd).filter(([k]) => k !== "dcterms:rights"),
        ["dcterms:rights", all.length === 1 && only !== undefined ? only : all],
      ]);
    }
    const shown = labels.map((l) =>
      Object.freeze({
        code: l.code,
        name: l.name,
        abbreviation: l.abbreviation,
        community: oneLine(l.community),
        text: l.text,
        language: l.language,
      }),
    );
    return {
      ok: true,
      value: Object.freeze({
        ...output,
        dublinCore,
        jsonLd,
        jsonLdText: writeJson(jsonLd),
        oaiDcXml: oaiDc(dublinCore, output.translations),
        ...(shown.length === 0 ? {} : { culturalLabels: Object.freeze(shown) }),
      }),
    };
  } catch (error) {
    const issues =
      error instanceof OutputError
        ? error.issues
        : [issue([], "unreadable", "The public output could not be made from this data.")];
    return { ok: false, issues };
  }
}

/**
 * Refuse when the template the registry gives now, for the record or any of its
 * ancestors, is not the one the view was built with. Every step is checked,
 * not only those a value came from: a parent whose field became `inherited`
 * or changed visibility changes what the child may publish.
 */
function sameChainTemplates(
  templateFor: TemplateRegistry,
  chain: readonly { readonly record: CatalogRecord; readonly template: FieldTemplate }[],
): void {
  for (const [index, step] of chain.entries()) {
    const path = index === 0 ? ["templateFor"] : ["templateFor", step.record.id];
    const checked = templateFromRegistry(step.record, templateFor);
    // Messages here never quote the record's title.
    const code = checked.ok ? undefined : checked.issues[0]?.code;
    if (code === "template_mismatch") {
      fail(
        path,
        code,
        "The template found for this record is not the one the record names, so it can't be published.",
      );
    }
    if (code === "no_template_key") {
      fail(
        path,
        code,
        "This record doesn't say which template it follows, so its template can't be found in the registry.",
      );
    }
    if (!checked.ok || canonicalJson(checked.value) !== canonicalJson(step.template)) {
      fail(
        path,
        "template_changed",
        index === 0
          ? "The record's template has changed since this public view was made. Make the view again with effectiveRecord and publicView, and publish that."
          : "The template of a parent record has changed since this public view was made. Make the view again with effectiveRecord and publicView, and publish that.",
      );
    }
  }
}

/**
 * `records` as one index from `indexRecords` (a list is indexed once here).
 * A set mixing organizations is refused as such; anything else that can't be
 * indexed is `invalid_options`.
 */
function indexOnce(records: unknown): RecordLookup {
  const indexed = recordIndex(records);
  if (indexed.ok) return indexed.value;
  const problem = indexed.issues[0];
  if (problem?.code === "mixed_organizations") {
    // Each organization is kept separate (D-019, D-030): never filtered.
    fail(["records"], problem.code, problem.message);
  }
  fail(
    ["records"],
    "invalid_options",
    "The records option must be a list of records or a lookup from indexRecords.",
  );
}

/**
 * The record's ancestry as it is in `records` now, each step with the template
 * the view used for it. Refused unless it is the same records, in the same
 * order, with the same stored content (compared as validated data, with
 * object keys in sorted order) as the view was built from. Issues name the
 * record by ID only; the messages never quote titles or values.
 */
function sameAncestry(
  records: RecordLookup,
  chain: readonly { readonly record: CatalogRecord; readonly template: FieldTemplate }[],
): readonly { readonly record: CatalogRecord; readonly template: FieldTemplate }[] {
  const first = chain[0];
  if (first === undefined) fail([], "unreadable", "The public view could not be read.");
  const found = currentAncestry(first.record.id, records);
  if (!found.ok) {
    const problem = found.issues[0];
    if (problem?.code === "mixed_organizations") {
      // Each organization is kept separate (D-019, D-030): never filtered.
      fail(["records"], problem.code, problem.message);
    }
    if (problem === undefined || SET_PROBLEMS.has(problem.code)) {
      fail(
        ["records"],
        "invalid_options",
        "The records option must be a list of records or a lookup from indexRecords.",
      );
    }
    const where = problem.path[0];
    fail(
      ["records", isRecordId(where) ? where : first.record.id],
      "record_changed",
      "The record or one of its parents can no longer be found as it was when this public view was made: it has been removed, or its parent is missing or not valid. Make the view again with effectiveRecord and publicView, and publish that.",
    );
  }
  const current = found.value;
  const length = Math.max(current.length, chain.length);
  for (let i = 0; i < length; i += 1) {
    const now = current[i];
    const then = chain[i];
    if (
      now === undefined ||
      then === undefined ||
      canonicalJson(now) !== canonicalJson(then.record)
    ) {
      const id = (now ?? then?.record ?? first.record).id;
      fail(
        ["records", id],
        "record_changed",
        i === 0
          ? "The record has been edited or moved since this public view was made. Make the view again with effectiveRecord and publicView, and publish that."
          : "A parent record has been edited, moved or replaced since this public view was made. Make the view again with effectiveRecord and publicView, and publish that.",
      );
    }
  }
  return Object.freeze(
    chain.map((step, i) =>
      Object.freeze({ record: current[i] ?? step.record, template: step.template }),
    ),
  );
}

/** Problems with the set itself, not with the record or its ancestry. */
const SET_PROBLEMS: ReadonlySet<string> = new Set([
  "not_a_list",
  "too_many_records",
  "unreadable_entry",
  "unreadable",
]);

/** Plain data as JSON text with object keys sorted, for comparing. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${(value as readonly unknown[]).map(canonicalJson).join(",")}]`;
  }
  if (typeof value === "object" && value !== null) {
    const obj = value as Readonly<Record<string, unknown>>;
    const keys = Object.keys(obj).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
  }
  // Validated templates and records hold only text, numbers, true/false and null here.
  return JSON.stringify(value);
}

/** Kinds whose values link to another record by `recordId`. */
const LINK_KINDS: ReadonlySet<string> = new Set(["record_link", "place"]);
/** Kinds whose view values leave something out that the checks need. */
const FULL_KINDS: ReadonlySet<string> = new Set(["identifier", ...LINK_KINDS]);

/** The record kinds a field's values may link to. */
function linkKindsOf(def: FieldDefinition): readonly RecordKind[] {
  if (def.kind === "place") return ["place"];
  if (def.kind === "record_link") return def.recordKinds ?? RECORD_KINDS;
  return [];
}

/**
 * The view's values for checking, with each identifier, record link and
 * place field's value taken from the effective record instead (the view
 * leaves out identifier types, linked record IDs and record links). Only
 * keys in the view, and the public record link keys `effectiveRecord`
 * recorded beside it (`links`), are read, and the effective entry for each
 * is public.
 */
function fullValues(
  view: PublicRecord,
  effective: EffectiveRecord,
  template: FieldTemplate,
  links: readonly string[],
): Readonly<Record<string, FieldValue>> {
  const kinds = new Map(template.fields.map((f) => [f.key, f.kind]));
  const out: [string, FieldValue][] = [];
  const fromEffective = (key: string): FieldValue => {
    const source = effective.entries.find((e) => e.key === key);
    if (source?.visibility !== "public" || !source.inTemplate) {
      fail(["fields", key], "staff_field", "Only public template fields can be published.");
    }
    return source.value;
  };
  for (const entry of view.entries) {
    if (!FULL_KINDS.has(kinds.get(entry.key) ?? "")) {
      out.push([entry.key, entry.value]);
      continue;
    }
    out.push([entry.key, fromEffective(entry.key)]);
  }
  // The record links the view leaves out (D-045), checked like the rest.
  for (const key of links) {
    if (kinds.get(key) !== "record_link" || view.entries.some((e) => e.key === key)) {
      fail(["fields", key], "unreadable", "The public view could not be read.");
    }
    out.push([key, fromEffective(key)]);
  }
  // Object.fromEntries defines own properties, so no key can reach a prototype.
  return Object.freeze(Object.fromEntries(out));
}

/**
 * Refuse unless every identifier value in the view is still one of the
 * current identifiers, in `given` (the caller's sets as they are now), of
 * the record it came from (D-038). A view with identifier values and no
 * `given` is refused (`identifiers_unknown`): fail closed, as in
 * `effectiveRecord`. Sets of another organization are refused whole.
 * Issues name the field only, never the number.
 */
function stillHeld(
  given: unknown,
  view: PublicRecord,
  effective: EffectiveRecord,
  template: FieldTemplate,
): void {
  const kinds = new Map(template.fields.map((f) => [f.key, f.kind]));
  const numbered = view.entries.filter((e) => kinds.get(e.key) === "identifier");
  if (given === undefined) {
    if (numbered.length === 0) return;
    fail(
      ["identifiers"],
      "identifiers_unknown",
      "This record shows identifier values, so publishing needs the identifiers option (the records' identifiers as they are now), to check each number is still the record's.",
    );
  }
  const read = readIdentifierSets(given);
  if (!read.ok) {
    const code = read.issues[0]?.code;
    if (code === "mixed_organizations") {
      const mixed = mixedOrganizationsIssue(["identifiers"], "These records and identifiers");
      fail(mixed.path, mixed.code, mixed.message);
    }
    if (code === "duplicate_identifiers" || code === "invalid_identifiers") {
      fail(["identifiers"], code, read.issues[0]?.message ?? "These identifiers aren't valid.");
    }
    fail(
      ["identifiers"],
      "invalid_options",
      "The identifiers option must be a list of records' identifiers.",
    );
  }
  for (const set of read.value.values()) {
    if (set.organizationId !== effective.record.organizationId) {
      const mixed = mixedOrganizationsIssue(["identifiers"], "These records and identifiers");
      fail(mixed.path, mixed.code, mixed.message);
    }
  }
  for (const entry of numbered) {
    const source = effective.entries.find((e) => e.key === entry.key);
    const set = source === undefined ? undefined : read.value.get(source.from.id);
    const value: FieldValue | undefined = source?.value;
    const items: readonly FieldValue[] = Array.isArray(value)
      ? value
      : value === undefined
        ? []
        : [value];
    if (items.length === 0 || !items.every((item) => holdsCurrentIdentifier(set, item))) {
      fail(
        ["fields", entry.key],
        "identifier_changed",
        "A number this field shows is no longer one of its record's current identifiers. Make the view again with effectiveRecord and publicView, and publish that.",
      );
    }
  }
}

/**
 * Refuse unless every identifier in `value` is of a type the identifier
 * checker knows to be public. A checker not made by `makeIdentifierChecker`
 * can't say, so any identifier value is refused with it (D-022).
 */
function publicTypesOnly(
  value: FieldValue | undefined,
  def: FieldDefinition,
  publicTypes: ReadonlySet<string> | undefined,
): void {
  if (publicTypes === undefined) {
    fail(
      ["fields", def.key],
      "unchecked",
      `${shown(def.label)} can't be published without knowing which identifier types are public. Pass checkers.identifier from makeIdentifierChecker.`,
    );
  }
  const items = Array.isArray(value) ? value : [value];
  for (const item of items) {
    const type = isPlainObject(item) && Object.hasOwn(item, "type") ? item.type : undefined;
    if (typeof type !== "string" || !publicTypes.has(type)) {
      fail(
        ["fields", def.key],
        "private_identifier_type",
        `${shown(def.label)} holds a number of a staff only identifier type, so the record can't be published. Mark the type public, or move the number to a staff field.`,
      );
    }
  }
}

/**
 * Check the view's values with `checkRecordAgainstTemplate`, as the record
 * they belong to, against the view's own template. Required fields are not
 * checked: a value can be left out of the view because it is staff only.
 *
 * A `record_link` value whose record the checker doesn't hold
 * (`unknown_record`: deleted since, or never in the organization's records)
 * doesn't refuse the record (S-011c): such a link is never linkable (the
 * checker holds no kind for it), so it is left out of every form exactly as
 * an unpublished one is (D-045), and is returned as a staff warning
 * (`link_target_missing`) instead. The save-time check still refuses it.
 * Any other problem refuses the output.
 */
function templateCheck(
  record: CatalogRecord,
  fields: Readonly<Record<string, FieldValue>>,
  template: FieldTemplate,
  checkers: unknown,
): readonly Issue[] {
  const loose: FieldTemplate = {
    ...template,
    fields: template.fields.map((f) => ({ ...f, required: false })),
  };
  const probe = Object.freeze({ ...record, fields }) as CatalogRecord;
  // The view holds only public values, so the smart rules (T-194), which
  // read every field, were checked on the save, not here.
  const problems = checkRecordAgainstTemplate(
    probe,
    loose,
    (checkers === undefined
      ? { smartRules: false }
      : { checkers, smartRules: false }) as TemplateCheckOptions,
  );
  const linkKeys = new Set(
    template.fields.filter((f) => f.kind === "record_link").map((f) => f.key),
  );
  const warnings: Issue[] = [];
  const refusals: Issue[] = [];
  for (const p of problems) {
    const [root, key] = p.path;
    if (
      p.code === "unknown_record" &&
      root === "fields" &&
      typeof key === "string" &&
      linkKeys.has(key) &&
      p.path[p.path.length - 1] === "recordId"
    ) {
      warnings.push(issue(p.path, "link_target_missing", LINK_TARGET_MISSING_MESSAGE));
    } else {
      // Checker messages quote values (a number, a type key, a date's
      // text), so none is passed on (S-007); the code and path say what and
      // where.
      refusals.push(issue(p.path, p.code, TEMPLATE_CHECK_MESSAGE));
    }
  }
  if (refusals.length > 0) throw new OutputError(refusals);
  return Object.freeze(warnings.map((w) => Object.freeze({ ...w })));
}

/**
 * The template check `publicOutput` runs on a record's public values (S-026,
 * D-091), for the publish check: the issues that would make the public
 * output refuse the record, with the same codes and paths, and empty when
 * the check passes. `checkers` are the ones the public output is given
 * (`makeIdentifierChecker` and `makeRecordLinkChecker` from the same
 * snapshot). A value that no longer fits its identifier type's format (the
 * format changed after it was saved, D-031) comes back as `format_mismatch`,
 * so a published record the public sites would show as not available fails
 * the publish check too, rather than passing it and quietly dropping off.
 * For staff only, like every publish check issue; messages are fixed text and
 * never quote a value. Never throws.
 */
export function publicTemplateIssues(
  effective: EffectiveRecord,
  checkers: unknown,
): readonly Issue[] {
  try {
    const view = publicView(effective);
    const origin = view === undefined ? undefined : publicViewOrigin(view);
    if (view === undefined || origin === undefined) {
      return frozenIssues([
        issue(
          [],
          "not_effective",
          "This is not an effective record from effectiveRecord, so it can't be checked.",
        ),
      ]);
    }
    const full = fullValues(view, effective, origin.template, origin.links);
    templateCheck(effective.record, full, origin.template, checkers);
    return Object.freeze([]);
  } catch (error) {
    if (!(error instanceof OutputError)) {
      return frozenIssues([issue([], "unreadable", "The effective record could not be read.")]);
    }
    return frozenIssues(
      error.issues.map((i) =>
        i.code === "format_mismatch" ? issue(i.path, i.code, FORMAT_MISMATCH_MESSAGE) : i,
      ),
    );
  }
}

function frozenIssues(issues: readonly Issue[]): readonly Issue[] {
  return Object.freeze(issues.map((i) => Object.freeze({ ...i })));
}

/** The publish check's message for a public identifier value that no longer fits its format. */
const FORMAT_MISMATCH_MESSAGE =
  "A number this field shows no longer fits its identifier type's format (the format changed after it was saved), so the record can't be published, and public sites show it as not available while it is published. Change the number to fit the format, or retire it and give the record one that fits.";

/** The message of every `link_target_missing` staff warning. */
const LINK_TARGET_MISSING_MESSAGE =
  "This link's record isn't one of this organization's records now (it was deleted, or the record link checker doesn't hold it), so the link was left out of the public output. Remove the link, point it at another record, or make the checker from the current records.";

/** The message of every issue the template check (and its checkers) found here. */
const TEMPLATE_CHECK_MESSAGE =
  "A value here doesn't pass the template check, so the record can't be published. The code and path say what and where; check the record with checkRecordAgainstTemplate for the details.";
/** The message of every issue about a field that the publish check found here. */
const PUBLISH_CHECK_MESSAGE =
  "A value here can't be published as it is. The code and path say why and where; check the record with effectivePublishIssues for the details.";

/**
 * `issues` with each message about a field (a path starting with `fields`)
 * replaced by `message`: messages written elsewhere about a value may quote
 * it, and `publicOutput`'s messages never do (S-007). Others, such as the
 * deed check's, are fixed text already and are kept.
 */
function fixedFieldMessages(issues: readonly Issue[], message: string): readonly Issue[] {
  return issues.map((i) => (i.path[0] === "fields" ? issue(i.path, i.code, message) : i));
}

/**
 * The record's classes, as compact IRIs: the kind's class, or, for a kind
 * that has none (digital assets, archival items), the DCMI types named by
 * list choices mapped to `type` (the digital asset preset's `resource_type`).
 */
function typesFor(
  kind: RecordKind,
  origin: object,
  typeValues: readonly OutValue[],
): readonly string[] {
  const own = typeFor(kind, origin);
  if (own !== undefined) return [own];
  const found = new Set<string>();
  for (const v of typeValues) if (v.dcmiType !== undefined) found.add(`dcmitype:${v.dcmiType}`);
  return [...found];
}

/** The kind's class, as a compact IRI (`dcmitype:Collection`), or undefined. */
function typeFor(kind: RecordKind, origin: object): string | undefined {
  if (kind === "archival_unit") {
    const level: unknown = Object.hasOwn(origin, "level")
      ? (origin as { level: unknown }).level
      : undefined;
    if (level === undefined || level === "item") return undefined;
  }
  return TYPE_FOR.get(kind);
}

function capped(length: number, form: string): void {
  if (length > MAX_OUTPUT_CHARS) {
    fail(
      [form],
      "too_large",
      `The ${form} output would be more than ${String(MAX_OUTPUT_CHARS)} characters, so it isn't made.`,
    );
  }
}

// ---------------------------------------------------------------------------
// Options.

const OPTION_KEYS: ReadonlySet<string> = new Set([
  "baseUrl",
  "published",
  "checkers",
  "templateFor",
  "records",
  "identifiers",
  "accessions",
  "hiddenFields",
]);

interface ReadOptions {
  readonly baseUrl: string;
  readonly published: ReadonlySet<RecordId>;
  readonly checkers: unknown;
  readonly templateFor: TemplateRegistry;
  readonly records: unknown;
  readonly identifiers: unknown;
  readonly accessions: unknown;
  readonly hiddenFields: ReadonlySet<string>;
}

function readOptions(options: unknown): ReadOptions {
  if (types.isProxy(options) || !isPlainObject(options)) {
    fail([], "invalid_options", "The options must be a plain object { baseUrl, published }.");
  }
  for (const key of Reflect.ownKeys(options)) {
    if (typeof key !== "string" || !OPTION_KEYS.has(key)) {
      fail([], "invalid_options", `${shown(String(key))} is not an option here.`);
    }
  }
  const baseUrl = checkBaseUrl(dataProp(options, "baseUrl"));
  const published = readPublished(dataProp(options, "published"));
  const checkers = dataProp(options, "checkers");
  const templateFor = dataProp(options, "templateFor");
  // Checked when it is used: it may be a list or a lookup from indexRecords.
  const records = dataProp(options, "records");
  // Both are required, whether the view was made just now or kept (D-054).
  const missing: Issue[] = [];
  if (records === undefined) {
    missing.push(
      issue(
        ["records"],
        "records_unknown",
        "Publishing needs the records option (the records as they are now), to check the record and its parents haven't changed since the public view was made.",
      ),
    );
  }
  if (templateFor === undefined) {
    missing.push(
      issue(
        ["templateFor"],
        "templates_unknown",
        "Publishing needs the templateFor option (the templates as they are now), to check no template has changed since the public view was made.",
      ),
    );
  }
  if (missing.length > 0) throw new OutputError(missing);
  if (!isTemplateRegistry(templateFor)) {
    fail(
      ["templateFor"],
      "invalid_options",
      "The templateFor option must be a registry from indexTemplates.",
    );
  }
  // Read once, when it is used.
  const identifiers = dataProp(options, "identifiers");
  // Checked by effectivePublishIssues, which reads only its held record IDs.
  const accessions = dataProp(options, "accessions");
  const hiddenFields = readHiddenFields(dataProp(options, "hiddenFields"));
  return {
    baseUrl,
    published,
    checkers,
    templateFor,
    records,
    identifiers,
    accessions,
    hiddenFields,
  };
}

/** `hiddenFields`: absent, or a plain list of field keys (strings). */
function readHiddenFields(value: unknown): ReadonlySet<string> {
  if (value === undefined) return new Set();
  if (
    types.isProxy(value) ||
    !Array.isArray(value) ||
    value.length > MAX_HIDDEN_OPTION_KEYS ||
    !value.every((k) => typeof k === "string")
  ) {
    fail(["hiddenFields"], "invalid_options", "hiddenFields must be a list of field keys.");
  }
  return new Set(value as readonly string[]);
}

/**
 * A book's "Where to find it" (T-149e): each of `BOOK_PLACE_KEYS` the
 * template has as a public plain text field, the view holds as text and the
 * site doesn't hide. The view's values have passed the template check above.
 */
function bookPlaceOf(
  entries: ReadonlyMap<string, JsonValue>,
  byKey: ReadonlyMap<string, FieldDefinition>,
  hidden: ReadonlySet<string>,
  budget: Budget,
): Readonly<Partial<Record<BookPlaceKey, string>>> | undefined {
  const out: Partial<Record<BookPlaceKey, string>> = {};
  let any = false;
  for (const key of BOOK_PLACE_KEYS) {
    const def = byKey.get(key);
    if (def?.visibility !== "public" || def.kind !== "text" || hidden.has(key)) continue;
    const value = entries.get(key);
    if (typeof value !== "string") continue;
    const text = value.trim().slice(0, MAX_BOOK_PLACE_CHARS).trim();
    if (text === "") continue;
    out[key] = safeText(text, ["fields", key], budget);
    any = true;
  }
  return any ? Object.freeze(out) : undefined;
}

/**
 * A holding institution's visiting details (S-492): each of
 * `INSTITUTION_KEYS` the template has as a public text or long text field,
 * the view holds as text and the site doesn't hide.
 */
function institutionOf(
  entries: ReadonlyMap<string, JsonValue>,
  byKey: ReadonlyMap<string, FieldDefinition>,
  hidden: ReadonlySet<string>,
  budget: Budget,
): Readonly<Partial<Record<InstitutionKey, string>>> | undefined {
  const out: Partial<Record<InstitutionKey, string>> = {};
  let any = false;
  for (const key of INSTITUTION_KEYS) {
    const def = byKey.get(key);
    if (def?.visibility !== "public" || hidden.has(key)) continue;
    if (def.kind !== "text" && def.kind !== "long_text") continue;
    const value = entries.get(key);
    if (typeof value !== "string") continue;
    const text = value.trim().slice(0, MAX_INSTITUTION_CHARS).trim();
    if (text === "") continue;
    out[key] = safeText(text, ["fields", key], budget);
    any = true;
  }
  return any ? Object.freeze(out) : undefined;
}

/** When a place stood (T-212): each of its dates the template has as a public date, held and not hidden. */
function placeHistoryOf(
  entries: ReadonlyMap<string, JsonValue>,
  byKey: ReadonlyMap<string, FieldDefinition>,
  hidden: ReadonlySet<string>,
  budget: Budget,
): PublicPlaceHistory | undefined {
  const shown = (key: string, kind: FieldDefinition["kind"]): JsonValue | undefined => {
    const def = byKey.get(key);
    return def?.visibility === "public" && def.kind === kind && !hidden.has(key)
      ? entries.get(key)
      : undefined;
  };
  const date = (key: string): string | undefined => {
    const value = shown(key, "date");
    return isEdtf(value) ? safeText(value, ["fields", key], budget) : undefined;
  };
  const opened = date("opened");
  const closed = date("closed");
  const held = shown("moved", "date");
  const moved = (Array.isArray(held) ? held : [held])
    .filter(isEdtf)
    .slice(0, MAX_PLACE_MOVES)
    .map((value) => safeText(value, ["fields", "moved"], budget));
  const became = shown("standing", "list");
  const standing = PLACE_STANDINGS.find((one) => one === became);
  if (
    opened === undefined &&
    closed === undefined &&
    moved.length === 0 &&
    standing === undefined
  ) {
    return undefined;
  }
  return Object.freeze({
    ...(opened === undefined ? {} : { opened }),
    ...(closed === undefined ? {} : { closed }),
    ...(moved.length === 0 ? {} : { moved: Object.freeze(moved) }),
    ...(standing === undefined ? {} : { standing }),
  });
}

/**
 * A dictionary entry's public parts (T-175b): part of speech (a list
 * field: its option's label), pronunciation (text), translations and other
 * spellings (text, one or many), each public, held and not hidden.
 */
function dictionaryEntryOf(
  entries: ReadonlyMap<string, JsonValue>,
  byKey: ReadonlyMap<string, FieldDefinition>,
  hidden: ReadonlySet<string>,
  budget: Budget,
): PublicDictionaryEntry | undefined {
  const shown = (key: string): FieldDefinition | undefined => {
    const def = byKey.get(key);
    return def?.visibility === "public" && !hidden.has(key) ? def : undefined;
  };
  const cut = (text: string, key: string): string | undefined => {
    const one = oneLine(text).slice(0, MAX_DICTIONARY_CHARS).trim();
    return one === "" ? undefined : safeText(one, ["fields", key], budget);
  };
  const texts = (key: string): readonly string[] | undefined => {
    const def = shown(key);
    if (def?.kind !== "text") return undefined;
    const value = entries.get(key);
    const list = Array.isArray(value) ? value : [value];
    const out: string[] = [];
    for (const v of list) {
      if (typeof v !== "string") continue;
      const text = cut(v, key);
      if (text !== undefined) out.push(text);
      if (out.length >= MAX_DICTIONARY_VALUES) break;
    }
    return out.length === 0 ? undefined : Object.freeze(out);
  };
  const out: {
    partOfSpeech?: string;
    pronunciation?: string;
    translations?: readonly string[];
    variants?: readonly string[];
  } = {};
  const pos = shown("part_of_speech");
  const posValue = entries.get("part_of_speech");
  if (pos?.kind === "list" && typeof posValue === "string") {
    const label = pos.options?.find((o) => o.value === posValue)?.label;
    const text = label === undefined ? undefined : cut(label, "part_of_speech");
    if (text !== undefined) out.partOfSpeech = text;
  }
  const said = texts("pronunciation")?.[0];
  if (said !== undefined) out.pronunciation = said;
  const translations = texts("translations");
  if (translations !== undefined) out.translations = translations;
  const variants = texts("variants");
  if (variants !== undefined) out.variants = variants;
  return Object.keys(out).length === 0 ? undefined : Object.freeze(out);
}

/** An own data property, or undefined. A getter, hidden property or Proxy value fails. */
function dataProp(obj: object, key: string): unknown {
  const d = Object.getOwnPropertyDescriptor(obj, key);
  if (d === undefined) return undefined;
  if (!("value" in d) || d.enumerable !== true) {
    fail([key], "invalid_options", `The ${key} option must be plain data, not a getter.`);
  }
  const value: unknown = d.value;
  if (typeof value === "object" && value !== null && types.isProxy(value)) {
    fail([key], "invalid_options", `The ${key} option can't be a Proxy.`);
  }
  return value;
}

function checkBaseUrl(value: unknown): string {
  const bad = (why: string): never =>
    fail(["baseUrl"], "invalid_base_url", `The base URL ${shown(value)} ${why}.`);
  if (typeof value !== "string") return bad("must be text");
  if (value.length > MAX_BASE_URL_LENGTH) {
    return bad(`can be at most ${String(MAX_BASE_URL_LENGTH)} characters`);
  }
  if (!PRINTABLE_ASCII.test(value) || NOT_IN_IRI.test(value) || BAD_PERCENT.test(value)) {
    return bad("can't hold spaces, <>\"{}|\\^`, a bad % escape, control or non-ASCII characters");
  }
  if (value.includes("?") || value.includes("#")) return bad("can't have a query or fragment");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return bad("is not a URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return bad("must be http or https");
  if (url.username !== "" || url.password !== "") return bad("can't hold a user name or password");
  if (url.href !== value) return bad(`must be written as ${shown(url.href)}`);
  if (!bracketsOnlyInHost(value, url)) return bad("can only use [ and ] around an IPv6 host");
  if (!url.pathname.endsWith("/")) return bad("must end with /");
  return value;
}

function readPublished(value: unknown): ReadonlySet<RecordId> {
  if (!Array.isArray(value)) {
    fail(["published"], "invalid_published", "published must be a list of record IDs.");
  }
  const list: readonly unknown[] = value;
  const length = list.length;
  if (length > MAX_RECORD_SET) {
    fail(
      ["published"],
      "invalid_published",
      `published can list at most ${String(MAX_RECORD_SET)} records.`,
    );
  }
  const ids = new Set<RecordId>();
  for (let i = 0; i < length; i += 1) {
    // Read each slot as a plain data property, so a getter can't run.
    const d = Object.getOwnPropertyDescriptor(list, i);
    const id: unknown = d !== undefined && "value" in d ? d.value : undefined;
    if (!isRecordId(id)) {
      fail(["published", i], "invalid_published", `Entry ${String(i)} is not a record ID.`);
    }
    ids.add(id);
  }
  return ids;
}

// ---------------------------------------------------------------------------
// Values, one kind at a time.

interface Context {
  readonly baseUrl: string;
  readonly published: ReadonlySet<RecordId>;
  readonly budget: Budget;
  /** True when a value of `def` may link to the record `id` (see the module header). */
  readonly linkable: (def: FieldDefinition, id: RecordId) => boolean;
  /** False for a place value whose place record can't be vouched for (D-048). */
  readonly placeShows: (place: JsonValue) => boolean;
  /**
   * True when the field is published as `subject`: a link there goes out
   * with its label as the words, its URL as the IRI (D-413), so a Library of
   * Congress heading reads "Cemeteries--Texas", not its address.
   */
  readonly labelLinks?: boolean;
}

function valuesOf(value: JsonValue, def: FieldDefinition, ctx: Context): OutValue[] {
  const path = ["fields", def.key];
  const invalid = (): never =>
    fail(
      path,
      "invalid_value",
      `${shown(def.label)} doesn't hold a valid ${def.kind.replace("_", " ")} value, so the record can't be published. Check it with checkRecordAgainstTemplate.`,
    );
  let list: readonly JsonValue[];
  if (def.repeatable) {
    if (!Array.isArray(value)) return invalid();
    list = value as readonly JsonValue[];
    if (list.length === 0 || list.length > MAX_REPEATS) return invalid();
  } else {
    if (Array.isArray(value)) return invalid();
    list = [value];
  }
  const out: OutValue[] = [];
  for (const [i, one] of list.entries()) {
    const item = valueOf(one, def, ctx, invalid);
    // A record link that may not be named puts out nothing (D-045).
    if (item === undefined) continue;
    const where = def.repeatable ? [...path, i] : path;
    safeText(item.text, where, ctx.budget);
    if (item.iri !== undefined && item.iri !== item.text) safeText(item.iri, where, ctx.budget);
    out.push(item);
  }
  return out;
}

function valueOf(
  value: JsonValue,
  def: FieldDefinition,
  ctx: Context,
  invalid: () => never,
): OutValue | undefined {
  if (isNewFieldKind(def.kind)) {
    // T-192a (D-335): the value must pass the same check as when it was
    // saved (a field edited since may hold an older shape), and is written
    // as the words a person reads.
    // Money, email and phone fields are staff only unless the field opts in
    // (D-335; S-296, D-463); one that doesn't (a template from before that
    // rule) puts out nothing.
    if (
      (def.kind === "money" || def.kind === "email" || def.kind === "phone") &&
      def.publicOptIn !== true
    ) {
      return undefined;
    }
    // A copy of the data first (no getters, proxies or inherited keys, as
    // `props` holds the other kinds to), so the value checked is the value written.
    const copy = dataOnly(value, 0);
    if (copy === undefined) return invalid();
    const issues = new IssueList(1);
    checkNewKindValue(def.kind, copy, def, [], "", issues);
    const text = issues.count === 0 ? newKindText(def.kind, copy) : undefined;
    return text === undefined ? invalid() : outValue(text);
  }
  switch (def.kind) {
    case "text":
    case "long_text":
      return outValue(nonBlank(value, invalid));
    case "date": {
      const text = nonBlank(value, invalid);
      if (!parseEdtf(text).ok) return invalid();
      return outValue(text);
    }
    case "list": {
      const code = nonBlank(value, invalid);
      const option = (def.options ?? []).find((o) => o.value === code);
      if (option === undefined) return invalid();
      return outValue(option.label, undefined, false, DCMI_TYPE_NAMES.has(code) ? code : undefined);
    }
    case "controlled_term": {
      const term = props(value, TERM_KEYS, invalid);
      const label = nonBlank(term.get("label"), invalid);
      const uri = optionalIri(term.get("uri"), invalid);
      const vocabulary = term.get("vocabulary");
      if (vocabulary !== undefined && typeof vocabulary !== "string") return invalid();
      return uri === undefined ? outValue(label) : outValue(label, uri, true);
    }
    case "identifier": {
      // Only the value: the view holds no type, and the type was checked
      // public by publicTypesOnly (D-022).
      const id = props(value, IDENTIFIER_KEYS, invalid);
      return outValue(nonBlank(id.get("value"), invalid));
    }
    case "link": {
      const link = props(value, LINK_KEYS, invalid);
      const label = link.get("label");
      if (label !== undefined && typeof label !== "string") return invalid();
      const url = optionalIri(link.get("url"), invalid);
      if (url === undefined) return invalid();
      // Under `subject`, a labelled link is a heading: its label is the
      // words people read, its URL the IRI (D-413). Elsewhere, the URL.
      const words = typeof label === "string" ? label.trim() : "";
      if (ctx.labelLinks === true && words !== "") return outValue(words, url, true);
      return outValue(url, url);
    }
    case "rights": {
      const rights = props(value, RIGHTS_KEYS, invalid);
      const uri = rights.get("uri");
      // The note is not published (D-016).
      if (typeof uri !== "string" || rightsTerm(uri) === undefined) return invalid();
      return outValue(uri, uri);
    }
    case "place": {
      const place = props(value, PLACE_KEYS, invalid);
      const label = nonBlank(place.get("label"), invalid);
      const uri = optionalIri(place.get("uri"), invalid);
      const recordId = place.get("recordId");
      if (recordId !== undefined && !isRecordId(recordId)) return invalid();
      // Not at all when the place record it names isn't vouched for as this
      // organization's place: it may be another kind of value left in a
      // field a template edit made a place (D-048).
      if (!ctx.placeShows(value)) return undefined;
      if (uri !== undefined) return outValue(label, uri, true);
      // A place record is linked only when it is published and this
      // organization's; otherwise its existence and ID stay unsaid.
      if (recordId !== undefined && ctx.linkable(def, recordId)) {
        return outValue(label, ctx.baseUrl + recordId, true);
      }
      return outValue(label);
    }
    case "group": {
      // One value as "Label: value; Label: value" (T-155d1, D-318) until a
      // standard mapping for groups is chosen. Subfields are plain kinds.
      const subs = def.subfields ?? [];
      const keys = new Set(subs.map((sub) => sub.key));
      const group = props(value, keys, invalid);
      const parts: string[] = [];
      for (const sub of subs) {
        const item = group.get(sub.key);
        if (item === undefined) continue;
        const out = valueOf(item as JsonValue, subfieldDefinition(def, sub), ctx, invalid);
        // One line: a long text part's line breaks become spaces.
        if (out !== undefined) parts.push(`${sub.label}: ${out.text.replace(/\s+/g, " ")}`);
      }
      return parts.length === 0 ? invalid() : outValue(parts.join("; "));
    }
    case "record_link": {
      const link = props(value, RECORD_LINK_KEYS, invalid);
      const label = nonBlank(link.get("label"), invalid);
      const recordId = link.get("recordId");
      if (!isRecordId(recordId)) return invalid();
      // Nothing at all, not even the label, unless the record may be named
      // (D-045): the label may be copied from a private record.
      if (!ctx.linkable(def, recordId)) return undefined;
      // The relationship type's key (T-155b3b), kept beside the value for
      // the item page only (never in Dublin Core, JSON-LD or OAI-DC); one
      // that isn't a key's shape is left out, never refused.
      const relation = link.get("relation");
      return outValue(
        label,
        ctx.baseUrl + recordId,
        true,
        undefined,
        typeof relation === "string" && RELATION_KEY.test(relation) ? relation : undefined,
      );
    }
  }
}

const TERM_KEYS: ReadonlySet<string> = new Set(["label", "uri", "vocabulary"]);
const IDENTIFIER_KEYS: ReadonlySet<string> = new Set(["value"]);
const LINK_KEYS: ReadonlySet<string> = new Set(["url", "label"]);
const RIGHTS_KEYS: ReadonlySet<string> = new Set(["uri", "note"]);
const PLACE_KEYS: ReadonlySet<string> = new Set(["label", "uri", "recordId"]);
// `relation` (T-155b1) and the link's details (T-155c) are read and not
// written: the relation's labels come with T-155b3; the note never.
const RECORD_LINK_KEYS: ReadonlySet<string> = new Set([
  "recordId",
  "label",
  "relation",
  "role",
  "date",
  "note",
]);

/** The own data properties of a plain object, all of them in `allowed`, or invalid. */
function props(
  value: JsonValue,
  allowed: ReadonlySet<string>,
  invalid: () => never,
): ReadonlyMap<string, unknown> {
  if (types.isProxy(value) || !isPlainObject(value)) return invalid();
  const found = new Map<string, unknown>();
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string" || !allowed.has(key)) return invalid();
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (d === undefined || !("value" in d) || d.enumerable !== true) return invalid();
    found.set(key, d.value);
  }
  return found;
}

function nonBlank(value: unknown, invalid: () => never): string {
  if (typeof value !== "string" || value.trim().length === 0) return invalid();
  return value;
}

/** Printable ASCII only: no spaces, controls, invisible, direction or other non-ASCII characters. */
const PRINTABLE_ASCII = /^[\x21-\x7e]+$/;

/**
 * An absolute http(s) URL with no user name or password, written exactly as
 * a URL parser writes it back; or undefined when absent.
 */
function optionalIri(value: unknown, invalid: () => never): string | undefined {
  if (value === undefined) return undefined;
  if (
    typeof value !== "string" ||
    value.length > MAX_URL_LENGTH ||
    !PRINTABLE_ASCII.test(value) ||
    NOT_IN_IRI.test(value) ||
    BAD_PERCENT.test(value)
  ) {
    return invalid();
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return invalid();
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return invalid();
  if (url.username !== "" || url.password !== "") return invalid();
  if (url.href !== value || !bracketsOnlyInHost(value, url)) return invalid();
  return value;
}

/**
 * Characters RFC 3987 IRIs (and N-Triples) don't allow that a URL parser
 * leaves as they are. `[` and `]` are checked by `bracketsOnlyInHost`.
 */
const NOT_IN_IRI = /[<>"{}|\\^`\s]/;
/** A `%` not followed by two hex digits. */
const BAD_PERCENT = /%(?![0-9A-Fa-f]{2})/;

/** True when `[` and `]` appear only around an IPv6 host, right after `scheme://`. */
function bracketsOnlyInHost(value: string, url: URL): boolean {
  if (!/[[\]]/.test(value)) return true;
  const start = url.protocol.length + 2;
  if (!url.hostname.startsWith("[") || value[start] !== "[") return false;
  const end = value.indexOf("]", start);
  return end > start && !/[[\]]/.test(value.slice(start + 1, end) + value.slice(end + 1));
}

/**
 * Anything outside XML 1.0's `Char` production: C0 controls other than tab,
 * line feed and carriage return, lone surrogates, U+FFFE and U+FFFF.
 */
const NOT_XML_CHAR = /[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u;

/** Text that may go out in every form, counted against the output budget. */
function safeText(text: string, path: readonly (string | number)[], budget: Budget): string {
  if (NOT_XML_CHAR.test(text)) {
    fail(
      path,
      "bad_characters",
      "This value holds a character XML 1.0 doesn't allow (a control character or a broken one), so the record can't be published.",
    );
  }
  budget.chars += text.length;
  capped(budget.chars, "values");
  return text;
}

// ---------------------------------------------------------------------------
// The three forms.

function dublinCoreValues(
  terms: ReadonlyMap<DublinCoreTerm, readonly OutValue[]>,
  recordUrl: string,
  types: readonly string[],
): {
  dublinCore: DublinCoreValues;
  relations: PublicLinkRelation[];
  translations: PublicTranslation[];
} {
  const lists = new Map<DublinCoreTerm, string[]>();
  const relations: PublicLinkRelation[] = [];
  const translations: PublicTranslation[] = [];
  const addTranslated = (term: DublinCoreTerm, index: number, v: OutValue): void => {
    for (const t of v.translations) translations.push(Object.freeze({ ...t, term, index }));
  };
  /** Adds the text and gives its place in its term's list. */
  const add = (term: DublinCoreTerm, text: string): number => {
    const list = lists.get(term);
    if (list === undefined) {
      lists.set(term, [text]);
      return 0;
    }
    list.push(text);
    return list.length - 1;
  };
  for (const v of terms.get("title") ?? []) addTranslated("title", add("title", v.text), v);
  add("identifier", recordUrl);
  // The DCMI Type Vocabulary types only; Agent and Location are classes, not types.
  for (const type of types) {
    if (type.startsWith("dcmitype:")) {
      add("type", DCMITYPE_NAMESPACE + type.slice("dcmitype:".length));
    }
  }
  let chars = 0;
  for (const [term, values] of terms) {
    if (term === "title") continue;
    for (const v of values) {
      const index = add(term, v.text);
      addTranslated(term, index, v);
      if (v.relation !== undefined && v.iri !== undefined) {
        relations.push(Object.freeze({ term, index, relation: v.relation, url: v.iri }));
      }
    }
  }
  for (const list of lists.values()) for (const text of list) chars += text.length;
  for (const t of translations) chars += t.text.length;
  capped(chars, "dublinCore");
  return {
    dublinCore: nullObject([...lists].map(([term, list]) => [term, Object.freeze(list)])),
    relations,
    translations,
  };
}

/**
 * A frozen object with a null prototype holding exactly these own
 * properties, so nothing on Object.prototype (a `toJSON`, an extra key) can
 * change what it says or how it is written.
 */
function nullObject<T>(pairs: readonly (readonly [string, T])[]): Readonly<Record<string, T>> {
  const obj = Object.create(null) as Record<string, T>;
  for (const [key, value] of pairs) obj[key] = value;
  return Object.freeze(obj);
}

const CONTEXT: Readonly<Record<string, JsonValue>> = nullObject<JsonValue>([
  ["dcterms", DCTERMS_NAMESPACE],
  ["dcmitype", DCMITYPE_NAMESPACE],
  ["rdfs", RDFS_NAMESPACE],
]);

function jsonLdDocument(
  id: string,
  types: readonly string[],
  terms: ReadonlyMap<DublinCoreTerm, readonly OutValue[]>,
): Readonly<Record<string, JsonValue>> {
  const pairs: [string, JsonValue][] = [
    ["@context", CONTEXT],
    ["@id", id],
  ];
  const [onlyType] = types;
  if (types.length === 1 && onlyType !== undefined) pairs.push(["@type", onlyType]);
  else if (types.length > 1) pairs.push(["@type", Object.freeze([...types])]);
  for (const [term, values] of terms) {
    const range = RANGE.get(term) ?? "literal";
    // A value in several languages is several values: JSON-LD has no list in a list (S-468).
    const items = values.flatMap((v) => {
      const made = jsonLdValue(range, v);
      return Array.isArray(made) ? (made as readonly JsonValue[]) : [made];
    });
    const [only] = items;
    pairs.push([
      `dcterms:${term}`,
      items.length === 1 && only !== undefined ? only : Object.freeze(items),
    ]);
  }
  // Every key is fixed above.
  return nullObject(pairs);
}

function jsonLdValue(range: Range, value: OutValue): JsonValue {
  if (value.translations.length > 0) {
    const inLanguage = (t: InLanguage): JsonValue =>
      nullObject([
        ["@value", t.text],
        ["@language", t.language],
      ]);
    // Standing in for an empty original, the first is one of the translations.
    const all = Object.freeze([
      ...(value.language === undefined ? [value.text] : []),
      ...value.translations.map(inLanguage),
    ]);
    return range === "class" ? nullObject([["rdfs:label", all]]) : all;
  }
  if (range === "literal") return value.text;
  const iri = value.iri;
  if (iri === undefined) {
    return range === "class" ? nullObject([["rdfs:label", value.text]]) : value.text;
  }
  return nullObject(
    value.labelled
      ? [
          ["@id", iri],
          ["rdfs:label", value.text],
        ]
      : [["@id", iri]],
  );
}

/**
 * `jsonLd` as JSON text, written here rather than by JSON.stringify so that
 * nothing on Object.prototype (a `toJSON`) can change it, and counted as it
 * is written so text over MAX_OUTPUT_CHARS is never built. `<`, `>`, `&`,
 * U+2028 and U+2029 are escaped: the same value, safe in a script element.
 */
function writeJson(value: JsonValue): string {
  const parts: string[] = [];
  let length = 0;
  const push = (text: string): void => {
    length += text.length;
    capped(length, "jsonLdText");
    parts.push(text);
  };
  const walk = (v: JsonValue): void => {
    if (typeof v === "string") {
      push(scriptSafe(JSON.stringify(v)));
    } else if (Array.isArray(v)) {
      push("[");
      (v as readonly JsonValue[]).forEach((item, i) => {
        if (i > 0) push(",");
        walk(item);
      });
      push("]");
    } else if (typeof v === "object" && v !== null) {
      const obj = v as Readonly<Record<string, JsonValue>>;
      push("{");
      Object.keys(obj).forEach((key, i) => {
        const inner = obj[key];
        if (inner === undefined) return;
        if (i > 0) push(",");
        push(scriptSafe(JSON.stringify(key)));
        push(":");
        walk(inner);
      });
      push("}");
    } else {
      // Only text, lists and objects are ever built here.
      fail([], "unreadable", "The JSON-LD could not be written.");
    }
  };
  walk(value);
  return parts.join("");
}

function scriptSafe(json: string): string {
  return json.replace(
    /[<>&\u2028\u2029]/g,
    (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

function oaiDc(
  dublinCore: DublinCoreValues,
  translations: readonly PublicTranslation[] = [],
): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<oai_dc:dc xmlns:oai_dc="${OAI_DC_NAMESPACE}" xmlns:dc="${DC_ELEMENTS_NAMESPACE}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="${OAI_DC_NAMESPACE} ${OAI_DC_SCHEMA}">`,
  ];
  let length = lines[0]?.length ?? 0;
  length += lines[1]?.length ?? 0;
  for (const [term, values] of Object.entries(dublinCore) as [
    DublinCoreTerm,
    readonly string[],
  ][]) {
    const element = OAI_DC_ELEMENT.get(term);
    if (element === undefined) continue;
    const write = (value: string, language?: string): void => {
      const lang = language === undefined ? "" : ` xml:lang="${language}"`;
      const line = `  <dc:${element}${lang}>${xmlText(value)}</dc:${element}>`;
      length += line.length + 1;
      capped(length, "oaiDcXml");
      lines.push(line);
    };
    values.forEach((value, i) => {
      // The same value in each language it is held in, marked with it (S-468).
      const others = translations.filter((t) => "term" in t && t.term === term && t.index === i);
      // One standing in for an empty original is written once, as the translation it is.
      if (!others.some((t) => t.text === value)) write(value);
      for (const t of others) write(t.text, t.language);
    });
  }
  lines.push("</oai_dc:dc>", "");
  return lines.join("\n");
}

const XML_ESCAPES: ReadonlyMap<string, string> = new Map([
  ["&", "&amp;"],
  ["<", "&lt;"],
  [">", "&gt;"],
  ['"', "&quot;"],
  ["'", "&apos;"],
  ["\r", "&#13;"],
]);

/** Text escaped for XML content. Callers have refused characters XML can't hold. */
function xmlText(text: string): string {
  return text.replace(/[&<>"'\r]/g, (ch) => XML_ESCAPES.get(ch) ?? "");
}
