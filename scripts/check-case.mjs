// `npm run case`: fails when two tracked files would be the same file, or the
// same import, on a case-insensitive file system (Windows, macOS). Two kinds:
// paths that differ only by letter case (`Foo.ts`, `foo.ts`), and modules in
// one folder whose names differ only by case once the extension an import
// leaves out is dropped (`printouts.ts` and `Printouts.tsx`: `./Printouts`
// loads either one, so the admin's build broke on Windows).
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

// The extensions TypeScript, Vite and Node try for an import written without one.
const IMPORT_EXTENSIONS = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|json)$/i;

/** Groups of paths that clash, each sorted; empty when there are none. */
export function caseClashes(paths) {
  const groups = new Map();
  const add = (key, path) => {
    const group = groups.get(key) ?? new Set();
    group.add(path);
    groups.set(key, group);
  };
  for (const path of paths) {
    add(`path:${path.toLowerCase()}`, path);
    if (IMPORT_EXTENSIONS.test(path)) {
      add(`import:${path.replace(IMPORT_EXTENSIONS, "").toLowerCase()}`, path);
    }
  }
  const clashes = [];
  const seen = new Set();
  for (const group of groups.values()) {
    if (group.size < 2) continue;
    const sorted = [...group].sort();
    const key = sorted.join("\n");
    // Same-stem files with the same letters (`a.ts`, `a.tsx`) are normal; only
    // a difference in case clashes.
    if (new Set(sorted.map((p) => p.replace(IMPORT_EXTENSIONS, ""))).size < 2) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    clashes.push(sorted);
  }
  return clashes;
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
    .split("\0")
    .filter((p) => p !== "");
  const clashes = caseClashes(files);
  if (clashes.length > 0) {
    console.error(
      "Case check failed: these files clash on a case-insensitive file system (Windows, macOS). Rename one of each group:",
    );
    for (const group of clashes) console.error(`  ${group.join("  <->  ")}`);
    process.exit(1);
  }
  console.log(`No case clashes in ${files.length} tracked files.`);
}
