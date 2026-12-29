// The old map page's script and stylesheet (T-215, D-1465), and the script of
// the other public maps that move (S-3120, D-1490), which has Leaflet alone:
// both use the one stylesheet. Leaflet (BSD-2-Clause) and Allmaps (MIT) are bundled
// into packages/api/dist/old-map/ with their licenses' texts at the end, so
// the server needs none of them installed and a page asks this site for one
// file. Two things are left out on purpose (packages/api/browser): zod, whose
// checks core has done already, and Allmaps' workers, which start from an
// address the pages' policy refuses.
//
// Run by `npm run build` for the api package. Nothing here is loaded by the
// server but the two files, as text, when the page first asks for them.
import { Buffer } from "node:buffer";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const browser = join(root, "packages", "api", "browser");
export const OUT = join(root, "packages", "api", "dist", "old-map");
const require = createRequire(join(root, "packages", "api", "package.json"));

const leaveOut = {
  name: "leave-out",
  setup(b) {
    b.onResolve({ filter: /^zod(\/|$)/ }, () => ({ path: join(browser, "zod-stand-in.js") }));
    b.onLoad(
      {
        filter:
          /[\\/]@allmaps[\\/]render[\\/]dist[\\/]workers[\\/](fetch-and-get|apply-sprites)-image-data\.js$/,
      },
      () => ({ contents: 'export { default } from "./worker-stand-in.js";', resolveDir: browser }),
    );
    // Leaflet empties a tile it no longer wants with a `data:` picture, which the
    // pages' policy refuses too: with no address instead.
    b.onLoad({ filter: /[\\/]leaflet[\\/]dist[\\/]leaflet-src(\.esm)?\.js$/ }, ({ path }) => {
      const source = readFileSync(path, "utf8");
      const contents = source.replace(/emptyImageUrl = 'data:[^']*'/, "emptyImageUrl = ''");
      if (contents === source) throw new Error("Leaflet's empty picture isn't where it was.");
      return { contents, loader: "js" };
    });
  },
};

/** The packages in a bundle, by name, each with its folder. */
function packagesIn(inputs) {
  const found = new Map();
  for (const path of inputs) {
    const at = /^(.*node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+))[\\/]/.exec(resolve(root, path));
    if (at !== null) found.set(at[2].replaceAll("\\", "/"), at[1]);
  }
  return new Map([...found].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** Every bundled package's license text, the same text once. */
export function licensesOf(packages) {
  const texts = new Map();
  for (const [name, folder] of packages) {
    const { version, license } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
    const file = readdirSync(folder).find((f) => /^(licen[cs]e|copying)/i.test(f));
    const text = file === undefined ? "" : readFileSync(join(folder, file), "utf8").trim();
    const key = text.replace(/\s+/g, " ");
    const had = texts.get(key) ?? { names: [], text };
    had.names.push(`${name} ${version} (${license})`);
    texts.set(key, had);
  }
  return [...texts.values()]
    .map(({ names, text }) => `${names.join(", ")}${text === "" ? "" : `\n\n${text}`}`)
    .join("\n\n----\n\n");
}

/** Bundles one of packages/api/browser's scripts, its packages' licenses at the end. */
async function bundle(name, out) {
  const result = await build({
    absWorkingDir: root,
    entryPoints: [join(browser, `${name}.js`)],
    bundle: true,
    minify: true,
    format: "iife",
    platform: "browser",
    target: ["chrome109", "firefox115", "safari16.4"],
    legalComments: "none",
    metafile: true,
    write: false,
    logLevel: "warning",
    plugins: [leaveOut],
  });
  const packages = packagesIn(Object.keys(result.metafile.inputs));
  const notes = licensesOf(packages).replaceAll("*/", "* /");
  const script = `${result.outputFiles[0].text}/*!\nThis file holds these packages:\n\n${notes}\n*/\n`;
  if (!existsSync(out)) mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `${name}.browser.js`), script);
  return { bytes: Buffer.byteLength(script), packages: [...packages.keys()] };
}

export async function bundleOldMap(out = OUT) {
  const oldMap = await bundle("old-map", out);
  const liveMap = await bundle("live-map", out);
  // Leaflet's own rules, but for the pictures of controls this page doesn't have.
  const css = readFileSync(
    join(dirname(require.resolve("leaflet/package.json")), "dist", "leaflet.css"),
    "utf8",
  )
    .replace(/[^{}]*\{[^{}]*url\([^{}]*\}/g, "")
    .replace(/behavior\s*:[^;]*;/g, "");
  writeFileSync(join(out, "old-map.css"), css);
  return { ...oldMap, liveMap };
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { bytes, packages, liveMap } = await bundleOldMap();
  console.log(
    `Bundled the old map page's script: ${String(Math.round(bytes / 1024))} KB, ${String(packages.length)} packages; the moving maps' ${String(Math.round(liveMap.bytes / 1024))} KB`,
  );
}
