/**
 * The next ID number, worked out from the numbers already typed (S-3090).
 *
 * For a plain text field that holds an item's own number, such as `DPL-424`
 * or `DS20C75N2694`: no numbering has to be set up. Only suggests: nothing is
 * kept or handed out, and staff may change what it fills in.
 *
 * Two shapes are told apart by what comes before the last run of digits:
 *
 * - **Plain** (`DPL-424`): no other digits, so everything before it names the
 *   series, and the next number needs nothing from the person.
 * - **Built up** (`DS20C75N2694`: drawer 20, folder 75, number 2694): the
 *   start changes from item to item, so the person types it (`DS1C26N`) and
 *   the number is added. Whether the last part runs on across every start or
 *   begins again under each is read from the numbers in use: running on, few
 *   starts share a number; beginning again, most do.
 */

/** What to fill in, or how a number starts when the person must type that first. */
export interface NextNumber {
  readonly value?: string;
  readonly example?: string;
}

interface Used {
  /** Everything before the last run of digits, as typed. */
  readonly start: string;
  readonly digits: string;
}

/** The longest last run of digits read as a number. */
const MAX_DIGITS = 9;
/** A number a series can be read from is at most this long. */
const MAX_LENGTH = 60;

/**
 * The two ends of a range typed without spaces, or the one number it is. A
 * hyphen is a range's only between a whole number and one that starts with the
 * same letters; any other is part of the number (`DHS-PHO-0012`, S-2040).
 */
function endsOf(part: string): readonly string[] {
  const letters = /^\p{L}+/u.exec(part)?.[0].toUpperCase();
  if (letters === undefined) return [part];
  for (const hyphen of part.matchAll(/(?<=[0-9]\p{L}?)[-–]/gu)) {
    const second = part.slice(hyphen.index + 1);
    if (/^\p{L}+/u.exec(second)?.[0].toUpperCase() === letters && /[0-9]/.test(second)) {
      return [part.slice(0, hyphen.index), second];
    }
  }
  return [part];
}

/**
 * The numbers in one stored value: one, a list, or a range, whose two ends
 * are read (`DS1C74N2051 - DS1C74N2079`, `DS20C75N2347-DS20C75N2350`). A
 * letter after the digits (`N2574B`) is left out.
 */
export function numbersIn(value: string): readonly Used[] {
  const out: Used[] = [];
  for (const part of value.split(/[\s,;/&()]+/u).flatMap(endsOf)) {
    if (part === "" || part.length > MAX_LENGTH) continue;
    const m = /^(.*?)([0-9]+)\p{L}?$/su.exec(part);
    const start = m?.[1];
    const digits = m?.[2];
    if (start === undefined || digits === undefined || digits.length > MAX_DIGITS) continue;
    out.push({ start, digits });
  }
  return out;
}

/** The series a start belongs to: the start itself, or what follows its last digit when it is built up. */
function seriesOf(start: string): { readonly key: string; readonly builtUp: boolean } {
  const upper = start.toUpperCase();
  const mark = /[0-9]([^0-9]*)$/.exec(upper)?.[1];
  return mark === undefined
    ? { key: `plain ${upper}`, builtUp: false }
    : { key: `built ${mark}`, builtUp: true };
}

/** One more than the highest of `used`, padded as most of them are; undefined when they hold none. */
function after(used: readonly Used[]): string | undefined {
  const lengths = new Map<number, number>();
  for (const { digits } of used) lengths.set(digits.length, (lengths.get(digits.length) ?? 0) + 1);
  const width = [...lengths].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0];
  if (width === undefined) return undefined;
  let highest = 0;
  // A longer one is mistyped, unless the shorter ones are used up (9999, then 10000).
  for (let length = width; ; length += 1) {
    for (const { digits } of used) {
      if (digits.length <= length) highest = Math.max(highest, Number(digits));
    }
    if (highest < 10 ** length - 1) break;
  }
  return String(highest + 1).padStart(width, "0");
}

/** Whether a built-up series' last part runs on across its starts, rather than beginning again under each. */
function runsOn(used: readonly Used[]): boolean {
  const pairs = new Set(used.map((u) => `${u.start.toUpperCase()} ${String(Number(u.digits))}`));
  const numbers = new Set(used.map((u) => Number(u.digits)));
  return numbers.size >= pairs.size * 0.8;
}

/**
 * The number after the ones in `values`. `start` is what the person typed;
 * without one, the series most of the values are in is used.
 */
export function nextNumberAfter(values: readonly string[], start = ""): NextNumber {
  const groups = new Map<string, Used[]>();
  let total = 0;
  for (const value of values) {
    for (const used of numbersIn(value)) {
      const { key } = seriesOf(used.start);
      const list = groups.get(key);
      if (list === undefined) groups.set(key, [used]);
      else list.push(used);
      total += 1;
    }
  }
  const typed = start.trim();
  if (typed !== "") {
    // A whole number already, or words: nothing to add.
    if (/[0-9]$/.test(typed) || /\s/.test(typed) || typed.length > MAX_LENGTH) return {};
    const { key, builtUp } = seriesOf(typed);
    const used = groups.get(key) ?? [];
    if (used.length === 0) return {};
    const own = builtUp ? used.filter((u) => u.start.toUpperCase() === typed.toUpperCase()) : used;
    const number =
      builtUp && !runsOn(used)
        ? own.length > 0
          ? after(own)
          : "1".padStart(after(used)?.length ?? 1, "0")
        : after(used);
    return number === undefined ? {} : { value: `${typed}${number}` };
  }
  const most = [...groups.values()].sort((a, b) => b.length - a.length)[0];
  const latest = most?.reduce((a, b) => (Number(b.digits) > Number(a.digits) ? b : a));
  // Fewer than half in one series: a guess would be wrong too often.
  if (most === undefined || latest === undefined || most.length * 2 < total) return {};
  if (seriesOf(latest.start).builtUp) return { example: latest.start };
  const number = after(most);
  return number === undefined ? {} : { value: `${latest.start}${number}` };
}
