/**
 * Immutable helpers for the element tree.
 */
import { remapItemBoxes } from "./nested";

export function uid() {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < 7; i++) {
    s += chars[Math.floor(Math.random() * chars.length)];
  }
  return s;
}

/** 12 structure presets (column widths in %), same order as the picker. */
export const PRESETS = [
  [100],
  [50, 50],
  [33.333, 33.333, 33.334],
  [25, 25, 25, 25],
  [33.333, 66.667],
  [66.667, 33.333],
  [25, 25, 50],
  [50, 25, 25],
  [25, 50, 25],
  [20, 20, 20, 20, 20],
  [16.667, 66.666, 16.667],
  [16.666, 16.667, 16.667, 16.667, 16.667, 16.666],
];

/** The most columns a section may have: the server refuses a page with more (core's blueprint/check.ts). */
export const MAX_COLUMNS = 6;

export function presetKey(widths) {
  return widths.map((w) => Math.round(w)).join("-");
}

export function newColumn(width, elements = []) {
  return { id: uid(), elType: "column", settings: { _column_size: width }, elements };
}

export function newSection(widths = [100], isInner = false) {
  const sec = {
    id: uid(),
    elType: "section",
    settings: {},
    elements: widths.map((w) => newColumn(w)),
  };
  if (isInner) {
    sec.isInner = true;
  }
  return sec;
}

/** A Box (flex container). Top-level boxes keep content to the site width. */
export function newBox(settings = {}) {
  return { id: uid(), elType: "container", settings, elements: [] };
}

export function newWidget(type) {
  if ("inner-section" === type) {
    return newSection([50, 50], true);
  }
  if ("container" === type) {
    return newBox();
  }
  // Some widgets start new elements with a few settings of their own (see Element_Base::get_initial_settings()).
  const cfg =
    window.BPB_CONFIG && window.BPB_CONFIG.widgets ? window.BPB_CONFIG.widgets[type] : null;
  const initial =
    cfg && cfg.initial && "object" === typeof cfg.initial
      ? JSON.parse(JSON.stringify(cfg.initial))
      : {};
  return { id: uid(), elType: "widget", widgetType: type, settings: initial };
}

/** Deep copy with fresh ids (and fresh repeater item ids). */
export function cloneWithNewIds(el) {
  const copy = JSON.parse(JSON.stringify(el));
  (function walk(node) {
    node.id = uid();
    const map = {};
    Object.keys(node.settings || {}).forEach((k) => {
      const v = node.settings[k];
      if (Array.isArray(v)) {
        v.forEach((item) => {
          if (item && "object" === typeof item && item._id) {
            const next = uid();
            map[item._id] = next;
            item._id = next;
          }
        });
      }
    });
    // Tabs, Accordion and Toggle items keep their Boxes (nested.js).
    if ("widget" === node.elType) {
      remapItemBoxes(node, map);
    }
    (node.elements || []).forEach(walk);
  })(copy);
  return copy;
}

/**
 * Find an element. Returns { el, parent, index, path } or null.
 * parent is null for top-level sections.
 */
export function find(elements, id, parent = null, path = []) {
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (el.id === id) {
      return { el, parent, index: i, path: [...path, el] };
    }
    if (el.elements && el.elements.length) {
      const r = find(el.elements, id, el, [...path, el]);
      if (r) {
        return r;
      }
    }
  }
  return null;
}

export function update(elements, id, fn) {
  let changed = false;
  const out = elements.map((el) => {
    if (el.id === id) {
      changed = true;
      return fn(el);
    }
    if (el.elements && el.elements.length) {
      const kids = update(el.elements, id, fn);
      if (kids !== el.elements) {
        changed = true;
        return { ...el, elements: kids };
      }
    }
    return el;
  });
  return changed ? out : elements;
}

export function remove(elements, id) {
  const out = [];
  let changed = false;
  for (const el of elements) {
    if (el.id === id) {
      changed = true;
      continue;
    }
    if (el.elements && el.elements.length) {
      const kids = remove(el.elements, id);
      if (kids !== el.elements) {
        changed = true;
        out.push({ ...el, elements: kids });
        continue;
      }
    }
    out.push(el);
  }
  return changed ? out : elements;
}

/** Insert into parentId's children (null = top level) at index. */
export function insert(elements, parentId, index, el) {
  if (null === parentId) {
    const out = elements.slice();
    out.splice(Math.max(0, Math.min(index, out.length)), 0, el);
    return out;
  }
  return update(elements, parentId, (p) => {
    const kids = (p.elements || []).slice();
    kids.splice(Math.max(0, Math.min(index, kids.length)), 0, el);
    return { ...p, elements: kids };
  });
}

export function isAncestor(elements, ancestorId, id) {
  const r = find(elements, id);
  return !!r && r.path.slice(0, -1).some((p) => p.id === ancestorId);
}

/** Move id into parentId at index. */
export function move(elements, id, parentId, index) {
  const r = find(elements, id);
  if (!r || id === parentId || (parentId && isAncestor(elements, id, parentId))) {
    return elements;
  }
  const sameParent = (r.parent ? r.parent.id : null) === parentId;
  let target = index;
  if (sameParent && r.index < index) {
    target = index - 1;
  }
  const without = remove(elements, id);
  return insert(without, parentId, target, r.el);
}

export function walk(elements, fn, parent = null, depth = 0) {
  elements.forEach((el) => {
    fn(el, parent, depth);
    if (el.elements) {
      walk(el.elements, fn, el, depth + 1);
    }
  });
}

/** Re-flow a section's columns to new widths, keeping widgets. */
export function setStructure(section, widths) {
  const cols = section.elements.slice();
  let next = [];
  if (widths.length >= cols.length) {
    next = widths.map((w, i) => {
      const c = cols[i] || newColumn(w);
      const s = { ...c.settings, _column_size: w };
      delete s._inline_size;
      return { ...c, settings: s };
    });
  } else {
    next = cols.slice(0, widths.length).map((c, i) => {
      const s = { ...c.settings, _column_size: widths[i] };
      delete s._inline_size;
      return { ...c, settings: s };
    });
    const extra = cols.slice(widths.length).flatMap((c) => c.elements || []);
    const last = next[next.length - 1];
    next[next.length - 1] = { ...last, elements: [...(last.elements || []), ...extra] };
  }
  return { ...section, elements: next };
}

/** The tree with a section's columns sharing its width evenly, as after one is added or taken out. */
export function evenColumns(elements, sectionId) {
  return update(elements, sectionId, (sec) => {
    const n = (sec.elements || []).length;
    return n ? setStructure(sec, Array(n).fill(Math.round((100 / n) * 1000) / 1000)) : sec;
  });
}

export function columnWidths(section) {
  return (section.elements || []).map((c) => {
    const s = c.settings || {};
    const v =
      "" !== s._inline_size && undefined !== s._inline_size ? s._inline_size : s._column_size;
    return parseFloat(v) || 100 / Math.max(1, section.elements.length);
  });
}
