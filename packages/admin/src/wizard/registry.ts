/**
 * The wizards the admin offers (T-179, D-385), by the key their unfinished
 * drafts are kept under: what each is called and where it opens. A wizard
 * is added here when it is built (T-138g's "Add a person", T-180 to T-191).
 */
import { t } from "../i18n";

/** The screens wizards are on, by area (S-931c). `item` is an item's own page. */
export type WizardHome =
  | "items"
  | "item"
  | "people"
  | "donations"
  | "deeds"
  | "deed-forms"
  | "loans"
  | "intakes"
  | "exits"
  | "deaccessions"
  | "moves"
  | "import"
  | "team";

export interface WizardEntry {
  readonly key: string;
  /** What the person does with it, as a button reads ("Add a person"). */
  readonly label: string;
  /** Its address on a site, picking up `draftId` when given. */
  readonly path: (siteId: string, draftId?: string) => string;
  /**
   * The screens it is on (S-931c): each shows a way to start it and the
   * person's own unfinished ones. Never empty for a wizard in `WIZARDS`: the
   * Wizards page only lists drafts, so one without a screen couldn't be started.
   */
  readonly homes: readonly WizardHome[];
  /** The artifact icons (T-124j) shown in the header of every step: up to three, as decoration. */
  readonly icons: readonly string[];
}

function entry(
  key: string,
  label: string,
  segment: string,
  icons: readonly string[] = [],
  homes: readonly WizardHome[] = [],
): WizardEntry {
  return Object.freeze({
    key,
    label,
    icons,
    homes,
    path: (siteId: string, draftId?: string) =>
      `/sites/${siteId}/wizards/${segment}${
        draftId === undefined ? "" : `?draft=${encodeURIComponent(draftId)}`
      }`,
  });
}

export const WIZARDS = (): readonly WizardEntry[] =>
  Object.freeze([
    // T-186: a spreadsheet into records, or changes to records.
    entry(
      "import-spreadsheet",
      t("admin.wizard.registry.import_a_spreadsheet"),
      "import-spreadsheet",
      ["catalog-card", "archive-box", "quill-pen"],
      ["import"],
    ),
    // T-138g: a person, family or organization records can name.
    entry(
      "add-person",
      t("admin.wizard.registry.add_a_person"),
      "add-person",
      ["id-badge", "quill-pen", "cabinet-card"],
      ["people"],
    ),
    // T-180: the everyday cataloguing wizard.
    entry(
      "add-item",
      t("admin.wizard.registry.catalog_an_item"),
      "add-item",
      ["catalog-card", "photograph", "letter"],
      ["items"],
    ),
    // T-184: a loan out.
    entry(
      "add-loan",
      t("admin.wizard.registry.lend_an_item"),
      "add-loan",
      ["archive-box", "shipping-label", "wax-seal"],
      ["loans", "item"],
    ),
    // T-185: a loan in.
    entry(
      "add-borrow",
      t("admin.wizard.registry.borrow_an_item"),
      "add-borrow",
      ["archive-box", "shipping-label", "wax-seal"],
      ["loans"],
    ),
    // S-472: a loan's items leaving, and going back with a condition check.
    entry(
      "loan-send",
      t("admin.wizard.registry.send_out_a_loan"),
      "loan-send",
      ["archive-box", "shipping-label", "magnifier"],
      ["loans"],
    ),
    // S-474: borrowed items arriving, with their intake.
    entry(
      "loan-receive",
      t("admin.wizard.registry.receive_borrowed_items"),
      "loan-receive",
      ["archive-box", "magnifier", "shipping-label"],
      ["loans"],
    ),
    entry(
      "loan-return",
      t("admin.wizard.registry.return_a_loan"),
      "loan-return",
      ["archive-box", "magnifier", "catalog-card"],
      ["loans"],
    ),
    // T-181: work through records that need something.
    entry(
      "reconcile",
      t("admin.wizard.registry.file_records_that_need_sorting"),
      "reconcile",
      ["catalog-card", "archive-box", "magnifier"],
      ["items"],
    ),
    // T-191: the Spectrum procedures for things coming in and going out.
    entry(
      "add-object-entry",
      t("admin.wizard.registry.object_entry"),
      "add-object-entry",
      ["archive-box", "shipping-label", "catalog-card"],
      ["intakes"],
    ),
    entry(
      "add-object-exit",
      t("admin.wizard.registry.object_exit"),
      "add-object-exit",
      ["archive-box", "shipping-label", "wax-seal"],
      ["exits"],
    ),
    // S-475: the other two of T-191's procedures, moving objects and deaccession.
    entry(
      "move-objects",
      t("admin.wizard.registry.move_objects"),
      "move-objects",
      ["archive-box", "shipping-label", "magnifier"],
      ["item", "moves"],
    ),
    entry(
      "deaccession",
      t("admin.wizard.registry.deaccession_an_item"),
      "deaccession",
      ["wax-seal", "catalog-card", "archive-box"],
      ["item", "deaccessions"],
    ),
    // T-182: someone brought something in.
    entry(
      "add-donation",
      t("admin.wizard.registry.log_a_donation"),
      "add-donation",
      ["archive-box", "catalog-card", "wax-seal"],
      ["donations", "deeds"],
    ),
    // T-183: an accession to a signed deed.
    entry(
      "deed-of-gift",
      t("admin.wizard.registry.get_a_deed_of_gift_signed"),
      "deed-of-gift",
      ["wax-seal", "quill-pen", "archive-box"],
      ["deeds", "donations"],
    ),
    // T-188: a deed of gift form from a starter or a copy.
    entry(
      "add-deed-form",
      t("admin.wizard.registry.make_a_deed_of_gift_form"),
      "add-deed-form",
      ["wax-seal", "quill-pen", "letter"],
      ["deed-forms"],
    ),
    // T-187: invite someone or give a role.
    entry(
      "add-team-member",
      t("admin.wizard.registry.add_a_team_member"),
      "add-team-member",
      ["invitation", "key", "id-badge"],
      ["team"],
    ),
  ]);

/** The wizards on one screen, in the registry's order (S-931c). */
export function wizardsAt(home: WizardHome): readonly WizardEntry[] {
  return WIZARDS().filter((w) => w.homes.includes(home));
}

export function wizardEntry(key: string): WizardEntry | undefined {
  return WIZARDS().find((w) => w.key === key);
}

/** For tests and the wizards built on this: an entry made the same way. */
export const makeWizardEntry = entry;
