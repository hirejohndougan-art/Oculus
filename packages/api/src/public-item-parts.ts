/**
 * The public item page's parts (S-204, D-269; T-204j): what it is beside its
 * picture, everything longer folded under it.
 *
 * - **First, beside a large image:** the item's type as a small label, its
 *   title, its description (a long one's rest folded), what a visitor may
 *   press (Cite this, Tell us more), then four facts (creator, given by,
 *   date, place; each left out when empty, leaving no gap). The rights and
 *   the files to download are in their folds, as John asked (S-430).
 * - **Folds** (`<details>`, so they work with scripts off), all shut but the
 *   one the address asks for (`?tab=rights`, as when they were tabs, S-625:
 *   an old link still opens its part). With /site/search.js the address
 *   follows the fold last opened, so what is shared opens the same:
 *   - "About this <type>": the other public fields, where it is, and "Do you
 *     know more?";
 *   - "Subjects": every public subject, each a search link;
 *   - "Rights": the statement, license, rights holder and credit line;
 *   - "Citations": APA and MLA, each with Copy (below);
 *   - "Technical details": "See the original", format, identifier,
 *     collection and finding aid, the files, and the IIIF, JSON-LD and EAD
 *     links.
 *   One with nothing in it is left out.
 *
 * Every value comes from the record's public Dublin Core (`view.dublinCore`,
 * already the public output with the site's field toggles applied, T-082):
 * nothing staff-only can reach it (D-133). "Given by" is the public
 * `provenance` value only: a donor is named only when the organization has
 * published that field (D-269).
 */
import { rightsTerm } from "@oculus/core";
import { typesShown } from "@oculus/db";
import { html, type SafeHtml } from "./pages.js";
import { FONT_PATH, fontFileName } from "./public-fonts.js";
import { assetVersion } from "./static-cache.js";
import { dateWords, pt, typeWords } from "./public-words.js";

/** The item page's folds, in the order they are drawn (tabs until T-204j, and `?tab=` still). */
export const ITEM_TABS = ["about", "subjects", "rights", "citations", "details", "seen"] as const;
export type ItemTab = (typeof ITEM_TABS)[number];

/** The fold an address asks for (`?tab=rights`); none for anything else. */
export function itemTabOf(value: unknown): ItemTab | undefined {
  return ITEM_TABS.find((t) => t === value);
}

type Values = Readonly<Record<string, readonly string[] | undefined>>;

function valuesOf(dc: Values, ...terms: string[]): string[] {
  return terms.flatMap((t) => {
    const values: unknown = Object.hasOwn(dc, t) ? dc[t] : undefined;
    return Array.isArray(values)
      ? values.filter((v): v is string => typeof v === "string" && v.trim() !== "")
      : [];
  });
}

/** An item's first places, one linked and written alike shown once (T-210). */
function placesOf(dc: Values): string[] {
  return [...new Set(valuesOf(dc, "spatial", "coverage"))].slice(0, 4);
}

const DCMI_TYPE = "http://purl.org/dc/dcmitype/";

/** What the "About this …" tab calls an item of a DCMI type. */
const TYPE_NOUNS: ReadonlyMap<string, string> = new Map([
  ["StillImage", "photograph"],
  ["Image", "image"],
  ["Text", "document"],
  ["Sound", "recording"],
  ["MovingImage", "film"],
  ["PhysicalObject", "object"],
  ["Collection", "collection"],
  ["Dataset", "dataset"],
  ["Event", "event"],
]);

/** Words that end as a plural does and aren't, or are the same for one. */
const NOT_PLURAL = /(?:ss|us|is|series|species|news|canvas|atlas|glasses|scissors)$/;

/** An English type's name for one of them: "newspaper clippings" is "newspaper clipping". */
function oneOf(words: string): string {
  if (/\btheses$/.test(words)) return `${words.slice(0, -2)}is`;
  if (!words.endsWith("s") || NOT_PLURAL.test(words)) return words;
  if (/[^aeiou]ies$/.test(words) && !/\b(?:movies|pies|ties|neckties)$/.test(words)) {
    return `${words.slice(0, -3)}y`;
  }
  return /(?:ss|sh|ch|x|zz)es$/.test(words) ? words.slice(0, -2) : words.slice(0, -1);
}

/**
 * The noun for "About this <noun>" (S-204): a DCMI type's plain name
 * (a still image is a photograph), or a short type the site wrote in
 * words ("letter", "map"), else "item". One catalogued in the plural, as
 * vocabularies write them ("Newspaper clippings"), is one here (S-3600).
 */
export function itemNoun(
  dc: Values,
  language?: string,
  /** The language the catalog's own words are in, the page's unless said. */
  written = language,
): string {
  const known = (noun: string) => pt(language, `public.noun.${noun}`);
  const type = typesShown(valuesOf(dc, "type"))[0];
  if (type === undefined) return known("item");
  if (type.startsWith(DCMI_TYPE))
    return known(TYPE_NOUNS.get(type.slice(DCMI_TYPE.length)) ?? "item");
  // A vocabulary's note on its term isn't part of its name: "Maps (documents)".
  const typed = type
    .trim()
    .toLowerCase()
    .replace(/\s*\([^()]*\)$/, "");
  const words = /^en(?:-|$)/i.test(written ?? "en") ? oneOf(typed) : typed;
  return /^[\p{L}][\p{L} -]{0,29}$/u.test(words) && words.split(" ").length <= 3
    ? words
    : known("item");
}

/** The small label above the title: the item's type in words. */
export function itemKind(dc: Values, language?: string): string | undefined {
  const type = typesShown(valuesOf(dc, "type"))[0];
  return type === undefined ? undefined : typeWords(type, language);
}

const GIVEN = /^(?:gift of|given by|donated by|donor:)\s+/i;

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

/**
 * A search link for a value (S-203's addresses), only for a value a search
 * can take (at most 200 characters, no control character); else plain text.
 */
function searchLink(value: string, href: string): SafeHtml {
  return value.length <= 200 && !CONTROL.test(value)
    ? html`<a href="${href}">${value}</a>`
    : html`${value}`;
}

function dateHtml(value: string, language?: string): SafeHtml {
  const words = dateWords(value, language);
  return /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(value)
    ? html`<time datetime="${value}">${words}</time>`
    : html`${words}`;
}

function joined(parts: readonly SafeHtml[]): SafeHtml {
  return html`${parts.map((p, i) => (i === 0 ? p : html`; ${p}`))}`;
}

/** The first facts (S-204 part 1, T-204j): only those the public output holds. */
export function itemFacts(dc: Values, language?: string): SafeHtml | "" {
  const facts: SafeHtml[] = [];
  // One linked and written alike shows once, as a place does (T-210, S-1584).
  const creators = [...new Set(valuesOf(dc, "creator"))].slice(0, 6);
  if (creators.length > 0) {
    facts.push(
      html`<div>
        <dt>${pt(language, "public.item.creator")}</dt>
        <dd>
          ${joined(
            creators.map((c) =>
              /^https?:\/\/[^\s"<>]+$/i.test(c)
                ? html`<a href="${c}">${c}</a>`
                : searchLink(c, `/search?q=${encodeURIComponent(c)}&in=creator`),
            ),
          )}
        </dd>
      </div>`,
    );
  }
  const given = valuesOf(dc, "provenance")[0];
  if (given !== undefined) {
    facts.push(
      html`<div>
        <dt>${pt(language, "public.item.given_by")}</dt>
        <dd>${given.replace(GIVEN, "")}</dd>
      </div>`,
    );
  }
  const date = valuesOf(dc, "date", "created")[0];
  if (date !== undefined) {
    facts.push(
      html`<div>
        <dt>${pt(language, "public.item.date")}</dt>
        <dd>${dateHtml(date, language)}</dd>
      </div>`,
    );
  }
  const places = placesOf(dc);
  if (places.length > 0) {
    facts.push(
      html`<div>
        <dt>${pt(language, "public.item.place")}</dt>
        <dd>
          ${joined(places.map((p) => searchLink(p, `/search?place=${encodeURIComponent(p)}`)))}
        </dd>
      </div>`,
    );
  }
  return facts.length === 0 ? "" : html`<dl class="item-facts">${facts}</dl>`;
}

/**
 * One description as the item page shows it (S-428): paragraphs at blank
 * lines, a line break at each other newline, and a run of paragraphs that
 * each start "Label: " (a group description's "Dates:", "Extent:", "Cite
 * as:"…) as a list of facts.
 */
const FACT_LINE = /^([A-Z][A-Za-z]{1,15}(?: [a-z]{1,10})?):[ \t]+([\s\S]+)$/;

function descriptionHtml(text: string): SafeHtml {
  const paragraphs = text
    .split(/\n[ \t]*\n/)
    .map((p) => p.trim())
    .filter((p) => p !== "");
  const out: SafeHtml[] = [];
  let facts: SafeHtml[] = [];
  const lines = (p: string): SafeHtml =>
    html`${p.split("\n").map((line, i) => (i === 0 ? html`${line}` : html`<br />${line}`))}`;
  const flush = (): void => {
    if (facts.length > 0) out.push(html`<dl class="item-facts description-facts">${facts}</dl>`);
    facts = [];
  };
  for (const p of paragraphs) {
    const fact = FACT_LINE.exec(p);
    if (fact?.[1] !== undefined && fact[2] !== undefined) {
      facts.push(
        html`<div>
          <dt>${fact[1]}</dt>
          <dd>${lines(fact[2])}</dd>
        </div>`,
      );
    } else {
      flush();
      out.push(html`<p>${lines(p)}</p>`);
    }
  }
  flush();
  return html`${out}`;
}

/** A description longer than this has its rest folded, once the rest is worth a press. */
const STORY_SHOWN = 600;
const STORY_REST = 200;

/** Where a long text is cut: after a paragraph, else after a sentence, else after a word. */
export function storyCut(text: string): number | undefined {
  if (text.length <= STORY_SHOWN + STORY_REST) return undefined;
  const start = text.slice(0, STORY_SHOWN);
  const ends = (pattern: RegExp) => [...start.matchAll(pattern)].at(-1);
  const end = [/\n[ \t]*\n/g, /[.!?]["”’)]?\s+/g, /\s+/g]
    .map((pattern) => ends(pattern))
    .find((m) => m !== undefined && m.index + m[0].length >= STORY_SHOWN / 3);
  return end === undefined ? undefined : end.index + end[0].length;
}

/** The description in larger type, under the picture (S-2101); a long one's rest under "Read more". */
export function itemStory(dc: Values, language?: string): SafeHtml | "" {
  // Text brought from other systems can end its lines as Windows does (S-1584).
  const description = valuesOf(dc, "description", "abstract").map((d) => d.replace(/\r\n?/g, "\n"));
  const first = description[0];
  if (first === undefined) return "";
  const cut = storyCut(first);
  const rest = [...(cut === undefined ? [] : [first.slice(cut)]), ...description.slice(1)];
  const folded = cut !== undefined || rest.join("").length > STORY_REST;
  const more = html`${rest.map((d) => descriptionHtml(d))}`;
  return html`<div class="item-story">
    <div class="item-description">
      ${descriptionHtml(cut === undefined ? first : first.slice(0, cut))} ${folded ? "" : more}
      ${
        folded
          ? html`<details class="item-more">
              <summary>${pt(language, "public.item.read_more")}</summary>
              ${more}
            </details>`
          : ""
      }
    </div>
  </div>`;
}

/**
 * Download, beside the picture (John, S-1020, instead of S-430): the file
 * itself when there is one, else the numbered list in Technical details.
 * Only ever the files that list has, which are the public ones.
 */
export function itemDownload(
  recordId: string,
  files: readonly { readonly url: string }[],
  language?: string,
  /** The page has its Technical details (a site can leave them off, T-205f). */
  details = true,
): SafeHtml | "" {
  const [only] = files;
  if (only === undefined || (files.length > 1 && !details)) return "";
  const words = pt(language, "public.item.download");
  return html`<div class="item-actions">
    ${
      files.length === 1
        ? html`<a class="item-download" href="${only.url}" download>${words}</a>`
        : html`<a
            class="item-download"
            href="/records/${recordId}?tab=details#item-panel-details"
            data-fold="details"
            >${words}</a
          >`
    }
  </div>`;
}

/**
 * What else a visitor may press beside the picture (T-204j): each a link,
 * working with scripts off.
 */
export function itemActions(
  recordId: string,
  /** The site takes messages about its items (T-196a). */
  messages: boolean,
  language?: string,
  /** The page has its citations (a site can leave them off a collection's page, T-205f). */
  cite = true,
): SafeHtml | "" {
  if (!cite && !messages) return "";
  return html`<div class="item-actions">
    ${
      cite
        ? html`<a
            href="/records/${recordId}?tab=citations#item-panel-citations"
            data-fold="citations"
            >${pt(language, "public.item.cite_this")}</a
          >`
        : ""
    }
    ${
      messages
        ? html`<a href="/site/messages/${recordId}">${pt(language, "public.item.tell_more")}</a>`
        : ""
    }
  </div>`;
}

/** A statement longer than this is left to the Rights fold. */
const RIGHTS_BESIDE = 200;

/**
 * The rights beside the picture (S-1020): the statement and license, a
 * standard one by its name and linked. The Rights fold keeps everything.
 */
export function itemRights(dc: Values, language?: string): SafeHtml | "" {
  const shown = (["rights", "license"] as const)
    .flatMap((term) => valuesOf(dc, term).map((value) => ({ term, value })))
    .filter(({ value }) => value.length <= RIGHTS_BESIDE)
    .slice(0, 3);
  if (shown.length === 0) return "";
  return html`<dl class="item-facts item-rights">
    <div>
      <dt>${pt(language, "public.item.tab_rights")}</dt>
      ${shown.map(({ term, value }) => html`<dd>${termHtml(term, value, language)}</dd>`)}
    </div>
  </dl>`;
}

/**
 * The folds' labels: About and Technical details as the site renamed them
 * (S-213, D-305; `{type}` in "about" stands for the item's type in words),
 * else the defaults; the others in the page's language. Plain text: drawn
 * escaped by the caller.
 */
export function itemTabLabels(
  noun: string,
  labels: { readonly about?: string; readonly details?: string } = {},
  language?: string,
): Readonly<Record<ItemTab, string>> {
  return {
    about: (labels.about ?? pt(language, "public.item.tab_about", { type: "{type}" })).replaceAll(
      "{type}",
      noun,
    ),
    subjects: pt(language, "public.item.tab_subjects"),
    rights: pt(language, "public.item.tab_rights"),
    citations: pt(language, "public.item.tab_citations"),
    details: labels.details ?? pt(language, "public.item.tab_details"),
    seen: pt(language, "public.item.seen_in"),
  };
}

/** One fold with something in it. */
export interface ItemPanel {
  readonly tab: ItemTab;
  readonly body: SafeHtml;
}

/**
 * One of the longer parts, open when the address asks for it. All of a
 * page's have one name, so opening one shuts the others: tabs, where the
 * browser can draw them as such (S-2101, the stylesheet).
 */
export function itemFold(
  asked: ItemTab | undefined,
  { tab, body }: ItemPanel,
  labels: Readonly<Record<ItemTab, string>>,
): SafeHtml {
  return html`<details
    class="item-fold"
    name="item-parts"
    id="item-panel-${tab}"
    data-panel="${tab}"
    ${tab === asked ? "open" : ""}
  >
    <summary><h2 id="item-heading-${tab}">${labels[tab]}</h2></summary>
    <div class="item-fold-body">${body}</div>
  </details>`;
}

/** Which part is open: the one the address asks for, when the page has it, else the first (S-2101). */
export function openPanel(
  asked: ItemTab | undefined,
  panels: readonly ItemPanel[],
): ItemTab | undefined {
  return (panels.find((p) => p.tab === asked) ?? panels[0])?.tab;
}

/**
 * The longer parts, as tabs (John, 2026-12-26, S-2101; folds from T-204j):
 * each a `<details>`, only the one the address asks for open, else the first. `item-tab` stays the group's own address, which
 * links made while they were tabs go to.
 */
export function itemFolds(
  asked: ItemTab | undefined,
  panels: readonly ItemPanel[],
  labels: Readonly<Record<ItemTab, string>>,
): SafeHtml {
  return html`<div class="item-folds" id="item-tab">
    ${panels.map((panel) => itemFold(openPanel(asked, panels), panel, labels))}
  </div>`;
}

/** Terms About lists: what the first block and the other folds don't. */
const ABOUT_TERMS = [
  "alternative",
  "contributor",
  "publisher",
  "temporal",
  "language",
  "relation",
  "source",
  "hasPart",
  "isFormatOf",
  "hasFormat",
  "replaces",
  "isReplacedBy",
  "bibliographicCitation",
] as const;

/** Terms Technical details lists, in order (S-204 part 2). */
const DETAIL_TERMS = [
  // Every value of what the first block shows only the first few of (S-204's review).
  "type",
  "creator",
  "date",
  "created",
  "spatial",
  "coverage",
  "format",
  "extent",
  "medium",
  "identifier",
  "isPartOf",
] as const;

/** Terms the Rights fold lists, in order (S-625). */
const RIGHTS_TERMS = ["rights", "license", "accessRights", "rightsHolder", "provenance"] as const;

/** The terms there are words for (`public.field.*`). */
const LABELLED: ReadonlySet<string> = new Set([
  "alternative",
  "contributor",
  "publisher",
  "temporal",
  "language",
  "relation",
  "source",
  "hasPart",
  "isFormatOf",
  "hasFormat",
  "replaces",
  "isReplacedBy",
  "bibliographicCitation",
  "type",
  "creator",
  "date",
  "created",
  "spatial",
  "coverage",
  "format",
  "extent",
  "medium",
  "subject",
  "identifier",
  "isPartOf",
  "rights",
  "accessRights",
  "license",
  "rightsHolder",
  "provenance",
]);

/** A Dublin Core term as a visitor reads it, or the term itself. */
function termLabel(term: string, language?: string, place = false): string {
  // What a place is part of is where it is, never a collection (T-210a).
  if (place && term === "isPartOf") return pt(language, "public.field.located_in");
  return LABELLED.has(term)
    ? pt(language, `public.field.${term.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase()}`)
    : term;
}

function valueHtml(value: string): SafeHtml {
  return /^https?:\/\/[^\s"<>]+$/i.test(value)
    ? html`<a href="${value}">${value}</a>`
    : html`${value}`;
}

/** One value in a fold: dates and DCMI types in words (S-187), links as links. */
function termHtml(term: string, value: string, language?: string): SafeHtml {
  if (term === "date" || term === "created" || term === "temporal") {
    return dateHtml(value, language);
  }
  if (term === "type") return html`${typeWords(value, language)}`;
  // A standard statement or license by its name, linked to its own page.
  const known = term === "rights" || term === "license" ? rightsTerm(value) : undefined;
  if (known !== undefined) return html`<a href="${known.uri}">${known.label}</a>`;
  return valueHtml(value);
}

/**
 * The relationship labels of an item's public record links (T-155b3b,
 * D-524), by term and the value's place in that term's Dublin Core list
 * (`relationKey`): "photographed by" before "Invented photographer".
 */
export type ItemRelations = ReadonlyMap<string, string>;

/** The key of a value's relationship label in `ItemRelations`. */
export function relationKey(term: string, index: number): string {
  return `${term}#${String(index)}`;
}

/** A term's values with their places in its list, blanks left out (as `valuesOf`). */
function indexedValuesOf(dc: Values, term: string): { value: string; index: number }[] {
  const values: unknown = Object.hasOwn(dc, term) ? dc[term] : undefined;
  if (!Array.isArray(values)) return [];
  return (values as unknown[]).flatMap((value, index) =>
    typeof value === "string" && value.trim() !== "" ? [{ value, index }] : [],
  );
}

function fieldList(
  dc: Values,
  terms: readonly string[],
  extra: SafeHtml[] = [],
  relations?: ItemRelations,
  language?: string,
  place = false,
): SafeHtml | "" {
  const rows = terms.flatMap((term) => {
    // The same words twice (a place written and linked) show once, unless a
    // relationship says what the second is (T-210).
    const held = indexedValuesOf(dc, term);
    // The catalogued types, without the general one (S-3600).
    const shown = term === "type" ? typesShown(held.map((v) => v.value)) : undefined;
    const all = shown === undefined ? held : held.filter((v) => shown.includes(v.value));
    const values = all.filter(
      ({ value, index }, n) =>
        relations?.has(relationKey(term, index)) === true ||
        all.findIndex((v) => v.value === value) === n,
    );
    return values.length === 0
      ? []
      : [
          html`<dt>${termLabel(term, language, place)}</dt>
            ${values.map(({ value, index }) => {
              const label = relations?.get(relationKey(term, index));
              return label === undefined
                ? html`<dd>${termHtml(term, value, language)}</dd>`
                : html`<dd>
                    <span class="relation">${label}:</span> ${termHtml(term, value, language)}
                  </dd>`;
            })}`,
        ];
  });
  if (rows.length === 0 && extra.length === 0) return "";
  return html`<dl class="fields">${rows} ${extra}</dl>`;
}

/**
 * An item's subjects as words people read: its headings' web addresses
 * (Library of Congress links, http://id.loc.gov/...) are for other systems,
 * kept in the item's data (For other systems), not listed as Topics
 * (John, 2026-12-09 17:09, S-432).
 */
export function readableSubjects(dc: Values): string[] {
  // A heading's label and a local subject with the same words show once
  // (D-413: headings now come out as their labels).
  const seen = new Set<string>();
  return valuesOf(dc, "subject").filter((s) => {
    const words = s.trim();
    if (/^https?:\/\//i.test(words)) return false;
    const key = words.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Where it is or shows (its public places, each a search link), in About (S-431). */
export function wherePlaces(dc: Values, language?: string): SafeHtml | "" {
  const places = placesOf(dc);
  if (places.length === 0) return "";
  return html`<section class="where-topics" aria-labelledby="item-where">
    <h3 id="item-where">${pt(language, "public.item.where")}</h3>
    <ul class="page-links">
      ${places.map(
        (p) => html`<li>${searchLink(p, `/search?place=${encodeURIComponent(p)}`)}</li>`,
      )}
    </ul>
  </section>`;
}

/**
 * The Subjects fold (S-625): every public subject once, each a search link, a
 * linked one with its relationship before it; nothing when there are none.
 */
export function subjectsPanel(dc: Values, relations?: ItemRelations): SafeHtml | "" {
  const subjects = readableSubjects(dc);
  if (subjects.length === 0) return "";
  const indexed = indexedValuesOf(dc, "subject");
  return html`<ul class="page-links item-subjects">
    ${subjects.map((s) => {
      const index = indexed.find((x) => x.value === s)?.index ?? -1;
      const label = relations?.get(relationKey("subject", index));
      const link = searchLink(s, `/search?subject=${encodeURIComponent(s)}`);
      return label === undefined
        ? html`<li>${link}</li>`
        : html`<li><span class="relation">${label}:</span> ${link}</li>`;
    })}
  </ul>`;
}

/**
 * The Rights fold (S-625): the statement, license, terms of access, holder and
 * credit line, as published; nothing when there are none. The statement
 * itself can't be hidden by a site (D-164), so an item that has one has this fold.
 */
export function rightsPanel(
  dc: Values,
  relations?: ItemRelations,
  language?: string,
): SafeHtml | "" {
  return fieldList(dc, RIGHTS_TERMS, [], relations, language);
}

/**
 * What About holds: the other public fields, where, and "Do you know more?";
 * nothing when there is none of them (the description is beside the picture).
 */
export function aboutPanel(
  dc: Values,
  noun: string,
  contact: string | undefined,
  language?: string,
  relations?: ItemRelations,
): SafeHtml | "" {
  const fields = fieldList(dc, ABOUT_TERMS, [], relations, language);
  const places = wherePlaces(dc, language);
  if (fields === "" && places === "" && contact === undefined) return "";
  return html`${fields} ${places}
  ${
    contact === undefined
      ? ""
      : html`<p class="know-more">
          ${pt(language, "public.item.know_more", { noun })}
          <a href="${contact}">${pt(language, "public.item.tell_us")}</a>.
        </p>`
  }`;
}

/**
 * Citations for students and researchers (S-625): an item cited in APA (7th
 * edition) and MLA (9th edition), from its public Dublin Core only (D-133),
 * with the site's name, the item's permanent address and the day it was read.
 *
 * What the styles want and what a catalogue holds differ, so:
 * - A name is turned round or cut to initials only when it is written as a
 *   person's heading ("Smith, John A., 1900-1950"); any other name (a
 *   society, a studio, "John Smith") is kept as it is written, never guessed.
 * - A date in words the styles have no form for is kept in the page's words.
 * - The words of a citation ("Retrieved", "Accessed", month names) are the
 *   styles' own English, whatever the page's language.
 *
 * Drawn as one line of HTML with no added spaces, so what is copied is what
 * is read; italics are `<i>`, kept on paste into a word processor.
 */

/** What a citation is made from: public values only. */
export interface CitationSource {
  readonly title: string;
  readonly creators: readonly string[];
  readonly date?: string;
  readonly identifier?: string;
  /** The item's type in one word ("photograph"), left out when it has none. */
  readonly noun?: string;
  readonly siteName: string;
  readonly url?: string;
  /** The day it was read, `YYYY-MM-DD`. */
  readonly accessed: string;
}

const CITED_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** MLA shortens every month but May, June and July in an access date. */
const MLA_MONTHS = [
  "Jan.",
  "Feb.",
  "Mar.",
  "Apr.",
  "May",
  "June",
  "July",
  "Aug.",
  "Sept.",
  "Oct.",
  "Nov.",
  "Dec.",
] as const;

interface CitedPerson {
  readonly surname: string;
  readonly given: string;
  readonly suffix?: string;
}

/** Life dates at the end of a heading: ", 1900-1950", ", b. 1900", ", active 1912". */
const LIFE_DATES =
  /,\s*(?:(?:b|d|fl|ca?|born|died|active|approximately)\.?\s*)*\d{3,4}\??(?:\s*[-–]\s*(?:(?:ca|approximately)\.?\s*)?(?:\d{3,4}\??)?)?\.?$/iu;
const SUFFIX = /^(?:Jr|Sr|II|III|IV)\.?$/u;
/** After a comma, these belong to a company or a place, not to a person. */
const NOT_GIVEN = /^(?:Inc|Ltd|Co|Corp|LLC|LLP|Company|Texas|TX)\b/iu;
const GIVEN_NAMES =
  /^\p{Lu}[\p{L}.'’-]*(?:\s+(?:\p{Lu}[\p{L}.'’-]*|(?:de|del|la|van|von|du|da)))*$/u;

/** A name written as a person's heading, taken apart; else undefined. */
export function personOf(name: string): CitedPerson | undefined {
  const parts = name
    .trim()
    .replace(LIFE_DATES, "")
    .split(",")
    .map((p) => p.trim());
  const [surname, given, suffix] = parts;
  if (surname === undefined || given === undefined || parts.length > 3) return undefined;
  if (!/^[\p{L}][\p{L}.'’ -]*$/u.test(surname) || surname.split(/\s+/).length > 3) return undefined;
  if (!GIVEN_NAMES.test(given) || given.split(/\s+/).length > 4 || NOT_GIVEN.test(given))
    return undefined;
  if (SUFFIX.test(given) || (suffix !== undefined && !SUFFIX.test(suffix))) return undefined;
  return { surname, given, ...(suffix === undefined ? {} : { suffix }) };
}

/** "John Allen" as "J. A."; "Jean-Paul" as "J.-P.". */
function initials(given: string): string {
  // "J.A." is two names, as "J. A." is (S-1584).
  return given
    .replace(/\.(?=\p{L})/gu, ". ")
    .split(/\s+/)
    .filter((w) => /^\p{Lu}/u.test(w))
    .map((w) =>
      w
        .split("-")
        .filter((p) => p !== "")
        .map((p) => `${/^./u.exec(p)?.[0] ?? ""}.`)
        .join("-"),
    )
    .join(" ");
}

const plainName = (name: string): string => name.trim().replace(LIFE_DATES, "");

/** Names as APA lists them: up to 20, "&" before the last. */
function apaNames(creators: readonly string[]): string {
  const names = creators.slice(0, 20).map((c) => {
    const p = personOf(c);
    if (p === undefined) return plainName(c);
    return `${p.surname}, ${initials(p.given)}${p.suffix === undefined ? "" : `, ${p.suffix}`}`;
  });
  return names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")}, & ${names.at(-1) ?? ""}`;
}

/** Names as MLA lists them: one, two, or the first "et al.". */
function mlaNames(creators: readonly string[]): string {
  const as = (name: string, first: boolean): string => {
    const p = personOf(name);
    if (p === undefined) return plainName(name);
    const suffix = p.suffix === undefined ? "" : `, ${p.suffix}`;
    return first ? `${p.surname}, ${p.given}${suffix}` : `${p.given} ${p.surname}${suffix}`;
  };
  const [first, second] = creators;
  if (first === undefined) return "";
  if (creators.length > 2) return `${as(first, true)}, et al.`;
  return second === undefined ? as(first, true) : `${as(first, true)}, and ${as(second, false)}`;
}

/** A plain EDTF date's parts, an approximate or uncertain one as "about"; else undefined. */
function dateParts(
  value: string,
): { year: string; month?: number; day?: number; about: boolean } | undefined {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?([?~%])?$/.exec(value.trim());
  if (m?.[1] === undefined) return undefined;
  const month = m[2] === undefined ? undefined : Number(m[2]);
  // Seasons (21 to 24) and anything else past December are kept in words.
  if (month !== undefined && (month < 1 || month > 12)) return undefined;
  return {
    year: m[1],
    ...(month === undefined ? {} : { month }),
    ...(m[3] === undefined ? {} : { day: Number(m[3]) }),
    about: m[4] !== undefined,
  };
}

/** A year range (`1950/1955`) with an en dash; else undefined. */
function yearRange(value: string): string | undefined {
  const m = /^(\d{4})\/(\d{4})$/.exec(value.trim());
  return m === null ? undefined : `${m[1] ?? ""}–${m[2] ?? ""}`;
}

/** A date in words, a season with a capital as the styles write one: "Spring 1912" (S-1580). */
function citedWords(value: string): string {
  return dateWords(value).replace(
    /^(?:spring|summer|autumn|winter) /,
    (season) => `${season.slice(0, 1).toUpperCase()}${season.slice(1)}`,
  );
}

function apaDate(value: string | undefined): string {
  if (value === undefined) return "n.d.";
  const d = dateParts(value);
  if (d === undefined) return yearRange(value) ?? citedWords(value);
  const month = d.month === undefined ? "" : `, ${CITED_MONTHS[d.month - 1] ?? ""}`;
  const day = d.day === undefined ? "" : ` ${String(d.day)}`;
  return `${d.about ? "ca. " : ""}${d.year}${month}${day}`;
}

function mlaDate(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const d = dateParts(value);
  if (d === undefined) return yearRange(value) ?? citedWords(value);
  const month = d.month === undefined ? "" : `${CITED_MONTHS[d.month - 1] ?? ""} `;
  const day = d.day === undefined ? "" : `${String(d.day)} `;
  return `${d.about ? "circa " : ""}${day}${month}${d.year}`;
}

/** The day an item was read, as each style writes it. */
export function accessedWords(day: string, style: "apa" | "mla"): string {
  const [year = "", month = "", date = ""] = day.split("-");
  const m = Number(month) - 1;
  return style === "apa"
    ? `${CITED_MONTHS[m] ?? ""} ${String(Number(date))}, ${year}`
    : `${String(Number(date))} ${MLA_MONTHS[m] ?? ""} ${year}`;
}

/** The access date, marked so /site/search.js can set the visitor's own day. */
const accessedHtml = (day: string, style: "apa" | "mla"): SafeHtml =>
  html`<span data-accessed="${style}">${accessedWords(day, style)}</span>`;

const unstopped = (text: string): string => text.trim().replace(/[.\s]+$/, "");
/** A full stop after `text`, unless it ends with a mark that closes a sentence. */
const stop = (text: string): string => (/[.?!]$/.test(text) ? "" : ".");

/** Types whose own word says too little to stand in APA's brackets. */
const NO_BRACKET = new Set(["item", "document"]);
/** Types MLA writes in quotation marks: a text inside a larger collection. */
const MLA_QUOTED = new Set(["item", "document", "letter", "article", "postcard", "deed"]);

/**
 * APA, 7th edition: *Creator. (Date). Title (number) [Type]. Site. Retrieved
 * day, from address*. With no creator the title comes first.
 */
export function apaCitation(source: CitationSource): SafeHtml {
  const noun = source.noun ?? "item";
  const names = apaNames(source.creators);
  const title = unstopped(source.title);
  const number = source.identifier === undefined ? "" : ` (${source.identifier.trim()})`;
  const kind = NO_BRACKET.has(noun) ? "" : ` [${noun.slice(0, 1).toUpperCase()}${noun.slice(1)}]`;
  const work = html`<i>${title}</i>${number}${kind}${stop(`${title}${number}${kind}`)}`;
  const date = `(${apaDate(source.date)}).`;
  const site = unstopped(source.siteName);
  // The style's own words, in English whatever the page's language.
  const retrieved = pt("en", "public.item.apa_retrieved");
  const at = `, ${pt("en", "public.item.apa_from")} ${source.url ?? ""}`;
  const day = accessedHtml(source.accessed, "apa");
  const from = source.url === undefined ? "" : html` ${retrieved} ${day}${at}`;
  return names === ""
    ? html`${work} ${date} ${site}.${from}`
    : html`${names}${stop(names)} ${date} ${work} ${site}.${from}`;
}

/**
 * MLA, 9th edition: *Creator. Title. Date. Site, number, address. Accessed
 * day.* A text's title is in quotation marks, any other in italics.
 */
export function mlaCitation(source: CitationSource): SafeHtml {
  const names = mlaNames(source.creators);
  const title = unstopped(source.title);
  const work = MLA_QUOTED.has(source.noun ?? "item")
    ? html`“${title}${stop(title)}”`
    : html`<i>${title}</i>${stop(title)}`;
  const date = mlaDate(source.date);
  const place = [source.identifier?.trim(), source.url].filter((x) => x !== undefined);
  const by = names === "" ? "" : `${names}${stop(names)} `;
  const made = date === undefined ? "" : `${date}${stop(date)} `;
  const container = html`<i>${unstopped(source.siteName)}</i>${place.map((p) => `, ${p}`)}.`;
  const accessed = pt("en", "public.item.mla_accessed");
  const day = accessedHtml(source.accessed, "mla");
  const read = html` ${accessed} ${day}.`;
  return html`${by}${work} ${made}${container}${read}`;
}

/** What a citation of the item is made from: its public values (S-625). */
export function citationSource(
  dc: Values,
  siteName: string,
  url: string | undefined,
  accessed: string,
  /** The language the catalog is written in, for the type's word. */
  language?: string,
): CitationSource {
  const date = valuesOf(dc, "date", "created")[0];
  // An address isn't a catalogue number, nor a name.
  const words = (v: string): boolean => !/^https?:\/\//i.test(v.trim());
  const identifier = valuesOf(dc, "identifier").find(words);
  return {
    title: valuesOf(dc, "title")[0] ?? "Untitled",
    creators: valuesOf(dc, "creator").filter(words),
    noun: itemNoun(dc, undefined, language),
    siteName,
    accessed,
    ...(date === undefined ? {} : { date }),
    ...(identifier === undefined ? {} : { identifier }),
    ...(url === undefined ? {} : { url }),
  };
}

/**
 * The Citations fold (S-625): the item in APA and MLA, each with a Copy
 * button the script adds; without it the text is there to select. Made from
 * public values only. The styles' words are English on every site.
 */
export function citationsPanel(
  source: CitationSource,
  language?: string,
  /** The page of a person, group or place, which is no item (S-2910). */
  name = false,
): SafeHtml {
  const one = (id: "apa" | "mla", heading: string, text: SafeHtml): SafeHtml => {
    const words = {
      copy: pt(language, id === "apa" ? "public.item.copy_apa" : "public.item.copy_mla"),
      copied: pt(language, "public.item.copied"),
      select: pt(language, "public.item.copy_failed"),
    };
    // One line, no space added: what is copied is what is read.
    return html`<h3>${heading}</h3>
      <p class="citation" lang="en" id="citation-${id}">${text}</p>
      <p
        data-copy="citation-${id}"
        data-w-copy="${words.copy}"
        data-w-copied="${words.copied}"
        data-w-select="${words.select}"
      ></p>`;
  };
  return html`<p>${pt(language, name ? "public.names.cite_intro" : "public.item.cite_intro")}</p>
    ${one("apa", pt(language, "public.item.cite_apa"), apaCitation(source))}
    ${one("mla", pt(language, "public.item.cite_mla"), mlaCitation(source))}
    <p class="muted">
      ${pt(language, name ? "public.names.cite_check" : "public.item.cite_check")}
    </p>`;
}

/** One file as Technical details lists it. */
export interface DetailFile {
  readonly url: string;
  readonly kind: string;
  readonly size: string;
}

/** What Technical details holds (S-204 part 2). */
export function detailsPanel(input: {
  readonly dc: Values;
  readonly recordId: string;
  /** The site's contact page, for "See the original" (S-625); none, not shown. */
  readonly contact?: string | undefined;
  readonly partOf?: { readonly url: string; readonly title: string };
  readonly files: readonly DetailFile[];
  readonly manifest: boolean;
  readonly ead: boolean;
  /**
   * The words of the "Download MARC" link beside the EAD one (S-237), in the
   * page's language; left out, no link (a unit's finding aid only).
   */
  readonly marcLabel?: string;
  /**
   * The words of "Print this finding aid" (T-152d): the unit's finding aid
   * as a PDF (T-152b's route), in the page's language; left out, no link.
   */
  readonly printLabel?: string;
  readonly language?: string | undefined;
  /** Its public links' relationship labels (T-155b3b). */
  readonly relations?: ItemRelations;
  /** A place's page: what it is part of reads "Located in" (T-210a). */
  readonly place?: boolean;
  /** Shown to a signed-in visitor's groups only (T-172c): the formats other systems read stay public ones. */
  readonly membersOnly?: true;
}): SafeHtml {
  const { dc, language } = input;
  const extra: SafeHtml[] = [];
  if (input.partOf !== undefined) {
    extra.push(
      html`<dt>${pt(language, "public.item.finding_aid")}</dt>
        <dd><a href="${input.partOf.url}">${input.partOf.title}</a></dd>`,
    );
  }
  const fields = fieldList(
    dc,
    DETAIL_TERMS,
    extra,
    input.relations,
    language,
    input.place === true,
  );
  const files =
    input.files.length === 0
      ? ""
      : html`<h3>${pt(language, "public.item.digital_files")}</h3>
          <ul class="files">
            ${input.files.map(
              (f, n) =>
                html`<li>
                  <a href="${f.url}" download
                    >${pt(language, "public.item.download_file", { n: n + 1 })}</a
                  >
                  <span class="muted">(${f.kind}, ${f.size})</span>
                </li>`,
            )}
          </ul>`;
  const original =
    input.contact === undefined
      ? ""
      : html`<h3 id="item-original">${pt(language, "public.item.see_original")}</h3>
          <p><a href="${input.contact}">${pt(language, "public.item.ask_visit")}</a></p>`;
  return html`${fields} ${original} ${files}
  ${input.membersOnly === true ? "" : otherSystems(input)}`;
}

/** The record for other systems: its finding aid, manifest and export formats. */
function otherSystems(input: Parameters<typeof detailsPanel>[0]): SafeHtml {
  const { recordId, language } = input;
  return html`<h3>${pt(language, "public.item.other_systems")}</h3>
    ${
      input.ead && input.printLabel !== undefined
        ? html`<p class="print-finding-aid">
            <a download href="${`/records/${recordId}/finding-aid.pdf`}">${input.printLabel}</a>
          </p>`
        : ""
    }
    <ul class="format-links">
      ${input.manifest ? html`<li><a href="/iiif/${recordId}/manifest">${pt(language, "public.item.iiif")}</a></li>` : ""}
      <li><a href="/records/${recordId}?format=json">${pt(language, "public.item.json_ld")}</a></li>
      ${input.ead ? html`<li><a href="/records/${recordId}/ead">${pt(language, "public.item.ead")}</a></li>` : ""}
      ${
        input.ead && input.marcLabel !== undefined
          ? html`<li><a href="${`/records/${recordId}/marc`}">${input.marcLabel}</a></li>`
          : ""
      }
      <li><a href="${`/records/${recordId}/mods`}">${pt(language, "public.item.mods")}</a></li>
    </ul>`;
}

/**
 * "Available to view in person" (T-132c, D-404): what the public pages draw
 * where a published asset hidden from the public would show its picture
 * (D-391). Design A, still (John, 2026-12-04): artifact icons scattered on
 * the sign-in background behind a white card with the orange padlock, the
 * words in Roboto 700 midnight and an orange rule under them; the sign-in
 * screen's colours on every site, whatever its theme. HTML and CSS only (the
 * icons are the public sites' own `/site/artifact-icons/`), never an image
 * file; the words are text, so screen readers read them, and the pictures
 * are decoration (`alt=""`, `aria-hidden`). A fixed scatter per record,
 * from its ID, so a page looks the same on every visit. No other words,
 * reason or organization's name (John: "leave it at that").
 */

/**
 * The drawings the scatter takes from: archive things, never the padlock
 * (it is on the card) or the Oculus eye. Each is an artifact icon id
 * (checked by public-in-person.test.ts).
 */
export const IN_PERSON_ICONS: readonly string[] = Object.freeze([
  "letter",
  "postcard",
  "deed",
  "ledger",
  "diary",
  "newspaper",
  "ticket",
  "sheet-music",
  "map",
  "photograph",
  "photo-album",
  "film-strip",
  "lantern-slide",
  "cassette-tape",
  "vinyl-record",
  "book",
  "atlas",
  "typewriter",
  "pocket-watch",
  "compass",
  "fountain-pen",
  "lantern",
  "telephone",
  "quilt",
]);

/** How many icons a scatter holds (each placed by the stylesheet). */
export const IN_PERSON_SCATTER = 7;

/** `/site/in-person.css`'s text, made once from fixed values. */
export const IN_PERSON_STYLE = inPersonCss(`${FONT_PATH}${fontFileName("roboto", 700)}`).join("\n");

/** Its address, versioned (S-186a) so the web server and browsers may keep a copy. */
export const IN_PERSON_HREF = `/site/in-person.css?v=${assetVersion(IN_PERSON_STYLE)}`;

/** A record ID's fixed number (FNV-1a), for its scatter. */
function seedOf(id: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/**
 * The placeholder for `recordId`: `page` on an item's page, `card` on
 * Browse, search and home cards and the "From the collection" block,
 * `thumb` in the search results' small table cell (the padlock only, the
 * words for screen readers: they don't fit 64 × 48 pixels).
 */
export function inPersonHtml(
  recordId: string,
  size: "page" | "card" | "thumb",
  language?: string,
): SafeHtml {
  const said = pt(language, "public.in_person");
  const lock = html`<img
    class="in-person-lock"
    src="/site/artifact-icons/padlock.svg"
    alt=""
    width="64"
    height="64"
  />`;
  // Its look, a stylesheet of its own linked where it is drawn (a site's
  // stylesheet keeps only what its theme asks for); fetched once per visit.
  const look = html`<link rel="stylesheet" href="${IN_PERSON_HREF}" />`;
  if (size === "thumb") {
    return html`<span class="in-person in-person-thumb"
      >${look}${lock}<span class="visually-hidden">${said}</span></span
    >`;
  }
  const seed = seedOf(recordId);
  const start = seed % IN_PERSON_ICONS.length;
  const variant = (seed >>> 8) % 3;
  const icons = Array.from(
    { length: IN_PERSON_SCATTER },
    (_, i) => IN_PERSON_ICONS[(start + i * 5) % IN_PERSON_ICONS.length] ?? "letter",
  );
  // Whole attribute values from here, so no words sit between the tags.
  const kind = `in-person in-person-${size === "page" ? "page" : "small"} in-person-v${String(variant)}`;
  const sources = icons.map((id) => `/site/artifact-icons/${id}.svg`);
  return html`<span class="${kind}"
    ><span class="in-person-icons" aria-hidden="true"
      >${sources.map((src) => html`<img alt="" width="64" height="64" src="${src}" />`)}</span
    >${look}<span class="in-person-card"
      >${lock}<span class="in-person-words">${said}</span></span
    ></span
  >`;
}

/**
 * The placeholder's stylesheet (T-132c): fixed colours from the sign-in
 * screen (DESIGN.md), the same on every site; the words in Roboto 700 under
 * a family name of their own, so a site's own fonts are untouched (a
 * browser fetches the file only on a page that shows the words).
 */
export function inPersonCss(robotoBold: string): string[] {
  // Where each of the seven icons sits: left, top and width (% of the
  // placeholder's width) and its turn.
  const spots: readonly (readonly [number, number, number, number])[] = [
    [4, 6, 16, -12],
    [74, 4, 14, 18],
    [40, -6, 12, 8],
    [-3, 56, 15, 22],
    [80, 60, 17, -20],
    [20, 76, 12, -6],
    [58, 78, 13, 30],
  ];
  return [
    `@font-face{font-family:"Oculus In Person";font-style:normal;font-weight:700;font-display:swap;src:url("${robotoBold}") format("woff2")}`,
    ".in-person{position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden;box-sizing:border-box;width:100%;aspect-ratio:4/3;background:#f3f5f9;color:#1d3461}",
    ".in-person-icons{position:absolute;inset:0}.in-person-v1 .in-person-icons{transform:scaleX(-1)}.in-person-v2 .in-person-icons{transform:translate(3%,4%)}",
    ".in-person-icons img{position:absolute;height:auto}",
    ...spots.map(
      ([left, top, width, turn], i) =>
        `.in-person-icons img:nth-child(${String(i + 1)}){left:${String(left)}%;top:${String(top)}%;width:${String(width)}%;transform:rotate(${String(turn)}deg)}`,
    ),
    ".in-person-card{position:relative;display:flex;flex-direction:column;align-items:center;gap:0.5em;max-width:80%;box-sizing:border-box;padding:1.2em 1.5em;background:#ffffff;border:1px solid #d7dce2;border-radius:16px;box-shadow:0 6px 18px rgba(29,52,97,0.12);text-align:center}",
    ".in-person-lock{display:block;width:3.5em;height:3.5em}",
    '.in-person-words{display:inline-block;font-family:"Oculus In Person",Roboto,"Helvetica Neue",Arial,sans-serif;font-weight:700;line-height:1.25;color:#1d3461;padding-bottom:0.3em;border-bottom:0.22em solid #f28c28}',
    ".in-person-page{font-size:clamp(1rem,2.4vw,1.6rem);border-radius:8px}",
    ".in-person-small{font-size:0.85rem}.in-person-small .in-person-card{padding:0.7em 0.9em}.in-person-small .in-person-lock{width:2.2em;height:2.2em}",
    ".in-person-thumb{display:inline-flex;width:64px;height:48px;aspect-ratio:auto}.in-person-thumb .in-person-lock{width:28px;height:28px}",
  ];
}
