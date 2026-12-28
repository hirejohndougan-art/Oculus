/**
 * A site's news posts and events as data (T-088j1, D-176). Pure: the
 * service stores them per site, each a draft or published, and the public
 * pages draw the published ones (T-088j2), escaping every value as text.
 *
 * A **news post** is `{ title, slug, date, paragraphs }`:
 * - `title`: plain text, 1 to 200 characters;
 * - `slug`: its address under the site's `/news/`, 1 to 80 lower-case
 *   letters, digits and single hyphens (`opening-hours-2027`), unique on
 *   the site (the database keeps it so);
 * - `date`: the day it is dated, `YYYY-MM-DD`, a real date from 1800 on;
 * - `paragraphs`: 1 to 50 paragraphs of plain text, each at most 5,000
 *   characters (never markup).
 *
 * An **event** is `{ title, startsAt, endsAt, place?, paragraphs }`:
 * - `title`: plain text, 1 to 200 characters;
 * - `startsAt` and `endsAt`: UTC instants as the notice's (T-088b,
 *   `noticeInstant`), the end after the start, at most a year apart;
 * - `place`: where, plain text, at most 200 characters;
 * - `paragraphs`: 0 to 50 paragraphs, as a post's.
 *
 * Plain text everywhere follows the menus' rule: NFC, trimmed, no control
 * or format characters. Unknown keys are refused, so where an imported
 * event came from (T-088j3) can only be set by the service, never sent.
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import { isRecordId } from "./record-id-pattern.js";
import { IssueList, readPlainData } from "./plain-data.js";
import { noticeInstant } from "./site-page-parts.js";
import { checkPlainText, onlyKeys } from "./site-menus.js";

export const MAX_NEWS_TITLE = 200;
export const MAX_NEWS_SLUG = 80;
export const MAX_NEWS_PARAGRAPHS = 50;
export const MAX_NEWS_PARAGRAPH = 5000;
export const MAX_EVENT_PLACE = 200;
/** The longest an event may run: a year. */
export const MAX_EVENT_SPAN_MS = 366 * 24 * 60 * 60 * 1000;

export interface NewsPost {
  readonly title: string;
  readonly slug: string;
  /** `YYYY-MM-DD`. */
  readonly date: string;
  readonly paragraphs: readonly string[];
  /** One of the site's own pictures, shown with it (S-2850). */
  readonly mediaId?: string;
}

export interface SiteEvent {
  readonly title: string;
  /** A UTC instant as `toISOString` writes it. */
  readonly startsAt: string;
  /** After `startsAt`: not running at this instant. */
  readonly endsAt: string;
  readonly place?: string;
  readonly paragraphs: readonly string[];
}

const LIMITS = {
  maxDepth: 3,
  maxValues: MAX_NEWS_PARAGRAPHS + 20,
  maxStringLength: MAX_NEWS_PARAGRAPH,
  maxKeyLength: 20,
  maxTotalChars: MAX_NEWS_PARAGRAPHS * MAX_NEWS_PARAGRAPH + 2000,
};

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A news post's address under `/news/`: lower-case letters, digits and single hyphens. */
export function isNewsSlug(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_NEWS_SLUG && SLUG.test(value);
}

/** A real calendar day written `YYYY-MM-DD`, from 1800 to 9999. */
export function isNewsDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = DAY.exec(value);
  if (m === null) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1800) return false;
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

function read(input: unknown, what: string): Record<string, unknown> | Issue[] {
  const readIssues = new IssueList(20);
  const data = readPlainData(input, [], LIMITS, readIssues);
  if (data === undefined) return [...readIssues.items];
  if (!isPlainObject(data)) return [issue([], "not_an_object", `${what} is an object.`)];
  return data;
}

function paragraphsOf(value: unknown, min: number, issues: Issue[]): readonly string[] | undefined {
  const list = value ?? [];
  if (!Array.isArray(list) || list.length < min || list.length > MAX_NEWS_PARAGRAPHS) {
    issues.push(
      issue(
        ["paragraphs"],
        "invalid_paragraphs",
        `Write ${String(min)} to ${String(MAX_NEWS_PARAGRAPHS)} paragraphs.`,
      ),
    );
    return undefined;
  }
  const out: string[] = [];
  list.forEach((p: unknown, i) => {
    const text = checkPlainText(p, MAX_NEWS_PARAGRAPH, ["paragraphs", i], issues, "A paragraph");
    if (text !== undefined) out.push(text);
  });
  return out.length === list.length ? Object.freeze(out) : undefined;
}

/** Checks a news post (untrusted) and returns a frozen copy, or every problem. Never throws. */
export function validateNewsPost(input: unknown): Validated<NewsPost> {
  try {
    const data = read(input, "A news post");
    if (Array.isArray(data)) return { ok: false, issues: data };
    const issues: Issue[] = [];
    onlyKeys(data, ["title", "slug", "date", "paragraphs", "mediaId"], [], issues);
    const title = checkPlainText(data.title, MAX_NEWS_TITLE, ["title"], issues, "A title");
    const slug = typeof data.slug === "string" ? data.slug.trim().toLowerCase() : data.slug;
    if (!isNewsSlug(slug)) {
      issues.push(
        issue(
          ["slug"],
          "invalid_slug",
          `An address is 1 to ${String(MAX_NEWS_SLUG)} lower-case letters, digits and single hyphens, such as opening-hours.`,
        ),
      );
    }
    if (!isNewsDate(data.date)) {
      issues.push(issue(["date"], "invalid_date", "A date is written 2026-11-30."));
    }
    const paragraphs = paragraphsOf(data.paragraphs, 1, issues);
    const { mediaId } = data;
    if (mediaId !== undefined && !isRecordId(mediaId)) {
      issues.push(issue(["mediaId"], "invalid_media", "Choose one of the site's own pictures."));
    }
    if (
      issues.length > 0 ||
      title === undefined ||
      !isNewsSlug(slug) ||
      !isNewsDate(data.date) ||
      paragraphs === undefined
    ) {
      return { ok: false, issues };
    }
    return {
      ok: true,
      value: Object.freeze({
        title,
        slug,
        date: data.date,
        paragraphs,
        ...(isRecordId(mediaId) ? { mediaId } : {}),
      }),
    };
  } catch {
    return { ok: false, issues: [issue([], "unreadable", "This news post can't be read.")] };
  }
}

/** Checks an event (untrusted) and returns a frozen copy, or every problem. Never throws. */
export function validateSiteEvent(input: unknown): Validated<SiteEvent> {
  try {
    const data = read(input, "An event");
    if (Array.isArray(data)) return { ok: false, issues: data };
    const issues: Issue[] = [];
    onlyKeys(data, ["title", "startsAt", "endsAt", "place", "paragraphs"], [], issues);
    const title = checkPlainText(data.title, MAX_NEWS_TITLE, ["title"], issues, "A title");
    const startsAt = noticeInstant(data.startsAt);
    const endsAt = noticeInstant(data.endsAt);
    for (const [key, found] of [
      ["startsAt", startsAt],
      ["endsAt", endsAt],
    ] as const) {
      if (found === undefined) {
        issues.push(
          issue(
            [key],
            "invalid_event_time",
            "An event's start and end are dates and times, such as 2026-12-24T14:00:00.000Z.",
          ),
        );
      }
    }
    if (startsAt !== undefined && endsAt !== undefined) {
      const span = Date.parse(endsAt) - Date.parse(startsAt);
      if (span <= 0)
        issues.push(issue(["endsAt"], "ends_before_start", "An event ends after it starts."));
      else if (span > MAX_EVENT_SPAN_MS) {
        issues.push(issue(["endsAt"], "too_long", "An event runs for at most a year."));
      }
    }
    const place =
      data.place === undefined
        ? undefined
        : checkPlainText(data.place, MAX_EVENT_PLACE, ["place"], issues, "A place");
    const paragraphs = paragraphsOf(data.paragraphs, 0, issues);
    if (
      issues.length > 0 ||
      title === undefined ||
      startsAt === undefined ||
      endsAt === undefined ||
      paragraphs === undefined
    ) {
      return { ok: false, issues };
    }
    return {
      ok: true,
      value: Object.freeze({
        title,
        startsAt,
        endsAt,
        ...(place === undefined ? {} : { place }),
        paragraphs,
      }),
    };
  } catch {
    return { ok: false, issues: [issue([], "unreadable", "This event can't be read.")] };
  }
}
