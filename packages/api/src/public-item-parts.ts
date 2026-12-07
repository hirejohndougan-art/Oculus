/**
 * The public item page's parts (S-204, D-269; amends T-080b's layout): who,
 * when, where and what first, technical details in a tab.
 *
 * - **First, beside a large image:** the item's type as a small label, its
 *   title, then four facts in a 2 × 2 block (creator, given by, date, place;
 *   each left out when empty, leaving no gap), the description in larger
 *   type, "Shows" (its public subjects, each a search link), and the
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
import { dateWords, typeWords } from "./public-words.js";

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
export function itemFacts(dc: Values): SafeHtml | "" {
  const facts: SafeHtml[] = [];
  const creators = valuesOf(dc, "creator").slice(0, 6);
  if (creators.length > 0) {
    facts.push(
      html`<div>
        <dt>Creator</dt>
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
        <dt>Given by</dt>
        <dd>${given.replace(GIVEN, "")}</dd>
      </div>`,
    );
  }
  const date = valuesOf(dc, "date", "created")[0];
  if (date !== undefined) {
    facts.push(
      html`<div>
        <dt>Date</dt>
        <dd>${dateHtml(date)}</dd>
      </div>`,
    );
  }
  const places = valuesOf(dc, "spatial", "coverage").slice(0, 4);
  if (places.length > 0) {
    facts.push(
      html`<div>
        <dt>Place</dt>
        <dd>
          ${joined(places.map((p) => searchLink(p, `/search?place=${encodeURIComponent(p)}`)))}
        </dd>
      </div>`,
    );
  }
  return facts.length === 0 ? "" : html`<dl class="item-facts">${facts}</dl>`;
}

/** The description in larger type, and "Shows": its public subjects as search links. */
export function itemStory(dc: Values): SafeHtml {
  const description = valuesOf(dc, "description", "abstract");
  const subjects = valuesOf(dc, "subject").slice(0, 20);
  return html`${
    description.length === 0
      ? ""
      : html`<div class="item-description">${description.map((d) => html`<p>${d}</p>`)}</div>`
  }
  ${
    subjects.length === 0
      ? ""
      : html`<p class="item-shows">
          <strong>Shows:</strong>
          ${joined(subjects.map((s) => searchLink(s, `/search?subject=${encodeURIComponent(s)}`)))}
        </p>`
  }`;
}

/**
 * The rights statement under the actions: always shown with the item (it
 * can't be hidden, D-164), so a visitor reads it before downloading.
 */
export function itemRights(dc: Values): SafeHtml | "" {
  const rights = valuesOf(dc, "rights", "license").slice(0, 3);
  return rights.length === 0
    ? ""
    : html`<p class="item-rights">
        <strong>Rights:</strong>
        ${joined(rights.map((r) => valueHtml(r)))}
      </p>`;
}

/** Download and Share (S-204 part 1), both working with scripts off. */
export function itemActions(
  title: string,
  url: string | undefined,
  firstFile: { readonly url: string } | undefined,
): SafeHtml | "" {
  const download =
    firstFile === undefined ? "" : html`<a href="${firstFile.url}" download>Download</a>`;
  const share =
    url === undefined
      ? ""
      : html`<details class="item-share">
          <summary>Share</summary>
          <div class="share-box">
            <label for="share-link">Link to this item</label>
            <input id="share-link" type="text" readonly value="${url}" />
            <p>
              <a
                href="mailto:?subject=${encodeURIComponent(title)}&amp;body=${encodeURIComponent(url)}"
                >Send by email</a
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

function fieldList(dc: Values, terms: readonly string[], extra: SafeHtml[] = []): SafeHtml | "" {
  const rows = terms.flatMap((term) => {
    const values = valuesOf(dc, term);
    return values.length === 0
      ? []
      : [
          html`<dt>${DETAIL_LABELS[term] ?? term}</dt>
            ${values.map((v) => html`<dd>${termHtml(term, v)}</dd>`)}`,
        ];
  });
  if (rows.length === 0 && extra.length === 0) return "";
  return html`<dl class="fields">${rows} ${extra}</dl>`;
}

/** What the About tab holds: the other public fields, and "Do you know more?". */
export function aboutPanel(dc: Values, noun: string, contact: string | undefined): SafeHtml {
  const fields = fieldList(dc, ABOUT_TERMS);
  return html`${fields === "" ? "" : fields}
  ${
    contact === undefined
      ? fields === ""
        ? html`<p class="muted">Nothing more has been published about this ${noun} yet.</p>`
        : ""
      : html`<p class="know-more">
          Do you know more about this ${noun}?
          <a href="${contact}">Tell us</a>.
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
}): SafeHtml {
  const { dc, recordId } = input;
  const extra: SafeHtml[] = [];
  if (input.partOf !== undefined) {
    extra.push(
      html`<dt>Finding aid</dt>
        <dd><a href="${input.partOf.url}">${input.partOf.title}</a></dd>`,
    );
  }
  const fields = fieldList(dc, DETAIL_TERMS, extra);
  const files =
    input.files.length === 0
      ? ""
      : html`<h3>Digital files</h3>
          <ul class="files">
            ${input.files.map(
              (f, n) =>
                html`<li>
                  <a href="${f.url}" download>Download file ${n + 1}</a>
                  <span class="muted">(${f.kind}, ${f.size})</span>
                </li>`,
            )}
          </ul>`;
  const citation = citationText(dc, input.siteName, input.url);
  return html`${fields} ${files}
    <h3 id="cite">Cite this item</h3>
    <p class="citation" id="citation-text">${citation}</p>
    <p data-copy="citation-text"></p>
    <h3>For other systems</h3>
    <ul class="format-links">
      ${input.manifest ? html`<li><a href="/iiif/${recordId}/manifest">IIIF manifest</a></li>` : ""}
      <li><a href="/records/${recordId}?format=json">JSON-LD and Dublin Core</a></li>
      ${input.ead ? html`<li><a href="/records/${recordId}/ead">EAD finding aid</a></li>` : ""}
    </ul>`;
}

/** Beside the tabs (S-204 part 3): where it is from, and seeing the original. */
export function itemAside(dc: Values, contact: string | undefined): SafeHtml | "" {
  const places = valuesOf(dc, "spatial", "coverage").slice(0, 4);
  const subject = valuesOf(dc, "subject")[0];
  const parts: SafeHtml[] = [];
  if (places.length > 0) {
    parts.push(
      html`<section aria-labelledby="item-where">
        <h2 id="item-where">Where</h2>
        <ul class="page-links">
          ${places.map(
            (p) => html`<li>${searchLink(p, `/search?place=${encodeURIComponent(p)}`)}</li>`,
          )}
        </ul>
      </section>`,
    );
  }
  if (contact !== undefined) {
    parts.push(
      html`<section aria-labelledby="item-original">
        <h2 id="item-original">See the original</h2>
        <p><a href="${contact}">Ask to visit, or for a copy</a></p>
      </section>`,
    );
  }
  if (subject !== undefined) {
    parts.push(
      html`<section aria-labelledby="item-related">
        <h2 id="item-related">Related items</h2>
        <p>
          ${searchLink(`More about ${subject}`, `/search?subject=${encodeURIComponent(subject)}`)}
        </p>
      </section>`,
    );
  }
  return parts.length === 0 ? "" : html`<aside class="item-aside panel">${parts}</aside>`;
}
