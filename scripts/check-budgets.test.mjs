// The shared-hosting budgets (S-188b): a made-up build in a temporary folder.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { adminFirstLoad, checkBudgets, startupGraph } from "./check-budgets.mjs";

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
