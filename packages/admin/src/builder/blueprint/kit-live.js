/**
 * The site's theme in the canvas (Oculus: from Site Design, never changed
 * here), and the editor's way to the canvas document.
 */
import { config } from "./store";
import { setSheet } from "./sheets";

export function kitOptions() {
  return {
    devices: config.devices,
    breakpoints: config.breakpoints,
    stacks: config.fontStacks || {},
    google: (config.fonts && config.fonts.google) || [],
  };
}

/** The site's theme in the canvas: Oculus's own (Site Design changes it), as the public page has it. */
export function applyKit(doc, canvas, kit) {
  config.kitLive = kit;
  setSheet(doc, "theme", config.themeCss || "");
}

/** Show the canvas in dark mode (or back). Returns true when it is now dark. */
export function toggleDarkPreview(doc, on) {
  const h = doc && doc.documentElement;
  if (!h) {
    return false;
  }
  const dark = undefined === on ? "dark" !== h.getAttribute("data-bpb-theme") : !!on;
  if (dark) {
    h.setAttribute("data-bpb-theme", "dark");
  } else {
    h.removeAttribute("data-bpb-theme");
  }
  return dark;
}

export function isDarkPreview(doc) {
  return !!(
    doc &&
    doc.documentElement &&
    "dark" === doc.documentElement.getAttribute("data-bpb-theme")
  );
}

export function canvasDoc() {
  const f = document.querySelector("iframe.bpb-frame");
  return f && f.contentDocument ? f.contentDocument : null;
}
