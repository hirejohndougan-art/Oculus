/**
 * The Oculus icon on the public sites (T-109, D-219; DESIGN.md §10). A site
 * with no icon of its own (its managers may choose one, S-161, D-499) names the
 * Oculus icon in every page's head, and its public host serves the three files
 * from memory, like the bundled fonts: `/favicon.ico`, `/oculus-icon.svg`
 * and `/apple-touch-icon.png`.
 *
 * The files are copied from `design/icon/` into `packages/api/dist/icons/`
 * when the package is built (`scripts/icons.mjs`), so a release package
 * carries them; a copy run from its sources (the tests) reads
 * `design/icon/` itself. Nothing is ever fetched from GitHub.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Each served icon: its path on the public host and its media type. */
export const PUBLIC_ICON_FILES: Readonly<Record<string, string>> = Object.freeze({
  "favicon.ico": "image/x-icon",
  "oculus-icon.svg": "image/svg+xml",
  "apple-touch-icon.png": "image/png",
});

/** Where the built package keeps them, else the repository's design folder. */
function iconFolder(): string {
  const built = fileURLToPath(new URL("./icons/", import.meta.url));
  if (existsSync(built)) return built;
  return fileURLToPath(new URL("../../../design/icon/", import.meta.url));
}

/** The icons' bytes, read once; a missing file is left out (and answered 404). */
export function loadPublicIcons(folder: string = iconFolder()): ReadonlyMap<string, Buffer> {
  const icons = new Map<string, Buffer>();
  for (const name of Object.keys(PUBLIC_ICON_FILES)) {
    try {
      icons.set(name, readFileSync(`${folder}${folder.endsWith("/") ? "" : "/"}${name}`));
    } catch {
      // A copy without its icons still serves its pages.
    }
  }
  return icons;
}
