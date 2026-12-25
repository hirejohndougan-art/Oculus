// S-997 (D-990): Node's compile cache in one-request mode. Kept code is run
// as Oculus's own, so the folder is used only when it is this account's alone.
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import {
  COMPILE_CACHE_MAX_AGE_MS,
  compileCacheDirOf,
  sweepCompileCache,
  useCompileCache,
} from "./compile-cache.js";

const root = mkdtempSync(join(tmpdir(), "oculus-compile-cache-"));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});
const newHome = (): string => mkdtempSync(join(root, "home-"));

/** A built start file beside a made-up server that prints what it was run as. */
async function install(): Promise<string> {
  const dist = mkdtempSync(join(root, "dist-"));
  writeFileSync(join(dist, "package.json"), '{"type":"module"}');
  await build({
    entryPoints: [fileURLToPath(new URL("./cgi-start.ts", import.meta.url))],
    outfile: join(dist, "cgi.bundle.js"),
    bundle: true,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  writeFileSync(
    join(dist, "cgi.app.bundle.js"),
    [
      'import { realpathSync, readFileSync } from "node:fs";',
      'import { getCompileCacheDir } from "node:module";',
      'import { pathToFileURL } from "node:url";',
      "if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {",
      '  process.stdout.write(JSON.stringify({ said: readFileSync(0, "utf8"), cache: getCompileCacheDir() ?? null }));',
      "  process.exit(0);",
      "}",
    ].join("\n"),
  );
  return join(dist, "cgi.bundle.js");
}

function run(script: string, env: Record<string, string>): { said: string; cache: string | null } {
  const ran = spawnSync(process.execPath, [script], {
    input: "a request",
    encoding: "utf8",
    env: { PATH: process.env.PATH ?? "", ...env },
  });
  expect(ran.stderr).toBe("");
  return JSON.parse(ran.stdout) as { said: string; cache: string | null };
}

describe("the start file (cgi.bundle.js)", () => {
  it("runs the server as the script, and keeps its compiled code for the next request", async () => {
    const script = await install();
    const home = newHome();
    const dir = join(home, ".oculus-compile-cache");
    const first = run(script, { HOME: home });
    expect(first.said).toBe("a request");
    expect(first.cache).toContain(dir);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    const [version = ""] = readdirSync(dir);
    const kept = readdirSync(join(dir, version));
    expect(kept.length).toBeGreaterThan(0);
    const before = kept.map((name) => statSync(join(dir, version, name)).mtimeMs);
    // The next request reads them back rather than writing them again.
    expect(run(script, { HOME: home }).said).toBe("a request");
    expect(kept.map((name) => statSync(join(dir, version, name)).mtimeMs)).toEqual(before);
  });

  it("answers without a cache when it is off, has no home, or the folder isn't private", async () => {
    const script = await install();
    const off = newHome();
    expect(run(script, { HOME: off, OCULUS_COMPILE_CACHE: "off" })).toEqual({
      said: "a request",
      cache: null,
    });
    expect(existsSync(join(off, ".oculus-compile-cache"))).toBe(false);
    expect(run(script, {}).cache).toBeNull();

    const open = newHome();
    mkdirSync(join(open, ".oculus-compile-cache"));
    chmodSync(join(open, ".oculus-compile-cache"), 0o755);
    expect(run(script, { HOME: open })).toEqual({ said: "a request", cache: null });

    const linked = newHome();
    mkdirSync(join(linked, "elsewhere"), { mode: 0o700 });
    symlinkSync(join(linked, "elsewhere"), join(linked, ".oculus-compile-cache"));
    expect(run(script, { HOME: linked })).toEqual({ said: "a request", cache: null });
    expect(readdirSync(join(linked, "elsewhere"))).toEqual([]);
  });

  it("answers when the kept code is damaged", async () => {
    const script = await install();
    const home = newHome();
    run(script, { HOME: home });
    execFileSync("sh", [
      "-c",
      'for f in "$1"/.oculus-compile-cache/*/*; do echo broken > "$f"; done',
      "sh",
      home,
    ]);
    expect(run(script, { HOME: home }).said).toBe("a request");
  });
});

describe("the folder", () => {
  it("is in the home folder, never a shared or relative one", () => {
    expect(compileCacheDirOf({ HOME: "/home/u" })).toBe("/home/u/.oculus-compile-cache");
    expect(compileCacheDirOf({ HOME: "/home/u", OCULUS_COMPILE_CACHE: " Off " })).toBeUndefined();
    expect(compileCacheDirOf({ HOME: "u" })).toBeUndefined();
    expect(compileCacheDirOf({})).toBeUndefined();
  });

  it("never fails when the folder can't be made", () => {
    const home = newHome();
    writeFileSync(join(home, ".oculus-compile-cache"), "a file");
    expect(useCompileCache({ HOME: home })).toBe(false);
  });

  it("loses only what is old when the background jobs look", () => {
    const home = newHome();
    const dir = join(home, ".oculus-compile-cache");
    for (const name of ["old-node", "this-node"]) {
      mkdirSync(join(dir, name), { recursive: true, mode: 0o700 });
      writeFileSync(join(dir, name, "a"), "code");
    }
    const past = new Date(Date.now() - COMPILE_CACHE_MAX_AGE_MS - 60_000);
    utimesSync(join(dir, "old-node", "a"), past, past);
    chmodSync(dir, 0o755);
    expect(sweepCompileCache({ HOME: home })).toBe(0);
    chmodSync(dir, 0o700);
    expect(sweepCompileCache({ HOME: home })).toBe(1);
    expect(readdirSync(dir)).toEqual(["this-node"]);
    expect(sweepCompileCache({ HOME: newHome() })).toBe(0);
  });
});
