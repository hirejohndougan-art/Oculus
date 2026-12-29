// The check of the build shared hosts download (S-188c): a made-up build in a
// temporary folder, whole and with a part missing.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

let root;
afterEach(() => rmSync(root, { recursive: true, force: true }));

function check(files = {}) {
  root = mkdtempSync(join(tmpdir(), "oculus-runtime-deps-"));
  const all = {
    "package.json": '{ "type": "module" }',
    "packages/core/dist/index.js": "export const a = 1;",
    "packages/db/dist/index.js": 'import "../../core/dist/index.js";',
    "packages/service/dist/index.js": 'export const later = () => import("node:path");',
    "packages/api/dist/index.js": 'import { readFileSync } from "node:fs";',
    ...files,
  };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return spawnSync(process.execPath, [join(import.meta.dirname, "check-runtime-deps.mjs"), root], {
    encoding: "utf8",
  });
}

describe("every module of the server's packages loads (S-188c)", () => {
  it("passes a whole build", () => {
    const done = check();
    expect(done.stderr).toBe("");
    expect(done.status).toBe(0);
    expect(done.stdout).toContain("1 loaded later checked too");
  });

  it("fails one that needs a package that isn't there, now or later", () => {
    const now = check({ "packages/api/dist/index.js": 'import "invented-missing-package";' });
    expect(now.status).toBe(1);
    expect(now.stderr).toContain("invented-missing-package");
    rmSync(root, { recursive: true, force: true });
    const later = check({
      "packages/api/dist/index.js": 'export const l = () => import("invented-later-package");',
    });
    expect(later.status).toBe(1);
    expect(later.stderr).toContain("loads invented-later-package later");
  });

  it("fails one with a module that can't start for any other reason (S-2038)", () => {
    const done = check({
      "packages/service/dist/words.js":
        'import { readFileSync } from "node:fs";\nreadFileSync(new URL("./words.json", import.meta.url));',
    });
    expect(done.status).toBe(1);
    expect(done.stderr).toContain("words.js: ENOENT");
  });
});
