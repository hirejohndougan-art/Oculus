/**
 * An exhibit's touch screen (T-207q, D-1090; John, 2026-12-25): the same
 * published pages, drawn for a tablet beside the objects. The exhibit's own
 * address shows the regular web version; `/touch` on the end of it shows
 * this one, so a tablet can be locked to that address:
 *
 *   /exhibits/railroads/touch               its main page
 *   /exhibits/railroads/touch/depot         one of its pages
 *   /exhibits/railroads/touch/items/<id>    an item opened from it
 *   /exhibits/railroads/touch/site.css …    everything those pages load (paths.ts `underTouch`)
 *
 * It is never a second copy: the ordinary page is drawn first, as every
 * visitor gets it, and its markup is then gone through here, element by
 * element. What stays is on a list; the rest goes. So a touch screen can
 * show nothing the ordinary page doesn't, and a new kind of link, form or
 * script is left out until it is let in here:
 *
 * - a link stays only when it leads to the exhibit's own pages, to an item
 *   (from a page of the exhibit), or within the page; any other keeps its
 *   words and loses the link, and a button or menu entry goes whole;
 * - forms, frames, popups, the footer and the link back to the main site go;
 * - pictures, stylesheets, scripts and recordings are asked for under the
 *   touch address; any of another host's go (map tiles, videos), a video
 *   leaving its name.
 *
 * Loaded only when a touch address is asked for (S-188's start-up budget).
 */
import { html, type SafeHtml } from "./pages.js";
import { underTouch } from "./paths.js";
import { pt } from "./public-words.js";
import { TOUCH_SCRIPT } from "./touch-script.js";

/** The seconds the question "Are you still there?" waits before the screen goes back to the start. */
export const TOUCH_WARN_SECONDS = 30;
/** The minutes a touch screen waits before it asks, when the exhibit doesn't say. */
export const TOUCH_IDLE_MINUTES = 2;

/** What a touch address asks for: under which main page, and what of the exhibit. */
export interface TouchPlace {
  /** The main page's address (`/exhibits/railroads`). */
  readonly cover: string;
  /** One of its pages, by the end of its address (`depot`); left out, the main page. */
  readonly page?: string;
  /** An item opened from it. */
  readonly item?: string;
  /** Which of its pages the item was opened from. */
  readonly from?: string;
}

const PLACE =
  /^((?:\/[a-z0-9]+(?:-[a-z0-9]+)*){1,4}?)\/touch((?:\/[a-z0-9]+(?:-[a-z0-9]+)*){0,4})\/?$/;

/** The touch address of a request, or undefined when it isn't one. */
export function touchPlace(url: string | undefined): TouchPlace | undefined {
  if (url === undefined || url.length > 2048) return undefined;
  const [path = "", query = ""] = url.split("#", 1)[0]?.split("?", 2) ?? [];
  const found = PLACE.exec(path.toLowerCase());
  if (found === null) return undefined;
  const [, cover = "", rest = ""] = found;
  const item = /^\/items\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(rest)?.[1];
  if (item === undefined) {
    return { cover, ...(rest === "" ? {} : { page: rest.slice(1) }) };
  }
  const from = new URLSearchParams(query).get("from") ?? "";
  return { cover, item, ...(PAGE_NAME.test(from) ? { from } : {}) };
}
const PAGE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*){0,3}$/;

/** One of the exhibit's pages' names under its touch address; the main page's is "". */
export function touchName(cover: string, address: string): string {
  if (address === cover) return "";
  // One from before pages were kept under their main page (T-207a), by its whole address.
  return address.startsWith(`${cover}/`) ? address.slice(cover.length + 1) : address.slice(1);
}

export interface TouchView {
  readonly cover: string;
  /** Every live page of the exhibit, its main page first. */
  readonly parts: readonly { readonly title: string; readonly address: string }[];
  readonly title: string;
  /** The public host's origin, for links written whole. */
  readonly origin: string;
  /** Where search engines are pointed: the same page's regular address. */
  readonly regular: string;
  /** The exhibit has a header of its own; without one, the site's isn't shown here. */
  readonly ownHeader: boolean;
  readonly idleMinutes: number;
  readonly language?: string;
  /** The page shown, by its name; left out for an item. */
  readonly page?: string;
  /** For an item: the page it was opened from. */
  readonly from?: string;
}

// ---------------------------------------------------------------------------
// The page's own markup, read back. Only pages Oculus drew come here
// (`redrawnPage`), so every value in them is escaped already; attribute
// values are kept as they are written, never decoded and written again.

interface El {
  readonly tag: string;
  readonly attrs: Map<string, string | true>;
  readonly kids: (El | string)[];
}

const VOID = new Set(
  "area base br col embed hr img input link meta param source track wbr".split(" "),
);
const TOKEN =
  /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-z][a-z0-9:-]*)\s*>|<([a-z][a-z0-9:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?|\s*\/(?!>))*)\s*(\/?)>/gi;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

function read(markup: string): El {
  const root: El = { tag: "", attrs: new Map(), kids: [] };
  const open: El[] = [root];
  const top = () => open[open.length - 1] ?? root;
  let at = 0;
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(markup); m !== null; m = TOKEN.exec(markup)) {
    if (m.index > at) top().kids.push(markup.slice(at, m.index));
    at = TOKEN.lastIndex;
    const [, closed, name, written = "", self] = m;
    if (closed !== undefined) {
      const n = open.findLastIndex((e) => e.tag === closed.toLowerCase());
      if (n > 0) open.length = n;
      continue;
    }
    if (name === undefined) continue; // A comment or the doctype.
    const attrs = new Map<string, string | true>();
    for (const [, key = "", a, b, c] of written.matchAll(ATTR)) {
      const value = a ?? b ?? c;
      attrs.set(key.toLowerCase(), value === undefined ? true : value.replaceAll('"', "&quot;"));
    }
    const el: El = { tag: name.toLowerCase(), attrs, kids: [] };
    top().kids.push(el);
    if (VOID.has(el.tag) || self === "/") continue;
    if (el.tag === "script" || el.tag === "style" || el.tag === "textarea" || el.tag === "title") {
      const end = markup.toLowerCase().indexOf(`</${el.tag}`, at);
      const stop = end < 0 ? markup.length : end;
      el.kids.push(markup.slice(at, stop));
      at = stop;
      TOKEN.lastIndex = stop;
    }
    open.push(el);
  }
  if (at < markup.length) top().kids.push(markup.slice(at));
  return root;
}

/** Names whose letters' case matters inside a drawing. */
const DRAWING_NAMES: Readonly<Record<string, string>> = Object.fromEntries(
  [
    "viewBox preserveAspectRatio gradientUnits gradientTransform patternUnits patternTransform",
    "clipPathUnits maskUnits maskContentUnits filterUnits primitiveUnits stdDeviation tableValues",
    "baseFrequency numOctaves colorInterpolationFilters textLength lengthAdjust pathLength",
    "linearGradient radialGradient clipPath foreignObject textPath feBlend feColorMatrix",
    "feComponentTransfer feComposite feConvolveMatrix feDropShadow feFlood feFuncA feFuncB feFuncG",
    "feFuncR feGaussianBlur feImage feMerge feMergeNode feMorphology feOffset feTile feTurbulence",
  ]
    .flatMap((line) => line.split(" "))
    .map((name) => [name.toLowerCase(), name]),
);

function write(node: El | string): string {
  if (typeof node === "string") return node;
  const inside = node.kids.map(write).join("");
  if (node.tag === "") return inside;
  const name = DRAWING_NAMES[node.tag] ?? node.tag;
  const attrs = [...node.attrs]
    .map(([key, value]) => {
      const named = DRAWING_NAMES[key] ?? key;
      return value === true ? ` ${named}` : ` ${named}="${value}"`;
    })
    .join("");
  return VOID.has(node.tag) ? `<${name}${attrs} />` : `<${name}${attrs}>${inside}</${name}>`;
}

const attr = (el: El, name: string): string => {
  const value = el.attrs.get(name);
  return typeof value === "string" ? value : "";
};
const classes = (el: El): readonly string[] => attr(el, "class").split(/\s+/);
const has = (el: El, name: string) => classes(el).includes(name);

function find(node: El, wanted: (el: El) => boolean): El | undefined {
  for (const kid of node.kids) {
    if (typeof kid === "string") continue;
    if (wanted(kid)) return kid;
    const inside = find(kid, wanted);
    if (inside !== undefined) return inside;
  }
  return undefined;
}

/** Takes the wanted elements out of `node`, however deep. */
function without(node: El, wanted: (el: El) => boolean): void {
  for (let n = node.kids.length - 1; n >= 0; n -= 1) {
    const kid = node.kids[n];
    if (kid === undefined || typeof kid === "string") continue;
    if (wanted(kid)) node.kids.splice(n, 1);
    else without(kid, wanted);
  }
}

/** Whether there is anything to see or read in it. */
const isEmpty = (node: El | string): boolean =>
  typeof node === "string"
    ? node.trim() === ""
    : !["img", "svg", "audio", "video", "input", "hr"].includes(node.tag) &&
      node.kids.every(isEmpty);

// ---------------------------------------------------------------------------
// What stays.

/** Never on a touch screen, with everything in them. */
const GONE = new Set("form iframe object embed base dialog template noscript footer".split(" "));
/** Parts of a page that only lead away, or need a visitor's own device. */
const GONE_PARTS = new Set([
  "site-link",
  "site-languages",
  "site-popup",
  "item-actions",
  "item-save-link",
  "item-message-link",
  "item-reading-link",
  "transcribe-link",
  "item-seen",
  "lesson-print",
  "item-more-from",
  "book-link",
  "print-finding-aid",
  "format-links",
  "map",
  "map-credit",
]);
/** The folds of an item's page that are for someone at their own desk. */
const GONE_FOLDS = new Set(["citations", "details", "seen"]);
/** Its own scripts that a touch screen runs. */
const SCRIPTS = /^\/site\/(?:zoom|tags|cards)\.js(?:\?|$)/;
/** Attributes that hold an address of something loaded. */
const LOADED = ["src", "poster", "data-zoom", "data-original"];

class Touch {
  readonly #view: TouchView;
  readonly #root: string;
  readonly #names: ReadonlyMap<string, string>;

  constructor(view: TouchView) {
    this.#view = view;
    this.#root = `${view.cover}/touch`;
    this.#names = new Map(view.parts.map((p) => [p.address, touchName(view.cover, p.address)]));
  }

  /** The touch address of one of the exhibit's pages. */
  at(name: string): string {
    return name === "" ? this.#root : `${this.#root}/${name}`;
  }

  /** An address as written in the page, on this host's own terms; undefined for another host's. */
  #local(written: string): string | undefined {
    const { origin } = this.#view;
    const own = written.startsWith(`${origin}/`) ? written.slice(origin.length) : written;
    return /^\/(?![/\\])/.test(own) ? own : undefined;
  }

  /** Where a link leads on the touch screen; undefined when it would leave it. */
  #link(written: string): string | undefined {
    if (written.startsWith("#")) return written;
    const own = this.#local(written);
    if (own === undefined) return undefined;
    const path = own.split(/[?#]/, 1)[0] ?? "";
    const name = this.#names.get(path.length > 1 ? path.replace(/\/$/, "") : path);
    if (name !== undefined) return this.at(name) + (/#[\w-]+$/.exec(own)?.[0] ?? "");
    // An item, from a page of the exhibit: an item's page leads nowhere but back.
    const item = /^\/records\/([0-9a-f-]{36})$/.exec(path)?.[1];
    const { page } = this.#view;
    if (item === undefined || page === undefined) return undefined;
    return `${this.#root}/items/${item}${page === "" ? "" : `?from=${page}`}`;
  }

  /** Something the page loads, asked for under the touch address; undefined for what isn't there. */
  #loaded(written: string): string | undefined {
    const own = this.#local(written);
    // `&amp;` between a query's parts stays as it is written.
    return own !== undefined && underTouch(`${this.#root}${own}`) === own
      ? `${this.#root}${own}`
      : undefined;
  }

  /** An element as the touch screen has it: itself, what is left in its place, or nothing. */
  keep(node: El | string): (El | string)[] {
    if (typeof node === "string") return [node];
    const { tag, attrs } = node;
    if (GONE.has(tag)) {
      return tag === "iframe" ? [this.#videoWords(attr(node, "title"))] : [];
    }
    if (classes(node).some((c) => GONE_PARTS.has(c))) return [];
    if (GONE_FOLDS.has(attr(node, "data-panel"))) return [];
    if (tag === "script" && !SCRIPTS.test(attr(node, "src"))) return [];

    if (tag === "a" || tag === "area") {
      const to = attrs.has("href") ? this.#link(attr(node, "href")) : undefined;
      for (const key of ["href", "target", "rel", "download", "ping"]) attrs.delete(key);
      if (to === undefined) {
        if (tag === "area" || classes(node).some((c) => /(?:^|-)(?:button|btn)(?:$|-)/.test(c))) {
          return [];
        }
        // Its words or picture stay, with nothing to press.
        const kids = this.#kids(node);
        attrs.delete("aria-label");
        return kids.every(isEmpty) ? [] : [{ tag: "span", attrs, kids }];
      }
      attrs.set("href", to);
    }
    if (tag === "link" || tag === "image" || tag === "use") {
      for (const key of ["href", "xlink:href"]) {
        const written = attr(node, key);
        if (written === "" || written.startsWith("#")) continue;
        const from = this.#loaded(written);
        if (from === undefined) return [];
        attrs.set(key, from);
      }
    }
    for (const key of LOADED) {
      if (!attrs.has(key)) continue;
      // A picture's zoom names what its tiles are under, which is asked for only with one of them.
      const from =
        key === "data-zoom"
          ? this.#loaded(`${attr(node, key)}/info.json`)?.slice(0, -"/info.json".length)
          : this.#loaded(attr(node, key));
      if (from !== undefined) attrs.set(key, from);
      else if (key === "src") return [];
      else attrs.delete(key);
    }
    if (attrs.has("srcset")) {
      const each = attr(node, "srcset").split(/,\s+/);
      const mapped = each.map((one) => {
        const [written = "", size] = one.trim().split(/\s+/);
        const from = this.#loaded(written);
        return from === undefined ? undefined : [from, size].filter(Boolean).join(" ");
      });
      if (mapped.includes(undefined)) attrs.delete("srcset");
      else attrs.set("srcset", mapped.join(", "));
    }
    const before = node.kids.length;
    const kids = this.#kids(node);
    // A menu entry with no link left says nothing anyone can use; neither does a list with none left.
    if (tag === "li" && this.#inMenu && !this.#leads(kids)) return [];
    if (["ul", "ol", "nav", "li", "p", "details", "figure"].includes(tag) && before > 0) {
      if (kids.every(isEmpty)) return [];
      if (tag === "nav" && !this.#leads(kids)) return [];
      // A fold with nothing left in it: a search's options, a map's.
      const inside = kids.filter((k) => typeof k === "string" || k.tag !== "summary");
      if (tag === "details" && inside.every(isEmpty)) return [];
    }
    return [{ tag, attrs, kids }];
  }

  #inMenu = false;
  #kids(node: El): (El | string)[] {
    const was = this.#inMenu;
    if (has(node, "site-nav")) this.#inMenu = true;
    const kids = node.kids.flatMap((kid) => this.keep(kid));
    this.#inMenu = was;
    return kids;
  }

  #leads(kids: readonly (El | string)[]): boolean {
    return kids.some((k) => typeof k !== "string" && (k.tag === "a" || this.#leads(k.kids)));
  }

  #videoWords(title: string): El {
    // The title is as the page wrote it, escaped already.
    const [before = "", after = ""] = pt(this.#view.language, "public.touch.video", {
      title: "\u0000",
    }).split("\u0000");
    return {
      tag: "p",
      attrs: new Map([["class", "touch-video"]]),
      kids: [html`${before}`.toString(), title, html`${after}`.toString()],
    };
  }
}

/** The bar at the foot of the screen: the way back to the start, and from an item to its page. */
function bar(view: TouchView, touch: Touch): SafeHtml | string {
  const { language, page, from } = view;
  if (page === "") return "";
  const back =
    page === undefined
      ? html`<a class="touch-back" href="${touch.at(from ?? "")}"
          >${pt(language, "public.touch.back")}</a
        >`
      : "";
  return html`<nav class="touch-bar" aria-label="${pt(language, "public.touch.bar")}">
    ${back}
    <a class="touch-start" href="${touch.at("")}">${pt(language, "public.touch.start")}</a>
  </nav>`;
}

/** The question asked before the screen goes back to the start; the script opens it. */
function question(view: TouchView, touch: Touch): SafeHtml {
  const { language } = view;
  const [before = "", after = ""] = pt(language, "public.touch.idle_text", {
    seconds: "\u0000",
  }).split("\u0000");
  const seconds = String(TOUCH_WARN_SECONDS);
  return html`<dialog
      id="touch-idle"
      class="touch-idle"
      role="alertdialog"
      aria-labelledby="touch-idle-title"
      aria-describedby="touch-idle-text"
      data-idle="${String(view.idleMinutes * 60)}"
      data-warn="${seconds}"
    >
      <h2 id="touch-idle-title">${pt(language, "public.touch.idle_title")}</h2>
      <p id="touch-idle-text">${before}<span data-count>${seconds}</span>${after}</p>
      <p
        class="visually-hidden"
        role="status"
        data-soon="${pt(language, "public.touch.idle_soon")}"
      ></p>
      <button type="button" autofocus>${pt(language, "public.touch.idle_stay")}</button>
      <a data-home href="${touch.at("")}">${pt(language, "public.touch.start")}</a>
    </dialog>
    <script src="${touch.at("")}/site/touch.js?v=${TOUCH_VERSION}"></script>`;
}

/** The ordinary page's markup, as the exhibit's touch screen shows it. */
export function touchBody(body: string, view: TouchView): string {
  const touch = new Touch(view);
  const page = read(body);
  const root = find(page, (el) => el.tag === "html");
  const head = find(page, (el) => el.tag === "head");
  const main = find(page, (el) => el.tag === "main");
  const shell = find(page, (el) => el.tag === "body");
  if (root === undefined || head === undefined || main === undefined || shell === undefined) {
    throw new Error("The page doesn't read as one.");
  }
  const heads = head.kids.flatMap((kid) => {
    if (typeof kid === "string") return [];
    const kept =
      kid.tag === "title" ||
      (kid.tag === "meta" &&
        (kid.attrs.has("charset") || ["viewport", "robots"].includes(attr(kid, "name")))) ||
      (kid.tag === "link" && ["stylesheet", "icon", "apple-touch-icon"].includes(attr(kid, "rel")));
    return kept ? touch.keep(kid) : [];
  });
  const header = view.ownHeader
    ? undefined
    : html`<header class="site-header" role="banner">
        <span class="site-brand"><a href="${touch.at("")}">${view.title}</a></span>
      </header>`.toString();
  const shown = shell.kids.flatMap((kid) => {
    // The site's own picture above the header goes with the site's header.
    if (header !== undefined && typeof kid !== "string" && has(kid, "home-banner")) return [];
    return touch.keep(kid);
  });
  // A header with no menu left needs no Menu button.
  const top = find({ tag: "", attrs: new Map(), kids: shown }, (el) => el.tag === "header");
  if (top !== undefined && find(top, (el) => has(el, "site-nav")) === undefined) {
    without(top, (el) => has(el, "menu-toggle") || has(el, "menu-button"));
  }
  if (header !== undefined) {
    const holder = find({ tag: "", attrs: new Map(), kids: shown }, (el) =>
      el.kids.some((k) => typeof k !== "string" && k.tag === "header"),
    );
    if (holder !== undefined) {
      const at = holder.kids.findIndex((k) => typeof k !== "string" && k.tag === "header");
      holder.kids.splice(at, 1, header);
      const band = holder.kids.findIndex((k) => typeof k !== "string" && has(k, "home-banner"));
      if (band >= 0) holder.kids.splice(band, 1);
    }
  }
  const lang = attr(root, "lang");
  const dir = attr(root, "dir");
  const classed = [attr(shell, "class"), "touch"].filter((c) => c !== "").join(" ");
  // `lang`, `dir` and the class are written in the page already escaped.
  return [
    `<!doctype html><html lang="${lang}" dir="${dir}" class="touch-screen"><head>`,
    ...heads.map(write),
    html`<link rel="canonical" href="${view.regular}" />
      <link
        rel="stylesheet"
        href="${touch.at("")}/site/touch.css?v=${TOUCH_VERSION}"
      />`.toString(),
    `</head><body class="${classed}">`,
    ...shown.map(write),
    bar(view, touch).toString(),
    question(view, touch).toString(),
    "</body></html>",
  ].join("");
}

/**
 * The touch screen's own look, over the exhibit's: everything a quarter
 * larger, whatever can be pressed at least 48 pixels high, and the bar and
 * the question in one fixed pair of colors, 15:1 on any theme.
 */
export const TOUCH_CSS = [
  "html.touch-screen{font-size:125%;overscroll-behavior:none;scroll-padding-bottom:7rem}",
  "body.touch{touch-action:pan-x pan-y pinch-zoom;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}",
  ".touch :is(button,summary,.menu-button,.site-nav a,.site-brand a,.exhibit-menu a,.exhibit-pager a,.pic-btn){min-height:48px;min-width:48px;box-sizing:border-box}",
  ".touch :is(.site-nav a,.site-brand a,.exhibit-menu a,.exhibit-pager a,main p>a,main li>a,main dd>a){display:inline-flex;align-items:center;min-height:48px}",
  ".touch .exhibit-menu a{padding:0 1rem;border:2px solid currentColor;border-radius:8px;text-decoration:none}",
  ".touch .exhibit-menu ol{list-style:none;padding:0;display:grid;gap:.75rem}.touch .exhibit-menu a{display:flex}",
  ".touch summary{padding-block:.6rem}",
  ".touch-bar{position:sticky;bottom:0;z-index:30;display:flex;flex-wrap:wrap;justify-content:center;gap:.75rem;padding:.6rem 1rem;background:#1d2127;color:#fff}",
  ".touch-bar a,.touch-idle button,.touch-idle a{display:inline-flex;align-items:center;justify-content:center;min-height:56px;min-width:9rem;box-sizing:border-box;margin:0;padding:0 1.25rem;border:2px solid #fff;border-radius:8px;background:#fff;color:#1d2127;font:inherit;font-weight:700;text-decoration:none;cursor:pointer}",
  ".touch-bar a:focus-visible{outline:4px solid #fff;outline-offset:3px}",
  ".touch-idle{box-sizing:border-box;width:min(92vw,32rem);padding:1.5rem;border:3px solid #1d2127;border-radius:12px;background:#fff;color:#1d2127;text-align:center}",
  ".touch-idle::backdrop{background:rgba(0,0,0,.6)}.touch-idle h2{margin:0;color:inherit}",
  ".touch-idle button,.touch-idle a{border-color:#1d2127;margin:.35rem}.touch-idle button{background:#1d2127;color:#fff}",
  ".touch-idle :is(button,a):focus-visible{outline:4px solid #1d2127;outline-offset:3px}",
  "@media (forced-colors:active){.touch-bar{border-top:2px solid}}",
].join("");

/** A short hash of the script and the look, so a tablet that keeps them gets new ones after an update. */
const TOUCH_VERSION = versionOf(TOUCH_SCRIPT + TOUCH_CSS);
function versionOf(text: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const byte of Buffer.from(text, "utf8")) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, "0");
}
