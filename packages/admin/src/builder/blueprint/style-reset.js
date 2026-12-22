/**
 * "Reset style": the settings an element's Style tab holds, so they can be
 * cleared in one undo step. Pure helpers (no React, no WordPress), so they
 * run in the Node tests too.
 */

/**
 * Every setting key the Style tab of an element type writes: each style
 * control's name, plus its per-device keys when it is responsive.
 *
 * @param {Object}   type    Element type from the editor config ({ controls }).
 * @param {string[]} devices Device names, desktop first.
 * @return {Set<string>} Setting keys.
 */
export function styleKeys(type, devices) {
  const keys = new Set();
  ((type && type.controls) || []).forEach((c) => {
    if (!c || "style" !== c.tab || !c.name) {
      return;
    }
    keys.add(c.name);
    if (c.responsive) {
      (devices || []).forEach((d) => {
        if ("desktop" !== d) {
          keys.add(c.name + "_" + d);
        }
      });
    }
  });
  return keys;
}

/**
 * The settings patch that clears an element's Style tab (undefined = remove),
 * or null when there is nothing to clear. Dynamic values on style settings
 * go too.
 *
 * @param {Object}   el      Element ({ settings }).
 * @param {Object}   type    Its type from the editor config.
 * @param {string[]} devices Device names.
 * @return {Object|null} Patch for UPDATE_SETTINGS.
 */
export function resetStylePatch(el, type, devices) {
  const settings = (el && el.settings) || {};
  const keys = styleKeys(type, devices);
  const patch = {};
  Object.keys(settings).forEach((k) => {
    if (keys.has(k)) {
      patch[k] = undefined;
    }
  });
  const dyn = settings.__dynamic__;
  if (dyn && "object" === typeof dyn && !Array.isArray(dyn)) {
    const left = {};
    let dropped = false;
    Object.keys(dyn).forEach((k) => {
      if (keys.has(k)) {
        dropped = true;
      } else {
        left[k] = dyn[k];
      }
    });
    if (dropped) {
      patch.__dynamic__ = Object.keys(left).length ? left : undefined;
    }
  }
  return Object.keys(patch).length ? patch : null;
}
