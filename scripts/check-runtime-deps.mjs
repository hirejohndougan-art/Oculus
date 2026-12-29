// S-188c (D-309): the server build that shared hosting downloads carries
// production dependencies only (plus TypeScript). This loads every module of
// the server's packages (packages/{core,db,service,api}/dist) and every
// package they load later with import("…"), and fails if any can't be
// found: a devDependency used at run time would otherwise break only on the
// hosts that install the download. Importing runs no command: each CLI's
// main is guarded by "run as the script itself". A module that can't load for
// any other reason (a file it reads that isn't there) fails it too: a host
// would find that out by not starting (S-2038).
//
//   node scripts/check-runtime-deps.mjs [folder]   (the repository's own by itself)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(process.argv[2] ?? join(import.meta.dirname, ".."));
const packages = ["core", "db", "service", "api"];

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path));
    else if (
      name.endsWith(".js") &&
      !name.endsWith(".test.js") &&
      !name.includes(".fixtures.") &&
      // The old map page's script (T-215): for a browser, sent as text.
      !name.endsWith(".browser.js") &&
      // The bundles (S-268) are made of modules checked here already.
      name !== "cgi.bundle.js" &&
      name !== "cgi.app.bundle.js" &&
      name !== "always-on.bundle.js"
    ) {
      out.push(path);
    }
  }
  return out;
}

const later = new Set();
const failures = [];
for (const pkg of packages) {
  const dist = join(root, "packages", pkg, "dist");
  for (const file of files(dist)) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/\bimport\(\s*["']([^"'./][^"']*)["']\s*\)/g)) {
      later.add(`${m[1]}\0${file}`);
    }
    try {
      await import(pathToFileURL(file).href);
    } catch (error) {
      failures.push(`${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
// Each one resolved as Node would from the file that loads it (its folder).
for (const entry of later) {
  const [spec, file] = entry.split("\0");
  const r = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", `await import(${JSON.stringify(spec)});`],
    { cwd: dirname(file), encoding: "utf8" },
  );
  if (r.status !== 0) {
    failures.push(
      `${file} loads ${spec} later: ${r.stderr.split("\n").find((l) => l.includes("Error")) ?? ""}`,
    );
  }
}
if (failures.length > 0) {
  console.error("Modules the server loads that don't load without dev dependencies:");
  for (const f of failures) console.error(`  ${f}`);
  process.exit(1);
}
console.log(
  `Every module of the server's packages loads (${String(later.size)} loaded later checked too).`,
);
process.exit(0);
