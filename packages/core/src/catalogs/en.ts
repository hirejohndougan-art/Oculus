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
