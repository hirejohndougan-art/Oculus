/**
 * The English wording of the "How to read our records" page (S-426): its own
 * small catalog, so the page's words are translated like every other word but
 * load only where the page is made (a new site, the Pages tab), not with
 * every screen. `EN` in en.ts has them too.
 */
import type { MessageCatalog } from "../messages.js";

export const EN_READING: MessageCatalog = /*#__PURE__*/ Object.freeze({
  // The Pages tab's offer to add it.
  "reading_admin.lead":
    "A page that explains the signs in your records: square brackets, question marks, subject headings and more. It is yours to edit. While it is published at {address}, every page's footer and every item's page link to it.",
  "reading_admin.there": "This site has it, at {address}.",
  "reading_admin.add": "Add this page",
  // The page itself.
  "reading_page.title": "How to read our records",
  "reading_page.intro":
    "Our records follow the style many libraries and archives use, so some signs and words may be new to you. This page says what they mean.",
  "reading_page.brackets_title": "Square brackets",
  "reading_page.brackets_1":
    "Words in square brackets were added by the people who describe our collection. They aren't written on the item itself.",
  "reading_page.brackets_2":
    "A title in brackets, such as [Children on a pier], is a devised title: the item had none, so we wrote one that says what it is. A title without brackets was copied from the item.",
  "reading_page.brackets_3":
    "A date in brackets, such as [1925], isn't on the item. It was worked out from something else, such as a car, a sign or a letter. The description often says what.",
  "reading_page.dates_title": "Dates",
  "reading_page.dates_1":
    "A question mark, or the word “uncertain”, means probably: 1925? is probably 1925, but we aren't sure.",
  "reading_page.dates_2": "“About 1925” means close to that year.",
  "reading_page.dates_3":
    "Two years, such as 1920 to 1929 or [between 1920 and 1929], mean the item was made at some time in those years, or over all of them. “1925 or earlier” means no later than 1925.",
  "reading_page.dates_4":
    "A record with no date is one we haven't been able to date. We leave it empty instead of guessing.",
  "reading_page.creator_title": "Creator and donor",
  "reading_page.creator_1":
    "The creator is the person or organization that made the item: its photographer, author, artist or mapmaker. [Photographer unknown] means we don't know who it was.",
  "reading_page.creator_2":
    "The donor is whoever gave the item to us. A donor is named as the creator only when they also made the item.",
  "reading_page.type_title": "Type and format",
  "reading_page.type_1":
    "The type, or genre, is the kind of thing it is, such as Group portraits, Letters or Maps.",
  "reading_page.type_2":
    "The format, or medium, is what the original is made of and how many there are. “1 photographic print : b&w” is one black-and-white photograph on paper. “2 slides : color” is two color slides.",
  "reading_page.subjects_title": "Subjects",
  "reading_page.subjects_1":
    "Subjects say what an item shows or is about. Where one fits, we use a heading from the Library of Congress Subject Headings, a list that libraries around the world share, so the same words find the same things.",
  "reading_page.subjects_2":
    "Two hyphens (--) join a heading to the words that narrow it, such as a place or years. “Bridges--Ohio--1920-1930” means bridges in Ohio in the 1920s.",
  "reading_page.subjects_3":
    "People are listed last name first, with the years they were born and died when we have a source for them: “Example, Mary, 1880-1950”.",
  "reading_page.identifiers_title": "Identifiers",
  "reading_page.identifiers_1":
    "The identifier is the item's own number in our collection. Please give it when you ask us about an item, order a copy or cite it.",
  "reading_page.rights_title": "Rights",
  "reading_page.rights_1":
    "The rights statement says what is known about copyright and how you may use the item. Many link to a page at rightsstatements.org or creativecommons.org that explains them in full.",
  "reading_page.rights_2":
    "If a record has no rights statement, or you aren't sure what it allows, please ask us before you use the item.",
  "reading_page.help_title": "Can you help?",
  "reading_page.help_1":
    "If you know a name, a date or a place that we don't, please tell us. Many of our best records began with a visitor who recognized someone.",
});
