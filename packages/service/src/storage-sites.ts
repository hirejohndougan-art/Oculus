/**
 * Whose storage a place is (S-3540, D-1508): each site keeps its own rooms,
 * shelves, boxes and folders. Seeing a place needs `records.view`, and
 * changing it `records.edit`, for the whole catalog of its site. A place the
 * person may not see answers as one that isn't there.
 */
import {
  holdsForWholeCatalog,
  issue,
  type Access,
  type SiteId,
  type StorageLocation,
} from "@oculus/core";
import type { ServiceRefusal } from "./service.js";

type StoragePermission = "records.view" | "records.edit";

/** The site a stored location names. */
export function siteOfPlace(definition: unknown): SiteId | null {
  return (definition as Partial<StorageLocation> | null | undefined)?.siteId ?? null;
}

/** Whether the person holds `permission` for the storage of `siteId`. */
export function mayOnStorage(
  access: Access,
  permission: StoragePermission,
  siteId: string | null | undefined,
): boolean {
  return (
    access.systemManager ||
    (siteId != null && holdsForWholeCatalog(access, permission, siteId as SiteId))
  );
}

/** Whether the person holds `permission` for the place itself. */
export function mayOnPlace(
  access: Access,
  permission: StoragePermission,
  definition: unknown,
): boolean {
  return mayOnStorage(access, permission, siteOfPlace(definition));
}

/** Whether a record of `recordSite` may go into a place of `placeSite`: its own site's only. */
export function sameStorage(recordSite: string | null, placeSite: string | null): boolean {
  return recordSite === null || placeSite === null || recordSite === placeSite;
}

export const OTHER_SITE_MESSAGE =
  "That place is another site's storage. Choose one of this record's own site.";

export function otherSite(path: (string | number)[]): ServiceRefusal {
  return { ok: false, issues: [issue(path, "other_site", OTHER_SITE_MESSAGE)] };
}

/** A move the database refused: into another site's place, or `missing` for a record that is gone. */
export function moveRefusal(
  code: "missing_record" | "other_site",
  path: (string | number)[],
  missing: ServiceRefusal,
): ServiceRefusal {
  return code === "other_site" ? otherSite(path) : missing;
}
