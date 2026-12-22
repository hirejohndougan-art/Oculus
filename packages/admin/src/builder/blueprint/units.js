/**
 * Number field helpers (pure, no DOM): keyboard steps and unit conversion.
 */

/** Decimal places in a step (0.05 -> 2). */
function decimals(n) {
  const s = String(n);
  if (s.includes("e-")) {
    return Number(s.split("e-")[1]);
  }
  return s.includes(".") ? s.split(".")[1].length : 0;
}

const roundTo = (n, d) => {
  const f = Math.pow(10, d);
  return Math.round(n * f) / f;
};

/**
 * The next value for an arrow key or a scrub: Shift makes the step ten times
 * bigger, Alt ten times smaller.
 *
 * @param {number|string} value Current value ('' counts as from).
 * @param {number}        dir   +1 / -1 (or a whole number of steps).
 * @param {Object}        o     { step, shift, alt, min, max, from }.
 */
export function stepValue(value, dir, o = {}) {
  const step = Number(o.step) > 0 ? Number(o.step) : 1;
  const mult = o.shift ? 10 : o.alt ? 0.1 : 1;
  const by = step * mult;
  const start =
    "" === value || undefined === value || null === value || Number.isNaN(Number(value))
      ? Number(o.from) || 0
      : Number(value);
  let next = roundTo(
    start + dir * by,
    Math.max(decimals(by), decimals(start) > 4 ? 4 : decimals(start)),
  );
  if (undefined !== o.min && "" !== o.min && null !== o.min && next < Number(o.min)) {
    next = Number(o.min);
  }
  if (undefined !== o.max && "" !== o.max && null !== o.max && next > Number(o.max)) {
    next = Number(o.max);
  }
  return next;
}

/**
 * Pixels for a value, or null when the size it depends on isn't known.
 *
 * ctx: { root, font, parentFont, parentWidth, parentHeight, vw, vh, basis }
 * basis 'font' = the value is a font size (em and % then follow the parent's
 * font size); 'height' = % follows the parent's height; otherwise % follows
 * the parent's width.
 */
function toPx(n, unit, ctx) {
  const root = ctx.root || 16;
  const font = ctx.font || root;
  const parentFont = ctx.parentFont || root;
  switch (unit) {
    case "px":
      return n;
    case "rem":
      return n * root;
    case "em":
      return n * ("font" === ctx.basis ? parentFont : font);
    case "":
      // Unitless line height: a multiple of the font size.
      return "font" === ctx.basis ? null : n * font;
    case "%":
      if ("font" === ctx.basis) {
        return (n / 100) * parentFont;
      }
      if ("height" === ctx.basis) {
        return ctx.parentHeight ? (n / 100) * ctx.parentHeight : null;
      }
      return ctx.parentWidth ? (n / 100) * ctx.parentWidth : null;
    case "vw":
      return ctx.vw ? (n / 100) * ctx.vw : null;
    case "vh":
      return ctx.vh ? (n / 100) * ctx.vh : null;
    default:
      return null;
  }
}

function fromPx(px, unit, ctx) {
  const one = toPx(1, unit, ctx);
  return one ? px / one : null;
}

function tidy(n, unit) {
  switch (unit) {
    case "px":
      return Math.abs(n) >= 10 ? Math.round(n) : roundTo(n, 1);
    case "em":
    case "rem":
    case "":
      return Math.abs(n) >= 1 ? roundTo(n, 2) : roundTo(n, 3);
    case "s":
      return roundTo(n, 2);
    case "ms":
      return Math.round(n);
    default:
      return roundTo(n, 1);
  }
}

/**
 * The same size in another unit. Returns null when it can't be worked out
 * (the caller then keeps the number). Empty values stay empty.
 */
export function convertUnit(value, from, to, ctx = {}) {
  if ("" === value || undefined === value || null === value || Number.isNaN(Number(value))) {
    return value;
  }
  const n = Number(value);
  if (from === to) {
    return n;
  }
  if (("s" === from || "ms" === from) && ("s" === to || "ms" === to)) {
    return tidy("s" === from ? n * 1000 : n / 1000, to);
  }
  if (0 === n) {
    return 0;
  }
  const px = toPx(n, from, ctx);
  if (null === px) {
    return null;
  }
  const out = fromPx(px, to, ctx);
  return null === out ? null : tidy(out, to);
}
