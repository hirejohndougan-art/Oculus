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
  // A person's own language in the admin (T-139a4).
  "language.title": "Your language",
  "language.lead":
    "The language Oculus's screens use for you. Words not yet translated show in English.",
  "language.follow_browser": "Follow my browser",
  "language.save": "Save the language",
  "language.saved": "Saved. The screens now use it.",
  "language.menu": "Language",
  // Setting up two-step sign-in from the account after a reset (S-390).
  "two_step.set_up_link_label": "Set-up code from the email",
  "two_step.set_up_link_help":
    "A system manager reset your two-step sign-in. The email they sent has a one-time set-up code.",
  "two_step.set_up_link_missing": "Type the set-up code from the email a system manager sent.",
  "two_step.set_up_link_wrong":
    "That set-up code isn't right or has expired. Use the code from the newest email, or ask a system manager to reset your two-step sign-in again.",
  // Errors every screen can show.
  "problem.unreachable": "Oculus couldn't be reached. Check the connection and try again.",
  "problem.rate_limited": "Too many tries from here in a short time. Wait a minute and try again.",
  "problem.unknown": "Something went wrong. Try again.",
});
