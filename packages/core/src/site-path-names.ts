/**
 * A site's public path name (D-230, D-289): on shared hosting every public
 * site lives at `<admin origin>/<name>/`, the staff admin at `/`. The name
 * is lower-case letters and digits joined by single hyphens, at most 40,
 * and never one the admin or the server already uses.
 *
 * The rules live here so the service (which stores a site's name, S-197),
 * the one-request front (`path-sites.ts`, which reads `OCULUS_PATH_SITES`
 * and the stored names) and the admin's form all check the same thing.
 */
import { issue, type Issue } from "./issues.js";
import { RESERVED_PAGE_SEGMENTS } from "./site-page-parts.js";

/** Lower-case letters and digits, joined by single hyphens. */
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const MAX_PATH_SITE_NAME = 40;

/**
 * Names a site may not take: the admin's own first segments (its pages and
 * files), the server's, and what public pages already reserve.
 */
export const RESERVED_PATH_SITE_NAMES: ReadonlySet<string> = new Set([
  ...RESERVED_PAGE_SEGMENTS,
  "accessions",
  // System settings › API keys (T-162b2, D-350).
  "api-keys",
  "audit",
  // The sites a person manages (S-3340).
  "manage-sites",
  // The people who sign in, their profiles, messages and tickets (S-3170, S-3300, S-3310).
  "directory",
  "profile",
  "messages",
  "tickets",
  // System settings › Archivematica (T-144b6, D-548; added by train-M3-14).
  "archivematica",
  // System settings › Bags (T-144b5, D-547; added by train-M3-12).
  "bags",
  // System settings › Collection profiles (T-177, D-481).
  "profiles",
  // A person's own public profile (T-201).
  "my-profile",
  // What everyone who signs in has: their profile, the People page, Messages,
  // Tickets and Help (S-3170, S-3300, S-3310, S-3320).
  "directory",
  "help",
  "messages",
  "profile",
  "tickets",
  // System settings › Text on pages (S-619) and Printed fonts (S-127d).
  "offsite",
  "page-text",
  "printed-fonts",
  // System settings › Languages (S-469).
  "languages",
  // System settings › Backups (T-130a).
  "backups",
  "claude-connections",
  "connect-claude",
  // The deaccessions screens (T-146b, D-339).
  "deaccessions",
  "deed-templates",
  "deeds",
  // The Deleted list (S-556b, D-586).
  "deleted-records",
  "donor-links",
  "donors",
  // The exhibitions screens (T-154b, D-316).
  "exhibitions",
  "forgot",
  "health",
  "icon-192",
  "icon-512",
  "icon-maskable-512",
  "index",
  "invitation",
  "loans",
  // Settings › NAGPRA tools (T-171b3a, D-604).
  "nagpra",
  "notifications",
  // Newspaper batches import (T-118b2, D-614; added by train-M3-20).
  "newspaper-import",
  // "Lost your code?"'s emailed link (S-422, D-414).
  "lost-code",
  // public_html's copies of the sites' fixed files (S-186a, D-254).
  "oculus-cache",
  "manifest",
  "react-aria",
  "reset",
  "roles",
  "settings",
  "signed-forms",
  // System settings › Sites › Set up a site step by step (T-190a, D-613; added by train-M3-19).
  "site-setup",
  "sites",
  "two-step",
  "units",
  // The admin's other screens (S-197: names are chosen in the admin now,
  // so every first segment of its routes is kept from sites; a test reads
  // the admin's routes and checks).
  "claude",
  "finding-aids",
  "identifier-types",
  "maps",
  "new-identifier-type",
  "new-record-type",
  "new-role",
  "new-template",
  "problems",
  "publishing",
  "record-types",
  "removed-files",
  "templates",
  "time-zone",
  // Storage, containers and the shelf report (T-133c1, D-290).
  "storage",
  "storage-health",
  // Settings › Relationships (T-155b2, D-318).
  "relationship-types",
  "updates",
  // Admin routes added on main and in round 3 (train M3, 2026-12-14): the
  // reading room (T-145), intakes and exits, the language screen, "Lost your
  // code?" (S-422), system setup (T-189), the portal (T-161) and digital
  // preservation (T-144b1); fixity checks (T-144b2, train-M3-4).
  "checkouts",
  "copies",
  "exits",
  "fixity",
  "intakes",
  "language",
  "lost-code",
  "omeka-import",
  "portal",
  "preservation",
  "preservation-settings",
  "reading-room",
  "researchers",
  "setup",
  // System settings › Working stages (T-193b) and Import from Omeka S
  // (T-099c), train-M3-6.
  "work-stages",
  // System settings › Sync conflicts (T-162d, D-492).
  "sync-conflicts",
  // System settings › Sync links (S-495).
  "sync-links",
]);

/** Whether `name` is well formed (shape and length only, not reserved). */
export function isPathSiteNameShape(name: unknown): name is string {
  return typeof name === "string" && name.length <= MAX_PATH_SITE_NAME && NAME.test(name);
}

/** The problem with `name` as a site's path name, or `undefined` if it may be used. */
export function pathSiteNameIssue(name: unknown, path: (string | number)[]): Issue | undefined {
  if (!isPathSiteNameShape(name)) {
    return issue(
      path,
      "invalid_public_path",
      `A public address name is lower-case letters and digits, joined by single hyphens, at most ${String(MAX_PATH_SITE_NAME)} characters (for example: library).`,
    );
  }
  if (RESERVED_PATH_SITE_NAMES.has(name)) {
    return issue(
      path,
      "reserved_public_path",
      `"${name}" is used by Oculus itself; choose another name.`,
    );
  }
  return undefined;
}

/**
 * A path name suggested from a site's name: accents dropped, letters and
 * digits kept, everything else a single hyphen, cut to the length limit at
 * a hyphen where it can be. A reserved or taken name gets `-2`, `-3`…;
 * `undefined` when the name has no letters or digits to use.
 */
export function suggestPathSiteName(
  siteName: string,
  taken: (name: string) => boolean = () => false,
): string | undefined {
  const plain = siteName
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (plain === "") return undefined;
  const cut = (text: string, max: number): string => {
    if (text.length <= max) return text;
    const short = text.slice(0, max);
    const at = short.lastIndexOf("-");
    return (at > 0 ? short.slice(0, at) : short).replace(/-+$/, "");
  };
  const base = cut(plain, MAX_PATH_SITE_NAME);
  const free = (name: string): boolean =>
    isPathSiteNameShape(name) && !RESERVED_PATH_SITE_NAMES.has(name) && !taken(name);
  if (free(base)) return base;
  for (let n = 2; n < 1000; n += 1) {
    const end = `-${String(n)}`;
    const name = `${cut(base, MAX_PATH_SITE_NAME - end.length)}${end}`;
    if (free(name)) return name;
  }
  return undefined;
}
