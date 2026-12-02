/**
 * The rights statements and licenses a record can have, for the record
 * editor's rights pick list: the 12 rightsstatements.org statements, then the
 * Creative Commons licenses and public domain tools. The same list, in the
 * same order and with the same canonical URIs, as core's `RIGHTS_TERMS`
 * (packages/core/src/rights.ts, D-011); rightsChoices.test.ts holds the two
 * together. The admin can't import core (it uses Node), so it is copied here.
 */
export interface RightsChoice {
  /** The canonical URI, the value stored in the record. */
  readonly uri: string;
  /** What the pick list shows. */
  readonly label: string;
  readonly group: "rightsstatements.org" | "Creative Commons";
}

const RS = "http://rightsstatements.org/vocab/";
const CC = "https://creativecommons.org/";

function statement(code: string, name: string): RightsChoice {
  return { uri: `${RS}${code}/1.0/`, label: `${name} (${code})`, group: "rightsstatements.org" };
}

function license(code: string, name: string): RightsChoice {
  return {
    uri: `${CC}licenses/${code}/4.0/`,
    label: `CC ${code.toUpperCase()} 4.0: ${name}`,
    group: "Creative Commons",
  };
}

export const RIGHTS_CHOICES: readonly RightsChoice[] = Object.freeze([
  statement("InC", "In Copyright"),
  statement("InC-OW-EU", "In Copyright - EU Orphan Work"),
  statement("InC-EDU", "In Copyright - Educational Use Permitted"),
  statement("InC-NC", "In Copyright - Non-Commercial Use Permitted"),
  statement("InC-RUU", "In Copyright - Rights-holder(s) Unlocatable or Unidentifiable"),
  statement("NoC-CR", "No Copyright - Contractual Restrictions"),
  statement("NoC-NC", "No Copyright - Non-Commercial Use Only"),
  statement("NoC-OKLR", "No Copyright - Other Known Legal Restrictions"),
  statement("NoC-US", "No Copyright - United States"),
  statement("CNE", "Copyright Not Evaluated"),
  statement("UND", "Copyright Undetermined"),
  statement("NKC", "No Known Copyright"),
  license("by", "Attribution"),
  license("by-sa", "Attribution-ShareAlike"),
  license("by-nd", "Attribution-NoDerivatives"),
  license("by-nc", "Attribution-NonCommercial"),
  license("by-nc-sa", "Attribution-NonCommercial-ShareAlike"),
  license("by-nc-nd", "Attribution-NonCommercial-NoDerivatives"),
  {
    uri: `${CC}publicdomain/zero/1.0/`,
    label: "CC0 1.0: Public Domain Dedication",
    group: "Creative Commons",
  },
  {
    uri: `${CC}publicdomain/mark/1.0/`,
    label: "Public Domain Mark 1.0",
    group: "Creative Commons",
  },
]);

export const RIGHTS_HELP =
  "Choose what the public may do with this record's content. Not sure yet? Choose Copyright Not Evaluated (CNE).";

/**
 * The pick list's options. A stored value that isn't on the list (an older
 * record) stays as its own option, so opening and saving the record doesn't
 * lose it; the server says what is wrong with it.
 */
export function rightsOptions(current: string): readonly { id: string; label: string }[] {
  const options = [
    { id: "", label: "None chosen" },
    ...RIGHTS_CHOICES.map((c) => ({ id: c.uri, label: c.label })),
  ];
  if (current !== "" && !RIGHTS_CHOICES.some((c) => c.uri === current)) {
    options.push({ id: current, label: `Other: ${current}` });
  }
  return options;
}
