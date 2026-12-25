/**
 * The elements a page always keeps (T-205a, `SitePage.locks`): they can be
 * moved and reworded, never removed or hidden. Every change of the page's
 * elements goes through the reducer, so one look at what it would leave
 * covers the Delete key, the menus, cutting, replacing and bringing back an
 * old copy. The server refuses the same (standard-pages.ts). The editor
 * shows each with a lock and offers no Delete on it, nor on what holds it
 * (T-205d).
 */

const DEVICES = ["_hide_desktop", "_hide_tablet", "_hide_mobile"];

/** Hidden on the live site, or on every kind of screen. */
const hidden = (el) => {
  const s = el.settings || {};
  return "yes" === s._draft || DEVICES.every((k) => "yes" === s[k]);
};

const holdsWidget = (el) => "widget" === el.elType || (el.elements || []).some(holdsWidget);

/** The elements visitors can see something of, by ID. */
function shown(elements) {
  const ids = new Set();
  const visit = (list) =>
    (list || []).forEach((el) => {
      if (!hidden(el) && holdsWidget(el)) {
        ids.add(el.id);
        visit(el.elements);
      }
    });
  visit(elements);
  return ids;
}

/**
 * The first of `kept` that a change from `before` to `after` takes away, if
 * any: gone, emptied or hidden. One already hidden before holds up nothing.
 *
 * @param {ReadonlyArray<{id: string, why: string}>|undefined} kept
 * @param {ReadonlyArray<object>}                              after
 * @param {ReadonlyArray<object>}                              [before]
 * @return {{id: string, why: string}|undefined}
 */
export function lostKept(kept, after, before) {
  if (!Array.isArray(kept) || !kept.length) {
    return undefined;
  }
  const has = shown(after);
  const had = before ? shown(before) : undefined;
  return kept.find((k) => !has.has(k.id) && (!had || had.has(k.id)));
}

/**
 * The kept element that is `el` or somewhere inside it, if any: what
 * deleting `el` would take with it.
 *
 * @param {ReadonlyArray<{id: string, why: string}>|undefined} kept
 * @param {object|null|undefined}                              el
 * @return {{id: string, why: string}|undefined}
 */
export function keptIn(kept, el) {
  if (!el || !Array.isArray(kept) || !kept.length) {
    return undefined;
  }
  const own = kept.find((k) => k.id === el.id);
  if (own) {
    return own;
  }
  for (const child of el.elements || []) {
    const found = keptIn(kept, child);
    if (found) {
      return found;
    }
  }
  return undefined;
}
