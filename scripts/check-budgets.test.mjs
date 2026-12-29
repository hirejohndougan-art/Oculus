// The shared-hosting budgets (S-188b): a made-up build in a temporary folder.
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  BUDGETS,
  adminFirstLoad,
  checkBudgets,
  checkLoad,
  startupGraph,
} from "./check-budgets.mjs";

let root;
function file(path, text) {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), text);
}
function build({ js = "x", icons = "y", deedAtStart = false } = {}) {
  root = mkdtempSync(join(tmpdir(), "oculus-budgets-"));
  file("packages/admin/dist/assets/index.js", js);
  file("packages/admin/dist/assets/artifact-icon-drawings-AbC123.js", icons);
  file("packages/admin/dist/assets/index.css", "body{}");
  file("packages/api/dist/cgi.js", 'import { a } from "./a.js";\nimport fastify from "fastify";\n');
  file("packages/api/dist/a.js", 'export { b } from "@oculus/service";\nimport "node:fs";\n');
  file(
    "packages/service/dist/index.js",
    deedAtStart
      ? 'export {\n  blankDeedPdf,\n} from "./deed-pdf.js";\n'
      : 'export async function blankDeedPdf() { return (await import("./deed-pdf.js")).blankDeedPdf(); }\n',
  );
  file("packages/api/dist/cgi.bundle.js", "export const start = 1;\n");
  file("packages/api/dist/cgi.app.bundle.js", "export const all = 1;\n");
  file(
    "packages/service/dist/deed-pdf.js",
    'import {\n  PDFDocument,\n  rgb,\n} from "pdf-lib";\nimport fontkit from "@pdf-lib/fontkit";\n',
  );
}
const budgets = {
  adminJsGzipBytes: 1024,
  adminCssGzipBytes: 1024,
  adminIconsGzipBytes: 1024,
  startupModules: 10,
  bundleBytes: 1024,
  loadYardsticks: 2,
};
const bulky = Array.from({ length: 4000 }, (_, i) => `v${String(i * 7919)}`).join(";");

describe("the shared-hosting budgets (S-188b)", () => {
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("follows static imports and re-exports, not import()", () => {
    build();
    const lazy = startupGraph(root, [join(root, "packages/api/dist/cgi.js")]);
    expect(lazy.own.size).toBe(3);
    expect([...lazy.packages].sort()).toEqual(["fastify"]);
    rmSync(root, { recursive: true, force: true });
    build({ deedAtStart: true });
    const eager = startupGraph(root, [join(root, "packages/api/dist/cgi.js")]);
    expect(eager.own.size).toBe(4);
    expect([...eager.packages].sort()).toEqual(["@pdf-lib/fontkit", "fastify", "pdf-lib"]);
  });

  it("looks into a package's other entry points too (S-2038)", () => {
    build();
    file(
      "packages/core/package.json",
      JSON.stringify({ exports: { "./site-checks": { import: "./dist/site-checks.js" } } }),
    );
    file("packages/core/dist/site-checks.js", 'import "saxes";\n');
    file("packages/api/dist/a.js", 'import { check } from "@oculus/core/site-checks";\n');
    const { problems, facts } = checkBudgets(root, budgets);
    expect(facts.join("\n")).toContain("one-request start-up: 3 of Oculus's modules");
    expect(problems.join("\n")).toContain("site-checks.js is loaded by every request");
    expect(problems.join("\n")).toContain("saxes is loaded by every request");
  });

  it("passes a build within its budgets", () => {
    build();
    expect(checkBudgets(root, budgets).problems).toEqual([]);
  });

  it("fails a build that loads pdf-lib at start-up", () => {
    build({ deedAtStart: true });
    const { problems } = checkBudgets(root, budgets);
    expect(problems.join("\n")).toContain("pdf-lib is loaded by every request");
  });

  it("fails a build that loads nodemailer at start-up (S-188e), not one that loads it when used", () => {
    build();
    file("packages/api/dist/a.js", 'import nodemailer from "nodemailer";\n');
    expect(checkBudgets(root, budgets).problems.join("\n")).toContain(
      "nodemailer is loaded by every request",
    );
    file("packages/api/dist/a.js", 'export const m = () => import("nodemailer");\n');
    expect(checkBudgets(root, budgets).problems).toEqual([]);
  });

  it("fails an admin bundle over its budget, and too many modules at start-up", () => {
    build({ js: Array.from({ length: 4000 }, (_, i) => `v${String(i * 7919)}`).join(";") });
    const { problems } = checkBudgets(root, { ...budgets, startupModules: 2 });
    expect(problems.join("\n")).toContain("The admin's first load is");
    expect(problems.join("\n")).toContain("over its budget of 2");
  });

  it("holds the artifact icons' drawings to their own budget, apart from the admin's", () => {
    build({ icons: bulky });
    const { problems, facts } = checkBudgets(root, budgets);
    expect(problems.join("\n")).toContain("The artifact icons' drawings are");
    expect(problems.join("\n")).not.toContain("The admin's first load is");
    expect(facts.join("\n")).toContain("artifact icon drawings:");
    rmSync(root, { recursive: true, force: true });
    build({ js: bulky });
    expect(checkBudgets(root, budgets).problems.join("\n")).not.toContain("icons' drawings");
  });

  it("fails a build that loads the checks of pages, headers and footers at start-up (S-551)", () => {
    build();
    file("packages/core/dist/index.js", "export const a = 1;\n");
    file("packages/core/dist/site-pages.js", "export const check = 1;\n");
    file("packages/core/dist/blueprint/check.js", "export const check = 1;\n");
    file("packages/api/dist/a.js", 'export * from "@oculus/core";\n');
    expect(checkBudgets(root, budgets).problems).toEqual([]);
    file(
      "packages/core/dist/index.js",
      'export * from "./site-pages.js";\nexport * from "./blueprint/check.js";\n',
    );
    const { problems } = checkBudgets(root, budgets);
    expect(problems.join("\n")).toContain("site-pages.js is loaded by every request");
    expect(problems.join("\n")).toContain("check.js is loaded by every request");
  });

  it("holds each one-file bundle to its size, the always-running app's too (S-550)", () => {
    build();
    expect(checkBudgets(root, budgets).facts.join("\n")).toContain("cgi.app.bundle.js: 0.0 MB");
    file("packages/api/dist/cgi.app.bundle.js", bulky);
    expect(checkBudgets(root, budgets).problems.join("\n")).toContain(
      "cgi.app.bundle.js is 0.0 MB, over",
    );
    file("packages/api/dist/cgi.app.bundle.js", "1");
    file("packages/api/dist/always-on.js", 'import "node:fs";\n');
    file("packages/api/dist/always-on.bundle.js", bulky);
    expect(checkBudgets(root, budgets).problems.join("\n")).toContain("always-on.bundle.js is");
  });

  it("fails a build with no bundle, or one older than the server's files: hosts wouldn't run it (S-550)", () => {
    build();
    const bundle = join(root, "packages/api/dist/cgi.bundle.js");
    utimesSync(bundle, new Date(0), new Date(0));
    expect(checkBudgets(root, budgets).problems.join("\n")).toContain(
      "missing or older than cgi.js",
    );
    rmSync(bundle);
    expect(checkBudgets(root, budgets).problems.join("\n")).toContain(
      "missing or older than cgi.js",
    );
  });

  it("holds the bundle's load time to its budget in yardsticks, not milliseconds (S-550)", () => {
    build();
    const asked = [];
    const answer = (ok) => (path, budget) => {
      asked.push([path, budget]);
      return { ok, ms: 900, yardstickMs: 600, ratio: 1.5 };
    };
    const good = checkLoad(root, budgets, answer(true));
    expect(good.problems).toEqual([]);
    expect(good.facts[0]).toContain("900 ms on this machine, 1.50 times the yardstick's 600 ms");
    expect(checkLoad(root, budgets, answer(false)).problems[0]).toContain(
      "takes too long to start",
    );
    expect(asked[0]).toEqual([join(root, "packages/api/dist/cgi.app.bundle.js"), 2]);
  });

  it("keeps the module count a budget while the unbundled files are the fallback (S-550)", () => {
    expect(BUDGETS.startupModules).toBeLessThanOrEqual(332);
    expect(BUDGETS.bundleBytes).toBeLessThanOrEqual(18 * 1024 * 1024);
    expect(BUDGETS.loadYardsticks).toBeLessThanOrEqual(1.7);
  });

  it("says when the server isn't built", () => {
    build();
    rmSync(join(root, "packages/api/dist"), { recursive: true });
    expect(checkBudgets(root, budgets).problems.join("\n")).toContain("isn't built");
  });

  it("counts only the admin's first load once index.html is built: a screen loaded with import() is left out (S-546)", () => {
    build();
    file(
      "packages/admin/dist/index.html",
      '<script type="module" src="/assets/index.js"></script><link rel="modulepreload" href="/assets/vendor.js">',
    );
    file(
      "packages/admin/dist/assets/index.js",
      'import{a}from"./shared.js";const s=()=>import("./screen.js");',
    );
    file("packages/admin/dist/assets/vendor.js", "v");
    file("packages/admin/dist/assets/shared.js", "s");
    file("packages/admin/dist/assets/screen.js", bulky);
    const first = adminFirstLoad(root);
    expect(first.files).toBe(3);
    expect(checkBudgets(root, budgets).problems).toEqual([]);
    file("packages/admin/dist/assets/shared.js", bulky);
    expect(checkBudgets(root, budgets).problems.join("\n")).toContain("The admin's first load is");
  });
});
