/**
 * Measurement conversion (T-192e, D-343): a measurement field's value in the
 * other system of units, for the words a person reads ("8 × 10 in.
 * (20.3 × 25.4 cm)"), and in one base unit per quantity (millimetres, grams,
 * millilitres), so searches and range filters (T-192c) can compare 8 inches
 * with 20 centimetres.
 *
 * Factors are the exact international definitions (NIST Handbook 44,
 * Appendix C; the international yard and pound agreement of 1959): 1 in =
 * 25.4 mm, 1 ft = 304.8 mm, 1 lb = 453.59237 g, 1 oz = 1/16 lb =
 * 28.349523125 g. Volumes are in metric units only, so they aren't converted.
 */
import type { MeasurementUnit } from "./field-kinds.js";

export type Quantity = "length" | "mass" | "volume";

/** Each unit's quantity, system and size in the quantity's base unit (mm, g, ml). */
const UNITS: Readonly<
  Record<
    MeasurementUnit,
    { readonly quantity: Quantity; readonly metric: boolean; readonly base: number }
  >
> = {
  mm: { quantity: "length", metric: true, base: 1 },
  cm: { quantity: "length", metric: true, base: 10 },
  m: { quantity: "length", metric: true, base: 1000 },
  in: { quantity: "length", metric: false, base: 25.4 },
  ft: { quantity: "length", metric: false, base: 304.8 },
  g: { quantity: "mass", metric: true, base: 1 },
  kg: { quantity: "mass", metric: true, base: 1000 },
  oz: { quantity: "mass", metric: false, base: 28.349523125 },
  lb: { quantity: "mass", metric: false, base: 453.59237 },
  ml: { quantity: "volume", metric: true, base: 1 },
  l: { quantity: "volume", metric: true, base: 1000 },
};

const WORDS: Readonly<Record<MeasurementUnit, string>> = {
  mm: "mm",
  cm: "cm",
  m: "m",
  in: "in.",
  ft: "ft",
  g: "g",
  kg: "kg",
  oz: "oz",
  lb: "lb",
  ml: "ml",
  l: "l",
};

function isUnit(unit: unknown): unit is MeasurementUnit {
  return typeof unit === "string" && Object.hasOwn(UNITS, unit);
}

function dimensionsOf(value: unknown): { dims: number[]; unit: MeasurementUnit } | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const o = value as { readonly dimensions?: unknown; readonly unit?: unknown };
  if (!Array.isArray(o.dimensions) || !isUnit(o.unit)) return undefined;
  const dims = o.dimensions as unknown[];
  if (
    dims.length < 1 ||
    dims.length > 3 ||
    !dims.every((d) => typeof d === "number" && Number.isFinite(d) && d > 0)
  ) {
    return undefined;
  }
  return { dims: dims as number[], unit: o.unit };
}

/**
 * A measurement in its quantity's base unit (mm, g or ml), for comparing and
 * filtering; undefined when the value isn't a measurement.
 */
export function measurementInBaseUnits(
  value: unknown,
): { readonly quantity: Quantity; readonly values: readonly number[] } | undefined {
  const m = dimensionsOf(value);
  if (m === undefined) return undefined;
  const { quantity, base } = UNITS[m.unit];
  return { quantity, values: m.dims.map((d) => d * base) };
}

/** The unit a measurement is shown in, in the other system: by the size of its largest dimension. */
function otherUnit(unit: MeasurementUnit, largestBase: number): MeasurementUnit | undefined {
  const { quantity, metric } = UNITS[unit];
  if (quantity === "length") {
    if (metric) return largestBase >= 120 * 25.4 ? "ft" : "in";
    return largestBase >= 10_000 ? "m" : "cm";
  }
  if (quantity === "mass") {
    if (metric) return largestBase >= 453.59237 ? "lb" : "oz";
    return largestBase >= 1000 ? "kg" : "g";
  }
  return undefined;
}

/** A converted number: one decimal (whole grams), or two significant digits when that shows 0. */
function rounded(n: number, unit: MeasurementUnit): string {
  const digits = unit === "g" ? 0 : 1;
  const text = n.toLocaleString("en-US", { maximumFractionDigits: digits, useGrouping: true });
  if (text !== "0") return text;
  return n.toLocaleString("en-US", { maximumSignificantDigits: 2, useGrouping: true });
}

/**
 * The measurement in the other system ("20.3 × 25.4 cm" for 8 × 10 in.),
 * or undefined for a volume or a value that isn't a measurement.
 */
export function convertedMeasurementText(value: unknown): string | undefined {
  const m = dimensionsOf(value);
  if (m === undefined) return undefined;
  const from = UNITS[m.unit];
  const inBase = m.dims.map((d) => d * from.base);
  const to = otherUnit(m.unit, Math.max(...inBase));
  if (to === undefined) return undefined;
  const size = UNITS[to].base;
  return `${inBase.map((b) => rounded(b / size, to)).join(" × ")} ${WORDS[to]}`;
}
