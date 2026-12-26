/** Whole pages documents, headers and footers moved to Blueprint's format (T-199d). */
import { layoutFromBlocks } from "../builder-layout.js";
import {
  HEADER_FOOTER_PARTS,
  checkHeaderFooterBlueprint,
  type HeaderFooterPart,
  type SiteHeaderFooter,
} from "../site-header-footer.js";
import { headerSettings } from "../site-page-parts.js";
import { tooManyPictures, validateBlueprint, type SitePages } from "../site-pages.js";
import { convertLayout, type ConvertTheme } from "./convert.js";

/**
 * The move to Blueprint's format (T-199d, D-634): every page, simple or
 * built, as a page of Blueprint's editor that looks the same (its popup,
 * address and ID kept). A page that wouldn't pass the page check afterwards
 * is left as it is and named in `kept`, so nothing is lost; run again, pages
 * already moved are left alone.
 */
export function blueprintSitePages(
  pages: SitePages,
  theme: ConvertTheme,
  makeId: (taken: ReadonlySet<string>) => string,
): {
  readonly pages: SitePages;
  readonly switched: readonly string[];
  readonly kept: readonly string[];
} {
  const switched: string[] = [];
  const kept: string[] = [];
  const list = pages.pages.map((page) => {
    if (page.blueprint !== undefined) return page;
    const { layout = layoutFromBlocks(page.blocks, makeId), ...rest } = page;
    const read = validateBlueprint(convertLayout(layout, theme));
    if (!read.ok || tooManyPictures({ ...rest, blocks: [], blueprint: read.value })) {
      kept.push(page.id);
      return page;
    }
    const blueprint = read.value;
    switched.push(page.id);
    return Object.freeze({ ...rest, blocks: Object.freeze([]), blueprint });
  });
  return { pages: Object.freeze({ ...pages, pages: Object.freeze(list) }), switched, kept };
}

/**
 * A built header and footer moved to Blueprint's format (T-199d), looking
 * the same; one not built in the page builder, already moved, or that
 * wouldn't pass its check is left as it is (named in `kept` for the last).
 */
export function blueprintHeaderFooter(
  value: SiteHeaderFooter,
  theme: ConvertTheme,
): {
  readonly headerFooter: SiteHeaderFooter;
  readonly switched: readonly HeaderFooterPart[];
  readonly kept: readonly HeaderFooterPart[];
} {
  const out = { ...value };
  const switched: HeaderFooterPart[] = [];
  const kept: HeaderFooterPart[] = [];
  for (const part of HEADER_FOOTER_PARTS) {
    const { layout } = value[part];
    if (layout === undefined) continue;
    const blueprint = checkHeaderFooterBlueprint(convertLayout(layout, theme, part), [], part, []);
    if (blueprint === undefined) kept.push(part);
    else {
      switched.push(part);
      out[part] = Object.freeze({
        blocks: Object.freeze([]),
        blueprint,
        ...headerSettings(value[part]),
      });
    }
  }
  return { headerFooter: Object.freeze(out), switched, kept };
}
