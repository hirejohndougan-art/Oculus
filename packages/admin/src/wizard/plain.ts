/**
 * The first-time path through a wizard (S-543, D-579): for people who have
 * never catalogued before. Each step asks its question in everyday words,
 * with the archival name second and small; a "What's this?" opens two or
 * three sentences and one worked example from a typical item of the kind of
 * site the template belongs to (S-577; local history unless another profile);
 * optional steps say a staff member can fill them in later; and details only
 * experienced archivists need (identifiers, authority addresses, description
 * rules) wait behind one optional step, off by default.
 *
 * The words are the catalog's `wizard.plain.<key>.*` messages, so no step's
 * English is in code. Which entry a template field gets is decided here from
 * its kind and its key and label, as `itemGroupOf` sorts the item wizard's
 * fields; a field none of the rules fits keeps its template wording.
 *
 * Pure: no React here.
 */
import type { FieldDefinition } from "../records/model";
import { t } from "../i18n";

/**
 * The templates only one kind of site's profile holds, other than local
 * history (T-177's profiles; core's profiles module can't be loaded in the
 * browser, so the map is here and plain.test.ts holds it to core's).
 */
export const TEMPLATE_PROFILES: Readonly<Record<string, string>> = Object.freeze({
  "fine-art-object": "fine-art",
  "anthropology-object": "anthropology-archaeology",
  "natural-history-specimen": "natural-history",
  "library-book": "small-library",
  // T-175a's word record; the catalog has no language examples yet, so its
  // steps keep the local-history ones.
  "dictionary-entry": "language-materials",
  // S-3160: no examples of their own in the catalog yet either.
  "mods-item": "small-library",
  "isadg-archival-unit": "archives-isadg",
  "rad-archival-unit": "archives-rad",
  "clothing-textile": "historic-house",
  "grave-marker": "cemeteries-family-history",
  "newspaper-title": "newspapers",
  "newspaper-issue": "newspapers",
});

/**
 * The kind of site a template belongs to (S-577): the one profile, other
 * than local history, that lists it; undefined for a template several
 * profiles share (an agent, a place) or none lists, which keeps the
 * local-history examples.
 */
export function profileOfTemplate(templateKey: string | undefined): string | undefined {
  if (templateKey === undefined || !Object.hasOwn(TEMPLATE_PROFILES, templateKey)) {
    return undefined;
  }
  return TEMPLATE_PROFILES[templateKey];
}

/** The plain-words entries the catalog has (`wizard.plain.<key>.question` and the rest). */
export const PLAIN_KEYS = [
  "item_kind",
  "item_title",
  "item_files",
  "person_kind",
  "person_name",
  "person_dates",
  "subject",
  "genre",
  "description",
  "date",
  "creator",
  "storage",
  "place",
  "rights",
  "extent",
  "material",
  "source",
  "language",
  "history",
  "occupation",
  "identifier",
  "expert_detail",
  "notes",
] as const;
export type PlainKey = (typeof PLAIN_KEYS)[number];

/** The words of a field and its label, as the rules read them. */
function wordsOf(field: FieldDefinition): string {
  return `${field.key.replace(/_/g, " ")} ${field.label}`.toLowerCase();
}

/** Which plain-words entry a template field gets, or undefined to keep its own wording. */
export function plainKeyOf(field: FieldDefinition): PlainKey | undefined {
  const w = wordsOf(field);
  if (field.kind === "identifier" || /identifier|call number|accession number/.test(w)) {
    return "identifier";
  }
  // Any other expert detail is named as one, with its archival name under it.
  if (isExpertField(field)) return "expert_detail";
  if (field.kind === "rights" || /\brights?\b|licen[sc]e/.test(w)) return "rights";
  if (/storage|shelf|\bbox\b|where it is kept/.test(w)) return "storage";
  if (/subject|topic|keyword/.test(w)) return "subject";
  if (/genre|\bformat\b|object name|object type|type of material/.test(w)) return "genre";
  if (/descri|scope|content|summary|abstract/.test(w)) return "description";
  if (/creator|author|maker|photographer|artist/.test(w)) return "creator";
  if (/histor|biograph/.test(w)) return "history";
  if (/occupation|function/.test(w)) return "occupation";
  if (/\bnotes?\b/.test(w)) {
    return /acquisition|accession|donor|provenance|custodial|credit/.test(w) ? "source" : "notes";
  }
  if (field.kind === "date" || /\bdates?\b/.test(w)) return "date";
  if (field.kind === "place" || /\bplace|spatial|coverage/.test(w)) return "place";
  if (/extent|dimension|\bsize|measure/.test(w)) return "extent";
  if (/medium|material/.test(w)) return "material";
  if (/acquisition|accession|donor|provenance|custodial|credit/.test(w)) return "source";
  if (w.includes("language")) return "language";
  return undefined;
}

/**
 * A detail only experienced archivists need: identifiers, authority
 * addresses, the level of detail and the rules a description follows,
 * processing and maintenance notes. The first-time path asks these only
 * when the person turns on "More details for experienced archivists".
 */
export function isExpertField(field: FieldDefinition): boolean {
  if (field.kind === "identifier") return true;
  // A term's address is filled in for the person (PlainTerm), so a term field
  // named for its address ("subject_uri") is an everyday question.
  if (field.kind !== "controlled_term" && /\buri\b|authority/.test(wordsOf(field))) return true;
  return /identifier|level of (detail|description)|levels? of description|description rules|rules or conventions|conventions|processing|archivist|maintenance|description control|record status|sources used/.test(
    wordsOf(field),
  );
}

/** A step's plain words, from the catalog. */
export interface PlainWords {
  /** The question in everyday words ("Topics: what is this item about?"). */
  readonly question: string;
  /** Why it is asked, in a sentence. */
  readonly why: string;
  /** "What's this?": two or three sentences. */
  readonly explain: string;
  /** One worked example from a typical item. */
  readonly example: string;
}

/**
 * The plain words for `key`, or undefined when the catalog has none. The
 * example is the kind of site's (`wizard.plain.<key>.example.<profile>`,
 * the profile's hyphens written as underscores, as catalog keys allow;
 * S-577) where the catalog has one, else the local-history one.
 */
export function plainWords(key: string | undefined, profile?: string): PlainWords | undefined {
  if (key === undefined) return undefined;
  const word = (part: string) => {
    const id = `wizard.plain.${key}.${part}`;
    const text = t(id);
    return text === id ? undefined : text;
  };
  const question = word("question");
  const why = word("why");
  const explain = word("explain");
  const example =
    (profile === undefined ? undefined : word(`example.${profile.replace(/-/g, "_")}`)) ??
    word("example");
  if (question === undefined || why === undefined || explain === undefined) return undefined;
  return { question, why, explain, example: example ?? "" };
}

/**
 * What would say the same thing twice on a first-time step: its plain
 * question the same as the archival name shown under it, or its "why" the
 * same as its "What's this?". Empty when nothing repeats.
 */
export function repeatedText(archivalName: string, words: PlainWords): string[] {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const found: string[] = [];
  if (same(words.question, archivalName)) found.push("question");
  if (same(words.why, words.explain)) found.push("why");
  if (
    words.example !== "" &&
    (same(words.example, words.explain) || same(words.example, words.why))
  )
    found.push("example");
  return found;
}

/** The key of the one step that holds the details for experienced archivists. */
export const EXPERT_STEP = "expert-details";

/**
 * The steps of the first-time path: every step but the expert ones, then,
 * when there are expert ones, the one optional step that offers them, and
 * them after it only when `showExpert`. The review step still follows.
 */
export function firstTimeSteps<S extends { readonly key: string; readonly expert?: boolean }>(
  steps: readonly S[],
  showExpert: boolean,
  gate: S,
): S[] {
  const everyday = steps.filter((s) => s.expert !== true);
  const expert = steps.filter((s) => s.expert === true);
  if (expert.length === 0) return everyday;
  return [...everyday, gate, ...(showExpert ? expert : [])];
}

/** Roles that already know archival practice: the first-time path starts off for them. */
const EXPERIENCED_ROLES: ReadonlySet<string> = new Set(["site_manager", "reviewer"]);

/**
 * Whether the first-time path starts on: the person's own choice in this
 * browser when they made one, else on for anyone whose roles on the site
 * include none of the experienced ones, and off when their roles aren't known.
 */
export function startsFirstTime(
  stored: boolean | undefined,
  roles: readonly string[] | undefined,
): boolean {
  if (stored !== undefined) return stored;
  if (roles === undefined) return false;
  return !roles.some((r) => EXPERIENCED_ROLES.has(r));
}

const CHOICE_KEY = "oculus.wizard.first-time";

/** The person's choice of the first-time path in this browser, if they made one. */
export function readFirstTimeChoice(): boolean | undefined {
  try {
    const v = globalThis.localStorage.getItem(CHOICE_KEY);
    return v === "on" ? true : v === "off" ? false : undefined;
  } catch {
    return undefined;
  }
}

/** Remembers the person's choice in this browser (a convenience: nothing breaks without it). */
export function keepFirstTimeChoice(on: boolean): void {
  try {
    globalThis.localStorage.setItem(CHOICE_KEY, on ? "on" : "off");
  } catch {
    // Storage refused (a private window): the choice lasts for this page only.
  }
}
