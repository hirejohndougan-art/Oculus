/**
 * The wizards the admin offers (T-179, D-385), by the key their unfinished
 * drafts are kept under: what each is called and where it opens. A wizard
 * is added here when it is built (T-138g's "Add a person", T-180 to T-191).
 */
export interface WizardEntry {
  readonly key: string;
  /** What the person does with it, as a button reads ("Add a person"). */
  readonly label: string;
  /** Its address on a site, picking up `draftId` when given. */
  readonly path: (siteId: string, draftId?: string) => string;
  /** The artifact icons (T-124j) shown in the header of every step: up to three, as decoration. */
  readonly icons: readonly string[];
}

function entry(
  key: string,
  label: string,
  segment: string,
  icons: readonly string[] = [],
): WizardEntry {
  return Object.freeze({
    key,
    label,
    icons,
    path: (siteId: string, draftId?: string) =>
      `/sites/${siteId}/wizards/${segment}${
        draftId === undefined ? "" : `?draft=${encodeURIComponent(draftId)}`
      }`,
  });
}

export const WIZARDS: readonly WizardEntry[] = Object.freeze([
  // T-186: a spreadsheet into records, or changes to records.
  entry("import-spreadsheet", "Import a spreadsheet", "import-spreadsheet", [
    "catalog-card",
    "archive-box",
    "quill-pen",
  ]),
  // T-138g: a person, family or organization records can name.
  entry("add-person", "Add a person", "add-person", ["id-badge", "quill-pen", "cabinet-card"]),
  // T-180: the everyday cataloguing wizard.
  entry("add-item", "Catalog an item", "add-item", ["catalog-card", "photograph", "letter"]),
  // T-184: a loan out.
  entry("add-loan", "Lend an item", "add-loan", ["archive-box", "shipping-label", "wax-seal"]),
  // S-472: a loan's items leaving, and going back with a condition check.
  entry("loan-send", "Send out a loan", "loan-send", [
    "archive-box",
    "shipping-label",
    "magnifier",
  ]),
  entry("loan-return", "Return a loan", "loan-return", [
    "archive-box",
    "magnifier",
    "catalog-card",
  ]),
  // T-185: a loan in.
  entry("add-borrow", "Borrow an item", "add-borrow", [
    "archive-box",
    "shipping-label",
    "wax-seal",
  ]),
  // S-474: borrowed items arriving, with their intake.
  entry("loan-receive", "Receive borrowed items", "loan-receive", [
    "archive-box",
    "magnifier",
    "shipping-label",
  ]),
  // T-181: work through records that need something.
  entry("reconcile", "File records that need sorting", "reconcile", [
    "catalog-card",
    "archive-box",
    "magnifier",
  ]),
  // T-191: the Spectrum procedures for things coming in and going out.
  entry("add-object-entry", "Object entry", "add-object-entry", [
    "archive-box",
    "shipping-label",
    "catalog-card",
  ]),
  entry("add-object-exit", "Object exit", "add-object-exit", [
    "archive-box",
    "shipping-label",
    "wax-seal",
  ]),
  // S-475: the other two of T-191's procedures, moving objects and deaccession.
  entry("move-objects", "Move objects", "move-objects", [
    "archive-box",
    "shipping-label",
    "magnifier",
  ]),
  entry("deaccession", "Deaccession an item", "deaccession", [
    "wax-seal",
    "catalog-card",
    "archive-box",
  ]),
  // T-182: someone brought something in.
  entry("add-donation", "Log a donation", "add-donation", [
    "archive-box",
    "catalog-card",
    "wax-seal",
  ]),
  // T-183: an accession to a signed deed.
  entry("deed-of-gift", "Get a deed of gift signed", "deed-of-gift", [
    "wax-seal",
    "quill-pen",
    "archive-box",
  ]),
  // T-188: a deed of gift form from a starter or a copy.
  entry("add-deed-form", "Make a deed of gift form", "add-deed-form", [
    "wax-seal",
    "quill-pen",
    "letter",
  ]),
  // T-187: invite someone or give a role.
  entry("add-team-member", "Add a team member", "add-team-member", [
    "invitation",
    "key",
    "id-badge",
  ]),
]);

export function wizardEntry(key: string): WizardEntry | undefined {
  return WIZARDS.find((w) => w.key === key);
}

/** For tests and the wizards built on this: an entry made the same way. */
export const makeWizardEntry = entry;
