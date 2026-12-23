/**
 * Oculus's own widgets in Blueprint's panel (T-199d, T-199e): recently
 * added, browse by decade, the collections list, the forms, a header's logo
 * and menu, and `oculus-block`, which holds any block of the simple editor
 * or T-131's builder that has no Blueprint widget yet (a gallery, a map …)
 * so a page keeps it. Each is a block (site-pages.ts), read here from its
 * settings, so today's rules and drawing apply to it unchanged.
 */
import type { SitePageBlock } from "../site-pages.js";
import { SETTING_BLOCKS, WIDGETS } from "./data.js";
import type { Setting, SettingBlock, Settings, WidgetInfo } from "./types.js";

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const headingOf = (s: Settings) => (text(s.heading) ? { heading: text(s.heading) } : {});

const HEADING: Setting = {
  name: "heading",
  type: "text",
  label: "Heading",
  description: "Leave empty for the usual words.",
};

const content = (label: string, ...controls: Setting[]): SettingBlock => ({
  id: "section_content",
  tab: "content",
  label,
  controls,
});

const OWN_BLOCKS: Readonly<Record<string, SettingBlock>> = {
  "recently-added": content("Recently added", HEADING, {
    name: "count",
    type: "number",
    label: "How many to show",
    default: 6,
    min: 1,
    max: 12,
    step: 1,
  }),
  "browse-by-decade": content("Browse by decade", HEADING),
  "collections-list": content("Collections", HEADING),
  "people-list": content("People", HEADING, {
    name: "group",
    type: "text",
    label: "Which group",
    description: "A group's name, such as Archivists. Leave empty for everyone, by group.",
  }),
  "site-form": content(
    "Form",
    {
      name: "kind",
      type: "select",
      label: "Which form",
      default: "contact",
      options: {
        contact: "Contact",
        research_request: "Research request",
        donation_offer: "Donation offer",
      },
    },
    { name: "intro", type: "textarea", label: "Introduction", rows: 4 },
  ),
  "site-search": content("Site search", {
    name: "label",
    type: "text",
    label: "Label",
    description: "Leave empty for the usual words. The box has the advanced search under it.",
  }),
  "site-logo": content("Logo and site name"),
  "nav-menu": content("Menu", {
    name: "menu",
    type: "select",
    label: "Which menu",
    default: "main",
    options: { main: "Main menu", footer: "Footer menu" },
  }),
  "oculus-block": content("Oculus block", { name: "block", type: "block" }),
  "own-style": {
    id: "section_style",
    tab: "style",
    label: "Style",
    controls: [
      {
        name: "align",
        type: "choose",
        label: "Alignment",
        options: {
          left: { title: "Left", icon: "align-left" },
          center: { title: "Center", icon: "align-center" },
          right: { title: "Right", icon: "align-right" },
        },
        selectors: { "{{WRAPPER}}": "text-align: {{VALUE}};" },
        responsive: true,
      },
      {
        name: "heading_color",
        type: "color",
        label: "Heading color",
        selectors: { "{{WRAPPER}} :is(h2, h3)": "color: {{VALUE}};" },
      },
      {
        name: "text_color",
        type: "color",
        label: "Text color",
        selectors: { "{{WRAPPER}}": "color: {{VALUE}};" },
      },
      {
        name: "link_color",
        type: "color",
        label: "Link color",
        selectors: { "{{WRAPPER}} a": "color: {{VALUE}};" },
      },
      {
        name: "text_typography",
        type: "typography",
        label: "Typography",
        selector: "{{WRAPPER}}",
      },
    ],
  },
};

/** The Advanced tab every widget shares, as Blueprint's own have it. */
const SHARED = (WIDGETS.spacer?.sections ?? []).filter((s) => s !== "spacer");

const own = (
  name: string,
  title: string,
  icon: string,
  keywords: readonly string[],
  show = true,
): readonly [string, WidgetInfo] => [
  name,
  {
    title,
    icon,
    type: "widget",
    categories: ["oculus"],
    keywords,
    show,
    sections: [name, "own-style", ...SHARED],
  },
];

export const OCULUS_WIDGETS: Readonly<Record<string, WidgetInfo>> = Object.fromEntries([
  own("recently-added", "Recently Added", "clock", ["new", "latest", "records", "items"]),
  own("browse-by-decade", "Browse by Decade", "calendar", ["years", "dates", "timeline"]),
  own("collections-list", "Collections List", "grid", ["collections", "fonds", "browse"]),
  own("people-list", "People", "users", ["archivists", "volunteers", "staff", "board", "team"]),
  own("site-form", "Form", "form", ["contact", "research request", "donation offer"]),
  own("site-search", "Site Search", "search", ["find", "advanced search", "box"]),
  own("site-logo", "Logo and Site Name", "home", ["brand", "header"], false),
  own("nav-menu", "Menu", "menu", ["navigation", "links", "header"], false),
  own("oculus-block", "Oculus Block", "box", [], false),
]);

/** Every widget there is, Blueprint's and Oculus's own. */
export const ALL_WIDGETS: Readonly<Record<string, WidgetInfo>> = { ...WIDGETS, ...OCULUS_WIDGETS };

export function settingBlock(name: string): SettingBlock | undefined {
  if (Object.hasOwn(OWN_BLOCKS, name)) return OWN_BLOCKS[name];
  return Object.hasOwn(SETTING_BLOCKS, name) ? SETTING_BLOCKS[name] : undefined;
}

/** The widgets that go only in a header or footer. */
export const HEADER_WIDGETS: ReadonlySet<string> = new Set(["site-logo", "nav-menu"]);

/** One of Oculus's own widgets as the block it stands for (its settings already checked). */
export function ownBlock(widgetType: string, s: Settings): SitePageBlock | undefined {
  switch (widgetType) {
    case "recently-added":
      return {
        type: "recent",
        ...headingOf(s),
        count: typeof s.count === "number" ? Math.round(s.count) : 6,
      };
    case "browse-by-decade":
      return { type: "decades", ...headingOf(s) };
    case "collections-list":
      return { type: "collections", ...headingOf(s) };
    case "people-list":
      return {
        type: "personnel",
        ...headingOf(s),
        ...(text(s.group) ? { group: text(s.group) } : {}),
      };
    case "site-form":
      return {
        type: "form",
        kind: s.kind === "research_request" || s.kind === "donation_offer" ? s.kind : "contact",
        ...(text(s.intro) ? { intro: text(s.intro) } : {}),
      };
    case "site-search":
      return { type: "search", ...(text(s.label) ? { label: text(s.label) } : {}) };
    case "oculus-block":
      return s.block as SitePageBlock | undefined;
    default:
      return undefined;
  }
}

/** The widgets of Blueprint's editor a header or footer holds (T-199d): what T-131's holds, and no more. */
export const HEADER_FOOTER_ELEMENTS: ReadonlySet<string> = new Set([
  "site-logo",
  "nav-menu",
  "search-form",
  "heading",
  "text-editor",
  "button-group",
  "icon-list",
  "spacer",
  "divider",
  "oculus-block",
]);
