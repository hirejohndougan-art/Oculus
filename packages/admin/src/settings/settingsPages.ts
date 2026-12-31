/**
 * System settings' pages, by the groups the settings' tabs show them in
 * (T-204h's groups, S-3080's tabs). Every page keeps its address. The tabs add
 * what isn't a system setting to them: the person's own
 * account, people, and the site they work on (SettingsList.tsx).
 */
import { t } from "../i18n";

export interface SettingsPage {
  /** The page's address under /settings/. */
  readonly path: string;
  readonly label: () => string;
  /** Other addresses that are this page's (a new one, one being edited). */
  readonly also?: readonly string[];
}

export interface SettingsCategory {
  readonly id: string;
  readonly label: () => string;
  readonly pages: readonly SettingsPage[];
}

export const SETTINGS_CATEGORIES: readonly SettingsCategory[] = [
  {
    id: "people",
    label: () => t("settings.category.people"),
    pages: [
      { path: "roles", label: () => t("admin.settings.settings.custom_roles"), also: ["new-role"] },
      { path: "sign-in", label: () => t("admin.settings.settings.sign_in_rules") },
      { path: "api-keys", label: () => t("admin.settings.settings.api_keys") },
      { path: "sync-links", label: () => t("settings.tab.sync_links") },
      { path: "claude", label: () => t("admin.settings.settings.claude") },
      { path: "nagpra", label: () => t("nagpra.settings.tab") },
    ],
  },
  {
    id: "sites",
    label: () => t("settings.category.all_sites"),
    pages: [
      { path: "sites", label: () => t("admin.settings.settings.sites"), also: ["site-setup"] },
      { path: "publishing", label: () => t("admin.settings.settings.publishing") },
      { path: "portal", label: () => t("settings.tab.portal") },
      { path: "maps", label: () => t("admin.settings.settings.maps") },
      { path: "finding-aids", label: () => t("admin.settings.settings.finding_aids") },
      { path: "printed-fonts", label: () => t("printed_fonts.tab") },
      { path: "languages", label: () => t("admin.settings.translations.tab") },
    ],
  },
  {
    id: "records",
    label: () => t("settings.category.records"),
    pages: [
      {
        path: "templates",
        label: () => t("admin.settings.settings.templates"),
        also: ["new-template"],
      },
      {
        path: "record-types",
        label: () => t("admin.settings.settings.record_types"),
        also: ["new-record-type"],
      },
      {
        path: "identifier-types",
        label: () => t("admin.settings.settings.id_numbers"),
        also: ["new-identifier-type"],
      },
      { path: "relationship-types", label: () => t("admin.settings.settings.relationships") },
      { path: "work-stages", label: () => t("stages.settings_tab") },
      { path: "profiles", label: () => t("admin.settings.profiles.tab") },
      { path: "omeka-import", label: () => t("omeka_import.tab") },
      { path: "newspaper-import", label: () => t("newspaper_import.tab") },
    ],
  },
  {
    id: "files",
    label: () => t("settings.category.safekeeping"),
    pages: [
      { path: "files", label: () => t("admin.settings.settings.virus_scanning") },
      { path: "removed-files", label: () => t("admin.settings.settings.removed_files") },
      { path: "page-text", label: () => t("settings.tab.page_text") },
      { path: "storage-health", label: () => t("storage_health.tab") },
      { path: "preservation-settings", label: () => t("preservation_settings.tab") },
      { path: "preservation", label: () => t("preservation.formats.tab") },
      { path: "fixity", label: () => t("preservation.fixity.tab") },
      { path: "bags", label: () => t("preservation.bags.tab") },
      { path: "offsite", label: () => t("offsite.tab") },
      { path: "archivematica", label: () => t("preservation.archivematica.tab") },
    ],
  },
  // On the first row by itself, marked when one is ready (S-3640).
  {
    id: "updates",
    label: () => t("admin.settings.settings.updates"),
    pages: [{ path: "updates", label: () => t("admin.settings.settings.updates") }],
  },
  {
    id: "system",
    label: () => t("settings.category.system"),
    pages: [
      {
        path: "health",
        label: () => t("admin.settings.settings.health"),
        // "Check my setup" and Problems are on it (S-3150).
        also: ["setup", "problems"],
      },
      { path: "sync-conflicts", label: () => t("settings.tab.sync_conflicts") },
      { path: "backups", label: () => t("admin.settings.settings.backups") },
      { path: "time-zone", label: () => t("admin.settings.settings.time_zone") },
    ],
  },
];

/** The category and page an address under /settings/ belongs to, if any. */
export function settingsPlace(
  pathname: string,
): { category: SettingsCategory; page: SettingsPage } | undefined {
  const match = /^\/settings\/([^/]+)/.exec(pathname);
  const first = match?.[1];
  if (first === undefined) return undefined;
  for (const category of SETTINGS_CATEGORIES)
    for (const page of category.pages)
      if (page.path === first || page.also?.includes(first) === true) return { category, page };
  return undefined;
}
