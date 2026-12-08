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
  // Intake and object exit: linking and moving out (T-168c).
  "movements.party_record": "{label}: a person, family or organization record",
  "movements.object_record": "Record of object {number}",
  "movements.intake": "The intake this exit returns",
  "movements.intake.none": "None",
  "movements.moveout.heading": "Move the objects out in storage",
  "movements.moveout.lead":
    "Each catalogued object of an exit that has happened gets its move out in the storage log, as a loan's objects do: choose where it went.",
  "movements.moveout.where": "Where object {number} went",
  "movements.moveout.record": "Record the move out",
  "movements.moveout.done": "Object {number}: its move out is recorded.",
  "movements.moveout.none": "None of this exit's objects is linked to a record yet.",
  "movements.moveout.saved": "The move out was recorded.",
  // Collection assessments (T-134, D-405): the record page's panel and the report.
  "assessment.title": "Assessments",
  "assessment.lead":
    "Surveys of its condition, housing, processing, research value and priority, the newest first. Staff only.",
  "assessment.none": "No assessments yet.",
  "assessment.current": "Current",
  "assessment.add": "Add an assessment",
  "assessment.save": "Save the assessment",
  "assessment.added": "Assessment added.",
  "assessment.on": "Day it was assessed",
  "assessment.on_help": "YYYY-MM-DD, not after today.",
  "assessment.by": "Who assessed it",
  "assessment.condition": "Condition",
  "assessment.condition_note": "Condition notes",
  "assessment.housing": "Housing needs",
  "assessment.processing": "Processing",
  "assessment.percent": "Percent processed (1 to 99)",
  "assessment.research_value": "Research value",
  "assessment.priority": "Priority",
  "assessment.linear_feet": "Linear feet",
  "assessment.items": "Items",
  "assessment.valuation": "Valuation",
  "assessment.amount": "Amount",
  "assessment.amount_help": "Digits, with at most two after a point: 1250 or 1250.50.",
  "assessment.currency": "Currency",
  "assessment.valuation_note": "Valuation notes",
  "assessment.valuation_hidden":
    "A valuation is recorded; only people who may edit this can see it.",
  "assessment.note": "Notes",
  "assessment.none_chosen": "Not assessed",
  "assessment.any": "Any",
  "assessment.recorded": "Written down {when}",
  "assessment.by_you": "Written down {when} by you",
  "assessment.summary": "{on}, by {by}",
  "assessment.housing_list": "Housing needs: {needs}",
  "assessment.processing_partly": "Partly processed ({percent, number} percent)",
  "assessment.condition.good": "Good",
  "assessment.condition.fair": "Fair",
  "assessment.condition.needs_conservation": "Needs conservation",
  "assessment.housing.rehouse": "Rehouse",
  "assessment.housing.mould": "Mould",
  "assessment.housing.pests": "Pests",
  "assessment.housing.fragile": "Fragile",
  "assessment.processing.unprocessed": "Unprocessed",
  "assessment.processing.partly": "Partly processed",
  "assessment.processing.processed": "Processed",
  "assessment.level.low": "Low",
  "assessment.level.medium": "Medium",
  "assessment.level.high": "High",
  "assessment.level.urgent": "Urgent",
  "assessment.report_title": "Assessment report",
  "assessment.report_lead":
    "The current assessment of each of {site}’s assessed records, for grant applications and planning. Staff only.",
  "assessment.report_count":
    "{count, plural, =0 {No assessed records match} one {# assessed record} other {# assessed records}}",
  "assessment.report_more":
    "More records are assessed than one report lists; filter to see the rest.",
  "assessment.report_totals": "{feet, number} linear feet and {items, number} items in all.",
  "assessment.report_value": "Valued at {amount} {currency} in all.",
  "assessment.report_download": "Download as CSV",
  "assessment.report_title_column": "Record",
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
  // The public pages' placeholder for it (T-132c, D-404): these words only.
  "public.in_person": "Available to view in person",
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
  // Making a system manager when a second one must confirm (S-290).
  "people.grant.waiting":
    "{name} asked {asked} to make them a system manager. It waits for another system manager to confirm it, until {until}.",
  "people.grant.confirm": "Confirm…",
  "people.grant.cancel": "Cancel the request…",
  "people.grant.cancel_title": "Cancel this request?",
  "people.grant.cancel_label": "Cancel the request",
  "people.grant.cancelled": "The request is cancelled. Nothing changed.",
  "people.grant.ask": "Ask to make a system manager…",
  "people.grant.needs_second":
    "While there is another system manager, one asks to make someone a system manager and another confirms it.",
  "people.grant.only_one":
    "You are the only system manager, so you make them one yourself, with your code.",
  "people.grant.ask_title": "Ask another system manager to confirm?",
  "people.grant.ask_label": "Ask",
  "people.grant.ask_body":
    "They would manage every organization, person and setting on this server. While there is more than one system manager, one asks and another confirms.",
  "people.grant.asked":
    "Asked. Another system manager confirms it from this page within seven days, and every system manager is told by email.",
  // A unit with very many parts (S-315).
  "collections.sorted_by_title":
    "This unit has very many parts, so they are in title order, not identifier order.",
  // Errors every screen can show.
  "problem.unreachable": "Oculus couldn't be reached. Check the connection and try again.",
  "problem.rate_limited": "Too many tries from here in a short time. Wait a minute and try again.",
  "problem.unknown": "Something went wrong. Try again.",
});
