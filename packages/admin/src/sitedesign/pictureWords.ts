/**
 * What one of the site's pictures is called where one is chosen from a list:
 * what it shows, and, while nobody has said it may be shown, that it stays
 * off the live site (S-2760, S-2810).
 */
import { t } from "../i18n";
import type { SiteMedia } from "./types";

export function pictureWords(media: SiteMedia): string {
  const { id, description, citation } = media as Partial<SiteMedia>;
  const name = description === undefined || description === "" ? (id ?? "") : description;
  return citation?.permission === "unsure" ? t("site_media.needs_source", { name }) : name;
}
