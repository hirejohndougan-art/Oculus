/**
 * Controlled vocabularies and terms (PLATFORM_PLAN.md §1, decision D-014).
 *
 * A controlled term is stored the way a `controlled_term` field holds it
 * (D-010): `{ label, uri?, vocabulary? }`. The label is what people read;
 * the URI, when there is one, is what identifies the term. No vocabulary
 * data is downloaded or bundled: this module knows each vocabulary's code,
 * name and URI form, and checks that a stored term is consistent with them.
 * It does not (and can't, offline) check that a URI exists or that the label
 * is the vocabulary's current one.
 *
 * Vocabularies, and what is checked about their URIs:
 * - `lcsh`, `lcnaf`, `lcgft`: Library of Congress Subject Headings, Name
 *   Authority File and Genre/Form Terms. The canonical URI is the one
 *   id.loc.gov publishes as the authority's `@id`, checked against its JSON
 *   on 2026-11-20: `http://id.loc.gov/authorities/subjects/sh85063195`,
 *   `…/names/no2008041321`, `…/genreForms/gf2011026431` (http, no trailing
 *   slash, no file ending). The last part is a normalized LC control number,
 *   checked with the syntax rules of LC's "The LCCN Namespace" (8 to 12
 *   characters, the last 8 digits, a prefix of lower case letters). The
 *   prefixes `sh` (subjects), `gf` (genre/form) and `n` with at most one more
 *   letter (names: `n`, `nb`, `no` and `nr` were seen) come from a sample of
 *   about 400 id.loc.gov URIs; LC's prefix list itself wasn't checked.
 * - `nomenclature`: Nomenclature 4.0 for Museum Cataloging. Confirmed
 *   2026-12-03 (T-009a) from the issuer: Nomenclature's documentation and
 *   update notes give a concept's URI as `https://nomenclature.info/nom/`
 *   and its number (`https://nomenclature.info/nom/1090`), and each term's
 *   page names it as its "Nomenclature URI". The canonical form is exactly
 *   that, https and no `www.`; `normalizeTermUri` also turns `http://`,
 *   `www.`, a trailing slash, a file ending (`.jsonld`, `.ttl`, `.rdf`) and
 *   a term's page (`page.nomenclature.info/parcourir-browse.app?id=1090`)
 *   into it.
 * - `gnis`: the USGS Geographic Names Information System. USGS publishes no
 *   URI form; a feature has a numeric Feature ID, and USGS's own page for it
 *   is `https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/` and
 *   the ID (the form Wikidata's GNIS Feature ID property, P590, links, and
 *   the one OpenStreetMap uses). That page is the canonical form here;
 *   `normalizeTermUri` also turns the same app's `/public/search/names/` ID,
 *   the retired `geonames.usgs.gov` `P3_FID:` links and GNIS-LD's
 *   `gnis-ld.org/lod/gnis/feature/` ID into it. A Feature ID is 1 to 8
 *   digits.
 *
 * `findLcTermsWithoutUri` (term-uri-report.ts) lists LC terms stored with no
 * URI, for Data Cleaning.
 * - `local`: the organization's own terms. They have no URI yet.
 *
 * Rules (D-014): a term with no vocabulary is a local term and can't have a
 * URI. A URI is optional for the other vocabularies, because an LCSH heading
 * built with subdivisions often has no authority record of its own. When a
 * URI is given, it must pass what is checked for its vocabulary (above). For
 * the LC vocabularies that means the exact canonical form: variants (https,
 * `www.`, `.html` or `.json` on the end, a trailing slash, an upper case
 * prefix, a query or fragment) are refused with `not_canonical`, and only
 * `normalizeTermUri` turns them into the canonical URI, listing every change.
 * Nomenclature and GNIS URIs are held to their canonical forms the same way
 * (T-009a, 2026-12-03): another form is refused with `not_canonical`, naming
 * the canonical URI. `termUriKey` still compares any URIs loosely.
 *
 * `controlledTermChecker` plugs these rules into `checkRecordAgainstTemplate`
 * as `checkers.controlled_term`. Lookups use Maps, so text such as
 * "constructor" can't find a built-in. Nothing here throws.
 */
import { isPlainObject, type Issue, type Validated } from "./issues.js";
import {
  IssueList,
  readPlainData,
  shown,
  textProblem,
  type JsonValue,
  type ReadLimits,
} from "./plain-data.js";
import {
  MAX_SHORT_TEXT_LENGTH,
  MAX_URL_LENGTH,
  webUrlProblem,
  type FieldProblem,
  type FieldValueChecker,
} from "./templates.js";

export const VOCABULARY_CODES = [
  "lcsh",
  "lcnaf",
  "lcgft",
  "nomenclature",
  "gnis",
  "local",
] as const;

export type VocabularyCode = (typeof VOCABULARY_CODES)[number];

/**
 * What can be checked about a vocabulary's URIs:
 * - `lc_authority`: the exact id.loc.gov authority form, including the
 *   control number.
 * - `nomenclature_concept`: `https://nomenclature.info/nom/` and the term's
 *   number (T-009a).
 * - `gnis_feature`: USGS's page for the feature, by its Feature ID (T-009a).
 * - `none`: the vocabulary's terms have no URI.
 */
export type UriCheck = "lc_authority" | "nomenclature_concept" | "gnis_feature" | "none";

export interface Vocabulary {
  readonly code: VocabularyCode;
  /** The vocabulary's name. */
  readonly label: string;
  /** A short name for lists and badges. */
  readonly shortLabel: string;
  readonly issuer: string;
  readonly uriCheck: UriCheck;
  /** How a URI is written, for help text; `{LCCN}` stands for the control number. */
  readonly uriForm?: string;
}

/** A term as a `controlled_term` field stores it. */
export interface ControlledTerm {
  readonly label: string;
  readonly uri?: string;
  /** Missing means a local term. */
  readonly vocabulary?: string;
}

const LC_BASE = "http://id.loc.gov/authorities/";
const NOMENCLATURE_BASE = "https://nomenclature.info/nom/";
const LC_HOSTS: ReadonlySet<string> = new Set(["id.loc.gov", "www.id.loc.gov"]);
const NOMENCLATURE_HOSTS: ReadonlySet<string> = new Set([
  "nomenclature.info",
  "www.nomenclature.info",
  "page.nomenclature.info",
]);

/** The host name in lower case, without trailing dots ("ID.loc.gov." → "id.loc.gov"), or "". */
function looseHost(uri: string): string {
  try {
    return trimEnd(new URL(uri).hostname, ".");
  } catch {
    return "";
  }
}
const GNIS_BASE = "https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/";

/** The vocabularies Oculus knows, in the order lists show them. */
export const VOCABULARIES: readonly Vocabulary[] = Object.freeze(
  [
    {
      code: "lcsh",
      label: "Library of Congress Subject Headings",
      shortLabel: "LCSH",
      issuer: "Library of Congress",
      uriCheck: "lc_authority",
      uriForm: `${LC_BASE}subjects/{LCCN}`,
    },
    {
      code: "lcnaf",
      label: "Library of Congress Name Authority File",
      shortLabel: "LCNAF",
      issuer: "Library of Congress",
      uriCheck: "lc_authority",
      uriForm: `${LC_BASE}names/{LCCN}`,
    },
    {
      code: "lcgft",
      label: "Library of Congress Genre/Form Terms",
      shortLabel: "LCGFT",
      issuer: "Library of Congress",
      uriCheck: "lc_authority",
      uriForm: `${LC_BASE}genreForms/{LCCN}`,
    },
    {
      code: "nomenclature",
      label: "Nomenclature 4.0 for Museum Cataloging",
      shortLabel: "Nomenclature",
      issuer: "Canadian Heritage Information Network and AASLH",
      uriCheck: "nomenclature_concept",
      uriForm: `${NOMENCLATURE_BASE}{number}`,
    },
    {
      code: "gnis",
      label: "Geographic Names Information System",
      shortLabel: "GNIS",
      issuer: "U.S. Geological Survey",
      uriCheck: "gnis_feature",
      uriForm: `${GNIS_BASE}{Feature ID}`,
    },
    {
      code: "local",
      label: "Local terms",
      shortLabel: "Local",
      issuer: "this organization",
      uriCheck: "none",
    },
  ].map((v) => Object.freeze(v as Vocabulary)),
);

const BY_CODE: ReadonlyMap<string, Vocabulary> = new Map(VOCABULARIES.map((v) => [v.code, v]));

/** The id.loc.gov path segment for each LC vocabulary, and the reverse. */
const LC_SCHEMES: ReadonlyMap<string, VocabularyCode> = new Map<string, VocabularyCode>([
  ["subjects", "lcsh"],
  ["names", "lcnaf"],
  ["genreForms", "lcgft"],
]);
const LC_PATH: ReadonlyMap<VocabularyCode, string> = new Map(
  [...LC_SCHEMES].map(([path, code]) => [code, path]),
);
/** The control number prefixes each LC vocabulary uses (see the header). */
const LC_PREFIX: ReadonlyMap<VocabularyCode, RegExp> = new Map<VocabularyCode, RegExp>([
  ["lcsh", /^sh$/],
  ["lcnaf", /^n[a-z]?$/],
  ["lcgft", /^gf$/],
]);

/** The vocabulary with this code, or undefined. */
export function vocabulary(code: unknown): Vocabulary | undefined {
  return typeof code === "string" ? BY_CODE.get(code) : undefined;
}

/** True for a term with no vocabulary, or the `local` one. */
export function isLocalTerm(term: { readonly vocabulary?: string | undefined }): boolean {
  return term.vocabulary === undefined || term.vocabulary === "local";
}

// ---------------------------------------------------------------------------

const TERM_KEYS: ReadonlySet<string> = new Set(["label", "uri", "vocabulary"]);
const LINE_BREAKS = /[\t\n\r\u2028\u2029]/;

// A function, not a constant: templates.ts and this module import each
// other, so nothing from templates.ts may be read while modules load.
function termReadLimits(): ReadLimits {
  return {
    maxDepth: 2,
    maxValues: 10,
    maxStringLength: MAX_URL_LENGTH,
    maxKeyLength: 64,
    maxTotalChars: 5000,
  };
}

/**
 * Check one controlled term: its shape (as the template check does), then
 * the vocabulary rules in the header. Returns a frozen copy. Never throws.
 */
export function validateControlledTerm(input: unknown): Validated<ControlledTerm> {
  const issues = new IssueList();
  let term: ControlledTerm | undefined;
  try {
    const data = readPlainData(input, [], termReadLimits(), issues);
    if (data !== undefined) term = checkTermValue(data, [], issues);
  } catch {
    issues.add([], "unreadable", "This term could not be read as plain data.");
  }
  if (term === undefined || issues.count > 0) {
    return { ok: false, issues: Object.freeze([...issues.items]) };
  }
  return { ok: true, value: term };
}

/**
 * `checkers.controlled_term` for `checkRecordAgainstTemplate`: the vocabulary
 * rules for one value, as problems relative to the value. Which vocabularies
 * a field allows is the template's own check (`vocabularies`).
 */
export const controlledTermChecker: FieldValueChecker = (value) => {
  const result = validateControlledTerm(value);
  if (result.ok) return Object.freeze([]);
  return Object.freeze(
    result.issues.map((i): FieldProblem =>
      Object.freeze({ code: i.code, message: i.message, path: i.path }),
    ),
  );
};

/** Check an already-copied plain value as a term; adds problems to `issues`. */
function checkTermValue(
  value: JsonValue,
  path: readonly (string | number)[],
  issues: IssueList,
): ControlledTerm | undefined {
  if (!isPlainObject(value)) {
    issues.add(path, "not_an_object", "A term must be { label, uri, vocabulary }.");
    return undefined;
  }
  const before = issues.count;
  for (const key of Object.keys(value)) {
    if (!TERM_KEYS.has(key)) {
      issues.add([...path, key], "unknown_property", `${shown(key)} is not a property of a term.`);
    }
  }
  const label = own(value, "label");
  const uri = own(value, "uri");
  const code = own(value, "vocabulary");

  const labelProblem = lineProblem(label);
  if (labelProblem !== undefined) {
    issues.add([...path, "label"], "invalid_text", `The term ${labelProblem}.`);
  }
  let uriText: string | undefined;
  if (uri !== undefined) {
    const problem = typeof uri === "string" ? urlProblem(uri) : "must be text";
    if (problem === undefined) uriText = uri as string;
    else issues.add([...path, "uri"], "invalid_url", `The web address ${problem}.`);
  }
  let vocab: Vocabulary | undefined;
  if (code !== undefined) {
    vocab = vocabulary(code);
    if (vocab === undefined) {
      issues.add(
        [...path, "vocabulary"],
        "unknown_vocabulary",
        `${shown(code)} is not a vocabulary Oculus knows (${VOCABULARY_CODES.join(", ")}).`,
      );
    }
  }
  if (issues.count > before) return undefined;
  if (uriText !== undefined) checkUri(uriText, vocab, [...path, "uri"], issues);
  if (issues.count > before) return undefined;

  const out: { label: string; uri?: string; vocabulary?: string } = { label: label as string };
  if (uriText !== undefined) out.uri = uriText;
  if (vocab !== undefined) out.vocabulary = vocab.code;
  return Object.freeze(out);
}

function checkUri(
  uri: string,
  vocab: Vocabulary | undefined,
  path: readonly (string | number)[],
  issues: IssueList,
): void {
  const lc = parseLcUri(uri);
  const lcVocab = lc.ok ? vocabulary(lc.vocabulary) : undefined;
  if (vocab === undefined) {
    issues.add(
      path,
      "vocabulary_missing",
      lcVocab === undefined
        ? "A term with a URI needs its vocabulary. A term with no vocabulary is a local term, and local terms have no URI."
        : `This looks like a ${lcVocab.shortLabel} URI: set the vocabulary to ${shown(lcVocab.code)}.`,
    );
    return;
  }
  if (lcVocab !== undefined && lcVocab.code !== vocab.code) {
    issues.add(
      path,
      "wrong_vocabulary",
      `This is a ${lcVocab.shortLabel} URI, but the term says it is from ${vocab.shortLabel}.`,
    );
    return;
  }
  switch (vocab.uriCheck) {
    case "none":
      issues.add(path, "local_uri", "Local terms have no URI. Leave it out.");
      return;
    case "lc_authority":
      if (!lc.ok) {
        issues.add(
          path,
          lc.code,
          `This is not a ${vocab.shortLabel} URI (${vocab.uriForm ?? ""}). ${lc.message}`,
        );
      } else if (lc.uri !== uri) {
        issues.add(path, "not_canonical", `${shown(uri)} should be stored as ${lc.uri}.`);
      }
      return;
    case "nomenclature_concept":
    case "gnis_feature": {
      // Compared by host name (any port, case or trailing dot), so an LC or
      // Nomenclature address written another way is named for what it is.
      const host = looseHost(uri);
      if (LC_HOSTS.has(host) || (vocab.code === "gnis" && NOMENCLATURE_HOSTS.has(host))) {
        issues.add(
          path,
          "wrong_vocabulary",
          `${shown(uri)} is from another vocabulary, not ${vocab.shortLabel}.`,
        );
        return;
      }
      const parsed = parseOtherUri(uri);
      if (!parsed.ok || parsed.vocabulary !== vocab.code) {
        issues.add(
          path,
          parsed.ok ? "wrong_vocabulary" : parsed.recognized ? parsed.code : "wrong_site",
          parsed.ok
            ? `${shown(uri)} is from ${vocabulary(parsed.vocabulary)?.shortLabel ?? ""}, not ${vocab.shortLabel}.`
            : `This is not a ${vocab.shortLabel} URI (${vocab.uriForm ?? ""}). ${parsed.message}`,
        );
      } else if (parsed.uri !== uri) {
        issues.add(path, "not_canonical", `${shown(uri)} should be stored as ${parsed.uri}.`);
      }
      return;
    }
  }
}

function own(obj: Readonly<Record<string, JsonValue>>, key: string): JsonValue | undefined {
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

/** The same rule the template check applies to a term's label. */
function lineProblem(value: JsonValue | undefined): string | undefined {
  if (typeof value !== "string" || value.length === 0) return "must be text, and not empty";
  if (value.trim().length === 0) return "is only spaces";
  if (value !== value.trim()) return "starts or ends with spaces";
  if (LINE_BREAKS.test(value)) return "must be one line, with no tabs or line breaks";
  if (value.length > MAX_SHORT_TEXT_LENGTH) {
    return `can be at most ${String(MAX_SHORT_TEXT_LENGTH)} characters`;
  }
  return undefined;
}

function urlProblem(text: string): string | undefined {
  if (text.length > MAX_URL_LENGTH) {
    return `can be at most ${String(MAX_URL_LENGTH)} characters`;
  }
  return webUrlProblem(text);
}

/**
 * A key for comparing term URIs: two URIs with the same key name the same
 * term. It ignores the scheme (http or https), the case of the host name,
 * trailing dots on the host, each scheme's default port, and trailing slashes on
 * the path. It is only for comparing; stored URIs are never changed. Text
 * that isn't a web address is its own key.
 */
export function termUriKey(uri: string): string {
  try {
    const url = new URL(uri);
    if (url.protocol !== "http:" && url.protocol !== "https:") return uri;
    // URL drops a scheme's own default port (80 for http, 443 for https), so
    // http://host:443 keeps its port and doesn't meet https://host.
    const port = url.port === "" ? "" : `:${url.port}`;
    const path = trimEnd(url.pathname, "/");
    return `//${trimEnd(url.hostname, ".")}${port}${path}${url.search}${url.hash}`;
  } catch {
    return uri;
  }
}

/** `text` without any trailing `ch` (a loop, not a regex, so it is linear). */
function trimEnd(text: string, ch: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === ch) end -= 1;
  return text.slice(0, end);
}

// ---------------------------------------------------------------------------
// Library of Congress URIs.

/** One change `normalizeTermUri` made. */
export interface TermUriChange {
  readonly code:
    | "trimmed_spaces"
    | "lowercased"
    | "changed_scheme"
    | "removed_www"
    | "removed_file_ending"
    | "removed_trailing_slash"
    | "removed_query"
    | "removed_fragment"
    | "rwo_to_authority"
    | "page_to_uri"
    | "changed_address";
  readonly message: string;
}

export interface NormalizedTermUri {
  /** The canonical URI to store. */
  readonly uri: string;
  readonly vocabulary: VocabularyCode;
  /** What was changed to get there; empty when the input was already canonical. */
  readonly changes: readonly TermUriChange[];
}

/** The longest text `normalizeTermUri` reads. Real id.loc.gov URIs are under 70. */
export const MAX_TERM_URI_TEXT_LENGTH = 500;

/**
 * Turn a pasted id.loc.gov address for an LCSH, LCNAF or LCGFT authority, a
 * Nomenclature term's address or a GNIS feature's into its canonical URI,
 * listing every change, or explain why it isn't one (see the header). Never
 * throws.
 */
export function normalizeTermUri(input: unknown): Validated<NormalizedTermUri> {
  const other = parseOtherUri(input);
  if (other.ok) {
    return {
      ok: true,
      value: Object.freeze({
        uri: other.uri,
        vocabulary: other.vocabulary,
        changes: Object.freeze(other.changes.map((c) => Object.freeze(c))),
      }),
    };
  }
  if (other.recognized) {
    return { ok: false, issues: Object.freeze([lcIssue(other.code, other.message)]) };
  }
  const parsed = parseLcUri(input);
  if (!parsed.ok) {
    const message = parsed.idLocGov
      ? `This is not an LCSH, LCNAF or LCGFT authority URI: ${parsed.message}`
      : parsed.message;
    return { ok: false, issues: Object.freeze([lcIssue(parsed.code, message)]) };
  }
  return {
    ok: true,
    value: Object.freeze({
      uri: parsed.uri,
      vocabulary: parsed.vocabulary,
      changes: Object.freeze(parsed.changes.map((c) => Object.freeze(c))),
    }),
  };
}

function lcIssue(code: string, message: string): Issue {
  return Object.freeze({ path: Object.freeze([]), code, message });
}

type LcParsed =
  | {
      readonly ok: true;
      readonly uri: string;
      readonly vocabulary: VocabularyCode;
      readonly changes: TermUriChange[];
      readonly idLocGov: true;
    }
  | {
      readonly ok: false;
      readonly code: string;
      readonly message: string;
      readonly idLocGov: boolean;
    };

/** scheme, www., host, path, query, fragment. No nested repetition: linear time. */
const URI_SHAPE = /^(https?):\/\/(www\.)?([a-z0-9.-]+)(\/[^?#\s]*)?(\?[^#\s]*)?(#\S*)?$/i;
/** A control number with an optional file ending such as `.html` or `.madsrdf.json`. */
const ID_WITH_ENDING = /^([A-Za-z]{0,3}[0-9]+)((?:\.[a-z]{2,10}){1,2})?$/;

function parseLcUri(input: unknown): LcParsed {
  const fail = (code: string, message: string, idLocGov = true): LcParsed => ({
    ok: false,
    code,
    message,
    idLocGov,
  });
  if (typeof input !== "string") return fail("not_text", "A URI must be text.", false);
  if (input.length > MAX_TERM_URI_TEXT_LENGTH) {
    return fail(
      "too_long",
      `A URI can be at most ${String(MAX_TERM_URI_TEXT_LENGTH)} characters.`,
      false,
    );
  }
  const problem = textProblem(input);
  if (problem !== undefined) return fail("bad_characters", `This text ${problem}.`, false);
  const changes: TermUriChange[] = [];
  const text = input.trim();
  if (text !== input) {
    changes.push({ code: "trimmed_spaces", message: "Removed spaces around the URI." });
  }
  const match = URI_SHAPE.exec(text);
  const host = (match?.[3] ?? "").toLowerCase();
  if (match === null || host !== "id.loc.gov") {
    return fail("not_lc_uri", `${shown(text)} is not an id.loc.gov address.`, false);
  }
  const [, schemeText = "", www, hostText = "", path = "", query, fragment] = match;
  const scheme = schemeText.toLowerCase();
  if (scheme !== schemeText || host !== hostText || (www !== undefined && www !== "www.")) {
    changes.push({ code: "lowercased", message: "Wrote the scheme and site name in lower case." });
  }
  if (scheme !== "http") {
    changes.push({
      code: "changed_scheme",
      message: `Changed ${scheme}:// to http://, the form id.loc.gov publishes.`,
    });
  }
  if (www !== undefined) {
    changes.push({ code: "removed_www", message: "Removed www. from the site name." });
  }

  const segments = path.split("/").slice(1);
  if (segments.length === 4 && segments[3] === "") {
    segments.pop();
    changes.push({ code: "removed_trailing_slash", message: "Removed the trailing slash." });
  }
  const [area, schemeName = "", last = "", ...rest] = segments;
  let vocab: VocabularyCode | undefined;
  if (area === "authorities") {
    vocab = LC_SCHEMES.get(schemeName);
  } else if (area === "rwo" && schemeName === "agents") {
    vocab = "lcnaf";
    changes.push({
      code: "rwo_to_authority",
      message:
        "Changed the id.loc.gov address for the person or organization itself (/rwo/agents/) to its name authority (/authorities/names/).",
    });
  }
  if (vocab === undefined || rest.length > 0 || last === "") {
    return fail(
      "unknown_lc_path",
      "id.loc.gov authority URIs look like http://id.loc.gov/authorities/subjects/sh85063195.",
    );
  }
  const idMatch = ID_WITH_ENDING.exec(last);
  if (idMatch === null) {
    return fail("invalid_lccn", `${shown(last)} is not a Library of Congress control number.`);
  }
  const [, idText = "", ending] = idMatch;
  const id = idText.toLowerCase();
  if (id !== idText) {
    changes.push({
      code: "lowercased",
      message: "Wrote the control number's letters in lower case.",
    });
  }
  const lccn = lccnProblem(id);
  if (lccn !== undefined) {
    return fail("invalid_lccn", `${shown(idText)} is not a valid control number: it ${lccn}.`);
  }
  const prefix = /^[a-z]*/.exec(id)?.[0] ?? "";
  const want = LC_PREFIX.get(vocab);
  const name = vocabulary(vocab)?.shortLabel ?? vocab;
  if (!(want?.test(prefix) ?? false)) {
    return fail(
      "wrong_prefix",
      prefix === ""
        ? `${name} control numbers start with letters.`
        : `${name} control numbers don't start with ${shown(prefix)}.`,
    );
  }
  if (ending !== undefined) {
    changes.push({
      code: "removed_file_ending",
      message: `Removed ${shown(ending)} (a file format of the page) from the end.`,
    });
  }
  if (query !== undefined) {
    changes.push({ code: "removed_query", message: `Removed ${shown(query)} from the end.` });
  }
  if (fragment !== undefined) {
    changes.push({ code: "removed_fragment", message: `Removed ${shown(fragment)} from the end.` });
  }
  const uri = `${LC_BASE}${LC_PATH.get(vocab) ?? ""}/${id}`;
  return { ok: true, uri, vocabulary: vocab, changes, idLocGov: true };
}

/**
 * Why `id` isn't a normalized LC control number, or undefined if it is. The
 * syntax from LC's "The LCCN Namespace": 8 to 12 characters, the last 8 are
 * digits; 9 characters start with a letter; 10 start with two letters or two
 * digits; 11 start with a letter then two letters or two digits; 12 start
 * with two letters then only digits. Prefix letters are lower case.
 */
function lccnProblem(id: string): string | undefined {
  if (id.length < 8 || id.length > 12) return "must be 8 to 12 characters";
  if (!/^[a-z]*[0-9]+$/.test(id) || !/[0-9]{8}$/.test(id)) {
    return "must end in 8 digits, after at most 3 lower case letters";
  }
  const letters = /^[a-z]*/.exec(id)?.[0].length ?? 0;
  const ok =
    (id.length === 8 && letters === 0) ||
    (id.length === 9 && letters === 1) ||
    (id.length === 10 && (letters === 0 || letters === 2)) ||
    (id.length === 11 && (letters === 1 || letters === 3)) ||
    (id.length === 12 && letters === 2);
  return ok ? undefined : "has the wrong number of letters for its length";
}

// ---------------------------------------------------------------------------
// Nomenclature and GNIS URIs (T-009a).

type OtherParsed =
  | {
      readonly ok: true;
      readonly uri: string;
      readonly vocabulary: VocabularyCode;
      readonly changes: TermUriChange[];
    }
  | {
      readonly ok: false;
      readonly code: string;
      readonly message: string;
      /** The address is on one of these vocabularies' sites. */
      readonly recognized: boolean;
    };

const NOMENCLATURE_ID = /^[1-9][0-9]{0,6}$/;
const GNIS_ID = /^[1-9][0-9]{0,7}$/;
/** The retired GNIS query's feature parameter: `gnispq:3:::NO::P3_FID:<id>`. */
const GNIS_OLD_QUERY = /^gnispq:3:::no::p3_fid:([0-9]+)$/i;
const NOMENCLATURE_ENDING = /^([0-9]+)(\.(?:jsonld|ttl|rdf|html?))?$/i;

function parseOtherUri(input: unknown): OtherParsed {
  const fail = (code: string, message: string, recognized = true): OtherParsed => ({
    ok: false,
    code,
    message,
    recognized,
  });
  if (typeof input !== "string" || input.length > MAX_TERM_URI_TEXT_LENGTH) {
    return fail("not_text", "A URI must be text.", false);
  }
  if (textProblem(input) !== undefined) return fail("bad_characters", "Bad characters.", false);
  const changes: TermUriChange[] = [];
  const text = input.trim();
  if (text !== input) {
    changes.push({ code: "trimmed_spaces", message: "Removed spaces around the URI." });
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return fail("not_a_web_address", `${shown(text)} is not a web address.`, false);
  }
  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username !== "" ||
    url.password !== "" ||
    url.port !== ""
  ) {
    return fail("not_a_web_address", `${shown(text)} is not a plain web address.`, false);
  }
  const host = trimEnd(url.hostname, ".");
  const segments = url.pathname.split("/").slice(1);
  if (segments.length > 1 && segments[segments.length - 1] === "") {
    segments.pop();
    changes.push({ code: "removed_trailing_slash", message: "Removed the trailing slash." });
  }
  const dropExtras = (keepQuery: boolean): void => {
    if (url.search !== "" && !keepQuery) {
      changes.push({
        code: "removed_query",
        message: `Removed ${shown(url.search)} from the end.`,
      });
    }
    if (url.hash !== "") {
      changes.push({
        code: "removed_fragment",
        message: `Removed ${shown(url.hash)} from the end.`,
      });
    }
  };

  if (NOMENCLATURE_HOSTS.has(host)) {
    const scheme = (): void => {
      if (url.protocol !== "https:") {
        changes.push({
          code: "changed_scheme",
          message: "Changed http:// to https://, the form Nomenclature publishes.",
        });
      }
    };
    let id: string | undefined;
    if (segments[0] === "nom" && segments.length === 2 && host !== "page.nomenclature.info") {
      const m = NOMENCLATURE_ENDING.exec(segments[1] ?? "");
      if (m === null) {
        return fail("not_a_term", `${shown(text)} is not a Nomenclature term's address.`);
      }
      id = m[1];
      scheme();
      if (host === "www.nomenclature.info") {
        changes.push({ code: "removed_www", message: "Removed www. from the site name." });
      }
      if (m[2] !== undefined) {
        changes.push({
          code: "removed_file_ending",
          message: `Removed ${shown(m[2])} (a file format of the page) from the end.`,
        });
      }
      dropExtras(false);
    } else if (segments.length === 1 && segments[0] === "parcourir-browse.app") {
      const param = url.searchParams.get("id");
      if (param === null) {
        return fail("not_a_term", `${shown(text)} is Nomenclature's browser, not one term's page.`);
      }
      id = param;
      changes.push({
        code: "page_to_uri",
        message: "Changed the term's page to its Nomenclature URI.",
      });
      if (url.hash !== "") {
        changes.push({
          code: "removed_fragment",
          message: `Removed ${shown(url.hash)} from the end.`,
        });
      }
    } else {
      return fail("not_a_term", `${shown(text)} is not a Nomenclature term's address.`);
    }
    if (id === undefined || !NOMENCLATURE_ID.test(id)) {
      return fail("not_a_term", `${shown(id ?? "")} is not a Nomenclature term number.`);
    }
    return { ok: true, uri: `${NOMENCLATURE_BASE}${id}`, vocabulary: "nomenclature", changes };
  }

  let gnisId: string | undefined;
  let changedAddress = false;
  if (host === "edits.nationalmap.gov") {
    const [apps, app, pub, kind, ...rest] = segments;
    const last = rest.join("/");
    if (apps === "apps" && app === "gaz-domestic" && pub === "public") {
      if (kind === "summary" && rest.length === 1) gnisId = last;
      else if (kind === "search" && rest[0] === "names" && rest.length === 2) {
        gnisId = rest[1];
        changedAddress = true;
      }
    }
    if (gnisId === undefined) {
      return fail(
        "not_a_feature",
        `${shown(text)} is not the page of one GNIS feature (${GNIS_BASE}{Feature ID}).`,
      );
    }
    dropExtras(false);
  } else if (host === "geonames.usgs.gov") {
    const m = GNIS_OLD_QUERY.exec(url.searchParams.get("p") ?? "");
    if (m === null) {
      return fail("not_a_feature", `${shown(text)} is not an old GNIS feature link.`);
    }
    gnisId = m[1];
    changedAddress = true;
  } else if (host === "gnis-ld.org") {
    if (
      segments.length === 4 &&
      segments[0] === "lod" &&
      segments[1] === "gnis" &&
      segments[2] === "feature"
    ) {
      gnisId = segments[3];
      changedAddress = true;
      dropExtras(false);
    } else {
      return fail("not_a_feature", `${shown(text)} is not a GNIS-LD feature address.`);
    }
  } else {
    return fail("unknown_site", `${shown(text)} is not a Nomenclature or GNIS address.`, false);
  }
  if (gnisId === undefined || !GNIS_ID.test(gnisId)) {
    return fail(
      "not_a_feature",
      `${shown(gnisId ?? "")} is not a GNIS Feature ID (1 to 8 digits).`,
    );
  }
  if (changedAddress) {
    changes.push({
      code: "changed_address",
      message: "Changed the address to USGS's page for the feature, by its Feature ID.",
    });
  } else if (url.protocol !== "https:") {
    changes.push({ code: "changed_scheme", message: "Changed http:// to https://." });
  }
  return { ok: true, uri: `${GNIS_BASE}${gnisId}`, vocabulary: "gnis", changes };
}
