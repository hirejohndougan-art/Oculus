/**
 * The admin's words come with their screens (S-553). The catalogs
 * (packages/core/src/catalogs) stay whole, one key once; when the admin is
 * built, this reads which file shows which key and gives every key to one
 * part:
 *
 * - `first`: the keys of what the first load draws (main.tsx and everything
 *   it imports: sign-in, the frame, the home page, the records list);
 * - every other part: the keys that share a beginning
 *   (`admin.loans.loan_screen`, `wizard.team`), which is nearly always one
 *   screen's.
 *
 * Each file then imports the parts it shows, so a screen's words are in the
 * files fetched with it (lazyScreen.tsx). Another language's words are in a
 * few files of many parts each (`languageGroups`), fetched only for a person
 * who reads that language.
 *
 * How a file's keys are found: a key written whole anywhere in it
 * (`t("common.save")`, a table of labels), and every key that starts as a
 * template does (`t(`care.state.${s}`)`). A key only put together some other
 * way can't be found; words.test.ts fails for one, and in the browser it
 * shows as the key while the whole catalog is fetched (i18n.ts).
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import ts from "typescript";
import type { Plugin } from "vite";

export type Words = Readonly<Record<string, string>>;

export interface WordsPlan {
  /** Each part's keys, in the catalog's order; `first` is the first load's. */
  readonly parts: ReadonlyMap<string, readonly string[]>;
  /** The parts each file shows words from. */
  readonly partsOf: ReadonlyMap<string, readonly string[]>;
  /** The files of the first load. */
  readonly firstLoad: ReadonlySet<string>;
  /** Keys no file of the admin shows (the public sites' words, or words nothing uses). */
  readonly unused: readonly string[];
}

export const FIRST = "first";
const SCRIPT = /\.[jt]sx?$/;
const NOT_BUILT = /\.(?:test|fixtures|attacks|d)\.[jt]sx?$/;

function scriptsIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return scriptsIn(path);
    return SCRIPT.test(entry.name) && !NOT_BUILT.test(entry.name) ? [path] : [];
  });
}

interface FileFacts {
  readonly keys: ReadonlySet<string>;
  /** The files it imports with an ordinary import (types left out). */
  readonly now: readonly string[];
}

/** The keys a file shows and what it loads with it. */
export function readFile(
  file: string,
  text: string,
  english: Words,
  allKeys: readonly string[] = Object.keys(english),
): FileFacts {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const keys = new Set<string>();
  const now: string[] = [];
  /** Every key that starts so: `head` ends at a full stop or partway through a word. */
  const startingWith = (head: string): void => {
    if (!/^[a-z][a-z0-9_]*\./.test(head)) return;
    for (const key of allKeys) if (key.startsWith(head)) keys.add(key);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const typeOnly = ts.isImportDeclaration(node)
        ? node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword
        : node.isTypeOnly;
      const from = node.moduleSpecifier;
      if (!typeOnly && from !== undefined && ts.isStringLiteral(from)) {
        const target = scriptAt(file, from.text);
        if (target !== undefined) now.push(target);
      }
      return;
    }
    if (ts.isStringLiteralLike(node)) {
      if (Object.hasOwn(english, node.text)) keys.add(node.text);
      else if (node.text.endsWith(".")) startingWith(node.text);
    } else if (ts.isTemplateExpression(node)) startingWith(node.head.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { keys, now };
}

/** The keys a file gives `t()` written whole, a choice between two included (`t(on ? "a.b" : "a.c")`). */
export function keysAskedFor(file: string, text: string): readonly string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  // Only the words' own `t`: a few files have another function of that name.
  const words = source.statements.some(
    (s) =>
      ts.isImportDeclaration(s) &&
      ts.isStringLiteral(s.moduleSpecifier) &&
      /(?:^|\/)i18n$/.test(s.moduleSpecifier.text) &&
      /\bt\b/.test(s.importClause?.getText(source) ?? ""),
  );
  if (!words) return [];
  const keys: string[] = [];
  const whole = (node: ts.Expression | undefined): void => {
    if (node === undefined) return;
    if (ts.isStringLiteralLike(node)) keys.push(node.text);
    else if (ts.isParenthesizedExpression(node)) whole(node.expression);
    else if (ts.isConditionalExpression(node)) {
      whole(node.whenTrue);
      whole(node.whenFalse);
    }
  };
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "t"
    ) {
      whole(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return keys;
}

function scriptAt(from: string, spec: string): string | undefined {
  if (!spec.startsWith(".")) return undefined;
  const base = resolve(dirname(from), spec);
  return [
    base,
    ...["ts", "tsx", "js", "jsx"].flatMap((e) => [`${base}.${e}`, join(base, `index.${e}`)]),
  ].find((f) => SCRIPT.test(f) && existsSync(f));
}

/** The part a key outside the first load is in: the beginning it shares with its screen's others. */
export function partName(key: string): string {
  const pieces = key.split(".");
  const kept = pieces[0] === "admin" ? 3 : 2;
  return pieces.slice(0, Math.max(1, Math.min(kept, pieces.length - 1))).join(".");
}

/** Which part every key is in, and which parts each file needs. */
export function planWords(src: string, english: Words, main = join(src, "main.tsx")): WordsPlan {
  const all = Object.keys(english);
  const files = new Map(
    scriptsIn(src).map((file) => [file, readFile(file, readFileSync(file, "utf8"), english, all)]),
  );
  const firstLoad = new Set<string>();
  const queue = [main];
  while (queue.length > 0) {
    const file = queue.pop() ?? "";
    const facts = files.get(file);
    if (facts === undefined || firstLoad.has(file)) continue;
    firstLoad.add(file);
    queue.push(...facts.now);
  }
  const first = new Set<string>();
  for (const file of firstLoad) for (const key of files.get(file)?.keys ?? []) first.add(key);
  const used = new Set([...files.values()].flatMap((f) => [...f.keys]));
  const parts = new Map<string, string[]>();
  const unused: string[] = [];
  const partOf = (key: string): string => (first.has(key) ? FIRST : partName(key));
  for (const key of all) {
    if (!used.has(key)) unused.push(key);
    else parts.set(partOf(key), [...(parts.get(partOf(key)) ?? []), key]);
  }
  const partsOf = new Map(
    [...files].map(([file, facts]) => [file, [...new Set([...facts.keys].map(partOf))].sort()]),
  );
  return { parts, partsOf, firstLoad, unused };
}

const WORDS = "virtual:oculus-words/";
/** About how many characters of another language's words one file holds. */
const GROUP_CHARS = 150_000;

/**
 * Which file of another language's words each part is in (S-467): the first
 * load's on its own, the others together in a few files, in the order they
 * are planned. A file for every part would double the admin's number of
 * files, which the server limits (admin-files.ts), for words only some
 * people read.
 */
export function languageGroups(plan: Pick<WordsPlan, "parts">, words: Words): Map<string, string> {
  const groups = new Map<string, string>();
  let group = 1;
  let chars = 0;
  for (const [part, keys] of plan.parts) {
    if (part === FIRST) {
      groups.set(part, FIRST);
      continue;
    }
    const size = keys.reduce((n, key) => n + key.length + (words[key]?.length ?? 0), 0);
    if (chars > 0 && chars + size > GROUP_CHARS) {
      group += 1;
      chars = 0;
    }
    chars += size;
    groups.set(part, `group-${String(group)}`);
  }
  return groups;
}

/** The words of `keys` that a catalog has. */
function pick(catalog: Words, keys: readonly string[]): Record<string, string> {
  return Object.fromEntries(
    keys.flatMap((key) => {
      const text = Object.hasOwn(catalog, key) ? catalog[key] : undefined;
      return text === undefined ? [] : [[key, text]];
    }),
  );
}

/** The Vite plugin: only when building; the dev server and the tests have the whole catalog. */
export function wordsByScreen(options: {
  readonly src: string;
  readonly catalogs: () => Promise<{
    readonly english: Words;
    readonly others: Readonly<Record<string, Words>>;
  }>;
}): Plugin {
  let plan: WordsPlan | undefined;
  let english: Words = {};
  let others: Readonly<Record<string, Words>> = {};
  let groups = new Map<string, Map<string, string>>();
  const i18n = join(options.src, "i18n.ts");
  return {
    name: "oculus-words-by-screen",
    apply: "build",
    enforce: "pre",
    config: () => ({ define: { __OCULUS_WORDS_BY_SCREEN__: "true" } }),
    async buildStart() {
      ({ english, others } = await options.catalogs());
      const planned = planWords(options.src, english);
      plan = planned;
      groups = new Map(
        Object.entries(others).map(([tag, words]) => [tag, languageGroups(planned, words)]),
      );
    },
    resolveId: (id) => (id.startsWith(WORDS) ? `\0${id}` : undefined),
    load(id) {
      if (!id.startsWith(`\0${WORDS}`)) return undefined;
      const name = id.slice(WORDS.length + 1);
      const at = name.indexOf("/");
      const language = at < 0 ? undefined : name.slice(0, at);
      if (language !== undefined) {
        const group = name.slice(at + 1);
        const keys = [...(groups.get(language) ?? [])].flatMap(([part, its]) =>
          its === group ? (plan?.parts.get(part) ?? []) : [],
        );
        return `export default ${JSON.stringify(pick(others[language] ?? {}, keys))};`;
      }
      const keys = plan?.parts.get(name);
      if (keys === undefined) throw new Error(`There is no part of the words called ${name}.`);
      const translated = Object.entries(others)
        .filter(([, catalog]) => keys.some((key) => Object.hasOwn(catalog, key)))
        .map(
          ([tag]) =>
            `${JSON.stringify(tag)}: () => import(${JSON.stringify(`${WORDS}${tag}/${groups.get(tag)?.get(name) ?? FIRST}`)}).then((m) => m.default)`,
        );
      return {
        code: [
          `import { addScreenWords } from ${JSON.stringify(i18n.split(sep).join("/"))};`,
          `addScreenWords(${JSON.stringify(pick(english, keys))}, {${translated.join(", ")}});`,
        ].join("\n"),
        moduleSideEffects: true,
      };
    },
    transform(code, id) {
      const parts = plan?.partsOf.get(resolve(id.split("?")[0] ?? id));
      if (parts === undefined || parts.length === 0 || id.startsWith("\0")) return undefined;
      const imports = parts.map((part) => `import ${JSON.stringify(WORDS + part)};`).join("");
      return { code: `${imports}${code}`, map: null };
    },
  };
}
