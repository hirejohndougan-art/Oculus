/**
 * What a box that is hidden while it is empty counts as nothing (S-3720): a
 * new site's home page has sections for exhibits, records, a mission and a
 * vision, and visitors see each only once there is something in it.
 */
import { filled } from "./settings.js";
import type { PageElement, TextValue, WidgetElement } from "./types.js";

/** Words, a line or a space that are there whatever else is. */
const NOT_CONTENT = /^(?:heading|spacer|divider)$/;
const DRAWN = /class="bpb-el bpb-widget bpb-widget-([a-z0-9-]+)[ "]/g;

const hides = (element: PageElement): boolean => filled(element).hide_empty === "yes";

/** Formatted text with nothing in it but blanks to fill in, each paragraph one `[…]`. */
export function onlyBlanks(element: PageElement): element is WidgetElement {
  if (element.elType !== "widget" || element.widgetType !== "text-editor") return false;
  const { editor } = element.settings;
  if (!Array.isArray(editor) || editor.length === 0) return false;
  return (editor as TextValue).every((part) =>
    (part.type === "paragraph" ? [part.runs] : part.items).every((runs) =>
      /^\s*\[[^[\]]+\]\s*$/u.test(runs.map((r) => r.text).join("")),
    ),
  );
}

/** Each element as visitors get it: those words left out of a box that is hidden while empty. */
export function withoutBlanks(
  elements: readonly PageElement[],
  inside = false,
): readonly PageElement[] {
  return elements.flatMap((element) => {
    if (element.elType === "widget") return inside && onlyBlanks(element) ? [] : [element];
    const kept = withoutBlanks(element.elements, inside || hides(element));
    return kept.length === element.elements.length &&
      kept.every((e, i) => e === element.elements[i])
      ? [element]
      : [{ ...element, elements: kept } as unknown as PageElement];
  });
}

/** Whether visitors get nothing of a box: it hides while empty, and nothing in it drew any content. */
export function drawsNothing(element: PageElement, markup: string): boolean {
  if (!hides(element)) return false;
  return [...markup.matchAll(DRAWN)].every((m) => NOT_CONTENT.test(m[1] ?? ""));
}
