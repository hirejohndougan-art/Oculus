/**
 * The public item page's parts (S-204, D-269; amends T-080b's layout): who,
 * when, where and what first, technical details in a tab.
 *
 * - **First, beside a large image:** the item's type as a small label, its
 *   title, then four facts in a 2 × 2 block (creator, given by, date, place;
 *   each left out when empty, leaving no gap), the description in larger
 *   type, "Topics" (its public subjects, each a search link), and the
 *   actions (Download, Share).
 * - **Two tabs** that are real links (`?tab=details`), so they work with
 *   scripts off and keep their place when shared. Both panels are in the
 *   page (the other one `hidden`), and /site/search.js switches between them
 *   without a reload, keeping the address in step (John, 2026-12-07):
 *   "About this <type>" (open
 *   by default: the other public fields and "Do you know more?") and
 *   "Technical details" (format, subjects, identifier, collection and the
 *   finding aid, rights, credit line, the files, a citation with Copy, and
 *   the IIIF, JSON-LD and EAD links).
 * - **Beside the tabs:** where it is from and "See the original".
 *
 * Every value comes from the record's public Dublin Core (`view.dublinCore`,
 * already the public output with the site's field toggles applied, T-082):
 * nothing staff-only can reach it (D-133). "Given by" is the public
 * `provenance` value only: a donor is named only when the organization has
 * published that field (D-269).
 */
import { html, type SafeHtml } from "./pages.js";
import { FONT_PATH, fontFileName } from "./public-fonts.js";
import { assetVersion } from "./static-cache.js";
import { dateWords, pt, typeWords } from "./public-words.js";

/** The item page's two tabs. */
export type ItemTab = "about" | "details";

/** The tab an address asks for: `?tab=details`, else About. */
export function itemTabOf(value: unknown): ItemTab {
  return value === "details" ? "details" : "about";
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

/**
 * The noun for "About this <noun>" (S-204): a DCMI type's plain name
 * (a still image is a photograph), or a short type the site wrote in
 * words ("letter", "map"), else "item".
 */
export function itemNoun(dc: Values): string {
  const type = valuesOf(dc, "type")[0];
  if (type === undefined) return "item";
  if (type.startsWith(DCMI_TYPE)) return TYPE_NOUNS.get(type.slice(DCMI_TYPE.length)) ?? "item";
  const words = type.trim().toLowerCase();
  return /^[\p{L}][\p{L} -]{0,29}$/u.test(words) && words.split(" ").length <= 3 ? words : "item";
}

/** The small label above the title: the item's type in words. */
export function itemKind(dc: Values): string | undefined {
  const type = valuesOf(dc, "type")[0];
  return type === undefined ? undefined : typeWords(type);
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

function dateHtml(value: string): SafeHtml {
  const words = dateWords(value);
  return /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(value)
    ? html`<time datetime="${value}">${words}</time>`
    : html`${words}`;
}

function joined(parts: readonly SafeHtml[]): SafeHtml {
  return html`${parts.map((p, i) => (i === 0 ? p : html`; ${p}`))}`;
}

/** The four facts (S-204 part 1): only those the public output holds. */
export function itemFacts(dc: Values, language?: string): SafeHtml | "" {
  const facts: SafeHtml[] = [];
  const creators = valuesOf(dc, "creator").slice(0, 6);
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
        <dd>${dateHtml(date)}</dd>
      </div>`,
    );
  }
  const places = valuesOf(dc, "spatial", "coverage").slice(0, 4);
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

/**
 * The description in larger type. Its "Topics" (the public subjects; "Shows" until John renamed it, 2026-12-09) is the
 * last part of the side panel, after "Where" (John, 2026-12-09, S-430).
 */
export function itemStory(dc: Values): SafeHtml {
  const description = valuesOf(dc, "description", "abstract");
  return html`${
    description.length === 0
      ? ""
      : html`<div class="item-description">${description.map((d) => descriptionHtml(d))}</div>`
  }`;
}

/**
 * The rights statement under the actions: always shown with the item (it
 * can't be hidden, D-164), so a visitor reads it before downloading.
 */
export function itemRights(dc: Values, language?: string): SafeHtml | "" {
  const rights = valuesOf(dc, "rights", "license").slice(0, 3);
  return rights.length === 0
    ? ""
    : html`<p class="item-rights">
        <strong>${pt(language, "public.item.rights")}</strong>
        ${joined(rights.map((r) => valueHtml(r)))}
      </p>`;
}

/** Download and Share (S-204 part 1), both working with scripts off. */
export function itemActions(
  title: string,
  url: string | undefined,
  firstFile: { readonly url: string } | undefined,
  language?: string,
): SafeHtml | "" {
  const download =
    firstFile === undefined
      ? ""
      : html`<a href="${firstFile.url}" download>${pt(language, "public.item.download")}</a>`;
  const share =
    url === undefined
      ? ""
      : html`<details class="item-share">
          <summary>${pt(language, "public.item.share")}</summary>
          <div class="share-box">
            <label for="share-link">${pt(language, "public.item.share_link")}</label>
            <input id="share-link" type="text" readonly value="${url}" />
            <p>
              <a
                href="mailto:?subject=${encodeURIComponent(title)}&amp;body=${encodeURIComponent(url)}"
                >${pt(language, "public.item.send_email")}</a
              >
            </p>
          </div>
        </details>`;
  if (download === "" && share === "") return "";
  return html`<div class="item-actions">${download} ${share}</div>`;
}

/** The tab links (S-204 part 2): real links, the open one marked. */
/**
 * The two tabs' labels (S-213, D-305): the site's own where it renamed them
 * (`{type}` in "about" stands for the item's type in words), else the
 * defaults. Plain text: drawn escaped by the caller.
 */
export function itemTabLabels(
  noun: string,
  labels: { readonly about?: string; readonly details?: string } = {},
): { readonly about: string; readonly details: string } {
  return {
    about: (labels.about ?? "About this {type}").replaceAll("{type}", noun),
    details: labels.details ?? "Technical details",
  };
}

export function itemTabs(
  recordId: string,
  tab: ItemTab,
  noun: string,
  labels: { readonly about?: string; readonly details?: string } = {},
): SafeHtml {
  const { about, details } = itemTabLabels(noun, labels);
  const link = (t: ItemTab, label: string, href: string) =>
    t === tab
      ? html`<li>
          <a href="${href}" data-tab="${t}" aria-controls="item-panel-${t}" aria-current="page"
            >${label}</a
          >
        </li>`
      : html`<li>
          <a href="${href}" data-tab="${t}" aria-controls="item-panel-${t}">${label}</a>
        </li>`;
  return html`<nav class="item-tabs" aria-label="About this item">
    <ul class="tabs">
      ${link("about", about, `/records/${recordId}#item-tab`)}
      ${link("details", details, `/records/${recordId}?tab=details#item-tab`)}
    </ul>
  </nav>`;
}

/** Terms the About tab lists: what the first block and Technical details don't. */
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
  "subject",
  "identifier",
  "isPartOf",
  "rights",
  "accessRights",
  "license",
  "rightsHolder",
  "provenance",
] as const;

const DETAIL_LABELS: Readonly<Record<string, string>> = Object.freeze({
  alternative: "Other titles",
  contributor: "Contributors",
  publisher: "Publisher",
  temporal: "Time period",
  language: "Language",
  relation: "Related",
  source: "Source",
  hasPart: "Has part",
  isFormatOf: "Format of",
  hasFormat: "Has format",
  replaces: "Replaces",
  isReplacedBy: "Replaced by",
  bibliographicCitation: "Published in",
  type: "Type",
  creator: "Creators",
  date: "Dates",
  created: "Date created",
  spatial: "Places",
  coverage: "Coverage",
  format: "Format",
  extent: "Extent",
  medium: "Medium",
  subject: "Subjects",
  identifier: "Identifier",
  isPartOf: "Collection",
  rights: "Rights",
  accessRights: "Access",
  license: "License",
  rightsHolder: "Rights holder",
  provenance: "Credit line",
});

function valueHtml(value: string): SafeHtml {
  return /^https?:\/\/[^\s"<>]+$/i.test(value)
    ? html`<a href="${value}">${value}</a>`
    : html`${value}`;
}

/** One value in a tab: dates and DCMI types in words (S-187), links as links. */
function termHtml(term: string, value: string): SafeHtml {
  if (term === "date" || term === "created" || term === "temporal") return dateHtml(value);
  if (term === "type") return html`${typeWords(value)}`;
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
): SafeHtml | "" {
  const rows = terms.flatMap((term) => {
    const values = indexedValuesOf(dc, term);
    return values.length === 0
      ? []
      : [
          html`<dt>${DETAIL_LABELS[term] ?? term}</dt>
            ${values.map(({ value, index }) => {
              const label = relations?.get(relationKey(term, index));
              return label === undefined
                ? html`<dd>${termHtml(term, value)}</dd>`
                : html`<dd><span class="relation">${label}:</span> ${termHtml(term, value)}</dd>`;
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

/**
 * Where and Topics (its public places and subjects, each a search link):
 * in the About tab (John, 2026-12-09 14:05 CT, S-431), not the side panel,
 * so they don't take room on the page itself.
 */
export function whereAndTopics(dc: Values, language?: string): SafeHtml | "" {
  const places = valuesOf(dc, "spatial", "coverage").slice(0, 4);
  const parts: SafeHtml[] = [];
  if (places.length > 0) {
    parts.push(
      html`<section aria-labelledby="item-where">
        <h3 id="item-where">${pt(language, "public.item.where")}</h3>
        <ul class="page-links">
          ${places.map(
            (p) => html`<li>${searchLink(p, `/search?place=${encodeURIComponent(p)}`)}</li>`,
          )}
        </ul>
      </section>`,
    );
  }
  const subjects = readableSubjects(dc).slice(0, 20);
  if (subjects.length > 0) {
    parts.push(
      html`<section aria-labelledby="item-shows">
        <h3 id="item-shows">${pt(language, "public.item.topics")}</h3>
        <ul class="page-links">
          ${subjects.map(
            (s) => html`<li>${searchLink(s, `/search?subject=${encodeURIComponent(s)}`)}</li>`,
          )}
        </ul>
      </section>`,
    );
  }
  return parts.length === 0 ? "" : html`<div class="where-topics">${parts}</div>`;
}

/** What the About tab holds: the other public fields, and "Do you know more?". */
export function aboutPanel(
  dc: Values,
  noun: string,
  contact: string | undefined,
  language?: string,
  relations?: ItemRelations,
): SafeHtml {
  const fields = fieldList(dc, ABOUT_TERMS, [], relations);
  const placesAndTopics = whereAndTopics(dc, language);
  return html`${fields === "" ? "" : fields} ${placesAndTopics}
  ${
    contact === undefined
      ? fields === "" && placesAndTopics === ""
        ? html`<p class="muted">${pt(language, "public.item.nothing_more", { noun })}</p>`
        : ""
      : html`<p class="know-more">
          ${pt(language, "public.item.know_more", { noun })}
          <a href="${contact}">${pt(language, "public.item.tell_us")}</a>.
        </p>`
  }`;
}

/** One file as Technical details lists it. */
export interface DetailFile {
  readonly url: string;
  readonly kind: string;
  readonly size: string;
}

/** A ready-made citation (S-204): title, date, identifier, the site, the address. */
export function citationText(dc: Values, siteName: string, url: string | undefined): string {
  const title = valuesOf(dc, "title")[0] ?? "Untitled";
  const date = valuesOf(dc, "date", "created")[0];
  const identifier = valuesOf(dc, "identifier")[0];
  return [
    `${title.replace(/[.\s]+$/, "")}.`,
    date === undefined ? undefined : `${dateWords(date)}.`,
    identifier === undefined ? undefined : `${identifier}.`,
    `${siteName.replace(/[.\s]+$/, "")}.`,
    url,
  ]
    .filter((x) => x !== undefined)
    .join(" ");
}

/** What Technical details holds (S-204 part 2). */
export function detailsPanel(input: {
  readonly dc: Values;
  readonly recordId: string;
  readonly siteName: string;
  readonly url?: string;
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
  /** Shown to a signed-in visitor's groups only (T-172c): the formats other systems read stay public ones. */
  readonly membersOnly?: true;
}): SafeHtml {
  const { dc, recordId, language } = input;
  const extra: SafeHtml[] = [];
  if (input.partOf !== undefined) {
    extra.push(
      html`<dt>${pt(language, "public.item.finding_aid")}</dt>
        <dd><a href="${input.partOf.url}">${input.partOf.title}</a></dd>`,
    );
  }
  const fields = fieldList(dc, DETAIL_TERMS, extra, input.relations);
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
  const citation = citationText(dc, input.siteName, input.url);
  return html`${fields} ${files}
    <h3 id="cite">${pt(language, "public.item.cite")}</h3>
    <p class="citation" id="citation-text">${citation}</p>
    <p data-copy="citation-text"></p>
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

/** Beside the tabs (S-204 part 3): where it is from, and seeing the original. */
export function itemAside(
  dc: Values,
  contact: string | undefined,
  language?: string,
): SafeHtml | "" {
  const subject = readableSubjects(dc)[0];
  const parts: SafeHtml[] = [];
  if (contact !== undefined) {
    parts.push(
      html`<section aria-labelledby="item-original">
        <h2 id="item-original">${pt(language, "public.item.see_original")}</h2>
        <p><a href="${contact}">${pt(language, "public.item.ask_visit")}</a></p>
      </section>`,
    );
  }
  if (subject !== undefined) {
    parts.push(
      html`<section aria-labelledby="item-related">
        <h2 id="item-related">${pt(language, "public.item.related")}</h2>
        <p>
          ${searchLink(pt(language, "public.item.more_about", { subject }), `/search?subject=${encodeURIComponent(subject)}`)}
        </p>
      </section>`,
    );
  }
  return parts.length === 0 ? "" : html`<aside class="item-aside panel">${parts}</aside>`;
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
export const IN_PERSON_WORDS = "Available to view in person";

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
export function inPersonHtml(recordId: string, size: "page" | "card" | "thumb"): SafeHtml {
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
      >${look}${lock}<span class="visually-hidden">${IN_PERSON_WORDS}</span></span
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
      >${lock}<span class="in-person-words">${IN_PERSON_WORDS}</span></span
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
