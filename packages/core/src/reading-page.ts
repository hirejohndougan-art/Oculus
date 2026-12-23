/**
 * "How to read our records" (S-426; John, 2026-12-09): a page every new site
 * starts with, and an existing site can add from the Pages tab. It explains
 * the signs in catalogue records: square brackets, "?" and ranges, devised
 * titles, creator and donor, type and format, subject headings and "--",
 * identifiers and rights statements.
 *
 * An ordinary page of the site, edited and removed like any other. Only its
 * address (`READING_PAGE_ADDRESS`) is fixed: while a live page is there, the
 * footer and each item's page link to it. The wording names no organization
 * and is in the word lists (catalogs/en-reading.ts); `say` gives it in
 * another language.
 */
import { EN_READING } from "./catalogs/en-reading.js";
import type { PageBlock } from "./site-pages.js";

const SECTIONS: readonly { readonly heading?: string; readonly text: readonly string[] }[] = [
  { text: ["intro"] },
  { heading: "brackets_title", text: ["brackets_1", "brackets_2", "brackets_3"] },
  { heading: "dates_title", text: ["dates_1", "dates_2", "dates_3", "dates_4"] },
  { heading: "creator_title", text: ["creator_1", "creator_2"] },
  { heading: "type_title", text: ["type_1", "type_2"] },
  { heading: "subjects_title", text: ["subjects_1", "subjects_2", "subjects_3"] },
  { heading: "identifiers_title", text: ["identifiers_1"] },
  { heading: "rights_title", text: ["rights_1", "rights_2"] },
  { heading: "help_title", text: ["help_1"] },
];

/** The page's title, address and wording; `say` gives a `reading_page.` message (English when left out). */
export function readingPage(say: (key: string) => string = (key) => EN_READING[key] ?? key): {
  readonly title: string;
  readonly address: string;
  readonly blocks: readonly PageBlock[];
} {
  const words = (key: string) => say(`reading_page.${key}`);
  return {
    title: words("title"),
    address: "/how-to-read-our-records",
    blocks: SECTIONS.flatMap(({ heading, text }): PageBlock[] => [
      ...(heading === undefined
        ? []
        : [{ type: "heading" as const, level: 2 as const, text: words(heading) }]),
      { type: "text", paragraphs: text.map(words) },
    ]),
  };
}
