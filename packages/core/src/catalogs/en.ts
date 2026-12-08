/**
 * The English catalog (T-139a, D-387): every message Oculus shows, by key,
 * in English, the language every other catalog is checked against. Keys
 * are `area.what` in lowercase (`common.save`, `wizard.step`); a message is
 * ICU MessageFormat as messages.ts reads it.
 *
 * Screens move their words here a screen at a time (T-139a2 for the admin,
 * T-139a3 for the public pages); the literal-text count (scripts/
 * i18n-literals.mjs) fails the tests when a screen gains new words that
 * aren't here.
 */
import type { MessageCatalog } from "../messages.js";

export const EN: MessageCatalog = Object.freeze({
  // Words many screens share.
  "common.loading": "Loading…",
  "common.save": "Save",
  "common.cancel": "Cancel",
  "common.back": "Back",
  "common.next": "Next",
  "common.edit": "Edit",
  "common.delete": "Delete",
  "common.close": "Close",
  "common.yes": "Yes",
  "common.no": "No",
  "common.not_sure": "Not sure",
  "common.staff_only": "Staff only",
  "common.required": "{label} (required)",
  "common.records": "{count, plural, =0 {No records} one {# record} other {# records}}",
  "common.page_of": "Page {page, number} of {pages, number}",
  "common.saved_on": "Saved {when, date, medium}",
  // The language switcher (T-139c).
  "language.choose": "Language",
  "language.name.en": "English",
  // A digital asset hidden from the public (T-132b, D-403).
  "hidden.title": "Hide from the public",
  "hidden.help":
    "A hidden asset can stay published: its title and description show, but its files are never shown or downloaded on the public sites. Visitors see “Available to view in person” in their place.",
  "hidden.switch": "Hide from the public",
  "hidden.since": "Hidden since {when}",
  "hidden.publisher_only": "Only someone who may publish it can show it to the public again.",
  "hidden.done.hidden":
    "Hidden from the public. Its files no longer show or download on the public sites.",
  "hidden.done.shown": "Shown to the public again, as a published asset's files are.",
  "hidden.unreadable": "Whether it is hidden couldn't be loaded. {problem}",
  "hidden.problem.not_permitted": "You don't have permission to do this.",
  "hidden.problem.not_an_asset": "Only a digital asset's files are hidden from the public.",
  "hidden.call.hide": "hide its files from the public",
  "hidden.call.show": "show its files to the public again",
  // The audit trail's lines for it (T-132b).
  "audit.hidden_asset.hidden": "Hid the files of {record} from the public",
  "audit.hidden_asset.shown": "Showed the files of {record} to the public again",
  // Setting up two-step sign-in from the account after a reset (S-390).
  "two_step.set_up_link_label": "Set-up code from the email",
  "two_step.set_up_link_help":
    "A system manager reset your two-step sign-in. The email they sent has a one-time set-up code.",
  "two_step.set_up_link_missing": "Type the set-up code from the email a system manager sent.",
  "two_step.set_up_link_wrong":
    "That set-up code isn't right or has expired. Use the code from the newest email, or ask a system manager to reset your two-step sign-in again.",
  // Moving an item or a box by scanning (T-145d).
  "scan_move.title": "Move by scanning",
  "scan_move.help":
    "Scan a box's barcode or an item's ID number, then the barcode of the place it goes, then confirm. Nothing moves until you confirm.",
  "scan_move.form": "Scan",
  "scan_move.scan_what": "Scan the box or item to move",
  "scan_move.scan_where": "Scan the barcode of where it goes",
  "scan_move.next": "Next",
  "scan_move.chosen": "Moving: {what}",
  "scan_move.destination": "To: {to}",
  "scan_move.confirm": "Move {what} to {to}",
  "scan_move.choices": "Matching records",
  "scan_move.done": "Moved so far",
  "scan_move.moved": "Moved {what} to {to}.",
  "scan_move.nothing_found":
    "No box has the barcode {code}, and no record on this site matches it.",
  "scan_move.no_such_place": "No container has the barcode {code}.",
  // Labels with a QR code (T-166).
  "labels.qr": "Add a QR code to the item labels",
  "labels.qr_help":
    'It opens the item\'s own public page (the address never changes, and the page answers "not found" while the item is unpublished). Items on a site with no public address print without one.',
  // Icons for a public site's browse categories (T-124i).
  "category_icons.title": "Icons for browse categories",
  "category_icons.help":
    "The public home page shows one of these icons beside each kind of record. Where you choose none, the icon follows the kind's name.",
  "category_icons.default": "No icon chosen: the name decides.",
  "category_icons.change": "Change the icon for {name}",
  "category_icons.picker": "Icon for {name}",
  // Errors every screen can show.
  "problem.unreachable": "Oculus couldn't be reached. Check the connection and try again.",
  "problem.rate_limited": "Too many tries from here in a short time. Wait a minute and try again.",
  "problem.unknown": "Something went wrong. Try again.",
});
