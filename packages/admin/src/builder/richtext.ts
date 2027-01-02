/**
 * Formatted text (core's rich-text.ts, T-131o) as words to type, for the
 * builder's "Formatted text" widget (T-131m, D-512). Never HTML: a few
 * marks, read into core's structured runs and checked whole by the server
 * when the page is saved.
 *
 * - A blank line starts a new paragraph or list.
 * - Lines that all begin with "- " are a bulleted list; "1. ", "2. " … a
 *   numbered one.
 * - `**bold**`, `*italic*`, `***both***`.
 * - `[words](where)`: where is `/` (the home page), `/address` (one of the
 *   site's pages), `https://…`, `record:<ID>` or `search:<words>`.
 * - A backslash keeps the next mark as it is: `\*`, `\[`, `\]`, `\\`.
 */
import "./words";
import { STANDARD_PAGES, isAlwaysThere } from "@oculus/core/standard-page-list";
import { t } from "../i18n";
import type { SitePage } from "../sitedesign/types";

export type RichLink =
  | { readonly type: "home" }
  | { readonly type: "record"; readonly recordId: string }
  | { readonly type: "search"; readonly query: string }
  | { readonly type: "page"; readonly pageId: string }
  | { readonly type: "url"; readonly url: string };

/** A link of an element (S-3720): also to a page Oculus makes on every site, such as Browse. */
export type ElementLink = RichLink | { readonly type: "standard"; readonly page: string };

export interface RichRun {
  readonly text: string;
  readonly bold?: true;
  readonly italic?: true;
  readonly link?: RichLink;
}

export type RichBlock =
  | { readonly type: "paragraph"; readonly runs: readonly RichRun[] }
  | {
      readonly type: "list";
      readonly ordered: boolean;
      readonly items: readonly (readonly RichRun[])[];
    };

/** What a link needs of a page. */
export type LinkedPage = Pick<SitePage, "id" | "address">;

type Read<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

const BULLET = /^- /;
const NUMBER = /^\d{1,3}\. /;

/** Where a link written as text goes, or undefined when it can't be read. */
export function readTarget(target: string, pages: readonly LinkedPage[]): RichLink | undefined {
  const where = target.trim();
  if (where === "/") return { type: "home" };
  if (/^https?:\/\/\S+$/i.test(where)) return { type: "url", url: where };
  if (where.startsWith("record:")) return { type: "record", recordId: where.slice(7).trim() };
  if (where.startsWith("search:")) return { type: "search", query: where.slice(7).trim() };
  if (where.startsWith("page:")) return { type: "page", pageId: where.slice(5).trim() };
  if (where.startsWith("/")) {
    const page = pages.find((p) => p.address === where);
    return page === undefined ? undefined : { type: "page", pageId: page.id };
  }
  return undefined;
}

/** The same for an element's link, which may go to `/browse` and the other pages every site has. */
export function readElementTarget(
  target: string,
  pages: readonly LinkedPage[],
): ElementLink | undefined {
  const where = target.trim();
  const known = STANDARD_PAGES.find((p) => p.address === where && isAlwaysThere(p.key));
  return known === undefined ? readTarget(target, pages) : { type: "standard", page: known.key };
}

/** A link as typed text. */
export function writeTarget(link: ElementLink, pages: readonly LinkedPage[]): string {
  switch (link.type) {
    case "home":
      return "/";
    case "url":
      return link.url;
    case "standard":
      return STANDARD_PAGES.find((p) => p.key === link.page)?.address ?? "/";
    case "record":
      return `record:${link.recordId}`;
    case "search":
      return `search:${link.query}`;
    case "page": {
      const page = pages.find((p) => p.id === link.pageId);
      return page === undefined ? `page:${link.pageId}` : page.address;
    }
  }
}

function escapeText(text: string): string {
  return text.replace(/([\\*[\]])/g, "\\$1");
}

function writeRuns(runs: readonly RichRun[], pages: readonly LinkedPage[]): string {
  return runs
    .map((run) => {
      const mark =
        run.bold === true && run.italic === true
          ? "***"
          : run.bold === true
            ? "**"
            : run.italic === true
              ? "*"
              : "";
      const words = `${mark}${escapeText(run.text)}${mark}`;
      return run.link === undefined ? words : `[${words}](${writeTarget(run.link, pages)})`;
    })
    .join("");
}

/** Formatted text as words to type. */
export function richToText(blocks: readonly RichBlock[], pages: readonly LinkedPage[]): string {
  return blocks
    .map((block) =>
      block.type === "paragraph"
        ? writeRuns(block.runs, pages)
        : block.items
            .map(
              (item, i) =>
                `${block.ordered ? `${String(i + 1)}. ` : "- "}${writeRuns(item, pages)}`,
            )
            .join("\n"),
    )
    .join("\n\n");
}

/** One paragraph's or list item's words, read into runs. */
export function readRuns(text: string, pages: readonly LinkedPage[]): Read<readonly RichRun[]> {
  const runs: RichRun[] = [];
  let bold = false;
  let italic = false;
  let link: { start: number; runs: number } | undefined;
  let words = "";
  const flush = () => {
    if (words === "") return;
    runs.push({
      text: words,
      ...(bold ? { bold: true as const } : {}),
      ...(italic ? { italic: true as const } : {}),
    });
    words = "";
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charAt(i);
    if (c === "\\" && i + 1 < text.length) {
      words += text.charAt(i + 1);
      i += 1;
    } else if (c === "*") {
      flush();
      if (text.startsWith("***", i)) {
        bold = !bold;
        italic = !italic;
        i += 2;
      } else if (text.startsWith("**", i)) {
        bold = !bold;
        i += 1;
      } else {
        italic = !italic;
      }
    } else if (c === "[") {
      if (link !== undefined) return { ok: false, message: t("builder.richtext.nested_link") };
      flush();
      link = { start: i, runs: runs.length };
    } else if (c === "]" && link !== undefined) {
      flush();
      if (text.charAt(i + 1) !== "(")
        return { ok: false, message: t("builder.richtext.link_where") };
      const close = text.indexOf(")", i + 2);
      if (close < 0) return { ok: false, message: t("builder.richtext.link_where") };
      const target = text.slice(i + 2, close);
      const to = readTarget(target, pages);
      if (to === undefined) {
        return { ok: false, message: t("builder.richtext.link_unknown", { target }) };
      }
      if (runs.length === link.runs)
        return { ok: false, message: t("builder.richtext.link_words") };
      for (let r = link.runs; r < runs.length; r += 1) {
        const run = runs[r];
        if (run !== undefined) runs[r] = { ...run, link: to };
      }
      link = undefined;
      i = close;
    } else {
      words += c;
    }
  }
  flush();
  if (link !== undefined) return { ok: false, message: t("builder.richtext.link_where") };
  if (bold || italic) return { ok: false, message: t("builder.richtext.unclosed") };
  return { ok: true, value: runs };
}

/** Typed words read into formatted text, or the first thing that can't be read. */
export function textToRich(text: string, pages: readonly LinkedPage[]): Read<readonly RichBlock[]> {
  const blocks: RichBlock[] = [];
  const parts = text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((p) =>
      p
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== ""),
    )
    .filter((lines) => lines.length > 0);
  for (const lines of parts) {
    const bulleted = lines.every((l) => l.startsWith("- "));
    const numbered = !bulleted && lines.every((l) => NUMBER.test(l));
    if (bulleted || numbered) {
      const items: (readonly RichRun[])[] = [];
      for (const line of lines) {
        const read = readRuns(line.replace(bulleted ? BULLET : NUMBER, ""), pages);
        if (!read.ok) return read;
        items.push(read.value);
      }
      blocks.push({ type: "list", ordered: numbered, items });
    } else {
      const read = readRuns(lines.join(" "), pages);
      if (!read.ok) return read;
      blocks.push({ type: "paragraph", runs: read.value });
    }
  }
  if (blocks.length === 0) return { ok: false, message: t("builder.richtext.empty") };
  return { ok: true, value: blocks };
}
