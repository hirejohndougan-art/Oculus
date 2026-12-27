/**
 * Pages, headers and footers of Blueprint's editor on the public sites
 * (T-199e, D-634): drawn by core's own engine, the one the editor's canvas
 * uses, from the checked elements. Links, records and pictures follow the
 * same public rules as every other block (a link or picture that may not be
 * shown isn't drawn), Oculus's own widgets are drawn by the block they stand
 * for, and every style is in a stylesheet the site serves: nothing inline.
 *
 * Loaded with `import()` the first time a site needs it, so a site without
 * such a page starts as fast as before.
 */
import {
  BLUEPRINT_ASSETS,
  THEME_FONTS,
  blueprintFonts,
  fontFaces,
  blueprintBaseCss,
  blueprintCss,
  blueprintFrameCss,
  blueprintThemeCss,
  drawBlueprint,
  elementBlocks,
  pageElements,
  headerMenus,
  type BlueprintPage,
  type CssSite,
  type PageElement,
  type PageName,
  type PictureValue,
  type Settings,
  type WidgetElement,
} from "@oculus/core/blueprint";
import type { MenuLink, SitePage, ThemeFont } from "@oculus/core";
import { fontStack } from "./public-fonts.js";
import { isShown, pictureSrc } from "./public-sites.js";
import { pt } from "./public-words.js";
import { blueprintMarkup, scriptAsset, type SafeHtml } from "./pages.js";
import { SLIDES_SCRIPT } from "./slides-script.js";
import { assetVersion } from "./static-cache.js";
import type { Look, PageImage, PageMedia } from "./public-pages.js";

/** What turns slides by themselves (S-2510): linked only by a page that has some. */
export const SLIDES_ASSET = scriptAsset(SLIDES_SCRIPT);
export const SLIDES_VERSION = assetVersion(SLIDES_SCRIPT);

export { elementBlocks, headerMenus, pageElements };

/** Where the widgets' masks and divider patterns are served. */
export const BLUEPRINT_ASSET_PATH = "/site/blueprint/";
/** Where the widgets' stylesheet, with the theme and the built header and footer, is served. */
export const BLUEPRINT_CSS_PATH = "/site/blueprint.css";

/** How wide a boxed section's content is: the other public pages' width. */
const CONTENT_WIDTH = "80rem";

const asset = (name: string): string => `${BLUEPRINT_ASSET_PATH}${name}.svg`;

/** A mask's or pattern's drawing, by its file name; none for any other name. */
export function blueprintAsset(file: string): string | undefined {
  const name = file.endsWith(".svg") ? file.slice(0, -4) : "";
  return Object.hasOwn(BLUEPRINT_ASSETS, name) ? BLUEPRINT_ASSETS[name] : undefined;
}

/** What a page may show now: the public rules' answers, read with the page. */
export interface Shown {
  readonly href: (link: MenuLink) => string | undefined;
  readonly images: ReadonlyMap<string, PageImage>;
  readonly media: ReadonlyMap<string, PageMedia>;
  readonly records: ReadonlySet<string>;
}

function pictureOf(picture: PictureValue, shown: Shown) {
  if (picture.recordId !== undefined) {
    const image = isShown(shown.records, picture.recordId)
      ? shown.images.get(picture.recordId)
      : undefined;
    return image === undefined
      ? undefined
      : { src: pictureSrc(shown.records, image.recordId, image.fileId) };
  }
  const own = shown.media.get(picture.mediaId);
  return own === undefined
    ? undefined
    : {
        src: `/site/media/${own.mediaId}?v=${String(own.version)}`,
        width: own.width,
        height: own.height,
      };
}

export interface DrawOwn {
  readonly richText: (
    content: Parameters<Parameters<typeof drawBlueprint>[1]["richText"]>[0],
  ) => SafeHtml;
  readonly own: (element: WidgetElement, settings: Settings) => SafeHtml | undefined;
  /** The page's whole address and title, where it can be shared. */
  readonly page?: { readonly url: string; readonly title: string };
  /** Where it is on the site, and the site's live pages, for a trail and a list of them. */
  readonly here?: PageName;
  readonly pages?: readonly PageName[];
  /** An exhibit's page: each picture and the words beside it stand in one box (S-2410). */
  readonly inExhibit?: boolean;
}

const PICTURES: ReadonlySet<string> = new Set(["image", "image-box", "image-hotspot"]);
const PICTURE_BLOCKS: ReadonlySet<unknown> = new Set(["image", "media", "featured"]);
const WORDS: ReadonlySet<string> = new Set(["text-editor", "heading"]);
/** What gives a section a look of its own: it keeps that, and gets no box. */
const OWN_LOOK = ["background", "_background", "border", "_border", "text_color", "heading_color"];

function holds(elements: readonly PageElement[], is: (w: WidgetElement) => boolean): boolean {
  return elements.some((e) => (e.elType === "widget" ? is(e) : holds(e.elements, is)));
}
const isPicture = ({ widgetType, settings }: WidgetElement): boolean =>
  PICTURES.has(widgetType) ||
  (widgetType === "oculus-block" &&
    PICTURE_BLOCKS.has((settings.block as { readonly type?: unknown } | undefined)?.type));

/**
 * The sections of an exhibit's page that hold a picture with words beside it
 * (S-2410; John, 2026-12-27: "you know that fire in a box car goes with the
 * box car image"): two columns or more, a picture in one and words in another.
 */
export function pairedSections(elements: readonly PageElement[]): ReadonlySet<string> {
  const paired = elements.filter((section) => {
    if (section.elType !== "section" || section.elements.length < 2) return false;
    if (OWN_LOOK.some((key) => section.settings[key] !== undefined)) return false;
    const columns = section.elements.map((c) => c.elements);
    return columns.some(
      (one, at) =>
        holds(one, isPicture) &&
        columns.some((other, n) => n !== at && holds(other, (w) => WORDS.has(w.widgetType))),
    );
  });
  return new Set(paired.map((s) => s.id));
}

/** The elements' markup. */
export function blueprintHtml(
  page: BlueprintPage,
  look: Look,
  shown: Shown,
  draw: DrawOwn,
): SafeHtml {
  return blueprintMarkup(drawBlueprint, page.elements, {
    editor: false,
    link: shown.href,
    picture: (p) => pictureOf(p, shown),
    richText: (content) => draw.richText(content).toString(),
    name: look.siteName,
    ...(draw.page === undefined ? {} : { page: draw.page }),
    ...(draw.here === undefined ? {} : { here: draw.here }),
    ...(draw.pages === undefined ? {} : { pages: draw.pages }),
    ...(draw.inExhibit === true ? { boxed: pairedSections(page.elements) } : {}),
    year: new Date().getFullYear(),
    search: { action: "/search", name: "q", value: "" },
    own: (element, settings) => draw.own(element, settings)?.toString(),
    words: {
      newTab: pt(look.language, "public.blueprint.new_tab"),
      search: pt(look.language, "public.search.submit"),
      link: pt(look.language, "public.blueprint.link"),
      addButtons: "",
      finished: pt(look.language, "public.blueprint.finished"),
      currentStep: pt(look.language, "public.blueprint.current_step"),
      rated: (rating, most) => pt(look.language, "public.blueprint.rated", { rating, most }),
      onNetwork: (name, network) =>
        pt(look.language, "public.blueprint.on_network", { name, network }),
      email: pt(look.language, "public.blueprint.email"),
      phone: pt(look.language, "public.blueprint.phone"),
      website: pt(look.language, "public.blueprint.website"),
      originalPrice: pt(look.language, "public.blueprint.original_price"),
      salePrice: pt(look.language, "public.blueprint.sale_price"),
      notIncluded: pt(look.language, "public.blueprint.not_included"),
      included: pt(look.language, "public.blueprint.included"),
      leftOut: pt(look.language, "public.blueprint.left_out"),
      comparison: pt(look.language, "public.blueprint.comparison"),
      outOf: (score, most) => pt(look.language, "public.blueprint.out_of", { score, most }),
      time: pt(look.language, "public.blueprint.time"),
      cost: pt(look.language, "public.blueprint.cost"),
      hours: (count) => pt(look.language, "public.blueprint.hours", { count }),
      minutes: (count) => pt(look.language, "public.blueprint.minutes", { count }),
      progress: pt(look.language, "public.blueprint.progress"),
      ofMost: (most) => pt(look.language, "public.blueprint.of_most", { most }),
      valueOf: (value, most, percent) =>
        pt(look.language, "public.blueprint.value_of", { value, most, percent }),
      item: (number) => pt(look.language, "public.blueprint.item", { number }),
      tabs: pt(look.language, "public.blueprint.tabs"),
      table: pt(look.language, "public.blueprint.table"),
      announcement: pt(look.language, "public.blueprint.announcement"),
      moreInformation: pt(look.language, "public.blueprint.more_information"),
      timeline: pt(look.language, "public.blueprint.timeline"),
      choose: pt(look.language, "public.blueprint.choose"),
      readMore: pt(look.language, "public.blueprint.read_more"),
      readLess: pt(look.language, "public.blueprint.read_less"),
      compare: pt(look.language, "public.blueprint.compare"),
      beforeShown: (percent) => pt(look.language, "public.blueprint.before_shown", { percent }),
      previous: pt(look.language, "public.blueprint.previous"),
      pause: pt(look.language, "public.exhibit_cards.pause"),
      play: pt(look.language, "public.exhibit_cards.play"),
      next: pt(look.language, "public.blueprint.next"),
      slides: pt(look.language, "public.blueprint.slides"),
      contents: pt(look.language, "public.blueprint.contents"),
      slideOf: (number, total) => pt(look.language, "public.blueprint.slide_of", { number, total }),
      shareOn: (network) => pt(look.language, "public.blueprint.share_on", { network }),
      picture: pt(look.language, "public.blueprint.picture"),
      home: pt(look.language, "public.blueprint.home"),
      breadcrumbs: pt(look.language, "public.blueprint.breadcrumbs"),
      siteName: "",
      thisPage: "",
      noPages: "",
      noContents: "",
      noFigures: "",
      chart: (what) => pt(look.language, "public.blueprint.chart", { what }),
      figures: pt(look.language, "public.blueprint.figures"),
      other: pt(look.language, "public.blueprint.other"),
      backToTop: pt(look.language, "public.blueprint.back_to_top"),
      widget: () => "",
    },
  });
}

const cssSite = (pictureUrl: CssSite["pictureUrl"]): CssSite => ({
  fontStack: (font) => fontStack(font as ThemeFont),
  pictureUrl,
  asset,
});

/** What a header holds whose titles would be headings (S-2510, S-2520). */
const TITLED: ReadonlyMap<string, string> = new Map([
  ...["slides", "image-box", "icon-box", "call-to-action"].map((n) => [n, "title_tag"] as const),
  ["dual-heading", "tag"],
]);

/**
 * A header's elements with those titles as plain words: a page's first
 * heading is its own title, not one every page repeats above it.
 */
export function headerPage(page: BlueprintPage): BlueprintPage {
  const plain = (elements: readonly PageElement[]): readonly PageElement[] =>
    elements.map((e) => {
      if (e.elType !== "widget") {
        return { ...e, elements: plain(e.elements) } as unknown as PageElement;
      }
      const key = TITLED.get(e.widgetType);
      return key === undefined ? e : { ...e, settings: { ...e.settings, [key]: "div" } };
    });
  return { ...page, elements: plain(page.elements) as BlueprintPage["elements"] };
}

/** A page's own rules (its background pictures only those it may show now). */
export function blueprintPageCss(elements: readonly PageElement[], shown: Shown): string {
  // The theme's own fonts are declared in the site's stylesheet; declaring one again changes nothing.
  const fonts = THEME_FONTS.filter((font) => blueprintFonts(elements).has(font));
  return [
    ...fontFaces(fonts),
    blueprintCss(
      elements,
      cssSite((p) => pictureOf(p, shown)?.src),
    ),
  ].join("\n");
}

/** The widgets' stylesheet for a site: its theme's colours and fonts, and its header's and footer's rules. */
function siteSheet(look: Look): string {
  const stacks = ({ heading, body, mono }: Look["fonts"]) => ({
    heading: fontStack(heading),
    body: fontStack(body),
    mono: fontStack(mono),
  });
  const built = look.headerFooter?.built;
  const parts = [built?.blueprint?.header, built?.blueprint?.footer];
  return [
    blueprintBaseCss({ asset }),
    blueprintThemeCss({
      colors: look.colors,
      fonts: stacks(look.fonts),
      contentWidth: CONTENT_WIDTH,
      // The footer on an exhibit's pages with colours or fonts of their own (T-207h).
      ...(look.siteLook === undefined
        ? {}
        : { footer: { colors: look.siteLook.colors, fonts: stacks(look.siteLook.fonts) } }),
    }),
    blueprintFrameCss(CONTENT_WIDTH),
    // A header or footer has pictures only in its logo: no background pictures here.
    ...parts.flatMap((p) =>
      p === undefined
        ? []
        : [
            blueprintCss(
              p.elements,
              cssSite(() => undefined),
            ),
          ],
    ),
  ].join("\n");
}

const sheets = new WeakMap<Look, { readonly css: string; readonly version: string }>();

/** `siteSheet`, worked out once per look, with its version for the address. */
export function blueprintSiteCss(look: Look): { readonly css: string; readonly version: string } {
  let sheet = sheets.get(look);
  if (sheet === undefined) {
    const css = siteSheet(look);
    sheet = { css, version: assetVersion(css) };
    sheets.set(look, sheet);
  }
  return sheet;
}

/** Whether a page's own stylesheet changes with what is public: its version says so. */
export function blueprintPageVersion(page: SitePage, shown: Shown): string {
  return assetVersion(blueprintPageCss(page.blueprint?.elements ?? [], shown));
}
