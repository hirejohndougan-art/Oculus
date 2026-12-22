/**
 * Where an element may be moved in the Structure panel (pure, no WordPress).
 * The rules are the canvas's: a top-level section stays at the top level,
 * sections hold only columns, a column moves between columns (up to 10 per
 * section), widgets hold no children, inner sections never go inside a Box
 * or another inner section, component slots and the item Boxes of Tabs,
 * Accordion, Toggle and Off-Canvas widgets stay where they are, and
 * nothing moves out of, or into, a locked element.
 *
 * "where" is 'before' or 'after' the target (same parent), or 'inside' it
 * (as its last child).
 */
import { find, isAncestor } from "./tree";

const MAX_COLUMNS = 10;

const isTopSection = (el) => "section" === el.elType && !el.isInner;
// Component slots, and the item Boxes of Tabs, Accordion, Toggle and Off-Canvas widgets.
const isSlotParent = (p) => !!p && "widget" === p.elType;
const lockedEl = (el) => !!(el && el.settings && "yes" === el.settings._locked);

/** The element or one of its ancestors is locked. */
export function lockedAt(elements, id) {
  const r = id ? find(elements, id) : null;
  return !!r && r.path.some(lockedEl);
}

/** Can this element hold children (as a drop "inside")? */
export function canHold(el) {
  return !!el && ("container" === el.elType || "column" === el.elType);
}

/**
 * Whether the move is allowed.
 *
 * @return {boolean}
 */
export function canDrop(elements, dragId, targetId, where) {
  if (!dragId || !targetId || dragId === targetId) {
    return false;
  }
  const src = find(elements, dragId);
  const tgt = find(elements, targetId);
  if (!src || !tgt || isAncestor(elements, dragId, targetId)) {
    return false;
  }
  if (isSlotParent(src.parent) || lockedAt(elements, dragId)) {
    return false;
  }
  const el = src.el;
  // The element that would become the new parent (null = top level).
  const newParent = "inside" === where ? tgt.el : tgt.parent;
  if (newParent && lockedAt(elements, newParent.id)) {
    return false;
  }
  if (isTopSection(el)) {
    return !tgt.parent && "inside" !== where;
  }
  if ("column" === el.elType) {
    if ("column" !== tgt.el.elType || "inside" === where) {
      return false;
    }
    return tgt.parent.id === src.parent.id || tgt.parent.elements.length < MAX_COLUMNS;
  }
  // Widgets, Boxes and inner sections.
  if (isSlotParent(tgt.parent) && "inside" !== where) {
    return false;
  }
  if ("inside" === where) {
    if (!canHold(tgt.el)) {
      return false;
    }
    return !innerSectionBlocked(el, tgt.el, tgt.parent);
  }
  if (!tgt.parent) {
    // Next to a top-level element: a Box stays a Box; anything else gets a section around it (as on the canvas).
    return true;
  }
  if ("column" === tgt.el.elType) {
    return false; // Next to a column only another column can go; drop inside the column instead.
  }
  const parentInfo = find(elements, tgt.parent.id);
  return !innerSectionBlocked(el, tgt.parent, parentInfo ? parentInfo.parent : null);
}

/** Inner sections may only live in a column of a top-level section. */
function innerSectionBlocked(el, container, containerParent) {
  if ("section" !== el.elType) {
    return false;
  }
  return (
    "container" === container.elType ||
    ("column" === container.elType && !!containerParent && !!containerParent.isInner)
  );
}

/** True when the move would leave everything where it is. */
export function isNoop(elements, dragId, targetId, where) {
  const src = find(elements, dragId);
  const tgt = find(elements, targetId);
  if (!src || !tgt || "inside" === where) {
    if (src && tgt && "inside" === where) {
      const kids = tgt.el.elements || [];
      return (
        src.parent &&
        src.parent.id === tgt.el.id &&
        kids[kids.length - 1] &&
        kids[kids.length - 1].id === dragId
      );
    }
    return false;
  }
  const sp = src.parent ? src.parent.id : null;
  const tp = tgt.parent ? tgt.parent.id : null;
  if (sp !== tp) {
    return false;
  }
  return (
    ("before" === where && tgt.index === src.index + 1) ||
    ("after" === where && tgt.index === src.index - 1)
  );
}

/**
 * The drop for a pointer over a row: the zone first, then the nearest
 * allowed alternative (e.g. "inside" for a column row). Null when nothing
 * fits.
 */
export function resolveDrop(elements, dragId, targetId, zone) {
  const order =
    { before: ["before", "inside"], after: ["after", "inside"], inside: ["inside"] }[zone] || [];
  for (const where of order) {
    if (canDrop(elements, dragId, targetId, where)) {
      return where;
    }
  }
  return null;
}

/** Which part of a row the pointer is over: top quarter, middle, bottom quarter (halves for rows that hold nothing). */
export function zoneAt(el, offsetY, height) {
  const f = height > 0 ? offsetY / height : 0.5;
  if (canHold(el)) {
    if (f < 0.25) {
      return "before";
    }
    return f > 0.75 ? "after" : "inside";
  }
  return f < 0.5 ? "before" : "after";
}

/**
 * The keyboard move: 'up' / 'down' past the neighbour, or out of the parent
 * at the ends; 'out' to just after the parent; 'in' to the end of the
 * previous neighbour that can hold it. Null when nothing fits.
 *
 * @return {{targetId: string, where: string}|null}
 */
export function keyboardMove(elements, id, dir) {
  const r = find(elements, id);
  if (!r) {
    return null;
  }
  const siblings = r.parent ? r.parent.elements : elements;
  const tries = [];
  if ("up" === dir || "down" === dir) {
    const n = siblings[r.index + ("up" === dir ? -1 : 1)];
    if (n) {
      tries.push({ targetId: n.id, where: "up" === dir ? "before" : "after" });
    } else if (r.parent) {
      tries.push({ targetId: r.parent.id, where: "up" === dir ? "before" : "after" });
    }
  } else if ("out" === dir && r.parent) {
    tries.push({ targetId: r.parent.id, where: "after" });
    // A widget in a column of a section: out past the section.
    const pp = find(elements, r.parent.id);
    if (pp && pp.parent && "column" === r.parent.elType) {
      tries.push({ targetId: pp.parent.id, where: "after" });
    }
  } else if ("in" === dir) {
    const prev = siblings[r.index - 1];
    if (prev) {
      tries.push({ targetId: prev.id, where: "inside" });
      const last = (prev.elements || []).filter((c) => "column" === c.elType).pop();
      if (last) {
        tries.push({ targetId: last.id, where: "inside" });
      }
    }
  }
  return tries.find((m) => canDrop(elements, id, m.targetId, m.where)) || null;
}

/** Position of an element among its siblings: { index (1-based), count, parent }. */
export function positionOf(elements, id) {
  const r = find(elements, id);
  if (!r) {
    return null;
  }
  const siblings = r.parent ? r.parent.elements : elements;
  return { index: r.index + 1, count: siblings.length, parent: r.parent };
}
