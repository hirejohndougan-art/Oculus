/**
 * Old Omeka S links to their new addresses (T-098, D-526): the redirects an
 * import gives the target site (T-088a's site redirects), once its records
 * exist. Items, item sets and files only (John, 2026-12-07): old page
 * addresses are not redirected (pages are rebuilt by hand).
 *
 * For each imported record that is **published** (a private or draft one
 * gets none: it answers 404 as a missing one does, D-133, never a redirect
 * that says it exists):
 * - an item: `/s/<site>/item/<id>` for each Omeka site that showed it, and
 *   `/item/<id>`, to `/records/<record>`;
 * - an item set: `/s/<site>/item-set/<id>` for each Omeka site and
 *   `/item-set/<id>`, to its collection's `/records/<record>`;
 * - a file: `/files/original/<file name>` to `/records/<asset>/files/<file>`,
 *   and `/files/large/<stem>.jpg`, Omeka's large derivative, to the same
 *   (medium and square thumbnails are Omeka's own pages' and are left out,
 *   to keep within a site's `MAX_SITE_REDIRECTS`).
 *
 * Every path is prefixed by the Omeka installation's own path (an Omeka at
 * `https://example.org/omeka` had links under `/omeka/…`). Each redirect
 * passes `validateSiteRedirect`; one that doesn't is skipped and counted.
 * Past `MAX_SITE_REDIRECTS` (less those the site already has) the rest are
 * left out in this order of importance (items, item sets, originals, large
 * images) and counted.
 *
 * Pure. Never throws.
 */
import { MAX_SITE_REDIRECTS, validateSiteRedirect, type SiteRedirect } from "./site-redirects.js";

/** One imported record, as the import made it. */
export interface OmekaImported {
  readonly omekaId: number;
  readonly kind: "item" | "item_set" | "media";
  readonly recordId: string;
  readonly published: boolean;
  /** Items: the slugs of the Omeka sites that showed it. Item sets: every site's. */
  readonly siteSlugs?: readonly string[];
  /** Media: the file's ID in Oculus and Omeka's stored file name. */
  readonly fileId?: string;
  readonly omekaFilename?: string;
}

export interface OmekaRedirectPlan {
  readonly redirects: readonly SiteRedirect[];
  /** Left out: past the site's limit. */
  readonly overLimit: number;
  /** Left out: an old or new path that isn't one (`validateSiteRedirect`). */
  readonly invalid: number;
  /** Records with no redirect because they aren't published (D-133). */
  readonly notPublished: number;
}

/** `/omeka` from `https://example.org/omeka`; "" for an Omeka at the host's root. */
export function omekaBasePath(source: string): string {
  try {
    const path = new URL(source).pathname.replace(/\/+$/u, "");
    return path === "/" ? "" : path;
  } catch {
    return "";
  }
}

/**
 * The redirects for `imported`, from paths under `basePath`. `existing` is
 * how many redirects the site already has (the limit is per site).
 */
export function planOmekaRedirects(
  imported: readonly OmekaImported[],
  basePath: string,
  existing = 0,
): OmekaRedirectPlan {
  const itemPaths: [string, string][] = [];
  const setPaths: [string, string][] = [];
  const originalPaths: [string, string][] = [];
  const largePaths: [string, string][] = [];
  const tiers = [itemPaths, setPaths, originalPaths, largePaths];
  let notPublished = 0;
  const seg = (s: string): string => encodeURIComponent(s);
  for (const r of imported) {
    if (!r.published) {
      notPublished += 1;
      continue;
    }
    const to = `/records/${r.recordId}`;
    const id = String(r.omekaId);
    if (r.kind === "item" || r.kind === "item_set") {
      const word = r.kind === "item" ? "item" : "item-set";
      const tier = r.kind === "item" ? itemPaths : setPaths;
      for (const slug of r.siteSlugs ?? [])
        tier.push([`${basePath}/s/${seg(slug)}/${word}/${id}`, to]);
      tier.push([`${basePath}/${word}/${id}`, to]);
    } else if (r.fileId !== undefined && r.omekaFilename !== undefined) {
      const fileTo = `${to}/files/${r.fileId}`;
      originalPaths.push([`${basePath}/files/original/${seg(r.omekaFilename)}`, fileTo]);
      const dot = r.omekaFilename.lastIndexOf(".");
      const stem = dot > 0 ? r.omekaFilename.slice(0, dot) : r.omekaFilename;
      largePaths.push([`${basePath}/files/large/${seg(stem)}.jpg`, fileTo]);
    }
  }
  const room = Math.max(0, MAX_SITE_REDIRECTS - existing);
  const redirects: SiteRedirect[] = [];
  const seen = new Set<string>();
  let overLimit = 0;
  let invalid = 0;
  for (const tier of tiers) {
    for (const [from, to] of tier) {
      const checked = validateSiteRedirect({ from, to });
      if (!checked.ok) {
        invalid += 1;
        continue;
      }
      if (seen.has(checked.value.from)) continue;
      if (redirects.length >= room) {
        overLimit += 1;
        continue;
      }
      seen.add(checked.value.from);
      redirects.push(checked.value);
    }
  }
  return Object.freeze({ redirects: Object.freeze(redirects), overLimit, invalid, notPublished });
}
