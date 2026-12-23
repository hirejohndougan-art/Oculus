// The version of the checks a site's pages, header and footer pass (S-551,
// D-761): a hash of the code that does the checking, site-pages.ts and
// site-header-footer.ts in packages/core/src and every module of core they
// load. The public sites trust a stored page that passed the checks of this
// version, so any change of a rule must change it, and it changes by itself:
//
//   npm run site-checks:version          writes it into site-check-marks.ts
//
// Comments, types and spacing don't count (esbuild strips them), so only a
// change of code gives a new version. The gate's test
// (site-check-version.test.mjs) fails while the file and the code disagree.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "packages", "core", "src");
export const ENTRIES = ["site-pages.ts", "site-header-footer.ts"].map((f) => join(source, f));
export const VERSION_FILE = join(source, "site-check-marks.ts");
const CONSTANT = /export const SITE_CHECK_VERSION = "([0-9a-f]+)";/;

const STATIC = /(?:import|export)\s*(?:[^'"();]*?from\s*)?"([^"]+)"/g;

/** The check's modules, each as its code alone, by path from packages/core/src. */
export function checkModules(entries = ENTRIES, read = (file) => readFileSync(file, "utf8")) {
  const modules = new Map();
  const queue = [...entries];
  while (queue.length > 0) {
    const file = queue.pop();
    if (modules.has(file)) continue;
    const { code } = transformSync(read(file), {
      loader: "ts",
      format: "esm",
      target: "es2022",
      minifyWhitespace: true,
    });
    modules.set(file, code);
    for (const [, spec] of code.matchAll(STATIC)) {
      if (spec.startsWith(".")) queue.push(resolve(dirname(file), spec.replace(/\.js$/, ".ts")));
      else if (!spec.startsWith("node:"))
        throw new Error(`The site checks load ${spec}: only core's own modules can be counted.`);
    }
  }
  return modules;
}

/** The version for the code as it is now. */
export function siteCheckVersion(modules = checkModules()) {
  const hash = createHash("sha256");
  const named = [...modules].map(([file, code]) => [
    relative(source, file).split(sep).join("/"),
    code,
  ]);
  for (const [name, code] of named.sort(([a], [b]) => (a < b ? -1 : 1))) {
    hash.update(`${name}\0${code}\0`);
  }
  return hash.digest("hex").slice(0, 16);
}

/** The version written in the file. */
export function writtenVersion(text = readFileSync(VERSION_FILE, "utf8")) {
  return CONSTANT.exec(text)?.[1];
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const version = siteCheckVersion();
  const text = readFileSync(VERSION_FILE, "utf8");
  if (writtenVersion(text) === undefined) throw new Error("No SITE_CHECK_VERSION to write.");
  writeFileSync(
    VERSION_FILE,
    text.replace(CONSTANT, `export const SITE_CHECK_VERSION = "${version}";`),
  );
  console.log(`SITE_CHECK_VERSION is ${version}`);
}
