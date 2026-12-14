// Untranslated words (T-139a, D-387): counts the literal text each admin
// screen and each public-page module still holds instead of a message key,
// so the count can only go down as screens move their words into the
// catalogs (packages/core/src/catalogs/). `i18n-literals.test.mjs` fails
// when a file holds more than i18n-literals.json allows, or a new file
// holds any; `node scripts/i18n-literals.mjs --write` records the counts
// again after words are moved (never to let new ones in).
//
// What counts:
// - admin (.tsx): JSX text with a letter in it, and string literals with a
//   letter given to the attributes people read (label, aria-label, title,
//   placeholder, alt, help, lead);
// - public pages (packages/api/src/public-*.ts): the text between tags in
//   `html` templates, with a letter in it.
// Tests and fixtures are left out.
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = fileURLToPath(new globalThis.URL("..", import.meta.url));
export const BASELINE = join(ROOT, "i18n-literals.json");

const READ_ATTRIBUTES = new Set([
  "label",
  "aria-label",
  "title",
  "placeholder",
  "alt",
  "help",
  "lead",
  "text",
  "heading",
]);
const LETTER = /\p{L}/u;
/** The api modules that make pages visitors read (S-397). */
const PUBLIC_MODULE = /^public-.*\.ts$/;
const OTHER_PUBLIC_MODULES = new Set([
  "deed-form-page.ts",
  "site-form-page.ts",
  "editor-bar.ts",
  "path-sites.ts",
  "pages.ts",
]);

function files(dir, test) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path, test));
    else if (test(name)) out.push(path);
  }
  return out;
}

const notTest = (name) => !/\.(test|fixtures|attacks)\./.test(name) && !name.includes(".test.");

/** Literal words in one admin .tsx file. */
export function adminLiterals(source, fileName = "x.tsx") {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let n = 0;
  const visit = (node) => {
    if (ts.isJsxText(node) && LETTER.test(node.text.replace(/&[a-z]+;|&#x?[0-9a-f]+;/gi, ""))) n++;
    // Words given as a value between tags: {"Save"}, {busy ? "Saving" : "Save"}, {`${n} records`}.
    if (ts.isJsxExpression(node) && node.expression !== undefined && ts.isJsxElement(node.parent)) {
      const words = (e) => {
        if (ts.isParenthesizedExpression(e)) return words(e.expression);
        if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e))
          return LETTER.test(e.text) ? 1 : 0;
        if (ts.isTemplateExpression(e)) {
          return [e.head.text, ...e.templateSpans.map((x) => x.literal.text)].some((x) =>
            LETTER.test(x),
          )
            ? 1
            : 0;
        }
        if (ts.isConditionalExpression(e)) return words(e.whenTrue) + words(e.whenFalse);
        if (ts.isBinaryExpression(e)) return words(e.left) + words(e.right);
        return 0;
      };
      n += words(node.expression);
    }
    if (
      ts.isJsxAttribute(node) &&
      READ_ATTRIBUTES.has(node.name.getText(file)) &&
      node.initializer !== undefined
    ) {
      const init = node.initializer;
      const literal = ts.isStringLiteral(init)
        ? init
        : ts.isJsxExpression(init) &&
            init.expression !== undefined &&
            (ts.isStringLiteral(init.expression) ||
              ts.isNoSubstitutionTemplateLiteral(init.expression))
          ? init.expression
          : undefined;
      if (literal !== undefined && LETTER.test(literal.text)) n++;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return n;
}

const PROPERTY_WORDS = new Set([
  "label",
  "title",
  "heading",
  "lead",
  "summary",
  "placeholder",
  "alt",
  "text",
  "description",
  "message",
  "ariaLabel",
]);
const TAG_WORDS = /(?:^|\s)(?:alt|title|aria-label|placeholder)="([^"]*)"/g;

/**
 * Literal words in one visitor-facing module (S-397):
 * - the text between tags in `html` templates, counted across `${}` gaps
 *   (a tag that holds a `${}` is still one tag, so its attributes don't
 *   count as text);
 * - the words people read in attributes (`alt`, `title`, `aria-label`,
 *   `placeholder`) given as plain text in those templates;
 * - words built in helpers and passed in: a string given to a property
 *   named label, title, heading, lead, summary, placeholder, alt, text,
 *   description, message or ariaLabel, and a fallback words string
 *   (`x ?? "Recent additions"`).
 */
export function publicLiterals(source, fileName = "x.ts") {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  let n = 0;
  const strip = (text) =>
    text
      .replace(/&[a-z]+;|&#x?[0-9a-f]+;/gi, "")
      .split("\u0001")
      .join("");
  const count = (text) => {
    // Text outside tags only: attribute values and tag names don't count as text.
    for (const chunk of text.replace(/<[^>]*>?/g, "\u0000").split("\u0000")) {
      if (LETTER.test(strip(chunk))) n++;
    }
    for (const tag of text.match(/<[^>]*>/g) ?? []) {
      for (const m of tag.matchAll(TAG_WORDS)) if (LETTER.test(strip(m[1] ?? ""))) n++;
    }
  };
  const isWords = (e) =>
    (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) && LETTER.test(e.text);
  const visit = (node) => {
    if (ts.isTaggedTemplateExpression(node) && node.tag.getText(file) === "html") {
      const t = node.template;
      if (ts.isNoSubstitutionTemplateLiteral(t)) count(t.text);
      else {
        // One marker where each `${}` was, so a tag split by one stays one tag.
        count([t.head.text, ...t.templateSpans.map((x) => `\u0001${x.literal.text}`)].join(""));
      }
    }
    if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
      PROPERTY_WORDS.has(node.name.text) &&
      isWords(node.initializer)
    ) {
      n++;
    }
    if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
        node.operatorToken.kind === ts.SyntaxKind.BarBarToken) &&
      isWords(node.right) &&
      /\s/.test(node.right.text.trim())
    ) {
      n++;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return n;
}

/** Every counted file's literals, by path from the repository root. */
export function countAll() {
  const counts = {};
  for (const path of files(
    join(ROOT, "packages/admin/src"),
    (n) => n.endsWith(".tsx") && notTest(n),
  )) {
    const n = adminLiterals(readFileSync(path, "utf8"), path);
    if (n > 0) counts[relative(ROOT, path).split(sep).join("/")] = n;
  }
  for (const path of files(
    join(ROOT, "packages/api/src"),
    (n) => (PUBLIC_MODULE.test(n) || OTHER_PUBLIC_MODULES.has(n)) && notTest(n),
  )) {
    const n = publicLiterals(readFileSync(path, "utf8"), path);
    if (n > 0) counts[relative(ROOT, path).split(sep).join("/")] = n;
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * What the counts break: files over their allowance, new files with any,
 * files whose count fell without the baseline being lowered (a ratchet that
 * only goes down), and baseline entries for files that no longer have any.
 */
export function overAllowance(counts, baseline) {
  const problems = [];
  for (const [file, n] of Object.entries(counts)) {
    const allowed = baseline[file] ?? 0;
    if (n > allowed) {
      problems.push(
        `${file}: ${String(n)} literal texts, ${String(allowed)} allowed. Put new words in the English catalog (packages/core/src/catalogs/en.ts) and show them with t().`,
      );
    } else if (n < allowed) {
      problems.push(
        `${file}: ${String(n)} literal texts but ${String(allowed)} allowed. Lower i18n-literals.json with \`node scripts/i18n-literals.mjs --write\` so the gain can't be lost.`,
      );
    }
  }
  for (const file of Object.keys(baseline)) {
    if (!(file in counts)) {
      problems.push(
        `${file}: no literal texts left (or the file is gone). Drop its entry with \`node scripts/i18n-literals.mjs --write\`.`,
      );
    }
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const counts = countAll();
  if (process.argv.includes("--write")) {
    writeFileSync(BASELINE, `${JSON.stringify(counts, null, 2)}\n`);
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    console.log(
      `Wrote ${relative(ROOT, BASELINE)}: ${String(total)} literal texts in ${String(Object.keys(counts).length)} files.`,
    );
  } else {
    const problems = overAllowance(counts, JSON.parse(readFileSync(BASELINE, "utf8")));
    for (const p of problems) console.error(p);
    process.exit(problems.length === 0 ? 0 : 1);
  }
}
