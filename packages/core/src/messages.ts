/**
 * Message catalogs for other languages (roadmap T-139a, D-387): the words
 * Oculus shows, kept by key in one catalog per language, written in a small
 * part of ICU MessageFormat and formatted with the platform's own `Intl`
 * (plurals, numbers and dates per language). No outside service and no
 * dependency (D-004, D-002): the part of ICU used here is small enough to
 * keep in core, the same in the browser and on the server.
 *
 * What a message may hold:
 * - `{name}`: a value, as text;
 * - `{count, number}`: a number in the language's own digits and grouping;
 * - `{when, date}` (or `date, short|medium|long|full`): a date, likewise;
 * - `{count, plural, =0 {none} one {# item} other {# items}}`: the
 *   language's plural categories (`Intl.PluralRules`), exact `=N` matches
 *   first, `#` the number;
 * - `{kind, select, person {…} other {…}}`: a choice by a word;
 * - `''` for a single apostrophe and `'{'` … `'}'` for literal braces, as
 *   ICU quotes them.
 *
 * Formatting never throws: a message that can't be read is shown as its
 * key, and a missing value as an empty string, so a translation mistake
 * shows up as an odd word on a screen, never as a broken page. The result
 * is plain text: screens escape it as they escape every other text.
 */

/** A value a message may name. */
export type MessageValue = string | number | Date | undefined;
export type MessageValues = Readonly<Record<string, MessageValue>>;

type Part =
  | { readonly t: "text"; readonly s: string }
  | { readonly t: "hash" }
  | { readonly t: "arg"; readonly name: string }
  | { readonly t: "number"; readonly name: string }
  | { readonly t: "date"; readonly name: string; readonly style: DateStyle }
  | {
      readonly t: "plural" | "select";
      readonly name: string;
      readonly cases: ReadonlyMap<string, readonly Part[]>;
    };

type DateStyle = "short" | "medium" | "long" | "full";
const DATE_STYLES: ReadonlySet<string> = new Set(["short", "medium", "long", "full"]);

class Unreadable extends Error {}

/** Parses a message into parts; throws `Unreadable`. */
function parse(source: string): readonly Part[] {
  let i = 0;

  function name(): string {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*/.exec(source.slice(i));
    if (m === null) throw new Unreadable();
    i += m[0].length;
    return m[1] ?? "";
  }

  function word(): string {
    const m = /^\s*(=?[A-Za-z0-9_]+)\s*/.exec(source.slice(i));
    if (m === null) throw new Unreadable();
    i += m[0].length;
    return m[1] ?? "";
  }

  function parts(inPlural: boolean, depth: number): Part[] {
    if (depth > 8) throw new Unreadable();
    const out: Part[] = [];
    let text = "";
    const flush = () => {
      if (text !== "") out.push({ t: "text", s: text });
      text = "";
    };
    while (i < source.length) {
      const c = source[i] ?? "";
      if (c === "'") {
        // '' is an apostrophe; '{…}' quotes braces (and # in a plural).
        if (source[i + 1] === "'") {
          text += "'";
          i += 2;
          continue;
        }
        const next = source[i + 1];
        if (next === "{" || next === "}" || (inPlural && next === "#")) {
          // The quoted span runs to the next single apostrophe; `''` inside it
          // is an apostrophe, as in `'{it''s}'` (S-397).
          let j = i + 1;
          let quoted = "";
          for (;;) {
            const end = source.indexOf("'", j);
            if (end < 0) throw new Unreadable();
            quoted += source.slice(j, end);
            if (source[end + 1] === "'") {
              quoted += "'";
              j = end + 2;
              continue;
            }
            i = end + 1;
            break;
          }
          text += quoted;
          continue;
        }
        text += c;
        i++;
        continue;
      }
      if (c === "}") break;
      if (c === "#" && inPlural) {
        flush();
        out.push({ t: "hash" });
        i++;
        continue;
      }
      if (c !== "{") {
        text += c;
        i++;
        continue;
      }
      flush();
      i++;
      const arg = name();
      if (source[i] === "}") {
        i++;
        out.push({ t: "arg", name: arg });
        continue;
      }
      if (source[i] !== ",") throw new Unreadable();
      i++;
      const type = word();
      if (type === "number" && source[i] === "}") {
        i++;
        out.push({ t: "number", name: arg });
        continue;
      }
      if (type === "date") {
        let style: DateStyle = "medium";
        if (source[i] === ",") {
          i++;
          const s = word();
          if (!DATE_STYLES.has(s)) throw new Unreadable();
          style = s as DateStyle;
        }
        if (source[i] !== "}") throw new Unreadable();
        i++;
        out.push({ t: "date", name: arg, style });
        continue;
      }
      if ((type === "plural" || type === "select") && source[i] === ",") {
        i++;
        const cases = new Map<string, Part[]>();
        for (;;) {
          while (/\s/.test(source[i] ?? "")) i++;
          if (source[i] === "}") {
            i++;
            break;
          }
          const key = word();
          if (source[i] !== "{" || cases.has(key)) throw new Unreadable();
          i++;
          cases.set(key, parts(type === "plural", depth + 1));
          if (source[i] !== "}") throw new Unreadable();
          i++;
        }
        if (!cases.has("other")) throw new Unreadable();
        out.push({ t: type, name: arg, cases });
        continue;
      }
      throw new Unreadable();
    }
    flush();
    return out;
  }

  const result = parts(false, 0);
  if (i !== source.length) throw new Unreadable();
  return result;
}

const parsed = new Map<string, readonly Part[] | null>();

function parsedOf(source: string): readonly Part[] | null {
  let p = parsed.get(source);
  if (p === undefined) {
    try {
      p = parse(source);
    } catch {
      p = null;
    }
    // A small cache: catalogs are a few thousand messages at most.
    if (parsed.size > 5_000) parsed.clear();
    parsed.set(source, p);
  }
  return p;
}

/** Whether `source` is a message this module can format. */
export function isReadableMessage(source: string): boolean {
  return parsedOf(source) !== null;
}

/** The arguments a message names, for checking a translation against English. */
export function messageArguments(source: string): ReadonlySet<string> {
  const names = new Set<string>();
  const walk = (parts: readonly Part[]) => {
    for (const p of parts) {
      if (p.t === "text" || p.t === "hash") continue;
      names.add(p.name);
      if (p.t === "plural" || p.t === "select") for (const c of p.cases.values()) walk(c);
    }
  };
  walk(parsedOf(source) ?? []);
  return names;
}

function numberOf(value: MessageValue): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^-?\d{1,15}(\.\d{1,15})?$/.test(value)) return Number(value);
  return undefined;
}

/** A value by its own name only: never one inherited (`constructor`, `toString`). */
function valueOf(values: MessageValues, name: string): MessageValue {
  return Object.hasOwn(values, name) ? values[name] : undefined;
}

/** A date-only value (`2026-12-08`) is that day wherever the reader is. */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * `Intl` formatters kept by language and style (S-397): making one costs
 * far more than using it, and a public page formats many values a request.
 */
const NUMBER_FORMATS = new Map<string, Intl.NumberFormat>();
const PLURAL_RULES = new Map<string, Intl.PluralRules>();
const DATE_FORMATS = new Map<string, Intl.DateTimeFormat>();
const CACHE_LIMIT = 200;

function cached<T>(cache: Map<string, T>, key: string, make: () => T): T {
  const found = cache.get(key);
  if (found !== undefined) return found;
  // Languages come from a short list, but a bad one must not grow this forever.
  if (cache.size >= CACHE_LIMIT) cache.clear();
  const made = make();
  cache.set(key, made);
  return made;
}

function numberText(language: string, n: number): string {
  return cached(NUMBER_FORMATS, language, () => new Intl.NumberFormat(language)).format(n);
}

function dateText(language: string, value: MessageValue, style: DateStyle): string {
  const dateOnly = typeof value === "string" && DATE_ONLY.test(value);
  const d =
    value instanceof Date
      ? value
      : typeof value === "string"
        ? new Date(dateOnly ? `${value}T00:00:00Z` : value)
        : undefined;
  if (d === undefined || Number.isNaN(d.getTime())) return "";
  return cached(
    DATE_FORMATS,
    `${language}|${style}|${dateOnly ? "utc" : ""}`,
    () =>
      new Intl.DateTimeFormat(language, {
        dateStyle: style,
        ...(dateOnly ? { timeZone: "UTC" } : {}),
      }),
  ).format(d);
}

function render(
  parts: readonly Part[],
  language: string,
  values: MessageValues,
  hash: number | undefined,
): string {
  let out = "";
  for (const p of parts) {
    switch (p.t) {
      case "text":
        out += p.s;
        break;
      case "hash":
        out += hash === undefined ? "#" : numberText(language, hash);
        break;
      case "arg": {
        const v = valueOf(values, p.name);
        out +=
          v === undefined ? "" : v instanceof Date ? dateText(language, v, "medium") : String(v);
        break;
      }
      case "number": {
        const n = numberOf(valueOf(values, p.name));
        out += n === undefined ? "" : numberText(language, n);
        break;
      }
      case "date":
        out += dateText(language, valueOf(values, p.name), p.style);
        break;
      case "plural": {
        const n = numberOf(valueOf(values, p.name));
        const exact = n === undefined ? undefined : p.cases.get(`=${String(n)}`);
        const category =
          n === undefined
            ? "other"
            : cached(PLURAL_RULES, language, () => new Intl.PluralRules(language)).select(n);
        const chosen = exact ?? p.cases.get(category) ?? p.cases.get("other") ?? [];
        out += render(chosen, language, values, n);
        break;
      }
      case "select": {
        const v = valueOf(values, p.name);
        const chosen =
          (typeof v === "string" ? p.cases.get(v) : undefined) ?? p.cases.get("other") ?? [];
        out += render(chosen, language, values, hash);
        break;
      }
    }
  }
  return out;
}

/**
 * Formats `source` for `language` (a BCP 47 tag) with `values`. A message
 * that can't be read gives `fallback` (the key, usually). Never throws.
 */
export function formatMessage(
  source: string,
  language: string,
  values: MessageValues = {},
  fallback = source,
): string {
  const parts = parsedOf(source);
  if (parts === null) return fallback;
  let tag: string;
  try {
    // An unknown or malformed tag falls back to English formats.
    tag = Intl.getCanonicalLocales(language)[0] ?? "en";
  } catch {
    tag = "en";
  }
  try {
    return render(parts, tag, values, undefined);
  } catch {
    return fallback;
  }
}

/** A catalog: message keys and their text in one language. */
export type MessageCatalog = Readonly<Record<string, string>>;

/**
 * The text of `key` in `catalog`, else in `english` (every key is in
 * English first), else the key itself; formatted for `language`.
 */
export function translate(
  key: string,
  language: string,
  catalog: MessageCatalog,
  english: MessageCatalog,
  values: MessageValues = {},
): string {
  const own = Object.hasOwn(catalog, key) ? catalog[key] : undefined;
  if (own !== undefined && isReadableMessage(own)) return formatMessage(own, language, values, key);
  const base = Object.hasOwn(english, key) ? english[key] : undefined;
  return base === undefined ? key : formatMessage(base, "en", values, key);
}

/**
 * The problems of a translated catalog against English: keys English
 * doesn't have, messages that can't be read, and arguments that differ (a
 * translation that names `{count}` where English names `{total}` would show
 * nothing). Used by the catalog tests and, later, the translation review.
 */
export function catalogProblems(
  english: MessageCatalog,
  catalog: MessageCatalog,
): readonly string[] {
  const problems: string[] = [];
  for (const [key, text] of Object.entries(catalog)) {
    const base = Object.hasOwn(english, key) ? english[key] : undefined;
    if (base === undefined) {
      problems.push(`${key}: not in the English catalog`);
      continue;
    }
    if (!isReadableMessage(text)) {
      problems.push(`${key}: can't be read`);
      continue;
    }
    const want = [...messageArguments(base)].sort().join(",");
    const got = [...messageArguments(text)].sort().join(",");
    if (want !== got) problems.push(`${key}: names {${got}} where English names {${want}}`);
  }
  return problems;
}
