/**
 * Control components for the settings panel.
 *
 * Each control gets { control, value, onChange, settings, device }.
 * Responsive controls are wrapped by <Field> which reads/writes the
 * device-specific key (name, name_tablet, name_mobile).
 */
import { StepSelect, locked, stepsFor } from "./lock";
import { RouteControl } from "./route";
import { wp } from "./wp";
import { config, presetFor, useStore } from "./store";
import { Icon, Popover } from "./ui";
import { parseColor, rgbToHsv, hsvToRgb, toHex6, formatColor, pushRecent } from "./color-math";
import { stepValue, convertUnit } from "./units";
import { canvasDoc } from "./kit-live";
import { setHoverPreview, isHoverPreview, onHoverPreview } from "./force-state";

const { useState, useEffect, useRef, useMemo, useId } = wp.element;
const { __, sprintf } = wp.i18n;

export const DEVICES =
  Array.isArray(config.devices) && config.devices.length
    ? config.devices
    : ["desktop", "tablet", "mobile"];

export function keyFor(control, device) {
  return control.responsive && "desktop" !== device ? control.name + "_" + device : control.name;
}

/** Value for a device, falling back to larger devices (for placeholders). */
export function inherited(settings, control, device) {
  if (!control.responsive || "desktop" === device) {
    return undefined;
  }
  let v = settings[control.name];
  if ("widescreen" !== device) {
    // Walk down from desktop (widescreen is its own branch), applying any
    // automatic steps (e.g. grids drop to 1 column on phones).
    const chain = DEVICES.filter((d) => "widescreen" !== d);
    for (let i = 1; i < chain.indexOf(device); i++) {
      const own = settings[control.name + "_" + chain[i]];
      if (undefined !== own && "" !== own) {
        v = own;
      } else if (
        control.steps &&
        undefined !== control.steps[chain[i]] &&
        Number(v) > control.steps[chain[i]]
      ) {
        v = control.steps[chain[i]];
      }
    }
    if (control.steps && undefined !== control.steps[device] && Number(v) > control.steps[device]) {
      v = control.steps[device];
    }
  }
  return v;
}

export function conditionMet(condition, settings) {
  if (!condition) {
    return true;
  }
  return Object.keys(condition).every((rawKey) => {
    const negate = "!" === rawKey.slice(-1);
    const key = negate ? rawKey.slice(0, -1) : rawKey;
    let actual = settings[key];
    if (actual && "object" === typeof actual && !Array.isArray(actual)) {
      actual = actual.url !== undefined ? actual.url : actual.size;
    }
    if (undefined === actual || null === actual) {
      actual = "";
    }
    const expected = condition[rawKey];
    const match = Array.isArray(expected)
      ? expected.map(String).includes(String(actual))
      : String(actual) === String(expected);
    return negate ? !match : match;
  });
}

/* ------------------------------------------------------------------ */

function DeviceSwitch({ device, setDevice }) {
  const next = DEVICES[(DEVICES.indexOf(device) + 1) % DEVICES.length];
  return (
    <button
      type="button"
      className="bpb-device-switch"
      onClick={() => setDevice(next)}
      title={__("Switch device", "blueprint-builder")}
      aria-label={__("Editing for", "blueprint-builder") + " " + device}
    >
      <Icon name={device} size={14} />
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Dynamic tags                                                        */
/* ------------------------------------------------------------------ */

const DYN = config.dynamic || { tags: [], groups: {}, categories: {} };

function tagsFor(control) {
  const cats = DYN.categories[control.type] || [];
  return DYN.tags.filter((t) => t.categories.some((c) => cats.includes(c)));
}

function DynamicPicker({ control, onPick }) {
  const [open, setOpen] = useState(false);
  const tags = tagsFor(control);
  if (!tags.length) {
    return null;
  }
  const groups = {};
  tags.forEach((t) => (groups[t.group] = groups[t.group] || []).push(t));
  return (
    <span className="bpb-dyn">
      <button
        type="button"
        className={"bpb-dyn__btn" + (open ? " is-active" : "")}
        onClick={() => setOpen(!open)}
        title={__("Dynamic content", "blueprint-builder")}
        aria-label={__("Use dynamic content", "blueprint-builder")}
        aria-expanded={open}
      >
        <Icon name="database" size={14} />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} className="bpb-dyn__pop">
        <div className="bpb-dyn__title">{__("Dynamic content", "blueprint-builder")}</div>
        {Object.keys(groups).map((g) => (
          <div key={g} className="bpb-dyn__group">
            <div className="bpb-color__label">{DYN.groups[g] || g}</div>
            {groups[g].map((t) => (
              <button
                key={t.name}
                type="button"
                className="bpb-dyn__item"
                onClick={() => {
                  setOpen(false);
                  onPick(t);
                }}
              >
                {t.title}
              </button>
            ))}
          </div>
        ))}
      </Popover>
    </span>
  );
}

function DynamicPill({ entry, onChange, onRemove, image }) {
  const [open, setOpen] = useState(false);
  const tag = DYN.tags.find((t) => t.name === entry.tag);
  const s = entry.settings || {};
  const set = (patch) => onChange({ ...entry, settings: { ...s, ...patch } });
  // Images take no text before/after or text fallback.
  const fields = image
    ? tag
      ? tag.controls
      : []
    : [
        ...(tag ? tag.controls : []),
        { name: "before", label: __("Before", "blueprint-builder"), type: "text" },
        { name: "after", label: __("After", "blueprint-builder"), type: "text" },
        { name: "fallback", label: __("Fallback (when empty)", "blueprint-builder"), type: "text" },
      ];
  return (
    <div className="bpb-dyn-pill">
      <Icon name="database" size={14} />
      <span className="bpb-dyn-pill__name">{tag ? tag.title : entry.tag}</span>
      {fields.length > 0 && (
        <button
          type="button"
          className="bpb-icon-btn"
          onClick={() => setOpen(!open)}
          aria-label={__("Dynamic content settings", "blueprint-builder")}
          aria-expanded={open}
        >
          <Icon name="gear" size={14} />
        </button>
      )}
      <button
        type="button"
        className="bpb-icon-btn bpb-icon-btn--danger"
        onClick={onRemove}
        aria-label={__("Remove dynamic content", "blueprint-builder")}
      >
        <Icon name="close" size={14} />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} className="bpb-dyn__pop">
        {fields.map((f) => (
          <label key={f.name} className="bpb-dyn__field">
            <span>{f.label}</span>
            {"select" === f.type ? (
              <select
                className="bpb-input bpb-select"
                value={s[f.name] ?? f.default ?? ""}
                onChange={(e) => set({ [f.name]: e.target.value })}
              >
                {Object.keys(f.options || {}).map((o) => (
                  <option key={o} value={o}>
                    {f.options[o]}
                  </option>
                ))}
              </select>
            ) : (
              <input
                className="bpb-input"
                type={"number" === f.type ? "number" : "text"}
                value={s[f.name] ?? f.default ?? ""}
                onChange={(e) => set({ [f.name]: e.target.value })}
              />
            )}
          </label>
        ))}
      </Popover>
    </div>
  );
}

/** Label row + control, with responsive handling. */
export function Field({ control, settings, onChange, device, setDevice, el, within }) {
  const Comp = REGISTRY[control.type] || TextControl;
  const k = keyFor(control, device);
  const value = settings[k];
  const dynMap =
    settings.__dynamic__ && "object" === typeof settings.__dynamic__ ? settings.__dynamic__ : {};
  const dynEntry = control.dynamic ? dynMap[k] : null;
  const setDyn = (entry) => {
    const next = { ...dynMap };
    if (entry) {
      next[k] = entry;
    } else {
      delete next[k];
    }
    onChange({ __dynamic__: Object.keys(next).length ? next : undefined });
  };
  const inline = INLINE_TYPES.includes(control.type);
  const isGroup = GROUP_TYPES.includes(control.type);
  if ("hidden" === control.type) {
    return null;
  }
  if ("heading" === control.type) {
    return <div className="bpb-field-heading">{control.label}</div>;
  }
  if ("notice" === control.type) {
    return <div className="bpb-field-notice">{control.label}</div>;
  }
  // `within`: the list entry it is in, whose fields may be called as the element's own are.
  const id = "bpb-c-" + (within ? within + "-" : "") + control.name;
  const pickDyn = (t) => {
    const defaults = {};
    (t.controls || []).forEach((c) => undefined !== c.default && (defaults[c.name] = c.default));
    setDyn({ tag: t.name, settings: defaults });
  };
  // A Background group keeps its other settings: only its image can be dynamic.
  const dynInside = "background" === control.type;
  // Marker for values set on this element (not inherited from defaults/presets).
  const own = el && el.settings ? el.settings : null;
  const modified =
    !!own &&
    undefined !== own[k] &&
    !["hidden", "heading", "notice", "repeater", "component_props"].includes(control.type);
  // Where the value comes from when it isn't set here: a style preset or a larger device.
  let origin = null;
  if (el && !modified && !["hidden", "heading", "notice", "repeater"].includes(control.type)) {
    const preset = presetFor(el);
    if (preset && preset.settings && undefined !== preset.settings[k]) {
      /* translators: %s: preset name */
      origin = {
        kind: "preset",
        title: sprintf(__("From the style preset “%s”", "blueprint-builder"), preset.name),
      };
    } else if (
      control.responsive &&
      "desktop" !== device &&
      undefined !== inherited(own || {}, control, device) &&
      "" !== inherited(own || {}, control, device)
    ) {
      origin = {
        kind: "device",
        title: __("Inherited from a larger screen size", "blueprint-builder"),
      };
    }
  }
  const label = (
    <div className="bpb-field__label">
      {modified && (
        <button
          type="button"
          className="bpb-field__reset"
          onClick={() => onChange({ [k]: undefined })}
          title={__("Set on this element. Click to reset.", "blueprint-builder")}
          aria-label={__("Reset", "blueprint-builder") + " " + control.label}
        />
      )}
      {!modified && origin && (
        <span
          className={"bpb-field__origin is-" + origin.kind}
          title={origin.title}
          aria-label={origin.title}
          role="img"
        />
      )}
      <FieldLabel
        htmlFor={isGroup ? undefined : id}
        control={control}
        value={value}
        placeholderValue={inherited(settings, control, device)}
        onChange={(v) => onChange({ [k]: v })}
      />
      {control.responsive && <DeviceSwitch device={device} setDevice={setDevice} />}
      {control.dynamic && !dynEntry && !dynInside && (
        <DynamicPicker control={control} onPick={pickDyn} />
      )}
    </div>
  );
  return (
    <div
      className={
        "bpb-field bpb-field--" +
        control.type +
        (inline ? " bpb-field--inline" : "") +
        (modified ? " is-modified" : "")
      }
    >
      {!isGroup && "repeater" !== control.type && label}
      <div className="bpb-field__control">
        {dynEntry && !dynInside ? (
          <DynamicPill
            entry={dynEntry}
            onChange={setDyn}
            onRemove={() => setDyn(null)}
            image={"media" === control.type}
          />
        ) : (
          <Comp
            id={id}
            control={control}
            value={value}
            placeholderValue={inherited(settings, control, device)}
            onChange={(v) => onChange({ [k]: v })}
            settings={settings}
            device={device}
            setDevice={setDevice}
            el={el}
            onChangeMany={onChange}
            dynamic={
              dynInside && control.dynamic ? { entry: dynEntry, pick: pickDyn, set: setDyn } : null
            }
          />
        )}
      </div>
      {control.description && <p className="bpb-field__help">{control.description}</p>}
    </div>
  );
}

const INLINE_TYPES = ["switch", "color", "number", "select", "choose", "icon"];
const GROUP_TYPES = [
  "typography",
  "background",
  "border",
  "box_shadow",
  "text_shadow",
  "css_filters",
];

/* ---------------- number helpers: arrow keys and scrubbing ---------------- */

/** Unit a slider value is in (its own, the inherited one, the default, or the first offered). */
export function sliderUnit(control, value, placeholderValue) {
  const units = control.units && control.units.length ? control.units : ["px"];
  const v = value || {};
  if (undefined !== v.unit) {
    return v.unit;
  }
  if (placeholderValue && undefined !== placeholderValue.unit) {
    return placeholderValue.unit;
  }
  return control.default && undefined !== control.default.unit ? control.default.unit : units[0];
}

function sliderStep(control, unit) {
  const range = (control.range && control.range[unit]) || defaultRange(unit);
  return range.step || 1;
}

/**
 * Shift+Arrow steps ten times further, Alt+Arrow a tenth. Plain arrows are
 * left to the browser. Returns true when the key was handled.
 */
export function numberKey(e, current, o, set) {
  if (
    "ArrowUp" !== e.key &&
    "ArrowDown" !== e.key &&
    "ArrowLeft" !== e.key &&
    "ArrowRight" !== e.key
  ) {
    return false;
  }
  if (!e.shiftKey && !e.altKey) {
    return false;
  }
  // Left/right only move a range slider; in a text box they move the caret.
  if (("ArrowLeft" === e.key || "ArrowRight" === e.key) && "range" !== e.currentTarget.type) {
    return false;
  }
  e.preventDefault();
  const dir = "ArrowUp" === e.key || "ArrowRight" === e.key ? 1 : -1;
  set(stepValue(current, dir, { ...o, shift: e.shiftKey, alt: !e.shiftKey && e.altKey }));
  return true;
}

/** How a number-like control reads and writes a plain number (null when it has none). */
function numberAccess(control, value, placeholderValue, onChange) {
  if ("number" === control.type) {
    return {
      get: () => ("" === value || undefined === value ? placeholderValue : value),
      set: (n) => onChange(n),
      step: Number(control.step) || 1,
      min: control.min,
      max: control.max,
    };
  }
  if ("slider" === control.type) {
    if (value && value.var) {
      return null;
    }
    const unit = sliderUnit(control, value, placeholderValue);
    return {
      get: () =>
        value && "" !== value.size && undefined !== value.size
          ? value.size
          : placeholderValue && placeholderValue.size,
      set: (n) => onChange({ ...(value || {}), size: n, unit }),
      step: sliderStep(control, unit),
    };
  }
  return null;
}

/**
 * A field label. For number and slider fields, dragging it left or right
 * changes the value (Shift: faster, Alt: finer), with the canvas updating
 * as you drag; a plain click still focuses the field.
 */
function FieldLabel({ htmlFor, control, value, placeholderValue, onChange }) {
  const drag = useRef(null);
  const acc = numberAccess(control, value, placeholderValue, onChange);
  const accRef = useRef(acc);
  accRef.current = acc;
  if (!acc) {
    return <label htmlFor={htmlFor}>{control.label}</label>;
  }
  const down = (e) => {
    if (0 !== e.button) {
      return;
    }
    const start = Number(acc.get());
    drag.current = {
      x: e.clientX,
      start: Number.isNaN(start) ? 0 : start,
      moved: false,
      id: e.pointerId,
    };
    e.currentTarget.setPointerCapture && e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e) => {
    const d = drag.current;
    if (!d) {
      return;
    }
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < 3) {
      return;
    }
    if (!d.moved) {
      d.moved = true;
      document.body.classList.add("bpb-scrubbing");
    }
    const a = accRef.current;
    const steps = Math.round(dx / 3);
    const next = stepValue(d.start, steps, {
      step: a.step,
      shift: e.shiftKey,
      alt: !e.shiftKey && e.altKey,
      min: a.min,
      max: a.max,
    });
    if (next !== d.last) {
      d.last = next;
      a.set(next);
    }
  };
  const up = (e) => {
    const d = drag.current;
    if (d && d.moved) {
      d.suppressClick = true;
      document.body.classList.remove("bpb-scrubbing");
    }
    if (e.currentTarget.releasePointerCapture && d) {
      try {
        e.currentTarget.releasePointerCapture(d.id);
      } catch (err) {}
    }
    drag.current = d && d.moved ? { suppressClick: true } : null;
  };
  return (
    <label
      htmlFor={htmlFor}
      className="bpb-scrub"
      title={__(
        "Drag left or right to change. Hold Shift for bigger steps, Alt for smaller.",
        "blueprint-builder",
      )}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onClick={(e) => {
        if (drag.current && drag.current.suppressClick) {
          e.preventDefault();
        }
        drag.current = null;
      }}
    >
      {control.label}
    </label>
  );
}

/** Sizes on the canvas that unit changes are worked out from. */
function unitContext(el, control) {
  const name = String(control.name || "");
  const ctx = {
    basis: control.basis || (/height/.test(name) ? "height" : /font_size/.test(name) ? "font" : ""),
  };
  const doc = canvasDoc();
  const win = doc && doc.defaultView;
  if (!win) {
    return ctx;
  }
  const px = (v) => parseFloat(v) || 0;
  try {
    ctx.root = px(win.getComputedStyle(doc.documentElement).fontSize) || 16;
    ctx.vw = win.innerWidth;
    ctx.vh = win.innerHeight;
    const node = (el && el.id && doc.querySelector(".bpb-el-" + el.id)) || doc.body;
    if (node) {
      ctx.font = px(win.getComputedStyle(node).fontSize);
      const parent = node.parentElement;
      if (parent) {
        const cs = win.getComputedStyle(parent);
        ctx.parentFont = px(cs.fontSize);
        ctx.parentWidth = parent.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight) || 0;
        ctx.parentHeight = parent.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom) || 0;
      }
    }
  } catch (e) {}
  return ctx;
}

/** A value moved to another unit, keeping its size where the canvas tells us how. */
function switchUnit(n, from, to, el, control, range) {
  if ("" === n || undefined === n) {
    return n;
  }
  const out = convertUnit(n, from, to, unitContext(el, control));
  if (null !== out) {
    return out;
  }
  // Unknown relation: keep the number, inside the new unit's range.
  return range ? Math.min(range.max, Math.max(range.min, Number(n))) : n;
}

/* ---------------- basic inputs ---------------- */

export function TextControl({ id, control, value, onChange }) {
  return (
    <input
      id={id}
      type="text"
      className="bpb-input"
      value={value ?? ""}
      placeholder={control.placeholder || ""}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** Password: never shows a stored (hashed) value; typing replaces it. */
function PasswordControl({ id, control, value, onChange }) {
  const isSet = "string" === typeof value && 0 === value.indexOf("bpbh:");
  const [draft, setDraft] = useState(isSet ? "" : value || "");
  const [show, setShow] = useState(false);
  return (
    <div className="bpb-share">
      <input
        id={id}
        type={show ? "text" : "password"}
        className="bpb-input"
        autoComplete="new-password"
        value={draft}
        placeholder={
          isSet
            ? __("A password is set. Type to change it.", "blueprint-builder")
            : control.placeholder || ""
        }
        onChange={(e) => {
          setDraft(e.target.value);
          onChange("" === e.target.value && isSet ? value : e.target.value);
        }}
      />
      <button
        type="button"
        className="bpb-icon-btn"
        onClick={() => setShow(!show)}
        aria-label={
          show ? __("Hide password", "blueprint-builder") : __("Show password", "blueprint-builder")
        }
        aria-pressed={show}
      >
        <Icon name="eye" size={14} />
      </button>
    </div>
  );
}

function TextareaControl({ id, control, value, onChange }) {
  return (
    <textarea
      id={id}
      className="bpb-input bpb-textarea"
      rows={control.rows || 4}
      value={value ?? ""}
      placeholder={control.placeholder || ""}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function CodeControl(props) {
  return (
    <TextareaControl {...props} control={{ ...props.control, rows: props.control.rows || 10 }} />
  );
}

function NumberControl({ id, control, value, onChange, placeholderValue }) {
  return (
    <input
      id={id}
      type="number"
      className="bpb-input bpb-input--num"
      value={value ?? ""}
      min={control.min}
      max={control.max}
      step={control.step || "any"}
      placeholder={undefined !== placeholderValue ? String(placeholderValue) : ""}
      onChange={(e) => onChange("" === e.target.value ? "" : Number(e.target.value))}
      onKeyDown={(e) =>
        numberKey(
          e,
          "" === value || undefined === value ? placeholderValue : value,
          { step: Number(control.step) || 1, min: control.min, max: control.max },
          onChange,
        )
      }
    />
  );
}

function SelectControl({ id, control, value, onChange, placeholderValue }) {
  const opts = control.options || {};
  if (control.multiple) {
    // Multi-select: a compact checkbox list.
    const list = Array.isArray(value)
      ? value
      : Array.isArray(placeholderValue)
        ? placeholderValue
        : [];
    return (
      <div id={id} className="bpb-multi" role="group">
        {Object.keys(opts)
          .filter((k) => "" !== k)
          .map((k) => (
            <label key={k} className="bpb-multi__opt">
              <input
                type="checkbox"
                checked={list.includes(k)}
                onChange={(e) =>
                  onChange(e.target.checked ? [...list, k] : list.filter((x) => x !== k))
                }
              />
              <span>{opts[k]}</span>
            </label>
          ))}
      </div>
    );
  }
  const v = undefined === value ? (undefined !== placeholderValue ? placeholderValue : "") : value;
  return (
    <select
      id={id}
      className="bpb-input bpb-select"
      value={v ?? ""}
      onChange={(e) => onChange(e.target.value)}
    >
      {!Object.prototype.hasOwnProperty.call(opts, "") && undefined === value && (
        <option value="">{__("— Default —", "blueprint-builder")}</option>
      )}
      {Object.keys(opts).map((k) => (
        <option key={k} value={k}>
          {opts[k]}
        </option>
      ))}
    </select>
  );
}

function SwitchControl({ id, value, onChange }) {
  const on = "yes" === value;
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={on}
      className={"bpb-switch" + (on ? " is-on" : "")}
      onClick={() => onChange(on ? "" : "yes")}
    >
      <span className="bpb-switch__knob" />
      <span className="bpb-switch__text">
        {on ? __("Yes", "blueprint-builder") : __("No", "blueprint-builder")}
      </span>
    </button>
  );
}

function ChooseControl({ control, value, onChange, placeholderValue }) {
  const opts = control.options || {};
  const current = undefined === value ? placeholderValue : value;
  return (
    <div className="bpb-choose" role="group" aria-label={control.label}>
      {Object.keys(opts).map((k) => (
        <button
          key={k}
          type="button"
          className={
            "bpb-choose__btn" +
            (current === k ? " is-active" : "") +
            (undefined === value && current === k ? " is-inherited" : "")
          }
          title={opts[k].title}
          aria-label={opts[k].title}
          aria-pressed={value === k}
          onClick={() => onChange(value === k ? "" : k)}
        >
          <Icon name={opts[k].icon} size={16} />
        </button>
      ))}
    </div>
  );
}

function DateControl({ id, value, onChange }) {
  return (
    <input
      id={id}
      type="datetime-local"
      className="bpb-input"
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/* ---------------- color ---------------- */

export function cssColor(v) {
  if (!v) {
    return "transparent";
  }
  if (0 === String(v).indexOf("globals/")) {
    const id = v.slice(8);
    const all = [
      ...(config.kitLive?.colors || config.kit.colors || []),
      ...(config.kitLive?.custom_colors || config.kit.custom_colors || []),
    ];
    const g = all.find((c) => c._id === id);
    return g ? g.color : "transparent";
  }
  return v;
}

/* Recently used colours: per user, in this browser. */
const RECENT_KEY = "bpb_recent_colors_" + ((config.user && config.user.id) || 0);
const RECENT_MAX = 10;

function readRecent() {
  try {
    const v = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => "string" === typeof x) : [];
  } catch (e) {
    return [];
  }
}

export function rememberColor(color) {
  const next = pushRecent(readRecent(), color, RECENT_MAX);
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch (e) {}
  return next;
}

const HAS_EYEDROPPER = "undefined" !== typeof window && "function" === typeof window.EyeDropper;

/**
 * The colour picker: saturation/brightness square, hue and opacity sliders,
 * a text box (hex or rgba), R G B A boxes, an eyedropper where the browser
 * has one, recent colours, the global colours, and "Save as global color".
 * Everything works from the keyboard.
 */
function ColorPicker({
  value,
  rawValue,
  onChange,
  onPickGlobal,
  globals,
  canSave,
  onSaveGlobal,
  uid,
}) {
  const parsed = parseColor(cssColor(value)) || null;
  const [hsv, setHsv] = useState(() => (parsed ? rgbToHsv(parsed) : { h: 0, s: 0, v: 0 }));
  const [alpha, setAlpha] = useState(parsed ? parsed.a : 1);
  const [text, setText] = useState(rawValue ?? "");
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [recent, setRecent] = useState(readRecent);
  const emitted = useRef(value);
  const areaRef = useRef(null);

  // Follow changes made elsewhere (undo, the text box), keeping the hue when the colour is grey.
  useEffect(() => {
    if (value === emitted.current) {
      return;
    }
    emitted.current = value;
    const c = parseColor(cssColor(value));
    if (c) {
      const next = rgbToHsv(c);
      setHsv((old) => (0 === next.s || 0 === next.v ? { ...next, h: old.h } : next));
      setAlpha(c.a);
    }
    setText(rawValue ?? "");
  }, [value]);

  const emit = (nextHsv, nextAlpha) => {
    setHsv(nextHsv);
    setAlpha(nextAlpha);
    const out = formatColor({ ...hsvToRgb(nextHsv), a: nextAlpha });
    emitted.current = out;
    setText(out);
    onChange(out);
  };
  const rgb = hsvToRgb(hsv);
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  const fromPointer = (e) => {
    const r = areaRef.current.getBoundingClientRect();
    const s = clamp(((e.clientX - r.left) / r.width) * 100, 0, 100);
    const v = clamp(100 - ((e.clientY - r.top) / r.height) * 100, 0, 100);
    emit({ ...hsv, s: Math.round(s), v: Math.round(v) }, alpha);
  };
  const areaKey = (e) => {
    const by = e.shiftKey ? 10 : 1;
    const moves = {
      ArrowLeft: [-by, 0],
      ArrowRight: [by, 0],
      ArrowUp: [0, by],
      ArrowDown: [0, -by],
    };
    if (!moves[e.key]) {
      return;
    }
    e.preventDefault();
    emit(
      {
        ...hsv,
        s: clamp(Math.round(hsv.s + moves[e.key][0]), 0, 100),
        v: clamp(Math.round(hsv.v + moves[e.key][1]), 0, 100),
      },
      alpha,
    );
  };
  const setChannel = (ch, raw) => {
    const n = Number(raw);
    if ("" === raw || Number.isNaN(n)) {
      return;
    }
    if ("a" === ch) {
      emit(hsv, clamp(n, 0, 1));
      return;
    }
    const next = { ...rgb, [ch]: clamp(Math.round(n), 0, 255) };
    const h2 = rgbToHsv(next);
    emit(0 === h2.s ? { ...h2, h: hsv.h } : h2, alpha);
  };
  const pickScreen = () => {
    new window.EyeDropper()
      .open()
      .then((res) => {
        const c = parseColor(res && res.sRGBHex);
        if (c) {
          emit(rgbToHsv(c), alpha);
        }
      })
      .catch(() => {});
  };
  const useRecent = (c) => {
    if (0 === c.indexOf("globals/")) {
      onPickGlobal(c);
    } else {
      onChange(c);
    }
    setRecent(rememberColor(c));
  };
  const hueColor = toHex6(hsvToRgb({ h: hsv.h, s: 100, v: 100 }));
  const solid = toHex6(rgb);
  if (locked()) {
    const outside = !!rawValue && 0 !== String(rawValue).indexOf("globals/");
    return (
      <div className="bpb-cpick">
        {outside && (
          <p className="bpb-field__help bpb-field__help--error">
            {__(
              "This color isn't one of the theme's. Choose one of these before publishing.",
              "blueprint-builder",
            )}
          </p>
        )}
        <div className="bpb-color__globals">
          <div className="bpb-color__label">{__("The theme's colors", "blueprint-builder")}</div>
          {globals.map((c) => (
            <button
              key={c._id}
              type="button"
              className={"bpb-color__gl" + (rawValue === "globals/" + c._id ? " is-active" : "")}
              aria-pressed={rawValue === "globals/" + c._id}
              onClick={() => onPickGlobal("globals/" + c._id)}
            >
              <span style={{ background: c.color }} />
              {c.title}
            </button>
          ))}
        </div>
      </div>
    );
  }
  const recentShown = recent.filter(
    (c) => 0 !== c.indexOf("globals/") || globals.some((g) => "globals/" + g._id === c),
  );
  return (
    <div className="bpb-cpick">
      <div
        ref={areaRef}
        className="bpb-cpick__area"
        style={{ background: hueColor }}
        role="slider"
        tabIndex={0}
        aria-label={__("Saturation and brightness", "blueprint-builder")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv.s)}
        /* translators: 1: saturation percent, 2: brightness percent */
        aria-valuetext={sprintf(
          __(
            "Saturation %1$d%%, brightness %2$d%%. Left and right change saturation, up and down change brightness.",
            "blueprint-builder",
          ),
          Math.round(hsv.s),
          Math.round(hsv.v),
        )}
        onKeyDown={areaKey}
        onPointerDown={(e) => {
          if (0 !== e.button) {
            return;
          }
          e.currentTarget.setPointerCapture && e.currentTarget.setPointerCapture(e.pointerId);
          e.currentTarget.focus();
          fromPointer(e);
        }}
        onPointerMove={(e) => e.buttons & 1 && fromPointer(e)}
      >
        <span
          className="bpb-cpick__thumb"
          style={{ left: hsv.s + "%", top: 100 - hsv.v + "%", background: solid }}
          aria-hidden="true"
        />
      </div>
      <div className="bpb-cpick__bars">
        <div className="bpb-cpick__sliders">
          <input
            type="range"
            className="bpb-cpick__hue"
            min={0}
            max={360}
            step={1}
            value={Math.round(hsv.h)}
            onChange={(e) => emit({ ...hsv, h: Number(e.target.value) }, alpha)}
            onKeyDown={(e) =>
              numberKey(e, Math.round(hsv.h), { step: 1, min: 0, max: 360 }, (n) =>
                emit({ ...hsv, h: n }, alpha),
              )
            }
            aria-label={__("Hue", "blueprint-builder")}
            aria-valuetext={Math.round(hsv.h) + "°"}
          />
          <input
            type="range"
            className="bpb-cpick__alpha"
            min={0}
            max={100}
            step={1}
            value={Math.round(alpha * 100)}
            onChange={(e) => emit(hsv, Number(e.target.value) / 100)}
            onKeyDown={(e) =>
              numberKey(e, Math.round(alpha * 100), { step: 1, min: 0, max: 100 }, (n) =>
                emit(hsv, n / 100),
              )
            }
            aria-label={__("Opacity", "blueprint-builder")}
            aria-valuetext={Math.round(alpha * 100) + "%"}
            style={{ "--bpb-cpick-solid": solid }}
          />
        </div>
        <span className="bpb-cpick__preview" aria-hidden="true">
          <span style={{ background: formatColor({ ...rgb, a: alpha }) }} />
        </span>
        {HAS_EYEDROPPER && (
          <button
            type="button"
            className="bpb-icon-btn bpb-cpick__dropper"
            onClick={pickScreen}
            aria-label={__("Pick a color from the screen", "blueprint-builder")}
            title={__("Pick a color from the screen", "blueprint-builder")}
          >
            <Icon name="eyedropper" size={15} />
          </button>
        )}
      </div>
      <div className="bpb-color__row">
        <input
          type="text"
          className="bpb-input bpb-cpick__text"
          value={text}
          placeholder="#000000 or rgba(0,0,0,.5)"
          spellCheck={false}
          onChange={(e) => {
            setText(e.target.value);
            // Oculus: half a color, or one written another way, would keep the page from being saved.
            const c = parseColor(e.target.value);
            const out = c ? formatColor(c) : e.target.value.trim();
            if (c || "" === out) {
              emitted.current = out;
              if (c) {
                setHsv(rgbToHsv(c));
                setAlpha(c.a);
              }
              onChange(out);
            }
          }}
          aria-label={__("Color value", "blueprint-builder")}
        />
      </div>
      <div
        className="bpb-cpick__rgba"
        role="group"
        aria-label={__("Red, green, blue and opacity", "blueprint-builder")}
      >
        {[
          ["r", "R", __("Red", "blueprint-builder"), 255, 1, rgb.r],
          ["g", "G", __("Green", "blueprint-builder"), 255, 1, rgb.g],
          ["b", "B", __("Blue", "blueprint-builder"), 255, 1, rgb.b],
          [
            "a",
            "A",
            __("Opacity (0 to 1)", "blueprint-builder"),
            1,
            0.01,
            Math.round(alpha * 100) / 100,
          ],
        ].map(([ch, short, label, max, step, val]) => (
          <label key={ch} className="bpb-cpick__ch">
            <input
              type="number"
              className="bpb-input bpb-input--num"
              id={uid + "-" + ch}
              min={0}
              max={max}
              step={step}
              value={val}
              onChange={(e) => setChannel(ch, e.target.value)}
              onKeyDown={(e) =>
                numberKey(e, val, { step, min: 0, max }, (n) => setChannel(ch, String(n)))
              }
              aria-label={label}
            />
            <span aria-hidden="true">{short}</span>
          </label>
        ))}
      </div>
      {recentShown.length > 0 && (
        <div className="bpb-cpick__recent">
          <div className="bpb-color__label" id={uid + "-recent"}>
            {__("Recent", "blueprint-builder")}
          </div>
          <div className="bpb-cpick__swatches" role="group" aria-labelledby={uid + "-recent"}>
            {recentShown.map((c) => {
              const g =
                0 === c.indexOf("globals/") ? globals.find((x) => "globals/" + x._id === c) : null;
              return (
                <button
                  key={c}
                  type="button"
                  className="bpb-cpick__sw"
                  onClick={() => useRecent(c)}
                  aria-label={
                    g
                      ? sprintf(
                          /* translators: %s: color name */ __(
                            "Global color %s",
                            "blueprint-builder",
                          ),
                          g.title,
                        )
                      : c
                  }
                  title={g ? g.title : c}
                >
                  <span style={{ background: cssColor(c) }} />
                </button>
              );
            })}
          </div>
        </div>
      )}
      {globals.length > 0 && (
        <div className="bpb-color__globals">
          <div className="bpb-color__label">{__("Global colors", "blueprint-builder")}</div>
          {globals.map((c) => (
            <button
              key={c._id}
              type="button"
              className={"bpb-color__gl" + (rawValue === "globals/" + c._id ? " is-active" : "")}
              aria-pressed={rawValue === "globals/" + c._id}
              onClick={() => {
                setRecent(rememberColor("globals/" + c._id));
                onPickGlobal("globals/" + c._id);
              }}
            >
              <span style={{ background: c.color }} />
              {c.title}
            </button>
          ))}
        </div>
      )}
      {canSave && !naming && (
        <button
          type="button"
          className="bpb-link-btn bpb-cpick__save"
          onClick={() => setNaming(true)}
        >
          + {__("Save as global color", "blueprint-builder")}
        </button>
      )}
      {canSave && naming && (
        <form
          className="bpb-cpick__name"
          onSubmit={(e) => {
            e.preventDefault();
            onSaveGlobal(name.trim() || __("New color", "blueprint-builder"));
            setNaming(false);
            setName("");
          }}
        >
          {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
          <input
            className="bpb-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={__("Color name", "blueprint-builder")}
            aria-label={__("Name for the new global color", "blueprint-builder")}
            autoFocus
          />
          <button type="submit" className="bpb-btn bpb-btn--primary bpb-btn--sm">
            {__("Save", "blueprint-builder")}
          </button>
          <button
            type="button"
            className="bpb-btn bpb-btn--ghost bpb-btn--sm"
            onClick={() => setNaming(false)}
          >
            {__("Cancel", "blueprint-builder")}
          </button>
        </form>
      )}
    </div>
  );
}

let colorUid = 0;

export function ColorControl({ id, value, onChange, placeholderValue, control }) {
  const [open, setOpen] = useState(false);
  const store = useStore();
  const swatchRef = useRef(null);
  const uidRef = useRef(null);
  if (!uidRef.current) {
    uidRef.current = "bpb-cp" + ++colorUid;
  }
  const lastRef = useRef(null);
  const kit = (store && store.state && store.state.kit) || config.kitLive || config.kit || {};
  const globals = [...(kit.colors || []), ...(kit.custom_colors || [])];
  const shown = undefined === value || "" === value ? placeholderValue : value;
  const isGlobal = shown && 0 === String(shown).indexOf("globals/");
  const g = isGlobal ? globals.find((c) => "globals/" + c._id === shown) : null;
  const change = (v) => {
    lastRef.current = v;
    onChange(v);
  };
  const close = (refocus) => {
    setOpen(false);
    if (lastRef.current && "string" === typeof lastRef.current) {
      rememberColor(lastRef.current);
    }
    lastRef.current = null;
    if (refocus && swatchRef.current) {
      swatchRef.current.focus();
    }
  };
  // Saving a colour to the palette goes through Site Settings, so the canvas shows it at once and Undo removes it.
  const canSave =
    !!control && !!config.canEditKit && !!store && !!value && !isGlobal && !!parseColor(value);
  const saveGlobal = (title) => {
    const k = store.state.kit || {};
    const gid = "c" + uid();
    const next = {
      ...k,
      custom_colors: [
        ...(k.custom_colors || []),
        { _id: gid, title, color: formatColor(parseColor(value)) },
      ],
    };
    config.kitLive = next;
    /* translators: %s: color name */
    store.dispatch({
      type: "SET_KIT",
      kit: next,
      key: "kit:custom_colors:add:" + gid,
      label: sprintf(__("Added global color %s", "blueprint-builder"), title),
    });
    change("globals/" + gid);
  };
  return (
    <div className="bpb-color">
      <button
        ref={swatchRef}
        id={id}
        type="button"
        className="bpb-color__swatch"
        style={{ background: shown ? cssColor(shown) : undefined }}
        onClick={() => (open ? close(false) : setOpen(true))}
        aria-label={
          __("Choose color", "blueprint-builder") + (shown ? ": " + (g ? g.title : shown) : "")
        }
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        {!shown && <span className="bpb-color__empty" />}
      </button>
      {g && (
        <span className="bpb-color__global" title={__("Global color", "blueprint-builder")}>
          <Icon name="globe2" size={12} /> {g.title}
        </span>
      )}
      <Popover open={open} onClose={() => close(false)} className="bpb-color__pop">
        <div
          onKeyDown={(e) => {
            if ("Escape" === e.key) {
              e.stopPropagation();
              close(true);
            }
          }}
          aria-label={control && control.label ? control.label : __("Color", "blueprint-builder")}
          role="group"
        >
          <ColorPicker
            value={shown}
            rawValue={value}
            onChange={change}
            onPickGlobal={(v) => {
              change(v);
              close(true);
            }}
            globals={globals}
            canSave={canSave}
            onSaveGlobal={saveGlobal}
            uid={uidRef.current}
          />
          <button
            type="button"
            className="bpb-link-btn"
            onClick={() => {
              lastRef.current = null;
              onChange(undefined);
              close(true);
            }}
          >
            {__("Clear", "blueprint-builder")}
          </button>
        </div>
      </Popover>
    </div>
  );
}

/* ---------------- slider ---------------- */

export function SliderControl({ id, control, value, onChange, placeholderValue, el }) {
  const units = control.units && control.units.length ? control.units : ["px"];
  const v = value || {};
  const unit = sliderUnit(control, value, placeholderValue);
  const range = (control.range && control.range[unit]) || defaultRange(unit);
  const rangeOf = (u) => (control.range && control.range[u]) || defaultRange(u);
  const size = v.size !== undefined ? v.size : "";
  const ph =
    placeholderValue && "" !== placeholderValue.size && undefined !== placeholderValue.size
      ? String(placeholderValue.size)
      : "";
  const set = (s, u) => onChange("" === s && u === unit ? undefined : { size: s, unit: u });
  const steps = locked() ? stepsFor(control) : null;
  if (steps) {
    return (
      <StepSelect
        id={id}
        steps={steps}
        value={value}
        onChange={onChange}
        placeholderValue={placeholderValue}
        name={control.label}
      />
    );
  }
  const kitVars = (config.kitLive || config.kit || {}).variables || [];
  if (v.var) {
    const found = kitVars.find((x) => x._id === v.var);
    return (
      <div className="bpb-dyn-pill bpb-var-pill">
        <span className="bpb-var-pill__mark" aria-hidden="true">
          ⧉
        </span>
        <span className="bpb-dyn-pill__name">{found ? found.title : v.var}</span>
        <button
          type="button"
          className="bpb-icon-btn bpb-icon-btn--danger"
          onClick={() => onChange(undefined)}
          aria-label={__("Stop using the variable", "blueprint-builder")}
        >
          <Icon name="close" size={14} />
        </button>
      </div>
    );
  }
  return (
    <div className="bpb-slider">
      {kitVars.length > 0 && (
        <select
          className="bpb-var-pick"
          value=""
          onChange={(e) => e.target.value && onChange({ size: "", unit, var: e.target.value })}
          aria-label={__("Use a design variable", "blueprint-builder")}
          title={__("Use a design variable", "blueprint-builder")}
        >
          <option value="">⧉</option>
          {kitVars.map((x) => (
            <option key={x._id} value={x._id}>
              {x.title}
            </option>
          ))}
        </select>
      )}
      <input
        type="range"
        min={range.min}
        max={range.max}
        step={range.step || 1}
        value={"" === size ? ph || range.min : size}
        onChange={(e) => set(Number(e.target.value), unit)}
        onKeyDown={(e) =>
          numberKey(e, "" === size ? ph || range.min : size, { step: range.step || 1 }, (n) =>
            set(n, unit),
          )
        }
        aria-label={control.label}
      />
      <input
        id={id}
        type="number"
        className="bpb-input bpb-input--num"
        value={size}
        placeholder={ph}
        step={range.step || 1}
        onChange={(e) => set("" === e.target.value ? "" : Number(e.target.value), unit)}
        onKeyDown={(e) =>
          numberKey(e, "" === size ? ph : size, { step: range.step || 1 }, (n) => set(n, unit))
        }
      />
      {units.length > 1 ? (
        <select
          className="bpb-unit"
          value={unit}
          onChange={(e) =>
            set(
              switchUnit(size, unit, e.target.value, el, control, rangeOf(e.target.value)),
              e.target.value,
            )
          }
          aria-label={__("Unit", "blueprint-builder")}
        >
          {units.map((u) => (
            <option key={u} value={u}>
              {u || "—"}
            </option>
          ))}
        </select>
      ) : units[0] ? (
        <span className="bpb-unit bpb-unit--static">{units[0]}</span>
      ) : null}
    </div>
  );
}

function defaultRange(unit) {
  switch (unit) {
    case "%":
      return { min: 0, max: 100 };
    case "em":
    case "rem":
      return { min: 0, max: 10, step: 0.1 };
    case "vw":
    case "vh":
      return { min: 0, max: 100 };
    case "deg":
      return { min: -360, max: 360 };
    case "":
      return { min: 0, max: 1, step: 0.05 };
    case "ms":
      return { min: 0, max: 3000, step: 50 };
    default:
      return { min: 0, max: 200 };
  }
}

/* ---------------- dimensions ---------------- */

export function DimensionsControl({ control, value, onChange, placeholderValue, el }) {
  const units = control.units && control.units.length ? control.units : ["px"];
  const v = value || {};
  const ph = placeholderValue || {};
  const linked = undefined === v.linked ? true : !!v.linked;
  const unit = v.unit || ph.unit || units[0];
  const sides = ["top", "right", "bottom", "left"];
  const labels = {
    top: __("Top", "blueprint-builder"),
    right: __("Right", "blueprint-builder"),
    bottom: __("Bottom", "blueprint-builder"),
    left: __("Left", "blueprint-builder"),
  };
  const set = (side, val) => {
    const n = "" === val ? "" : Number(val);
    const next = { ...v, unit, linked };
    if (linked) {
      sides.forEach((s) => (next[s] = n));
    } else {
      next[side] = n;
    }
    const empty = sides.every((s) => "" === next[s] || undefined === next[s]);
    onChange(empty ? undefined : next);
  };
  // The ADA lock: each side is a step, in pixels.
  const lockedSteps = locked() ? stepsFor({ units: ["px"], range: control.range }) || [] : null;
  const setStep = (side, n) => {
    const next = { ...v, unit: "px", linked };
    (linked ? sides : [side]).forEach((x) => (next[x] = n ? n.size : ""));
    onChange(sides.every((x) => "" === next[x] || undefined === next[x]) ? undefined : next);
  };
  return (
    <div className={"bpb-dims" + (lockedSteps ? " bpb-dims--steps" : "")}>
      {sides.map((s) => (
        <label key={s} className="bpb-dims__side">
          {lockedSteps ? (
            <StepSelect
              steps={lockedSteps}
              name={(control.label || "") + ": " + labels[s]}
              value={"number" === typeof v[s] ? { size: v[s], unit } : undefined}
              onChange={(n) => setStep(s, n)}
            />
          ) : (
            <input
              type="number"
              className="bpb-input bpb-input--num"
              value={v[s] ?? ""}
              placeholder={ph[s] !== undefined && "" !== ph[s] ? String(ph[s]) : ""}
              onChange={(e) => set(s, e.target.value)}
              onKeyDown={(e) =>
                numberKey(
                  e,
                  v[s] ?? ph[s] ?? "",
                  { step: "em" === unit || "rem" === unit ? 0.1 : 1 },
                  (n) => set(s, n),
                )
              }
            />
          )}
          <span>{labels[s]}</span>
        </label>
      ))}
      <button
        type="button"
        className={"bpb-dims__link" + (linked ? " is-on" : "")}
        aria-pressed={linked}
        title={
          linked
            ? __("Linked values", "blueprint-builder")
            : __("Separate values", "blueprint-builder")
        }
        onClick={() => onChange({ ...v, unit, linked: !linked })}
      >
        <Icon name={linked ? "link2" : "unlink"} size={14} />
      </button>
      {units.length > 1 && !lockedSteps && (
        <select
          className="bpb-unit"
          value={unit}
          onChange={(e) => {
            const to = e.target.value;
            const next = { ...v, linked, unit: to };
            sides.forEach(
              (s) =>
                undefined !== v[s] && (next[s] = switchUnit(v[s], unit, to, el, control, null)),
            );
            onChange(next);
          }}
          aria-label={__("Unit", "blueprint-builder")}
        >
          {units.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

/* ---------------- url ---------------- */

// A URL, anchor, mailto/tel, or bare web address (www.site.com, site.org/page) is a link, not a page name.
// Oculus: nor is a record, a search or a page by its ID, as a chosen one is written.
const LINK_RE = /^(https?:|\/|#|mailto:|tel:|record:|search:|page:|www\.|[a-z0-9-]+(\.[a-z0-9-]+)+(\/|$))/i;

function decodeTitle(s) {
  const t = document.createElement("textarea");
  t.innerHTML = String(s || "");
  return t.value;
}

function UrlControl({ id, value, onChange, control, onChangeMany }) {
  const v = value || {};
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hits, setHits] = useState([]);
  const [busy, setBusy] = useState(false);
  const reqRef = useRef(0);
  const set = (patch) => {
    const next = { url: "", external: false, nofollow: false, attributes: "", ...v, ...patch };
    onChange(next.url || next.attributes ? next : undefined);
  };
  const q = (v.url || "").trim();
  const searching = q.length >= 2 && !LINK_RE.test(q);

  // Typing a page name (anything that is not a URL, anchor, or mailto/tel) searches this site's pages and posts.
  useEffect(() => {
    if (!searching) {
      reqRef.current++;
      setHits([]);
      setBusy(false);
      return;
    }
    const my = ++reqRef.current;
    setBusy(true);
    const t = setTimeout(() => {
      wp.apiFetch({ path: "/wp/v2/search?subtype=any&per_page=8&search=" + encodeURIComponent(q) })
        .then((res) => {
          if (my === reqRef.current) {
            setHits(Array.isArray(res) ? res : []);
            setBusy(false);
          }
        })
        .catch(() => {
          if (my === reqRef.current) {
            setHits([]);
            setBusy(false);
          }
        });
    }, 250);
    return () => clearTimeout(t);
  }, [q, searching]);

  const pick = (hit) => {
    set({ url: hit.url });
    // Oculus: what the page's sources say of the record (S-2750), its name until the rest is known.
    if (control.fills && control.fills.entry && "record" === hit.subtype && onChangeMany) {
      const key = control.fills.entry;
      onChangeMany({ [key]: decodeTitle(hit.title) });
      wp.apiFetch({ path: "/oculus/v1/record-words?id=" + encodeURIComponent(hit.id) })
        .then(({ entry }) => onChangeMany({ [key]: entry }))
        .catch(() => {});
    }
    setHits([]);
    setFocused(false);
  };
  const showList = focused && searching;

  return (
    <div
      className="bpb-url"
      onBlur={(e) => {
        // Not when the keyboard goes on to what was found.
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setFocused(false);
        }
      }}
    >
      <div className="bpb-url__row">
        <input
          id={id}
          type="text"
          className="bpb-input"
          autoComplete="off"
          value={v.url || ""}
          placeholder={control.placeholder || "https://  or type a page name"}
          onFocus={() => setFocused(true)}
          onChange={(e) => set({ url: e.target.value })}
        />
        <button
          type="button"
          className={"bpb-icon-btn" + (open ? " is-active" : "")}
          aria-expanded={open}
          aria-label={__("Link options", "blueprint-builder")}
          onClick={() => setOpen(!open)}
        >
          <Icon name="gear" size={15} />
        </button>
      </div>
      {showList && (
        <ul
          className="bpb-url__list"
          role="listbox"
          aria-label={__("Pages on this site", "blueprint-builder")}
        >
          {hits.map((h) => (
            <li key={h.type + h.id} role="option" aria-selected="false">
              <button
                type="button"
                className="bpb-url__opt"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(h)}
              >
                <span>{decodeTitle(h.title)}</span>
                <small>{h.subtype || h.type}</small>
              </button>
            </li>
          ))}
          {!busy && hits.length === 0 && (
            <li className="bpb-url__msg">
              {__("No matching pages. The text will be used as the link.", "blueprint-builder")}
            </li>
          )}
          {busy && hits.length === 0 && (
            <li className="bpb-url__msg">{__("Searching…", "blueprint-builder")}</li>
          )}
        </ul>
      )}
      {open && (
        <div className="bpb-url__opts">
          <label>
            <input
              type="checkbox"
              checked={!!v.external}
              onChange={(e) => set({ external: e.target.checked })}
            />{" "}
            {__("Open in new tab", "blueprint-builder")}
          </label>
        </div>
      )}
    </div>
  );
}

/* ---------------- searchable picker (terms, posts, authors) ---------------- */

// id => { label, group }, per kind, shared by every picker on the page.
const QS_LABELS = { terms: {}, posts: {}, authors: {} };

function qsFetch(kind, params) {
  const q = Object.keys(params)
    .map((k) => k + "=" + encodeURIComponent(params[k]))
    .join("&");
  return wp
    .apiFetch({ path: "/bpb/v1/query-options?kind=" + kind + (q ? "&" + q : "") })
    .then((res) => {
      const list = Array.isArray(res) ? res : [];
      list.forEach((r) => {
        QS_LABELS[kind][r.id] = r;
      });
      return list;
    });
}

/** Old text-box values ("3, 7" or "category:news, post_tag:x") as a list. */
function qsLegacyList(raw) {
  return "string" === typeof raw
    ? raw
        .split(/[\s,]+/)
        .map((v) => v.trim())
        .filter(Boolean)
    : [];
}

function QuerySelectControl({ id, control, value, onChange, settings, onChangeMany }) {
  const kind = control.kind || "posts";
  const legacyKey = control.legacy || "";
  const legacyRaw = legacyKey && settings ? settings[legacyKey] : undefined;
  const own = Array.isArray(value) ? value.map(String) : [];
  // Until the picker is used, show what the older text box held.
  const usingLegacy = !own.length && qsLegacyList(legacyRaw).length > 0;
  const list = usingLegacy ? qsLegacyList(legacyRaw) : own;
  const [, setTick] = useState(0);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState([]);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(-1);
  const reqRef = useRef(0);
  const listId = id + "-list";

  // Labels for picked values.
  useEffect(() => {
    const missing = list.filter((v) => !QS_LABELS[kind][v]);
    if (!missing.length) {
      return;
    }
    qsFetch(kind, { include: missing.join(",") })
      .then((res) => {
        // Old "taxonomy:slug" values are found under their term ID.
        res.forEach((r) => {
          if (r.asked) {
            QS_LABELS[kind][r.asked] = r;
          }
        });
        missing.forEach((v) => {
          if (!QS_LABELS[kind][v]) {
            QS_LABELS[kind][v] = { id: v, label: "#" + v, missing: true };
          }
        });
        setTick((t) => t + 1);
      })
      .catch(() => {});
  }, [kind, list.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) {
      return;
    }
    const my = ++reqRef.current;
    setBusy(true);
    const t = setTimeout(
      () => {
        qsFetch(kind, { search: q.trim() })
          .then((res) => {
            if (my === reqRef.current) {
              setHits(res);
              setBusy(false);
              setActive(-1);
            }
          })
          .catch(() => {
            if (my === reqRef.current) {
              setHits([]);
              setBusy(false);
            }
          });
      },
      q ? 250 : 0,
    );
    return () => clearTimeout(t);
  }, [q, open, kind]);

  const commit = (next) => {
    // Picked values are stored as IDs; the older text box is cleared.
    const ids = next.map((v) => (QS_LABELS[kind][v] && QS_LABELS[kind][v].id) || v);
    const patch = { [control.name]: ids.length ? Array.from(new Set(ids)) : undefined };
    if (legacyKey && undefined !== legacyRaw && "" !== legacyRaw) {
      patch[legacyKey] = undefined;
    }
    if (onChangeMany) {
      onChangeMany(patch);
    } else {
      onChange(patch[control.name]);
    }
  };
  const pickedIds = list.map((v) => (QS_LABELS[kind][v] && QS_LABELS[kind][v].id) || v);
  const options = hits.filter((h) => !pickedIds.includes(h.id));
  const add = (h) => {
    commit([...list, h.id]);
    setQ("");
    setActive(-1);
  };
  const remove = (v) => commit(list.filter((x) => x !== v));
  const onKey = (e) => {
    if ("ArrowDown" === e.key) {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(options.length - 1, a + 1));
    } else if ("ArrowUp" === e.key) {
      e.preventDefault();
      setActive((a) => Math.max(-1, a - 1));
    } else if ("Enter" === e.key) {
      if (open && options[active]) {
        e.preventDefault();
        add(options[active]);
      }
    } else if ("Escape" === e.key) {
      if (open) {
        e.stopPropagation();
        setOpen(false);
      }
    } else if ("Backspace" === e.key && "" === q && list.length) {
      remove(list[list.length - 1]);
    }
  };

  return (
    <div className="bpb-qs">
      {list.length > 0 && (
        <ul className="bpb-qs__chips" aria-label={control.label}>
          {list.map((v) => {
            const info = QS_LABELS[kind][v];
            const label = info ? info.label : "…";
            return (
              <li
                key={v}
                className={"bpb-qs__chip" + (info && info.missing ? " is-missing" : "")}
                title={info && info.group ? info.group : undefined}
              >
                <span>{label}</span>
                {/* translators: %s: item name */}
                <button
                  type="button"
                  className="bpb-qs__remove"
                  aria-label={sprintf(__("Remove %s", "blueprint-builder"), label)}
                  onClick={() => remove(v)}
                >
                  <Icon name="close" size={10} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <input
        id={id}
        type="text"
        className="bpb-input"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={
          open && options[active] ? listId + "-" + options[active].id : undefined
        }
        autoComplete="off"
        value={q}
        placeholder={control.placeholder || __("Type to search…", "blueprint-builder")}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onKeyDown={onKey}
      />
      {open && (
        <ul
          id={listId}
          className="bpb-url__list bpb-qs__list"
          role="listbox"
          aria-label={control.label}
        >
          {options.map((h, i) => (
            <li
              key={h.id}
              id={listId + "-" + h.id}
              role="option"
              aria-selected={i === active}
              className={i === active ? "is-active" : ""}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => add(h)}
            >
              <span className="bpb-url__opt">
                <span>{h.label}</span>
                {h.group && <small>{h.group}</small>}
              </span>
            </li>
          ))}
          {!busy && options.length === 0 && (
            <li className="bpb-url__msg" role="presentation">
              {__("Nothing found.", "blueprint-builder")}
            </li>
          )}
          {busy && options.length === 0 && (
            <li className="bpb-url__msg" role="presentation">
              {__("Searching…", "blueprint-builder")}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/* ---------------- media ---------------- */

// Oculus: its own picker of record pictures and site pictures (wp.ts).
function openMedia({ multiple, type, title, selection }, cb) {
  wp.media({
    title: title || __("Choose media", "blueprint-builder"),
    type,
    multiple: !!multiple,
    selection: selection || [],
  }).then((items) => {
    if (items && items.length) {
      cb(multiple ? items : items[0]);
    }
  });
}

// Oculus: a picture's own words go beside it when it is chosen (S-2750): its caption, and with it
// the line that says where it is from and its entry in the page's sources.
function pickMedia(type, control, onChange, onChangeMany) {
  openMedia({ type, title: __("Add a photo", "blueprint-builder") }, (item) => {
    const { caption, ...picture } = item;
    const fills = control.fills || {};
    if (!fills.caption || undefined === caption || !onChangeMany) {
      onChange(picture);
      return;
    }
    onChangeMany({
      [control.name]: picture,
      [fills.caption]: caption,
      ...(fills.caption_source ? { caption_source: caption ? fills.caption_source : "" } : {}),
    });
  });
}

/** Where a picture is from: the line under it, and what the page's sources say of it. */
export function MediaSource({ v, onChange, line }) {
  const [busy, setBusy] = useState(false);
  const cited = v.cited || {};
  const isRecord = String(v.id || "").startsWith("record:");
  const known = undefined !== v.source || undefined !== v.entry || cited.line;
  // The picture as it is when its source is found, which may be a while.
  const latest = useRef(null);
  latest.current = { v, onChange };
  const fill = () => {
    setBusy(true);
    wp.apiFetch({ path: "/oculus/v1/record-words?id=" + encodeURIComponent(v.id.slice(7)) })
      .then(({ source, entry }) => {
        const now = latest.current;
        if (now.v.id === v.id) {
          now.onChange({ ...now.v, source, entry });
        }
      })
      .catch(() => {})
      .then(() => setBusy(false));
  };
  const field = (key, label, shown) => (
    <label className="bpb-media__said">
      <span>{label}</span>
      <input
        type="text"
        className="bpb-input"
        maxLength={500}
        value={undefined === v[key] ? shown || "" : v[key]}
        onChange={(e) => onChange({ ...v, [key]: e.target.value })}
      />
    </label>
  );
  return (
    <div className="bpb-media__source">
      {v.held && (
        <p className="bpb-field__help" role="status">
          {__(
            "Not on the live page yet: nobody is sure it may be shown. Choose it again to change that.",
            "blueprint-builder",
          )}
        </p>
      )}
      {known && line && field("source", __("Source, under the picture", "blueprint-builder"), cited.line)}
      {known && field("entry", __("In the page's sources", "blueprint-builder"), cited.entry)}
      {isRecord && !v.source && (
        <button type="button" className="bpb-link-btn" disabled={busy} onClick={fill}>
          {__("Fill in its source", "blueprint-builder")}
        </button>
      )}
    </div>
  );
}

function MediaControl({ value, onChange, control, onChangeMany, el }) {
  const v = value || {};
  const type = control.library || "image";
  const isImage = "image" === type;
  return (
    <div className="bpb-media">
      <button
        type="button"
        className="bpb-media__preview"
        onClick={() => pickMedia(type, control, onChange, onChangeMany)}
        aria-label={__("Choose file", "blueprint-builder")}
      >
        {v.url && isImage ? (
          <img src={v.url} alt="" />
        ) : v.url ? (
          <span className="bpb-media__file">{v.url.split("/").pop()}</span>
        ) : (
          <span className="bpb-media__empty">
            <Icon name="image" size={22} />
            {__("Choose", "blueprint-builder")}
          </span>
        )}
      </button>
      {v.url && (
        <div className="bpb-media__actions">
          <button
            type="button"
            className="bpb-link-btn"
            onClick={() => pickMedia(type, control, onChange, onChangeMany)}
          >
            {__("Replace", "blueprint-builder")}
          </button>
          <button
            type="button"
            className="bpb-link-btn bpb-link-btn--danger"
            onClick={() => onChange(undefined)}
          >
            {__("Remove", "blueprint-builder")}
          </button>
        </div>
      )}
      {v.url && isImage && (
        <MediaSource v={v} onChange={onChange} line={!!el && "image" === el.widgetType} />
      )}
    </div>
  );
}

function GalleryControl({ value, onChange }) {
  const items = Array.isArray(value) ? value : [];
  return (
    <div className="bpb-gallery-ctl">
      {items.length > 0 && (
        <div className="bpb-gallery-ctl__grid">
          {items.slice(0, 12).map((m, i) => (
            <img key={i} src={m.url} alt="" />
          ))}
          {items.length > 12 && <span className="bpb-gallery-ctl__more">+{items.length - 12}</span>}
        </div>
      )}
      <div className="bpb-media__actions">
        <button
          type="button"
          className="bpb-btn bpb-btn--secondary bpb-btn--sm"
          onClick={() => openMedia({ multiple: true, type: "image", selection: items }, onChange)}
        >
          {items.length
            ? __("Edit gallery", "blueprint-builder")
            : __("Add images", "blueprint-builder")}
        </button>
        {items.length > 0 && (
          <button
            type="button"
            className="bpb-link-btn bpb-link-btn--danger"
            onClick={() => onChange(undefined)}
          >
            {__("Clear", "blueprint-builder")}
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------------- icon picker ---------------- */

function IconControl({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const names = Object.keys(config.icons || {}).filter((n) => !q || n.includes(q.toLowerCase()));
  return (
    <div className="bpb-iconpick">
      <button
        type="button"
        className="bpb-iconpick__btn"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={__("Choose icon", "blueprint-builder")}
      >
        {value ? (
          <Icon name={value} size={20} />
        ) : (
          <span className="bpb-iconpick__none">{__("None", "blueprint-builder")}</span>
        )}
      </button>
      <Popover open={open} onClose={() => setOpen(false)} className="bpb-iconpick__pop">
        <input
          type="search"
          className="bpb-input"
          placeholder={__("Search icons", "blueprint-builder")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoFocus
        />
        <div className="bpb-iconpick__grid">
          <button
            type="button"
            className={"bpb-iconpick__item" + (!value ? " is-active" : "")}
            onClick={() => {
              onChange("");
              setOpen(false);
            }}
            title={__("None", "blueprint-builder")}
          >
            ∅
          </button>
          {names.map((n) => (
            <button
              key={n}
              type="button"
              className={"bpb-iconpick__item" + (value === n ? " is-active" : "")}
              title={n}
              aria-label={n}
              onClick={() => {
                onChange(n);
                setOpen(false);
              }}
            >
              <Icon name={n} size={20} />
            </button>
          ))}
        </div>
      </Popover>
    </div>
  );
}

/* ---------------- rich text ---------------- */

function WysiwygControl({ value, onChange, control }) {
  const ref = useRef(null);
  const last = useRef(value);
  // The text as the browser writes it: only another is a change, not a click into the box.
  const written = useRef("");
  useEffect(() => {
    if (ref.current && value !== last.current) {
      ref.current.innerHTML = value || "";
      written.current = ref.current.innerHTML;
      last.current = value;
    }
  }, [value]);
  useEffect(() => {
    if (ref.current) {
      ref.current.innerHTML = value || "";
      written.current = ref.current.innerHTML;
    }
  }, []);
  const emit = () => {
    const html = ref.current.innerHTML;
    if (html === written.current) {
      return;
    }
    written.current = html;
    last.current = html;
    onChange(html);
  };
  const cmd = (c, arg) => {
    ref.current.focus();
    document.execCommand(c, false, arg);
    emit();
  };
  const link = () => {
    const url = window.prompt(
      __("Link to: a web address, a page (/about), record:ID or search:words", "blueprint-builder"),
      "https://",
    );
    if (url) {
      cmd("createLink", url);
    }
  };
  return (
    <div className="bpb-rte">
      <div
        className="bpb-rte__bar"
        role="toolbar"
        aria-label={__("Text formatting", "blueprint-builder")}
      >
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => cmd("bold")}
          title="Bold"
        >
          <b>B</b>
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => cmd("italic")}
          title="Italic"
        >
          <i>I</i>
        </button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={link} title="Link">
          <Icon name="link2" size={14} />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => cmd("insertUnorderedList")}
          title="Bulleted list"
        >
          •≡
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => cmd("insertOrderedList")}
          title="Numbered list"
        >
          1≡
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => cmd("formatBlock", "p")}
          title="Paragraph"
        >
          ¶
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => cmd("removeFormat")}
          title="Clear formatting"
        >
          Tx
        </button>
      </div>
      <div
        ref={ref}
        className="bpb-rte__area"
        contentEditable
        suppressContentEditableWarning
        onInput={emit}
        onBlur={emit}
        role="textbox"
        aria-multiline="true"
        aria-label={(control && control.label) || __("Text", "blueprint-builder")}
      />
    </div>
  );
}

/* ---------------- group controls ---------------- */

function GroupShell({ label, summary, children, onReset, hasValue }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={"bpb-group" + (open ? " is-open" : "")}>
      <div className="bpb-group__head">
        <button
          type="button"
          className="bpb-group__toggle"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <span className="bpb-group__label">{label}</span>
          {summary && <span className="bpb-group__summary">{summary}</span>}
          <Icon name="pencil" size={14} />
        </button>
        {hasValue && (
          <button
            type="button"
            className="bpb-icon-btn"
            onClick={onReset}
            aria-label={__("Reset", "blueprint-builder")}
            title={__("Reset", "blueprint-builder")}
          >
            <Icon name="undo" size={13} />
          </button>
        )}
      </div>
      {open && <div className="bpb-group__body">{children}</div>}
    </div>
  );
}

/** Render sub-fields of an object value. */
function Sub({ def, obj, setObj, device, setDevice, el }) {
  const control = { responsive: false, ...def };
  const Comp = REGISTRY[control.type] || TextControl;
  const k = keyFor(control, device);
  const val = obj[k];
  const id = useId();
  return (
    <div
      className={
        "bpb-field bpb-field--" +
        control.type +
        (INLINE_TYPES.includes(control.type) ? " bpb-field--inline" : "")
      }
    >
      <div className="bpb-field__label">
        <FieldLabel
          htmlFor={id}
          control={control}
          value={val}
          placeholderValue={inherited(obj, control, device)}
          onChange={(v) => setObj({ [k]: v })}
        />
        {control.responsive && <DeviceSwitch device={device} setDevice={setDevice} />}
      </div>
      <div className="bpb-field__control">
        <Comp
          id={id}
          control={control}
          value={val}
          placeholderValue={inherited(obj, control, device)}
          onChange={(v) => setObj({ [k]: v })}
          settings={obj}
          device={device}
          setDevice={setDevice}
          el={el}
        />
      </div>
    </div>
  );
}

function useObj(value, onChange) {
  const obj = value && "object" === typeof value ? value : {};
  const setObj = (patch) => {
    const next = { ...obj, ...patch };
    Object.keys(next).forEach((k) => (undefined === next[k] || "" === next[k]) && delete next[k]);
    onChange(Object.keys(next).length ? next : undefined);
  };
  return [obj, setObj];
}

function TypographyControl({ control, value, onChange, device, setDevice, el }) {
  const [obj, setObj] = useObj(value, onChange);
  const kit = config.kitLive || config.kit || {};
  const fonts = config.fonts || { system: [], google: [] };
  const famOpts = { "": __("Default", "blueprint-builder") };
  fonts.system.forEach((f) => (famOpts[f] = (fonts.names || {})[f] || f));
  fonts.google.forEach((f) => (famOpts[f] = f + " (Google)"));
  const globalOpts = { "": __("None", "blueprint-builder") };
  (kit.fonts || []).forEach(
    (f) => (globalOpts[f._id] = f.title + (f.family ? " · " + f.family : "")),
  );
  const weights = {
    "": __("Default", "blueprint-builder"),
    300: "300 Light",
    400: "400 Normal",
    500: "500 Medium",
    600: "600 Semi-bold",
    700: "700 Bold",
    800: "800 Extra-bold",
    900: "900 Black",
  };
  const summary = [
    obj.global ? "◉ " + (globalOpts[obj.global] || obj.global) : obj.family,
    obj.size && obj.size.size !== "" ? obj.size.size + (obj.size.unit || "px") : "",
    obj.weight,
  ]
    .filter(Boolean)
    .join(" · ");
  const p = { obj, setObj, device, setDevice, el };
  return (
    <GroupShell
      label={control.label}
      summary={summary}
      hasValue={!!value}
      onReset={() => onChange(undefined)}
    >
      <Sub
        {...p}
        def={{
          name: "global",
          type: "select",
          label: __("Global font", "blueprint-builder"),
          options: globalOpts,
        }}
      />
      {(!locked() || obj.family) && (
        <Sub
          {...p}
          def={{
            name: "family",
            type: "select",
            label: __("Family", "blueprint-builder"),
            options: locked()
              ? { "": famOpts[""], [obj.family]: famOpts[obj.family] || obj.family }
              : famOpts,
          }}
        />
      )}
      <Sub
        {...p}
        def={{
          name: "size",
          type: "slider",
          label: __("Size", "blueprint-builder"),
          basis: "font",
          responsive: true,
          units: ["px", "em", "rem", "vw"],
          range: { px: { min: 6, max: 160 } },
        }}
      />
      <Sub
        {...p}
        def={{
          name: "weight",
          type: "select",
          label: __("Weight", "blueprint-builder"),
          options: weights,
        }}
      />
      <Sub
        {...p}
        def={{
          name: "transform",
          type: "select",
          label: __("Transform", "blueprint-builder"),
          options: {
            "": __("Default", "blueprint-builder"),
            uppercase: "UPPERCASE",
            lowercase: "lowercase",
            capitalize: "Capitalize",
            none: __("Normal", "blueprint-builder"),
          },
        }}
      />
      <Sub
        {...p}
        def={{
          name: "style",
          type: "select",
          label: __("Style", "blueprint-builder"),
          options: {
            "": __("Default", "blueprint-builder"),
            normal: __("Normal", "blueprint-builder"),
            italic: __("Italic", "blueprint-builder"),
          },
        }}
      />
      <Sub
        {...p}
        def={{
          name: "decoration",
          type: "select",
          label: __("Decoration", "blueprint-builder"),
          options: {
            "": __("Default", "blueprint-builder"),
            underline: __("Underline", "blueprint-builder"),
            overline: __("Overline", "blueprint-builder"),
            "line-through": __("Line through", "blueprint-builder"),
            none: __("None", "blueprint-builder"),
          },
        }}
      />
      <Sub
        {...p}
        def={{
          name: "line_height",
          type: "slider",
          label: __("Line height", "blueprint-builder"),
          responsive: true,
          units: ["", "px", "em"],
          range: { "": { min: 0.5, max: 3, step: 0.05 }, px: { min: 1, max: 120 } },
        }}
      />
      <Sub
        {...p}
        def={{
          name: "letter_spacing",
          type: "slider",
          label: __("Letter spacing", "blueprint-builder"),
          responsive: true,
          units: ["px", "em"],
          range: { px: { min: -5, max: 20, step: 0.1 }, em: { min: -0.2, max: 1, step: 0.01 } },
        }}
      />
      <Sub
        {...p}
        def={{
          name: "word_spacing",
          type: "slider",
          label: __("Word spacing", "blueprint-builder"),
          responsive: true,
          units: ["px", "em"],
          range: { px: { min: -10, max: 50 } },
        }}
      />
    </GroupShell>
  );
}

const POSITIONS = {
  "": __("Default", "blueprint-builder"),
  "center center": "Center",
  "top left": "Top left",
  "top center": "Top",
  "top right": "Top right",
  "center left": "Left",
  "center right": "Right",
  "bottom left": "Bottom left",
  "bottom center": "Bottom",
  "bottom right": "Bottom right",
};

function BackgroundControl({ control, value, onChange, device, setDevice, el, dynamic }) {
  const [obj, setObj] = useObj(value, onChange);
  const type = obj.type || "classic";
  const p = { obj, setObj, device, setDevice, el };
  const dynEntry = dynamic ? dynamic.entry : null;
  const hasImage = !!((obj.image && obj.image.url) || dynEntry);
  const summary =
    "gradient" === type
      ? __("Gradient", "blueprint-builder")
      : [
          obj.color ? "■" : "",
          hasImage
            ? dynEntry
              ? __("Dynamic image", "blueprint-builder")
              : __("Image", "blueprint-builder")
            : "",
        ]
          .filter(Boolean)
          .join(" + ");
  return (
    <GroupShell
      label={control.label}
      summary={summary}
      hasValue={!!value || !!dynEntry}
      onReset={() => {
        onChange(undefined);
        if (dynEntry) {
          dynamic.set(null);
        }
      }}
    >
      <div className="bpb-seg" role="group">
        <button
          type="button"
          className={"classic" === type ? "is-active" : ""}
          onClick={() => setObj({ type: "classic" })}
        >
          {__("Classic", "blueprint-builder")}
        </button>
        <button
          type="button"
          className={"gradient" === type ? "is-active" : ""}
          onClick={() => setObj({ type: "gradient" })}
        >
          {__("Gradient", "blueprint-builder")}
        </button>
      </div>
      {"classic" === type ? (
        <>
          <Sub
            {...p}
            def={{ name: "color", type: "color", label: __("Color", "blueprint-builder") }}
          />
          {dynamic && (
            <div className="bpb-field bpb-bg-dyn">
              <div className="bpb-field__label">
                <span>{__("Image from dynamic content", "blueprint-builder")}</span>
                {!dynEntry && <DynamicPicker control={control} onPick={dynamic.pick} />}
              </div>
              {dynEntry && (
                <DynamicPill
                  entry={dynEntry}
                  onChange={dynamic.set}
                  onRemove={() => dynamic.set(null)}
                  image
                />
              )}
              {dynEntry && (
                <p className="bpb-field__help">
                  {__(
                    "Each page or post shows its own picture. The image below is used when there is none.",
                    "blueprint-builder",
                  )}
                </p>
              )}
            </div>
          )}
          <Sub
            {...p}
            def={{
              name: "image",
              type: "media",
              label: dynEntry
                ? __("Fallback image", "blueprint-builder")
                : __("Image", "blueprint-builder"),
            }}
          />
          {hasImage && (
            <>
              <Sub
                {...p}
                def={{
                  name: "position",
                  type: "select",
                  label: __("Position", "blueprint-builder"),
                  options: POSITIONS,
                  responsive: true,
                }}
              />
              <Sub
                {...p}
                def={{
                  name: "repeat",
                  type: "select",
                  label: __("Repeat", "blueprint-builder"),
                  responsive: true,
                  options: {
                    "": __("Default", "blueprint-builder"),
                    "no-repeat": "No repeat",
                    repeat: "Repeat",
                    "repeat-x": "Repeat X",
                    "repeat-y": "Repeat Y",
                  },
                }}
              />
              <Sub
                {...p}
                def={{
                  name: "size",
                  type: "select",
                  label: __("Display size", "blueprint-builder"),
                  responsive: true,
                  options: {
                    "": __("Cover (default)", "blueprint-builder"),
                    cover: "Cover",
                    contain: "Contain",
                    auto: "Auto",
                    custom: __("Custom width", "blueprint-builder"),
                  },
                }}
              />
              {("custom" === obj.size ||
                "custom" === obj.size_tablet ||
                "custom" === obj.size_mobile) && (
                <Sub
                  {...p}
                  def={{
                    name: "size_width",
                    type: "slider",
                    label: __("Width", "blueprint-builder"),
                    responsive: true,
                    units: ["%", "px", "vw"],
                    range: {
                      "%": { min: 1, max: 200 },
                      px: { min: 10, max: 2000 },
                      vw: { min: 1, max: 200 },
                    },
                  }}
                />
              )}
            </>
          )}
        </>
      ) : (
        <>
          <Sub
            {...p}
            def={{ name: "grad_color", type: "color", label: __("Color", "blueprint-builder") }}
          />
          <Sub
            {...p}
            def={{
              name: "grad_stop",
              type: "number",
              label: __("Location (%)", "blueprint-builder"),
              min: 0,
              max: 100,
            }}
          />
          <Sub
            {...p}
            def={{
              name: "grad_color_b",
              type: "color",
              label: __("Second color", "blueprint-builder"),
            }}
          />
          <Sub
            {...p}
            def={{
              name: "grad_stop_b",
              type: "number",
              label: __("Location (%)", "blueprint-builder"),
              min: 0,
              max: 100,
            }}
          />
          <Sub
            {...p}
            def={{
              name: "grad_type",
              type: "select",
              label: __("Type", "blueprint-builder"),
              options: {
                linear: __("Linear", "blueprint-builder"),
                radial: __("Radial", "blueprint-builder"),
              },
            }}
          />
          {"radial" === obj.grad_type ? (
            <Sub
              {...p}
              def={{
                name: "grad_position",
                type: "select",
                label: __("Position", "blueprint-builder"),
                options: POSITIONS,
              }}
            />
          ) : (
            <Sub
              {...p}
              def={{
                name: "grad_angle",
                type: "number",
                label: __("Angle (deg)", "blueprint-builder"),
                min: 0,
                max: 360,
              }}
            />
          )}
        </>
      )}
    </GroupShell>
  );
}

function BorderControl({ control, value, onChange, device, setDevice, el }) {
  const [obj, setObj] = useObj(value, onChange);
  const p = { obj, setObj, device, setDevice, el };
  return (
    <GroupShell
      label={control.label}
      summary={obj.style || ""}
      hasValue={!!value}
      onReset={() => onChange(undefined)}
    >
      <Sub
        {...p}
        def={{
          name: "style",
          type: "select",
          label: __("Border type", "blueprint-builder"),
          options: {
            "": __("Default", "blueprint-builder"),
            none: __("None", "blueprint-builder"),
            solid: "Solid",
            double: "Double",
            dotted: "Dotted",
            dashed: "Dashed",
            groove: "Groove",
          },
        }}
      />
      {obj.style && "none" !== obj.style && (
        <>
          <Sub
            {...p}
            def={{
              name: "width",
              type: "dimensions",
              label: __("Width", "blueprint-builder"),
              responsive: true,
              units: ["px", "em"],
            }}
          />
          <Sub
            {...p}
            def={{ name: "color", type: "color", label: __("Color", "blueprint-builder") }}
          />
        </>
      )}
    </GroupShell>
  );
}

function ShadowControl({ control, value, onChange, device, setDevice, el }) {
  const [obj, setObj] = useObj(value, onChange);
  const p = { obj, setObj, device, setDevice, el };
  const box = "box_shadow" === control.type;
  return (
    <GroupShell
      label={control.label}
      summary={obj.color ? "●" : ""}
      hasValue={!!value}
      onReset={() => onChange(undefined)}
    >
      <Sub {...p} def={{ name: "color", type: "color", label: __("Color", "blueprint-builder") }} />
      <Sub
        {...p}
        def={{ name: "h", type: "number", label: __("Horizontal (px)", "blueprint-builder") }}
      />
      <Sub
        {...p}
        def={{ name: "v", type: "number", label: __("Vertical (px)", "blueprint-builder") }}
      />
      <Sub
        {...p}
        def={{ name: "blur", type: "number", label: __("Blur (px)", "blueprint-builder"), min: 0 }}
      />
      {box && (
        <Sub
          {...p}
          def={{ name: "spread", type: "number", label: __("Spread (px)", "blueprint-builder") }}
        />
      )}
      {box && (
        <Sub
          {...p}
          def={{ name: "inset", type: "switch", label: __("Inset", "blueprint-builder") }}
        />
      )}
    </GroupShell>
  );
}

function FiltersControl({ control, value, onChange, device, setDevice, el }) {
  const [obj, setObj] = useObj(value, onChange);
  const p = { obj, setObj, device, setDevice, el };
  const n = (name, label, min, max, step = 1) => (
    <Sub {...p} def={{ name, type: "number", label, min, max, step }} />
  );
  return (
    <GroupShell
      label={control.label}
      summary=""
      hasValue={!!value}
      onReset={() => onChange(undefined)}
    >
      {n("blur", __("Blur (px)", "blueprint-builder"), 0, 20, 0.5)}
      {n("brightness", __("Brightness (%)", "blueprint-builder"), 0, 200)}
      {n("contrast", __("Contrast (%)", "blueprint-builder"), 0, 200)}
      {n("saturate", __("Saturation (%)", "blueprint-builder"), 0, 200)}
      {n("hue", __("Hue (deg)", "blueprint-builder"), 0, 360)}
      {n("grayscale", __("Grayscale (%)", "blueprint-builder"), 0, 100)}
      {n("sepia", __("Sepia (%)", "blueprint-builder"), 0, 100)}
    </GroupShell>
  );
}

/* ---------------- repeater ---------------- */

function newItemId() {
  return Math.random().toString(36).slice(2, 9);
}

function RepeaterControl({ control, value, onChange, device, setDevice, settings }) {
  const items = Array.isArray(value)
    ? value
    : Array.isArray(control.default)
      ? control.default
      : [];
  const [open, setOpen] = useState(null);
  const fields = Object.values(control.fields || {});
  const titleField = control.title_field;
  const setItems = (next) => onChange(next);
  const defaults = () => {
    const it = { _id: newItemId() };
    fields.forEach((f) => {
      if (undefined !== f.default) {
        it[f.name] = f.default;
      }
    });
    return it;
  };
  const update = (i, patch) => {
    const next = items.slice();
    next[i] = { ...next[i], ...patch };
    Object.keys(patch).forEach((k) => undefined === patch[k] && delete next[i][k]);
    setItems(next);
  };
  const moveItem = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= items.length) {
      return;
    }
    const next = items.slice();
    const t = next[i];
    next[i] = next[j];
    next[j] = t;
    setItems(next);
    setOpen(j);
  };
  return (
    <div className="bpb-repeater">
      <div className="bpb-repeater__title">{control.label}</div>
      {items.map((item, i) => {
        const titleOfField = (name) => {
          const dyn = item.__dynamic__ && item.__dynamic__[name];
          if (dyn) {
            // A dynamic title shows which content it pulls in.
            const tag = DYN.tags.find((t) => t.name === dyn.tag);
            return "⟨" + (tag ? tag.title : dyn.tag) + "⟩";
          }
          const f = (control.fields || {})[name] || fields.find((x) => x.name === name);
          const raw = undefined !== item[name] ? item[name] : f && f.default;
          return f && f.options && undefined !== f.options[raw] ? f.options[raw] : raw;
        };
        const label =
          (Array.isArray(titleField)
            ? titleField.map(titleOfField).filter(Boolean).join(" → ")
            : titleField && titleOfField(titleField)) || control.label + " #" + (i + 1);
        return (
          <div
            key={item._id || i}
            className={"bpb-repeater__item" + (open === i ? " is-open" : "")}
          >
            <div className="bpb-repeater__head">
              <button
                type="button"
                className="bpb-repeater__toggle"
                aria-expanded={open === i}
                onClick={() => setOpen(open === i ? null : i)}
              >
                {String(label)
                  .replace(/<[^>]+>/g, "")
                  .slice(0, 40)}
              </button>
              <button
                type="button"
                className="bpb-icon-btn"
                onClick={() => moveItem(i, -1)}
                aria-label={__("Move up", "blueprint-builder")}
                disabled={0 === i}
              >
                ↑
              </button>
              <button
                type="button"
                className="bpb-icon-btn"
                onClick={() => moveItem(i, 1)}
                aria-label={__("Move down", "blueprint-builder")}
                disabled={i === items.length - 1}
              >
                ↓
              </button>
              <button
                type="button"
                className="bpb-icon-btn"
                onClick={() => {
                  const next = items.slice();
                  next.splice(i + 1, 0, { ...JSON.parse(JSON.stringify(item)), _id: newItemId() });
                  setItems(next);
                }}
                aria-label={__("Duplicate", "blueprint-builder")}
              >
                <Icon name="copy" size={13} />
              </button>
              <button
                type="button"
                className="bpb-icon-btn bpb-icon-btn--danger"
                onClick={() => {
                  setItems(items.filter((_, j) => j !== i));
                  setOpen(null);
                }}
                aria-label={__("Remove", "blueprint-builder")}
              >
                <Icon name="trash" size={13} />
              </button>
            </div>
            {open === i && (
              <div className="bpb-repeater__body">
                {fields
                  .filter(
                    (f) =>
                      conditionMet(f.condition, item) &&
                      conditionMet(f.parent_condition, settings || {}),
                  )
                  .map((f) => (
                    <div key={f.name}>
                      <Field
                        control={f}
                        within={control.name + "-" + (item._id || i)}
                        settings={item}
                        device={device}
                        setDevice={setDevice}
                        onChange={(patch) => update(i, patch)}
                      />
                      {f.geocode && (
                        <Geocoder
                          item={item}
                          onPick={(lat, lng, label) =>
                            update(i, {
                              lat: String(lat),
                              lng: String(lng),
                              address: item.address || label,
                            })
                          }
                        />
                      )}
                    </div>
                  ))}
              </div>
            )}
          </div>
        );
      })}
      <button
        type="button"
        className="bpb-btn bpb-btn--secondary bpb-btn--sm bpb-repeater__add"
        onClick={() => {
          setItems([...items, defaults()]);
          setOpen(items.length);
        }}
      >
        + {__("Add item", "blueprint-builder")}
      </button>
    </div>
  );
}

/** Address search (Map widget). One request per click, cached on the server. */
function Geocoder({ item, onPick }) {
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState(null);
  const [err, setErr] = useState("");
  const find = () => {
    if (!item.address || item.address.length < 3) {
      setErr(__("Type an address first.", "blueprint-builder"));
      return;
    }
    setBusy(true);
    setErr("");
    wp.apiFetch({ path: "/bpb/v1/geocode?q=" + encodeURIComponent(item.address) })
      .then((r) => {
        setBusy(false);
        if (!r.length) {
          setErr(
            __(
              "No match found. Try a fuller address, or enter latitude and longitude.",
              "blueprint-builder",
            ),
          );
        } else if (1 === r.length) {
          onPick(r[0].lat, r[0].lng, r[0].label);
          setResults(null);
        } else {
          setResults(r);
        }
      })
      .catch((e) => {
        setBusy(false);
        setErr((e && e.message) || __("Lookup failed.", "blueprint-builder"));
      });
  };
  return (
    <div className="bpb-geocoder">
      <button
        type="button"
        className="bpb-btn bpb-btn--secondary bpb-btn--sm"
        onClick={find}
        disabled={busy}
      >
        {busy ? __("Finding…", "blueprint-builder") : __("Find on map", "blueprint-builder")}
      </button>
      <span className="bpb-geocoder__credit">
        {__("Search by OpenStreetMap Nominatim", "blueprint-builder")}
      </span>
      {err && <p className="bpb-field__help bpb-field__help--error">{err}</p>}
      {results && (
        <ul className="bpb-geocoder__results">
          {results.map((r, i) => (
            <li key={i}>
              <button
                type="button"
                className="bpb-link-btn"
                onClick={() => {
                  onPick(r.lat, r.lng, r.label);
                  setResults(null);
                }}
              >
                {r.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------------- structure ---------------- */

import { PRESETS, presetKey, columnWidths, setStructure, uid } from "./tree";

function StructureControl({ el, onChangeMany }) {
  const current = el ? presetKey(columnWidths(el)) : "";
  return (
    <div className="bpb-structure">
      {PRESETS.map((p, i) => (
        <button
          key={i}
          type="button"
          className={"bpb-structure__opt" + (presetKey(p) === current ? " is-active" : "")}
          aria-label={p.map(Math.round).join(" / ")}
          title={p.map(Math.round).join(" / ")}
          onClick={() => onChangeMany({ __structure: setStructure(el, p) })}
        >
          {p.map((w, j) => (
            <span key={j} style={{ flex: w }} />
          ))}
        </button>
      ))}
    </div>
  );
}

/* ---------------- Normal / Hover / Active tabs ---------------- */

export const STATE_LABELS = {
  normal: __("Normal", "blueprint-builder"),
  hover: __("Hover", "blueprint-builder"),
  active: __("Active", "blueprint-builder"),
};

/** "Preview hover": shows the selected element as if the pointer were over it. */
function HoverPreviewToggle({ elId }) {
  const [on, setOn] = useState(isHoverPreview);
  useEffect(() => onHoverPreview(setOn), []);
  return (
    <button
      type="button"
      className={"bpb-chip bpb-state-preview" + (on ? " is-on" : "")}
      aria-pressed={on}
      onClick={() => setHoverPreview(!on, elId)}
      title={__(
        "Show this element on the canvas as if the pointer were over it",
        "blueprint-builder",
      )}
    >
      <Icon name="eye" size={13} />
      {__("Preview hover", "blueprint-builder")}
    </button>
  );
}

/**
 * The controls of one panel section. When some of them belong to the hover
 * or active state (controls say so with "state"), they move under
 * Normal / Hover / Active tabs. Only the layout changes: every control keeps
 * its own setting name.
 */
export function SectionControls({ controls, renderField, elId, sectionId }) {
  const states = ["hover", "active"].filter((st) => controls.some((c) => st === c.state));
  const [tab, setTab] = useState("normal");
  const tabRefs = useRef({});
  if (!states.length) {
    return controls.map(renderField);
  }
  const all = ["normal", ...states];
  const current = all.includes(tab) ? tab : "normal";
  let list = controls.filter((c) => (c.state || "normal") === current);
  // A lone "On hover" heading only repeats the tab name.
  const heads = list.filter((c) => "heading" === c.type);
  if ("normal" !== current && 1 === heads.length) {
    list = list.filter((c) => c !== heads[0]);
  }
  const base = "bpb-st-" + (sectionId || "sec") + "-" + (elId || "page");
  const onKey = (e) => {
    const i = all.indexOf(current);
    let j = -1;
    if ("ArrowRight" === e.key) {
      j = (i + 1) % all.length;
    } else if ("ArrowLeft" === e.key) {
      j = (i - 1 + all.length) % all.length;
    } else if ("Home" === e.key) {
      j = 0;
    } else if ("End" === e.key) {
      j = all.length - 1;
    }
    if (j < 0) {
      return;
    }
    e.preventDefault();
    setTab(all[j]);
    tabRefs.current[all[j]] && tabRefs.current[all[j]].focus();
  };
  return (
    <div className="bpb-states">
      <div className="bpb-states__bar">
        <div
          className="bpb-states__tabs"
          role="tablist"
          aria-label={__("Style for state", "blueprint-builder")}
          onKeyDown={onKey}
        >
          {all.map((st) => (
            <button
              key={st}
              ref={(n) => (tabRefs.current[st] = n)}
              type="button"
              role="tab"
              id={base + "-" + st}
              aria-selected={current === st}
              aria-controls={base + "-panel"}
              tabIndex={current === st ? 0 : -1}
              className={current === st ? "is-active" : ""}
              onClick={() => setTab(st)}
            >
              {STATE_LABELS[st]}
            </button>
          ))}
        </div>
        {states.includes("hover") && elId && <HoverPreviewToggle elId={elId} />}
      </div>
      <div
        className="bpb-states__panel"
        role="tabpanel"
        id={base + "-panel"}
        aria-labelledby={base + "-" + current}
      >
        {list.map(renderField)}
      </div>
    </div>
  );
}

/* ---------------- registry ---------------- */

export const REGISTRY = {
  password: PasswordControl,
  text: TextControl,
  textarea: TextareaControl,
  code: CodeControl,
  html: CodeControl,
  number: NumberControl,
  select: SelectControl,
  switch: SwitchControl,
  choose: ChooseControl,
  date: DateControl,
  color: ColorControl,
  slider: SliderControl,
  dimensions: DimensionsControl,
  url: UrlControl,
  query_select: QuerySelectControl,
  media: MediaControl,
  gallery: GalleryControl,
  icon: IconControl,
  wysiwyg: WysiwygControl,
  typography: TypographyControl,
  background: BackgroundControl,
  border: BorderControl,
  box_shadow: ShadowControl,
  text_shadow: ShadowControl,
  css_filters: FiltersControl,
  repeater: RepeaterControl,
  structure: StructureControl,
  route: RouteControl,
};

export { useMemo };
