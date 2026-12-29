/**
 * See what changed between two versions: pick two saved revisions, or a
 * revision and the current draft. Both are drawn side by side (server-rendered
 * by the render endpoint), scroll together, and elements that were added
 * (green), removed (red) or changed (amber) are outlined. A list of the
 * changes sits beside them; clicking one scrolls both versions to it.
 */
import { setSheet } from "./sheets";
import { wp } from "./wp";
import { config, useStore, typeOf } from "./store";
import { DEVICES } from "./controls";
import { Icon, Button } from "./ui";
import { diffVersions } from "./version-diff";
import { elementName, deviceLabels } from "./device-preview";

const { useState, useEffect, useRef, useMemo, useLayoutEffect } = wp.element;
const { __, sprintf, _n } = wp.i18n;
const apiFetch = wp.apiFetch;

export const CURRENT = "current";

/** Versions are drawn at a desktop width, then shrunk to fit their column. */
export function desktopWidth() {
  const bp = config.breakpoints || {};
  return Math.max(
    1280,
    (Math.max(bp.laptop || 0, bp.tablet_extra || 0, bp.tablet || 0) || 1024) + 1,
  );
}

/** The name of a setting as people see it in the panel, with its device. */
export function settingLabel(el, key) {
  const dev = DEVICES.find((d) => "desktop" !== d && key.endsWith("_" + d));
  const base = dev ? key.slice(0, -(dev.length + 1)) : key;
  const t = typeOf(el);
  const c = t && (t.controls || []).find((x) => x.name === base);
  const label = c && c.label ? c.label : base.replace(/^_/, "").replace(/_/g, " ");
  const lower = /^[A-Z]{2,}/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1);
  return dev ? lower + " (" + (deviceLabels()[dev] || dev).toLowerCase() + ")" : lower;
}

const WORDS = () => ({
  added: __("added", "blueprint-builder"),
  removed: __("removed", "blueprint-builder"),
  moved: __("moved", "blueprint-builder"),
  /* translators: %s: setting name, e.g. "color" */
  changed: __("%s changed", "blueprint-builder"),
});

function dateLabel(r) {
  return new Date(r.date).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function esc(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;");
}

const FRAME_CSS =
  "html,body{margin:0;background:#fff}body{min-height:100vh}.bpb-invisible{visibility:visible!important}a,button,input,select,textarea,iframe,video{pointer-events:none}" +
  "[data-bpbv]{outline-offset:-3px!important;position:relative}" +
  "[data-bpbv=added]{outline:3px solid #16a34a!important;box-shadow:inset 0 0 0 9999px rgba(22,163,74,.07)!important}" +
  "[data-bpbv=removed]{outline:3px solid #dc2626!important;box-shadow:inset 0 0 0 9999px rgba(220,38,38,.07)!important}" +
  "[data-bpbv=changed]{outline:3px dashed #d97706!important}" +
  ".bpbv-focus{animation:bpbv-pulse 1.2s ease 2}@keyframes bpbv-pulse{50%{outline-width:7px}}";

/** A complete document for one version. Its styles wait in a template for `dressFrame` (the security policy blocks style tags). */
export function srcdoc(render) {
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<template id="bpb-css">' +
    esc(render.css) +
    '</template></head><body><div class="bpb bpb-doc">' +
    (render.html || "") +
    "</div></body></html>"
  );
}

/** Puts a drawn frame's styles on, once it has loaded. */
export function dressFrame(frame) {
  const d = frame && frame.contentDocument;
  const page = d && d.getElementById("bpb-css");
  if (!page) {
    return;
  }
  setSheet(d, "site", config.siteCss || "");
  setSheet(d, "base", config.baseCss || "");
  setSheet(d, "theme", config.themeCss || "");
  setSheet(d, "page", page.content.textContent);
  setSheet(d, "frame", FRAME_CSS);
}

/** One version, drawn at desktop width and shrunk to fit. */
function VersionFrame({ title, render, marks, frameRef, onScroll }) {
  const boxRef = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [loaded, setLoaded] = useState(0);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) {
      return undefined;
    }
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = window.ResizeObserver ? new window.ResizeObserver(read) : null;
    if (ro) {
      ro.observe(el);
    }
    return () => ro && ro.disconnect();
  }, []);
  const doc = useMemo(() => (render ? srcdoc(render) : ""), [render]);
  // Outline what changed once the version has loaded.
  useEffect(() => {
    const d = frameRef.current && frameRef.current.contentDocument;
    if (!d || !loaded) {
      return;
    }
    d.querySelectorAll("[data-bpbv]").forEach((n) => n.removeAttribute("data-bpbv"));
    Object.keys(marks || {}).forEach((id) => {
      const n = d.querySelector(
        '[data-id="' + (window.CSS && window.CSS.escape ? window.CSS.escape(id) : id) + '"]',
      );
      if (n) {
        n.setAttribute("data-bpbv", marks[id]);
      }
    });
  }, [marks, loaded]);
  const W = desktopWidth();
  const scale = size.w ? Math.min(1, size.w / W) : 1;
  return (
    <div className="bpb-vc__frame" ref={boxRef}>
      {!render && <p className="bpb-vc__loading">{__("Loading…", "blueprint-builder")}</p>}
      {render && (
        <iframe
          ref={frameRef}
          title={title}
          srcDoc={doc}
          tabIndex="-1"
          style={{
            width: W + "px",
            height: Math.max(200, Math.round(size.h / scale)) + "px",
            transform: "scale(" + scale + ")",
          }}
          onLoad={() => {
            dressFrame(frameRef.current);
            setLoaded((n) => n + 1);
            const win = frameRef.current && frameRef.current.contentWindow;
            if (win) {
              win.addEventListener("scroll", () => onScroll(win), { passive: true });
            }
          }}
        />
      )}
    </div>
  );
}

function VersionPicker({ id, label, value, onChange, revisions }) {
  return (
    <label className="bpb-vc__pick" htmlFor={id}>
      <span>{label}</span>
      <select
        id={id}
        className="bpb-input bpb-select"
        value={String(value)}
        onChange={(e) => {
          // Oculus: a version's ID is words (its page and its number), not a number.
          const chosen = revisions.find((r) => String(r.id) === e.target.value);
          onChange(chosen ? chosen.id : CURRENT);
        }}
      >
        <option value={CURRENT}>{__("Current draft (in the editor)", "blueprint-builder")}</option>
        {revisions.map((r) => (
          <option key={r.id} value={String(r.id)}>
            {dateLabel(r) +
              (r.author ? " · " + r.author : "") +
              (r.autosave ? " · " + __("autosave", "blueprint-builder") : "")}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * @param {Object}   props
 * @param {Array}    props.revisions List from /revisions (newest first).
 * @param {*}        props.left      Revision id (or CURRENT) shown as "Before".
 * @param {*}        props.right     Revision id (or CURRENT) shown as "After".
 * @param {Function} props.onRestore Load a revision into the editor.
 */
export function VersionCompare({ revisions, left: left0, right: right0, onClose, onRestore }) {
  const { state } = useStore();
  const [left, setLeft] = useState(left0);
  const [right, setRight] = useState(right0);
  const [data, setData] = useState({}); // revision id → { elements, page_settings }
  const [renders, setRenders] = useState({}); // side → render result
  const [err, setErr] = useState("");
  const [sync, setSync] = useState(true);
  const [active, setActive] = useState(null);
  const leftFrame = useRef(null);
  const rightFrame = useRef(null);
  const lock = useRef(0);
  const dialog = useRef(null);

  const seq = useRef({ left: 0, right: 0 });
  const current = useMemo(
    () => ({ elements: state.elements, page_settings: state.pageSettings }),
    [state.elements, state.pageSettings],
  );
  const version = (v) => (CURRENT === v ? current : data[v]);

  // Load the revisions being compared.
  useEffect(() => {
    [left, right].forEach((v) => {
      if (CURRENT !== v && !data[v]) {
        apiFetch({ path: "/bpb/v1/revisions/" + v })
          .then((res) => setData((d) => ({ ...d, [v]: res })))
          .catch((e) =>
            setErr((e && e.message) || __("Could not load that version.", "blueprint-builder")),
          );
      }
    });
  }, [left, right]);

  // Draw each side with the render endpoint.
  const renderSide = (side, v) => {
    const ver = version(v);
    if (!ver) {
      return;
    }
    const n = ++seq.current[side];
    setRenders((r) => ({ ...r, [side]: null }));
    apiFetch({
      path: "/bpb/v1/render",
      method: "POST",
      data: {
        post_id: config.post.id,
        elements: ver.elements || [],
        page_settings:
          ver.page_settings && !Array.isArray(ver.page_settings) ? ver.page_settings : {},
      },
    })
      // Only the latest request for a side counts.
      .then((res) => n === seq.current[side] && setRenders((r) => ({ ...r, [side]: res })))
      .catch((e) =>
        setErr((e && e.message) || __("Could not draw that version.", "blueprint-builder")),
      );
  };
  useEffect(() => {
    renderSide("left", left);
  }, [left, !!version(left)]);
  useEffect(() => {
    renderSide("right", right);
  }, [right, !!version(right)]);

  const a = version(left);
  const b = version(right);
  const diff = useMemo(
    () =>
      a && b
        ? diffVersions(a.elements || [], b.elements || [], {
            labelFor: settingLabel,
            nameFor: elementName,
            strings: WORDS(),
          })
        : null,
    [a, b],
  );
  const norm = (o) => JSON.stringify(!o || (Array.isArray(o) && !o.length) ? {} : o);
  const pageChanged = a && b && norm(a.page_settings) !== norm(b.page_settings);
  const marks = useMemo(() => {
    const out = { left: {}, right: {} };
    Object.entries(diff ? diff.status : {}).forEach(([id, kind]) => {
      if ("removed" !== kind) {
        out.right[id] = kind;
      }
      if ("added" !== kind) {
        out.left[id] = kind;
      }
    });
    return out;
  }, [diff]);

  // Scroll together: the other version follows at the same place on the page.
  const onScroll = (from) => {
    if (!sync || Date.now() < lock.current) {
      return;
    }
    const other = [leftFrame.current, rightFrame.current]
      .map((f) => f && f.contentWindow)
      .find((w) => w && w !== from);
    if (!other) {
      return;
    }
    const max = (w) => Math.max(1, w.document.documentElement.scrollHeight - w.innerHeight);
    lock.current = Date.now() + 60;
    other.scrollTo(0, (from.scrollY / max(from)) * max(other));
  };

  const show = (c) => {
    setActive(c.id);
    lock.current = Date.now() + 900;
    [leftFrame.current, rightFrame.current].forEach((f) => {
      const d = f && f.contentDocument;
      const n =
        d &&
        d.querySelector(
          '[data-id="' + (window.CSS && window.CSS.escape ? window.CSS.escape(c.id) : c.id) + '"]',
        );
      if (n) {
        n.scrollIntoView({ block: "center", behavior: "smooth" });
        n.classList.remove("bpbv-focus");
        // Restart the pulse.
        void n.offsetWidth; // eslint-disable-line no-void
        n.classList.add("bpbv-focus");
      }
    });
  };

  useEffect(() => {
    const prev = document.activeElement;
    if (dialog.current) {
      dialog.current.focus();
    }
    const esc = (e) => "Escape" === e.key && onClose();
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("keydown", esc);
      if (prev && prev.focus) {
        prev.focus();
      }
    };
  }, []);

  const total = diff ? diff.changes.length + (pageChanged ? 1 : 0) : 0;
  const nameOf = (v) => {
    if (CURRENT === v) {
      return __("Current draft", "blueprint-builder");
    }
    const r = revisions.find((x) => x.id === v);
    return r ? dateLabel(r) : "";
  };
  const restoreBtn = (v) =>
    CURRENT !== v &&
    data[v] && (
      <Button variant="secondary" className="bpb-btn--sm" onClick={() => onRestore(data[v])}>
        {__("Restore this version", "blueprint-builder")}
      </Button>
    );
  const KIND = {
    added: __("Added", "blueprint-builder"),
    removed: __("Removed", "blueprint-builder"),
    changed: __("Changed", "blueprint-builder"),
  };

  return (
    <div
      className="bpb-modal"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="bpb-modal__box bpb-vc"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bpb-vc-title"
        tabIndex="-1"
        ref={dialog}
      >
        <div className="bpb-modal__head">
          <h2 id="bpb-vc-title">{__("Compare versions", "blueprint-builder")}</h2>
          <button
            type="button"
            className="bpb-icon-btn"
            onClick={onClose}
            aria-label={__("Close", "blueprint-builder")}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="bpb-vc__bar">
          <VersionPicker
            id="bpb-vc-left"
            label={__("Before", "blueprint-builder")}
            value={left}
            onChange={setLeft}
            revisions={revisions}
          />
          <button
            type="button"
            className="bpb-icon-btn bpb-vc__swap"
            onClick={() => {
              setLeft(right);
              setRight(left);
            }}
            aria-label={__("Swap before and after", "blueprint-builder")}
            title={__("Swap before and after", "blueprint-builder")}
          >
            ⇄
          </button>
          <VersionPicker
            id="bpb-vc-right"
            label={__("After", "blueprint-builder")}
            value={right}
            onChange={setRight}
            revisions={revisions}
          />
          <label className="bpb-vc__sync">
            <input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} />{" "}
            {__("Scroll together", "blueprint-builder")}
          </label>
          <span className="bpb-vc__legend" aria-hidden="true">
            <i className="is-added" />
            {KIND.added}
            <i className="is-removed" />
            {KIND.removed}
            <i className="is-changed" />
            {KIND.changed}
          </span>
        </div>
        {err && (
          <p className="bpb-field__help bpb-field__help--error bpb-vc__err" role="alert">
            {err}
          </p>
        )}
        <div className="bpb-vc__body">
          <div className="bpb-vc__side">
            <div className="bpb-vc__side-head">
              <strong>{nameOf(left)}</strong>
              {restoreBtn(left)}
            </div>
            <VersionFrame
              title={sprintf(__("Before: %s", "blueprint-builder"), nameOf(left))}
              render={renders.left}
              marks={marks.left}
              frameRef={leftFrame}
              onScroll={onScroll}
            />
          </div>
          <div className="bpb-vc__side">
            <div className="bpb-vc__side-head">
              <strong>{nameOf(right)}</strong>
              {restoreBtn(right)}
            </div>
            <VersionFrame
              title={sprintf(__("After: %s", "blueprint-builder"), nameOf(right))}
              render={renders.right}
              marks={marks.right}
              frameRef={rightFrame}
              onScroll={onScroll}
            />
          </div>
          <aside className="bpb-vc__changes" aria-labelledby="bpb-vc-changes">
            <h3 id="bpb-vc-changes">{__("Changes", "blueprint-builder")}</h3>
            <p className="bpb-field__help" aria-live="polite">
              {!diff && __("Loading…", "blueprint-builder")}
              {diff &&
                (total
                  ? /* translators: %d: number of changes */
                    sprintf(_n("%d change.", "%d changes.", total, "blueprint-builder"), total)
                  : __("These two versions are the same.", "blueprint-builder"))}
            </p>
            {diff && total > 0 && (
              <ul className="bpb-vc__list">
                {diff.changes.map((c) => (
                  <li
                    key={c.kind + c.id}
                    className={"is-" + c.kind + (active === c.id ? " is-active" : "")}
                  >
                    <button type="button" onClick={() => show(c)}>
                      <span className="bpb-vc__kind">{KIND[c.kind]}</span>
                      <span>{c.text}</span>
                    </button>
                  </li>
                ))}
                {pageChanged && (
                  <li className="is-changed">
                    <button type="button" disabled>
                      <span className="bpb-vc__kind">{KIND.changed}</span>
                      <span>{__("Page settings changed", "blueprint-builder")}</span>
                    </button>
                  </li>
                )}
              </ul>
            )}
            <p className="bpb-field__help">
              {__(
                "Shown without your theme’s header and footer. Restoring loads a version into the editor; nothing changes on the live site until you save.",
                "blueprint-builder",
              )}
            </p>
          </aside>
        </div>
      </div>
    </div>
  );
}
