/**
 * The links of formatted text (rich-text.ts), read as whole links. Apart from
 * its check, so that drawing a page needs no check code (S-551).
 */
import type { RichRun } from "./rich-text.js";
import type { MenuLink } from "./site-menus.js";

/**
 * A paragraph's or item's runs, those next to each other with the same link
 * together: a link with a word in bold is still one link (S-1896).
 */
export function linkedPieces(
  runs: readonly RichRun[],
): readonly { readonly link?: MenuLink; readonly runs: readonly RichRun[] }[] {
  const out: { readonly link?: MenuLink; readonly runs: RichRun[] }[] = [];
  for (const run of runs) {
    const last = out.at(-1);
    if (last !== undefined && JSON.stringify(last.link) === JSON.stringify(run.link))
      last.runs.push(run);
    else out.push({ ...(run.link === undefined ? {} : { link: run.link }), runs: [run] });
  }
  return out;
}
