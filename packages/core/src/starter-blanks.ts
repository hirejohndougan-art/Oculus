/**
 * The blanks a new site starts with (S-3740): the words in square brackets
 * on its pages and in its footer that wait for the site's own. Publishing
 * warns about each one still there and can go on. Only these exact words
 * count, since brackets are ordinary in a transcription. The legal pages
 * have their own, stricter rule (legal-starters.ts).
 *
 * A list of its own, so a publish needn't load the starter pages;
 * starter-blanks.test.ts holds the two together.
 */
import { elementBlocks } from "./blueprint/blocks.js";
import { withoutBlanks } from "./blueprint/empty.js";
import type { BlueprintPage } from "./blueprint/types.js";
import type { SitePageBlock } from "./site-pages.js";

export const STARTER_BLANKS: readonly string[] = Object.freeze([
  "[Your organization's name]",
  "[Street address, city, state and postal code]",
  "[Phone number]",
  "[Email address]",
  "[your town or region]",
  "[When the organization began, who started it, and what it cares for today.]",
  "[Your mission statement.]",
  "[Opening days and hours, and how to make an appointment]",
  "[A short description of what the collection holds: photographs, documents, maps, objects, recordings, and the years and places they cover.]",
  "[How researchers can visit: by appointment, opening hours, what to bring, and any fees for copies.]",
  "[Add a few sentences about the key moments in your community's history.]",
  "[A sentence about the people who care for the collection. Add them under People on the site; each one you mark is listed below. List only people who have agreed to it.]",
  "[How volunteers help: scanning, describing photographs, transcribing letters, and how to get in touch.]",
  "[Guides, links to other archives and libraries, and help for people starting their own research. Add links below.]",
  "[What the collection accepts, and what it doesn't. Please don't bring or send items before we've talked.]",
  "[Opening days and hours]",
  "[What your organization hopes for.]",
]);

/** The starter's blanks in some text, each once, in the order it has them. */
export function blanksIn(text: string): readonly string[] {
  return STARTER_BLANKS.map((blank) => ({ blank, at: text.indexOf(blank) }))
    .filter((b) => b.at !== -1)
    .sort((a, b) => a.at - b.at)
    .map((b) => b.blank);
}

function wordsOf(block: SitePageBlock): readonly string[] {
  switch (block.type) {
    case "heading":
      return [block.text];
    case "text":
      return block.paragraphs;
    case "richtext":
      return block.content.flatMap((part) =>
        (part.type === "paragraph" ? [part.runs] : part.items).map((runs) =>
          runs.map((r) => r.text).join(""),
        ),
      );
    default:
      return [];
  }
}

/** The blanks left in these blocks, each once. */
export function blanksInBlocks(blocks: readonly SitePageBlock[]): readonly string[] {
  return [...new Set(blocks.flatMap(wordsOf).flatMap(blanksIn))];
}

/** The same in what visitors see of a built page: not those in a part that hides while empty. */
export function blanksInElements(page: BlueprintPage): readonly string[] {
  return blanksInBlocks(elementBlocks(withoutBlanks(page.elements)).map((b) => b.block));
}
