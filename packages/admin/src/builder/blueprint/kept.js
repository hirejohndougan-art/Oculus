/**
 * The elements a page always keeps (T-205a, `SitePage.locks`): they can be
 * moved and reworded, never removed or hidden. Every change of the page's
 * elements goes through the reducer, so one look at what it would leave
 * covers the Delete key, the menus, cutting, replacing and bringing back an
 * old copy. The server refuses the same (standard-pages.ts). The editor
 * shows each with a lock and offers no Delete on it, nor on what holds it
 * (T-205d).
 *
 * A header keeps its main menu rather than one element (T-206a): the entry
 * has `mainMenu: true` and no ID, and holds while visitors see a main menu
 * anywhere in it. With two of them, either may go.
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

/** Whether an element draws the main menu, as `isMainMenu` in core has it. */
function isMainMenu(el) {
  const s = el.settings || {};
  if ("nav-menu" === el.widgetType) {
    return "main" === (s.menu || "main");
  }
  return (
    "oculus-block" === el.widgetType &&
    !!s.block &&
    "menu" === s.block.type &&
    "main" === s.block.menu
  );
}

/** The main menus among these elements that are in `ids`. */
function mainMenus(elements, ids) {
  return (elements || []).flatMap((el) =>
    "widget" === el.elType
      ? ids.has(el.id) && isMainMenu(el)
        ? [el.id]
        : []
      : mainMenus(el.elements, ids),
  );
}

/**
 * The kept elements as they are now, each with its ID: the header's only
 * main menu among them, and nothing for it while there are two.
 *
 * @param {ReadonlyArray<object>|undefined} kept
 * @param {ReadonlyArray<object>}           elements
 * @return {Array<{id: string, why: string}>}
 */
export function keptNow(kept, elements) {
  return (kept || []).flatMap((k) => {
    if (!k.mainMenu) {
      return [k];
    }
    const menus = mainMenus(elements, shown(elements));
    return 1 === menus.length ? [{ id: menus[0], why: k.why }] : [];
  });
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
  return kept.find((k) =>
    k.mainMenu
      ? !mainMenus(after, has).length && (!had || mainMenus(before, had).length > 0)
      : !has.has(k.id) && (!had || had.has(k.id)),
  );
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
