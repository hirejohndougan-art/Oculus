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
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import { IssueList, readPlainData } from "./plain-data.js";
import { onlyKeys } from "./site-menus.js";
import { PAGE_BLOCK_TYPES, checkBlock, type PageBlock } from "./site-pages.js";

export const MAX_HEADER_FOOTER_BLOCKS = 10;
export const HEADER_FOOTER_PARTS = Object.freeze(["header", "footer"] as const);
export type HeaderFooterPart = (typeof HEADER_FOOTER_PARTS)[number];

/** The blocks a header or footer may hold. */
/** The kinds a header or footer holds (T-085a: never the collection blocks). */
export const HEADER_FOOTER_BLOCK_TYPES: ReadonlySet<string> = new Set(["heading", "text", "links"]);

export type HeaderFooterBlock = Extract<PageBlock, { readonly type: "heading" | "text" | "links" }>;

export type SiteHeaderFooter = Readonly<
  Record<HeaderFooterPart, { readonly blocks: readonly HeaderFooterBlock[] }>
>;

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
    onlyKeys(data, HEADER_FOOTER_PARTS, [], issues);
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
              "A header or footer holds headings, text and links; the logo is its picture, and collection blocks go on pages.",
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
