/**
 * "Preview hover": shows the selected element on the canvas as if the
 * pointer were over it, so hover styles can be seen while they are set.
 *
 * Browsers can't force :hover from script, so every canvas CSS rule with
 * :hover is copied with :hover swapped for a class, and that class goes on
 * the selected element and everything inside it. The copy is rebuilt when
 * the canvas changes (live preview swaps element markup and CSS).
 */
import { setSheet, sheetsExcept } from "./sheets";
import { canvasDoc } from "./kit-live";

export const FORCE_CLASS = "bpb-force-hover";
const STYLE_ID = "bpb-force-hover-css";

let on = false;
let targetId = null;
let observer = null;
let observedDoc = null;
let busy = false;
let queued = 0;
const listeners = new Set();

/** Swap :hover for the class in one selector list (leaves :not(:hover) and :focus-visible alone). */
export function forcedSelector(selectorText) {
  return String(selectorText).replace(/:hover\b/g, "." + FORCE_CLASS);
}

function collect(rules, out) {
  for (const r of Array.from(rules || [])) {
    if (r.selectorText && r.selectorText.includes(":hover") && r.style) {
      out.push(forcedSelector(r.selectorText) + "{" + r.style.cssText + "}");
    } else if (r.cssRules && r.media) {
      const inner = [];
      collect(r.cssRules, inner);
      if (inner.length) {
        out.push("@media " + r.media.mediaText + "{" + inner.join("") + "}");
      }
    } else if (r.cssRules && undefined !== r.conditionText) {
      const inner = [];
      collect(r.cssRules, inner);
      if (inner.length) {
        out.push((r.containerQuery ? "@container " : "@supports ") + r.conditionText + "{" + inner.join("") + "}");
      }
    }
  }
}

function clear(doc) {
  if (!doc) {
    return;
  }
  doc.querySelectorAll("." + FORCE_CLASS).forEach((n) => n.classList.remove(FORCE_CLASS));
  setSheet(doc, STYLE_ID, "");
}

function apply() {
  const doc = canvasDoc();
  if (!doc) {
    return;
  }
  busy = true;
  try {
    clear(doc);
    if (on && targetId) {
      const root = doc.querySelector(".bpb-el-" + targetId);
      if (root) {
        const css = [];
        for (const sheet of sheetsExcept(doc, STYLE_ID)) {
          try {
            collect(sheet.cssRules, css);
          } catch (e) {
            // A stylesheet from another site (fonts): its rules can't be read.
          }
        }
        setSheet(doc, STYLE_ID, css.join("\n"));
        root.classList.add(FORCE_CLASS);
        root.querySelectorAll("*").forEach((n) => n.classList && n.classList.add(FORCE_CLASS));
      }
    }
  } finally {
    // Our own changes are reported to the observer after this task; ignore them.
    window.setTimeout(() => (busy = false), 0);
  }
}

function schedule() {
  if (busy || queued) {
    return;
  }
  queued = window.setTimeout(() => {
    queued = 0;
    apply();
  }, 60);
}

function watch() {
  const doc = canvasDoc();
  if (observer && observedDoc === doc) {
    return;
  }
  unwatch();
  if (!doc || !doc.documentElement) {
    return;
  }
  observer = new window.MutationObserver(schedule);
  observer.observe(doc.documentElement, { childList: true, subtree: true, characterData: true });
  observedDoc = doc;
}

function unwatch() {
  if (observer) {
    observer.disconnect();
  }
  observer = null;
  observedDoc = null;
}

/** The canvas was drawn again: its stylesheets change without the page changing (Oculus, sheets.js). */
export function redrawHoverPreview() {
  if (on && !queued) {
    queued = window.setTimeout(() => {
      queued = 0;
      apply();
    }, 60);
  }
}

/** Turn the preview on or off, for the given element. */
export function setHoverPreview(value, id) {
  on = !!value;
  targetId = id || targetId;
  if (on) {
    watch();
  } else {
    unwatch();
  }
  apply();
  listeners.forEach((fn) => fn(on));
}

/** Follow a new selection (or a reloaded canvas) while the preview is on. */
export function refreshHoverPreview(id) {
  if (!on) {
    return;
  }
  targetId = id || null;
  watch();
  apply();
}

export function isHoverPreview() {
  return on;
}

export function onHoverPreview(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
