// The page builder's .jsx files are neither type-checked nor linted, so a name
// left behind when its import goes is found by nobody until its button is
// pressed ("Slides" in a header, S-3240). This looks for one.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Linter } from "eslint";
import { expect, it } from "vitest";

const FOLDER = "packages/admin/src/builder/blueprint";
const BROWSER = [
  "CSS",
  "CSSStyleSheet",
  "CustomEvent",
  "DOMParser",
  "NodeFilter",
  "ResizeObserver",
  "URLSearchParams",
  "clearInterval",
  "clearTimeout",
  "document",
  "getComputedStyle",
  "navigator",
  "requestAnimationFrame",
  "setInterval",
  "setTimeout",
  "window",
];

const missing = (code) =>
  new Linter()
    .verify(code, {
      languageOptions: {
        parserOptions: { ecmaFeatures: { jsx: true } },
        globals: Object.fromEntries(BROWSER.map((name) => [name, "readonly"])),
      },
      linterOptions: { reportUnusedDisableDirectives: "off" },
      rules: { "no-undef": "error" },
    })
    .filter((m) => m.fatal === true || m.ruleId === "no-undef")
    .map((m) => `${String(m.line)}: ${m.message}`);

it("finds a name that is used and never made", () => {
  expect(missing("import { a } from './a'; a(b);")).toEqual(["1: 'b' is not defined."]);
});

it("finds none in the page builder", () => {
  const files = readdirSync(FOLDER, { recursive: true }).filter((f) => /\.jsx?$/u.test(f));
  expect(files.length).toBeGreaterThan(10);
  expect(
    files.flatMap((f) => missing(readFileSync(join(FOLDER, f), "utf8")).map((m) => `${f}:${m}`)),
  ).toEqual([]);
});
