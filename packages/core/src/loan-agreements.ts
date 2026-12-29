/**
 * Loan agreements from a template (S-472, D-690): the organization's own
 * wording for a loan out and for a loan in, plain text with blanks
 * (`{{number}}`) that one loan's facts fill in. Until an organization saves
 * its own wording, the starter here is used: a starting point for staff and
 * their adviser to change, never legal advice. No text of another museum's
 * agreement is copied (D-002).
 *
 * A blank the loan has nothing for prints as a line to write on
 * (`BLANK_LINE`), so nothing is quietly left out. A filled-in value is never
 * read for blanks again: a purpose of "{{terms}}" prints as those letters.
 *
 * STAFF ONLY: a filled agreement names the lender or borrower and the
 * valuation (D-196). Kept out of core's index, so start-up doesn't load it
 * (D-273): import `@oculus/core/loan-agreements`. Nothing here throws on
 * bad input.
 */
import { issue, type Issue, type Validated } from "./issues.js";

export type AgreementDirection = "in" | "out";

/** What a blank stands for, in the order the template screen lists them. */
export const LOAN_AGREEMENT_BLANKS = [
  { key: "organization", means: "Your organization's name" },
  { key: "other_party", means: "The borrower (loan out) or the lender (loan in)" },
  { key: "number", means: "The loan's number" },
  { key: "purpose", means: "Why it is borrowed" },
  { key: "begins", means: "The first day of the loan" },
  { key: "ends", means: "The day it is due back" },
  { key: "value", means: "What the loan is valued at" },
  { key: "insurance", means: "Who insures it" },
  { key: "terms", means: "The conditions of this loan" },
  { key: "authorised_by", means: "Who authorised the loan for you" },
] as const;
export type LoanAgreementBlank = (typeof LOAN_AGREEMENT_BLANKS)[number]["key"];

/** The longest wording kept. */
export const MAX_AGREEMENT_LENGTH = 20_000;
/** What a blank with no value prints as: a line to write on. */
export const BLANK_LINE = "____________________";

const KNOWN: ReadonlySet<string> = new Set(LOAN_AGREEMENT_BLANKS.map((b) => b.key));
// Nothing between the braces can match in two ways, so a wording is read in
// one pass ("{{" and a long run of spaces once took minutes, S-1783).
const BLANK = /\{\{([^{}]*)\}\}/g;
// Control characters other than a line break and a tab.
// eslint-disable-next-line no-control-regex
const REFUSED = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029]/;

const STARTER_OUT = `{{organization}} (the lender) agrees to lend the items listed below to {{other_party}} (the borrower) as loan {{number}}, from {{begins}} to {{ends}}.

Purpose. The items are lent for: {{purpose}}. They may not be used for anything else, lent on or moved to another place without the lender's written agreement.

Care. The borrower will keep the items safe from theft, fire, water, pests, strong light and rough handling, and will not clean, repair, mark or alter them. The borrower will tell the lender at once about any damage or loss.

Condition. The condition of each item is recorded before it leaves and again when it comes back. Both records are part of this agreement.

Value and insurance. The loan is valued at {{value}}. Insurance: {{insurance}}. The insurance covers the items from the time they leave the lender until they are back.

Credit. Wherever the items are shown or published, the borrower will credit {{organization}}.

Conditions of this loan. {{terms}}

Return. The borrower will return every item by {{ends}}. The lender may ask for the items back sooner with reasonable notice. A longer loan needs a new date agreed in writing.

Authorised for the lender by {{authorised_by}}.`;

const STARTER_IN = `{{other_party}} (the lender) agrees to lend the items listed below to {{organization}} (the borrower) as loan {{number}}, from {{begins}} to {{ends}}.

Purpose. The items are borrowed for: {{purpose}}.

Care. The borrower will give the items the same care as its own collections, will not clean, repair, mark or alter them without the lender's written agreement, and will tell the lender at once about any damage or loss.

Condition. The condition of each item is recorded when it arrives and again before it goes back. Both records are part of this agreement.

Value and insurance. The lender values the loan at {{value}}. Insurance: {{insurance}}.

Credit. Wherever the items are shown, the borrower will credit the lender as the lender asks.

Conditions of this loan. {{terms}}

Return. The borrower will return every item to the lender by {{ends}}. The items stay the lender's property throughout. If the lender's address or the items' ownership changes, the lender will tell the borrower in writing.

Authorised for the borrower by {{authorised_by}}.`;

/** The wording used until the organization saves its own. */
export const LOAN_AGREEMENT_STARTERS: Readonly<Record<AgreementDirection, string>> = Object.freeze({
  out: STARTER_OUT,
  in: STARTER_IN,
});

export function isAgreementDirection(value: unknown): value is AgreementDirection {
  return value === "in" || value === "out";
}

/** The wording as it is kept: line breaks as `\n`, no space at either end. */
export function validateLoanAgreementWording(input: unknown): Validated<string> {
  const issues: Issue[] = [];
  if (typeof input !== "string") {
    return { ok: false, issues: [issue(["body"], "invalid_type", "The wording is text.")] };
  }
  const body = input.replace(/\r\n?/g, "\n").trim();
  if (body === "") issues.push(issue(["body"], "required", "Write the agreement's wording."));
  if (body.length > MAX_AGREEMENT_LENGTH) {
    issues.push(
      issue(
        ["body"],
        "too_long",
        `The wording is at most ${String(MAX_AGREEMENT_LENGTH)} characters.`,
      ),
    );
    return { ok: false, issues };
  }
  if (REFUSED.test(body)) {
    issues.push(
      issue(["body"], "control_character", "The wording has a character that can't be printed."),
    );
  }
  const unknown = new Set<string>();
  for (const match of body.matchAll(BLANK)) {
    const key = (match[1] ?? "").trim();
    if (!KNOWN.has(key)) unknown.add(key);
  }
  for (const key of [...unknown].slice(0, 20)) {
    issues.push(
      issue(
        ["body"],
        "unknown_blank",
        `There is no blank called "${key.slice(0, 60)}". Use the ones listed.`,
      ),
    );
  }
  return issues.length === 0 ? { ok: true, value: body } : { ok: false, issues };
}

/** One loan's facts, each a line or undefined when the loan doesn't say. */
export type LoanAgreementFacts = Readonly<Partial<Record<LoanAgreementBlank, string | undefined>>>;

/** `body` with its blanks filled from `facts`, as paragraphs (split at empty lines). */
export function fillLoanAgreement(body: string, facts: LoanAgreementFacts): readonly string[] {
  return Object.freeze(
    body
      .split(/\n[ \t]*\n/)
      .map((p) => p.trim())
      .filter((p) => p !== "")
      .map((p) =>
        p.replace(BLANK, (whole, inside: string) => {
          const key = inside.trim();
          if (!KNOWN.has(key)) return whole;
          const value = facts[key as LoanAgreementBlank]?.trim() ?? "";
          return value === "" ? BLANK_LINE : value;
        }),
      ),
  );
}
