/**
 * Library preview: a block, page or saved template drawn in full before it
 * goes on the page, at desktop and phone width side by side, with Insert
 * (or Replace) right there.
 */
import { wp } from "./wp";
import { config } from "./store";
import { Icon, Button } from "./ui";
import { srcdoc, dressFrame, desktopWidth } from "./compare";

const { useState, useEffect, useRef, useLayoutEffect, useMemo } = wp.element;
const { __, sprintf } = wp.i18n;

/** The phone width: a common phone, never wider than the site's mobile breakpoint. */
export function phoneWidth() {
  const m = parseInt((config.breakpoints || {}).mobile, 10) || 767;
  return Math.min(390, m);
}

/** One rendering, drawn at its real width and shrunk to the column, as tall as its content. */
function ScaledFrame({ title, doc, width, label }) {
  const box = useRef(null);
  const frame = useRef(null);
  const [colW, setColW] = useState(0);
  const [h, setH] = useState(600);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) {
      return undefined;
    }
    const read = () => setColW(el.clientWidth);
    read();
    const ro = window.ResizeObserver ? new window.ResizeObserver(read) : null;
    if (ro) {
      ro.observe(el);
    }
    return () => ro && ro.disconnect();
  }, []);
  const measure = () => {
    const d = frame.current && frame.current.contentDocument;
    if (d && d.documentElement) {
      const body = d.body;
      const inner = body && body.firstElementChild;
      const tall = Math.max(inner ? inner.scrollHeight : 0, 120);
      setH(Math.min(12000, Math.ceil(tall)));
    }
  };
  const timers = useRef([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const scale = colW ? Math.min(1, colW / width) : 0;
  return (
    <figure className="bpb-tplprev__frame">
      <figcaption>{label}</figcaption>
      <div
        className="bpb-tplprev__viewport"
        ref={box}
        style={{ height: scale ? Math.round(h * scale) + "px" : undefined }}
      >
        {scale > 0 && (
          <iframe
            ref={frame}
            title={title}
            srcDoc={doc}
            tabIndex="-1"
            style={{ width: width + "px", height: h + "px", transform: "scale(" + scale + ")" }}
            onLoad={() => {
              dressFrame(frame.current);
              measure();
              // Images and fonts arrive later.
              timers.current.push(setTimeout(measure, 400), setTimeout(measure, 1500));
            }}
          />
        )}
      </div>
    </figure>
  );
}

/**
 * @param {Object}   props
 * @param {Object}   props.item         { title, elements } or { title, load } (load returns a promise of elements).
 * @param {boolean}  props.replacing    The library was opened with "Replace with…".
 * @param {string}   props.replaceLabel In insert mode: name of the selected section or Box it can replace instead.
 * @param {Function} props.onInsert     ( elements, title ).
 * @param {Function} props.onReplace    ( elements, title ), insert mode only.
 * @param {Function} props.onBack       Back to the library.
 */
export function TemplatePreview({ item, replacing, replaceLabel, onInsert, onReplace, onBack }) {
  const [elements, setElements] = useState(item.elements || null);
  const [render, setRender] = useState(null);
  const [err, setErr] = useState("");
  const head = useRef(null);
  useEffect(() => {
    if (head.current) {
      head.current.focus();
    }
    if (!item.elements && item.load) {
      item
        .load()
        .then(setElements)
        .catch((e) =>
          setErr((e && e.message) || __("Could not load that template.", "blueprint-builder")),
        );
    }
  }, []);
  useEffect(() => {
    if (!elements) {
      return;
    }
    if (!elements.length) {
      setErr(__("That template is empty.", "blueprint-builder"));
      return;
    }
    wp.apiFetch({
      path: "/bpb/v1/render",
      method: "POST",
      data: { post_id: (config.post || {}).id, elements },
    })
      .then(setRender)
      .catch((e) =>
        setErr((e && e.message) || __("Could not draw the preview.", "blueprint-builder")),
      );
  }, [elements]);
  const doc = useMemo(() => (render ? srcdoc(render) : ""), [render]);
  const ready = !!(elements && elements.length);
  const dw = desktopWidth();
  const pw = phoneWidth();
  return (
    <section className="bpb-tplprev" aria-labelledby="bpb-tplprev-title">
      <div className="bpb-tplprev__bar">
        <Button variant="ghost" className="bpb-btn--sm" onClick={onBack}>
          <Icon name="chevronLeft" size={14} /> {__("Back to the library", "blueprint-builder")}
        </Button>
        <h3 id="bpb-tplprev-title" tabIndex="-1" ref={head}>
          {item.title || __("(no title)", "blueprint-builder")}
        </h3>
        <div className="bpb-tplprev__actions">
          {replacing ? (
            <Button
              variant="primary"
              onClick={() => onInsert(elements, item.title)}
              disabled={!ready}
            >
              {__("Replace", "blueprint-builder")}
            </Button>
          ) : (
            <>
              {replaceLabel && onReplace && (
                /* translators: %s: element name, e.g. Box */
                <Button
                  variant="secondary"
                  onClick={() => onReplace(elements, item.title)}
                  disabled={!ready}
                >
                  {sprintf(__("Replace selected %s", "blueprint-builder"), replaceLabel)}
                </Button>
              )}
              <Button
                variant="primary"
                onClick={() => onInsert(elements, item.title)}
                disabled={!ready}
              >
                {__("Insert", "blueprint-builder")}
              </Button>
            </>
          )}
        </div>
      </div>
      {err && (
        <p className="bpb-field__help bpb-field__help--error" role="alert">
          {err}
        </p>
      )}
      {!err && !render && (
        <p className="bpb-empty-note" role="status">
          {__("Drawing the preview…", "blueprint-builder")}
        </p>
      )}
      {!err && render && (
        <div className="bpb-tplprev__frames">
          {/* translators: %d: width in px */}
          <ScaledFrame
            title={sprintf(__("Desktop preview of %s", "blueprint-builder"), item.title)}
            doc={doc}
            width={dw}
            label={sprintf(__("Desktop · %d px", "blueprint-builder"), dw)}
          />
          {/* translators: %d: width in px */}
          <ScaledFrame
            title={sprintf(__("Phone preview of %s", "blueprint-builder"), item.title)}
            doc={doc}
            width={pw}
            label={sprintf(__("Phone · %d px", "blueprint-builder"), pw)}
          />
        </div>
      )}
      <p className="bpb-field__help">
        {__(
          "This is how it looks with your site’s colors and fonts. Everything stays editable after you insert it.",
          "blueprint-builder",
        )}
      </p>
    </section>
  );
}
