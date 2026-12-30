/** A size in plain words, for the Backups tab. */
import { t } from "../i18n";

export function size(bytes: number | null): string {
  if (bytes === null) return "";
  if (bytes < 1024 * 1024)
    return t("admin.settings.backups.value_kb", { value: Math.max(1, Math.round(bytes / 1024)) });
  if (bytes < 1024 * 1024 * 1024)
    return t("admin.settings.backups.to_fixed_mb", { toFixed: (bytes / (1024 * 1024)).toFixed(1) });
  return t("admin.settings.backups.to_fixed_gb", {
    toFixed: (bytes / (1024 * 1024 * 1024)).toFixed(1),
  });
}
