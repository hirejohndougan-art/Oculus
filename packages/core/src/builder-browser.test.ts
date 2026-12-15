// The page builder's layout document runs in the admin's browser code
// (`@oculus/core/builder`, T-131g): nothing it loads may need Node.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

const STATIC = /(?:^|[\n;])\s*(?:import|export)\s*(?:[^'";]*?\sfrom\s*)?["']([^"']+)["']/g;

function graph(entry: string): { files: Set<string>; outside: Set<string> } {
  const files = new Set<string>();
  const outside = new Set<string>();
  const queue = [entry];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (files.has(file)) continue;
    files.add(file);
    // Type-only imports are erased in the build: leave them out.
    const text = readFileSync(file, "utf8").replace(/import type [^;]+;/g, "");
    for (const match of text.matchAll(STATIC)) {
      const spec = match[1] ?? "";
      if (spec.startsWith(".")) queue.push(join(dirname(file), spec.replace(/\.js$/, ".ts")));
      else outside.add(spec);
    }
  }
  return { files, outside };
}

describe("the builder's entry points", () => {
  it("load no Node built-in and no package", () => {
    for (const entry of ["builder-layout.ts", "builder-accessibility.ts"]) {
      const { files, outside } = graph(join(import.meta.dirname, entry));
      expect([entry, ...outside]).toEqual([entry]);
      expect(files.size).toBeLessThan(8);
    }
  });
});
