// EAD files on shared hosting (S-174, D-272): in one-request mode the file is
// read on the calling thread, never in a worker (whose V8 the host may refuse
// memory for, ending the process), with smaller limits; and a worker whose
// memory limit a process-wide --max-old-space-size overrode keeps to the same
// limits and refuses anything larger unread.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DACS_ARCHIVAL_UNIT_PRESET, newOrganizationId, templateFromPreset } from "@oculus/core";
import { EAD2002_SAMPLE } from "../../core/src/ead.fixtures.js";

// Any worker thread started here fails the test: the host refuses them.
const started = vi.hoisted(() => ({ count: 0 }));
vi.mock("node:worker_threads", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:worker_threads")>();
  return {
    ...real,
    Worker: vi.fn(function refused() {
      started.count += 1;
      throw new Error("Failed to reserve virtual memory for CodeRange");
    }),
  };
});

const {
  CALLING_THREAD_MAX_BYTES,
  CALLING_THREAD_MAX_UNITS,
  eadOnCallingThread,
  estimateUnits,
  planInThread,
  runEadPlan,
} = await import("./ead-offthread.js");

const template = (() => {
  const made = templateFromPreset(DACS_ARCHIVAL_UNIT_PRESET, newOrganizationId());
  if (!made.ok) throw new Error("template");
  return made.value;
})();
const options = { template, identifierType: "legacy_code" as const, fillMissing: true };
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

const NS = 'xmlns="urn:isbn:1-931666-22-9"';
const HEAD = `<eadheader><eadid>x</eadid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc></eadheader>`;
const many = (n: number): string =>
  `<ead ${NS}>${HEAD}<archdesc level="collection"><did><unittitle>Top</unittitle></did><dsc>${Array.from(
    { length: n },
    (_, i) => `<c level="file"><did><unittitle>U${String(i)}</unittitle></did></c>`,
  ).join("")}</dsc></archdesc></ead>`;

describe("one-request mode: the calling thread, no worker (S-174)", () => {
  afterEach(() => {
    eadOnCallingThread(false);
    started.count = 0;
  });

  it("plans with workers refused, and gives the plan a worker gives", async () => {
    eadOnCallingThread(true);
    const job = { content: bytes(EAD2002_SAMPLE), maxUnits: 5000, options };
    const result = await runEadPlan(job);
    expect(started.count).toBe(0);
    expect(result.ok).toBe(true);
    expect(result).toEqual(planInThread(job));
  });

  it("the setting can be given per call too", async () => {
    const result = await runEadPlan(
      { content: bytes(EAD2002_SAMPLE), maxUnits: 5000, options },
      { callingThread: true },
    );
    expect(started.count).toBe(0);
    expect(result.ok).toBe(true);
  });

  it("refuses a file over the calling thread's size limit unread", async () => {
    eadOnCallingThread(true);
    const result = await runEadPlan({
      content: new Uint8Array(CALLING_THREAD_MAX_BYTES + 1),
      maxUnits: 25_000,
      options,
    });
    expect(started.count).toBe(0);
    expect(result.ok).toBe(false);
    if (!result.ok && "issues" in result) {
      expect(result.stage).toBe("read");
      expect(result.issues[0]).toMatchObject({ path: ["content"], code: "too_large" });
      expect(result.issues[0]?.message).toContain("12 MB");
    }
  });

  it("holds a background job to the calling thread's unit limit, and names it", async () => {
    eadOnCallingThread(true);
    const n = CALLING_THREAD_MAX_UNITS + 1;
    const result = await runEadPlan({ content: bytes(many(n)), maxUnits: 25_000, options });
    expect(result).toEqual({ ok: false, tooManyUnits: n + 1, limit: CALLING_THREAD_MAX_UNITS });
    // A caller whose own limit is lower keeps its own message (no `limit`).
    const own = await runEadPlan({ content: bytes(many(30)), maxUnits: 10, options });
    expect(own).toEqual({ ok: false, tooManyUnits: 31 });
  });

  it("counts units from the raw bytes and refuses before parsing anything (review)", async () => {
    eadOnCallingThread(true);
    expect(estimateUnits(bytes(many(30)))).toBe(31);
    expect(
      estimateUnits(
        bytes('<e:ead><e:c01><e:c02 level="file"></e:c02></e:c01><c/><cx/><chronlist>'),
      ),
    ).toBe(4);
    // Not XML past its first component: a parse would refuse it, so the
    // refusal can only have come from the count.
    const n = CALLING_THREAD_MAX_UNITS + 1;
    const unparsable = bytes(`${'<c level="file">'.repeat(n)}<<<`);
    const result = await runEadPlan({ content: unparsable, maxUnits: 25_000, options });
    expect(result).toEqual({ ok: false, tooManyUnits: n + 1, limit: CALLING_THREAD_MAX_UNITS });
  });

  it("off, a refused worker refuses the one file, never the server", async () => {
    const result = await runEadPlan({ content: bytes(EAD2002_SAMPLE), maxUnits: 5000, options });
    expect(started.count).toBe(1);
    expect(result.ok).toBe(false);
  });
});

// The worker itself, in a child process started with a process-wide heap
// flag, so the override happens on every machine (CI has no NODE_OPTIONS).
const root = join(import.meta.dirname, "..", "..", "..");
const WORKER = pathToFileURL(fileURLToPath(new URL("./ead-worker.ts", import.meta.url))).href;
let built = "";
let coreModule = "";

function runWorker(script: string): unknown {
  const out = execFileSync(
    process.execPath,
    [
      "--max-old-space-size=4096",
      "--experimental-strip-types",
      "--no-warnings",
      "--input-type=module",
      "-e",
      script,
      JSON.stringify(template),
    ],
    { encoding: "utf8", env: { PATH: process.env.PATH ?? "/usr/bin:/bin" } },
  );
  return JSON.parse(out) as unknown;
}

const workerScript = (content: string, maxUnits: number) => `
import { Worker } from "node:worker_threads";
const content = ${content};
const w = new Worker(new URL(${JSON.stringify(WORKER)}), {
  execArgv: ["--experimental-strip-types", "--no-warnings"],
  resourceLimits: { maxOldGenerationSizeMb: 64 },
  env: {},
  workerData: {
    coreModule: ${JSON.stringify("CORE")},
    content, maxUnits: ${String(maxUnits)}, heapMb: 64,
    options: { template: JSON.parse(process.argv[1] ?? "null"), identifierType: "legacy_code", fillMissing: true },
    uncappedMaxBytes: ${String(CALLING_THREAD_MAX_BYTES)},
  },
});
w.once("message", (m) => { process.stdout.write(JSON.stringify({ kind: m.kind, unitCount: m.unitCount, limitMb: m.limitMb })); w.terminate(); });
w.once("error", (e) => { process.stdout.write(JSON.stringify({ kind: "error", message: String(e) })); });
`;

describe("a worker whose memory limit was overridden (S-174)", () => {
  beforeAll(() => {
    mkdirSync(join(root, ".gate"), { recursive: true });
    built = mkdtempSync(join(root, ".gate", "ead-core-shared-"));
    execFileSync(
      join(root, "node_modules", ".bin", "tsc"),
      ["-p", join(root, "packages", "core", "tsconfig.build.json"), "--outDir", built],
      { stdio: "pipe" },
    );
    coreModule = pathToFileURL(join(built, "index.js")).href;
  }, 120_000);
  afterAll(() => {
    if (built !== "") rmSync(built, { recursive: true, force: true });
  });

  const script = (content: string, maxUnits: number) =>
    workerScript(content, maxUnits).replace(JSON.stringify("CORE"), JSON.stringify(coreModule));

  it("refuses a file over the smaller limit before reading it", () => {
    const answer = runWorker(
      script(`new Uint8Array(${String(CALLING_THREAD_MAX_BYTES + 1)})`, 5000),
    );
    expect(answer).toMatchObject({ kind: "no_memory_limit" });
    expect((answer as { limitMb: number }).limitMb).toBeGreaterThan(64 + 512);
  });

  it("still reads a file under the size limit, with the caller's own unit limit", () => {
    // The file is made in the child: a large one won't fit on a command line.
    const made = (n: number) =>
      `new TextEncoder().encode(${JSON.stringify(`<ead ${NS}>${HEAD}<archdesc level="collection"><did><unittitle>Top</unittitle></did><dsc>`)} + Array.from({ length: ${String(n)} }, (_, i) => '<c level="file"><did><unittitle>U' + i + "</unittitle></did></c>").join("") + "</dsc></archdesc></ead>")`;
    const small = runWorker(script(made(3), 25_000));
    expect(small).toMatchObject({ kind: "planned" });
    // More units than the calling thread takes, but a small file: read.
    const units = runWorker(script(made(CALLING_THREAD_MAX_UNITS + 1), 25_000));
    expect(units).toMatchObject({ kind: "planned" });
    const over = runWorker(script(made(30), 10));
    expect(over).toMatchObject({ kind: "too_many_units", unitCount: 31 });
  }, 60_000);
});
