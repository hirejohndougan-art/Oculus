// S-268 (D-495): the one-request bundle. A module inside it keeps meaning
// its own file by `import.meta.url`, and only the entry counts as "the
// script that was run", so a bundled command-line tool never starts itself
// inside a web request. All files are made here from invented text.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { SourceMap } from "node:module";
import { afterAll, describe, expect, it } from "vitest";
import { framesOf } from "../packages/api/src/problems.ts";
import {
  ALWAYS_ON_ENTRY,
  ALWAYS_ON_OUTFILE,
  ENTRY,
  LINE_LIMIT,
  OUTFILE,
  bundleCgi,
  pinImportMetaUrl,
} from "./bundle-cgi.mjs";
import { dirname } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "oculus-bundle-"));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("pinImportMetaUrl", () => {
  it("names the file's address relative to the bundle, with no build-machine path", () => {
    const out = pinImportMetaUrl(
      'new URL("./icons/", import.meta.url); a === import.meta.url',
      "/srv/app/packages/core/dist/x.js",
      "/srv/app/packages/api/dist",
    );
    const own = 'new URL("../../core/dist/x.js", import.meta.url).href';
    expect(out).toBe(`new URL("./icons/", ${own}); a === ${own}`);
    expect(out).not.toContain("/srv/app");
  });

  it("writes a file beside the bundle as ./name", () => {
    expect(pinImportMetaUrl("import.meta.url", "/a/b/dist/x.js", "/a/b/dist")).toContain(
      '"./x.js"',
    );
  });
});

describe("bundleCgi", () => {
  it("makes one file that runs as the entry only, with paths kept as before", async () => {
    const dist = join(dir, "packages", "api", "dist");
    mkdirSync(dist, { recursive: true });
    // A tool that starts itself when it is the script run (like admin-cli.js).
    writeFileSync(
      join(dist, "tool.js"),
      [
        'import { pathToFileURL } from "node:url";',
        "export const here = import.meta.url;",
        'if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) console.log("TOOL STARTED");',
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(dist, "cgi.js"),
      [
        'import { pathToFileURL } from "node:url";',
        'import { here } from "./tool.js";',
        'if (import.meta.url === pathToFileURL(process.argv[1]).href) console.log("ENTRY RAN " + here);',
        "",
      ].join("\n"),
    );
    const outfile = join(dist, "cgi.bundle.js");
    const result = await bundleCgi({ entry: join(dist, "cgi.js"), outfile });
    expect(result.modules).toBe(2);
    const run = spawnSync(process.execPath, [outfile], { encoding: "utf8" });
    expect(run.status).toBe(0);
    expect(run.stdout).not.toContain("TOOL STARTED");
    // The entry saw itself as the script; the tool kept its own file's address.
    expect(run.stdout.trim()).toBe(`ENTRY RAN ${pathToFileURL(join(dist, "tool.js")).href}`);
  });

  it("keeps working, and names its own files, after the built folder is moved", async () => {
    const built = join(dir, "built");
    const dist = join(built, "packages", "api", "dist");
    mkdirSync(join(built, "packages", "core", "dist"), { recursive: true });
    mkdirSync(dist, { recursive: true });
    writeFileSync(
      join(built, "packages", "core", "dist", "reader.js"),
      "export const here = import.meta.url;\n",
    );
    writeFileSync(
      join(dist, "cgi.js"),
      'import { here } from "../../core/dist/reader.js";\nconsole.log("READ " + here);\n',
    );
    const outfile = join(dist, "cgi.bundle.js");
    await bundleCgi({ entry: join(dist, "cgi.js"), outfile });
    // The build machine's folder is not written into the bundle.
    expect(readFileSync(outfile, "utf8")).not.toContain(built);
    // Move the whole built tree, delete the original, then run from the new place.
    const moved = join(dir, "installed-elsewhere");
    renameSync(built, moved);
    const run = spawnSync(
      process.execPath,
      [join(moved, "packages", "api", "dist", "cgi.bundle.js")],
      { encoding: "utf8" },
    );
    expect(run.status).toBe(0);
    expect(run.stdout.trim()).toBe(
      `READ ${pathToFileURL(join(moved, "packages", "core", "dist", "reader.js")).href}`,
    );
  });
});

describe("bundleCgi and the TypeScript settings", () => {
  it("bundles a package's built files, not the sources tsconfig paths name", async () => {
    // packages/api/tsconfig.json sends "@oculus/service" to its sources for the
    // type checker. In the bundle those lost their own file's address (S-593).
    const root = join(dir, "paths");
    const api = join(root, "packages", "api");
    const pkg = join(root, "node_modules", "@oculus", "service");
    mkdirSync(join(api, "dist"), { recursive: true });
    mkdirSync(join(root, "packages", "service", "src"), { recursive: true });
    mkdirSync(join(pkg, "dist"), { recursive: true });
    writeFileSync(
      join(api, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: { paths: { "@oculus/service": ["../service/src/index.ts"] } },
      }),
    );
    writeFileSync(
      join(root, "packages", "service", "src", "index.ts"),
      'export const here = "SOURCE " + import.meta.url;\n',
    );
    writeFileSync(
      join(pkg, "package.json"),
      JSON.stringify({ name: "@oculus/service", type: "module", main: "./dist/index.js" }),
    );
    writeFileSync(join(pkg, "dist", "index.js"), "export const here = import.meta.url;\n");
    writeFileSync(
      join(api, "dist", "cgi.js"),
      'import { here } from "@oculus/service";\nconsole.log(here);\n',
    );
    const outfile = join(api, "dist", "cgi.bundle.js");
    await bundleCgi({ entry: join(api, "dist", "cgi.js"), outfile });
    const run = spawnSync(process.execPath, [outfile], { encoding: "utf8" });
    expect(run.stdout.trim()).toBe(pathToFileURL(join(pkg, "dist", "index.js")).href);
  });
});

describe("the always-running app's bundle (S-268 part b)", () => {
  it("sits beside the one-request bundle, so every pinned path means the same file", () => {
    expect(dirname(ALWAYS_ON_OUTFILE)).toBe(dirname(OUTFILE));
    expect(dirname(ALWAYS_ON_ENTRY)).toBe(dirname(ENTRY));
    expect(ALWAYS_ON_OUTFILE.endsWith("always-on.bundle.js")).toBe(true);
  });

  it("runs a long-running entry as itself", async () => {
    const dist = join(dir, "ao", "packages", "api", "dist");
    mkdirSync(dist, { recursive: true });
    writeFileSync(
      join(dist, "always-on.js"),
      [
        'import { realpathSync } from "node:fs";',
        'import { pathToFileURL } from "node:url";',
        'if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) console.log("LISTENING");',
        "",
      ].join("\n"),
    );
    const outfile = join(dist, "always-on.bundle.js");
    await bundleCgi({ entry: join(dist, "always-on.js"), outfile });
    const run = spawnSync(process.execPath, [outfile], { encoding: "utf8" });
    expect(run.status).toBe(0);
    expect(run.stdout.trim()).toBe("LISTENING");
  });
});

describe("the bundle without its spacing (S-757)", () => {
  it("keeps its lines short, and a problem's place reads back through the source map", async () => {
    const dist = join(dir, "spacing", "packages", "api", "dist");
    mkdirSync(dist, { recursive: true });
    // Enough code to run past a line limit, then an error on a known line.
    const filler = Array.from(
      { length: 400 },
      (_, i) => `export function part${String(i)}(value) {\n  return value + ${String(i)};\n}`,
    ).join("\n");
    writeFileSync(
      join(dist, "tool.js"),
      `${filler}\nexport function fail() {\n  throw new Error("invented");\n}\n`,
    );
    writeFileSync(
      join(dist, "cgi.js"),
      [
        'import * as tool from "./tool.js";',
        "let sum = 0;",
        'for (const [name, f] of Object.entries(tool)) if (name !== "fail") sum = f(sum);',
        "try { tool.fail(); } catch (error) { console.log(sum); console.log(error.stack); }",
        "",
      ].join("\n"),
    );
    const outfile = join(dist, "cgi.bundle.js");
    await bundleCgi({ entry: join(dist, "cgi.js"), outfile });
    const bundled = readFileSync(outfile, "utf8");
    // No indents, and no line much past the limit.
    expect(bundled).not.toMatch(/\n {2}/);
    const longest = Math.max(...bundled.split("\n").map((l) => l.length));
    expect(longest).toBeLessThan(LINE_LIMIT * 2);
    const run = spawnSync(process.execPath, [outfile], { encoding: "utf8" });
    expect(run.status).toBe(0);
    const [frame] = framesOf(run.stdout);
    expect(frame).toMatch(/^packages\/api\/dist\/cgi\.bundle\.js:\d{1,7}:\d{1,4}$/);
    const [, line, column] = (frame ?? "").split(":").map(Number);
    const map = new SourceMap(JSON.parse(readFileSync(`${outfile}.map`, "utf8")));
    const found = map.findEntry((line ?? 0) - 1, (column ?? 0) - 1);
    expect(found.originalSource).toMatch(/tool\.js$/);
    // The throw is on the file's last line but one (counted from 0).
    expect(found.originalLine).toBe(filler.split("\n").length + 1);
  });
});
