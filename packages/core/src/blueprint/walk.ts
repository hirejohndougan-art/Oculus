import type { PageElement } from "./types.js";

/** Every element of a page, outside in. */
export function* pageElements(
  elements: readonly PageElement[],
): Generator<PageElement, void, undefined> {
  for (const element of elements) {
    yield element;
    if (element.elType !== "widget") yield* pageElements(element.elements);
  }
}
