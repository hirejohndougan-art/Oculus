/**
 * The approved starter wording's placeholders (T-102, D-213 on D-170).
 *
 * The admin's Pages tab offers the legal pages' starter wording that
 * John's attorney approved (docs/LEGAL_PAGES.md; the words themselves are
 * in the admin's `sitedesign/legal-starters.ts`). Words in `[square
 * brackets]` there are for the organization to fill in, and LEGAL_PAGES.md
 * says a page must not be publishable while any remain. This is the
 * server's half of that: `legalPlaceholdersLeft` finds them on a legal
 * page (one at a fixed address, D-170), and the publish check
 * (`checkDesignAccessibility`) refuses the publish while one is there.
 *
 * The list is every bracketed span in the starters, an outer one and any
 * it holds; the admin's test keeps it equal to the wording's.
 *
 * Pure and total.
 */
import { legalPageAt, pageBlocks, type SitePage } from "./site-pages.js";

export const LEGAL_STARTER_PLACEHOLDERS: readonly string[] = Object.freeze([
  "[date]",
  "[organization name]",
  "[site name]",
  "[site address]",
  '[kind of organization, for example "nonprofit historical society"]',
  "[city, state or country]",
  '[Organizations that keep web server or proxy logs with addresses: say so here, and for how long, for example "Our hosting company also keeps access logs that include addresses for [number] days."]',
  "[number]",
  '[map provider, for example "the OpenStreetMap Foundation"]',
  "[link to the provider's privacy policy]",
  '[how long, for example "two years after our last contact with you"]',
  "[contact email]",
  "[Organizations with a written takedown policy: link to it here.]",
  "[hosting company]",
  "[and email provider, which delivers our email]",
  "[Attorney: add the rights that apply, for example under state privacy laws or the GDPR, and how to complain to a regulator where one exists.]",
  "[Attorney: confirm against how the organization works with schools and families.]",
  "[Organization name]",
  "[postal address]",
  "[phone]",
  "[Site name]",
  "[Choose one and delete the other:]",
  '[license, for example "CC0 1.0"]',
  "[Item title]",
  "[identifier]",
  "[Attorney: if the organization has a registered agent for copyright notices under 17 U.S.C. § 512, name the agent and the required contents of a notice here.]",
  "[Attorney: add or adjust the disclaimer and limit of liability for the organization's state.]",
  "[state or country]",
  "[Attorney: confirm, and add a venue clause if wanted.]",
  "[Choose one:]",
  "[Remove this line if the list below says otherwise.]",
  "[List honestly what applies. Common ones for archives:]",
  "[may not all have captions or transcripts yet]",
  "[Anything else found in testing.]",
  '[how, for example "running automated checks on each kind of page and trying the main tasks with a keyboard and a screen reader"]',
  "[If an outside person or firm tested it, say who.]",
  "[contact name or role]",
  "[Attorney: say here what applies to the organization, for example a complaint to the organization's director, and any enforcement body where the law names one (in the United States, the Department of Justice for bodies covered by the ADA's Title II rule, or the funding agency for Section 504; in the EU and UK, the national enforcement body).]",
]);

/** Where a placeholder or other bracketed text is on a legal page. */
export interface LegalPlaceholder {
  /** The block's position on the page, or `"title"`. */
  readonly block: number | "title";
  readonly text: string;
  /** True when it is one of the starter's own placeholders. */
  readonly starter: boolean;
}

/** The bracketed spans in `text`, outermost only, with their brackets. */
function outerBrackets(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === "[") {
      if (depth === 0) start = i;
      depth += 1;
    } else if (c === "]" && depth > 0) {
      depth -= 1;
      if (depth === 0) out.push(text.slice(start, i + 1));
    }
  }
  return out;
}

function found(text: string, block: number | "title", out: LegalPlaceholder[]): void {
  const all = LEGAL_STARTER_PLACEHOLDERS.filter((p) => text.includes(p));
  // One held inside another that is also there ("[number]" in the log
  // line's) is named once, by the outer one.
  const starters = all.filter((p) => !all.some((q) => q !== p && q.includes(p)));
  for (const p of starters) out.push(Object.freeze({ block, text: p, starter: true }));
  for (const b of outerBrackets(text)) {
    if (!starters.some((p) => b.includes(p))) {
      out.push(Object.freeze({ block, text: b, starter: false }));
    }
  }
}

/**
 * The starter placeholders, and any other bracketed text, still on `page`
 * when it is a legal page (its address is one of D-170's fixed places);
 * none for any other page. Headings, text and the title are read: the
 * starter puts its words nowhere else. A page of the builder keeps them in
 * its elements, so they are read there (T-205a: its `blocks` are empty).
 */
export function legalPlaceholdersLeft(page: SitePage): readonly LegalPlaceholder[] {
  if (legalPageAt(page.address) === undefined) return Object.freeze([]);
  const out: LegalPlaceholder[] = [];
  found(page.title, "title", out);
  pageBlocks(page).forEach((block, i) => {
    if (block.type === "heading") found(block.text, i, out);
    else if (block.type === "text") for (const p of block.paragraphs) found(p, i, out);
    else if (block.type === "richtext") {
      for (const part of block.content) {
        for (const runs of part.type === "paragraph" ? [part.runs] : part.items) {
          found(runs.map((run) => run.text).join(""), i, out);
        }
      }
    }
  });
  return Object.freeze(out);
}
