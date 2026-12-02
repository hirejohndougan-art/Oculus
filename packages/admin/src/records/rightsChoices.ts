/**
 * The rights statements and licenses a record can have, for the record
 * editor's rights pick list and the site's rights settings (T-112): the 12
 * rightsstatements.org statements, then the Creative Commons licenses and
 * public domain tools. The same list, in the same order and with the same
 * canonical URIs, as core's `RIGHTS_TERMS` (packages/core/src/rights.ts,
 * D-011); rightsChoices.test.ts holds the two together. The admin can't
 * import core (it uses Node), so it is copied here.
 *
 * Each has a short plain-language meaning for staff (our own words, not the
 * issuers' definitions) and the issuer's page for the full one.
 */
export interface RightsChoice {
  /** The canonical URI, the value stored in the record. */
  readonly uri: string;
  /** What the pick list shows. */
  readonly label: string;
  readonly group: "RightsStatements.org" | "Creative Commons";
  /** What it means, in a sentence or two. */
  readonly meaning: string;
  /** The issuer's human-readable page. */
  readonly page: string;
}

const RS = "http://rightsstatements.org/";
const CC = "https://creativecommons.org/";

function statement(code: string, name: string, meaning: string): RightsChoice {
  return {
    uri: `${RS}vocab/${code}/1.0/`,
    label: `${name} (${code})`,
    group: "RightsStatements.org",
    meaning,
    page: `https://rightsstatements.org/page/${code}/1.0/`,
  };
}

function license(code: string, name: string, meaning: string): RightsChoice {
  return {
    uri: `${CC}licenses/${code}/4.0/`,
    label: `CC ${code.toUpperCase()} 4.0: ${name}`,
    group: "Creative Commons",
    meaning,
    page: `${CC}licenses/${code}/4.0/`,
  };
}

const CC_NOTE = " Only for work the organization owns the rights to.";

export const RIGHTS_CHOICES: readonly RightsChoice[] = Object.freeze([
  statement(
    "InC",
    "In Copyright",
    "Still under copyright. The public needs permission from the rights-holder to reuse it beyond what the law allows.",
  ),
  statement(
    "InC-OW-EU",
    "In Copyright - EU Orphan Work",
    "A European Union legal status for in-copyright works whose rights-holders can't be found. Rarely used outside the EU.",
  ),
  statement(
    "InC-EDU",
    "In Copyright - Educational Use Permitted",
    "Under copyright, but the rights-holder allows educational use without asking. Other uses need permission.",
  ),
  statement(
    "InC-NC",
    "In Copyright - Non-Commercial Use Permitted",
    "Under copyright, but the rights-holder allows non-commercial use without asking. Commercial use needs permission.",
  ),
  statement(
    "InC-RUU",
    "In Copyright - Rights-holder(s) Unlocatable or Unidentifiable",
    "Under copyright, but after a real search the rights-holder couldn't be found or identified.",
  ),
  statement(
    "NoC-CR",
    "No Copyright - Contractual Restrictions",
    "Not under copyright, but an agreement (for example with the donor) limits how it may be used.",
  ),
  statement(
    "NoC-NC",
    "No Copyright - Non-Commercial Use Only",
    "Not under copyright, but because of an agreement it was digitized under, only non-commercial use is allowed.",
  ),
  statement(
    "NoC-OKLR",
    "No Copyright - Other Known Legal Restrictions",
    "Not under copyright, but another law limits its use (for example privacy or cultural heritage protection).",
  ),
  statement(
    "NoC-US",
    "No Copyright - United States",
    "In the public domain in the United States (for example published before 1930, or a federal government work). Anyone may reuse it in the US.",
  ),
  statement(
    "CNE",
    "Copyright Not Evaluated",
    "Nobody has checked the copyright yet. A safe choice while cataloging; change it once it has been looked into.",
  ),
  statement(
    "UND",
    "Copyright Undetermined",
    "It was looked into, but the copyright status couldn't be worked out (for example a missing date or creator).",
  ),
  statement(
    "NKC",
    "No Known Copyright",
    "Probably free of copyright, but that couldn't be proved for certain.",
  ),
  license(
    "by",
    "Attribution",
    "Anyone may reuse, adapt and share it, even commercially, as long as they credit the creator." +
      CC_NOTE,
  ),
  license(
    "by-sa",
    "Attribution-ShareAlike",
    "Like CC BY, and anything made from it must be shared under the same license." + CC_NOTE,
  ),
  license(
    "by-nd",
    "Attribution-NoDerivatives",
    "Anyone may share it unchanged, even commercially, with credit; no adapted versions." + CC_NOTE,
  ),
  license(
    "by-nc",
    "Attribution-NonCommercial",
    "Anyone may reuse and adapt it for non-commercial purposes, with credit." + CC_NOTE,
  ),
  license(
    "by-nc-sa",
    "Attribution-NonCommercial-ShareAlike",
    "Non-commercial reuse and adaptation with credit, and adapted versions under the same license." +
      CC_NOTE,
  ),
  license(
    "by-nc-nd",
    "Attribution-NonCommercial-NoDerivatives",
    "The most restrictive CC license: share it unchanged, with credit, for non-commercial purposes only." +
      CC_NOTE,
  ),
  {
    uri: `${CC}publicdomain/zero/1.0/`,
    label: "CC0 1.0: Public Domain Dedication",
    group: "Creative Commons",
    meaning:
      "The rights-holder gives up all rights: anyone may use it for anything, no credit needed." +
      CC_NOTE,
    page: `${CC}publicdomain/zero/1.0/`,
  },
  {
    uri: `${CC}publicdomain/mark/1.0/`,
    label: "Public Domain Mark 1.0",
    group: "Creative Commons",
    meaning:
      "Marks a work as free of known copyright everywhere in the world, such as very old works.",
    page: `${CC}publicdomain/mark/1.0/`,
  },
]);

export const RIGHTS_HELP =
  "Choose what the public may do with this record's content. Not sure yet? Choose Copyright Not Evaluated (CNE).";

/** The choice with this URI, if it is one. */
export function rightsChoice(uri: string): RightsChoice | undefined {
  return RIGHTS_CHOICES.find((c) => c.uri === uri);
}

/** The choices a site offers: all but the hidden ones. */
export function offeredRights(hidden: readonly string[]): readonly RightsChoice[] {
  const off = new Set(hidden);
  return RIGHTS_CHOICES.filter((c) => !off.has(c.uri));
}

/**
 * The pick list's options: the site's offered choices. The record's current
 * value always stays, even when the site hides it or it isn't on the list
 * (an older record), so opening and saving the record doesn't lose it.
 */
export function rightsOptions(
  current: string,
  hidden: readonly string[] = [],
): readonly { id: string; label: string }[] {
  const offered = offeredRights(hidden);
  const options = [
    { id: "", label: "None chosen" },
    ...offered.map((c) => ({ id: c.uri, label: c.label })),
  ];
  if (current !== "" && !offered.some((c) => c.uri === current)) {
    const known = rightsChoice(current);
    options.push(
      known === undefined
        ? { id: current, label: `Other: ${current}` }
        : { id: current, label: `${known.label} (hidden on this site)` },
    );
  }
  return options;
}
