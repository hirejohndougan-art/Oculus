// Every screen is fetched when it is opened (S-552): the code of the first
// load is the sign-in, the frame, the home page and the records list, and a
// new route that adds its screen to it fails here. See lazyScreen.tsx.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = dirname(fileURLToPath(import.meta.url));

/**
 * The only modules App.tsx and SiteHome.tsx (the routes and a site's own)
 * may take a screen from with an ordinary import. Adding one makes every
 * person's first download larger: use lazyScreen() instead.
 */
const FIRST_LOAD = [
  "frame/Frame",
  "frame/Home",
  "frame/NotFound",
  "frame/SiteHome",
  "records/ItemList",
  "screens/AcceptInvitation",
  "screens/Code",
  "screens/ResetComplete",
  "screens/SignIn",
];
const ROUTE_FILES = ["App.tsx", "frame/SiteHome.tsx"];

const name = (file: string): string =>
  relative(SRC, file)
    .split(sep)
    .join("/")
    .replace(/\.tsx?$/, "");

function moduleFile(from: string, spec: string): string | undefined {
  if (!spec.startsWith(".")) return undefined;
  const base = resolve(dirname(from), spec);
  return [base, `${base}.ts`, `${base}.tsx`].find((f) => /\.tsx?$/.test(f) && existsSync(f));
}

interface Loads {
  /** Each module imported with an ordinary import, and the names taken from it. */
  readonly now: ReadonlyMap<string, readonly string[]>;
  /** Each module fetched with import(). */
  readonly later: readonly string[];
}

/** What a file loads with it and what it fetches later; types don't count. */
function loadsOf(file: string, text = readFileSync(file, "utf8")): Loads {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const now = new Map<string, readonly string[]>();
  const later: string[] = [];
  for (const s of source.statements) {
    const spec =
      (ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) &&
      s.moduleSpecifier !== undefined &&
      ts.isStringLiteral(s.moduleSpecifier)
        ? s.moduleSpecifier.text
        : undefined;
    if (spec === undefined) continue;
    const target = moduleFile(file, spec);
    if (target === undefined) continue;
    let names: string[] = [];
    if (ts.isImportDeclaration(s) && s.importClause !== undefined) {
      if (s.importClause.phaseModifier === ts.SyntaxKind.TypeKeyword) continue;
      if (s.importClause.name !== undefined) names.push(s.importClause.name.text);
      const bindings = s.importClause.namedBindings;
      if (bindings !== undefined && ts.isNamedImports(bindings)) {
        const values = bindings.elements.filter((e) => !e.isTypeOnly);
        if (values.length === 0 && names.length === 0) continue;
        names = [...names, ...values.map((e) => e.name.text)];
      }
    }
    if (ts.isExportDeclaration(s) && s.isTypeOnly) continue;
    now.set(target, names);
  }
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] !== undefined &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      const target = moduleFile(file, node.arguments[0].text);
      if (target !== undefined) later.push(target);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { now, later };
}

/** The tags a file draws (`<Donors />`), so an import that is a screen is told from a helper. */
function drawnTags(file: string, text = readFileSync(file, "utf8")): ReadonlySet<string> {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const tags = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      tags.add(node.tagName.getText(source));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return tags;
}

/** The screens a route file takes with an ordinary import, beyond the allowed ones. */
function screensWithTheFirstLoad(file: string, text?: string): string[] {
  const tags = drawnTags(file, text);
  return [...loadsOf(file, text).now]
    .filter(([module, names]) => {
      const m = name(module);
      if (FIRST_LOAD.includes(m) || m.startsWith("components/")) return false;
      // A small wrapper that fetches its screen itself (loans/lazy.tsx, SiteSetupLazy.tsx).
      if (/(?:^|\/)lazy$|Lazy$/.test(m)) return false;
      return names.some((n) => tags.has(n));
    })
    .map(([module]) => name(module));
}

describe("the admin's screens load when they are opened (S-552)", () => {
  it.each(ROUTE_FILES)("%s takes no other screen with the first load", (file) => {
    expect(screensWithTheFirstLoad(join(SRC, file))).toEqual([]);
  });

  it("no file uses React's own lazy, which takes the whole admin off the screen when a file is gone (S-2011)", () => {
    const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter(
      (f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && f !== "lazyScreen.tsx",
    );
    expect(files.length).toBeGreaterThan(100);
    const own = files.filter((f) =>
      /import \{[^}]*\blazy\b[^}]*\} from "react"|\bReact\.lazy\b/.test(
        readFileSync(join(SRC, f), "utf8"),
      ),
    );
    expect(own).toEqual([]);
  });

  it("would say so for a route added the old way", () => {
    const file = join(SRC, "App.tsx");
    const text = readFileSync(file, "utf8")
      .replace(/^import /m, 'import { Donors as OldWay } from "./accessions/Donors";\nimport ')
      .replace("<SignIn />", "<OldWay />");
    expect(screensWithTheFirstLoad(file, text)).toEqual(["accessions/Donors"]);
  });

  it("brings no screen in by the back door: nothing the first load imports is fetched later too", () => {
    const seen = new Set<string>();
    const by = new Map<string, string>();
    const queue = [join(SRC, "main.tsx")];
    while (queue.length > 0) {
      const file = queue.pop() ?? "";
      if (seen.has(file)) continue;
      seen.add(file);
      for (const target of loadsOf(file).now.keys()) {
        if (!by.has(target)) by.set(target, name(file));
        queue.push(target);
      }
    }
    const fetched = new Set<string>();
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.tsx?$/.test(path) && !/\.(?:test|fixtures)\./.test(path)) {
          for (const target of loadsOf(path).later) fetched.add(target);
        }
      }
    };
    walk(SRC);
    expect(fetched.size).toBeGreaterThan(80);
    expect(
      [...fetched].filter((f) => seen.has(f)).map((f) => `${name(f)}, by ${by.get(f) ?? "?"}`),
    ).toEqual([]);
  });
});
