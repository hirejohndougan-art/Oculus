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
  // "Check my setup" (T-189, D-407).
  "setup.title": "Check my setup",
  "setup.menu": "Check my setup",
  "setup.step": "Step {step, number} of {steps, number}",
  "setup.welcome_title": "Welcome to Oculus",
  "setup.welcome_lead":
    "This checks that Oculus is set up well on this server, one thing at a time, and says plainly what to change. Server settings stay in the server’s settings: nothing secret is typed here.",
  "setup.start": "Start",
  "setup.next": "Next",
  "setup.back": "Back",
  "setup.passed": "Passed",
  "setup.warning": "Warning",
  "setup.failed": "Failed",
  "setup.fix": "Fix: {fix}",
  "setup.org_title": "Your organization",
  "setup.org_name": "Name: {name}",
  "setup.org_time_zone": "Time zone: {zone}",
  "setup.org_time_zone_unset": "No time zone is chosen yet, so days are counted in UTC.",
  "setup.org_time_zone_fix": "Choose it under System settings › Time zone.",
  "setup.org_more":
    "The organization’s address and contact email come with the next part of this check.",
  "setup.server_title": "What is set on the server",
  "setup.server_lead":
    "Each thing Oculus needs from this server, checked now. A fix names the setting to change in the server’s settings; restart Oculus after changing one.",
  "setup.checking": "Checking…",
  "setup.secret_key": "The secret key",
  "setup.secret_key_ok":
    "OCULUS_SECRET_KEY is set. Keep a copy somewhere safe away from the server, such as a password manager: without it, backups of sealed settings can’t be read.",
  "setup.secret_key_missing":
    "OCULUS_SECRET_KEY isn’t set in the server’s settings. Set it as the install guide says, keep a copy somewhere safe, and restart Oculus.",
  "setup.old_key": "An old secret key",
  "setup.old_key_set":
    "OCULUS_SECRET_KEY_PREVIOUS is still set. Run npm run reseal-secrets on the server, then remove it.",
  "setup.public_reader": "The public reader",
  "setup.public_reader_ok":
    "The public sites read the database through their own read-only connection.",
  "setup.public_reader_missing":
    "OCULUS_PUBLIC_DATABASE_URL isn’t set, so the public sites can’t be shown. Make the reader with grant-cli --reader, set the address, and restart Oculus.",
  "setup.email": "Email",
  "setup.email_ok": "Mail is set up. Send yourself a test message to be sure it arrives.",
  "setup.email_missing":
    "Mail isn’t set up, so sign-in codes, invitations and resets can’t be emailed. Set the OCULUS_SMTP_ settings (or an email service) and OCULUS_MAIL_FROM, and restart Oculus.",
  "setup.email_send": "Send me a test message",
  "setup.email_sent": "Sent. Check your inbox (and spam folder) in a minute.",
  "setup.host_checks": "What this host lets Oculus do",
  "setup.backups_reminder":
    "Backups: the host check above says when the last one ran. Schedule them under System settings › Backups, and try restoring one now and then.",
  "setup.sites_title": "Public addresses",
  "setup.sites_lead": "Every site needs a public address, or visitors can’t see its pages.",
  "setup.site_ok": "{site}: {address}",
  "setup.site_missing": "{site} has no public address yet.",
  "setup.site_fix":
    "Give it one under System settings › Sites, or in the server’s settings (OCULUS_PUBLIC_SITES, or OCULUS_PATH_SITES on shared hosting).",
  "setup.no_sites": "There are no sites yet.",
  "setup.sign_in_title": "Sign-in rules",
  "setup.sign_in_lead":
    "Choose whether everyone or only managers use two-step sign-in, and how long an unused session lasts.",
  "setup.sign_in_link": "Open the sign-in rules",
  "setup.managers_title": "A second system manager",
  "setup.managers_ok":
    "{count, plural, one {# system manager} other {# system managers}}: if one leaves, another can still manage Oculus.",
  "setup.managers_one":
    "You are the only system manager. Make a second one, so the organization isn’t locked out if one person leaves.",
  "setup.managers_link": "Open People",
  "setup.updates_title": "Updates",
  "setup.updates_lead":
    "How new versions of Oculus arrive on this server, and whether they install by themselves.",
  "setup.updates_link": "Open Updates",
  "setup.finish_title": "Done checking",
  "setup.finish_ok": "Everything checked passed.",
  "setup.finish_problems":
    "{count, plural, one {# thing needs} other {# things need}} attention: see the steps marked Failed or Warning.",
  "setup.first_site": "Set up your first site",
  "setup.again": "Check again",
  // Errors every screen can show.
  "problem.unreachable": "Oculus couldn't be reached. Check the connection and try again.",
  "problem.rate_limited": "Too many tries from here in a short time. Wait a minute and try again.",
  "problem.unknown": "Something went wrong. Try again.",
});
