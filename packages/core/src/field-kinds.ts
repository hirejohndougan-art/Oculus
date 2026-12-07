/**
 * The field kinds T-192a adds (D-335): number, measurement, money, yes/no,
 * duration, coordinates, email and phone. Each value's shape and its checks
 * (`checkNewKindValue`, which the template check runs as it does the older
 * kinds' structure checks), and the words a person reads (`newKindText`:
 * what public output, exports and reports write; the caller checks the value first with `checkNewKindValue`).
 *
 * Shapes, as stored in `record.fields`:
 * - `number`: a JSON number, finite; the field may set `min` and `max`.
 * - `measurement`: `{ "dimensions": [8, 10], "unit": "in" }`, one to three
 *   positive numbers and a unit from `MEASUREMENT_UNITS`.
 * - `money`: `{ "amount": 125.5, "currency": "USD" }`, an amount with at
 *   most two decimals (zero or more) and an ISO 4217 code.
 * - `yes_no`: `true` or `false`.
 * - `duration`: ISO 8601 hours, minutes and seconds, `PT1H30M`, at most 999
 *   hours (an oral history's length, a film's running time).
 * - `coordinates`: `{ "lat": 29.46, "lon": -95.05 }`, WGS 84 decimal degrees.
 * - `email`: an address `local@domain`, one line, at most 254 characters.
 * - `phone`: digits with spaces, `+ - ( ) .` and an optional extension
 *   (`ext. 12`), 7 to 20 digits, at most 40 characters.
 */
import { types } from "node:util";
import { IssueList, type JsonValue } from "./plain-data.js";

export const NEW_FIELD_KINDS = [
  "number",
  "measurement",
  "money",
  "yes_no",
  "duration",
  "coordinates",
  "email",
  "phone",
] as const;
export type NewFieldKind = (typeof NEW_FIELD_KINDS)[number];

/** Units a measurement may be in: lengths, weights and volumes museums record. */
export const MEASUREMENT_UNITS = [
  "mm",
  "cm",
  "m",
  "in",
  "ft",
  "g",
  "kg",
  "oz",
  "lb",
  "ml",
  "l",
] as const;
export type MeasurementUnit = (typeof MEASUREMENT_UNITS)[number];

/** The largest number any of these kinds holds (beyond it a typing mistake is likelier than a value). */
export const MAX_FIELD_NUMBER = 1e12;

const UNIT_WORDS: Readonly<Record<MeasurementUnit, string>> = {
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

const DURATION = /^PT(?:(\d{1,3})H)?(?:(\d{1,2})M)?(?:(\d{1,2})S)?$/;
const EMAIL =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const PHONE = /^\+?[0-9 ().-]{7,30}(?: ?(?:ext\.?|x) ?[0-9]{1,6})?$/i;
const CURRENCY = /^[A-Z]{3}$/;

export function isNewFieldKind(kind: unknown): kind is NewFieldKind {
  return (NEW_FIELD_KINDS as readonly unknown[]).includes(kind);
}

function isPlainRecord(value: JsonValue): value is Readonly<Record<string, JsonValue>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function onlyKeys(value: Readonly<Record<string, JsonValue>>, keys: readonly string[]): boolean {
  return Object.keys(value).every((k) => keys.includes(k));
}

/** Parts of a duration, or undefined when it isn't one. */
export function durationParts(value: unknown): { h: number; m: number; s: number } | undefined {
  if (typeof value !== "string") return undefined;
  const m = DURATION.exec(value);
  if (m === null || value === "PT") return undefined;
  const parts = { h: Number(m[1] ?? 0), m: Number(m[2] ?? 0), s: Number(m[3] ?? 0) };
  if (parts.m > 59 || parts.s > 59) return undefined;
  return parts;
}

/**
 * The built-in check for one value of a new kind; problems are added to
 * `issues` at `path`, named with `label` (already quoted for messages).
 */
export function checkNewKindValue(
  kind: NewFieldKind,
  value: JsonValue,
  field: { readonly min?: number; readonly max?: number },
  path: readonly (string | number)[],
  label: string,
  issues: IssueList,
): void {
  switch (kind) {
    case "number": {
      if (!finite(value) || Math.abs(value) > MAX_FIELD_NUMBER) {
        issues.add(path, "invalid_number", `${label} must be a number.`);
        return;
      }
      if (field.min !== undefined && value < field.min) {
        issues.add(path, "too_small", `${label} can't be less than ${String(field.min)}.`);
      }
      if (field.max !== undefined && value > field.max) {
        issues.add(path, "too_large", `${label} can't be more than ${String(field.max)}.`);
      }
      return;
    }
    case "measurement": {
      const dims = isPlainRecord(value) ? value.dimensions : undefined;
      const unit = isPlainRecord(value) ? value.unit : undefined;
      if (
        !isPlainRecord(value) ||
        !onlyKeys(value, ["dimensions", "unit"]) ||
        !Array.isArray(dims) ||
        dims.length < 1 ||
        dims.length > 3 ||
        !dims.every((d) => finite(d) && d > 0 && d <= MAX_FIELD_NUMBER)
      ) {
        issues.add(
          path,
          "invalid_measurement",
          `${label} must be one to three positive numbers and a unit.`,
        );
        return;
      }
      if (!(MEASUREMENT_UNITS as readonly unknown[]).includes(unit)) {
        issues.add([...path, "unit"], "invalid_unit", `${label}'s unit isn't one Oculus knows.`);
      }
      return;
    }
    case "money": {
      const amount = isPlainRecord(value) ? value.amount : undefined;
      const currency = isPlainRecord(value) ? value.currency : undefined;
      if (
        !isPlainRecord(value) ||
        !onlyKeys(value, ["amount", "currency"]) ||
        !finite(amount) ||
        amount < 0 ||
        amount > MAX_FIELD_NUMBER ||
        Math.round(amount * 100) / 100 !== amount
      ) {
        issues.add(
          path,
          "invalid_money",
          `${label} must be an amount of zero or more, with at most two decimals, and a currency.`,
        );
        return;
      }
      if (typeof currency !== "string" || !CURRENCY.test(currency)) {
        issues.add(
          [...path, "currency"],
          "invalid_currency",
          `${label}'s currency must be a three-letter code such as USD.`,
        );
      }
      return;
    }
    case "yes_no":
      if (typeof value !== "boolean")
        issues.add(path, "invalid_yes_no", `${label} must be yes or no.`);
      return;
    case "duration":
      if (durationParts(value) === undefined) {
        issues.add(
          path,
          "invalid_duration",
          `${label} must be a length of time such as PT1H30M (1 hour 30 minutes).`,
        );
      }
      return;
    case "coordinates": {
      const lat = isPlainRecord(value) ? value.lat : undefined;
      const lon = isPlainRecord(value) ? value.lon : undefined;
      if (
        !isPlainRecord(value) ||
        !onlyKeys(value, ["lat", "lon"]) ||
        !finite(lat) ||
        !finite(lon) ||
        lat < -90 ||
        lat > 90 ||
        lon < -180 ||
        lon > 180
      ) {
        issues.add(
          path,
          "invalid_coordinates",
          `${label} must be a latitude from -90 to 90 and a longitude from -180 to 180.`,
        );
      }
      return;
    }
    case "email":
      if (
        typeof value !== "string" ||
        value.length > 254 ||
        !EMAIL.test(value) ||
        /^\.|\.\.|\.@/.test(value)
      ) {
        issues.add(path, "invalid_email", `${label} must be an email address.`);
      }
      return;
    case "phone": {
      const digits =
        typeof value === "string" ? value.replace(/ext\.?|x/gi, "").replace(/\D/g, "") : "";
      if (
        typeof value !== "string" ||
        value.length > 40 ||
        !PHONE.test(value) ||
        // A number, not punctuation: no three marks in a row, and it starts with + ( or a digit.
        /[ ().-]{3,}/.test(value) ||
        !/^[+(0-9]/.test(value) ||
        digits.length < 7 ||
        digits.length > 20
      ) {
        issues.add(path, "invalid_phone", `${label} must be a phone number.`);
      }
      return;
    }
  }
}

/** A number as words: grouped, up to 15 significant digits, never exponent notation or -0. */
function numberText(n: number, grouping = true): string {
  return (n === 0 ? 0 : n).toLocaleString("en-US", {
    maximumSignificantDigits: 15,
    useGrouping: grouping,
  });
}

/**
 * What a person reads for one value of a new kind, or undefined when the
 * value doesn't fit it (a value left from an older version of the field).
 */
export function newKindText(kind: NewFieldKind, value: JsonValue): string | undefined {
  switch (kind) {
    case "number":
      return finite(value) ? numberText(value) : undefined;
    case "measurement": {
      if (!isPlainRecord(value) || !Array.isArray(value.dimensions)) return undefined;
      const dims = value.dimensions;
      const unit = value.unit;
      if (
        dims.length === 0 ||
        !dims.every(finite) ||
        typeof unit !== "string" ||
        !(MEASUREMENT_UNITS as readonly string[]).includes(unit)
      ) {
        return undefined;
      }
      const asEntered = `${dims.map((d) => numberText(d)).join(" × ")} ${UNIT_WORDS[unit as MeasurementUnit]}`;
      // And in the other system of units (T-192e, D-343), where it has one.
      const other = convertedMeasurementText(value);
      return other === undefined ? asEntered : `${asEntered} (${other})`;
    }
    case "money": {
      if (!isPlainRecord(value) || !finite(value.amount) || typeof value.currency !== "string") {
        return undefined;
      }
      const amount = value.amount === 0 ? 0 : value.amount;
      return `${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${value.currency}`;
    }
    case "yes_no":
      return typeof value === "boolean" ? (value ? "Yes" : "No") : undefined;
    case "duration": {
      const p = durationParts(value);
      if (p === undefined) return undefined;
      const parts = [
        p.h > 0 ? `${String(p.h)} h` : "",
        p.m > 0 ? `${String(p.m)} min` : "",
        p.s > 0 ? `${String(p.s)} s` : "",
      ].filter((x) => x !== "");
      return parts.length === 0 ? "0 s" : parts.join(" ");
    }
    case "coordinates":
      return isPlainRecord(value) && finite(value.lat) && finite(value.lon)
        ? `${numberText(value.lat, false)}, ${numberText(value.lon, false)}`
        : undefined;
    case "email":
    case "phone":
      return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
  }
}

/**
 * The words for a value only when it passes the kind's check (no min or max:
 * those are the field's rule for saving, not for reading), else undefined.
 * For exports and reports, which may meet a value a field edit stranded.
 */
export function checkedKindText(kind: NewFieldKind, value: unknown): string | undefined {
  if (value === undefined || types.isProxy(value)) return undefined;
  const copy = dataOnly(value, 0);
  if (copy === undefined) return undefined;
  const issues = new IssueList(1);
  checkNewKindValue(kind, copy, {}, [], "", issues);
  return issues.count === 0 ? newKindText(kind, copy) : undefined;
}

/**
 * A copy of plain JSON data with no getters, proxies or inherited keys, or
 * undefined when the value isn't such data (three levels at most: these
 * kinds nest no deeper than `{ dimensions: [n] }`).
 */
export function dataOnly(value: unknown, depth: number): JsonValue | undefined {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "object" || depth > 2 || types.isProxy(value)) return undefined;
  const proto: unknown = Object.getPrototypeOf(value);
  const isArray = Array.isArray(value);
  if (isArray ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) {
    return undefined;
  }
  const out: JsonValue[] | Record<string, JsonValue> = isArray
    ? []
    : (Object.create(null) as Record<string, JsonValue>);
  const keys = Reflect.ownKeys(value);
  // No holes in an array: every index is an own data property.
  if (isArray && keys.length !== (value as unknown[]).length + 1) return undefined;
  for (const key of keys) {
    if (typeof key !== "string") return undefined;
    if (isArray && key === "length") continue;
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (d === undefined || !("value" in d) || d.enumerable !== true) return undefined;
    const v = dataOnly(d.value, depth + 1);
    if (v === undefined) return undefined;
    if (isArray) (out as JsonValue[])[Number(key)] = v;
    else (out as Record<string, JsonValue>)[key] = v;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Measurement conversion (T-192e), in this module so one-request start-up
// loads no module more (D-273).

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
  return `${inBase.map((b) => rounded(b / size, to)).join(" × ")} ${UNIT_WORDS[to]}`;
}
