/**
 * Keyboard rules for menus (pure, so they are tested in Node).
 */

/**
 * What a key does in a menu.
 *
 * @param {string}  key            KeyboardEvent.key.
 * @param {Object}  o
 * @param {boolean} o.hasSub       The focused item opens a submenu.
 * @param {boolean} o.isSub        This menu is a submenu.
 * @param {boolean} o.mod          Ctrl, Cmd or Alt is held.
 * @return {string|null} next|prev|first|last|open|activate|back|close|tab|type, or null (not handled).
 */
export function menuKeyAction(key, o = {}) {
  switch (key) {
    case "ArrowDown":
      return "next";
    case "ArrowUp":
      return "prev";
    case "Home":
    case "PageUp":
      return "first";
    case "End":
    case "PageDown":
      return "last";
    case "ArrowRight":
      return o.hasSub ? "open" : null;
    case "Enter":
      // Items are buttons: Enter clicks them. A submenu item opens its menu with focus in it.
      return o.hasSub ? "open" : null;
    case " ":
      // Space is handled on key down (the browser would click on key up, after focus may have moved).
      return o.hasSub ? "open" : "activate";
    case "ArrowLeft":
      return o.isSub ? "back" : null;
    case "Escape":
      return "close";
    case "Tab":
      return "tab";
    default:
      return !o.mod && 1 === String(key || "").length && /\S/.test(key) ? "type" : null;
  }
}

/**
 * Type-ahead: the next item whose label starts with what was typed. Typing
 * the same letter again moves on to the next match.
 *
 * @param {string[]} labels
 * @param {string}   typed  Letters typed so far (lower case).
 * @param {number}   from   Index of the focused item (-1 for none).
 * @return {number} Index to focus, or -1.
 */
export function typeAhead(labels, typed, from) {
  const t = String(typed || "").toLowerCase();
  if (!t || !labels.length) {
    return -1;
  }
  const clean = (l) =>
    String(l || "")
      .replace(/^[^\p{L}\p{N}]+/u, "")
      .toLowerCase();
  const same = t.split("").every((c) => c === t[0]);
  // "ddd": cycle through items starting with d. Otherwise match the whole prefix, starting at the current item.
  const needle = same && t.length > 1 ? t[0] : t;
  const start = same && t.length > 1 ? from + 1 : 1 === t.length ? from + 1 : Math.max(0, from);
  for (let k = 0; k < labels.length; k++) {
    const i = (start + k) % labels.length;
    if (clean(labels[i]).startsWith(needle)) {
      return i;
    }
  }
  return -1;
}
