/**
 * Dates and types as visitors read them on the public pages (S-187).
 * Public output keeps EDTF dates and DCMI type URIs as they are (D-012):
 * harvesters and JSON-LD need them exact. Pages show them in words:
 * "July 14, 1949", "about 1909", "1880 to 1889", "1880s", "Physical object".
 * Anything these don't recognize is shown as it is.
 */

import { AsyncLocalStorage, AsyncResource } from "node:async_hooks";

const DCMI_TYPE = "http://purl.org/dc/dcmitype/";

/** The DCMI types there are words for, by their name in the catalog. */
const TYPES: ReadonlySet<string> = new Set([
  "collection",
  "dataset",
  "event",
  "image",
  "interactive_resource",
  "moving_image",
  "physical_object",
  "service",
  "software",
  "sound",
  "still_image",
  "text",
]);

/** A DCMI type's name in words ("Physical object"), in the page's language, or the value itself. */
export function typeWords(value: string, language?: string): string {
  if (!value.startsWith(DCMI_TYPE)) return value;
  const name = value.slice(DCMI_TYPE.length);
  if (!/^[A-Z][A-Za-z]*$/.test(name)) return value;
  const key = name.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();
  if (TYPES.has(key)) return pt(language, `public.type.${key}`);
  const words = key.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A month's name (1 to 12) as it is written inside a date. */
export function monthName(month: number, language?: string): string {
  const day = new Date(Date.UTC(2000, month - 1, 1));
  const options = { month: "long", timeZone: "UTC" } as const;
  try {
    return new Intl.DateTimeFormat(language ?? "en", options).format(day);
  } catch {
    return new Intl.DateTimeFormat("en", options).format(day);
  }
}

/** EDTF's seasons in order: 21 to 24, then 25 to 28 (northern) and 29 to 32 (southern). */
const SEASONS = ["spring", "summer", "autumn", "winter"] as const;

/** One EDTF date (no interval or set), in words, or undefined. */
function oneDate(text: string, language?: string): string | undefined {
  const m = /^(-?\d{4}|\d{2}X{2}|\d{3}X)(?:-(\d{2}|XX)(?:-(\d{2}|XX))?)?([?~%]?)$/.exec(text);
  if (m === null) return undefined;
  const [, yearText = "", monthAsked, dayAsked, mark = ""] = m;
  // A day known only by its month, or month and day by the year: what is known (S-1580).
  if (monthAsked === "XX" && dayAsked !== undefined && dayAsked !== "XX") return undefined;
  const monthText = monthAsked === "XX" ? undefined : monthAsked;
  const dayText = dayAsked === "XX" ? undefined : dayAsked;
  let words: string;
  if (/^\d{3}X$/.test(yearText)) {
    if (monthText !== undefined) return undefined;
    words = pt(language, "public.date.decade", { year: `${yearText.slice(0, 3)}0` });
  } else if (/^\d{2}XX$/.test(yearText)) {
    if (monthText !== undefined) return undefined;
    words = pt(language, "public.date.century", { year: `${yearText.slice(0, 2)}00` });
  } else {
    // EDTF counts a year 0, which is 1 BCE; -0043 is 44 BCE (S-1580).
    const counted = Number(yearText);
    const year =
      counted <= 0
        ? pt(language, "public.date.bce", { year: String(1 - counted) })
        : String(counted);
    if (monthText === undefined) words = year;
    else {
      const month = Number(monthText);
      const season = month >= 21 && month <= 32 ? SEASONS[(month - 21) % 4] : undefined;
      if (season !== undefined && dayText === undefined) {
        // "summer 1920", as staff type it (S-1580); quarters and the like as they are.
        words = pt(language, `public.date.${season}`, { year });
      } else {
        if (month < 1 || month > 12) return undefined;
        const name = monthName(month, language);
        words =
          dayText === undefined
            ? pt(language, "public.date.month", { month: name, year })
            : pt(language, "public.date.day", { month: name, day: String(Number(dayText)), year });
      }
    }
  }
  if (mark === "~") return pt(language, "public.date.about", { date: words });
  if (mark === "?") return pt(language, "public.date.uncertain", { date: words });
  if (mark === "%") return pt(language, "public.date.about_uncertain", { date: words });
  return words;
}

/** An EDTF date, interval or set in words, in the page's language, or the value itself. */
export function dateWords(value: string, language?: string): string {
  const one = (part: string) => oneDate(part, language);
  const between = (from: string, to: string) => pt(language, "public.date.between", { from, to });
  const earlier = (date: string) => pt(language, "public.date.or_earlier", { date });
  const later = (date: string) => pt(language, "public.date.or_later", { date });
  const text = value.trim();
  const single = one(text);
  if (single !== undefined) return single;
  // An interval: "1880/1889", "../1919", "1909/..".
  const slash = text.split("/");
  if (slash.length === 2) {
    const [from = "", to = ""] = slash;
    const a = from === ".." || from === "" ? undefined : one(from);
    const b = to === ".." || to === "" ? undefined : one(to);
    if (a !== undefined && b !== undefined) return between(a, b);
    if (a === undefined && (from === ".." || from === "") && b !== undefined) return earlier(b);
    if (b === undefined && (to === ".." || to === "") && a !== undefined) return later(a);
    return value;
  }
  // A set: "{1898,1938..1988,1998}" (all of these) or "[1667,1668]" (one of these).
  const set = /^([{[])(.*)([}\]])$/.exec(text);
  if (set !== null) {
    const [, open = "", inside = "", close = ""] = set;
    if ((open === "{") !== (close === "}")) return value;
    const parts: string[] = [];
    for (const part of inside.split(",")) {
      const range = part.split("..");
      if (range.length === 1) {
        const date = one(part.trim());
        if (date === undefined) return value;
        parts.push(date);
      } else if (range.length === 2) {
        const [x = "", y = ""] = range;
        const a = x.trim() === "" ? undefined : one(x.trim());
        const b = y.trim() === "" ? undefined : one(y.trim());
        if (a !== undefined && b !== undefined) parts.push(between(a, b));
        else if (a === undefined && x.trim() === "" && b !== undefined) parts.push(earlier(b));
        else if (b === undefined && y.trim() === "" && a !== undefined) parts.push(later(a));
        else return value;
      } else return value;
    }
    if (parts.length === 0) return value;
    return parts.length === 1
      ? (parts[0] ?? value)
      : pt(language, open === "{" ? "public.date.all_of" : "public.date.one_of", {
          list: parts.slice(0, -1).join(", "),
          last: parts.at(-1) ?? "",
        });
  }
  return value;
}

type PublicWords = typeof import("@oculus/core/i18n");
type MessageCatalog = import("@oculus/core/i18n").MessageCatalog;
type MessageValues = import("@oculus/core/i18n").MessageValues;

/** What `loadPublicWords` loaded: the message functions, English, and the catalogs by language. */
let words:
  | {
      readonly i18n: PublicWords;
      readonly english: MessageCatalog;
      readonly catalogs: Map<string, MessageCatalog>;
    }
  | undefined;

/**
 * Loads the message catalogs the public pages use (T-139a3). With import(),
 * where the first public page is made, so what one-request mode loads at
 * start-up doesn't grow; later calls find them loaded. Spanish and other
 * languages are loaded here too, as pages ask for them.
 */
export async function loadPublicWords(language?: string): Promise<void> {
  if (words === undefined) {
    const i18n = await import("@oculus/core/i18n");
    words ??= { i18n, english: { ...i18n.EN_BASE, ...i18n.EN_READING }, catalogs: new Map() };
  }
  const tag = (language ?? "en").toLowerCase().split("-")[0] ?? "en";
  if (tag !== "en" && !words.catalogs.has(tag)) {
    const catalog = await words.i18n.loadCatalog(tag);
    if (catalog !== undefined) words.catalogs.set(tag, catalog);
  }
}

/**
 * A public page's words (T-139a3): the message `key` in the page's
 * language, else English, else the key. Plain text, never markup: `html`
 * escapes it where it is put in a page. Needs `loadPublicWords` first;
 * until then the key shows, so a missed load is seen at once.
 */
export function pt(language: string | undefined, key: string, values?: MessageValues): string {
  if (words === undefined) return key;
  const tag = (language ?? "en").toLowerCase();
  const catalog = words.catalogs.get(tag.split("-")[0] ?? "en") ?? words.english;
  return words.i18n.translate(key, tag, catalog, words.english, values);
}

/** `ltr` or `rtl` for a page in a language (T-139a3); `ltr` until the words are loaded. */
export function pageDirection(language: string | undefined): "ltr" | "rtl" {
  return words?.i18n.directionOf(language ?? "en") === "rtl" ? "rtl" : "ltr";
}

/**
 * What a public page's request says about the visitor's language (T-139a4b,
 * D-611): a `?lang=` in its address, the choice the switcher kept in the
 * language cookie, the browser's `Accept-Language`, and the address itself
 * (for the switcher's way back). Raw text: `visitorLanguageOf` checks it.
 */
export interface VisitorLanguageRequest {
  /** The address asked for, path and query, as the request gave it. */
  readonly url: string;
  /** Under an exhibit's touch screen (T-207q), the address as it was asked for; `url` is what answers it. */
  readonly touch?: string;
  /** `lang` from the address's query, when it has exactly one. */
  readonly lang?: string;
  /** The language cookie's value, read through cookies.ts. */
  readonly cookie?: string;
  readonly acceptLanguage?: string;
  /** When it came, by the process's steady clock (`performance.now()`). */
  readonly at?: number;
  /**
   * The language the page was shown in, when its site offers more than one
   * (S-448): set as the look is made, sent back as `Content-Language`.
   */
  shown?: string;
  /** Refused a read for want of a free one (S-1593): its page may lack a part, so it isn't saved. */
  busy?: true;
  /** The theme someone who may change the design tries on here (S-2830): this request's pages are drawn with it. */
  trying?: { readonly key: string; readonly name: string; readonly theme: unknown };
}

/**
 * The request being answered (T-139a4b): entered by the server for every
 * request to a public host before its hooks and routes run, so the pages'
 * look (made in many places, some far from the request) follows the
 * visitor's language without each caller passing it. Outside a request:
 * nothing, so the site's default.
 */
const visitorRequests = new AsyncLocalStorage<VisitorLanguageRequest>();

/**
 * Runs `next` (Fastify's `done`) inside `request`'s scope and gives back a
 * handle that re-enters it (`reenter`), for the steps Fastify runs after
 * reading a body, where the scope would otherwise be lost.
 */
export function enterVisitorRequest(
  request: VisitorLanguageRequest,
  next: () => void,
): AsyncResource {
  return visitorRequests.run(request, () => {
    const scope = new AsyncResource("oculus-visitor-language");
    scope.runInAsyncScope(next);
    return scope;
  });
}

/** The request being answered, if any. */
export function visitorRequest(): VisitorLanguageRequest | undefined {
  return visitorRequests.getStore();
}

/**
 * The language a public page shows (T-139a4b, D-611): of the site's
 * languages with a reviewed catalog (and drafts too when `drafts`, a test
 * install's reviewer), the one the address's
 * `?lang=` names, else the one the switcher kept, else the browser's best,
 * else the site's default. English until the words are loaded (core's
 * `visitorLanguage` comes with them, so start-up loads nothing more).
 */
export function visitorLanguageOf(
  stored: { readonly offered: readonly string[]; readonly default: string } | null | undefined,
  drafts = false,
): { readonly language: string; readonly offered: readonly string[] } {
  if (words === undefined) return { language: "en", offered: ["en"] };
  const site = words.i18n.visitorLanguages(
    stored ?? undefined,
    drafts ? words.i18n.siteLanguageChoices() : undefined,
  );
  const request = visitorRequest();
  const language = words.i18n.visitorLanguage({
    chosen: request?.lang ?? request?.cookie,
    acceptLanguage: request?.acceptLanguage,
    offered: site.offered,
    siteDefault: site.default,
    available: site.offered,
  });
  if (request !== undefined && site.offered.length > 1) request.shown = language;
  return { language, offered: site.offered };
}

/**
 * For a page that may be saved (S-1422): the languages the site offers, the
 * one a browser that asks for none of them gets, and the one this page was
 * drawn in. Undefined on a site with one language.
 */
export function languagesOfPage(
  stored: Parameters<typeof visitorLanguageOf>[0],
  drafts = false,
):
  | { readonly offered: readonly string[]; readonly fallback: string; readonly shown: string }
  | undefined {
  const shown = visitorRequest()?.shown;
  if (shown === undefined || words === undefined) return undefined;
  const site = words.i18n.visitorLanguages(
    stored ?? undefined,
    drafts ? words.i18n.siteLanguageChoices() : undefined,
  );
  const fallback = words.i18n.visitorLanguage({
    offered: site.offered,
    siteDefault: site.default,
    available: site.offered,
  });
  return { offered: site.offered, fallback, shown };
}
