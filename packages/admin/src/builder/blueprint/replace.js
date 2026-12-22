/**
 * "Replace with…": swap one section or Box for the elements of a template,
 * in the same place. Pure (uses only the tree helpers), so Node tests run it.
 */
import * as tree from "./tree";

/**
 * @param {Array}  elements The page.
 * @param {string} id       The section or Box to replace.
 * @param {Array}  list     Top-level elements of the chosen template.
 * @return {{elements: Array, first: (string|null), error: (string|null)}}
 *         error: 'missing' (no such element), 'empty' (nothing to insert),
 *         'nested-section' (a classic section can only sit at the top of the page).
 */
export function replaceElement(elements, id, list) {
  const r = tree.find(elements, id);
  if (!r) {
    return { elements, first: null, error: "missing" };
  }
  const items = (Array.isArray(list) ? list : []).filter((e) => e && e.elType);
  if (!items.length) {
    return { elements, first: null, error: "empty" };
  }
  const copies = items.map((e) => tree.cloneWithNewIds(e));
  if (r.parent && "widget" === r.parent.elType) {
    // The Box of a tab, accordion item or panel (or a component slot) stays
    // with its widget: the template takes the place of what is inside it.
    if (copies.some((c) => "section" === c.elType || "column" === c.elType)) {
      return { elements, first: null, error: "nested-section" };
    }
    const next = tree.update(elements, id, (box) => ({ ...box, elements: copies }));
    return { elements: next, first: copies[0].id, error: null };
  }
  let insert;
  if (!r.parent) {
    // Top of the page: sections and Boxes stay; loose widgets get a Box of their own.
    insert = [];
    let loose = null;
    copies.forEach((c) => {
      if ("widget" === c.elType || "column" === c.elType || ("section" === c.elType && c.isInner)) {
        if (!loose) {
          loose = { ...tree.newBox({ content_width: "boxed" }), elements: [] };
          insert.push(loose);
        }
        loose.elements.push(
          "column" === c.elType ? { ...tree.newBox({}), elements: c.elements || [] } : c,
        );
      } else {
        loose = null;
        insert.push(c);
      }
    });
  } else {
    // Inside a column or Box: anything but a classic top-level section fits.
    if (copies.some((c) => ("section" === c.elType && !c.isInner) || "column" === c.elType)) {
      return { elements, first: null, error: "nested-section" };
    }
    insert = copies;
  }
  const parentId = r.parent ? r.parent.id : null;
  let next = tree.remove(elements, id);
  insert.forEach((c, i) => {
    next = tree.insert(next, parentId, r.index + i, c);
  });
  return { elements: next, first: insert[0].id, error: null };
}
