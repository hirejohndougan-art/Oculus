/**
 * The Blueprint copy on the system clipboard: JSON with a marker (pure, tested in Node).
 */

export const MARKER = "blueprint-builder/elements";
const MAX_TEXT = 5 * 1024 * 1024;

/** The clipboard text for elements copied on this site. */
export function toClipboardText(elements, site, time, key) {
  const data = { [MARKER]: 1, v: 1, site, t: time || Date.now(), elements };
  if (key) {
    data.k = key;
  }
  return JSON.stringify(data);
}

/** The Blueprint copy in clipboard text, or null when it is anything else. */
export function parseClipboardText(text) {
  const t = String(text || "").trim();
  if (!t || t.length > MAX_TEXT || "{" !== t[0] || -1 === t.indexOf(MARKER)) {
    return null;
  }
  let data;
  try {
    data = JSON.parse(t);
  } catch (e) {
    return null;
  }
  if (!data || 1 !== data[MARKER] || !Array.isArray(data.elements)) {
    return null;
  }
  const elements = data.elements.filter(
    (el) => el && "object" === typeof el && "string" === typeof el.elType,
  );
  if (!elements.length) {
    return null;
  }
  return {
    site: String(data.site || "").replace(/\/+$/, ""),
    t: Number(data.t) || 0,
    k: "string" === typeof data.k ? data.k : "",
    elements,
  };
}
