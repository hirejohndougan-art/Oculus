/**
 * Real device preview: the canvas inside a device frame at the exact width
 * the site's breakpoint uses, with a size readout, portrait/landscape for
 * tablet and phone, and "Changed on this device" (every element with its
 * own values for the device, with a list to jump to them or clear them).
 */
import { wp } from "./wp";
import { config, useStore, typeOf, titleOf, isLocked, CONTENT_ONLY } from "./store";
import { Icon } from "./ui";
import * as tree from "./tree";
import { frameSize, stylesAt, fitScale, deviceOverrides, clearDevice } from "./device-changes";
import { snapWidth, deskLayout, DESK_ZOOMS, FIT_DESKTOP, MIN_W, MAX_W } from "./preview-width";
import { elementText } from "./version-diff";

const { useState, useEffect, useRef, useLayoutEffect } = wp.element;
const { __, sprintf, _n } = wp.i18n;

/** Space around the frame, and the bezel drawn around it, in px. */
const MARGIN = 24;
const BEZEL = { phone: 12, tablet: 16, window: 0 };
const WINDOW_BAR = 26;

export function deviceLabels() {
  return {
    desktop: __("Desktop", "blueprint-builder"),
    widescreen: __("Widescreen", "blueprint-builder"),
    laptop: __("Laptop", "blueprint-builder"),
    tablet_extra: __("Tablet (landscape)", "blueprint-builder"),
    tablet: __("Tablet", "blueprint-builder"),
    mobile_extra: __("Mobile (landscape)", "blueprint-builder"),
    mobile: __("Mobile", "blueprint-builder"),
  };
}

function pref(key, def) {
  try {
    const v = window.localStorage.getItem(key);
    return null === v ? def : v;
  } catch (e) {
    return def;
  }
}
function setPref(key, v) {
  try {
    window.localStorage.setItem(key, v);
  } catch (e) {}
}

/** Size of an element, kept up to date. */
function useSize(ref) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) {
      return undefined;
    }
    const read = () =>
      setSize((old) =>
        old.w === el.clientWidth && old.h === el.clientHeight
          ? old
          : { w: el.clientWidth, h: el.clientHeight },
      );
    read();
    if (!window.ResizeObserver) {
      window.addEventListener("resize", read);
      return () => window.removeEventListener("resize", read);
    }
    const ro = new window.ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return size;
}

/**
 * The stage around the canvas iframe. The iframe (children) always sits at
 * the same place in the tree so switching devices never reloads it.
 *
 * The canvas edge can be dragged to any width (snapping to the site's
 * breakpoints), showing the width and which device's styles apply there;
 * the desktop canvas can be zoomed out or fitted.
 *
 * @param {Object}   props
 * @param {string}   props.device       Device being edited.
 * @param {string}   props.desktopWidth CSS width for desktop.
 * @param {number}   props.desktopMin   Narrowest the desktop canvas may be and still show desktop styles;
 *                                      a narrower stage shows it zoomed out to fit instead of cut off.
 * @param {Function} props.onScale      Called with the current zoom (1 = actual size).
 * @param {boolean}  props.changesOn    "Changed on this device" is on.
 * @param {Function} props.setChangesOn Toggle it.
 * @param {number}   props.changeCount  How many elements have their own values here.
 * @param {*}        props.panel        The changes panel, shown over the stage.
 */
export function DeviceStage({
  device,
  desktopWidth,
  desktopMin,
  onScale,
  changesOn,
  setChangesOn,
  changeCount,
  panel,
  children,
}) {
  const areaRef = useRef(null);
  const area = useSize(areaRef);
  const [landscape, setLandscape] = useState(() => "1" === pref("bpb-landscape-" + device, "0"));
  const [actual, setActual] = useState(() => "1" === pref("bpb-zoom-actual", "0"));
  // A width dragged by hand (null = the device's own width). Cleared when the device changes.
  const [customW, setCustomW] = useState(null);
  const [snapped, setSnapped] = useState(null);
  const drag = useRef(null);
  const [, bump] = useState(0);
  const [deskZoom, setDeskZoom] = useState(() => {
    const v = pref("bpb-desk-zoom", "auto");
    return DESK_ZOOMS.includes(v) ? v : "auto";
  });
  useEffect(() => {
    setLandscape("1" === pref("bpb-landscape-" + device, "0"));
    setCustomW(null);
  }, [device]);

  const bp = config.breakpoints || {};
  const base = frameSize(device, bp, landscape);
  // A custom width keeps the device's frame (a desktop gets a browser window).
  const frame = customW
    ? { ...(base || { h: null, chrome: "window" }), w: customW, rotatable: false, custom: true }
    : base;
  const labels = deviceLabels();
  let scale = 1;
  let w = 0;
  let h = 0;
  let bezel = 0;
  let bar = 0;
  if (frame) {
    bezel = BEZEL[frame.chrome] || 0;
    bar = "window" === frame.chrome ? WINDOW_BAR : 0;
    const padW = 2 * MARGIN + 2 * bezel;
    const padH = 2 * MARGIN + 2 * bezel + bar;
    w = frame.w;
    if (drag.current) {
      scale = drag.current.scale; // Steady zoom while dragging.
    } else {
      scale =
        actual || !area.w
          ? 1
          : fitScale(
              { w: frame.w, h: frame.h },
              Math.max(100, area.w - padW),
              frame.h ? Math.max(100, area.h - padH) : 0,
              0,
            );
    }
    // Window frames (laptop, widescreen) fill the height that's there.
    h = frame.h || Math.max(200, Math.round((area.h - padH) / scale));
  }
  // Desktop: 100%, zoomed out to fit a narrow stage (so desktop styles still apply), or a chosen zoom.
  const desk = !frame ? deskLayout(deskZoom, area.w, desktopMin) : null;
  const fitDesktop = !!(desk && desk.width);
  if (fitDesktop) {
    scale = desk.scale;
  }
  useEffect(() => {
    if (onScale) {
      onScale(scale);
    }
  }, [scale]);

  const turn = () => {
    setLandscape(!landscape);
    setPref("bpb-landscape-" + device, landscape ? "0" : "1");
  };
  const zoom = (v) => {
    setActual(v);
    setPref("bpb-zoom-actual", v ? "1" : "0");
  };
  const pickDeskZoom = (v) => {
    setDeskZoom(v);
    setPref("bpb-desk-zoom", v);
  };
  const shows = frame ? stylesAt(w, bp) : device;
  const name = labels[device] || device;

  /* Dragging the canvas edge. The frame is centered, so the edge moves half as far as the width changes. */
  const currentWidth = () => {
    if (frame) {
      return frame.w;
    }
    const wrap = areaRef.current && areaRef.current.querySelector(".bpb-frame-wrap");
    return Math.round((wrap ? wrap.getBoundingClientRect().width : area.w) / (scale || 1));
  };
  const startDrag = (e) => {
    if (0 !== e.button) {
      return;
    }
    e.preventDefault();
    const grip = e.currentTarget;
    try {
      grip.setPointerCapture(e.pointerId);
    } catch (err) {}
    const startW = currentWidth();
    // A desktop drag starts from 100% so the edge follows the pointer.
    drag.current = { x: e.clientX, w: startW, scale: scale || 1, centered: !!frame || !fitDesktop };
    const move = (ev) => {
      const d = drag.current;
      if (!d) {
        return;
      }
      const raw = d.w + ((ev.clientX - d.x) * (d.centered ? 2 : 1)) / d.scale;
      const r = ev.altKey
        ? { w: Math.max(MIN_W, Math.min(MAX_W, Math.round(raw))), snapped: null }
        : snapWidth(raw, bp, 10 / d.scale);
      setCustomW(r.w);
      setSnapped(r.snapped);
    };
    const up = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("lostpointercapture", up);
      drag.current = null;
      setSnapped(null);
      bump((n) => n + 1); // Re-render with the fitted zoom.
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("lostpointercapture", up);
  };
  const gripKey = (e) => {
    const step = e.shiftKey ? 50 : 10;
    if ("ArrowLeft" === e.key || "ArrowRight" === e.key) {
      e.preventDefault();
      e.stopPropagation();
      const next = Math.max(
        MIN_W,
        Math.min(MAX_W, currentWidth() + ("ArrowRight" === e.key ? step : -step)),
      );
      setCustomW(next);
    } else if ("Home" === e.key || "End" === e.key) {
      e.preventDefault();
      setCustomW("Home" === e.key ? MIN_W : MAX_W);
    } else if ("Enter" === e.key || "Escape" === e.key) {
      if (customW) {
        e.preventDefault();
        e.stopPropagation();
        setCustomW(null);
      }
    }
  };
  const stylesName = labels[shows] || shows;
  /* translators: 1: width in px, 2: device whose styles apply, e.g. "Tablet" */
  const widthText = sprintf(
    __("%1$d px · %2$s styles", "blueprint-builder"),
    frame ? w : currentWidthGuess(area.w, scale, desk),
    stylesName,
  );

  let frameStyle = frame
    ? {
        width: w + "px",
        height: h + "px",
        transform: 1 === scale ? "none" : "scale(" + scale + ")",
      }
    : { width: desktopWidth };
  // The outer box takes the frame's on-screen size, so scrolling works at 100%.
  let outerStyle = frame
    ? {
        width: Math.round(w * scale) + 2 * bezel + "px",
        height: Math.round(h * scale) + 2 * bezel + bar + "px",
        padding: bezel + "px",
        paddingTop: bezel + bar + "px",
      }
    : null;
  if (fitDesktop) {
    frameStyle = {
      width: desk.width + "px",
      height: Math.ceil(area.h / scale) + "px",
      transform: "scale(" + scale + ")",
      transformOrigin: "0 0",
    };
    outerStyle = null; // .is-fit .bpb-device in editor.css: clipped, never scrolled (not even by scrollIntoView).
  }
  const zoomNames = {
    auto: __("Auto", "blueprint-builder"),
    fit: __("Fit", "blueprint-builder"),
    0.75: "75%",
    0.5: "50%",
  };
  const zoomTips = {
    auto: __(
      "100%, zoomed out only when the screen is too narrow for desktop styles",
      "blueprint-builder",
    ),
    fit: sprintf(__("Show a %dpx wide desktop in full", "blueprint-builder"), FIT_DESKTOP),
    0.75: __("Zoom out to 75%: see the page as on a wider screen", "blueprint-builder"),
    0.5: __("Zoom out to 50%", "blueprint-builder"),
  };

  return (
    <div
      className={
        "bpb-devstage" +
        (frame ? " has-frame" : "") +
        (fitDesktop ? " is-fit" : "") +
        (customW ? " has-custom" : "")
      }
      data-scale={scale}
    >
      {frame && (
        <div
          className="bpb-devbar"
          role="toolbar"
          aria-label={__("Device preview", "blueprint-builder")}
        >
          <span className="bpb-devbar__size" aria-live={drag.current ? "off" : "polite"}>
            <Icon name={device} size={16} />
            <strong>{name}</strong>
            {/* translators: 1: width in px, 2: height in px */}
            <span>{sprintf(__("%1$d × %2$d px", "blueprint-builder"), w, h)}</span>
            {customW && (
              <span className="bpb-devbar__styles">
                {sprintf(__("%s styles", "blueprint-builder"), stylesName)}
              </span>
            )}
            {scale < 1 && (
              <span className="bpb-devbar__zoom">
                {sprintf(__("shown at %d%%", "blueprint-builder"), Math.round(scale * 100))}
              </span>
            )}
          </span>
          {customW && (
            <button
              type="button"
              className="bpb-devbar__btn"
              onClick={() => setCustomW(null)}
              title={sprintf(__("Back to the %s width", "blueprint-builder"), name)}
            >
              <Icon name="undo" size={15} />
              <span>{__("Reset width", "blueprint-builder")}</span>
            </button>
          )}
          {frame.rotatable && (
            <button
              type="button"
              className="bpb-devbar__btn"
              aria-pressed={landscape}
              onClick={turn}
              title={
                landscape
                  ? __("Turn to portrait", "blueprint-builder")
                  : __("Turn to landscape", "blueprint-builder")
              }
            >
              <Icon name="rotate" size={15} />
              <span>
                {landscape
                  ? __("Landscape", "blueprint-builder")
                  : __("Portrait", "blueprint-builder")}
              </span>
            </button>
          )}
          <div
            className="bpb-seg bpb-devbar__seg"
            role="group"
            aria-label={__("Zoom", "blueprint-builder")}
          >
            <button
              type="button"
              className={actual ? "" : "is-active"}
              aria-pressed={!actual}
              onClick={() => zoom(false)}
            >
              {__("Fit", "blueprint-builder")}
            </button>
            <button
              type="button"
              className={actual ? "is-active" : ""}
              aria-pressed={actual}
              onClick={() => zoom(true)}
            >
              100%
            </button>
          </div>
          <button
            type="button"
            className={"bpb-devbar__btn bpb-devbar__changes" + (changesOn ? " is-on" : "")}
            aria-pressed={changesOn}
            onClick={() => setChangesOn(!changesOn)}
            title={__(
              "Outline every element that has its own settings on this device",
              "blueprint-builder",
            )}
          >
            <Icon name="outlines" size={15} />
            <span>{__("Changed on this device", "blueprint-builder")}</span>
            <span className="bpb-devbar__count">{changeCount}</span>
          </button>
          {shows !== device && (
            <p className="bpb-devbar__note" role="note">
              {/* translators: 1: device that applies at this width, 2: device being edited */}
              {sprintf(
                __(
                  "At this width visitors get the %1$s styles. Your changes still go to %2$s.",
                  "blueprint-builder",
                ),
                labels[shows] || shows,
                name,
              )}
            </p>
          )}
        </div>
      )}
      <div className="bpb-devstage__area" ref={areaRef}>
        <div
          className={"bpb-device" + (frame ? " bpb-device--" + frame.chrome : "")}
          style={outerStyle}
        >
          {frame && "window" === frame.chrome && (
            <span className="bpb-device__bar" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          )}
          <div className="bpb-frame-wrap" style={frameStyle}>
            {children}
          </div>
          <div
            className={"bpb-devstage__grip" + (snapped ? " is-snapped" : "")}
            role="separator"
            aria-orientation="vertical"
            tabIndex={0}
            aria-label={__(
              "Preview width. Drag, or use the arrow keys; Enter goes back to the device width.",
              "blueprint-builder",
            )}
            aria-valuemin={MIN_W}
            aria-valuemax={MAX_W}
            aria-valuenow={frame ? w : currentWidthGuess(area.w, scale, desk)}
            aria-valuetext={widthText}
            title={__(
              "Drag to any width. Snaps to breakpoints (hold Alt not to snap). Double-click to reset.",
              "blueprint-builder",
            )}
            onPointerDown={startDrag}
            onDoubleClick={() => setCustomW(null)}
            onKeyDown={gripKey}
          >
            <span className="bpb-devstage__grip-bar" aria-hidden="true" />
          </div>
        </div>
        {drag.current && (
          <div className="bpb-devstage__readout" aria-hidden="true">
            {widthText}
            {snapped ? " · " + __("breakpoint", "blueprint-builder") : ""}
          </div>
        )}
      </div>
      {!frame && (
        <div
          className="bpb-zoomctl"
          role="group"
          aria-label={__("Desktop zoom", "blueprint-builder")}
        >
          <span className="bpb-zoomctl__info">
            {widthText}
            {scale < 1 ? " · " + Math.round(scale * 100) + "%" : ""}
          </span>
          {DESK_ZOOMS.map((z) => (
            <button
              key={z}
              type="button"
              className={deskZoom === z ? "is-active" : ""}
              aria-pressed={deskZoom === z}
              title={zoomTips[z]}
              onClick={() => pickDeskZoom(z)}
            >
              {zoomNames[z]}
            </button>
          ))}
        </div>
      )}
      {frame && changesOn && panel}
    </div>
  );
}

/** The desktop canvas width shown in the readout. */
function currentWidthGuess(areaW, scale, desk) {
  if (desk && desk.width) {
    return desk.width;
  }
  return Math.round((areaW || 0) / (scale || 1));
}

/* ------------------------------------------------------------------ */
/* Changed on this device                                              */
/* ------------------------------------------------------------------ */

function lower(s) {
  const t = String(s || "").trim();
  // Keep acronyms (URL, CSS…) as they are.
  return /^[A-Z]{2,}/.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1);
}

/** Plain names for the settings an element has for this device. */
export function changeLabels(el, keys, device) {
  const type = typeOf(el);
  const controls = (type && type.controls) || [];
  const suf = "_" + device;
  const names = [];
  keys.forEach(({ key, sub }) => {
    let label;
    if (null === sub) {
      const base = key.slice(0, -suf.length);
      const c = controls.find((x) => x.name === base);
      label = c && c.label ? c.label : base.replace(/^_/, "").replace(/_/g, " ");
    } else {
      const c = controls.find((x) => x.name === key);
      const group = c && c.label ? c.label : key.replace(/^_/, "").replace(/_/g, " ");
      const part = sub.slice(0, -suf.length).replace(/_/g, " ");
      label =
        group +
        " " +
        ("size" === part && /typo/i.test(key) ? __("font size", "blueprint-builder") : part);
    }
    label = lower(label);
    if (!names.includes(label)) {
      names.push(label);
    }
  });
  return names;
}

export function elementName(el) {
  const text = elementText(el);
  /* translators: 1: element type, 2: its text */
  return text ? sprintf(__("%1$s “%2$s”", "blueprint-builder"), titleOf(el), text) : titleOf(el);
}

export function DeviceChangesPanel({ device, onClose, toast }) {
  const { state, dispatch } = useStore();
  const list = deviceOverrides(state.elements, device);
  const name = deviceLabels()[device] || device;
  const clear = (item) => {
    if (isLocked(state.elements, item.id)) {
      toast(
        __("That element is locked. Unlock it first (right-click › Unlock).", "blueprint-builder"),
        "info",
      );
      return;
    }
    const next = tree.update(state.elements, item.id, (el) => clearDevice(el, device));
    /* translators: 1: device name, 2: element name */
    dispatch({
      type: "SET_ELEMENTS",
      elements: next,
      label: sprintf(
        __("Cleared %1$s changes on %2$s", "blueprint-builder"),
        name,
        titleOf(item.el),
      ),
    });
    toast(
      __("Cleared. It now follows the larger screen sizes. Undo with Ctrl+Z.", "blueprint-builder"),
      "success",
    );
  };
  return (
    <section className="bpb-devchanges" aria-labelledby="bpb-devchanges-title">
      <div className="bpb-devchanges__head">
        <h2 id="bpb-devchanges-title">{sprintf(__("Changed on %s", "blueprint-builder"), name)}</h2>
        <button
          type="button"
          className="bpb-icon-btn"
          onClick={onClose}
          aria-label={__("Close", "blueprint-builder")}
        >
          <Icon name="close" size={16} />
        </button>
      </div>
      <p className="bpb-field__help">
        {list.length
          ? /* translators: 1: number of elements, 2: device name */
            sprintf(
              _n(
                "%1$d element has its own settings on %2$s. Everything else follows the larger screen sizes.",
                "%1$d elements have their own settings on %2$s. Everything else follows the larger screen sizes.",
                list.length,
                "blueprint-builder",
              ),
              list.length,
              name,
            )
          : sprintf(
              __(
                "Nothing has its own settings on %s yet. Everything follows the larger screen sizes.",
                "blueprint-builder",
              ),
              name,
            )}
      </p>
      {list.length > 0 && (
        <ul className="bpb-devchanges__list">
          {list.map((item) => (
            <li key={item.id} className={state.selectedId === item.id ? "is-selected" : ""}>
              <button
                type="button"
                className="bpb-devchanges__go"
                onClick={() => dispatch({ type: "SELECT", id: item.id })}
                onMouseEnter={() => dispatch({ type: "HOVER", id: item.id })}
                onMouseLeave={() => dispatch({ type: "HOVER", id: null })}
                onFocus={() => dispatch({ type: "HOVER", id: item.id })}
                onBlur={() => dispatch({ type: "HOVER", id: null })}
              >
                <strong>{elementName(item.el)}</strong>
                <span>{changeLabels(item.el, item.keys, device).join(", ")}</span>
              </button>
              {!CONTENT_ONLY && (
                /* translators: %s: element name */
                <button
                  type="button"
                  className="bpb-link-btn bpb-devchanges__clear"
                  onClick={() => clear(item)}
                  aria-label={sprintf(
                    __("Clear this device’s changes on %s", "blueprint-builder"),
                    elementName(item.el),
                  )}
                >
                  {__("Clear this device’s changes", "blueprint-builder")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
