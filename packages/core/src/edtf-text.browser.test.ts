import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The admin imports "@oculus/core/edtf-text" in the browser (T-180): nothing it
// reaches may import a Node module.
const here = dirname(fileURLToPath(import.meta.url));

function reach(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;
  seen.add(file);
  const text = readFileSync(file, "utf8");
  for (const m of text.matchAll(/^(?:import|export)[^"']*from\s+"([^"]+)"/gm)) {
    const spec = m[1] ?? "";
    if (spec.startsWith(".")) reach(resolve(dirname(file), spec.replace(/\.js$/, ".ts")), seen);
    else seen.add(spec);
  }
  return seen;
}

describe("edtf-text entry", () => {
  it("imports no node: module, directly or through its imports", () => {
    const all = [...reach(resolve(here, "edtf-text.ts"))];
    expect(all.filter((s) => s.startsWith("node:"))).toEqual([]);
  });
});
