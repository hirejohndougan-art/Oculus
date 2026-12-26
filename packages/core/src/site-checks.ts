/**
 * The checks of a site's pages, header and footer, and the page builders'
 * documents they are made of (S-551, D-761): `@oculus/core/site-checks`,
 * loaded only when a design is read or saved by staff, or when the public
 * site meets a stored one with no mark that it passed today's checks. Never
 * part of start-up: `scripts/check-budgets.mjs` fails a build that loads it.
 */
export * from "./site-pages.js";
export * from "./site-header-footer.js";
export * from "./site-exhibit-parts.js";
export * from "./exhibit-card.js";
export * from "./site-exhibits.js";
export { leftOutParts, partPictures } from "./page-parts.js";
export * from "./builder-layout.js";
export * from "./builder-styles.js";
export * from "./builder-blocks.js";
export * from "./builder-block-check.js";
export * from "./rich-text.js";

import { canonicalJson, type SitePartKind } from "./site-check-marks.js";
import type { Validated } from "./issues.js";
import { validateSiteHeaderFooter } from "./site-header-footer.js";
import { validateExhibitWords, validateGlobalBlock, validateSitePage } from "./site-pages.js";

/** The full check of one part, as the public pages need it. */
export function checkSitePart(kind: SitePartKind, value: unknown): Validated<unknown> {
  switch (kind) {
    case "page":
      return validateSitePage(value);
    case "global":
      return validateGlobalBlock(value);
    case "exhibit":
      return validateExhibitWords(value);
    case "header_footer":
      return validateSiteHeaderFooter(value);
  }
}

/**
 * The parts of a stored document that may carry a mark: those the full check
 * accepts and gives back exactly as they are stored. One it would change in
 * any way (an older form it still reads) gets none, so what is drawn from a
 * marked part is always what the check would have given.
 */
export function markableParts(
  part: "pages" | "header_footer",
  document: unknown,
): readonly { readonly kind: SitePartKind; readonly value: unknown }[] {
  const listOf = (key: string): readonly unknown[] => {
    const list: unknown =
      typeof document === "object" && document !== null && Object.hasOwn(document, key)
        ? (document as Record<string, unknown>)[key]
        : undefined;
    return Array.isArray(list) ? list : [];
  };
  const all: { kind: SitePartKind; value: unknown }[] =
    part === "header_footer"
      ? [{ kind: "header_footer", value: document }]
      : [
          ...listOf("pages").map((value) => ({ kind: "page" as const, value })),
          ...listOf("globals").map((value) => ({ kind: "global" as const, value })),
          ...listOf("exhibits").map((value) => ({ kind: "exhibit" as const, value })),
        ];
  return all.filter(({ kind, value }) => markable(kind, value));
}

/** Whether one part may carry a mark. */
export function markable(kind: SitePartKind, value: unknown): boolean {
  const checked = checkSitePart(kind, value);
  return checked.ok && canonicalJson(checked.value) === canonicalJson(value);
}
