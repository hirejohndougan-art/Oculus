/**
 * Notes pinned to a point on an element: the pins drawn over the canvas
 * (while the Notes panel is open) and picking the point to pin a new note
 * to. Runs from the editor on the canvas document, so canvas.js needs no
 * part in it.
 */
import { setSheet } from "./sheets";

const LAYER_ID = "bpb-note-pins";

function esc(id) {
  return window.CSS && window.CSS.escape ? window.CSS.escape(id) : String(id).replace(/"/g, '\\"');
}

/** The element's box on the canvas. */
function nodeOf(doc, id) {
  const root = doc && (doc.getElementById("bpb-root") || doc.body);
  return root ? root.querySelector('[data-id="' + esc(id) + '"]') : null;
}

/** Fractions (0–1) of a point inside a box. */
export function pointIn(rect, x, y) {
  const f = (v, a, len) => (len > 0 ? Math.max(0, Math.min(1, (v - a) / len)) : 0.5);
  return {
    x: Math.round(f(x, rect.left, rect.width) * 10000) / 10000,
    y: Math.round(f(y, rect.top, rect.height) * 10000) / 10000,
  };
}

/** Pin position in page coordinates. */
export function pinPosition(rect, pin, scrollX, scrollY) {
  return {
    left: rect.left + scrollX + rect.width * pin.x,
    top: rect.top + scrollY + rect.height * pin.y,
  };
}

function ensureStyle(doc) {
  setSheet(
    doc,
    LAYER_ID + "-css",
    "#" +
      LAYER_ID +
      "{position:absolute;left:0;top:0;width:0;height:0;z-index:99990;pointer-events:none}" +
      ".bpb-note-pin{position:absolute;transform:translate(-50%,-100%);display:grid;place-items:center;min-width:26px;height:26px;padding:0 6px;border:2px solid #fff;border-radius:13px 13px 13px 2px;background:#b45309;color:#fff;font:600 12px/1 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3);cursor:pointer;pointer-events:auto}" +
      ".bpb-note-pin:hover,.bpb-note-pin:focus-visible,.bpb-note-pin.is-active{background:#7c2d12;outline:2px solid #fbbf24;outline-offset:1px}" +
      ".bpb-note-pin.is-new{background:#2563eb}" +
      "html.bpb-pin-picking,html.bpb-pin-picking *{cursor:crosshair!important}" +
      ".bpb-pin-target{outline:2px dashed #2563eb!important;outline-offset:2px}" +
      "@media (prefers-reduced-motion:no-preference){.bpb-note-pin{transition:background .12s}}",
  );
}

/**
 * Draw pins for the notes that have one. Returns a function that removes them.
 *
 * @param {Document} doc     Canvas document.
 * @param {Array}    pins    [{ id, el, pin:{x,y}, label, active, isNew }].
 * @param {Function} onOpen  Called with the note when its pin is clicked.
 */
export function drawPins(doc, pins, onOpen) {
  if (!doc || !doc.body) {
    return () => {};
  }
  ensureStyle(doc);
  let layer = doc.getElementById(LAYER_ID);
  if (!layer) {
    layer = doc.createElement("div");
    layer.id = LAYER_ID;
    doc.body.appendChild(layer);
  }
  layer.textContent = "";
  const win = doc.defaultView;
  const items = pins.map((p, i) => {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "bpb-note-pin" + (p.active ? " is-active" : "") + (p.isNew ? " is-new" : "");
    b.textContent = p.isNew ? "+" : String(i + 1);
    b.setAttribute("aria-label", p.label);
    b.title = p.label;
    b.addEventListener("mousedown", (e) => e.stopPropagation(), true);
    b.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (onOpen && !p.isNew) {
        onOpen(p);
      }
    });
    layer.appendChild(b);
    return { p, b };
  });
  const place = () => {
    items.forEach(({ p, b }) => {
      const n = nodeOf(doc, p.el);
      if (!n) {
        b.hidden = true;
        return;
      }
      b.hidden = false;
      const pos = pinPosition(n.getBoundingClientRect(), p.pin, win.scrollX, win.scrollY);
      b.style.left = pos.left + "px";
      b.style.top = pos.top + "px";
    });
  };
  let raf = 0;
  const schedule = () => {
    if (!raf) {
      raf = win.requestAnimationFrame(() => {
        raf = 0;
        place();
      });
    }
  };
  place();
  win.addEventListener("resize", schedule);
  win.addEventListener("scroll", schedule, true);
  const root = doc.getElementById("bpb-root") || doc.body;
  const mo = win.MutationObserver ? new win.MutationObserver(schedule) : null;
  if (mo) {
    mo.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class"],
    });
  }
  // Images and fonts change sizes without a mutation.
  const iv = win.setInterval(schedule, 1500);
  return () => {
    win.removeEventListener("resize", schedule);
    win.removeEventListener("scroll", schedule, true);
    if (mo) {
      mo.disconnect();
    }
    win.clearInterval(iv);
    if (raf) {
      win.cancelAnimationFrame(raf);
    }
    if (layer.parentNode) {
      layer.parentNode.removeChild(layer);
    }
  };
}

/**
 * Let the user click a point on an element. Resolves with { x, y }
 * (fractions of the element's box), or null when cancelled (Escape, or a
 * click outside the element).
 */
export function pickPoint(doc, id) {
  return new Promise((resolve) => {
    const n = nodeOf(doc, id);
    if (!doc || !n) {
      resolve(null);
      return;
    }
    ensureStyle(doc);
    doc.documentElement.classList.add("bpb-pin-picking");
    n.classList.add("bpb-pin-target");
    const parentDoc = window.document;
    const done = (v) => {
      doc.removeEventListener("click", click, true);
      doc.removeEventListener("mousedown", stop, true);
      doc.removeEventListener("keydown", key, true);
      parentDoc.removeEventListener("keydown", key, true);
      doc.documentElement.classList.remove("bpb-pin-picking");
      n.classList.remove("bpb-pin-target");
      resolve(v);
    };
    const stop = (e) => {
      // No selection change or drag while picking.
      e.preventDefault();
      e.stopPropagation();
    };
    const click = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const r = n.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
        done(null);
        return;
      }
      done(pointIn(r, e.clientX, e.clientY));
    };
    const key = (e) => {
      if ("Escape" === e.key) {
        e.preventDefault();
        e.stopPropagation();
        done(null);
      } else if ("Enter" === e.key) {
        // Keyboard: pin to the middle of the element.
        e.preventDefault();
        e.stopPropagation();
        done({ x: 0.5, y: 0.5 });
      }
    };
    doc.addEventListener("mousedown", stop, true);
    doc.addEventListener("click", click, true);
    doc.addEventListener("keydown", key, true);
    parentDoc.addEventListener("keydown", key, true);
    n.scrollIntoView({ block: "nearest" });
  });
}
