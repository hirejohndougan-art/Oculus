// S-268 (D-495): the one-request bundle. A module inside it keeps meaning
// its own file by `import.meta.url`, and only the entry counts as "the
// script that was run", so a bundled command-line tool never starts itself
// inside a web request. All files are made here from invented text.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { bundleCgi, pinImportMetaUrl } from "./bundle-cgi.mjs";

const dir = mkdtempSync(join(tmpdir(), "oculus-bundle-"));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("pinImportMetaUrl", () => {
  it("names the file's own address wherever import.meta.url is read", () => {
    const out = pinImportMetaUrl(
      'new URL("./icons/", import.meta.url); a === import.meta.url',
      "/srv/app/packages/api/dist/x.js",
    );
    expect(out).toBe(
      'new URL("./icons/", "file:///srv/app/packages/api/dist/x.js"); a === "file:///srv/app/packages/api/dist/x.js"',
    );
    expect(out).not.toContain("import.meta");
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
});
