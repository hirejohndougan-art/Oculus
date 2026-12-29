// `npm run budgets` (S-188b, D-273): what Oculus costs a shared host, checked
// by the gate after the build, so a change that makes it heavier fails.
//
// 1. The admin's bundle: its JavaScript and CSS, gzipped (what a browser
//    downloads on a first visit), against budgets with headroom over today.
//    The artifact icons' drawings (T-124, D-294) are a file of their own,
//    loaded after the first screen, with a budget of their own.
// 2. What one-request mode loads to answer any request (SH-1: every request
//    starts Oculus afresh): the static import graph of packages/api/dist/
//    cgi.js and always-on.js. Packages only some requests need (deed PDFs)
//    must not be in it; they are loaded with `import()` when used. The
//    number of Oculus's own modules loaded is held to a budget too.
// 3. What the hosts really run (S-550, D-760): the server bundled into one
//    file (S-268). Its size in bytes is checked, and so is how long it takes
//    to load, against a yardstick measured on the same machine at the same
//    moment (scripts/load-time.mjs), so a slow or busy machine fails nothing.
//
// The module count (2) is about the unbundled files, which every host falls
// back to when it has no bundle or the bundle fails (S-560). It stays a budget
// as long as that path is supported.
//
// `checkBudgets(root)` returns the problems; the command prints them and
// then times the bundle.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { checkLoadTime } from "./load-time.mjs";

export const BUDGETS = {
  // 2026-12-07: 430 KB of JavaScript and 8 KB of CSS, gzipped. Raised to
  // 496 KB the same evening (E3): main had reached 482 KB with the members,
  // gifts and researchers screens, and deaccessions add 4 KB. The budget
  // sums every chunk, so code splitting doesn't lower it; the admin is a
  // browser download kept in the browser's cache, never work on the host.
  // Raised to 504 KB (E2, 2026-12-07 22:30 CT): main reached 492 KB with
  // the sets screens, and T-141b's recording reader adds 5 KB, a chunk of
  // its own fetched only when a batch upload holds a recording. Raised to
  // 516 KB (E2, 2026-12-08 00:20 CT): main reached 503 KB, and T-141d's
  // recording player adds 4.5 KB, a chunk of its own fetched only when a
  // recording is played. Raised to 540 KB (J1 review, 2026-12-08 04:30 CT):
  // batch S2 adds the reading room, intake and exit, existing-scan and icon
  // picker screens (about 12 KB), and the builders running today add more
  // screens; the admin stays a cached browser download, never host work.
  // Raised to 570 KB (J1 review, 2026-12-08 14:00 CT): round 2's screens
  // (scan moves, category icons, the catalog, loan and team wizards, import,
  // reading room) and the English catalog's words reached 542 KB; Spanish
  // (T-139b) adds its own catalog next. Every new screen is a lazy chunk.
  // Raised to 600 KB (N13, 2026-12-14, D-510): main measured 557 KB, and the
  // page builder John asked for (T-131) is a lazy chunk of its own (12 KB
  // with T-131g's screen, more with its later parts) plus its words in the
  // catalog; the admin stays a cached browser download, never host work.
  // Raised to 640 KB (N13, 2026-12-14, D-515): with its parts through T-131r
  // the builder is a 40 KB chunk (its words in it, so the first download
  // went down by 5 KB), and the budget sums every chunk (602 KB measured).
  // (Those raises counted every chunk; since S-546 the lazy builder chunk is
  // no longer counted, so main's first-load budget below applies.)
  // Counts the first load only (John, 2026-12-14 15:45 CT, S-546): what a
  // browser downloads before the first screen (index.html's scripts and
  // everything they import statically). A screen loaded with import() is
  // fetched only when it is opened and is no longer counted; the total is
  // still printed.
  // Lowered from 570 KB to 330 KB (S-552, 2026-12-23): every screen but the
  // sign-in, the frame, the home page and the records list is fetched when it
  // is opened; 557 KB measured before, 286 KB after.
  // Lowered to 300 KB (S-553, the same day): the first screens' words are
  // part of this now, and only theirs (6 KB): the catalog fetched before the
  // first screen, 122 KB that this never counted, is gone. 264 KB measured.
  adminJsGzipBytes: 300 * 1024,
  // CSS counts the first load the same way (index.html's stylesheets; a lazy
  // screen's own stylesheet comes with it when opened), John's S-546 rule
  // applied to styles on 2026-12-14 with the page builder.
  // Lowered from 12 KB (S-552): 7.6 KB measured.
  adminCssGzipBytes: 10 * 1024,
  // 2026-12-07: the artifact icons' drawings, all 1,100 (103 KB, D-294).
  adminIconsGzipBytes: 112 * 1024,
  // 2026-12-07: 297 of Oculus's own modules for cgi.js and always-on.js.
  // Raised to 340 (John, 2026-12-14 17:59 CT, "allow it"): the page builder
  // (T-131) adds 8 modules that core's page check needs on every page read
  // (builder-layout, builder-blocks, rich-text and their browser-safe
  // helpers), so they can't wait for import(); 338 measured with main.
  // Lowered to 332, as measured (S-551, 2026-12-23): a published page is
  // trusted by the mark of the check it passed, so those modules, Blueprint's
  // and the checks of pages, headers and footers wait for import() again.
  startupModules: 332,
  // S-550 (2026-12-23): each one-file bundle (cgi.app.bundle.js, always-on.bundle.js)
  // measured 15.5 MB, everything loaded when used included, since one file
  // holds it all; Node reads the whole file at every start.
  bundleBytes: 18 * 1024 * 1024,
  // S-550 (2026-12-23): how long cgi.app.bundle.js takes to load (with nothing kept from an earlier start, S-997), as a multiple of
  // the yardstick's time on the same machine. Baseline on the build machine
  // (2 processors, Node 22): 320 to 350 ms against a yardstick of 230 to 260 ms,
  // 1.33 to 1.40 times; 1.34 to 1.46 with the processors kept busy on purpose.
  // 1.7 is about 90 ms more than today on that machine.
  loadYardsticks: 1.7,
};

/** The one-file bundles the hosts run, each with the file it was made from. */
export const BUNDLES = [
  ["cgi.bundle.js", "cgi.js"],
  ["cgi.app.bundle.js", "cgi.js"],
  ["always-on.bundle.js", "always-on.js"],
];

/** Packages that must be loaded only when used, never at start-up. */
// nodemailer: only a request that sends mail needs it (S-188e, D-313).
// saxes: only an EAD, EAC-CPF or MARCXML read needs it (S-268, D-377).
// bidi-js: only a PDF with right-to-left letters needs it (S-127a, D-536).
// regenerator-runtime: only a PDF in Devanagari needs it (S-127c, D-538).
export const LOAD_WHEN_USED = [
  "pdf-lib",
  "@pdf-lib/fontkit",
  "nodemailer",
  "saxes",
  "bidi-js",
  "regenerator-runtime",
];

/**
 * Core's modules only a full check of a page, header or footer needs, or the
 * drawing of a built one (S-551, D-761): never at start-up.
 */
export const CHECKS_WHEN_USED =
  /[\\/]core[\\/]dist[\\/](?:site-checks|site-pages|site-header-footer|builder-layout|builder-styles|builder-block-check|rich-text|blueprint[\\/][a-z-]+)\.js$/;

/** The artifact icons' drawings, a file of their own (D-294). */
const ICON_DRAWINGS = /^artifact-icon-drawings[-.]/;

/** Gzipped sizes of the admin's built JavaScript (the icon drawings apart) and CSS. */
export function adminBundle(root) {
  const assets = join(root, "packages", "admin", "dist", "assets");
  const sizes = { js: 0, css: 0, icons: 0, files: 0 };
  for (const name of readdirSync(assets)) {
    const kind = ICON_DRAWINGS.test(name)
      ? "icons"
      : name.endsWith(".js")
        ? "js"
        : name.endsWith(".css")
          ? "css"
          : undefined;
    if (kind === undefined) continue;
    sizes[kind] += gzipSync(readFileSync(join(assets, name)), { level: 9 }).length;
    sizes.files += 1;
  }
  return sizes;
}

/**
 * The admin's first load: the scripts index.html names (module scripts and
 * modulepreload links) and every chunk they import statically, gzipped.
 * `import()` chunks are fetched when a screen opens and aren't counted.
 * Without a built index.html, every chunk counts (as before S-546).
 */
export function adminFirstLoad(root) {
  const dist = join(root, "packages", "admin", "dist");
  const html = join(dist, "index.html");
  if (!existsSync(html)) {
    const all = adminBundle(root);
    return { js: all.js, css: all.css, files: undefined };
  }
  const text = readFileSync(html, "utf8");
  let css = 0;
  for (const m of text.matchAll(/<link\b[^>]*?href="([^"]+\.css)"[^>]*>/g)) {
    const file = join(dist, m[1].replace(/^\.?\//, "").replace(/^.*?assets\//, "assets/"));
    if (existsSync(file)) css += gzipSync(readFileSync(file), { level: 9 }).length;
  }
  const queue = [];
  for (const m of text.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="([^"]+\.js)"[^>]*>/g)) {
    queue.push(join(dist, m[1].replace(/^\.?\//, "").replace(/^.*?assets\//, "assets/")));
  }
  const seen = new Set();
  let js = 0;
  while (queue.length > 0) {
    const file = queue.pop();
    if (seen.has(file) || !existsSync(file)) continue;
    seen.add(file);
    const body = readFileSync(file);
    if (!ICON_DRAWINGS.test(basename(file))) js += gzipSync(body, { level: 9 }).length;
    for (const match of body.toString("utf8").matchAll(BUNDLED_STATIC)) {
      if (match[1].startsWith(".")) queue.push(resolve(dirname(file), match[1]));
    }
  }
  return { js, css, files: seen.size };
}

// The same in Vite's minified chunks (`import{a as b}from"./c.js"`), where
// "from" has no space before it. `import("./x.js")` still never matches.
const BUNDLED_STATIC = /(?:^|[\n;}])\s*(?:import|export)\s*(?:[^'";()]*?from\s*)?["']([^"']+)["']/g;

// Static imports and re-exports only: `import("x")` is loaded when used.
const STATIC = /(?:^|[\n;])\s*(?:import|export)\s*(?:[^'";]*?\sfrom\s*)?["']([^"']+)["']/g;

function resolveOwn(root, from, spec) {
  if (spec.startsWith(".")) return resolve(dirname(from), spec);
  const own = /^@oculus\/([a-z-]+)(\/.+)?$/.exec(spec);
  if (!own) return undefined;
  const folder = join(root, "packages", own[1]);
  if (own[2] === undefined) return join(folder, "dist", "index.js");
  // A package's other entry points ("@oculus/core/site-checks"), as its
  // package.json names them: counted and looked into like the first (S-2040).
  const { exports = {} } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  const named = exports[`.${own[2]}`];
  const file = typeof named === "string" ? named : (named?.import ?? named?.default);
  if (typeof file !== "string") throw new Error(`${from} loads ${spec}, which isn't exported.`);
  return join(folder, file);
}

function packageName(spec) {
  const parts = spec.split("/");
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

/** The modules a file loads before it runs: Oculus's own files, and the packages they name. */
export function startupGraph(root, entries) {
  const own = new Set();
  const packages = new Set();
  const queue = [...entries];
  while (queue.length > 0) {
    const file = queue.pop();
    if (own.has(file)) continue;
    own.add(file);
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(STATIC)) {
      const spec = match[1];
      if (spec.startsWith("node:")) continue;
      const target = resolveOwn(root, file, spec);
      if (target !== undefined) queue.push(target);
      else packages.add(packageName(spec));
    }
  }
  return { own, packages };
}

/** Every budget the build breaks, as lines to print (empty when all hold). */
export function checkBudgets(root, budgets = BUDGETS) {
  const problems = [];
  const facts = [];
  const bundle = adminBundle(root);
  const first = adminFirstLoad(root);
  facts.push(
    `admin first load: ${String(Math.round(first.js / 1024))} KB of JavaScript gzipped (budget ${String(budgets.adminJsGzipBytes / 1024)} KB); every chunk together: ${String(Math.round(bundle.js / 1024))} KB; CSS at first load ${String(Math.round(first.css / 1024))} KB (budget ${String(budgets.adminCssGzipBytes / 1024)} KB)`,
  );
  if (first.js > budgets.adminJsGzipBytes) {
    problems.push(
      `The admin's first load is ${String(Math.round(first.js / 1024))} KB of JavaScript gzipped, over its budget of ${String(budgets.adminJsGzipBytes / 1024)} KB: load the new screens with import() so they download when opened (S-546).`,
    );
  }
  facts.push(
    `artifact icon drawings: ${String(Math.round(bundle.icons / 1024))} KB gzipped, loaded after the first screen (budget ${String(budgets.adminIconsGzipBytes / 1024)} KB)`,
  );
  if (bundle.icons > budgets.adminIconsGzipBytes) {
    problems.push(
      `The artifact icons' drawings are ${String(Math.round(bundle.icons / 1024))} KB gzipped, over their budget of ${String(budgets.adminIconsGzipBytes / 1024)} KB: simplify the newest drawings, or raise the budget in scripts/check-budgets.mjs with a reason in the commit.`,
    );
  }
  if (first.css > budgets.adminCssGzipBytes) {
    problems.push(
      `The admin's CSS at first load is ${String(Math.round(first.css / 1024))} KB gzipped, over its budget of ${String(budgets.adminCssGzipBytes / 1024)} KB.`,
    );
  }
  const entries = ["cgi.js", "always-on.js"]
    .map((name) => join(root, "packages", "api", "dist", name))
    .filter((file) => existsSync(file));
  if (entries.length === 0) {
    problems.push("packages/api/dist/cgi.js isn't built: run the build first.");
    return { problems, facts };
  }
  const graph = startupGraph(root, entries);
  facts.push(
    `one-request start-up: ${String(graph.own.size)} of Oculus's modules (budget ${String(budgets.startupModules)}); packages: ${[...graph.packages].sort().join(", ")}`,
  );
  for (const name of LOAD_WHEN_USED) {
    if (graph.packages.has(name)) {
      problems.push(
        `${name} is loaded by every request in one-request mode: load it with import() where it is used (see packages/service/src/deed-pdf-load.ts).`,
      );
    }
  }
  // The artifact icons' drawings (about 0.8 MB of source) are loaded with
  // import() by the route and page that draw an icon (S-243).
  for (const file of graph.own) {
    if (ICON_DRAWINGS.test(basename(file))) {
      problems.push(
        `${basename(file)} is loaded by every request in one-request mode: load the artifact icons' drawings with import() (loadArtifactIconDrawings in @oculus/core).`,
      );
    }
  }
  for (const file of [...graph.own].filter((f) => CHECKS_WHEN_USED.test(f))) {
    problems.push(
      `${basename(file)} is loaded by every request in one-request mode: load the site checks with import("@oculus/core/site-checks") (S-551).`,
    );
  }
  if (graph.own.size > budgets.startupModules) {
    problems.push(
      `One-request mode loads ${String(graph.own.size)} of Oculus's modules at start-up, over its budget of ${String(budgets.startupModules)}: load what only some requests need with import().`,
    );
  }
  for (const [name, from] of BUNDLES) {
    const file = join(root, "packages", "api", "dist", name);
    const source = join(root, "packages", "api", "dist", from);
    if (!existsSync(source)) continue;
    // A bundle older than its source isn't what a host would run (index.php).
    if (!existsSync(file) || statSync(file).mtimeMs < statSync(source).mtimeMs) {
      problems.push(
        `packages/api/dist/${name} is missing or older than ${from}: run the build first (scripts/bundle-cgi.mjs writes it).`,
      );
      continue;
    }
    const { size } = statSync(file);
    facts.push(
      `${name}: ${megabytes(size)} MB in one file (budget ${megabytes(budgets.bundleBytes)} MB)`,
    );
    if (size > budgets.bundleBytes) {
      problems.push(
        `${name} is ${megabytes(size)} MB, over its budget of ${megabytes(budgets.bundleBytes)} MB: every request in one-request mode reads the whole file. Keep large data out of the code, or leave out what the server doesn't need.`,
      );
    }
  }
  return { problems, facts };
}

const megabytes = (bytes) => (bytes / 1024 / 1024).toFixed(1);

/** How long the bundle takes to load, against its budget, as lines to print (S-550). */
export function checkLoad(root, budgets = BUDGETS, check = checkLoadTime) {
  const file = join(root, "packages", "api", "dist", "cgi.app.bundle.js");
  const { ok, ms, yardstickMs, ratio } = check(file, budgets.loadYardsticks);
  const line = `loading cgi.app.bundle.js: ${String(Math.round(ms))} ms on this machine, ${ratio.toFixed(2)} times the yardstick's ${String(Math.round(yardstickMs))} ms (budget ${String(budgets.loadYardsticks)} times)`;
  return {
    facts: [line],
    problems: ok
      ? []
      : [
          `The server takes too long to start: ${line}. Every request in one-request mode waits for this: do less when a module loads, and load what only some requests need with import().`,
        ],
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const root = process.cwd();
  const { problems, facts } = checkBudgets(root);
  if (problems.length === 0) {
    const load = checkLoad(root);
    facts.push(...load.facts);
    problems.push(...load.problems);
  }
  for (const line of facts) console.log(line);
  for (const line of problems) console.error(`Budget: ${line}`);
  process.exit(problems.length === 0 ? 0 : 1);
}
