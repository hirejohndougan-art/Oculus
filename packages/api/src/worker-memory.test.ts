// A worker thread must not reserve V8's usual 512 MB for its code: shared
// hosting refuses it, and that ends the whole process (2026-12-23).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "oculus-worker-"));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const source = (file: string): string => fileURLToPath(new URL(`./${file}`, import.meta.url));

describe("the memory a worker thread reserves", () => {
  // In a process of its own with the flags shared hosting's cron line gives
  // Node: without them WebAssembly reserves gigabytes and hides the rest.
  it.runIf(process.platform === "linux")("is small while a PDF is read", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([100, 100]);
    const pdf = join(dir, "one.pdf");
    writeFileSync(pdf, await doc.save());
    await build({
      entryPoints: [source("pdf-pages.ts"), source("pdf-pages-worker.ts")],
      outdir: dir,
      bundle: true,
      platform: "node",
      format: "esm",
      logLevel: "error",
      tsconfigRaw: {},
      banner: {
        js: "import { createRequire as r } from 'node:module';\nconst require = r(import.meta.url);",
      },
    });
    writeFileSync(
      join(dir, "run.mjs"),
      `import { readFileSync } from "node:fs";
import { readPdfPages } from "./pdf-pages.js";
const space = () => Number(/^VmSize:\\s+(\\d+)/mu.exec(readFileSync("/proc/self/status", "utf8"))[1]) / 1024;
const before = space();
let most = before;
const limits = { maxPages: 10, maxSide: 1000, maxPixels: 1000000 };
// Asked at the start, and again while the worker still runs.
const rss = () => { most = Math.max(most, space()); return 0; };
const { ok } = await readPdfPages({}, process.argv[2], process.argv[3], limits, { rss });
console.log(JSON.stringify({ ok, added: most - before }));
`,
    );
    const flags = ["--v8-pool-size=1", "--disable-wasm-trap-handler", "--wasm-max-mem-pages=16384"];
    const out = execFileSync(process.execPath, [...flags, join(dir, "run.mjs"), pdf, dir], {
      env: { MALLOC_ARENA_MAX: "1", UV_THREADPOOL_SIZE: "1" },
      encoding: "utf8",
    });
    const { ok, added } = JSON.parse(out) as { ok: boolean; added: number };
    expect(ok).toBe(true);
    expect(added).toBeLessThan(400);
  });

  it("is set wherever a job starts one with limits", () => {
    for (const file of ["pdf-pages.ts", "technical-pass.ts", "ocr-wasm.ts"]) {
      expect(readFileSync(source(file), "utf8"), file).toMatch(
        /new Worker\([\s\S]*?codeRangeSizeMb: WORKER_CODE_RANGE_MB/u,
      );
    }
  });
});
