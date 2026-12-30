// Reading a file must not end the job that asked, whatever memory the host
// refuses: shared hosting caps each process's address space, and a worker
// thread that didn't fit ended every background job (2026-12-23, S-994).
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runFileJob, type FileReader } from "./file-job.js";
import { LEDGER } from "./ocr.fixtures.js";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "oculus-worker-"));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const source = (file: string): string => fileURLToPath(new URL(`./${file}`, import.meta.url));

const FLAGS = ["--v8-pool-size=1", "--disable-wasm-trap-handler", "--wasm-max-mem-pages=2048"];

/** Builds the runner and the PDF readers as the release has them, and a PDF. */
async function built(): Promise<string> {
  const doc = await PDFDocument.create();
  doc.addPage([100, 100]);
  const pdf = join(dir, "one.pdf");
  writeFileSync(pdf, await doc.save());
  await build({
    entryPoints: [
      "file-job.ts",
      "file-job-process.ts",
      "pdf-facts-worker.ts",
      "ocr-wasm-worker.ts",
    ].map(source),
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
  return pdf;
}
const START = `import { readFileSync } from "node:fs";
import { runFileJob } from "./file-job.js";
const space = () => Number(/^VmSize:\\s+(\\d+)/mu.exec(readFileSync("/proc/self/status", "utf8"))[1]) / 1024;
const pdf = new Uint8Array(readFileSync(process.argv[2]));
`;
const env = { MALLOC_ARENA_MAX: "1", UV_THREADPOOL_SIZE: "1", PATH: process.env.PATH ?? "" };

// In processes of their own with the flags shared hosting's cron line gives
// Node: without them WebAssembly reserves gigabytes and hides the rest.
describe.runIf(process.platform === "linux")("the memory reading a file reserves", () => {
  it("is small in a worker thread", async () => {
    const pdf = await built();
    writeFileSync(
      join(dir, "run.mjs"),
      `${START}const before = space();
let most = before;
// Asked at the start, and again while the worker still runs.
const rss = () => { most = Math.max(most, space()); return 0; };
const done = await runFileJob("pdf-facts-worker", pdf, { heapMb: 256, timeoutMs: 60000, memoryMb: 512, rss, watchEveryMs: 1, apart: false });
console.log(JSON.stringify({ ok: done.ok, added: most - before }));
`,
    );
    const out = execFileSync(process.execPath, [...FLAGS, join(dir, "run.mjs"), pdf], {
      env,
      encoding: "utf8",
    });
    const { ok, added } = JSON.parse(out) as { ok: boolean; added: number };
    expect(ok).toBe(true);
    expect(added).toBeLessThan(400);
  }, 60_000);

  it("never ends a job that has almost none left (S-994)", async () => {
    const pdf = await built();
    // The job holds all but 30 MB of what the host allows a process.
    writeFileSync(
      join(dir, "full.mjs"),
      `${START}const held = [];
while (space() < 1770) held.push(new ArrayBuffer(4 * 1024 * 1024));
const done = await runFileJob("pdf-facts-worker", pdf, { heapMb: 256, timeoutMs: 60000 });
console.log(JSON.stringify({ done, held: held.length > 0 }));
`,
    );
    const limited = `ulimit -v ${String(1800 * 1024)} && exec "$@"`;
    const out = execFileSync(
      "bash",
      ["-c", limited, "bash", process.execPath, ...FLAGS, join(dir, "full.mjs"), pdf],
      { env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    expect(JSON.parse(out)).toMatchObject({
      done: { ok: true, answer: { ok: true, pages: 1 } },
      held: true,
    });
  }, 60_000);

  it("leaves the OCR engine room to read a page under a shared host's limit (S-1002)", async () => {
    await built();
    const page = join(dir, "page");
    writeFileSync(page, LEDGER);
    const job = {
      engineFile: createRequire(import.meta.url).resolve(
        "tesseract.js-core/tesseract-core-simd-lstm.js",
      ),
      modelDir: source("../vendor/tessdata/"),
      languages: ["eng"],
      imagePath: page,
    };
    // Asked again and again while the reader runs: the most its process has reserved.
    writeFileSync(
      join(dir, "ocr.mjs"),
      `import { readFileSync } from "node:fs";
import { runFileJob } from "./file-job.js";
let most = 0;
const rss = () => {
  const own = "/proc/self/task/" + process.pid + "/children";
  for (const pid of readFileSync(own, "utf8").split(" ").filter(Boolean)) {
    const at = /^VmPeak:\\s+(\\d+)/mu.exec(readFileSync("/proc/" + pid + "/status", "utf8"));
    most = Math.max(most, Number(at?.[1] ?? 0) / 1024);
  }
  return 0;
};
const done = await runFileJob("ocr-wasm-worker", ${JSON.stringify(job)}, { heapMb: 64, timeoutMs: 60000, memoryMb: 512, rss, watchEveryMs: 5 });
console.log(JSON.stringify({ done, most }));
`,
    );
    const out = execFileSync(process.execPath, [...FLAGS, join(dir, "ocr.mjs")], {
      env,
      encoding: "utf8",
    });
    const { done, most } = JSON.parse(out) as {
      done: { ok: boolean; answer: { ok: boolean; tsv?: string } };
      most: number;
    };
    expect(done).toMatchObject({ ok: true, answer: { ok: true } });
    expect(done.answer.tsv?.toLowerCase()).toContain("ledger");
    // At 1 GB a memory it was up to 2.7 GB, and the host refused it.
    expect(most).toBeGreaterThan(500);
    expect(most).toBeLessThan(1600);
  }, 60_000);
});

describe("running a reader on one file (S-994)", () => {
  const pdf = async (): Promise<Uint8Array> => {
    const doc = await PDFDocument.create();
    doc.addPage([100, 100]);
    doc.addPage([100, 100]);
    doc.setTitle("Invented ledger", { showInWindowTitleBar: false });
    return doc.save();
  };
  const limits = { heapMb: 256, timeoutMs: 60_000 };

  it.each([true, false])(
    "answers the same in a process of its own or a thread (apart: %s)",
    async (apart) => {
      expect(await runFileJob("pdf-facts-worker", await pdf(), { ...limits, apart })).toMatchObject(
        { ok: true, answer: { ok: true, pages: 2, title: "Invented ledger" } },
      );
    },
    60_000,
  );

  it("says when the reader never started, so nothing is held against the file", async () => {
    expect(
      await runFileJob("no-such-reader" as FileReader, await pdf(), { ...limits, apart: true }),
    ).toEqual({ ok: false, why: "refused" });
  }, 60_000);

  it.each([true, false])(
    "stops at its time limit and when the job closes (apart: %s)",
    async (apart) => {
      const file = await pdf();
      expect(
        await runFileJob("pdf-facts-worker", file, { ...limits, timeoutMs: 1, apart }),
      ).toEqual({ ok: false, why: "timeout" });
      const closing = new AbortController();
      const reading = runFileJob("pdf-facts-worker", file, {
        ...limits,
        apart,
        signal: closing.signal,
      });
      closing.abort();
      expect(await reading).toEqual({ ok: false, why: "stopped" });
      expect(
        await runFileJob("pdf-facts-worker", file, { ...limits, apart, signal: closing.signal }),
      ).toEqual({ ok: false, why: "stopped" });
    },
    60_000,
  );
});

describe.runIf(process.platform === "linux")("a file that can't be handed over", () => {
  it("fails that file, not the run (S-3372)", async () => {
    // What the host's refusal of memory does too: the copy to send throws.
    const done = await runFileJob(
      "pdf-facts-worker",
      { copied: () => "never" },
      { heapMb: 256, timeoutMs: 60_000, apart: true },
    );
    expect(done).toEqual({ ok: false, why: "refused" });
  }, 60_000);
});
