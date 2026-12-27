/**
 * Moves a page from today's builder (T-131, D-247) into Blueprint's format
 * (T-199d, D-634), looking as it did: every section, column, box and widget
 * keeps its place, words, links, pictures and styles. A widget Blueprint has
 * no match for yet is kept whole in an `oculus-block`. The result is checked
 * like any page before it is stored, and the old layout is kept as a revision.
 */
import {
  SIZE_SCALE,
  SPACE_SCALE,
  customLengthPx,
  isColorRole,
  type BoxNode,
  type ColumnNode,
  type NodeStyle,
  type PageLayout,
  type SectionNode,
  type SizeStep,
  type SpaceStep,
  type StyleValues,
  type WidgetNode,
} from "../builder-layout.js";
import type { Panel, Picture } from "../builder-blocks.js";
import type { RichBlock } from "../rich-text.js";
import type { MenuItem, MenuLink } from "../site-menus.js";
import { DEVICES, deviceKey, widgetSettings } from "./settings.js";
import type {
  BlueprintPage,
  BoxElement,
  ColumnElement,
  SectionElement,
  WidgetElement,
} from "./types.js";
import { isPlainObject } from "../issues.js";
import { isTourWay } from "../tour-route.js";

/** The theme values today's styles are read with. */
export interface ConvertTheme {
  /** The theme's spacing as a factor (compact, regular, roomy). */
  readonly spacing: number;
  readonly corner: number;
  readonly borderWidth: number;
}

type Draft = Record<string, unknown>;
type OldDevice = "desktop" | "tablet" | "phone";
const NEW_DEVICE = { desktop: "desktop", tablet: "tablet", phone: "mobile" } as const;
const OLD_DEVICES: readonly OldDevice[] = ["desktop", "tablet", "phone"];

/** Where a kind of element keeps each style: the setting's name, or none when it has no such style. */
interface StylePlaces {
  readonly color?: string;
  readonly typography?: string;
  readonly align?: string;
  readonly background: string;
  readonly padding: string;
  readonly margin: string;
  readonly border: string;
  readonly radius: string;
}
const HOLDER: StylePlaces = {
  color: "text_color",
  align: "text_align",
  background: "background",
  padding: "padding",
  margin: "margin",
  border: "border",
  radius: "border_radius",
};
const WIDGET: StylePlaces = {
  color: "text_color",
  typography: "text_typography",
  align: "align",
  background: "_background",
  padding: "_padding",
  margin: "_margin",
  border: "_border",
  radius: "_border_radius",
};
const PLACES: Readonly<Record<string, StylePlaces>> = {
  heading: { ...WIDGET, color: "title_color", typography: "title_typography" },
  image: { ...WIDGET, color: "caption_color", typography: "caption_typography" },
  "button-group": { ...WIDGET, color: "btn_text_color", typography: "btn_text_typography" },
  "search-form": { ...WIDGET, color: "label_color", typography: "label_typography" },
};

const round = (n: number) => Math.round(n * 1000) / 1000;
const rem = (n: number) => ({ size: round(n), unit: "rem" });
const px = (n: number) => ({ size: round(n), unit: "px" });

/** A size in a unit the setting takes (a rem is 16 pixels). */
function sizeFor(widget: string, name: string, value: { size: number; unit: string }) {
  const units = widgetSettings(widget)?.byName.get(name)?.units ?? ["px"];
  if (units.includes(value.unit)) return value;
  return value.unit === "rem" ? px(value.size * 16) : value;
}

const WIDTHS: Readonly<Record<string, number>> = { narrow: 36, text: 44, wide: 62 };
const MIN_HEIGHTS: Readonly<Record<string, number>> = { short: 12, medium: 24, tall: 36 };
const ALIGN: Readonly<Record<string, string>> = { start: "left", center: "center", end: "right" };

function styleSettings(
  name: string,
  style: NodeStyle | undefined,
  theme: ConvertTheme,
  places: StylePlaces,
): Draft {
  const out: Draft = {};
  if (!style) return out;
  const known = widgetSettings(name);
  const has = (setting: string | undefined): setting is string =>
    setting !== undefined && known?.byName.has(setting) === true;
  const color = (v: string) => (isColorRole(v) ? `globals/${v}` : v);
  const space = (v: string) => {
    if (Object.hasOwn(SPACE_SCALE, v)) return rem(SPACE_SCALE[v as SpaceStep] * theme.spacing);
    return px(customLengthPx(v) ?? 0);
  };
  const merge = (setting: string, values: Draft) => {
    out[setting] = { ...(out[setting] as Draft | undefined), ...values };
  };
  /** One group of sides in one unit: `rem` steps and `px` values can be mixed on an element. */
  const sides = (
    setting: string,
    d: string,
    values: Readonly<Record<string, string | undefined>>,
  ) => {
    const given = Object.entries(values).flatMap(([side, v]) =>
      v === undefined ? [] : [[side, space(v)] as const],
    );
    if (given.length === 0 || !has(setting)) return;
    const wider = d === "mobile" ? (out[`${setting}_tablet`] ?? out[setting]) : out[setting];
    const before = d === "desktop" ? {} : ((wider as Draft | undefined) ?? {});
    const asPx = Object.fromEntries(
      given.map(([side, v]) => [side, v.unit === "rem" ? round(v.size * 16) : v.size]),
    );
    out[deviceKey(setting, d)] = {
      top: "",
      right: "",
      bottom: "",
      left: "",
      ...before,
      ...asPx,
      unit: "px",
      linked: false,
    };
  };
  for (const old of OLD_DEVICES) {
    const v: StyleValues = style[old] ?? {};
    const d = NEW_DEVICE[old];
    // Blueprint keeps one colour, font, weight and border for every device: the desktop's.
    if (old === "desktop") {
      if (v.color && has(places.color)) out[places.color] = color(v.color);
      if (v.color && has("heading_color")) out.heading_color = color(v.color);
      if (v.background) merge(places.background, { type: "classic", color: color(v.background) });
      if (has(places.typography)) {
        if (v.font) merge(places.typography, { global: v.font });
        if (v.weight) merge(places.typography, { weight: v.weight === "bold" ? "700" : "400" });
      }
      if (v.border === "theme")
        out[places.border] = {
          style: "solid",
          width: allSides(Math.max(1, Math.min(4, theme.borderWidth))),
          color: "globals/border",
        };
      else if (v.border === "none") out[places.border] = { style: "none" };
    }
    if (v.size && has(places.typography)) {
      const size = Object.hasOwn(SIZE_SCALE, v.size)
        ? rem(SIZE_SCALE[v.size as SizeStep])
        : px(customLengthPx(v.size) ?? 16);
      merge(places.typography, { [deviceKey("size", d)]: size });
    }
    if (v.align && has(places.align)) out[deviceKey(places.align, d)] = ALIGN[v.align];
    if (v.corner) {
      const corner = { none: 0, theme: Math.max(0, Math.min(12, theme.corner)), round: 24 }[
        v.corner
      ];
      if (corner !== undefined) out[deviceKey(places.radius, d)] = allSides(corner);
    }
    sides(places.padding, d, {
      top: v.paddingTop,
      right: v.paddingEnd,
      bottom: v.paddingBottom,
      left: v.paddingStart,
    });
    sides(places.margin, d, { top: v.marginTop, bottom: v.marginBottom });
    if (v.width) {
      const width = Object.hasOwn(WIDTHS, v.width)
        ? rem(WIDTHS[v.width] ?? 0)
        : px(customLengthPx(v.width) ?? 0);
      widthSettings(out, name, d, v.width === "full" ? undefined : width);
    }
    const tall = v.minHeight === undefined ? undefined : MIN_HEIGHTS[v.minHeight];
    if (tall !== undefined && has("min_height")) {
      if (name === "section") out.height = "min";
      out[deviceKey("min_height", d)] = sizeFor(name, "min_height", rem(tall));
    }
  }
  for (const old of style.hide ?? []) out[`_hide_${NEW_DEVICE[old]}`] = "yes";
  return out;
}

const allSides = (n: number) => ({
  top: n,
  right: n,
  bottom: n,
  left: n,
  unit: "px",
  linked: true,
});

/** A narrower element, in the middle as it was. */
function widthSettings(
  out: Draft,
  name: string,
  d: string,
  width: { size: number; unit: string } | undefined,
): void {
  if (name === "column") return; // A column's width is its share of the row.
  if (name === "section" || name === "container") {
    const setting = name === "section" ? "width" : "boxed_width";
    if (width) {
      out.content_width = "boxed";
      out[deviceKey(setting, d)] = sizeFor(name, setting, width);
    } else if (d === "desktop") out.content_width = "full";
    return;
  }
  out[deviceKey("_width", d)] = width ? "custom" : "full";
  if (width) {
    out[deviceKey("_width_custom", d)] = width;
    out[deviceKey("_align_self", d)] = "center";
  }
}

const paragraphs = (list: readonly string[]): readonly RichBlock[] =>
  list.map((text) => ({ type: "paragraph", runs: [{ text }] }));

/** A widget's own settings, and which Blueprint widget it becomes. */
function widgetContent(node: WidgetNode): readonly [string, Draft] {
  const s = node.settings;
  const text = (key: string) => s[key] as string | undefined;
  const heading = text("heading") === undefined ? {} : { heading: text("heading") };
  switch (node.widget) {
    case "heading":
      return ["heading", { title: s.text, tag: s.level === 3 ? "h3" : "h2" }];
    case "text":
      return ["text-editor", { editor: paragraphs(s.paragraphs as readonly string[]) }];
    case "richtext":
      return ["text-editor", { editor: s.content }];
    case "image":
    case "media": {
      const alt = text("description") ?? "";
      const picture = node.widget === "image" ? { recordId: s.recordId } : { mediaId: s.mediaId };
      const caption = text("caption");
      return [
        "image",
        {
          image: { ...picture, alt },
          ...(caption === undefined ? {} : { caption_source: "custom", caption }),
        },
      ];
    }
    case "links":
      // A bulleted list of links, as it was; the words and links edited as any text.
      return [
        "text-editor",
        {
          editor: [
            {
              type: "list",
              ordered: false,
              items: (s.items as readonly MenuItem[]).map((item) => [
                { text: item.label, link: item.link },
              ]),
            },
          ] satisfies readonly RichBlock[],
        },
      ];
    case "button":
      return [
        "button-group",
        {
          buttons: [
            {
              _id: "b1",
              text: s.label,
              link: { link: s.link as MenuLink },
              variant: s.look === "secondary" ? "outline" : "primary",
            },
          ],
        },
      ];
    case "search":
      return ["site-search", labelOf(text("label"))];
    case "sitesearch":
      return ["search-form", { button: "text", ...labelOf(text("label")) }];
    case "recent":
      return ["recently-added", { ...heading, count: s.count }];
    case "decades":
      return ["browse-by-decade", heading];
    case "collections":
      return ["collections-list", heading];
    case "personnel":
      return [
        "people-list",
        { ...heading, ...(text("group") === undefined ? {} : { group: text("group") }) },
      ];
    case "random":
      return ["random-items", { ...heading, count: s.count, kind: text("kind") ?? "" }];
    case "departures":
      return ["arrivals-board", { ...heading, count: s.count }];
    case "facets":
      return ["browse-facets", heading];
    case "recordmap":
      return [
        "records-map",
        { ...heading, ...(s.linkedPlaces === true ? { linked_places: "yes" } : {}) },
      ];
    case "map":
      return [
        "places-map",
        {
          ...heading,
          places: recordList(s.places, "place"),
          ...(isPlainObject(s.tour) && isTourWay(s.tour.by)
            ? {
                tour: s.tour.by,
                ...(typeof s.tour.route === "string" ? { route: s.tour.route } : {}),
              }
            : {}),
        },
      ];
    case "filmstrip":
      return ["filmstrip", { ...heading, frames: recordList(s.frames, "record") }];
    case "items":
      return ["collection-items", { collection: recordLink(s.recordId), count: s.count }];
    case "tree":
      return ["collection-outline", { collection: recordLink(s.recordId) }];
    case "video":
      return [
        "video",
        {
          address:
            s.provider === "vimeo"
              ? `https://vimeo.com/${String(s.videoId)}`
              : `https://www.youtube.com/watch?v=${String(s.videoId)}`,
          title: s.title,
          ...(s.transcript === undefined ? {} : { transcript: { link: s.transcript } }),
        },
      ];
    case "recordfiles":
      return [
        s.show === "download" ? "file-download" : "recording",
        { ...heading, record: recordLink(s.recordId) },
      ];
    case "institution":
      return ["visiting-details", { ...heading, institution: recordLink(s.recordId) }];
    case "featured":
      return [
        "featured-record",
        { record: recordLink(s.recordId), alt: s.description, ...given("caption", s.caption) },
      ];
    case "postcard":
      return [
        "postcard",
        { record: recordLink(s.recordId), alt: s.description, ...given("message", s.message) },
      ];
    case "form":
      return ["site-form", { kind: s.kind, ...(s.intro === undefined ? {} : { intro: s.intro }) }];
    // A pack's questions, tabs, gallery, icon list and banner (S-727), in
    // Blueprint's own widgets, so they are edited there.
    case "accordion":
      return [
        "accordion",
        {
          items: panelsOf(s.items, "a"),
          // Each panel opens by itself, and all start closed, as they were.
          title_tag: "h3",
          behavior: "multiple",
          first_open: "",
        },
      ];
    case "tabs":
      return ["tabs", { tabs: panelsOf(s.items, "t") }];
    case "gallery":
      return [
        "gallery",
        {
          gallery: (s.items as readonly Picture[]).map((p, i) => ({
            _id: `g${String(i + 1)}`,
            image: pictureOf(p),
            ...given("caption", p.caption),
          })),
          caption: "caption",
        },
      ];
    case "icons":
      return [
        "icon-list",
        {
          items: (s.items as readonly { readonly icon: string; readonly text: string }[]).map(
            (item, i) => ({
              _id: `i${String(i + 1)}`,
              text: item.text,
              icon: nearestIcon(item.icon),
            }),
          ),
        },
      ];
    case "hero": {
      const picture = s.picture as Picture;
      // A caption has no place in the banner: kept whole as it was.
      if (picture.caption !== undefined) break;
      const button = s.button as MenuItem | undefined;
      return [
        "call-to-action",
        {
          skin: "cover",
          bg_image: pictureOf(picture),
          title: s.heading,
          description: text("text") ?? "",
          button_text: button?.label ?? "",
          ...(button === undefined ? {} : { link: { link: button.link } }),
        },
      ];
    }
    case "logo":
      return ["site-logo", {}];
    case "menu":
      return ["nav-menu", { menu: s.menu }];
    case "divider":
      return ["divider", {}];
    default:
      break;
  }
  return ["oculus-block", { block: { ...s, type: node.widget } }];
}

/** Panels of questions or tabs, each its title and its paragraphs as formatted text. */
const panelsOf = (items: unknown, prefix: string) =>
  (items as readonly Panel[]).map((panel, i) => ({
    _id: `${prefix}${String(i + 1)}`,
    title: panel.title,
    content: paragraphs(panel.paragraphs),
  }));

/** A picture as an image setting holds it: its record or media file, and its description. */
const pictureOf = (p: Picture) => ({
  ...("recordId" in p ? { recordId: p.recordId } : { mediaId: p.mediaId }),
  alt: p.description,
});

/**
 * The builder's line icon nearest an artifact icon (S-727): Blueprint's icon
 * list draws its own icons, not the artifact drawings, so a few that mean the
 * same thing are matched and the rest become a tick.
 */
const ICON_MATCHES: Readonly<Record<string, string>> = {
  book: "book",
  yearbook: "book",
  atlas: "book",
  calendar: "calendar",
  folder: "folder",
  "archive-box": "archive",
  globe: "globe",
  map: "map-pin",
  laptop: "laptop",
  truck: "truck",
  house: "home",
  telephone: "phone",
  letter: "mail",
  envelope: "mail",
  photograph: "camera",
  "box-camera": "camera",
  "photo-album": "album",
  "movie-camera": "video",
  "film-reel": "video",
  "sheet-music": "music",
  "vinyl-record": "music",
  microphone: "audio",
  key: "lock",
  padlock: "lock",
  "light-bulb": "lightbulb",
  teacup: "coffee",
  "coffee-pot": "coffee",
  medal: "trophy",
  "mantel-clock": "clock",
  "pocket-watch": "clock",
  courthouse: "building",
  "bank-building": "building",
  school: "building",
  church: "building",
  ticket: "tag",
  "printing-press": "printer",
  "catalog-card": "id-card",
  newspaper: "file",
  deed: "file",
  certificate: "file",
};
const nearestIcon = (icon: string) =>
  Object.hasOwn(ICON_MATCHES, icon) ? (ICON_MATCHES[icon] ?? "check") : "check";

const recordLink = (recordId: unknown) => ({
  link: { type: "record", recordId: recordId as string } satisfies MenuLink,
});
const recordList = (list: unknown, field: string) =>
  (list as readonly { readonly recordId: string }[]).map((one, i) => ({
    _id: `r${String(i + 1)}`,
    [field]: recordLink(one.recordId),
  }));
const given = (name: string, value: unknown) => (value === undefined ? {} : { [name]: value });
const labelOf = (label: string | undefined) => (label === undefined ? {} : { label });

/**
 * The room today's pages have round them, which Blueprint's sections (that
 * reach the window's edges) have to hold themselves: at the sides of every
 * section, under a page's last, and above and below a header.
 */
function withEdges(settings: Draft, room: Readonly<Record<string, number>>): Draft {
  const out = { ...settings };
  if (Object.keys(room).length === 0) return out;
  for (const d of DEVICES) {
    const name = deviceKey("padding", d);
    const own = out[name] as Draft | undefined;
    if (d !== "desktop" && own === undefined) continue;
    const given = Object.fromEntries(
      Object.entries(room).filter(([side]) => own === undefined || own[side] === ""),
    );
    out[name] = {
      top: "",
      right: "",
      bottom: "",
      left: "",
      ...own,
      ...given,
      unit: "px",
      linked: false,
    };
  }
  return out;
}

export function convertLayout(
  layout: PageLayout,
  theme: ConvertTheme,
  place: "page" | "header" | "footer" = "page",
): BlueprintPage {
  const roomFor = (i: number): Readonly<Record<string, number>> => {
    const last = i === layout.sections.length - 1;
    // The footer's own frame has its room already.
    if (place === "footer") return {};
    return {
      right: 20,
      left: 20,
      ...(place === "header" && i === 0 ? { top: 16 } : {}),
      ...(last ? { bottom: place === "header" ? 16 : 32 } : {}),
    };
  };
  const widget = (node: WidgetNode): WidgetElement | BoxElement => {
    if (node.widget === "spacer") {
      const step = node.settings.size as SpaceStep;
      const space = sizeFor("spacer", "space", rem(SPACE_SCALE[step] * theme.spacing));
      return {
        id: node.id,
        elType: "widget",
        widgetType: "spacer",
        settings: { space, ...styleSettings("spacer", node.style, theme, WIDGET) },
      };
    }
    const [widgetType, content] = widgetContent(node);
    const heading = node.settings.heading;
    if (widgetType === "gallery" && typeof heading === "string" && heading !== "") {
      // Blueprint's gallery has no heading of its own: the two in a Box, which keeps the style.
      return {
        id: node.id,
        elType: "container",
        settings: {
          gap: rem(SPACE_SCALE["4"] * theme.spacing),
          ...styleSettings("container", node.style, theme, HOLDER),
        },
        elements: [
          {
            id: `${node.id.slice(0, 15)}h`,
            elType: "widget",
            widgetType: "heading",
            settings: { title: heading, tag: "h2" },
          },
          { id: `${node.id.slice(0, 15)}g`, elType: "widget", widgetType, settings: content },
        ],
      };
    }
    const places = PLACES[widgetType] ?? WIDGET;
    return {
      id: node.id,
      elType: "widget",
      widgetType,
      settings: { ...content, ...styleSettings(widgetType, node.style, theme, places) },
    };
  };

  const box = (node: BoxNode): BoxElement => {
    const flows = [
      node.flow.desktop,
      node.flow.tablet ?? node.flow.desktop,
      node.flow.phone ?? node.flow.tablet ?? node.flow.desktop,
    ] as const;
    const columns = [
      node.gridColumns?.desktop ?? 2,
      node.gridColumns?.tablet ?? node.gridColumns?.desktop ?? 2,
      node.gridColumns?.phone ?? node.gridColumns?.tablet ?? node.gridColumns?.desktop ?? 2,
    ] as const;
    const settings: Draft = {};
    if (flows.includes("grid")) {
      // Blueprint's Box is a grid on every device or none: a row or column is a grid of all or one.
      settings.display = "grid";
      DEVICES.forEach((d, i) => {
        settings[deviceKey("grid_columns", d)] =
          flows[i] === "grid"
            ? columns[i]
            : flows[i] === "row"
              ? Math.max(1, Math.min(24, node.children.length))
              : 1;
      });
    } else {
      DEVICES.forEach((d, i) => {
        settings[deviceKey("flex_direction", d)] = flows[i];
      });
      if (node.wrap) settings.flex_wrap = "wrap";
    }
    settings.gap = rem(SPACE_SCALE[node.gap ?? "4"] * theme.spacing);
    const flex = (v: string) => (v === "start" || v === "end" ? `flex-${v}` : v);
    if (node.align) settings.align_items = flex(node.align);
    if (node.justify)
      settings.justify_content = node.justify === "between" ? "space-between" : flex(node.justify);
    return {
      id: node.id,
      elType: "container",
      settings: { ...settings, ...styleSettings("container", node.style, theme, HOLDER) },
      elements: node.children.map((c) => (c.kind === "box" ? box(c) : widget(c))),
    };
  };

  const column = (node: ColumnNode): ColumnElement => {
    const share = (span: number) => round((span / 12) * 100);
    const settings: Draft = {
      _column_size: share(node.span.desktop),
      _inline_size: share(node.span.desktop),
    };
    if (node.span.tablet !== undefined) settings._inline_size_tablet = share(node.span.tablet);
    if (node.span.phone !== undefined) settings._inline_size_mobile = share(node.span.phone);
    return {
      id: node.id,
      elType: "column",
      settings: { ...settings, ...styleSettings("column", node.style, theme, HOLDER) },
      elements: node.children.map((c) => (c.kind === "box" ? box(c) : widget(c))),
    };
  };

  const section = (node: SectionNode, i: number): SectionElement => ({
    id: node.id,
    elType: "section",
    settings: withEdges(
      {
        ...(node.children.length > 1
          ? { gap: "custom", gap_custom: rem(0.75 * theme.spacing) }
          : { gap: "no" }),
        ...styleSettings("section", node.style, theme, HOLDER),
      },
      roomFor(i),
    ),
    elements: node.children.map(column),
  });

  return { v: 1, elements: layout.sections.map(section) };
}
