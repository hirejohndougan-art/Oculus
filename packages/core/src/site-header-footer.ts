/**
 * A site's one header and one footer as data (T-084f1, D-161): each a short
 * list of blocks drawn on every public page, the header's under the site's
 * name and logo, the footer's with its menu. Pure: the service stores them
 * (a draft, then live, D-149) and the public pages draw them (T-084f2),
 * escaping every value as text.
 *
 * `{ header: { blocks }, footer: { blocks } }`, each at most 10 blocks of the
 * pages' `heading`, `text` and `links` kinds (site-pages.ts: plain text, links
 * as the menus'). No images: the site's logo is the header's picture
 * (T-079c). Nothing else is accepted: unknown keys and block types are
 * refused.
 *
 * **The notice** (T-088b, D-168): at most one dated notice, `notice: { text,
 * startsAt, endsAt }`, shown above the header on every public page while
 * it runs (`startsAt` ≤ now < `endsAt`). The text is plain (1 to
 * `MAX_NOTICE_TEXT` characters, no control or format characters, drawn as
 * text); the times are UTC instants written `YYYY-MM-DDTHH:MM[:SS[.sss]]Z`,
 * real dates from 2000 to 9999, stored as `toISOString` writes them, the
 * end after the start. `notice: null` or none: no notice. It is drafted and
 * published with the header and footer (D-149's `header_footer` part).
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import { IssueList, readPlainData } from "./plain-data.js";
import { checkPlainText, onlyKeys } from "./site-menus.js";
import { checkBlock, PAGE_BLOCK_TYPES, type PageBlock } from "./site-pages.js";

export const MAX_HEADER_FOOTER_BLOCKS = 10;
export const HEADER_FOOTER_PARTS = Object.freeze(["header", "footer"] as const);
export type HeaderFooterPart = (typeof HEADER_FOOTER_PARTS)[number];

/** The kinds a header or footer holds (T-085a: never the collection blocks). */
export const HEADER_FOOTER_BLOCK_TYPES: ReadonlySet<string> = new Set(["heading", "text", "links"]);

/** The blocks a header or footer may hold. */
export type HeaderFooterBlock = Extract<PageBlock, { readonly type: "heading" | "text" | "links" }>;

/** The longest a notice's text may be. */
export const MAX_NOTICE_TEXT = 300;

/** A dated notice above the header (T-088b, D-168). */
export interface SiteNotice {
  readonly text: string;
  /** When it starts showing: a UTC instant as `toISOString` writes it. */
  readonly startsAt: string;
  /** When it stops showing (not shown at this instant), after `startsAt`. */
  readonly endsAt: string;
}

export type SiteHeaderFooter = Readonly<
  Record<HeaderFooterPart, { readonly blocks: readonly HeaderFooterBlock[] }>
> & {
  /** The notice above the header, if any (T-088b). */
  readonly notice?: SiteNotice;
  /** The item page's tab labels, if the site renamed them (S-213, D-305). */
  readonly itemTabs?: ItemTabLabels;
};

/**
 * The item page's two tab labels as a site renames them (S-213, D-305):
 * plain text of 1 to `MAX_ITEM_TAB_LABEL` characters, drawn escaped. In
 * `about`, `{type}` stands for the item's type in words ("photograph"); a
 * label left out keeps the default ("About this {type}", "Technical
 * details").
 */
export interface ItemTabLabels {
  readonly about?: string;
  readonly details?: string;
}

/** The longest tab label (S-213). */
export const MAX_ITEM_TAB_LABEL = 60;

function checkItemTabs(value: unknown, issues: Issue[]): ItemTabLabels | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isPlainObject(value)) {
    issues.push(issue(["itemTabs"], "not_an_object", "The tab labels are { about, details }."));
    return undefined;
  }
  onlyKeys(value, ["about", "details"], ["itemTabs"], issues);
  const out: { about?: string; details?: string } = {};
  for (const key of ["about", "details"] as const) {
    if (value[key] === undefined) continue;
    const text = checkPlainText(
      value[key],
      MAX_ITEM_TAB_LABEL,
      ["itemTabs", key],
      issues,
      "A tab label",
    );
    if (text !== undefined) out[key] = text;
  }
  return out.about === undefined && out.details === undefined ? undefined : Object.freeze(out);
}

const INSTANT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?Z$/;

/**
 * A UTC instant as `toISOString` writes it, or undefined: only the written
 * form (no offsets, no other formats Date.parse takes), a real date and time
 * (2026-02-30 and 24:00 refused), years 2000 to 9999.
 */
export function noticeInstant(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const m = INSTANT.exec(value);
  if (m === null) return undefined;
  const [, y, mo, d, h, mi, sec = "00", ms = "0"] = m;
  const year = Number(y);
  if (year < 2000) return undefined;
  const time = Date.UTC(
    year,
    Number(mo) - 1,
    Number(d),
    Number(h),
    Number(mi),
    Number(sec),
    Number(ms.padEnd(3, "0")),
  );
  const date = new Date(time);
  if (
    Number.isNaN(time) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== Number(mo) - 1 ||
    date.getUTCDate() !== Number(d) ||
    date.getUTCHours() !== Number(h) ||
    date.getUTCMinutes() !== Number(mi) ||
    date.getUTCSeconds() !== Number(sec)
  ) {
    return undefined;
  }
  return date.toISOString();
}

/** Whether a checked notice shows at `now` (milliseconds since 1970): start ≤ now < end. */
export function noticeRunning(notice: SiteNotice | undefined, now: number): boolean {
  if (notice === undefined) return false;
  return Date.parse(notice.startsAt) <= now && now < Date.parse(notice.endsAt);
}

function checkNotice(value: unknown, issues: Issue[]): SiteNotice | undefined {
  if (value === null || value === undefined) return undefined;
  if (!isPlainObject(value)) {
    issues.push(issue(["notice"], "not_an_object", "A notice is { text, startsAt, endsAt }."));
    return undefined;
  }
  onlyKeys(value, ["text", "startsAt", "endsAt"], ["notice"], issues);
  const text = checkPlainText(value.text, MAX_NOTICE_TEXT, ["notice", "text"], issues, "A notice");
  const startsAt = noticeInstant(value.startsAt);
  const endsAt = noticeInstant(value.endsAt);
  for (const [key, found] of [
    ["startsAt", startsAt],
    ["endsAt", endsAt],
  ] as const) {
    if (found === undefined) {
      issues.push(
        issue(
          ["notice", key],
          "invalid_notice_time",
          "A notice's start and end are dates and times, such as 2026-12-24T14:00:00.000Z.",
        ),
      );
    }
  }
  if (
    startsAt !== undefined &&
    endsAt !== undefined &&
    Date.parse(endsAt) <= Date.parse(startsAt)
  ) {
    issues.push(issue(["notice", "endsAt"], "ends_before_start", "A notice ends after it starts."));
    return undefined;
  }
  if (text === undefined || startsAt === undefined || endsAt === undefined) return undefined;
  return Object.freeze({ text, startsAt, endsAt });
}

/** A site with an empty header and footer. */
export const EMPTY_HEADER_FOOTER: SiteHeaderFooter = Object.freeze({
  header: Object.freeze({ blocks: Object.freeze([]) }),
  footer: Object.freeze({ blocks: Object.freeze([]) }),
});

const LIMITS = {
  maxDepth: 8,
  maxValues: 5_000,
  maxStringLength: 5000,
  maxKeyLength: 20,
  maxTotalChars: 200_000,
};

/** Checks a site's header and footer (untrusted) and returns a frozen copy, or every problem. Never throws. */
export function validateSiteHeaderFooter(input: unknown): Validated<SiteHeaderFooter> {
  try {
    const readIssues = new IssueList(20);
    const data = readPlainData(input, [], LIMITS, readIssues);
    if (data === undefined) return { ok: false, issues: readIssues.items };
    if (!isPlainObject(data)) {
      return {
        ok: false,
        issues: [issue([], "not_an_object", "A site's header and footer are { header, footer }.")],
      };
    }
    const issues: Issue[] = [];
    onlyKeys(data, [...HEADER_FOOTER_PARTS, "notice", "itemTabs"], [], issues);
    const notice = checkNotice(data.notice, issues);
    const itemTabs = checkItemTabs(data.itemTabs, issues);
    const out: Record<HeaderFooterPart, HeaderFooterBlock[]> = { header: [], footer: [] };
    for (const part of HEADER_FOOTER_PARTS) {
      const value = data[part];
      if (value === undefined) continue;
      if (!isPlainObject(value)) {
        issues.push(issue([part], "not_an_object", `The ${part} is { blocks }.`));
        continue;
      }
      onlyKeys(value, ["blocks"], [part], issues);
      const list = value.blocks ?? [];
      if (!Array.isArray(list) || list.length > MAX_HEADER_FOOTER_BLOCKS) {
        issues.push(
          issue(
            [part, "blocks"],
            "invalid_blocks",
            `The ${part} holds a list of at most ${String(MAX_HEADER_FOOTER_BLOCKS)} blocks.`,
          ),
        );
        continue;
      }
      list.forEach((b: unknown, i) => {
        const path = [part, "blocks", i];
        if (
          isPlainObject(b) &&
          typeof b.type === "string" &&
          (PAGE_BLOCK_TYPES as readonly string[]).includes(b.type) &&
          !HEADER_FOOTER_BLOCK_TYPES.has(b.type)
        ) {
          issues.push(
            issue(
              [...path, "type"],
              "not_here",
              b.type === "form"
                ? "A header or footer holds headings, text and links; a form goes on a page."
                : "A header or footer holds headings, text and links; the logo is its picture, and collection blocks go on pages.",
            ),
          );
          return;
        }
        const block = checkBlock(b, path, issues);
        if (
          block !== undefined &&
          (block.type === "heading" || block.type === "text" || block.type === "links")
        ) {
          out[part].push(block);
        }
      });
    }
    if (issues.length > 0) return { ok: false, issues };
    return {
      ok: true,
      value: Object.freeze({
        header: Object.freeze({ blocks: Object.freeze(out.header) }),
        footer: Object.freeze({ blocks: Object.freeze(out.footer) }),
        ...(notice === undefined ? {} : { notice }),
        ...(itemTabs === undefined ? {} : { itemTabs }),
      }),
    };
  } catch {
    return {
      ok: false,
      issues: [issue([], "unreadable", "This header and footer could not be read as plain data.")],
    };
  }
}

/** Every link in the header and footer, with where it is (for the service's checks). */
export function headerFooterLinks(
  value: SiteHeaderFooter,
): readonly { readonly path: readonly (string | number)[]; readonly link: HeaderFooterLink }[] {
  const out: { path: (string | number)[]; link: HeaderFooterLink }[] = [];
  for (const part of HEADER_FOOTER_PARTS) {
    value[part].blocks.forEach((block, b) => {
      if (block.type !== "links") return;
      block.items.forEach((item, i) => {
        out.push({ path: [part, "blocks", b, "items", i, "link"], link: item.link });
      });
    });
  }
  return out;
}

type HeaderFooterLink = Extract<HeaderFooterBlock, { type: "links" }>["items"][number]["link"];
