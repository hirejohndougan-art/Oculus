/**
 * Where a picture from outside the catalog came from (S-2760; John,
 * 2026-12-27: "it needs to ask you for citation and sources and
 * everything"): what the site keeps with each of its own pictures, how that
 * is said under it and in a page's sources, and whether it may be shown.
 * Pure, and safe in a browser.
 */
import { issue, isPlainObject, textProblem, type Issue, type Validated } from "./issues.js";

/** The answers to "May we show it?"; a picture whose answer is `unsure` is on no live page. */
export const PICTURE_PERMISSIONS = Object.freeze([
  "out_of_copyright",
  "permission",
  "credit",
  "unsure",
] as const);
export type PicturePermission = (typeof PICTURE_PERMISSIONS)[number];

export interface PictureCitation {
  /** What it is called; its caption when it is put on a page. */
  readonly title?: string;
  readonly creator?: string;
  /** As written: "About 1910". */
  readonly date?: string;
  readonly holder?: string;
  /** Its page on the site of whoever holds it. */
  readonly url?: string;
  /** The words they ask to be credited with. */
  readonly credit?: string;
  /** Left out: nobody was asked (a picture added before this), so it shows as it always did. */
  readonly permission?: PicturePermission;
}

export const CITATION_LIMITS = Object.freeze({
  title: 250,
  creator: 250,
  date: 100,
  holder: 250,
  url: 1000,
  credit: 500,
});
type Words = keyof typeof CITATION_LIMITS;
const WORDS = Object.keys(CITATION_LIMITS) as readonly Words[];

/** Whether an address is a web page's, whole, with no name or password in it. */
export function isCitationUrl(value: string): boolean {
  if (!/^https?:\/\/[^\s"<>\\^`{|}]+$/i.test(value)) return false;
  try {
    const url = new URL(value);
    return url.username === "" && url.password === "" && url.hostname !== "";
  } catch {
    return false;
  }
}

/** A citation as typed, trimmed, with what is empty left out; every fault by its field. */
export function checkPictureCitation(value: unknown): Validated<PictureCitation> {
  if (!isPlainObject(value))
    return { ok: false, issues: [issue([], "not_an_object", "A citation is its fields.")] };
  const issues: Issue[] = [];
  const out: Record<string, string> = {};
  for (const [key, given] of Object.entries(value)) {
    if (given === undefined || given === null || given === "") continue;
    if (key === "permission") {
      if (!(PICTURE_PERMISSIONS as readonly unknown[]).includes(given))
        issues.push(issue([key], "invalid_value", "Choose one of the answers."));
      else out[key] = given as string;
      continue;
    }
    if (!(WORDS as readonly string[]).includes(key)) {
      issues.push(issue([key], "unknown_key", `A citation has no "${key}".`));
      continue;
    }
    const words = typeof given === "string" ? given.trim() : undefined;
    const most = CITATION_LIMITS[key as Words];
    if (
      words === undefined ||
      Array.from(words).length > most ||
      textProblem(words) !== undefined ||
      // eslint-disable-next-line no-control-regex -- one line, as the database keeps it
      /[\u0001-\u001f\u007f-\u009f]/.test(words)
    ) {
      issues.push(
        issue([key], "invalid_text", `Words on one line, at most ${String(most)} characters.`),
      );
    } else if (key === "url" && words !== "" && !isCitationUrl(words)) {
      issues.push(
        issue([key], "invalid_url", "Give the page's whole web address, starting with https://."),
      );
    } else if (words !== "") out[key] = words;
  }
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value: Object.freeze(out) };
}

/** A citation with one of its parts left out. */
export const withoutPart = (
  citation: PictureCitation,
  part: keyof PictureCitation,
): PictureCitation => Object.fromEntries(Object.entries(citation).filter(([key]) => key !== part));

/** Its parts one after another, each ending as a sentence does. */
const sentences = (parts: readonly string[]): string =>
  parts.map((part) => (/[.!?]$/.test(part) ? part : `${part}.`)).join(" ");

export interface CitedSource {
  /** Under the picture. */
  readonly line: string;
  /** In the page's sources. */
  readonly entry: string;
  /** Who made it and when, beside it in the photo viewer. */
  readonly by?: string;
  readonly href?: string;
}

/**
 * What a citation says: the credit line they ask for, else who holds it (or
 * the site its page is on) after `source`'s word for it. Undefined when
 * nothing says where the picture is from.
 */
export function citedSource(
  citation: PictureCitation,
  source: (from: string) => string,
): CitedSource | undefined {
  const { title, creator, date, holder, url, credit } = citation;
  const from =
    holder ?? (url === undefined ? undefined : new URL(url).hostname.replace(/^www\./, ""));
  const by = [creator, date].filter((part) => part !== undefined).join(", ");
  if (from === undefined && credit === undefined && by === "") return undefined;
  const line = credit ?? source(from ?? by);
  const about = [creator, title, date].filter((part) => part !== undefined).join(", ");
  return Object.freeze({
    line,
    entry: sentences(
      [about, from, credit === from ? undefined : credit].filter(
        (part): part is string => part !== undefined && part !== "",
      ),
    ),
    ...(by === "" ? {} : { by }),
    ...(url === undefined ? {} : { href: url }),
  });
}
