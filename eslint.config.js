import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import { dbRules } from "./eslint.db-rules.js";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "mockup/**",
      "tools/mockup-generator/**",
      ".gate/**",
      // Copied from Blueprint, which lints them itself (T-199b, D-634).
      "packages/admin/src/builder/blueprint/**/*.{js,jsx}",
    ],
  },
  js.configs.recommended,
  {
    files: ["**/*.{ts,mts,cts,tsx}"],
    extends: [...tseslint.configs.strictTypeChecked, ...tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  // The admin's React code (D-073): the rules of hooks, and their newer
  // checks (purity, refs, effects) from the plugin's recommended set.
  {
    files: ["packages/admin/**/*.{ts,tsx}"],
    ...reactHooks.configs.flat.recommended,
  },
  {
    files: ["scripts/**/*.mjs", "*.js", "packages/admin/e2e/*.mjs"],
    languageOptions: {
      globals: { process: "readonly", console: "readonly" },
    },
  },
  // The Claude Desktop extension (S-3410), run by the Claude app's Node.js.
  {
    files: ["packages/api/claude-desktop/*.mjs"],
    languageOptions: {
      globals: Object.fromEntries(
        ["Buffer", "clearTimeout", "process", "setTimeout", "URL", "URLSearchParams"].map(
          (name) => [name, "readonly"],
        ),
      ),
    },
  },
  // The old map page's script (T-215), bundled for browsers.
  {
    files: ["packages/api/browser/*.js"],
    languageOptions: {
      globals: Object.fromEntries(
        [
          "clearTimeout",
          "console",
          "createImageBitmap",
          "devicePixelRatio",
          "document",
          "DOMParser",
          "fetch",
          "location",
          "matchMedia",
          "MessageChannel",
          "ResizeObserver",
          "setTimeout",
        ].map((name) => [name, "readonly"]),
      ),
    },
  },
  ...dbRules,
);
