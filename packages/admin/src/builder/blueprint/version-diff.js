/**
 * Pure helpers for comparing two versions of a layout: which elements were
 * added, removed or changed (by element id and settings), with a readable
 * list of the changes. No WordPress or React here, so Node tests can run it.
 */

function indexTree(elements) {
  const map = {};
  const order = [];
  const walk = (list, parent) =>
    (list || []).forEach((el, pos) => {
      if (!el || !el.id) {
        return;
      }
      map[el.id] = { el, parent: parent ? parent.id : null, pos };
      order.push(el.id);
      walk(el.elements, el);
    });
  walk(elements, null);
  return { map, order };
}

/** A value as text, its keys in one order: the server gives them back in an order of its own (Oculus). */
const sorted = (v) =>
  JSON.stringify(v, (_key, x) =>
    x && "object" === typeof x && !Array.isArray(x)
      ? Object.fromEntries(
          Object.keys(x)
            .sort()
            .map((k) => [k, x[k]]),
        )
      : x,
  );

/**
 * The elements that changed places among the neighbours they have in both
 * versions: the fewest that explain the new order.
 */
function reordered(A, B) {
  const groups = {};
  B.order.forEach((id) => {
    const a = A.map[id];
    const parent = B.map[id].parent;
    if (a && a.parent === parent) {
      (groups[parent || ""] = groups[parent || ""] || []).push({ id, was: a.pos });
    }
  });
  const out = new Set();
  Object.values(groups).forEach((list) => {
    // The longest run that kept its order; the others moved.
    const best = list.map(() => ({ length: 1, before: -1 }));
    list.forEach((x, i) => {
      for (let j = 0; j < i; j++) {
        if (list[j].was < x.was && best[j].length + 1 > best[i].length) {
          best[i] = { length: best[j].length + 1, before: j };
        }
      }
    });
    let at = best.reduce((top, b, i) => (b.length > best[top].length ? i : top), 0);
    const kept = new Set();
    for (; at >= 0; at = best[at].before) {
      kept.add(at);
    }
    list.forEach((x, i) => !kept.has(i) && out.add(x.id));
  });
  return out;
}

function same(a, b) {
  const scalar = (v) => null === v || undefined === v || "object" !== typeof v;
  if (scalar(a) && scalar(b)) {
    return String(a ?? "") === String(b ?? "");
  }
  return sorted(a) === sorted(b);
}

/** Setting keys whose values differ between two settings objects. */
export function changedKeys(s1, s2) {
  const a = s1 && "object" === typeof s1 && !Array.isArray(s1) ? s1 : {};
  const b = s2 && "object" === typeof s2 && !Array.isArray(s2) ? s2 : {};
  const keys = [];
  new Set([...Object.keys(a), ...Object.keys(b)]).forEach((k) => {
    if (!same(a[k], b[k])) {
      keys.push(k);
    }
  });
  return keys;
}

/**
 * Compare two element trees.
 *
 * @param {Array}  before Older version.
 * @param {Array}  after  Newer version.
 * @param {Object} opts   labelFor( el, key ) → setting name; nameFor( el ) → element name;
 *                        strings: { added, removed, moved, changed } words for the list.
 * @return {{status: Object, changes: Array}} status: id → 'added' | 'removed' | 'changed'.
 *         changes: [{ id, kind, name, fields: [label], text }] in page order.
 */
export function diffVersions(before, after, opts) {
  const o = opts || {};
  const labelFor = o.labelFor || ((el, k) => k.replace(/^_/, "").replace(/_/g, " "));
  const nameFor = o.nameFor || ((el) => el.widgetType || el.elType || "element");
  const words = Object.assign(
    { added: "added", removed: "removed", moved: "moved", changed: "%s changed" },
    o.strings || {},
  );
  const A = indexTree(before);
  const B = indexTree(after);
  const status = {};
  const changes = [];
  const swapped = reordered(A, B);
  const isTopOf = (idx, id, kind) => {
    const p = idx.map[id].parent;
    return !p || status[p] !== kind;
  };
  const describe = (id, kind, el, fields) => {
    const name = nameFor(el);
    let parts;
    if ("changed" === kind) {
      parts = fields.map((f) => (f === words.moved ? f : words.changed.replace("%s", f)));
    } else {
      parts = [words[kind]];
    }
    changes.push({ id, kind, name, fields, text: name + ": " + parts.join(", ") });
  };

  // Newer version, in page order: added and changed elements.
  B.order.forEach((id) => {
    const b = B.map[id];
    const a = A.map[id];
    if (!a) {
      status[id] = "added";
      if (isTopOf(B, id, "added")) {
        describe(id, "added", b.el, []);
      }
      return;
    }
    const fields = [];
    const seen = new Set();
    changedKeys(a.el.settings, b.el.settings).forEach((k) => {
      const label = labelFor(b.el, k);
      if (!seen.has(label)) {
        seen.add(label);
        fields.push(label);
      }
    });
    // A move is another parent, or another place among the same neighbours (a sibling added before it is not a move).
    if (a.parent !== b.parent || swapped.has(id)) {
      fields.push(words.moved);
    }
    if (fields.length) {
      status[id] = "changed";
      describe(id, "changed", b.el, fields);
    }
  });
  // Older version: removed elements (the top of each removed branch).
  A.order.forEach((id) => {
    if (!B.map[id]) {
      status[id] = "removed";
      if (isTopOf(A, id, "removed")) {
        describe(id, "removed", A.map[id].el, []);
      }
    }
  });
  return { status, changes };
}

/** Short readable text of an element (heading title, button text…) for the change list. */
export function elementText(el) {
  const s = (el && el.settings) || {};
  const raw = ["title", "text", "editor", "heading", "title_text", "label", "caption"]
    .map((k) => s[k])
    .find((v) => "string" === typeof v && v.trim());
  if (!raw) {
    return "";
  }
  const t = raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > 32 ? t.slice(0, 30) + "…" : t;
}
