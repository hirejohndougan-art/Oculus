/**
 * The main menu a header always has (T-206a, D-1040; John, 2026-12-25: "the
 * menu for the site or the exhibit must always be present"). Its element can
 * be moved and restyled anywhere in the header, never removed or hidden from
 * everyone: the editor refuses it, and a header saved without one (through
 * the API or the Claude connector, or drafted before this rule) gets it back
 * where the standard header has it, beside the logo and site name. A header
 * with two main menus may lose one. Safe in a browser.
 */
import type {
  BlueprintPage,
  BoxElement,
  ColumnElement,
  PageElement,
  SectionElement,
  WidgetElement,
} from "./types.js";
import { pageElements } from "./walk.js";
import type { PageLayout, SectionNode, WidgetNode } from "../builder-layout.js";

/** Whether an element shows anything: a widget, or a box with one somewhere in it. */
function holdsSomething(element: PageElement): boolean {
  return element.elType === "widget" || element.elements.some(holdsSomething);
}

/** Whether no visitor sees an element: hidden on the live site, or on every kind of screen. */
function hiddenFromAll({ settings }: PageElement): boolean {
  return (
    settings._draft === "yes" ||
    ["_hide_desktop", "_hide_tablet", "_hide_mobile"].every((key) => settings[key] === "yes")
  );
}

/** The elements visitors can see something of, by ID: none that is empty, hidden, or inside one that is. */
export function shownElements(elements: readonly PageElement[]): ReadonlySet<string> {
  const ids = new Set<string>();
  const visit = (list: readonly PageElement[]): void => {
    for (const element of list) {
      if (hiddenFromAll(element) || !holdsSomething(element)) continue;
      ids.add(element.id);
      if (element.elType !== "widget") visit(element.elements);
    }
  };
  visit(elements);
  return ids;
}

/** Which menu a menu element shows; one that names none shows the main menu. */
const menuOf = ({ settings }: PageElement): string =>
  typeof settings.menu === "string" && settings.menu !== "" ? settings.menu : "main";

/** Whether an element draws the main menu (a menu that names none is the main one). */
export function isMainMenu(element: PageElement): boolean {
  if (element.elType !== "widget") return false;
  if (element.widgetType === "nav-menu") return menuOf(element) === "main";
  const block = element.settings.block as { type?: unknown; menu?: unknown } | undefined;
  return element.widgetType === "oculus-block" && block?.type === "menu" && block.menu === "main";
}

/** Whether visitors see the main menu in a header built with the page builder. */
export function hasMainMenu(page: BlueprintPage): boolean {
  const shown = shownElements(page.elements);
  return [...pageElements(page.elements)].some((el) => shown.has(el.id) && isMainMenu(el));
}

/**
 * How a header's secondary menus fold on a phone (T-206c): into the main
 * menu's Menu button, when phones show one, in reading order and each once.
 * One hidden on phones isn't there either.
 */
export function headerMenus(page: BlueprintPage): {
  readonly folds: boolean;
  readonly secondary: readonly string[];
} {
  const secondary = new Set<string>();
  let folds = false;
  const visit = (elements: readonly PageElement[]): void => {
    for (const element of elements) {
      if (element.settings._draft === "yes" || element.settings._hide_mobile === "yes") continue;
      if (element.elType !== "widget") visit(element.elements);
      else if (isMainMenu(element)) folds = true;
      else if (element.widgetType === "nav-menu" && menuOf(element) !== "footer")
        secondary.add(menuOf(element));
    }
  };
  visit(page.elements);
  return { folds, secondary: [...secondary] };
}

/** An ID nothing here has: letters and digits, eight at most. */
function freeId(taken: ReadonlySet<string>): string {
  if (!taken.has("mainmenu")) return "mainmenu";
  let n = 1;
  while (taken.has(`menu${String(n).padStart(4, "0")}`)) n += 1;
  return `menu${String(n).padStart(4, "0")}`;
}

/**
 * A built header with its main menu: itself when visitors see one, else a
 * copy with one put back after the logo and site name, or, in a header with
 * neither, first in its first part.
 */
export function withMainMenu(page: BlueprintPage): BlueprintPage {
  if (hasMainMenu(page)) return page;
  const all = [...pageElements(page.elements)];
  const taken = new Set(all.map((el) => el.id));
  const id = freeId(taken);
  const menu: WidgetElement = {
    id,
    elType: "widget",
    widgetType: "nav-menu",
    settings: { menu: "main" },
  };
  const shown = shownElements(page.elements);
  const logo = all.find((el) => el.elType === "widget" && el.widgetType === "site-logo");
  return withWidget(page, menu, logo !== undefined && shown.has(logo.id) ? logo.id : undefined);
}

/**
 * A header with one more widget (its ID nothing else's): right after the
 * element `after`, or, with none, first in its first part.
 */
function withWidget(
  page: BlueprintPage,
  widget: WidgetElement,
  after: string | undefined,
): BlueprintPage {
  const taken = new Set([...pageElements(page.elements)].map((el) => el.id));
  const placed = { done: false };
  const visit = (element: PageElement): PageElement => {
    if (placed.done || element.elType === "widget" || hiddenFromAll(element)) return element;
    if (element.elType === "section") {
      const elements = element.elements.map((el) => visit(el) as ColumnElement);
      return { ...element, elements };
    }
    const at =
      after === undefined ? 0 : element.elements.findIndex((child) => child.id === after) + 1;
    if (after === undefined || at > 0) {
      placed.done = true;
      return { ...element, elements: element.elements.toSpliced(at, 0, widget as never) } as
        BoxElement | ColumnElement;
    }
    return { ...element, elements: element.elements.map((el) => visit(el)) } as
      BoxElement | ColumnElement;
  };
  const elements = page.elements.map((el) => visit(el) as SectionElement | BoxElement);
  if (placed.done) return { ...page, elements };
  const box: BoxElement = {
    id: freeId(new Set([...taken, widget.id])),
    elType: "container",
    settings: {},
    elements: [widget],
  };
  return { ...page, elements: [box, ...page.elements] };
}

/** Whether an element is an exhibit's link back to the main site (T-207c). */
export function isSiteLink(element: PageElement): boolean {
  return element.elType === "widget" && element.widgetType === "site-link";
}

/**
 * An exhibit's header with its link back to the main site (T-207c, D-1052;
 * John, 2026-12-25: every exhibit header has one, "it can be moved and
 * reworded, not removed"): itself when visitors see one, else a copy with
 * one put back first in its first part.
 */
export function withSiteLink(page: BlueprintPage): BlueprintPage {
  const shown = shownElements(page.elements);
  const all = [...pageElements(page.elements)];
  if (all.some((el) => shown.has(el.id) && isSiteLink(el))) return page;
  const taken = new Set(all.map((el) => el.id));
  const id = taken.has("sitelink") ? freeId(new Set([...taken, "mainmenu"])) : "sitelink";
  return withWidget(
    page,
    { id, elType: "widget", widgetType: "site-link", settings: {} },
    undefined,
  );
}

/** A site's header as an exhibit starts with it: without the site's own secondary menus, which stay the site's. */
export function withoutSecondaryMenus(page: BlueprintPage): BlueprintPage {
  const isOther = (element: PageElement) =>
    element.elType === "widget" &&
    element.widgetType === "nav-menu" &&
    !["main", "footer"].includes(menuOf(element));
  const visit = (element: PageElement): PageElement =>
    element.elType === "widget"
      ? element
      : ({
          ...element,
          elements: element.elements.filter((el) => !isOther(el)).map(visit),
        } as PageElement);
  return { ...page, elements: page.elements.map((el) => visit(el) as SectionElement | BoxElement) };
}

/** The same for a header saved as a layout of T-131's builder. */
export function layoutWithMainMenu(layout: PageLayout): PageLayout {
  const everywhere = ["desktop", "tablet", "phone"] as const;
  const ids = new Set<string>();
  const found: { menu: boolean; logo?: string } = { menu: false };
  const look = (node: LayoutLike, hidden: boolean): void => {
    ids.add(node.id);
    const gone = hidden || everywhere.every((d) => node.style?.hide?.includes(d) === true);
    if (node.kind !== "widget") {
      for (const child of node.children ?? []) look(child, gone);
      return;
    }
    if (gone) return;
    if (node.widget === "menu" && node.settings?.menu === "main") found.menu = true;
    if (node.widget === "logo") found.logo ??= node.id;
  };
  for (const section of layout.sections) look(section, false);
  if (found.menu) return layout;
  const beside = found.logo;
  const id = freeId(ids);
  const menu: WidgetNode = { id, kind: "widget", widget: "menu", settings: { menu: "main" } };
  const put = (node: LayoutLike): LayoutLike => {
    if (node.children === undefined) return node;
    const at = node.children.findIndex((child) => child.id === beside);
    return at < 0
      ? { ...node, children: node.children.map(put) }
      : { ...node, children: node.children.toSpliced(at + 1, 0, menu as unknown as LayoutLike) };
  };
  if (beside !== undefined) {
    return { sections: layout.sections.map((s) => put(s as LayoutLike) as unknown as SectionNode) };
  }
  // No logo beside which to put it: a row of its own, first.
  const other = freeId(new Set([...ids, id]));
  const column = freeId(new Set([...ids, id, other]));
  const row: SectionNode = {
    id: other,
    kind: "section",
    children: [{ id: column, kind: "column", span: { desktop: 12 }, children: [menu] }],
  };
  return { sections: [row, ...layout.sections] };
}

interface LayoutLike {
  readonly id: string;
  readonly kind: string;
  readonly widget?: string;
  readonly settings?: Readonly<Record<string, unknown>>;
  readonly style?: { readonly hide?: readonly string[] };
  readonly children?: readonly LayoutLike[];
}
