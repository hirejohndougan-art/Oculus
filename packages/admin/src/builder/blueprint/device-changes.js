/**
 * Pure helpers for the device preview: frame sizes for each device, which
 * device's styles apply at a width, and which elements have their own values
 * for a device ("Changed on this device"). No WordPress or React here, so
 * these run in Node tests too.
 */

/** True when a setting value counts as set (empty sliders and dimensions don't). */
export function hasValue(v) {
  if (undefined === v || null === v || "" === v) {
    return false;
  }
  if (Array.isArray(v)) {
    return v.length > 0;
  }
  if ("object" === typeof v) {
    return Object.keys(v).some((k) => "unit" !== k && "linked" !== k && "isLinked" !== k && hasValue(v[k]));
  }
  return true;
}

/** The suffix a device's own values use: font_size_tablet, gap_mobile_extra… */
function suffixOf(device) {
  return "_" + device;
}

/**
 * The keys in one element's settings that hold a value of their own for a
 * device. Group values (typography, background…) keep per-device sub-keys
 * inside them, so those are found one level down.
 *
 * @return {Array<{key: string, sub: (string|null)}>}
 */
export function overridesOf(settings, device) {
  if (!device || "desktop" === device || !settings || "object" !== typeof settings) {
    return [];
  }
  const suf = suffixOf(device);
  const out = [];
  Object.keys(settings).forEach((key) => {
    const v = settings[key];
    if (key.length > suf.length && key.endsWith(suf) && hasValue(v)) {
      out.push({ key, sub: null });
      return;
    }
    if (v && "object" === typeof v && !Array.isArray(v)) {
      Object.keys(v).forEach((sub) => {
        if (sub.length > suf.length && sub.endsWith(suf) && hasValue(v[sub])) {
          out.push({ key, sub });
        }
      });
    }
  });
  return out;
}

/** Every element (document order) with its own values for the device. */
export function deviceOverrides(elements, device) {
  const out = [];
  const walk = (list) =>
    (list || []).forEach((el) => {
      const keys = overridesOf(el.settings, device);
      if (keys.length) {
        out.push({ id: el.id, el, keys });
      }
      walk(el.elements);
    });
  walk(elements);
  return out;
}

/** A copy of the element with all of its own values for the device removed. */
export function clearDevice(el, device) {
  const keys = overridesOf(el && el.settings, device);
  if (!keys.length) {
    return el;
  }
  const settings = { ...el.settings };
  keys.forEach(({ key, sub }) => {
    if (null === sub) {
      delete settings[key];
    } else if (settings[key] && "object" === typeof settings[key]) {
      const group = { ...settings[key] };
      delete group[sub];
      settings[key] = group;
    }
  });
  return { ...el, settings };
}

/* Device frames ------------------------------------------------------ */

const PHONE = 19.5 / 9;
const TABLET = 4 / 3;

/**
 * The preview frame for a device. Width is exactly the breakpoint the site
 * uses, so the canvas shows that device's styles. Tablet and phone get a
 * realistic height and can be turned sideways (width and height swap).
 *
 * @return {null|{w: number, h: (number|null), chrome: string, rotatable: boolean}} null = full width.
 */
export function frameSize(device, bp, landscape) {
  const b = bp || {};
  let f = null;
  switch (device) {
    case "tablet": {
      const w = parseInt(b.tablet, 10) || 1024;
      f = { w, h: Math.round(w * TABLET), chrome: "tablet", rotatable: true };
      break;
    }
    case "mobile": {
      const w = parseInt(b.mobile, 10) || 767;
      f = { w, h: Math.round(w * PHONE), chrome: "phone", rotatable: true };
      break;
    }
    case "tablet_extra": {
      const w = parseInt(b.tablet_extra, 10) || 1180;
      f = { w, h: Math.round(w / TABLET), chrome: "tablet", rotatable: false };
      break;
    }
    case "mobile_extra": {
      const w = parseInt(b.mobile_extra, 10) || 880;
      f = { w, h: Math.round(w / PHONE), chrome: "phone", rotatable: false };
      break;
    }
    case "laptop":
      f = { w: parseInt(b.laptop, 10) || 1366, h: null, chrome: "window", rotatable: false };
      break;
    case "widescreen":
      f = { w: parseInt(b.widescreen, 10) || 1920, h: null, chrome: "window", rotatable: false };
      break;
    default:
      return null;
  }
  if (landscape && f.rotatable && f.h) {
    return { ...f, w: f.h, h: f.w, landscape: true };
  }
  return { ...f, landscape: false };
}

/** Which device's styles a page gets at this width (same rules as the CSS). */
export function stylesAt(width, bp) {
  const b = bp || {};
  const order = ["mobile", "mobile_extra", "tablet", "tablet_extra", "laptop"];
  for (let i = 0; i < order.length; i++) {
    const max = parseInt(b[order[i]], 10);
    if (max && width <= max) {
      return order[i];
    }
  }
  const ws = parseInt(b.widescreen, 10);
  return ws && width >= ws ? "widescreen" : "desktop";
}

/** Scale that fits a frame (plus its bezel) into the space available. */
export function fitScale(frame, availW, availH, pad) {
  if (!frame || !availW) {
    return 1;
  }
  const p = pad || 0;
  let s = Math.min(1, (availW - p) / frame.w);
  if (frame.h && availH) {
    s = Math.min(s, (availH - p) / frame.h);
  }
  return Math.max(0.1, Math.floor(s * 1000) / 1000);
}
