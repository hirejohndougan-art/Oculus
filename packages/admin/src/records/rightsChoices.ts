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
import { t } from "../i18n";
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
    label: t("admin.records.rights_choices.cc_code_4_0_name", { code: code.toUpperCase(), name }),
    group: "Creative Commons",
    meaning,
    page: `${CC}licenses/${code}/4.0/`,
  };
}

const CC_NOTE = () => ` ${t("admin.records.rights_choices.only_for_work_the_organization_owns")}`;

export const RIGHTS_CHOICES = (): readonly RightsChoice[] =>
  Object.freeze([
    statement(
      "InC",
      t("admin.records.rights_choices.in_copyright"),
      t("admin.records.rights_choices.still_under_copyright_the_public_needs"),
    ),
    statement(
      "InC-OW-EU",
      t("admin.records.rights_choices.in_copyright_eu_orphan_work"),
      t("admin.records.rights_choices.a_european_union_legal_status_for"),
    ),
    statement(
      "InC-EDU",
      t("admin.records.rights_choices.in_copyright_educational_use_permitted"),
      t("admin.records.rights_choices.under_copyright_but_the_rights_holder"),
    ),
    statement(
      "InC-NC",
      t("admin.records.rights_choices.in_copyright_non_commercial_use_permitted"),
      t("admin.records.rights_choices.under_copyright_but_the_rights_holder_2"),
    ),
    statement(
      "InC-RUU",
      t("admin.records.rights_choices.in_copyright_rights_holder_s_unlocatable"),
      t("admin.records.rights_choices.under_copyright_but_after_a_real"),
    ),
    statement(
      "NoC-CR",
      t("admin.records.rights_choices.no_copyright_contractual_restrictions"),
      t("admin.records.rights_choices.not_under_copyright_but_an_agreement"),
    ),
    statement(
      "NoC-NC",
      t("admin.records.rights_choices.no_copyright_non_commercial_use_only"),
      t("admin.records.rights_choices.not_under_copyright_but_because_of"),
    ),
    statement(
      "NoC-OKLR",
      t("admin.records.rights_choices.no_copyright_other_known_legal_restrictions"),
      t("admin.records.rights_choices.not_under_copyright_but_another_law"),
    ),
    statement(
      "NoC-US",
      t("admin.records.rights_choices.no_copyright_united_states"),
      t("admin.records.rights_choices.in_the_public_domain_in_the"),
    ),
    statement(
      "CNE",
      t("admin.records.rights_choices.copyright_not_evaluated"),
      t("admin.records.rights_choices.nobody_has_checked_the_copyright_yet"),
    ),
    statement(
      "UND",
      t("admin.records.rights_choices.copyright_undetermined"),
      t("admin.records.rights_choices.it_was_looked_into_but_the"),
    ),
    statement(
      "NKC",
      t("admin.records.rights_choices.no_known_copyright"),
      t("admin.records.rights_choices.probably_free_of_copyright_but_that"),
    ),
    license(
      "by",
      t("admin.records.rights_choices.attribution"),
      t("admin.records.rights_choices.anyone_may_reuse_adapt_and_share") + CC_NOTE(),
    ),
    license(
      "by-sa",
      "Attribution-ShareAlike",
      t("admin.records.rights_choices.like_cc_by_and_anything_made") + CC_NOTE(),
    ),
    license(
      "by-nd",
      "Attribution-NoDerivatives",
      t("admin.records.rights_choices.anyone_may_share_it_unchanged_even") + CC_NOTE(),
    ),
    license(
      "by-nc",
      "Attribution-NonCommercial",
      t("admin.records.rights_choices.anyone_may_reuse_and_adapt_it") + CC_NOTE(),
    ),
    license(
      "by-nc-sa",
      "Attribution-NonCommercial-ShareAlike",
      t("admin.records.rights_choices.non_commercial_reuse_and_adaptation_with") + CC_NOTE(),
    ),
    license(
      "by-nc-nd",
      "Attribution-NonCommercial-NoDerivatives",
      t("admin.records.rights_choices.the_most_restrictive_cc_license_share") + CC_NOTE(),
    ),
    {
      uri: `${CC}publicdomain/zero/1.0/`,
      get label() {
        return t("admin.records.rights_choices.cc0_1_0_public_domain_dedication");
      },
      group: "Creative Commons",
      get meaning() {
        return t("admin.records.rights_choices.the_rights_holder_gives_up_all") + CC_NOTE();
      },
      page: `${CC}publicdomain/zero/1.0/`,
    },
    {
      uri: `${CC}publicdomain/mark/1.0/`,
      get label() {
        return t("admin.records.rights_choices.public_domain_mark_1_0");
      },
      group: "Creative Commons",
      get meaning() {
        return t("admin.records.rights_choices.marks_a_work_as_free_of");
      },
      page: `${CC}publicdomain/mark/1.0/`,
    },
  ]);

export const RIGHTS_HELP = () => t("admin.records.rights_choices.choose_what_the_public_may_do");

/** The choice with this URI, if it is one. */
export function rightsChoice(uri: string): RightsChoice | undefined {
  return RIGHTS_CHOICES().find((c) => c.uri === uri);
}

/** The choices a site offers: all but the hidden ones. */
export function offeredRights(hidden: readonly string[]): readonly RightsChoice[] {
  const off = new Set(hidden);
  return RIGHTS_CHOICES().filter((c) => !off.has(c.uri));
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
    { id: "", label: t("admin.records.rights_choices.none_chosen") },
    ...offered.map((c) => ({ id: c.uri, label: c.label })),
  ];
  if (current !== "" && !offered.some((c) => c.uri === current)) {
    const known = rightsChoice(current);
    options.push(
      known === undefined
        ? { id: current, label: t("admin.records.rights_choices.other_current", { current }) }
        : {
            id: current,
            label: t("admin.records.rights_choices.known_hidden_on_this_site", {
              known: known.label,
            }),
          },
    );
  }
  return options;
}
