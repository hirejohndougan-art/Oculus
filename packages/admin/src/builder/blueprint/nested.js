/**
 * Widgets that hold full layouts (Tabs, Accordion, Toggle, Off-Canvas in
 * their "any elements" mode): keeps each one's children in step with its
 * items. Mirrors BPB\Nested on the server, so what the editor shows is what
 * gets saved. Pure (no React, no WordPress): tests/js runs it.
 *
 * A nested widget holds one Box per item, in item order; each Box names its
 * item in settings._item (the repeater item's _id; "content" for a single
 * panel). The widget's type config says how: config.widgets[type].nested =
 * { mode, on, items, text, label } or { mode, on, single: true }.
 */

export const KEY = "_item";
export const SINGLE = "content";

function rid() {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < 7; i++) {
    s += chars[Math.floor(Math.random() * chars.length)];
  }
  return s;
}

const plain = (html) =>
  String(html || "")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .trim();

/**
 * The items that get a Box, for these settings (merged with the type's
 * defaults): [ { key, text, title } ], or null when not in layout mode.
 */
export function slotsOf(settings, cfg, defaults = {}) {
  if (!cfg) {
    return null;
  }
  const s = { ...defaults, ...(settings || {}) };
  if (String(undefined === s[cfg.mode] ? "" : s[cfg.mode]) !== String(cfg.on)) {
    return null;
  }
  if (cfg.single) {
    return [{ key: SINGLE, text: "", title: "" }];
  }
  const seen = {};
  return (Array.isArray(s[cfg.items]) ? s[cfg.items] : [])
    .filter((it) => it && "object" === typeof it)
    .map((it, i) => {
      let key = String(it._id || "")
        .replace(/[^a-zA-Z0-9]/g, "")
        .slice(0, 12);
      if (!key || seen[key]) {
        key = "n" + (i + 1);
      }
      seen[key] = true;
      return {
        key,
        text: "string" === typeof it[cfg.text] ? it[cfg.text] : "",
        title: "string" === typeof it[cfg.label] ? it[cfg.label] : "",
      };
    });
}

/** A new Box for an item, holding its text (if any) in a Text widget. */
export function newItemBox(key, text, makeId = rid) {
  const kids = plain(text)
    ? [{ id: makeId(), elType: "widget", widgetType: "text-editor", settings: { editor: text } }]
    : [];
  return { id: makeId(), elType: "container", settings: { [KEY]: key }, elements: kids };
}

/** Pair Boxes with slots: by _item, then by position. { boxes: Map key => Box|null, extra: [] }. */
export function pair(slots, children) {
  const boxes = new Map(slots.map((s) => [s.key, null]));
  const loose = [];
  const extra = [];
  (children || []).forEach((c) => {
    if (!c || "container" !== c.elType) {
      return;
    }
    const key = c.settings && c.settings[KEY] ? String(c.settings[KEY]) : "";
    if (key && boxes.has(key) && null === boxes.get(key)) {
      boxes.set(key, c);
    } else if (!key) {
      loose.push(c);
    } else {
      extra.push(c); // Names an item that is gone: never handed to another item.
    }
  });
  // Only Boxes that name no item at all fill free places, in order.
  boxes.forEach((b, key) => {
    if (null === b && loose.length) {
      boxes.set(key, loose.shift());
    }
  });
  return { boxes, extra: extra.concat(loose) };
}

/**
 * The element with exactly one Box per item, in order (the same object
 * when nothing needed to change).
 */
export function syncElement(el, cfg, defaults = {}, makeId = rid) {
  if (!cfg || !el) {
    return el;
  }
  const slots = slotsOf(el.settings, cfg, defaults);
  const kids = el.elements || [];
  if (null === slots) {
    // Text mode: the layouts stay (hidden), so switching back restores them exactly.
    return el;
  }
  // The item text moves into the layout only on the first switch; items added later get an empty Box.
  const first = !kids.length;
  const texts = {};
  slots.forEach((s) => (texts[s.key] = first ? s.text : ""));
  const { boxes } = pair(slots, kids);
  const next = [];
  boxes.forEach((b, key) => {
    if (!b) {
      next.push(newItemBox(key, texts[key], makeId));
    } else if (!b.settings || b.settings[KEY] !== key) {
      next.push({ ...b, settings: { ...(b.settings || {}), [KEY]: key } });
    } else {
      next.push(b);
    }
  });
  const same = next.length === kids.length && next.every((b, i) => b === kids[i]);
  return same ? el : { ...el, elements: next };
}

/**
 * Sync every nested widget in a tree. info( el ) returns { cfg, defaults }
 * for the element's type, or null. Unchanged branches keep their objects.
 */
export function syncTree(elements, info, makeId = rid) {
  let changed = false;
  const out = (elements || []).map((el) => {
    if (!el || "object" !== typeof el) {
      return el;
    }
    let next = el;
    const t = "widget" === el.elType && "component" !== el.widgetType ? info(el) : null;
    if (t && t.cfg) {
      next = syncElement(el, t.cfg, t.defaults || {}, makeId);
    }
    if (next.elements && next.elements.length) {
      const kids = syncTree(next.elements, info, makeId);
      if (kids !== next.elements) {
        next = { ...next, elements: kids };
      }
    }
    if (next !== el) {
      changed = true;
    }
    return next;
  });
  return changed ? out : elements;
}

/** True when a nested widget keeps item layouts it does not show (Text mode). */
export function hiddenLayouts(el, cfg, defaults = {}) {
  return (
    !!cfg &&
    !!el &&
    !!(el.elements && el.elements.length) &&
    null === slotsOf(el.settings, cfg, defaults)
  );
}

/**
 * Pasted items (a widget's content pasted onto another): items keep the
 * target's ids by position, so its layouts stay with them.
 */
export function keepItemIds(pasted, current) {
  if (!Array.isArray(pasted) || !Array.isArray(current)) {
    return pasted;
  }
  return pasted.map((it, i) =>
    it && "object" === typeof it && current[i] && current[i]._id
      ? { ...it, _id: current[i]._id }
      : it,
  );
}

/** True when the element's parent is a widget (an item Box of a nested widget, or a component slot). */
export function isItemBox(parent) {
  return !!parent && "widget" === parent.elType;
}

/**
 * Which item a Box is, for labels: { index, title } or null.
 */
export function itemOf(box, parent, cfg, defaults = {}) {
  if (!box || !parent || !cfg) {
    return null;
  }
  const slots = slotsOf(parent.settings, cfg, defaults);
  if (!slots) {
    return null;
  }
  const key = box.settings && box.settings[KEY];
  let index = slots.findIndex((s) => s.key === key);
  if (index < 0) {
    index = (parent.elements || []).indexOf(box);
  }
  return index >= 0 && index < slots.length
    ? { index, title: slots[index].title, key: slots[index].key }
    : null;
}

/**
 * Item ids changed in a copy (cloneWithNewIds gives repeater items new ids):
 * point the item Boxes at the new ids. map: old id => new id.
 */
export function remapItemBoxes(el, map) {
  if (!el || !el.elements || !el.elements.length || !map || !Object.keys(map).length) {
    return el;
  }
  el.elements.forEach((c) => {
    if (c && "container" === c.elType && c.settings && map[c.settings[KEY]]) {
      c.settings[KEY] = map[c.settings[KEY]];
    }
  });
  return el;
}
