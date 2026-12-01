// The Oculus icon files each package ships (T-109, D-219; DESIGN.md §10),
// copied from design/icon/ when the package is built, never fetched from
// GitHub. Used by the admin's Vite build (vite.config.ts) and the api's
// build (`node ../../scripts/icons.mjs copy-api`).
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ICON_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "design", "icon");

/** What a public site serves when it has no favicon of its own. */
export const PUBLIC_ICONS = ["favicon.ico", "oculus-icon.svg", "apple-touch-icon.png"];

/** What the admin serves: the tab icons and the installed app's icons. */
export const ADMIN_ICONS = [
  ...PUBLIC_ICONS,
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
];

/** The admin's web app manifest: the desktop version's app window name and icons. */
export function adminManifest() {
  return (
    JSON.stringify(
      {
        name: "Oculus",
        short_name: "Oculus",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#042c53",
        theme_color: "#042c53",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
          { src: "/oculus-icon.svg", sizes: "any", type: "image/svg+xml" },
        ],
      },
      null,
      2,
    ) + "\n"
  );
}

/** Copies `names` from design/icon/ into `dest`. */
export function copyIcons(dest, names) {
  mkdirSync(dest, { recursive: true });
  for (const name of names) copyFileSync(join(ICON_DIR, name), join(dest, name));
}

/** The bytes of one icon file. */
export function iconBytes(name) {
  return readFileSync(join(ICON_DIR, name));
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
