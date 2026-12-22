/**
 * The fonts the public sites draw with (T-081b, D-073, D-132).
 *
 * - **Only fonts Oculus serves itself.** A theme names its fonts from core's
 *   closed list (`THEME_FONTS`); the bundled ones are files in
 *   `packages/api/fonts` (Latin subsets from @fontsource, unmodified), each
 *   listed with its SHA-256 and its SIL Open Font License text in the
 *   `FONTS.json` beside it, which the gate's license check reads. A public
 *   page never loads a font from anywhere else, so no font host learns who
 *   reads which page.
 * - **The stylesheet** (`fontFaces`) declares only the fonts the site's look
 *   uses, each at the weights bundled (400, 600 and 700 where the family
 *   has them; Atkinson Hyperlegible, Courier Prime and Space Mono have no
 *   600, DM Serif Display only 400), with `font-display: swap` so text shows at
 *   once in the fallback. Every stack ends in system fonts of the same kind.
 * - **The files** (`GET /site/fonts/:file`, public-pages.ts) are read once
 *   into memory (`loadPublicFonts`), by name from `BUNDLED_FONTS` only: the
 *   route answers an exact name in that table and nothing else, so no
 *   request reaches the file system. They go out through `fileReply`, so
 *   as `application/octet-stream` with the file replies' headers (browsers
 *   load fonts whatever their type; `font/woff2` isn't one of the types a
 *   stored file may be shown as, and isn't added for this).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FONT_FILE_NAMES } from "@oculus/core";

export {
  BUNDLED_FONTS,
  FONT_FILE_NAMES,
  FONT_PATH,
  fontFaces,
  fontFileName,
  fontStack,
  type BundledFont,
  type FontWeight,
} from "@oculus/core";

/** The bundled fonts' folder, from this file (dist or src, both one level under packages/api). */
export const DEFAULT_FONTS_DIR = join(fileURLToPath(new URL(".", import.meta.url)), "..", "fonts");

/** The font files by name, read into memory. */
export type PublicFonts = ReadonlyMap<string, Uint8Array>;

/**
 * Reads the bundled font files from `dir`, by the names in `BUNDLED_FONTS`
 * only. A file that is missing or unreadable is left out (its route answers
 * 404, and the page falls back to the system fonts in its stack).
 */
export function loadPublicFonts(dir: string = DEFAULT_FONTS_DIR): PublicFonts {
  const fonts = new Map<string, Uint8Array>();
  for (const name of FONT_FILE_NAMES) {
    try {
      fonts.set(name, readFileSync(join(dir, name)));
    } catch {
      // Left out: see above.
    }
  }
  return fonts;
}
