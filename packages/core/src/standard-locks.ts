/**
 * What the standard pages of a site's own always keep, on pages a site made
 * itself (S-1030, D-1120). A page Oculus starts has its locks from the first
 * day (T-205b); a site's own About, Contact or Collections page has none,
 * and nothing says which of its elements is which. So:
 *
 * - **what is certain is kept without a lock:** a Contact page that shows the
 *   contact form, and a Collections page that shows the collection cards,
 *   must go on showing one, wherever it is and however the page is built.
 *   Nothing is stored for it, and a page without one is held to nothing;
 * - **the rest a manager marks** in the page editor, by these names, as
 *   ordinary locks (`SitePage.locks`). Nothing is ever guessed.
 *
 * Loaded by the admin too, so no check of a stored document is here. Pure.
 */
import type { PageElement } from "./blueprint/types.js";
import type { LayoutNode } from "./builder-layout.js";
import { keptPageAt, type KeptPage } from "./site-page-parts.js";
import type { SitePage } from "./site-pages.js";

interface CertainPart {
  readonly name: string;
  /** Whether a block is it: its type, and a form's kind. */
  readonly is: (type: unknown, kind: unknown) => boolean;
}

const CERTAIN: Readonly<Partial<Record<KeptPage["key"], CertainPart>>> = Object.freeze({
  contact: {
    name: "Contact form",
    is: (type, kind) => type === "form" && kind === "contact",
  },
  collections: { name: "Collection cards", is: (type) => type === "collections" },
});

/** The parts a manager may mark, by page; those certain are never asked about. */
const TO_MARK: Readonly<Partial<Record<KeptPage["key"], readonly string[]>>> = Object.freeze({
  about: Object.freeze(["About text", "Mission", "Visit details"]),
  contact: Object.freeze(["Contact details"]),
  collections: Object.freeze(["Introduction"]),
});

const certainAt = (address: string): CertainPart | undefined => {
  const page = keptPageAt(address);
  return page === undefined ? undefined : CERTAIN[page.key];
};

/** The names of the parts a manager may mark on the page at this address. */
export function partsToMark(address: string): readonly string[] {
  const page = keptPageAt(address);
  return (page === undefined ? undefined : TO_MARK[page.key]) ?? [];
}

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

/** The elements visitors can see something of: none that is empty, hidden, or inside one that is. */
export function shownElements(elements: readonly PageElement[]): readonly PageElement[] {
  return elements.flatMap((element) =>
    hiddenFromAll(element) || !holdsSomething(element)
      ? []
      : [element, ...(element.elType === "widget" ? [] : shownElements(element.elements))],
  );
}

/** A widget as the block it draws (oculus-widgets.ts): its type, and a form's kind. */
function blockOfWidget(element: PageElement): readonly [unknown, unknown] {
  if (element.elType !== "widget") return [undefined, undefined];
  const { widgetType, settings } = element;
  if (widgetType === "collections-list") return ["collections", undefined];
  if (widgetType === "site-form") return ["form", settings.kind ?? "contact"];
  if (widgetType !== "oculus-block") return [undefined, undefined];
  const block = settings.block as { readonly type?: unknown; readonly kind?: unknown } | undefined;
  return [block?.type, block?.kind];
}

/** What is certain on the page at this address, if it has such a part: its name, and the shown elements that are it. */
export function certainElements(
  address: string,
  elements: readonly PageElement[],
): { readonly name: string; readonly ids: readonly string[] } | undefined {
  const part = certainAt(address);
  if (part === undefined) return undefined;
  const ids = shownElements(elements)
    .filter((e) => part.is(...blockOfWidget(e)))
    .map((e) => e.id);
  return { name: part.name, ids };
}

const nodesOf = (node: LayoutNode): readonly LayoutNode[] =>
  node.kind === "widget" ? [node] : node.children.flatMap(nodesOf);

/** The name of the page's certain part while the page shows it, however the page is built. */
export function certainPartShown(page: SitePage): string | undefined {
  const part = certainAt(page.address);
  if (part === undefined) return undefined;
  const shown =
    page.blueprint !== undefined
      ? (certainElements(page.address, page.blueprint.elements)?.ids.length ?? 0) > 0
      : page.layout !== undefined
        ? page.layout.sections
            .flatMap(nodesOf)
            .some(
              (n) =>
                n.kind === "widget" &&
                part.is(n.widget, (n.settings as { readonly kind?: unknown }).kind),
            )
        : page.blocks.some((b) => part.is(b.type, "kind" in b ? b.kind : undefined));
  return shown ? part.name : undefined;
}
