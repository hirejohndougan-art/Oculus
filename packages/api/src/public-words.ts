/**
 * Dates and types as visitors read them on the public pages (S-187).
 * Public output keeps EDTF dates and DCMI type URIs as they are (D-012):
 * harvesters and JSON-LD need them exact. Pages show them in words:
 * "July 14, 1949", "about 1909", "1880 to 1889", "1880s", "Physical object".
 * Anything these don't recognize is shown as it is.
 */

import { AsyncLocalStorage, AsyncResource } from "node:async_hooks";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const DCMI_TYPE = "http://purl.org/dc/dcmitype/";

/** A DCMI type's name in words ("Physical object"), or the value itself. */
export function typeWords(value: string): string {
  if (!value.startsWith(DCMI_TYPE)) return value;
  const name = value.slice(DCMI_TYPE.length);
  if (!/^[A-Z][A-Za-z]*$/.test(name)) return value;
  const words = name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** One EDTF date (no interval or set), in words, or undefined. */
function oneDate(text: string): string | undefined {
  const m = /^(-?\d{4}|\d{2}X{2}|\d{3}X)(?:-(\d{2})(?:-(\d{2}))?)?([?~%]?)$/.exec(text);
  if (m === null) return undefined;
  const [, yearText = "", monthText, dayText, mark = ""] = m;
  let words: string;
  if (/^\d{3}X$/.test(yearText)) {
    if (monthText !== undefined) return undefined;
    words = `${yearText.slice(0, 3)}0s`;
  } else if (/^\d{2}XX$/.test(yearText)) {
    if (monthText !== undefined) return undefined;
    words = `${yearText.slice(0, 2)}00s`;
  } else {
    const year = yearText.startsWith("-")
      ? `${String(Number(yearText.slice(1)))} BCE`
      : String(Number(yearText));
    if (monthText === undefined) words = year;
    else {
      const month = Number(monthText);
      // EDTF's seasons (21–24) and the like: shown as they are.
      if (month < 1 || month > 12) return undefined;
      const name = MONTHS[month - 1] ?? "";
      words =
        dayText === undefined ? `${name} ${year}` : `${name} ${String(Number(dayText))}, ${year}`;
    }
  }
  if (mark === "~") return `about ${words}`;
  if (mark === "?") return `${words} (uncertain)`;
  if (mark === "%") return `about ${words} (uncertain)`;
  return words;
}

/** An EDTF date, interval or set in words, or the value itself. */
export function dateWords(value: string): string {
  const text = value.trim();
  const single = oneDate(text);
  if (single !== undefined) return single;
  // An interval: "1880/1889", "../1919", "1909/..".
  const slash = text.split("/");
  if (slash.length === 2) {
    const [from = "", to = ""] = slash;
    const a = from === ".." || from === "" ? undefined : oneDate(from);
    const b = to === ".." || to === "" ? undefined : oneDate(to);
    if (a !== undefined && b !== undefined) return `${a} to ${b}`;
    if (a === undefined && (from === ".." || from === "") && b !== undefined) {
      return `${b} or earlier`;
    }
    if (b === undefined && (to === ".." || to === "") && a !== undefined) return `${a} or later`;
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
        const one = oneDate(part.trim());
        if (one === undefined) return value;
        parts.push(one);
      } else if (range.length === 2) {
        const [x = "", y = ""] = range;
        const a = x.trim() === "" ? undefined : oneDate(x.trim());
        const b = y.trim() === "" ? undefined : oneDate(y.trim());
        if (a !== undefined && b !== undefined) parts.push(`${a} to ${b}`);
        else if (a === undefined && x.trim() === "" && b !== undefined)
          parts.push(`${b} or earlier`);
        else if (b === undefined && y.trim() === "" && a !== undefined) parts.push(`${a} or later`);
        else return value;
      } else return value;
    }
    if (parts.length === 0) return value;
    const joiner = open === "{" ? "and" : "or";
    return parts.length === 1
      ? (parts[0] ?? value)
      : `${parts.slice(0, -1).join(", ")} ${joiner} ${parts.at(-1) ?? ""}`;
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
  words ??= { i18n: await import("@oculus/core/i18n"), catalogs: new Map() };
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
  const catalog = words.catalogs.get(tag.split("-")[0] ?? "en") ?? words.i18n.EN;
  return words.i18n.translate(key, tag, catalog, words.i18n.EN, values);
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
  /** `lang` from the address's query, when it has exactly one. */
  readonly lang?: string;
  /** The language cookie's value, read through cookies.ts. */
  readonly cookie?: string;
  readonly acceptLanguage?: string;
  /**
   * The language the page was shown in, when its site offers more than one
   * (S-448): set as the look is made, sent back as `Content-Language`.
   */
  shown?: string;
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
