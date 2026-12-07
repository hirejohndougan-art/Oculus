// The public API's reference (T-162a, D-346): docs/api/public-v1.openapi.json
// names every public read route, and only those, with GET, each path
// parameter declared, so the published reference can't fall out of step
// with the code. The routes are read from the modules that define them.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../../../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), "utf8");

interface Operation {
  readonly operationId?: string;
  readonly parameters?: readonly { readonly name: string; readonly in: string }[];
  readonly responses?: Record<string, unknown>;
}
const doc = JSON.parse(read("docs/api/public-v1.openapi.json")) as {
  openapi: string;
  info: { version: string };
  paths: Record<string, Record<string, Operation>>;
};

/** The paths the public modules register: `path: "/..."` in each. */
function routesIn(file: string): string[] {
  return [...read(file).matchAll(/\bpath: "(\/[^"]*)"/g)].map((m) => m[1] ?? "");
}

const PUBLIC_MODULES = [
  "packages/api/src/public-api.ts",
  "packages/api/src/oai-pmh.ts",
  "packages/api/src/public-subjects.ts",
];

const asOpenApi = (path: string): string => path.replace(/:([A-Za-z]+)/g, "{$1}");

describe("the public API's reference (T-162a)", () => {
  it("is OpenAPI 3.1 with a semantic version", () => {
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.info.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("names every public read route and nothing else", () => {
    const routes = new Set(PUBLIC_MODULES.flatMap(routesIn).map(asOpenApi));
    expect(routes.size).toBeGreaterThan(5);
    expect(Object.keys(doc.paths).sort()).toEqual([...routes].sort());
  });

  it("offers GET only, declares every path parameter, and answers 404 alike", () => {
    const ids = new Set<string>();
    for (const [path, item] of Object.entries(doc.paths)) {
      expect([path, Object.keys(item)]).toEqual([path, ["get"]]);
      const op = item.get ?? {};
      const declared = (op.parameters ?? []).filter((p) => p.in === "path").map((p) => p.name);
      const needed = [...path.matchAll(/\{([A-Za-z]+)\}/g)].map((m) => m[1] ?? "");
      expect([path, declared.sort()]).toEqual([path, needed.sort()]);
      expect([path, Object.keys(op.responses ?? {})]).toEqual([
        path,
        expect.arrayContaining(["404", "429", "503"]),
      ]);
      expect(op.operationId).toBeDefined();
      expect(ids.has(op.operationId ?? "")).toBe(false);
      ids.add(op.operationId ?? "");
    }
  });

  it("names no staff route", () => {
    for (const path of Object.keys(doc.paths)) expect(path.startsWith("/api/")).toBe(false);
  });
});
