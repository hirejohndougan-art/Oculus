/**
 * Draws the pages Oculus makes itself in the order a site arranged them
 * (T-205e, T-205f, T-205g, D-1100). Loaded only for a site that arranged one
 * (`readyLook`); every other page is drawn as it always was.
 *
 * The caller hands over every part already drawn, from the public output
 * alone, so nothing here can add a value to a page: it only puts parts in
 * order, leaves out those the site left out, and adds the site's own
 * headings, text, links and pictures. A part with nothing public draws nothing, and is
 * never named. One the site's list doesn't have (a part an update added) is
 * drawn at the end, so nothing goes missing without someone choosing it.
 */
import type { DrawnBlock } from "./public-pages.js";
import { html, type SafeHtml } from "./pages.js";

/** One entry of an arranged page, its links already filtered as a menu's are. */
export type DrawnEntry =
  | { readonly part: string; readonly words?: string; readonly off?: true }
  | { readonly block: DrawnBlock }
  | DrawnPicture;

/**
 * A picture of the site's own media that may be shown now (S-1120): the
 * caller leaves out one that was removed, or that the scanner refused.
 */
export interface DrawnPicture {
  readonly picture: {
    readonly mediaId: string;
    readonly version: number;
    readonly width: number;
    readonly height: number;
    readonly description: string;
    readonly caption?: string;
  };
  /** The side of what comes next it is on; left out, it has a line of its own. */
  readonly beside?: "left" | "right";
}

export type Drawn = SafeHtml | string;
/** Every part of a page as drawn, by key; "" or nothing in it when there is nothing public to show. */
export type Pieces = Readonly<Record<string, Drawn>>;
type DrawBlock = (block: DrawnBlock) => Drawn;

const pictureHtml = ({ picture: p }: DrawnPicture): SafeHtml =>
  html`<figure class="page-image">
    <img
      src="/site/media/${p.mediaId}?v=${p.version}"
      alt="${p.description}"
      width="${p.width}"
      height="${p.height}"
      loading="lazy"
    />${p.caption === undefined ? "" : html`<figcaption>${p.caption}</figcaption>`}
  </figure>`;

interface Placed {
  /** The part's key; undefined for something the site added. */
  readonly part?: string;
  readonly body: Drawn;
  /** A picture to put beside what comes next. */
  readonly beside?: "left" | "right";
}

const nothing = (drawn: Drawn): boolean => String(drawn).trim() === "";

/** The entries that show something, in order, then any part the list doesn't have. */
function placed(entries: readonly DrawnEntry[], pieces: Pieces, draw: DrawBlock): Placed[] {
  const listed = new Set(entries.flatMap((e) => ("part" in e ? [e.part] : [])));
  const all: Placed[] = [
    ...entries.flatMap((e): Placed[] => {
      if ("block" in e) return [{ body: draw(e.block) }];
      if ("picture" in e) {
        const { beside } = e;
        return [{ body: pictureHtml(e), ...(beside === undefined ? {} : { beside }) }];
      }
      const body = Object.hasOwn(pieces, e.part) ? pieces[e.part] : undefined;
      return e.off === true || body === undefined ? [] : [{ part: e.part, body }];
    }),
    ...Object.entries(pieces)
      .filter(([part]) => !listed.has(part))
      .map(([part, body]): Placed => ({ part, body })),
  ];
  return besideNext(all.filter((p) => !nothing(p.body)));
}

/**
 * Each picture on a side of what comes next, drawn together with it and in
 * its place, so the page's groups stay as they are. With another such picture
 * next, or nothing, it has a line of its own. On a phone the picture is above.
 */
function besideNext(list: readonly Placed[]): Placed[] {
  const out: Placed[] = [];
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    const next = list[i + 1];
    if (item === undefined) continue;
    if (item.beside === undefined || next === undefined || next.beside !== undefined) {
      out.push(item);
      continue;
    }
    out.push({
      ...next,
      body: html`<div class="page-beside on-${item.beside}">
        ${item.body}
        <div>${next.body}</div>
      </div>`,
    });
    i += 1;
  }
  return out;
}

/** What a page with a picture added needs of the stylesheet; only a site with one has it. */
export const PART_PICTURE_CSS =
  ".page-beside{display:flex;flex-wrap:wrap;gap:1.25rem;align-items:flex-start;margin:1.25rem 0}" +
  ".page-beside.on-right{flex-direction:row-reverse;justify-content:flex-end}" +
  ".page-beside>.page-image{flex:0 1 18rem;margin:0;min-width:0;max-width:100%}" +
  ".page-beside>div{flex:1 1 20rem;min-width:0}" +
  ".page-beside>div>:first-child{margin-top:0}" +
  ".page-beside>.page-image img{display:block}" +
  "@media (max-width:40em){.page-beside{display:block}.page-beside>.page-image{margin:0 0 1rem}}";

/**
 * Splits a page into runs: parts of the same group next to each other are
 * drawn together. What the site added between two of a group stays with it;
 * after the last of them it stands on its own.
 */
function runs(
  list: readonly Placed[],
  groupOf: (part: string) => string | undefined,
): { readonly group: string | undefined; readonly items: readonly Placed[] }[] {
  const out: { group: string | undefined; items: Placed[] }[] = [];
  let waiting: Placed[] = [];
  const alone = (items: readonly Placed[]) => {
    for (const item of items) out.push({ group: undefined, items: [item] });
  };
  for (const item of list) {
    if (item.part === undefined) {
      waiting.push(item);
      continue;
    }
    const group = groupOf(item.part);
    const last = out.at(-1);
    if (group !== undefined && last?.group === group) last.items.push(...waiting, item);
    else {
      alone(waiting);
      out.push({ group, items: [item] });
    }
    waiting = [];
  }
  alone(waiting);
  return out;
}

const bodies = (items: readonly Placed[]): SafeHtml =>
  html`${items.map((i) => (i.part === undefined ? added(i.body) : i.body))}`;
const added = (body: Drawn): SafeHtml => html`<div class="page-added">${body}</div>`;

/** What sits beside a record's picture. */
const HEAD_PARTS: ReadonlySet<string> = new Set([
  "picture",
  "title",
  "part_of",
  "description",
  "download",
  "actions",
  "facts",
  "rights_beside",
  "book_place",
  "photo_tags",
  "save",
]);
const FOLD_PARTS: ReadonlySet<string> = new Set([
  "about",
  "subjects",
  "rights",
  "citations",
  "details",
  "seen",
]);

/** The picture with what follows it beside it, or what comes before it when nothing follows. */
function besidePicture(items: readonly Placed[]): SafeHtml {
  const head = (list: readonly Placed[]) => html`<div class="item-head">${bodies(list)}</div>`;
  const at = items.findIndex((i) => i.part === "picture");
  const picture = items[at]?.body;
  if (picture === undefined) return html`<div class="item-top">${head(items)}</div>`;
  const before = items.slice(0, at);
  const after = items.slice(at + 1);
  if (after.length > 0) {
    return html`${before.length === 0 ? "" : html`<div class="item-top">${head(before)}</div>`}
      <div class="item-top has-picture">${picture} ${head(after)}</div>`;
  }
  return before.length === 0
    ? html`<div class="item-top">${picture}</div>`
    : html`<div class="item-top has-picture picture-last">${head(before)} ${picture}</div>`;
}

/** A record's page: the picture and what is beside it, the folds, and the rest, as arranged. */
export function arrangedRecord(
  entries: readonly DrawnEntry[],
  pieces: Pieces,
  draw: DrawBlock,
): SafeHtml {
  let folds = 0;
  return html`${runs(placed(entries, pieces, draw), (part) =>
    HEAD_PARTS.has(part) ? "head" : FOLD_PARTS.has(part) ? "folds" : undefined,
  ).map(({ group, items }) => {
    // The story last beside the picture goes under both, as on a page nobody arranged (S-2101).
    if (group === "head") {
      return items.length > 1 && items.at(-1)?.part === "description"
        ? html`${besidePicture(items.slice(0, -1))} ${bodies(items.slice(-1))}`
        : besidePicture(items);
    }
    if (group === "folds") {
      folds += 1;
      // The address old links to the tabs go to is the first group's.
      return folds === 1
        ? html`<div class="item-folds" id="item-tab">${bodies(items)}</div>`
        : html`<div class="item-folds">${bodies(items)}</div>`;
    }
    return bodies(items);
  })}`;
}

/** A list's page (T-205e): one part after another. */
export function arrangedList(
  entries: readonly DrawnEntry[],
  pieces: Pieces,
  draw: DrawBlock,
): SafeHtml {
  return bodies(placed(entries, pieces, draw));
}

const RESULT_PARTS: ReadonlySet<string> = new Set(["sort", "results", "page_numbers"]);

/**
 * The search page (T-205e). In the Research view the filters are a column
 * beside the results: they stay one while the site has them next to the
 * sort, the results or the page numbers, on the side it put them.
 */
export function arrangedSearch(
  entries: readonly DrawnEntry[],
  pieces: Pieces,
  draw: DrawBlock,
): SafeHtml {
  if (pieces.sidebar === undefined) return arrangedList(entries, pieces, draw);
  const { sidebar, ...rest } = pieces;
  const list = placed(entries, { ...rest, filters: rest.filters ?? "" }, draw);
  const at = entries.findIndex((e) => "part" in e && e.part === "filters");
  /** Where the filters are among what is drawn: after everything listed before them. */
  const before = new Set(entries.slice(0, at).flatMap((e) => ("part" in e ? [e.part] : [])));
  const chips = list.filter((i) => i.part === "filters");
  const others = list.filter((i) => i.part !== "filters");
  let split = 0;
  others.forEach((item, i) => {
    if (item.part !== undefined && before.has(item.part)) split = i + 1;
  });
  const [head, tail] = [others.slice(0, split), others.slice(split)];
  const isResult = (i: Placed | undefined) => i?.part !== undefined && RESULT_PARTS.has(i.part);
  /** How many of these, from the start, go beside the filters. */
  const run = (items: readonly Placed[]) => {
    const end = items.findIndex((i) => !isResult(i) && i.part !== undefined);
    const beside = items.slice(0, end < 0 ? items.length : end);
    // Something added after the last of them stands on its own.
    while (beside.length > 0 && !isResult(beside.at(-1))) beside.pop();
    return beside.length;
  };
  const after = isResult(tail[0]) ? run(tail) : 0;
  if (after > 0) {
    return html`${bodies(head)} ${bodies(chips)}
      <div class="research">
        ${sidebar}
        <div class="research-results">${bodies(tail.slice(0, after))}</div>
      </div>
      ${bodies(tail.slice(after))}`;
  }
  const ahead = isResult(head.at(-1)) ? run([...head].reverse()) : 0;
  if (ahead > 0) {
    return html`${bodies(head.slice(0, head.length - ahead))} ${bodies(chips)}
      <div class="research research-after">
        <div class="research-results">${bodies(head.slice(head.length - ahead))}</div>
        ${sidebar}
      </div>
      ${bodies(tail)}`;
  }
  return html`${bodies(head)} ${bodies(chips)} ${sidebar} ${bodies(tail)}`;
}

const HERO_PARTS: ReadonlySet<string> = new Set(["title", "lead", "search", "advanced", "tries"]);

/** The home page: the welcome box, and each section, as arranged. */
export function arrangedHome(
  entries: readonly DrawnEntry[],
  pieces: Pieces,
  draw: DrawBlock,
): SafeHtml {
  return html`${runs(placed(entries, pieces, draw), (part) =>
    HERO_PARTS.has(part) ? "hero" : undefined,
  ).map(({ group, items }) =>
    group === "hero" ? html`<div class="home-hero">${bodies(items)}</div>` : bodies(items),
  )}`;
}

/** Page not found, Password and Restricted: the title, and the rest in panels. */
export function arrangedPanel(
  entries: readonly DrawnEntry[],
  pieces: Pieces,
  draw: DrawBlock,
): SafeHtml {
  return html`${runs(placed(entries, pieces, draw), (part) =>
    part === "title" ? undefined : "panel",
  ).map(({ group, items }) =>
    group === "panel" ? html`<div class="panel">${bodies(items)}</div>` : bodies(items),
  )}`;
}
