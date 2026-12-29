import type { PageElement } from "./types.js";

/** The elements hidden on the live site ("Hide on the live site"), with everything in them. */
export function hiddenElements(elements: readonly PageElement[]): ReadonlySet<string> {
  const ids = new Set<string>();
  const visit = (list: readonly PageElement[], inside: boolean): void => {
    for (const element of list) {
      const hidden = inside || element.settings._draft === "yes";
      if (hidden) ids.add(element.id);
      if (element.elType !== "widget") visit(element.elements, hidden);
    }
  };
  visit(elements, false);
  return ids;
}

/** Every element of a page, outside in. */
export function* pageElements(
  elements: readonly PageElement[],
): Generator<PageElement, void, undefined> {
  for (const element of elements) {
    yield element;
    if (element.elType !== "widget") yield* pageElements(element.elements);
  }
}
