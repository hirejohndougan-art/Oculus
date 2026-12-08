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
  // Importing a spreadsheet (T-116).
  "sheet.heading": "Import a spreadsheet",
  "sheet.intro":
    "A CSV file with one row for each record becomes new drafts here. Check it first: nothing is saved until you choose Save as drafts, and no existing record is changed. Cells are only ever read as text.",
  "sheet.no_template": "There is no template for objects, events or archival units yet.",
  "sheet.template": "Template",
  "sheet.kind": "Each row makes a",
  "sheet.kind.object": "Object",
  "sheet.kind.event": "Event",
  "sheet.kind.archival_unit": "Archival unit",
  "sheet.level": "Level of the units",
  "sheet.file": "CSV file",
  "sheet.check": "Check the file",
  "sheet.check_again": "Check again with these columns",
  "sheet.download_template": "Download a blank spreadsheet for this template",
  "sheet.summary":
    "{total, plural, one {# row} other {# rows}}: {create, number} would be made, {refused, number} refused.",
  "sheet.columns": "Columns",
  "sheet.skip_column": "Skip this column",
  "sheet.title_target": "Title",
  "sheet.not_read": "Columns not read",
  "sheet.formulas":
    "{count, plural, one {# cell looks like a formula} other {# cells look like formulas}}. They are kept as plain text and never run.",
  "sheet.refused_rows": "Rows that would be refused",
  "sheet.row": "Row {row, number}",
  "sheet.skip_refused": "Leave out the refused rows and save the rest",
  "sheet.save": "Save as drafts",
  "sheet.saved": "{count, plural, one {# draft was saved.} other {# drafts were saved.}}",
  "sheet.nav": "Import a spreadsheet",
  // Picking a record or a person by search (T-198e, T-168c).
  "picker.search": "Search",
  "picker.words": "{label}: words to search for",
  "picker.none": "Nothing found.",
  "picker.choose": "Choose",
  "picker.chosen": "{label}: {title}",
  "picker.clear": "Change",
  // The reading room's copies and statistics (T-198e).
  "readingroom.copies": "Copies made",
  "readingroom.statistics": "Statistics",
  "readingroom.copies.lead":
    "Photos, scans and photocopies researchers took or ordered, noted against the record for rights and fees. Private to staff.",
  "readingroom.copies.add": "Note copies made",
  "readingroom.copies.researcher": "Researcher",
  "readingroom.copies.record": "Record copied",
  "readingroom.copies.method": "How",
  "readingroom.copies.method.photo": "Photo",
  "readingroom.copies.method.scan": "Scan",
  "readingroom.copies.method.photocopy": "Photocopy",
  "readingroom.copies.method.other": "Other",
  "readingroom.copies.by": "Made by",
  "readingroom.copies.by.researcher": "The researcher",
  "readingroom.copies.by.staff": "Staff",
  "readingroom.copies.count": "How many",
  "readingroom.copies.day": "Day made",
  "readingroom.copies.use": "What for",
  "readingroom.copies.use.none": "Not said",
  "readingroom.copies.use.private_study": "Private study",
  "readingroom.copies.use.publication": "Publication",
  "readingroom.copies.use.exhibition": "Exhibition",
  "readingroom.copies.use.broadcast": "Broadcast",
  "readingroom.copies.use.other": "Other",
  "readingroom.copies.fee": "Fee charged",
  "readingroom.copies.currency": "Currency (such as USD)",
  "readingroom.copies.note": "Note",
  "readingroom.copies.save": "Save this entry",
  "readingroom.copies.empty": "No copies noted yet.",
  "readingroom.copies.hidden": "A record you can't open",
  "readingroom.copies.more": "Only the newest copies are listed.",
  "readingroom.copies.col.when": "Day",
  "readingroom.copies.col.how": "How and how many",
  "readingroom.copies.col.fee": "Fee",
  "readingroom.copies.how": "{method}, {count, plural, one {# copy} other {# copies}}, by {by}",
  "readingroom.stats.lead":
    "How the reading room was used, month by month, without names: visits, items out, the records asked for most and the topics.",
  "readingroom.stats.site": "Reading room",
  "readingroom.stats.from": "From month (YYYY-MM)",
  "readingroom.stats.to": "To month (YYYY-MM)",
  "readingroom.stats.show": "Show",
  "readingroom.stats.totals":
    "{visits, plural, one {# visit} other {# visits}} and {out, plural, one {# item} other {# items}} out.",
  "readingroom.stats.month": "Month",
  "readingroom.stats.visits": "Visits",
  "readingroom.stats.out": "Items out",
  "readingroom.stats.records": "Records asked for most",
  "readingroom.stats.times": "Times out",
  "readingroom.stats.topics": "Topics",
  "readingroom.stats.researchers": "Researchers",
  "readingroom.stats.none": "Nothing in these months.",
  "readingroom.stats.hidden": "A record you can't open",
  // Errors every screen can show.
  "problem.unreachable": "Oculus couldn't be reached. Check the connection and try again.",
  "problem.rate_limited": "Too many tries from here in a short time. Wait a minute and try again.",
  "problem.unknown": "Something went wrong. Try again.",
});
