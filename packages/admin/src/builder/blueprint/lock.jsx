/**
 * The ADA lock in the settings panel (T-199f, D-247, D-634): while a site's
 * Advanced design is off, colours are the theme's, and text sizes, spacing
 * and widths are steps that read and scale well, in place of free numbers.
 * Ours; controls.jsx calls it. The server checks again at publish.
 */
import { wp } from "./wp";
import { config } from "./store";

const { __, sprintf } = wp.i18n;

export const locked = () => true === config.locked;

/** Text sizes, by the reader's own text size. */
const TEXT = [0.875, 1, 1.125, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
const SPACE = [0, 4, 8, 12, 16, 24, 32, 48, 64, 96];
const WIDE = [160, 240, 320, 480, 640, 800, 960, 1140];
const THIN = [0, 1, 2, 3, 4, 6, 8, 12];
const PERCENT = [25, 33, 50, 66, 75, 100];

const same = (a, b) => a.size === b.size && a.unit === b.unit;
const key = (v) => v.size + "|" + v.unit;

/** The steps a size setting offers, or null when it isn't a length (an angle, an opacity, a time). */
export function stepsFor(control) {
  const units = control.units && control.units.length ? control.units : ["px"];
  if (!units.includes("px") && !units.includes("rem")) {
    return null;
  }
  if ("font" === control.basis) {
    return TEXT.map((size) => ({ size, unit: "rem" }));
  }
  const range = (control.range && control.range.px) || { min: 0, max: 200 };
  const max = undefined === range.max ? 200 : range.max;
  const list = max <= 20 ? THIN : max > 300 ? [...SPACE, ...WIDE] : SPACE;
  const px = list
    .filter((n) => n <= max && n >= Math.max(0, range.min || 0))
    .map((size) => ({ size, unit: "px" }));
  return [...px, ...(units.includes("%") ? PERCENT.map((size) => ({ size, unit: "%" })) : [])];
}

const label = (v) =>
  "rem" === v.unit
    ? sprintf(__("%s× normal", "blueprint-builder"), v.size)
    : 0 === v.size
      ? __("None", "blueprint-builder")
      : v.size + " " + v.unit;

/** One size as a list of steps. A size set before the lock stays, and is named, until another is chosen. */
export function StepSelect({ id, steps, value, onChange, placeholderValue, name }) {
  const own =
    value && "number" === typeof value.size ? { size: value.size, unit: value.unit || "px" } : null;
  const usual =
    placeholderValue && "number" === typeof placeholderValue.size
      ? " (" + label({ size: placeholderValue.size, unit: placeholderValue.unit || "px" }) + ")"
      : "";
  const listed = !own || steps.some((s) => same(s, own));
  return (
    <select
      id={id}
      className="bpb-input bpb-select"
      aria-label={name}
      value={own ? key(own) : ""}
      onChange={(e) => {
        const [size, unit] = e.target.value.split("|");
        onChange("" === e.target.value ? undefined : { size: Number(size), unit });
      }}
    >
      <option value="">{__("Usual", "blueprint-builder") + usual}</option>
      {!listed && <option value={key(own)}>{label(own)}</option>}
      {steps.map((s) => (
        <option key={key(s)} value={key(s)}>
          {label(s)}
        </option>
      ))}
    </select>
  );
}
