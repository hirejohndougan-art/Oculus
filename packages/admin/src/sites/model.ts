/** What `/api/managed-sites` answers (S-3340, S-3350), and its refusals in words. */
import { ApiError, problemText } from "../api";
import { t } from "../i18n";
import { PUBLIC_PATHS_KEY } from "../settings/SitePublicPath";
import { issuesOf } from "../settings/templateForm";

export interface SiteDeletion {
  readonly state: "asked" | "trash" | "refused";
  readonly reason: string;
  readonly askedBy: string;
  readonly askedAt: string;
  readonly decidedBy: string | null;
  readonly decidedAt: string | null;
  readonly trashedAt: string | null;
  readonly keptUntil: string | null;
}

export interface ManagedSite {
  readonly siteId: string;
  readonly name: string;
  readonly publicPath: string | null;
  readonly access: "open" | "password" | "restricted";
  readonly records: number;
  readonly managers: readonly string[];
  readonly manages: boolean;
  readonly deletion: SiteDeletion | null;
}

export interface ManagedSites {
  readonly systemManager: boolean;
  readonly mayCreate: boolean;
  readonly trashDays: number;
  readonly sites: readonly ManagedSite[];
  /** `<admin address>/`, or null when this install serves no sites at a path. */
  readonly base: string | null;
  readonly fixed: readonly { readonly name: string; readonly siteId: string }[];
}

/** Under the addresses' key, so a changed address reads this again too. */
export const MANAGED_SITES_KEY = [...PUBLIC_PATHS_KEY, "managed"] as const;

const REASONS: Readonly<Record<string, () => string>> = {
  name_differs: () => t("sites.no.name_differs"),
  invalid_reason: () => t("sites.no.invalid_reason"),
  last_site: () => t("sites.no.last_site"),
  loans_open: () => t("sites.no.loans_open"),
  shared_elsewhere: () => t("sites.no.shared_elsewhere"),
  used_elsewhere: () => t("sites.no.used_elsewhere"),
  gifts_elsewhere: () => t("sites.no.gifts_elsewhere"),
  on_portal: () => t("sites.no.on_portal"),
  already_asked: () => t("sites.no.already_asked"),
  not_asked: () => t("sites.no.not_asked"),
  not_in_trash: () => t("sites.no.not_in_trash"),
};

/** Every reason a change was refused, each a sentence. */
export function whyNot(error: unknown): readonly string[] {
  if (error instanceof ApiError) {
    if (error.code === "not_permitted") return [t("sites.not_yours")];
    if (error.code === "not_found") return [t("sites.no.gone")];
    const lines = issuesOf(error.body).map((i) => REASONS[i.code]?.() ?? i.message);
    if (lines.length > 0) return lines;
  }
  return [problemText(error)];
}
