// The Oculus icon files each package ships (T-109, D-219; DESIGN.md §10),
// listed in scripts/icons.json and copied from design/icon/ when the package
// is built, never fetched from GitHub. The admin's Vite build reads the same
// list (vite.config.ts); the api's build runs `node ../../scripts/icons.mjs
// copy-api dist/icons`.
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const list = JSON.parse(readFileSync(join(here, "icons.json"), "utf8"));

export const ICON_DIR = join(here, "..", "design", "icon");

/** What a public site serves when it has no favicon of its own. */
export const PUBLIC_ICONS = list.publicIcons;

/** What the admin serves: the tab icons and the installed app's icons. */
export const ADMIN_ICONS = list.adminIcons;

/** The admin's web app manifest: the desktop version's app window name and icons. */
export function adminManifest() {
  return JSON.stringify(list.adminManifest, null, 2) + "\n";
}

/** Copies `names` from design/icon/ into `dest`. */
export function copyIcons(dest, names) {
  mkdirSync(dest, { recursive: true });
  for (const name of names) copyFileSync(join(ICON_DIR, name), join(dest, name));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, dest] = process.argv.slice(2);
  if (command === "copy-api") {
    copyIcons(dest ?? "dist/icons", PUBLIC_ICONS);
  } else {
    console.error("Usage: node scripts/icons.mjs copy-api [dest]");
    process.exitCode = 2;
  }
}
