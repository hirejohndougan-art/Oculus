// Untranslated words (T-139a, D-387): counts the literal text each admin
// screen and each public-page module still holds instead of a message key,
// so the count can only go down as screens move their words into the
// catalogs (packages/core/src/catalogs/). `i18n-literals.test.mjs` fails
// when a file holds more than i18n-literals.json allows, or a new file
// holds any; `node scripts/i18n-literals.mjs --write` records the counts
// again after words are moved (never to let new ones in).
//
// The admin has none left (S-465): any literal in an admin file fails, and
// `--write` never records one.
//
// What counts:
// - admin (.tsx): JSX text with a letter in it, and string literals with a
//   letter given to the attributes people read (label, aria-label, title,
//   placeholder, alt, help, lead);
// - admin (.ts and .tsx, S-465): words outside the markup, in a table of
//   labels, a helper or a message: a string given to a property people read
//   (label, title, message …), and any string that reads as a sentence or a
//   title (a capital letter first, then more than one word);
// - public pages (packages/api/src/public-*.ts, and any other file there with
//   an `html` template): the text between tags in those templates, with a
//   letter in it.
// Tests and fixtures are left out.
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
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
/** The api modules that make pages visitors read (S-397): by name, words built apart included. */
const PUBLIC_MODULE = /^public-.*\.ts$/;
/** And any other that writes markup, so a new page can't be missed for its name (S-2039). */
const WRITES_MARKUP = /\bhtml`/;

/** Whether an api file is one of them. */
export function makesPages(name, source) {
  return PUBLIC_MODULE.test(name) || WRITES_MARKUP.test(source);
}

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

/** Names and record text that are the same in every language, or are saved as they are. */
const SAME_EVERYWHERE = new Set([
  // Typefaces' own names (sitedesign/types.ts).
  "Open Sans",
  "Atkinson Hyperlegible",
  "Nunito Sans",
  "IBM Plex Sans",
  "IBM Plex Mono",
  "Cormorant Garamond",
  "Roboto",
  "Lora",
  "Inter",
  // Codecs' own names (records/mediaDetails.ts).
  "MPEG-4 Part 2",
  "Motion JPEG",
  "Apple Lossless",
  "H.265 (HEVC)",
  // A mark inside a JPEG file (records/photoMetadata.ts).
  "Photoshop 3.0\u0000",
  "Creative Commons",
  // The reason saved with a record's change, in the organization's records.
  "Linked a name typed as text to its authority (Link typed names).",
]);
/** Files of a site's own text, or of drawings: not words of the admin. */
const NOT_ADMIN_WORDS =
  /(?:^|\/)(?:sitedesign\/legal-starters\.ts|icons\/[^/]+\.ts|builder\/blueprint\/.*)$/;
const READ_PROPERTIES = new Set([
  "label",
  "title",
  "heading",
  "lead",
  "help",
  "summary",
  "placeholder",
  "text",
  "description",
  "message",
  "question",
  "why",
  "note",
  "notice",
]);
/** A capital letter first, then more than one word. */
const SENTENCE = /^\p{Lu}[\p{L}'’,-]* .*\p{L}{2}/u;
/** A key of the catalog, or a word only the code reads: no capital, no space. */
const NOT_WORDS = /^[^\s\p{Lu}]+$/u;

/** Words of an admin file outside its markup (S-465): labels, helpers and messages. */
export function adminWordsInCode(source, fileName = "x.ts") {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  let n = 0;
  /** Not shown to anyone: code compares it, throws it, looks something up or styles with it. */
  const forCode = (node) => {
    const p = node.parent;
    if (ts.isImportDeclaration(p) || ts.isLiteralTypeNode(p) || ts.isCaseClause(p)) return true;
    if (ts.isElementAccessExpression(p) || ts.isTaggedTemplateExpression(p)) return true;
    if (ts.isBinaryExpression(p) && /^[!=]==?$/.test(p.operatorToken.getText(file))) return true;
    if (ts.isNewExpression(p) || (ts.isPropertyAssignment(p) && p.name === node)) return true;
    if (ts.isCallExpression(p) && /^console\./.test(p.expression.getText(file))) return true;
    // Markup is adminLiterals' to count.
    return ts.isJsxAttribute(p) || (ts.isJsxExpression(p) && !ts.isJsxAttribute(p.parent));
  };
  const visit = (node) => {
    const plain = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
    if ((plain || ts.isTemplateExpression(node)) && !forCode(node)) {
      const text = plain
        ? node.text
        : [node.head.text, ...node.templateSpans.map((x) => `1${x.literal.text}`)].join("");
      const p = node.parent;
      const read =
        ts.isPropertyAssignment(p) &&
        READ_PROPERTIES.has(p.name.getText(file)) &&
        LETTER.test(text) &&
        !NOT_WORDS.test(text) &&
        plain;
      if ((read || SENTENCE.test(text)) && !SAME_EVERYWHERE.has(text)) n++;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return n;
}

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

/** A piece of a tag made on its own: attributes (`aria-current="true"`), or a bare one (`required`). */
const TAG_PIECE =
  /^\s*(?:(?:[a-z][\w-]*="[^"]*"|required|checked|selected|open|disabled|hidden|data-[\w-]+)\s*)+$/;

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
    if (TAG_PIECE.test(text)) return;
    // Text outside tags only: attribute values and tag names don't count as text.
    for (const chunk of text.replace(/<[^>]*>?/g, "\u0000").split("\u0000")) {
      if (LETTER.test(strip(chunk))) n++;
    }
    for (const tag of text.match(/<[^>]*>/g) ?? []) {
      for (const m of tag.matchAll(TAG_WORDS)) if (LETTER.test(strip(m[1] ?? ""))) n++;
    }
  };
  const isWords = (e) =>
    (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) &&
    LETTER.test(e.text.replace(/\{\w+\}/g, "")) &&
    // A key of the catalog isn't words.
    !/^[a-z0-9_]+(?:\.[a-z0-9_]+)+$/.test(e.text);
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
    (n) => /\.tsx?$/.test(n) && !n.endsWith(".d.ts") && notTest(n),
  )) {
    const text = readFileSync(path, "utf8");
    const name = relative(ROOT, path).split(sep).join("/");
    const n =
      (path.endsWith(".tsx") ? adminLiterals(text, path) : 0) +
      (NOT_ADMIN_WORDS.test(name) ? 0 : adminWordsInCode(text, path));
    if (n > 0) counts[name] = n;
  }
  for (const path of files(
    join(ROOT, "packages/api/src"),
    (n) => n.endsWith(".ts") && notTest(n),
  )) {
    const text = readFileSync(path, "utf8");
    if (!makesPages(basename(path), text)) continue;
    const n = publicLiterals(text, path);
    if (n > 0) counts[relative(ROOT, path).split(sep).join("/")] = n;
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

const isAdmin = (file) => file.startsWith("packages/admin/");

/**
 * What the counts break: files over their allowance, new files with any,
 * files whose count fell without the baseline being lowered (a ratchet that
 * only goes down), and baseline entries for files that no longer have any.
 */
export function overAllowance(counts, baseline) {
  const problems = [];
  for (const [file, n] of Object.entries(counts)) {
    // The admin has no allowance (S-465), whatever the file says.
    const allowed = isAdmin(file) ? 0 : (baseline[file] ?? 0);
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
    const words = overAllowance(
      Object.fromEntries(Object.entries(counts).filter(([file]) => isAdmin(file))),
      {},
    );
    if (words.length > 0) {
      for (const p of words) console.error(p);
      process.exit(1);
    }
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
