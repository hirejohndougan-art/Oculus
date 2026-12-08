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
}

function entry(key: string, label: string, segment: string): WizardEntry {
  return Object.freeze({
    key,
    label,
    path: (siteId: string, draftId?: string) =>
      `/sites/${siteId}/wizards/${segment}${
        draftId === undefined ? "" : `?draft=${encodeURIComponent(draftId)}`
      }`,
  });
}

export const WIZARDS: readonly WizardEntry[] = Object.freeze([
  // T-138g: a person, family or organization records can name.
  entry("add-person", "Add a person", "add-person"),
  // T-180: the everyday cataloguing wizard.
  entry("add-item", "Catalog an item", "add-item"),
  // T-184: a loan out.
  entry("add-loan", "Lend an item", "add-loan"),
  // T-187: invite someone or give a role.
  entry("add-team-member", "Add a team member", "add-team-member"),
]);

export function wizardEntry(key: string): WizardEntry | undefined {
  return WIZARDS.find((w) => w.key === key);
}

/** For tests and the wizards built on this: an entry made the same way. */
export const makeWizardEntry = entry;
