/**
 * What the drawing of every widget shares (T-199e, T-200): escaping,
 * attributes, links, icons and pictures, and what drawing asks of the site.
 */
import type { SiteMenuLink } from "../site-menus.js";
import { ICONS } from "./art.js";
import { MAX_SPOT } from "./settings.js";
import type { LinkValue, PictureValue, Settings, TextValue, WidgetElement } from "./types.js";

/** A picture as it can be shown now. */
export interface DrawnPicture {
  readonly src: string;
  readonly srcset?: string;
  readonly sizes?: string;
  readonly width?: number;
  readonly height?: number;
  /** Its own description, used when the page gives none. */
  readonly alt?: string;
  /** What it's a picture of, to name a link round it. */
  readonly title?: string;
  /** Where one of the site's own pictures came from (S-2760): its line, its entry, its page there. */
  readonly source?: PictureSource;
}

export interface PictureSource {
  readonly line: string;
  readonly entry: string;
  /** Who made it and when, for the photo viewer. */
  readonly by?: string;
  readonly href?: string;
}

/** One of a page's sources, for its list (S-2750). */
export interface PageSource {
  readonly words: string;
  readonly href?: string;
}

/** What drawing needs to know about the site: the public site and the canvas each give their own. */
export interface PageHeading {
  /** Its element's. */
  readonly id: string;
  readonly level: number;
  readonly words: string;
}

/** One of the site's own pages, by its title and address on the site (`/visit`). */
export interface PageName {
  readonly title: string;
  readonly address: string;
}

export interface DrawSite {
  /** The page's headings, found when it has a table of contents. Drawing fills this in itself. */
  readonly headings?: readonly PageHeading[];
  /** What the page's pictures and records bring to its list of sources. Drawing fills this in itself. */
  readonly sources?: readonly PageSource[];
  /** A record's title, when it may be named here: for the list of sources. */
  readonly recordTitle?: (recordId: string) => string | undefined;
  /** In the editor's canvas: every element is marked, and empty or hidden ones show. */
  readonly editor: boolean;
  /** A link's address, or undefined when it can't be followed (its page or record isn't public). */
  readonly link: (link: SiteMenuLink) => string | undefined;
  readonly picture: (picture: PictureValue) => DrawnPicture | undefined;
  readonly richText: (content: TextValue) => string;
  readonly name: string;
  /** The page drawn: its whole address and its title, to share it. Left out where it has none. */
  readonly page?: { readonly url: string; readonly title: string };
  /** The page drawn, on the site; left out in a header or footer. */
  readonly here?: PageName;
  /** The site's pages, in its order, for a trail and a list of them. */
  readonly pages?: readonly PageName[];
  /** Sections drawn as one box: a picture and the words beside it, in an exhibit (S-2410). */
  readonly boxed?: ReadonlySet<string>;
  /** This year, for a copyright line. */
  readonly year: number;
  readonly search: { readonly action: string; readonly name: string; readonly value: string };
  /** Oculus's own widgets (recently added, forms, the menu …), as markup. */
  readonly own: (element: WidgetElement, settings: Settings) => string | undefined;
  readonly words: {
    readonly newTab: string;
    readonly search: string;
    readonly link: string;
    readonly addButtons: string;
    /** Before the title of a step that is done, and of the one that is next. */
    readonly finished: string;
    readonly currentStep: string;
    /** A rating in words: "Rated 4.5 out of 5". */
    readonly rated: (rating: string, most: string) => string;
    /** Whose page on a network an icon opens: "Ana Ruiz on Facebook". */
    readonly onNetwork: (name: string, network: string) => string;
    readonly email: string;
    readonly phone: string;
    readonly website: string;
    /** Read before a price that was crossed out, and before the one that holds now. */
    readonly originalPrice: string;
    readonly salePrice: string;
    readonly notIncluded: string;
    /** The same two in a table's cells. */
    readonly included: string;
    readonly leftOut: string;
    readonly comparison: string;
    /** A score in words: "8.5 out of 10". */
    readonly outOf: (score: string, most: string) => string;
    readonly time: string;
    readonly cost: string;
    readonly hours: (count: string) => string;
    readonly minutes: (count: string) => string;
    /** A bar or ring with no title of its own. */
    readonly progress: string;
    /** Under a ring's number: "of 5,000". */
    readonly ofMost: (most: string) => string;
    /** A ring in words: "3,600 of 5,000 (72%)". */
    readonly valueOf: (value: string, most: string, percent: string) => string;
    /** The third item of a list, when it has no title. */
    readonly item: (number: string) => string;
    /** What a row of tabs, a table with no caption and a message across the page are called. */
    readonly tabs: string;
    readonly table: string;
    readonly announcement: string;
    readonly moreInformation: string;
    readonly timeline: string;
    /** What a choice between two panels, and between open pictures, is called. */
    readonly choose: string;
    readonly readMore: string;
    readonly readLess: string;
    readonly compare: string;
    /** Where the line between two pictures is: "30% of the before image shown". */
    readonly beforeShown: (percent: string) => string;
    readonly previous: string;
    /** What stops and starts slides that turn by themselves (S-2510). */
    readonly pause: string;
    readonly play: string;
    readonly next: string;
    /** A dot under a carousel: "2 of 5". */
    readonly slideOf: (number: string, total: string) => string;
    readonly slides: string;
    readonly contents: string;
    readonly shareOn: (network: string) => string;
    readonly picture: string;
    readonly home: string;
    readonly breadcrumbs: string;
    /** In the editor alone: what stands for a name, a page or a list there is none of yet. */
    readonly siteName: string;
    readonly thisPage: string;
    readonly noPages: string;
    /** In the canvas, a table of contents with nothing to list (S-2220). */
    readonly noContents: string;
    readonly noFigures: string;
    /** In the canvas, a list of sources with none in it yet (S-2750). */
    readonly noSources?: string;
    /** An exhibit's cards (S-3800). */
    readonly cards?: CardWords;
    /** Before what a chart shows, and the button that opens its table. */
    readonly chart: (what: string) => string;
    readonly figures: string;
    /** A pie's smallest parts, together. */
    readonly other: string;
    readonly backToTop: string;
    /** A widget's name, for one with nothing in it yet. */
    readonly widget: (name: string) => string;
  };
}

/** What the buttons of an exhibit's cards say (S-3800). */
export interface CardWords {
  /** What the cards are called, when nobody named them. */
  readonly label: string;
  readonly back: string;
  readonly next: string;
  readonly previousCard: string;
  readonly nextCard: string;
  readonly all: string;
  readonly close: string;
  readonly again: string;
}

export type Attributes = Readonly<Record<string, string | number | undefined>>;

export function escapeText(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c,
  );
}

/** Attributes, leaving out empty ones (`alt` stays: an empty one says a picture is decoration). */
export function attributes(all: Attributes): string {
  return Object.entries(all)
    .filter(([k, v]) => v !== undefined && (v !== "" || k === "alt"))
    .map(([k, v]) => ` ${k}="${escapeText(String(v))}"`)
    .join("");
}

export const yes = (s: Settings, key: string): boolean => s[key] === "yes";
export const oneOf = (value: unknown, choices: readonly string[], otherwise: string): string =>
  typeof value === "string" && choices.includes(value) ? value : otherwise;

export function iconSvg(name: string, className = "bpb-icon"): string {
  const drawing = Object.hasOwn(ICONS, name) ? ICONS[name] : undefined;
  if (drawing === undefined) return "";
  const fill = name === "play" || name === "star-filled" ? "currentColor" : "none";
  return `<svg class="${className}" viewBox="0 0 24 24" width="24" height="24" fill="${fill}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${drawing}</svg>`;
}

/** An anchor's name as it's kept: "Our Hours" is "our-hours". */
export const spotName = (typed: string): string =>
  typed
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036F]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, MAX_SPOT)
    .replace(/^-+|-+$/g, "");
/** Its id on the page: apart from the ids the page has of its own. */
export const spotId = (name: string): string => `go-${name}`;

export function linkAttributes(value: unknown, site: DrawSite): Attributes | undefined {
  const v = value as LinkValue | undefined;
  if (v?.spot) return { href: `#${spotId(v.spot)}` };
  const href = v?.link && site.link(v.link);
  if (!href) return undefined;
  return v.external ? { href, target: "_blank", rel: "noopener" } : { href };
}

/** Says a link opens a new tab, to people who can't see that it did. */
export function newTab(link: Attributes, site: DrawSite): string {
  return link.target && site.words.newTab
    ? `<span class="screen-reader-text"> ${escapeText(site.words.newTab)}</span>`
    : "";
}

export function linked(
  html: string,
  value: unknown,
  site: DrawSite,
  extra: Attributes = {},
): string {
  const link = linkAttributes(value, site);
  return link ? `<a${attributes({ ...extra, ...link })}>${html}${newTab(link, site)}</a>` : html;
}

/** A web address a source may lead to: nothing that runs. */
const isWeb = (href: string | undefined): href is string =>
  href !== undefined && /^(?:https?:\/\/|\/(?!\/))/i.test(href);

/** A source's words, with a link where they have one. */
export const sourceHtml = ({ words, href }: PageSource): string =>
  isWeb(href) ? `<a${attributes({ href })}>${escapeText(words)}</a>` : escapeText(words);

/** Where a picture's source leads: its record, or its page on the site that holds it. */
export function sourceHref(
  chosen: PictureValue,
  picture: DrawnPicture,
  site: Pick<DrawSite, "link">,
): string | undefined {
  return chosen.recordId === undefined
    ? picture.source?.href
    : site.link({ type: "record", recordId: chosen.recordId });
}

/** The line under a picture that says where it is from, or nothing. */
export function sourceLine(chosen: PictureValue, picture: DrawnPicture, site: DrawSite): string {
  const words = (chosen.source ?? picture.source?.line ?? "").trim();
  if (words === "") return "";
  const href = sourceHref(chosen, picture, site);
  return `<span${attributes({ class: "bpb-source", "data-by": picture.source?.by })}>${sourceHtml({ words, ...(href === undefined ? {} : { href }) })}</span>`;
}

/** Typed words, with their line breaks. */
export const lines = (value: string): string => escapeText(value).replace(/\n/g, "<br>");

/** A chosen picture as an `<img>`, or nothing when it can't be shown. `alt` left out: the picture's own words. */
export function pictureTag(value: unknown, site: DrawSite, alt?: string): string {
  const chosen = value as PictureValue | undefined;
  const picture = chosen && site.picture(chosen);
  if (!chosen || !picture) return "";
  return `<img${attributes({
    src: picture.src,
    srcset: picture.srcset,
    sizes: picture.sizes,
    width: picture.width,
    height: picture.height,
    alt: alt ?? chosen.alt ?? picture.alt ?? "",
    loading: "lazy",
  })}>`;
}

export type Draw = (s: Settings, site: DrawSite, element: WidgetElement) => string;
