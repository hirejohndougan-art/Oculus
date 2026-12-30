/**
 * Live preview: keeps the canvas in step with the editor state without
 * re-rendering the whole page for every change.
 *
 * - A change to element settings (a slider, a color, typed text) asks the
 *   server for just those elements (/render-elements). Their CSS is swapped in
 *   the canvas, and their markup only when it changed, so slideshows, maps and
 *   open tabs elsewhere on the page carry on.
 * - Anything else (elements added, moved or removed; page settings; presets…)
 *   renders the whole page, as before.
 * - Tables of contents list the page's headings in the canvas. After an
 *   element update on a page that has one, the canvas rebuilds its list from
 *   the headings as they are now, so a changed heading shows there at once.
 *
 * One request is in flight at a time and the next one always uses the latest
 * state, so a slider drag gets steady updates instead of a queue of stale ones,
 * and answers arrive in the order the changes were made.
 *
 * The tree diff is pure (no React, no WordPress) so tests/js can run it.
 */
import { sourcesKey } from "./sources";
import { wp } from "./wp";

/** More changed elements than this in one go renders the whole page instead. */
export const PATCH_MAX = 30;

function sameJson(a, b) {
  if (a === b) {
    return true;
  }
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch (e) {
    return false;
  }
}

function sameNode(a, b) {
  return (
    a.id === b.id &&
    a.elType === b.elType &&
    (a.widgetType || "") === (b.widgetType || "") &&
    !!a.isInner === !!b.isInner
  );
}

/** True when two lists hold the same elements in the same places, all the way down (settings aside). */
export function sameShape(a, b) {
  a = a || [];
  b = b || [];
  if (a === b) {
    return true;
  }
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (!sameNode(a[i], b[i]) || !sameShape(a[i].elements, b[i].elements)) {
      return false;
    }
  }
  return true;
}

/**
 * Elements whose settings differ between two trees of the same shape.
 *
 * @return {Array|null} [ { el, prev, parent } ] for the outermost changed elements
 *                      (each re-render covers its children), or null when the
 *                      shape changed and the page needs a full render.
 */
export function changedElements(before, after) {
  const out = [];
  const walk = (a, b, parentKind) => {
    a = a || [];
    b = b || [];
    if (a === b) {
      return true;
    }
    if (a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      const y = b[i];
      if (x === y) {
        continue;
      }
      if (!x || !y || !sameNode(x, y)) {
        return false;
      }
      if (x.settings !== y.settings && !sameJson(x.settings || {}, y.settings || {})) {
        if (!sameShape(x.elements, y.elements)) {
          return false;
        }
        out.push({ el: y, prev: x, parent: parentKind });
        continue;
      }
      if (!walk(x.elements, y.elements, childKind(y, parentKind))) {
        return false;
      }
    }
    return true;
  };
  return walk(before, after, "root") ? out : null;
}

/** Widgets whose canvas markup depends on the rest of the page (the headings it lists). */
export const PAGE_AWARE = ["table-of-contents"];

/** Does the tree hold a widget that lists other elements (a table of contents)? */
export function hasPageAware(list) {
  for (const el of list || []) {
    if ("widget" === el.elType && PAGE_AWARE.includes(el.widgetType)) {
      return true;
    }
    if (hasPageAware(el.elements)) {
      return true;
    }
  }
  return false;
}

/** What an element's children sit in, as the server's Document::NESTING names it. */
export function childKind(el, parentKind) {
  if ("container" === el.elType) {
    return "container";
  }
  if ("section" === el.elType) {
    return el.isInner ? "inner-section" : "section";
  }
  if ("column" === el.elType) {
    return "inner-section" === parentKind ? "inner-column" : "column";
  }
  if ("component" === el.widgetType) {
    return "slots";
  }
  if ("widget" === el.elType) {
    return "nested"; // Tabs, Accordion, Toggle and Off-Canvas items (Document::NESTING).
  }
  return "container";
}

/** Find an element and the kind of place it sits in. */
function locate(list, id, parentKind = "root") {
  for (const el of list || []) {
    if (el.id === id) {
      return { el, parent: parentKind };
    }
    const f = locate(el.elements, id, childKind(el, parentKind));
    if (f) {
      return f;
    }
  }
  return null;
}

/**
 * The preview pipeline.
 *
 * @param {Object}   o
 * @param {Function} o.fetch      wp.apiFetch.
 * @param {Function} o.state      Latest editor state.
 * @param {Function} o.canvas     The canvas API (null while it loads).
 * @param {Function} o.postId     Post being edited.
 * @param {Function} o.stylebook  True while the style book is shown.
 * @param {Function} o.busy       Called with true/false around requests.
 * @param {Function} o.error      Called with a message when a render fails.
 * @param {Function} [o.drawn]    Called when the canvas shows an answer (Oculus).
 */
export function createPreview(o) {
  let inflight = false;
  let want = null; // null | 'patch' | 'full'
  let shown = null; // the elements the canvas shows (or will, once the request in flight is answered)
  let forced = new Map(); // id => settings to lay over it: re-render even if unchanged (after typing on the canvas)
  let gen = 0; // bumped by reset(): answers to older requests are dropped

  const done = () => {
    inflight = false;
    if (want) {
      pump();
    } else {
      o.busy(false);
    }
  };

  function sendFull(st) {
    const my = gen;
    const canvas = o.canvas();
    shown = st.elements;
    forced = new Map();
    const sb = o.stylebook();
    const req = sb
      ? { path: "/bpb/v1/stylebook" }
      : {
          path: "/bpb/v1/render",
          method: "POST",
          data: {
            post_id: o.postId(),
            elements: st.elements,
            page_settings: st.pageSettings,
            parts: 1,
          },
        };
    return o
      .fetch(req)
      .then((res) => {
        const c = o.canvas();
        if (my !== gen || !c || c !== canvas) {
          return;
        }
        c.render(res.html, res.css, res.fonts, res.css_parts || null);
        c.select(o.state().selectedId);
        if (o.drawn) {
          o.drawn();
        }
      })
      .catch((e) => {
        if (my === gen) {
          shown = null;
          o.error(e);
        }
      });
  }

  function sendPatch(st, items) {
    const my = gen;
    const canvas = o.canvas();
    shown = st.elements;
    return o
      .fetch({
        path: "/bpb/v1/render-elements",
        method: "POST",
        data: {
          post_id: o.postId(),
          page_settings: st.pageSettings,
          items: items.map((it) => ({
            element: it.el,
            previous: it.prev || undefined,
            parent: it.parent,
          })),
        },
      })
      .then((res) => {
        const c = o.canvas();
        if (my !== gen || !c || c !== canvas) {
          return;
        }
        if (
          !c.patch ||
          false === c.patch((res && res.items) || []) ||
          (res.items || []).length < items.length
        ) {
          // The canvas couldn't place it (markup it doesn't recognise): render the page.
          want = "full";
        } else if (c.editingId && c.editingId()) {
          // Someone is typing on the canvas: drawing the page again would take the text from under
          // them. When they stop, the element is asked for once more (refresh), and then the page.
          return;
        } else if (c.refreshToc && hasPageAware(st.elements) && false === c.refreshToc()) {
          // A heading or the table of contents may have changed. It is written with the
          // page, and this canvas can't list the headings again by itself: render the page (S-2220).
          want = "full";
        }
        if (o.drawn) {
          o.drawn();
        }
      })
      .catch(() => {
        if (my === gen) {
          want = "full";
        }
      });
  }

  function pump() {
    if (inflight || !want || !o.canvas()) {
      return;
    }
    const st = o.state();
    let kind = want;
    want = null;
    let items = null;
    if ("patch" === kind) {
      const changed = shown && !o.stylebook() ? changedElements(shown, st.elements) : null;
      // The page's sources follow its pictures (S-2750): they are drawn with the whole page.
      const sources = changed && changed.length && sourcesKey(st.elements) !== sourcesKey(shown);
      if (null === changed || changed.length > PATCH_MAX || sources) {
        kind = "full";
      } else {
        items = changed;
        const ids = new Set(items.map((it) => it.el.id));
        forced.forEach((patch, id) => {
          const f = locate(st.elements, id);
          if (!f) {
            return;
          }
          // The editor state may not hold the last typed text yet: lay it over.
          const el = patch ? { ...f.el, settings: { ...(f.el.settings || {}), ...patch } } : f.el;
          const at = items.findIndex((it) => it.el.id === id);
          if (at >= 0) {
            items[at] = { el, prev: null, parent: f.parent };
          } else if (!ids.has(id)) {
            items.push({ el, prev: null, parent: f.parent });
          }
        });
        forced = new Map();
        if (!items.length) {
          shown = st.elements;
          o.busy(false);
          return;
        }
      }
    }
    inflight = true;
    o.busy(true);
    const my = gen;
    const finish = () => my === gen && done();
    ("full" === kind ? sendFull(st) : sendPatch(st, items)).then(finish, finish);
  }

  return {
    /** Elements changed: update what changed (or the page when the layout changed). */
    change() {
      if ("full" !== want) {
        want = "patch";
      }
      pump();
    },
    /** Render the whole page. */
    full() {
      want = "full";
      pump();
    },
    /**
     * Render this element again from the server even if its settings look
     * unchanged, with `patch` laid over its settings (typing on the canvas
     * just ended and the state may not hold the last keystrokes yet).
     */
    refresh(id, patch) {
      forced.set(id, patch || null);
      this.change();
    },
    /** A new canvas (another document opened): forget what was shown and render it fresh. */
    reset() {
      gen++;
      inflight = false;
      shown = null;
      forced = new Map();
      want = "full";
      pump();
    },
  };
}
