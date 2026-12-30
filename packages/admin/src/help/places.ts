/**
 * Which topic goes with which page of Oculus (S-3320): the first line that
 * matches a page's address. A line for system managers (their guides are
 * only theirs) is passed over for everyone else.
 */

/** What is shown for a page no line has. */
export const GENERAL = "staff/signing-in-and-cataloging#finding-your-way-around";

const CATALOG = "staff/signing-in-and-cataloging";
const CARE = "staff/collections-care";
const GIFTS = "staff/accessions-donors-and-deeds";
const DESIGN = "staff/the-public-site-design";
const PUBLISH = "staff/publishing-review-and-history";
const site = (rest: string) => new RegExp(`^/sites/[^/]+/${rest}(?:/|$)`, "u");
const page = (rest: string) => new RegExp(`^/${rest}(?:/|$)`, "u");

export const PLACES: readonly (readonly [RegExp, string])[] = [
  // Items
  [/^\/sites\/[^/]+\/?$/u, `${CATALOG}#finding-records`],
  [site("home"), GENERAL],
  [site("review"), `${PUBLISH}#the-review-step`],
  [site("(?:records|capture|wizards/add-item)"), `${CATALOG}#cataloging-a-record`],
  [site("(?:batch-upload|photo-tagging)"), `${CATALOG}#adding-photos-scans-and-other-files`],
  [site("(?:shared|showings)"), `${PUBLISH}#sharing-an-item-with-another-site`],
  [site("import-ead"), "staff/finding-aids-ead#importing-a-finding-aid"],
  [site("import-pastperfect"), "staff/moving-from-pastperfect"],
  [site("collections/[^/]+"), "staff/collections#a-collections-tree"],
  [site("collections"), "staff/collections#the-list"],
  // Storage and care
  [page("storage/care-due"), `${GIFTS}#treatments-and-valuations-due-a-second-look`],
  [page("storage"), `${CARE}#rooms-shelves-and-boxes`],
  [site("(?:move-by-scanning|wizards/move-objects)"), `${CARE}#rooms-shelves-and-boxes`],
  [site("inventories/missing"), "staff/inventory-checks#printing-what-is-missing"],
  [site("inventories/[^/]+"), "staff/inventory-checks#marking-what-you-find"],
  [site("inventories"), "staff/inventory-checks#starting-one"],
  [site("care"), `${CARE}#care-that-repeats`],
  [site("emergency"), `${CARE}#emergencies-the-plan-and-what-to-save-first`],
  [site("incidents"), `${CARE}#damage-loss-and-theft`],
  [site("planning"), "staff/plans-reviews-and-audits"],
  // Gifts, donors and loans
  [site("wizards/(?:add-loan|loan-[a-z]+|add-borrow)"), `${GIFTS}#loans`],
  [site("wizards/(?:add-deed-form|deed-of-gift)"), `${GIFTS}#deeds-of-gift`],
  [site("wizards/add-donation"), `${GIFTS}#accessions`],
  [site("wizards/add-object-e[a-z]+"), `${GIFTS}#things-that-come-in-and-go-out`],
  [page("accessions/[^/]+/deed"), `${GIFTS}#deeds-of-gift`],
  [page("accessions"), `${GIFTS}#accessions`],
  [page("(?:deeds|donor-links|signed-forms|deed-templates)"), `${GIFTS}#deeds-of-gift`],
  [page("donors"), `${GIFTS}#donors`],
  [page("loans"), `${GIFTS}#loans`],
  [page("(?:intakes|exits)"), `${GIFTS}#things-that-come-in-and-go-out`],
  [site("rights"), "staff/rights-and-copies#rights-and-licenses"],
  [site("copy-requests"), "staff/rights-and-copies#requests-for-copies"],
  // The public site
  [
    site("design/(?:pages/[^/]+|exhibits/[^/]+/header|headers-footers/[^/]+)/builder"),
    "staff/the-page-builder#building-a-page",
  ],
  [site("design/exhibits"), `${DESIGN}#exhibits`],
  [site("design/(?:pages?|field-display)"), `${DESIGN}#pages`],
  [site("design/menus"), `${DESIGN}#menus`],
  [site("design/theme(?:-settings|s)?"), `${DESIGN}#themes-and-theme-settings`],
  [site("design/(?:headers?-footers?)"), `${DESIGN}#headers-and-footers`],
  [site("design/media"), `${DESIGN}#pictures`],
  [site("design/redirects"), `${DESIGN}#redirects`],
  [site("design/broken-links"), `${DESIGN}#broken-links`],
  [site("design/publish"), `${DESIGN}#drafts-then-publish`],
  [site("design"), `${DESIGN}#seeing-the-site`],
  [site("settings/partners"), "admin/sites#partner-collections"],
  [site("(?:settings|setup)"), `${DESIGN}#site-settings-who-can-see-the-public-site`],
  [site("people"), "staff/people-on-the-site"],
  [site("transcriptions/handwriting"), "admin/reading-handwriting"],
  // The person's own
  [page("my-profile"), "staff/people-on-the-site#their-own-profile"],
  [page("notifications"), "staff/notifications"],
  [page("two-step"), `${CATALOG}#your-account`],
  [page("(?:connect-claude|claude-connections)"), "staff/working-with-claude"],
  // Settings, and who may do what
  [page("(?:people|site-people)"), "admin/people#inviting-people"],
  [page("(?:roles|settings/(?:roles|new-role))"), "admin/people#custom-roles"],
  [page("audit"), "admin/people#the-audit-trail"],
  [page("audit"), `${PUBLISH}#history-seeing-and-undoing-changes`],
  [page("deleted-records"), `${PUBLISH}#history-seeing-and-undoing-changes`],
  [page("settings/(?:sites|site-setup|portal)"), "admin/sites#what-a-site-is"],
  [page("settings/backups"), "staff/backups#making-backups-on-a-schedule"],
  [page("settings/updates"), "admin/updates#system-settings--updates"],
  [page("settings/publishing"), `${PUBLISH}#the-review-step`],
  [page("settings/finding-aids"), "staff/finding-aids-ead#exporting-a-finding-aid"],
  [
    page("settings/(?:claude|problems|health|setup)"),
    "admin/claude-and-problems#the-problems-list",
  ],
  [page("settings/sign-in"), "admin/settings#two-step-methods"],
  [page("settings/files"), "admin/scanning#what-the-system-manager-sees"],
  [page("settings/removed-files"), "admin/files-and-fixity#removing-files"],
  [page("settings/fixity"), "admin/files-and-fixity#what-checks-files-today"],
  [
    page("settings/preservation-settings"),
    "admin/files-and-fixity#preservation-settings-on-one-page",
  ],
  [page("settings/preservation"), "admin/files-and-fixity#formats-at-risk-and-checking-copies"],
  [
    page("settings/(?:bags|archivematica)"),
    "admin/files-and-fixity#bags-for-an-offsite-copy-or-another-preservation-system",
  ],
  [page("settings/storage-health"), "admin/files-and-fixity#storage-health"],
  [page("settings/offsite"), "admin/files-and-fixity#off-site-copies"],
  [page("settings/page-text"), "admin/files-and-fixity#page-text"],
];

/** The topic for a page's address. */
export function topicFor(pathname: string, manager: boolean): string {
  return (
    PLACES.find(
      ([where, topic]) => (manager || topic.startsWith("staff/")) && where.test(pathname),
    )?.[1] ?? GENERAL
  );
}

/**
 * Kept with each step in the browser's history while help is open: how far
 * into help it is, and the page help was opened from.
 */
export interface HelpStep {
  readonly helpStep: number;
  readonly helpFrom: string;
}

/** For opening the full help from a page: closing it comes back here. */
export const firstStep = (from: {
  readonly pathname: string;
  readonly search: string;
}): HelpStep => ({ helpStep: 0, helpFrom: `${from.pathname}${from.search}` });

/** The help screen's address for a topic. */
export const helpPath = (topic: string): string => `/help?topic=${encodeURIComponent(topic)}`;
