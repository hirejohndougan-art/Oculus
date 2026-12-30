/**
 * The editor's settings (`BPB_CONFIG`) made from Oculus's own lists (T-199c):
 * the closed set of widgets and their controls, the site's theme colours and
 * fonts, the icons, and the stylesheets the canvas draws with.
 */
import {
  ALL_WIDGETS,
  BLUEPRINT_ASSETS,
  EXHIBIT_HEADER_ELEMENTS,
  HEADER_ELEMENTS,
  HEADER_FOOTER_ELEMENTS,
  HEADER_WIDGETS,
  MENU_WIDGET,
  ICONS,
  THEME_FONTS,
  blueprintBaseCss,
  blueprintFrameCss,
  blueprintThemeCss,
  fontFaces,
  fontStack,
  settingBlock,
  type PageElement,
  type Setting,
  type TextValue,
  type ThemeFont,
} from "@oculus/core/blueprint";
import type { Around } from "./own";
import { GROUPS, pieceIn } from "../plain-elements";
import type { Plain } from "./plain";
import { certainElements, partsToMark } from "@oculus/core/standard-page-list";
import { t } from "../../../i18n";
import { COLOR_LABELS, COLOR_ROLES, FONTS, type SiteThemeView } from "../../../sitedesign/types";
import a11yAuditUrl from "../canvas/a11y-audit.js?url";
import canvasCssUrl from "../canvas/canvas.css?url";
import canvasUrl from "../canvas/canvas.js?url";
import type { BlueprintConfig } from "../open";
import { isPart, type EditedSite, type Menus, type Target } from "./site";
import { richHtml } from "./values";

/** How wide a boxed section's content is: the public pages' own width. */
const CONTENT_WIDTH = "80rem";

const isFont = (font: string): font is ThemeFont =>
  (THEME_FONTS as readonly string[]).includes(font);
export const stackOf = (font: string): string =>
  isFont(font) ? fontStack(font) : fontStack("system-sans");

/** A mask or pattern as an address that needs no request. */
export const assetUrl = (name: string): string =>
  `data:image/svg+xml,${encodeURIComponent(BLUEPRINT_ASSETS[name] ?? "").replace(
    /['()]/g,
    (c) => `%${c.charCodeAt(0).toString(16)}`,
  )}`;

type Look = SiteThemeView["effective"];

/**
 * The site's stylesheet without its fonts' addresses, and every font from the
 * site's own address when the admin shares its host (the security policy
 * allows no other); the browser fetches only those the page uses. On a host
 * of its own, a font shows as the reader's nearest.
 */
export function canvasSiteCss(css: string, origin: string | undefined): string {
  const own = css.replace(/@font-face\{[^}]*\}/g, "");
  let here = false;
  try {
    here = origin !== undefined && new URL(origin).origin === window.location.origin;
  } catch {
    // No address: no fonts.
  }
  return here ? [...fontFaces(THEME_FONTS, origin), own].join("\n") : own;
}

function themeCss(look: Look, siteCss: string): string {
  const { heading, body, mono } = look.fonts;
  return [
    // The site's own stylesheet has its page's look; a site with no public address has none to give.
    ...(siteCss === ""
      ? [
          `body{margin:0;background:${look.colors.page};color:${look.colors.text};font:16px/1.6 ${stackOf(body)}}`,
        ]
      : []),
    blueprintThemeCss({
      colors: look.colors,
      fonts: { heading: stackOf(heading), body: stackOf(body), mono: stackOf(mono) },
      contentWidth: CONTENT_WIDTH,
    }),
    blueprintFrameCss(CONTENT_WIDTH),
  ].join("");
}

/**
 * The header or footer above or below the page (S-2970), as visitors see it:
 * `inert`, so nothing in it is reached but the button that opens its builder.
 */
const aroundHtml = (part: "header" | "footer", html: string | undefined): string =>
  html === undefined
    ? ""
    : `<div class="bpbc-around bpb-location bpb-location-${part}" data-bpb-doc="${part}" role="region" aria-label="${t(`builder.plain.${part}`)}"><div inert aria-hidden="true">${html}</div></div>`;

/** The canvas's empty document: the editor fills it in, and gives it its styles. */
function canvasHtml(language: string, part: string, title: string, around: Around = {}): string {
  const url = (path: string) =>
    path.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const root = '<div class="bpb bpb-doc" id="bpb-root"></div>';
  // The page a header or footer is seen with (S-3240): a picture of it, that nobody can reach into.
  const seen =
    around.page === undefined
      ? ""
      : `<div class="bpbc-around bpbc-seen" inert aria-hidden="true">${around.page}</div>`;
  const place =
    part === "header"
      ? `<header class="site-header site-header-bp">${root}</header>${seen}`
      : part === "footer"
        ? `${seen}<footer class="site-footer">${root}</footer>`
        : aroundHtml("header", around.header) +
          `<main class="blueprint-page"><h1 id="oculus-page-title">${url(title)}</h1>${root}</main>` +
          aroundHtml("footer", around.footer);
  return (
    `<!DOCTYPE html><html lang="${url(language)}"><head><meta charset="utf-8">` +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    `<link rel="stylesheet" href="${url(canvasCssUrl)}"></head><body>` +
    place +
    `<script src="${url(a11yAuditUrl)}"></script><script src="${url(canvasUrl)}"></script></body></html>`
  );
}

/**
 * What choosing a picture or a record also fills in beside it (S-2750): its
 * caption, where it has one, and its entry in the page's sources.
 */
function withSiblings(control: Setting, beside: readonly Setting[]): Setting {
  const has = (name: string) => beside.some((s) => s.name === name && s.type === "text");
  const fields = control.fields?.map((f) => withSiblings(f, control.fields ?? []));
  return {
    ...control,
    ...(fields === undefined ? {} : { fields }),
    ...(control.type === "media" && has("caption")
      ? {
          fills: beside.some((s) => s.name === "caption_source")
            ? { caption: "caption", caption_source: "custom" }
            : { caption: "caption" },
        }
      : {}),
    ...(control.type === "url" && control.name === "record" && has("entry")
      ? { fills: { entry: "entry" } }
      : {}),
  };
}

const PLAIN_TITLES: ReadonlySet<string> = new Set(
  GROUPS.flatMap(([, tiles]) => tiles.filter((tile) => pieceIn(tile) === undefined)).concat(
    // Those listed with something in them to start from.
    ["text-editor", "timeline", "places-map"],
  ),
);

/** Tabs a control's block is shown under, and each control told which. */
function widgetConfig(name: string, menus: Record<string, string>, inExhibit: boolean): object {
  const info = ALL_WIDGETS[name];
  if (info === undefined) throw new Error(`no widget ${name}`);
  const sections: object[] = [];
  const controls: object[] = [];
  const defaults: Record<string, unknown> = {};
  for (const id of info.sections) {
    const block = settingBlock(id);
    if (block === undefined) continue;
    sections.push({
      id: block.id,
      label: block.label,
      tab: block.tab,
      condition: block.condition ?? [],
    });
    for (const plain of block.controls) {
      const control = withSiblings(plain, block.controls);
      if (control.default !== undefined) defaults[control.name] = editorDefault(control);
      controls.push({
        ...control,
        tab: block.tab,
        section: block.id,
        ...editorControl(control),
        ...(name === MENU_WIDGET && control.name === "menu" ? { options: menus } : {}),
      });
    }
  }
  return {
    name,
    // Said plainly (S-3240); Blueprint's own name for it still finds it.
    title: PLAIN_TITLES.has(name) ? t(`builder.el.${name.replaceAll("-", "_")}`) : info.title,
    icon: info.icon,
    type: info.type,
    categories: info.categories,
    keywords: [...(info.keywords ?? []), info.title],
    show: info.show || HEADER_WIDGETS.has(name) || name === MENU_WIDGET,
    /** Where it may go: a page, or a header or footer. */
    on: {
      page: !HEADER_WIDGETS.has(name),
      // The link back to the main site is in an exhibit's header only (T-207c).
      header: (inExhibit ? EXHIBIT_HEADER_ELEMENTS : HEADER_ELEMENTS).has(name),
      footer: HEADER_FOOTER_ELEMENTS.has(name),
    },
    sections,
    controls,
    defaults,
    initial: null,
    nested: null,
  };
}

/**
 * The menus a Menu element may be given, by name: the site's main and footer
 * menus and its secondary ones (T-206c); in an exhibit only the exhibit's
 * (S-2230). One an element here still names is kept in the list, so opening
 * the page never changes it, and says that it isn't the exhibit's.
 */
export function menuOptions(
  menus: Menus,
  elements: readonly object[] = [],
): Record<string, string> {
  const more = Object.fromEntries(menus.more.map((m) => [m.id, m.name]));
  if (menus.exhibit === undefined) {
    return { main: t("builder.menu.main"), footer: t("builder.menu.footer"), ...more };
  }
  const own = {
    main: menus.exhibit === "own" ? t("builder.menu.exhibit") : t("builder.menu.main"),
    ...more,
  };
  const used = [...JSON.stringify(elements).matchAll(/"menu":"([a-z0-9]{1,16})"/g)].map(
    ([, id = ""]) => id,
  );
  const others = used.filter((id) => !Object.hasOwn(own, id));
  return {
    ...own,
    ...Object.fromEntries(
      others.map((id) => [
        id,
        id === "footer" ? t("builder.menu.footer_of_site") : t("builder.menu.not_here"),
      ]),
    ),
  };
}

/** A block kept whole from the old builder has no control of its own here. */
const editorControl = (control: Setting): object =>
  control.type === "block" ? { type: "hidden" } : {};

/** Defaults are stored values; only formatted text looks different in the editor. */
function editorDefault(control: Setting): unknown {
  if (control.type === "wysiwyg" && Array.isArray(control.default))
    return richHtml(control.default as TextValue, []);
  const rich = control.fields?.filter((f) => f.type === "wysiwyg").map((f) => f.name) ?? [];
  if (rich.length === 0 || !Array.isArray(control.default)) return control.default;
  return (control.default as readonly Record<string, unknown>[]).map((entry) => ({
    ...entry,
    ...Object.fromEntries(
      rich.flatMap((k) =>
        Array.isArray(entry[k]) ? [[k, richHtml(entry[k] as TextValue, [])]] : [],
      ),
    ),
  }));
}

/** What of an exhibit is changed in a window over the builder. */
export type ExhibitWindow =
  | "card"
  | "editors"
  | "codes"
  | "touch"
  | "menu"
  | "menus"
  | "pages"
  | "look"
  | "header"
  | "publish";
export interface ExhibitForms {
  readonly exhibitOnly: boolean;
  /** Puts its name, description and days in this element; gives back how to take them out. */
  readonly details: (into: HTMLElement) => () => void;
  readonly open: (what: ExhibitWindow) => void;
  /** Tells what the exhibit is called whenever that changes. */
  readonly named: (say: (name: string) => void) => () => void;
}

export interface OpenWith {
  readonly site: EditedSite;
  readonly id: Target;
  readonly look: Look;
  readonly user: { readonly id: string; readonly name: string };
  readonly language: string;
  readonly elements: readonly object[];
  /** Whether the site has Advanced design on (T-131f). */
  readonly advanced: boolean;
  /** Oculus's own accessibility check of what is on the canvas, in the editor's shape. */
  readonly check: (elements: readonly unknown[], part: string) => readonly object[];
  /** The menus a Menu element may show (T-206c, S-2230). */
  readonly menus?: Menus;
  /** The public site's own stylesheet in the look being drafted, or "". */
  readonly siteCss: string;
  /** The plain layout (S-2970): what is beside the page, and the header and footer round it. */
  readonly plain?: Plain;
  readonly around?: Around;
  /** An exhibit's own forms, shown in the builder (S-3240). */
  readonly exhibit?: ExhibitForms;
}

/** The page's place in the editor: what it's called, whether it is live, and where its links go. */
export function postOf(
  site: EditedSite,
  id: Target,
  elements: readonly PageElement[] = [],
): object {
  const part = isPart(id);
  const list = `/sites/${encodeURIComponent(site.siteId)}/design/${
    site.exhibitId !== undefined
      ? `exhibits/${encodeURIComponent(site.exhibitId)}/header`
      : part
        ? "headers-footers"
        : "pages"
  }`;
  return {
    id,
    title: titleOf(site, id),
    status: site.isLive(id) ? "publish" : "draft",
    type: "page",
    typeLabel: t("builder.bp.page"),
    typeLabelPlural: t("builder.bp.pages"),
    // An exhibit's editor sends it for review instead (T-207f).
    canPublish: !site.exhibitOnly,
    link: "",
    previewUrl: "",
    canvasUrl: "",
    listUrl: list,
    templateType: part ? id : "",
    // Where the pictures and items someone adds are listed (S-2750): always on an exhibit's
    // page; elsewhere only for a picture that has nowhere to say where it is from.
    ...(part
      ? {}
      : { sources: { all: site.inExhibit(id), heading: t("builder.bp.sources_heading") } }),
    ...keptOf(site, id, elements),
  };
}

/** The parts of a standard page that a manager may mark, in the person's language; stored by their English name. */
const PART_NAMES: Readonly<Record<string, string>> = {
  get "About text"() {
    return t("builder.keep.about_text");
  },
  get Mission() {
    return t("builder.keep.mission");
  },
  get "Visit details"() {
    return t("builder.keep.visit_details");
  },
  get "Contact details"() {
    return t("builder.keep.contact_details");
  },
  get Introduction() {
    return t("builder.keep.introduction");
  },
  get "Contact form"() {
    return t("builder.keep.contact_form");
  },
  get "Collection cards"() {
    return t("builder.keep.collection_cards");
  },
};

/**
 * What a header always keeps (T-206a, T-207c), or what the page does (T-205a), and what a manager may still mark on
 * a standard page the site made itself (S-1030): its locks, what is certain
 * on it, and the names of the parts nothing says yet which they are.
 */
function keptOf(site: EditedSite, id: Target, elements: readonly PageElement[]): object {
  if (id === "header") {
    return {
      kept: [
        { mainMenu: true, why: t("builder.hf.menu_kept") },
        ...(site.exhibitId === undefined
          ? []
          : [{ siteLink: true, why: t("builder.hf.site_link_kept") }]),
      ],
      toKeep: [],
    };
  }
  const address = isPart(id) ? undefined : site.page(id)?.address;
  if (address === undefined) return { kept: [], toKeep: [] };
  const locks = site.locks(id);
  const why = (name: string) => t("builder.kept", { name: PART_NAMES[name] ?? name });
  const certain = certainElements(address, elements);
  // Only one of it: that one. Of two, either may go, and the server says when the last would.
  const only = certain?.ids.length === 1 ? certain.ids : [];
  return {
    kept: [
      ...locks.map((l) => ({
        id: l.id,
        why: why(l.name),
        ...(site.mayUnmark(id, l.id) ? { undo: t("builder.keep.undo") } : {}),
      })),
      ...only
        .filter((one) => !locks.some((l) => l.id === one))
        .map((one) => ({ id: one, why: why(certain?.name ?? "") })),
    ],
    toKeep: partsToMark(address)
      .filter((name) => !locks.some((l) => l.name === name))
      .map((name) => ({ name, label: PART_NAMES[name] ?? name })),
    keepAsk: t("builder.keep.ask"),
  };
}

export function titleOf(site: EditedSite, id: Target): string {
  if (id === "header" && site.exhibitName !== undefined)
    return t("builder.hf.title_exhibit_header", { name: site.exhibitName });
  if (id === "header") return t("builder.hf.title_header");
  if (id === "footer") return t("builder.hf.title_footer");
  return site.copy(id)?.title ?? "";
}

/** What the editor needs to know to save safely (its "saving" settings). */
export function savingOf(site: EditedSite, id: Target): object {
  const changedAt = site.changedAt(id);
  return {
    versions: site.versions(id),
    draft: site.hasDraft(id) ? { name: "", time: changedAt ?? "" } : null,
    savedAt: changedAt ?? "",
    interval: 60,
  };
}

export function editorConfig(open: OpenWith): BlueprintConfig {
  const { site, id, look } = open;
  const post = postOf(site, id, open.elements as readonly PageElement[]) as {
    readonly listUrl: string;
  };
  const menus = menuOptions(open.menus ?? { more: [] }, open.elements);
  const widgets = Object.fromEntries(
    Object.keys(ALL_WIDGETS).map((name) => [
      name,
      widgetConfig(name, menus, site.exhibitId !== undefined),
    ]),
  );
  return {
    post,
    elements: open.elements,
    // Marks an element as one the page keeps, or takes the mark back (S-1030); answers with the post as it is then.
    keep: (now: object, elements: readonly PageElement[], elementId: string, name?: string) => {
      site.mark(id, elementId, name);
      return { ...now, ...keptOf(site, id, elements) };
    },
    pageSettings: {},
    widgets,
    categories: [
      { id: "layout", title: t("builder.bp.cat.layout") },
      { id: "basic", title: t("builder.bp.cat.basic") },
      { id: "general", title: t("builder.bp.cat.general") },
      { id: "content", title: t("builder.bp.cat.content") },
      { id: "site", title: t("builder.bp.cat.site") },
      { id: "marketing", title: t("builder.bp.cat.marketing") },
      { id: "oculus", title: "Oculus" },
    ],
    kit: {
      colors: COLOR_ROLES.map((role) => ({
        _id: role,
        title: COLOR_LABELS[role],
        color: look.colors[role],
      })),
      custom_colors: [],
      fonts: (["heading", "body", "mono"] as const).map((use) => ({
        _id: use,
        title: t(`builder.bp.font.${use}`),
        family: FONTS[look.fonts[use]] ?? look.fonts[use],
        weight: "",
      })),
      bp_tablet: 1023,
      bp_mobile: 767,
    },
    // The theme is changed in Site Design, not here.
    canEditKit: false,
    canSaveTemplates: true,
    icons: ICONS,
    fonts: { system: THEME_FONTS, google: [], names: FONTS },
    breakpoints: { tablet: 1023, mobile: 767 },
    devices: ["desktop", "tablet", "mobile"],
    user: open.user,
    dashboard: post.listUrl,
    notes: [],
    saving: savingOf(site, id),
    // An exhibit's page or header saves its draft by itself (S-2950).
    savesItself: site.exhibitId !== undefined || site.inExhibit(id),
    // The ADA lock (T-199f): on unless a system manager turned on Advanced design.
    locked: !open.advanced,
    lockUrl: `/sites/${encodeURIComponent(site.siteId)}/settings`,
    checkElements: open.check,
    publishCheck: { mode: "warn", canOverride: true },
    baseCss: blueprintBaseCss({ asset: assetUrl, editor: true }),
    themeCss: themeCss(look, open.siteCss),
    siteCss: open.siteCss,
    canvasHtmlFor: (post_: { readonly templateType: string }, title: string) =>
      canvasHtml(open.language, post_.templateType, title, open.around),
    aroundCss: open.around?.css ?? "",
    ...(open.plain === undefined ? {} : { plain: open.plain }),
    ...(open.exhibit === undefined ? {} : { exhibit: open.exhibit }),
  };
}
