/**
 * Which editor-wide shortcut a key press is (pure, tested in Node).
 * Physical keys (event.code) are checked as well as characters, so the
 * shortcuts work on other keyboard layouts and with Shift held.
 * Alt is never part of these: AltGr types characters on many keyboards.
 *
 * @param {KeyboardEvent} e
 * @return {string|null} shortcuts|device|panel|history|library|menu, or null.
 */
export function shortcutId(e) {
  if (!e || e.altKey) {
    return null;
  }
  const mod = e.ctrlKey || e.metaKey;
  const key = String(e.key || "");
  const code = String(e.code || "");
  if (!mod) {
    // Shift+F10 and the Menu key open the right-click menu of the selected element.
    return ("F10" === key && e.shiftKey) || "ContextMenu" === key ? "menu" : null;
  }
  if (e.shiftKey) {
    if ("?" === key || "Slash" === code) {
      return "shortcuts";
    }
    const k = "Key" === code.slice(0, 3) ? code.slice(3).toLowerCase() : key.toLowerCase();
    return { m: "device", h: "history", l: "library" }[k] || null;
  }
  if ("\\" === key || "Backslash" === code || "IntlBackslash" === code) {
    return "panel";
  }
  return null;
}
