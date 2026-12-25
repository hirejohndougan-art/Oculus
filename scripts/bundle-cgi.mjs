// S-268 (D-495): one-request mode starts Node
// once per web request, and most of a start is Node finding, reading,
// compiling and linking about 320 module files. This writes the server's
// one-request entry (packages/api/dist/cgi.js) and everything it loads as ONE
// file, packages/api/dist/cgi.app.bundle.js, with a source map next to it, and
// the small file that starts it, cgi.bundle.js (S-997: it turns Node's compile
// cache on first, which works only for files loaded after it). The front
// (deploy/siteground/index.php) starts cgi.bundle.js when it is there and no
// older than cgi.js, and the unbundled files otherwise (they are still
// built and shipped, so a host that can't run the bundle loses nothing).
//
// Run after the packages are built (`npm run build:server` does). Uses
// esbuild (MIT), already installed for Vite; nothing is added to the server.
//
// Why the bundle lives in packages/api/dist: modules read files next to
// themselves (icons, fonts, the update keys) and the repository root by
// `import.meta.url`. Inside a bundle every module would share the bundle's
// address, so each module's `import.meta.url` is replaced with the address of
// its own source file, written relative to the bundle (the same file in the same place, wherever the install sits), which keeps every
// such path as before and keeps every "run only when this file is the
// script" check false for all but the entry (a bundled admin-cli would
// otherwise start a server on port 3000 inside every request).
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const ENTRY = join(root, "packages", "api", "dist", "cgi.js");
export const OUTFILE = join(root, "packages", "api", "dist", "cgi.app.bundle.js");
// S-997: what index.php runs. Written last, so it is never there without the server.
export const START_ENTRY = join(root, "packages", "api", "dist", "cgi-start.js");
export const START_OUTFILE = join(root, "packages", "api", "dist", "cgi.bundle.js");
// S-268 part b: the always-running app in one file too. It starts once, so it
// gains less, but a restart after an update (always-on.ts) is faster and its
// memory is smaller. The host's start command still names always-on.js; the
// app moves to the bundle at its first restart when the bundle is current.
export const ALWAYS_ON_ENTRY = join(root, "packages", "api", "dist", "always-on.js");
export const ALWAYS_ON_OUTFILE = join(root, "packages", "api", "dist", "always-on.bundle.js");

/** The longest line esbuild writes into a bundle, about (S-757). */
export const LINE_LIMIT = 500;

/**
 * `source` with every `import.meta.url` meaning the file at `path`, written
 * relative to the folder the bundle sits in (`bundleDir`), so the address is
 * worked out where the bundle runs and no path of the build machine is in the
 * bundle. The release keeps every file in the same place relative to the
 * bundle, so it names the same file as before.
 */
export function pinImportMetaUrl(source, path, bundleDir = dirname(OUTFILE)) {
  let rel = relative(bundleDir, path).split(sep).join("/");
  if (!rel.startsWith(".")) rel = `./${rel}`;
  return source.replaceAll(
    "import.meta.url",
    `new URL(${JSON.stringify(rel)}, import.meta.url).href`,
  );
}

/** The esbuild plugin that pins each module but the entry to its own address. */
export function pinPlugin(entry = ENTRY, bundleDir = dirname(OUTFILE)) {
  return {
    name: "pin-import-meta-url",
    setup(b) {
      b.onLoad({ filter: /\.(?:m?js|cjs)$/ }, (args) => {
        if (args.path === entry) return undefined;
        const source = readFileSync(args.path, "utf8");
        if (!source.includes("import.meta.url")) return undefined;
        return { contents: pinImportMetaUrl(source, args.path, bundleDir), loader: "js" };
      });
    },
  };
}

export async function bundleCgi({ entry = ENTRY, outfile = OUTFILE } = {}) {
  const result = await build({
    // Paths in comments and the source map are relative to the bundle, not to the build machine's folders.
    absWorkingDir: dirname(outfile),
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    sourcemap: true,
    // S-757: without the spaces and indents the bundle is about a quarter
    // smaller and loads about a tenth faster. Lines are kept short, so a
    // problem report's place in the bundle (line and column, problems.ts)
    // stays a few digits and reads back through the source map beside it.
    minifyWhitespace: true,
    lineLimit: LINE_LIMIT,
    legalComments: "none",
    logLevel: "warning",
    metafile: true,
    plugins: [pinPlugin(entry, dirname(outfile))],
    // Not packages/api/tsconfig.json: its paths send "@oculus/service" and the rest to
    // their TypeScript sources, which the plugin above doesn't pin, so files kept
    // beside those packages (fonts, the WebP decoder, schemas) were looked for in the
    // wrong folder. Without it each package is its built files, as everywhere else.
    tsconfigRaw: {},
    // Bundled CommonJS packages call require() for Node's own modules.
    banner: {
      js: "import { createRequire as __oculusCreateRequire } from 'node:module';\nconst require = __oculusCreateRequire(import.meta.url);",
    },
  });
  return { modules: Object.keys(result.metafile.inputs).length, outfile };
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const files of [
    {},
    { entry: ALWAYS_ON_ENTRY, outfile: ALWAYS_ON_OUTFILE },
    { entry: START_ENTRY, outfile: START_OUTFILE },
  ]) {
    const { modules, outfile } = await bundleCgi(files);
    console.log(`Bundled ${String(modules)} modules into ${outfile}`);
  }
}
