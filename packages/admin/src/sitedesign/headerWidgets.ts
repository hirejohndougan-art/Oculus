/**
 * A built header's elements as a plain list (T-206a), for Design › Headers
 * and Footers: what is in it in reading order, each moved up or down, taken
 * out or added without opening the page builder. Moving swaps elements
 * between the places the header has, so its rows and columns stay as they
 * are. The main menu is always there (core's `isMainMenu`): it moves, and
 * is never taken out while it is the only one. In an exhibit's own header
 * (T-207d) so does the link back to the main site.
 */
import {
  ALL_WIDGETS,
  isMainMenu,
  isSiteLink,
  type BlueprintPage,
  type PageElement,
  type WidgetElement,
} from "@oculus/core/blueprint";
import { newNodeId } from "@oculus/core/builder";
import { t } from "../i18n";
import { without } from "./exhibits";

/** The most rows a header holds (core's MAX_HEADER_FOOTER_SECTIONS). */
const MAX_ROWS = 4;

export type HeaderAddition = "logo" | "name" | "search" | "text" | "button";

/** The header's elements in reading order. */
export function headerWidgets(page: BlueprintPage): readonly WidgetElement[] {
  const out: WidgetElement[] = [];
  const visit = (elements: readonly PageElement[]) => {
    for (const element of elements) {
      if (element.elType === "widget") out.push(element);
      else visit(element.elements);
    }
  };
  visit(page.elements);
  return out;
}

/** The page with each widget replaced by what `next` gives for it, in order; undefined takes it out. */
function mapWidgets(
  page: BlueprintPage,
  next: (widget: WidgetElement, index: number) => WidgetElement | undefined,
): BlueprintPage {
  let index = 0;
  const visit = (elements: readonly PageElement[]): PageElement[] =>
    elements.flatMap((element) => {
      if (element.elType === "widget") {
        const now = next(element, index);
        index += 1;
        return now === undefined ? [] : [now];
      }
      return [{ ...element, elements: visit(element.elements) } as PageElement];
    });
  return { ...page, elements: visit(page.elements) as unknown as BlueprintPage["elements"] };
}

/** One moved from place `from` to place `to`; those between shift by one. */
export function moveWidget(page: BlueprintPage, from: number, to: number): BlueprintPage {
  const widgets = [...headerWidgets(page)];
  const [moved] = widgets.splice(from, 1);
  if (moved === undefined || to < 0 || to > widgets.length) return page;
  widgets.splice(to, 0, moved);
  return mapWidgets(page, (_widget, index) => widgets[index]);
}

const holds = (element: PageElement): boolean =>
  element.elType === "widget" || element.elements.some((child) => holds(child));

/** One taken out, and the row it leaves empty with it; the only main menu stays. */
export function removeWidget(page: BlueprintPage, id: string): BlueprintPage {
  if (isLockedWidget(page, id)) return page;
  const left = mapWidgets(page, (widget) => (widget.id === id ? undefined : widget));
  return { ...left, elements: left.elements.filter((row) => holds(row)) };
}

/** Whether this is the header's only main menu, or an exhibit's only link back to the main site. */
export function isLockedWidget(page: BlueprintPage, id: string): boolean {
  return [isMainMenu, isSiteLink].some((is) => {
    const those = headerWidgets(page).filter((w) => is(w));
    return those.length === 1 && those[0]?.id === id;
  });
}

function idsOf(elements: readonly PageElement[], ids = new Set<string>()): Set<string> {
  for (const element of elements) {
    ids.add(element.id);
    if (element.elType !== "widget") idsOf(element.elements, ids);
  }
  return ids;
}

/** An element at the end of the header (the logo first), in a row of its own while there is room for one. */
export function addWidget(
  page: BlueprintPage,
  widget: Pick<WidgetElement, "widgetType" | "settings">,
  first = false,
): BlueprintPage {
  const taken = idsOf(page.elements);
  const newId = () => {
    const id = newNodeId(Math.random, taken);
    taken.add(id);
    return id;
  };
  const added: WidgetElement = { id: newId(), elType: "widget", ...widget };
  if (page.elements.length < MAX_ROWS) {
    // As wide, and with the space around it, as the rows a header starts with.
    const side = { right: 20, left: 20, unit: "px", linked: false } as const;
    const row = {
      id: newId(),
      elType: "section" as const,
      settings: { gap: "no", padding: { ...side, top: first ? 16 : "", bottom: first ? "" : 16 } },
      elements: [
        {
          id: newId(),
          elType: "column" as const,
          settings: { _column_size: 100, _inline_size: 100 },
          elements: [added],
        },
      ],
    };
    return { ...page, elements: first ? [row, ...page.elements] : [...page.elements, row] };
  }
  let placed = false;
  // Beside the last element (or before the first).
  const target = headerWidgets(page).at(first ? 0 : -1)?.id;
  const visit = (elements: readonly PageElement[]): PageElement[] =>
    elements.flatMap((element) => {
      if (element.elType !== "widget")
        return [{ ...element, elements: visit(element.elements) } as PageElement];
      if (placed || element.id !== target) return [element];
      placed = true;
      return first ? [added, element] : [element, added];
    });
  return { ...page, elements: visit(page.elements) as unknown as BlueprintPage["elements"] };
}

const paragraph = (text: string) => [{ type: "paragraph", runs: [{ text }] }];

/** What each "Add" button adds. */
export function additionOf(kind: HeaderAddition): Pick<WidgetElement, "widgetType" | "settings"> {
  switch (kind) {
    case "logo":
      return { widgetType: "site-logo", settings: {} };
    case "name":
      return { widgetType: "site-title", settings: {} };
    case "search":
      return { widgetType: "search-form", settings: { button: "text" } };
    case "text":
      return {
        widgetType: "text-editor",
        settings: { editor: paragraph(t("admin.sitedesign.header.new_text")) },
      };
    case "button":
      return {
        widgetType: "button-group",
        settings: {
          buttons: [
            {
              _id: "b1",
              text: t("admin.sitedesign.header.new_button"),
              link: { link: { type: "home" } },
              variant: "primary",
            },
          ],
        },
      };
  }
}

type Loose = Readonly<Record<string, unknown>>;

/** The plain words of a heading, a link back, a one-paragraph text or a one-button element; undefined for the rest. */
export function wordsOf(widget: WidgetElement): string | undefined {
  const s = widget.settings;
  if (widget.widgetType === "heading") return typeof s.title === "string" ? s.title : undefined;
  if (isSiteLink(widget)) return typeof s.label === "string" ? s.label : "";
  if (widget.widgetType === "text-editor") {
    const blocks = Array.isArray(s.editor) ? (s.editor as readonly Loose[]) : [];
    const runs = blocks[0]?.runs;
    const run = Array.isArray(runs) ? (runs as readonly Loose[]) : [];
    const only = blocks.length === 1 && blocks[0]?.type === "paragraph" && run.length === 1;
    const text = only ? run[0]?.text : undefined;
    return typeof text === "string" && Object.keys(run[0] ?? {}).length === 1 ? text : undefined;
  }
  if (widget.widgetType === "button-group") {
    const buttons = Array.isArray(s.buttons) ? (s.buttons as readonly Loose[]) : [];
    const text = buttons.length === 1 ? buttons[0]?.text : undefined;
    return typeof text === "string" ? text : undefined;
  }
  return undefined;
}

/** The header with one element's words changed. */
export function withWords(page: BlueprintPage, id: string, words: string): BlueprintPage {
  return mapWidgets(page, (widget) => {
    if (widget.id !== id) return widget;
    const s = widget.settings;
    const settings =
      widget.widgetType === "heading"
        ? { ...s, title: words }
        : isSiteLink(widget)
          ? // With no words of its own it says "Back to" and the site's name.
            {
              ...without(s, "label"),
              ...(words.trim() === "" ? {} : { label: words }),
            }
          : widget.widgetType === "text-editor"
            ? { ...s, editor: paragraph(words) }
            : {
                ...s,
                buttons: (s.buttons as readonly Loose[]).map((b) => ({ ...b, text: words })),
              };
    return { ...widget, settings };
  });
}

/** What the list calls an element. */
export function nameOfWidget(
  widget: WidgetElement,
  menus: readonly { readonly id: string; readonly name: string }[] = [],
  /** An exhibit's own header: its name and menu are the exhibit's. */
  inExhibit = false,
): string {
  if (inExhibit && isMainMenu(widget)) return t("exhibit.header.menu");
  if (inExhibit && widget.widgetType === "site-logo") return t("exhibit.header.name");
  if (isSiteLink(widget)) return t("exhibit.header.back");
  if (isMainMenu(widget)) return t("admin.sitedesign.menus_tab.main_menu");
  if (widget.widgetType === "nav-menu") {
    if (widget.settings.menu === "footer") return t("admin.sitedesign.menus_tab.footer_menu");
    const menu = menus.find((m) => m.id === widget.settings.menu);
    return menu === undefined
      ? t("admin.sitedesign.header.menu_gone")
      : t("admin.sitedesign.header.menu_named", { name: menu.name });
  }
  if (widget.widgetType === "site-logo") return t("admin.sitedesign.header.logo_and_name");
  if (widget.widgetType === "text-editor") return t("admin.sitedesign.header.text");
  return ALL_WIDGETS[widget.widgetType]?.title ?? widget.widgetType;
}
