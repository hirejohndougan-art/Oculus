/**
 * The elements a page always keeps (T-205a, `SitePage.locks`): they can be
 * moved and reworded, never removed. Every change of the page's elements
 * goes through the reducer's SET_ELEMENTS, so one look there covers the
 * Delete key, the menus, cutting, replacing and bringing back an old copy.
 * The server refuses the same (standard-pages.ts).
 */

/**
 * The first of `kept` that `elements` no longer has, if any.
 *
 * @param {ReadonlyArray<{id: string, why: string}>|undefined} kept
 * @param {ReadonlyArray<object>}                              elements
 * @return {{id: string, why: string}|undefined}
 */
export function lostKept(kept, elements) {
  if (!Array.isArray(kept) || !kept.length) {
    return undefined;
  }
  const there = new Set();
  const visit = (list) =>
    (list || []).forEach((el) => {
      there.add(el.id);
      visit(el.elements);
    });
  visit(elements);
  return kept.find((k) => !there.has(k.id));
}
