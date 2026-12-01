// The guides (docs/guide, U-011 to U-013) name files and folders of this
// repository so a reader can open them. A guide that points at a file that
// has moved sends its reader nowhere, and nobody notices: this test fails
// when a path a guide names in backticks no longer exists.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const guides = join(root, "docs", "guide");

/** Every Markdown file under `dir`. */
function markdownFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return markdownFiles(path);
    return name.endsWith(".md") ? [path] : [];
  });
}

/**
 * The repository paths a guide names: backticked text that starts with a
 * top-level folder or file of the repository and holds only path characters.
 * Placeholders (`NNNN_short_name.sql`, `<id>`, `…`, `*`) are not paths.
 */
function pathsIn(text) {
  const found = new Set();
  for (const [, quoted] of text.matchAll(/`([^`\n]+)`/g)) {
    if (!/^(packages|docs|design|scripts)\/[A-Za-z0-9_./-]+$/.test(quoted)) continue;
    if (/NNNN|\.\.\./.test(quoted)) continue;
    found.add(quoted.replace(/\/$/, ""));
  }
  return [...found];
}

describe("the guides' file paths", () => {
  const files = markdownFiles(guides);

  it("finds the guides", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files.map((file) => [file.slice(root.length + 1), file]))(
    "%s names only files and folders that exist",
    (_name, file) => {
      const named = pathsIn(readFileSync(file, "utf8"));
      // A guide's own folder may be named before its pages are written.
      const missing = named.filter(
        (path) => !existsSync(join(root, path)) && !path.startsWith("docs/guide/"),
      );
      expect(missing).toEqual([]);
    },
  );

  // A link from one guide page to another file (`[text](page.md)`).
  it.each(files.map((file) => [file.slice(root.length + 1), file]))(
    "%s links only to pages that exist",
    (_name, file) => {
      const links = [...readFileSync(file, "utf8").matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)]
        .map(([, target]) => target)
        .filter((target) => !/^[a-z]+:/i.test(target));
      const missing = links.filter((target) => !existsSync(join(dirname(file), target)));
      expect(missing).toEqual([]);
    },
  );

  it("tells a path from a placeholder", () => {
    expect(
      pathsIn(
        "See `packages/db/src/migrate.ts`, `docs/AUTOPILOT.md` and `packages/db/migrations`; " +
          "not `NNNN_short_name.sql`, `packages/*/dist`, `npm run gate` or `records.view`.",
      ).sort(),
    ).toEqual(["docs/AUTOPILOT.md", "packages/db/migrations", "packages/db/src/migrate.ts"]);
  });
});
