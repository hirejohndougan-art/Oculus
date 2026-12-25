/**
 * The features the legal pages' starter wording depends on, as the Pages
 * tab and the site setup list them (T-102, D-213). The wording itself is in
 * core (legal-starter-words.ts, T-205b), since a new site starts with it.
 */
import type { LegalFeature } from "@oculus/core/legal-starter-words";
import { legalPage } from "@oculus/core/starter-site";
import { t as tr } from "../i18n";
import type { LEGAL_PAGES, SitePage } from "./types";

/**
 * A legal page as a site gets it (T-205b): a draft in the page builder, its
 * text one locked box, with the starter wording or (`starter` false) none.
 */
export function newLegalPage(
  legal: (typeof LEGAL_PAGES)[number],
  id: string,
  features: ReadonlySet<LegalFeature>,
  starter = true,
): SitePage {
  const page = { id, title: legal.title, address: legal.address };
  // core's page, whose blocks the admin's types.ts mirrors.
  return legalPage(page, legal.kind, features, { starter }) as unknown as SitePage;
}

export {
  allStarterBlocks,
  bracketsIn,
  legalStarterBlocks,
  starterFeatures,
  starterPlaceholders,
  type LegalFeature,
  type LegalKind,
} from "@oculus/core/legal-starter-words";

export const LEGAL_FEATURES: readonly { readonly id: LegalFeature; readonly label: string }[] = [
  {
    id: "password",
    get label() {
      return tr("admin.sitedesign.legal_starters.feature_password");
    },
  },
  {
    id: "popups",
    get label() {
      return tr("admin.sitedesign.legal_starters.feature_popups");
    },
  },
  {
    id: "maps",
    get label() {
      return tr("admin.sitedesign.legal_starters.feature_maps");
    },
  },
  {
    id: "forms",
    // Item messages are such a form (T-196c5): every public site offers them.
    get label() {
      return tr("admin.sitedesign.legal_starters.feature_forms");
    },
  },
  {
    id: "deedForm",
    get label() {
      return tr("admin.sitedesign.legal_starters.feature_deedform");
    },
  },
];
