/**
 * Formatted text without HTML (T-131o, D-247): bold, italic, links and
 * bulleted or numbered lists, stored as structured data and drawn by the
 * public host as elements it writes itself, every word escaped as text.
 * Nothing here is ever markup: a run's text is plain text (the menus' rule:
 * NFC, no control or format characters), a link is one of the menus' links
 * (home, a record, a search, one of the site's pages, an http(s) address).
 *
 * `content` is 1 to `MAX_RICH_BLOCKS` blocks:
 * - `{ type: "paragraph", runs }`;
 * - `{ type: "list", ordered, items }`: 1 to `MAX_LIST_ITEMS` items, each a
 *   list of runs;
 * and a run is `{ text, bold?, italic?, link? }` (1 to `MAX_RUN_TEXT`
 * characters; at most `MAX_RUNS` runs in a paragraph or item). Runs keep
 * their spaces as typed (a run may begin or end with one), but a paragraph
 * or item must have something to read.
 */
import { isPlainObject, issue, type Issue } from "./issues.js";
import { linkedPieces } from "./rich-text-links.js";
import { checkMenuLink, type MenuLink } from "./site-menus.js";

export const MAX_RICH_BLOCKS = 50;
export const MAX_LIST_ITEMS = 50;
export const MAX_RUNS = 100;
export const MAX_RUN_TEXT = 5000;
/** All the text of one rich text block, added together. */
export const MAX_RICH_TEXT_TOTAL = 20_000;

export interface RichRun {
  readonly text: string;
  readonly bold?: true;
  readonly italic?: true;
  readonly link?: MenuLink;
}

export type RichBlock =
  | { readonly type: "paragraph"; readonly runs: readonly RichRun[] }
  | {
      readonly type: "list";
      readonly ordered: boolean;
      readonly items: readonly (readonly RichRun[])[];
    };

/**
 * Control and format characters, and the line and paragraph separators (as
 * the menus refuse), but for the two joiners emoji and several scripts are
 * written with, which every other text may hold (S-1896).
 */
const UNSAFE = /(?![\u200c\u200d])[\p{Cc}\p{Cf}\u2028\u2029]/u;
const READABLE = /[\p{L}\p{N}]/u;

function onlyKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  path: (string | number)[],
  issues: Issue[],
): boolean {
  let ok = true;
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      issues.push(issue([...path, key], "unknown_key", `"${key}" isn't part of formatted text.`));
      ok = false;
    }
  }
  return ok;
}

function checkRun(value: unknown, path: (string | number)[], issues: Issue[]): RichRun | undefined {
  if (!isPlainObject(value)) {
    issues.push(
      issue(path, "not_an_object", "A piece of text is { text, bold?, italic?, link? }."),
    );
    return undefined;
  }
  if (!onlyKeys(value, ["text", "bold", "italic", "link"], path, issues)) return undefined;
  const raw = value.text;
  if (typeof raw !== "string" || raw === "") {
    issues.push(issue([...path, "text"], "empty", "A piece of text can't be empty."));
    return undefined;
  }
  const text = raw.normalize("NFC");
  if (Array.from(text).length > MAX_RUN_TEXT) {
    issues.push(
      issue(
        [...path, "text"],
        "too_long",
        `A piece of text is at most ${String(MAX_RUN_TEXT)} characters.`,
      ),
    );
    return undefined;
  }
  if (UNSAFE.test(text)) {
    issues.push(
      issue([...path, "text"], "invalid_text", "Text can't hold control or invisible characters."),
    );
    return undefined;
  }
  for (const flag of ["bold", "italic"] as const) {
    if (value[flag] !== undefined && value[flag] !== true) {
      issues.push(issue([...path, flag], "invalid_value", `"${flag}" is true, or left out.`));
      return undefined;
    }
  }
  let link: MenuLink | undefined;
  if (value.link !== undefined) {
    link = checkMenuLink(value.link, [...path, "link"], issues);
    if (link === undefined) return undefined;
  }
  return Object.freeze({
    text,
    ...(value.bold === true ? { bold: true as const } : {}),
    ...(value.italic === true ? { italic: true as const } : {}),
    ...(link === undefined ? {} : { link }),
  });
}

function checkRuns(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): readonly RichRun[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_RUNS) {
    issues.push(
      issue(
        path,
        "invalid_runs",
        `A paragraph or item holds 1 to ${String(MAX_RUNS)} pieces of text.`,
      ),
    );
    return undefined;
  }
  const runs: RichRun[] = [];
  value.forEach((r: unknown, i) => {
    const run = checkRun(r, [...path, i], issues);
    if (run !== undefined) runs.push(run);
  });
  if (runs.length !== value.length) return undefined;
  if (
    runs
      .map((r) => r.text)
      .join("")
      .trim() === ""
  ) {
    issues.push(issue(path, "empty", "A paragraph or item can't be only spaces."));
    return undefined;
  }
  // By the whole link: part of one may be only a space or a full stop, as after words in bold.
  let from = 0;
  let unnamed = false;
  for (const piece of linkedPieces(runs)) {
    if (piece.link !== undefined && !READABLE.test(piece.runs.map((r) => r.text).join(""))) {
      issues.push(
        issue(
          [...path, from, "text"],
          "link_unnamed",
          "A link's words need a letter or a digit to read.",
        ),
      );
      unnamed = true;
    }
    from += piece.runs.length;
  }
  return unnamed ? undefined : Object.freeze(runs);
}

/** Checks formatted text (already read as plain data) and returns a frozen copy, or adds every problem. */
export function checkRichText(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): readonly RichBlock[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_RICH_BLOCKS) {
    issues.push(
      issue(
        path,
        "invalid_content",
        `Formatted text is 1 to ${String(MAX_RICH_BLOCKS)} paragraphs and lists.`,
      ),
    );
    return undefined;
  }
  const before = issues.length;
  const blocks: RichBlock[] = [];
  value.forEach((b: unknown, i) => {
    const at = [...path, i];
    if (!isPlainObject(b)) {
      issues.push(issue(at, "not_an_object", "A paragraph or list is { type, … }."));
      return;
    }
    if (b.type === "paragraph") {
      if (!onlyKeys(b, ["type", "runs"], at, issues)) return;
      const runs = checkRuns(b.runs, [...at, "runs"], issues);
      if (runs !== undefined) blocks.push(Object.freeze({ type: "paragraph", runs }));
      return;
    }
    if (b.type === "list") {
      if (!onlyKeys(b, ["type", "ordered", "items"], at, issues)) return;
      if (typeof b.ordered !== "boolean") {
        issues.push(
          issue([...at, "ordered"], "invalid_value", "A list is ordered (true) or not (false)."),
        );
        return;
      }
      const list = b.items;
      if (!Array.isArray(list) || list.length === 0 || list.length > MAX_LIST_ITEMS) {
        issues.push(
          issue(
            [...at, "items"],
            "invalid_items",
            `A list holds 1 to ${String(MAX_LIST_ITEMS)} items.`,
          ),
        );
        return;
      }
      const items: (readonly RichRun[])[] = [];
      list.forEach((item: unknown, j) => {
        const runs = checkRuns(item, [...at, "items", j], issues);
        if (runs !== undefined) items.push(runs);
      });
      if (items.length === list.length) {
        blocks.push(
          Object.freeze({ type: "list", ordered: b.ordered, items: Object.freeze(items) }),
        );
      }
      return;
    }
    issues.push(
      issue([...at, "type"], "unknown_type", "Formatted text holds paragraphs and lists."),
    );
  });
  if (issues.length > before || blocks.length !== value.length) return undefined;
  const total = richTextRuns(blocks).reduce((sum, r) => sum + r.text.length, 0);
  if (total > MAX_RICH_TEXT_TOTAL) {
    issues.push(
      issue(
        path,
        "too_long",
        `Formatted text is at most ${String(MAX_RICH_TEXT_TOTAL)} characters in all.`,
      ),
    );
    return undefined;
  }
  return Object.freeze(blocks);
}

/** Every run, in reading order. */
export function richTextRuns(content: readonly RichBlock[]): readonly RichRun[] {
  return content.flatMap((b) => (b.type === "paragraph" ? b.runs : b.items.flat()));
}

/** The links, in reading order, each with its words. */
export function richTextLinks(
  content: readonly RichBlock[],
): readonly { readonly text: string; readonly link: MenuLink }[] {
  return content
    .flatMap((b) => (b.type === "paragraph" ? [b.runs] : b.items))
    .flatMap((runs) => linkedPieces(runs))
    .flatMap(({ link, runs }) =>
      link === undefined ? [] : [{ text: runs.map((r) => r.text).join(""), link }],
    );
}

/** The words alone, paragraphs and items on lines of their own (for search and descriptions). */
export function richTextPlain(content: readonly RichBlock[]): string {
  return content
    .flatMap((b) =>
      b.type === "paragraph"
        ? [b.runs.map((r) => r.text).join("")]
        : b.items.map((runs) => runs.map((r) => r.text).join("")),
    )
    .join("\n");
}
