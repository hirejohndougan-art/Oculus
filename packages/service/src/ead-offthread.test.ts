// Reading and planning an EAD file off the request thread (S-069b2): the
// worker gives the plan the calling thread would, refuses hostile files
// cleanly, is ended past its time or memory, and leaves the event loop free.
// The worker imports core's build, so core is built once into a folder of
// the repository's own (.gate/, never committed) for these tests.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DACS_ARCHIVAL_UNIT_PRESET, newOrganizationId, templateFromPreset } from "@oculus/core";
import { EAD2002_SAMPLE } from "../../core/src/ead.fixtures.js";
import { planInThread, runEadPlan, type EadPlanJob } from "./ead-offthread.js";

const root = join(import.meta.dirname, "..", "..", "..");
const heapFlagSet = `${process.env.NODE_OPTIONS ?? ""} ${process.execArgv.join(" ")}`.includes(
  "--max-old-space-size",
);
let built = "";
let coreModule = "";

beforeAll(() => {
  mkdirSync(join(root, ".gate"), { recursive: true });
  built = mkdtempSync(join(root, ".gate", "ead-core-"));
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

const template = (() => {
  const made = templateFromPreset(DACS_ARCHIVAL_UNIT_PRESET, newOrganizationId());
  if (!made.ok) throw new Error("template");
  return made.value;
})();

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const job = (text: string, maxUnits = 5000): EadPlanJob => ({
  content: bytes(text),
  maxUnits,
  options: { template, identifierType: "legacy_code", fillMissing: true },
});

const NS = 'xmlns="urn:isbn:1-931666-22-9"';
const HEAD = `<eadheader><eadid>x</eadid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc></eadheader>`;
const many = (n: number): string =>
  `<ead ${NS}>${HEAD}<archdesc level="collection"><did><unittitle>Top</unittitle></did><dsc>${Array.from(
    { length: n },
    (_, i) => `<c level="file"><did><unittitle>U${String(i)}</unittitle></did></c>`,
  ).join("")}</dsc></archdesc></ead>`;

describe("the worker", () => {
  it("gives the plan the calling thread gives", async () => {
    const inThread = planInThread(job(EAD2002_SAMPLE));
    const worker = await runEadPlan(job(EAD2002_SAMPLE), { coreModule, noFallback: true });
    expect(inThread.ok && worker.ok).toBe(true);
    if (inThread.ok && worker.ok) {
      expect(JSON.parse(JSON.stringify(worker.plan))).toEqual(
        JSON.parse(JSON.stringify(inThread.plan)),
      );
    }
  });

  it("answers a file that isn't EAD with the reader's own issues, under `read`", async () => {
    const result = await runEadPlan(job("<html/>"), { coreModule, noFallback: true });
    expect(result).toMatchObject({ ok: false, stage: "read" });
    if (!result.ok && "issues" in result) expect(result.issues[0]?.code).toBe("not_ead");
  });

  it("refuses hostile files cleanly: an entity, a deep file, a bad encoding, binary", async () => {
    const hostile = [
      `<!DOCTYPE ead [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;&a;">]><ead ${NS}>&b;</ead>`,
      `<ead ${NS}>${"<x>".repeat(500)}${"</x>".repeat(500)}</ead>`,
      `<?xml version="1.0" encoding="EBCDIC-NOT-A-THING"?><ead ${NS}/>`,
      "\u0000\u0001\u0002 not xml at all",
      "",
    ];
    for (const text of hostile) {
      const result = await runEadPlan(job(text), { coreModule, noFallback: true });
      expect(result.ok).toBe(false);
      expect(result).toMatchObject({ stage: "read" });
    }
  });

  it("refuses a file with too many units before planning it", async () => {
    const result = await runEadPlan(job(many(30), 10), { coreModule, noFallback: true });
    expect(result).toEqual({ ok: false, tooManyUnits: 31 });
  });

  it("ends a worker that runs past its time, and the next job still works", async () => {
    const slow = await runEadPlan(job(many(3000)), {
      coreModule,
      noFallback: true,
      timeoutMs: 1,
    });
    expect(slow.ok).toBe(false);
    if (!slow.ok && "issues" in slow) expect(slow.issues[0]?.message).toContain("too long");
    const next = await runEadPlan(job(EAD2002_SAMPLE), { coreModule, noFallback: true });
    expect(next.ok).toBe(true);
  });

  // A process-wide --max-old-space-size (NODE_OPTIONS, as some hosts and
  // sandboxes set) overrides a worker's own memory limit, so there is no
  // ceiling to hit: this test can only pass without one. That case has its
  // own tests in ead-offthread-shared.test.ts (S-174, D-272). Changed because
  // the test was wrong where NODE_OPTIONS sets the flag (it failed on main).
  it.skipIf(heapFlagSet)(
    "ends a worker that runs out of memory, refusing only that file",
    async () => {
      const result = await runEadPlan(job(many(3000)), {
        coreModule,
        noFallback: true,
        heapMb: 8,
      });
      expect(result.ok).toBe(false);
      if (!result.ok && "issues" in result) expect(result.issues[0]?.code).toBe("unreadable");
      const next = await runEadPlan(job(EAD2002_SAMPLE), { coreModule, noFallback: true });
      expect(next.ok).toBe(true);
    },
  );

  it("leaves the event loop free while a large file is read", async () => {
    let ticks = 0;
    const timer = setInterval(() => {
      ticks += 1;
    }, 5);
    const started = Date.now();
    const result = await runEadPlan(job(many(2500)), { coreModule, noFallback: true });
    clearInterval(timer);
    expect(result.ok).toBe(true);
    // In-thread, the loop would have been held for the whole read.
    const seconds = (Date.now() - started) / 1000;
    expect(ticks).toBeGreaterThan(Math.min(10, seconds * 20));
  });

  it("reads in the calling thread where core can't be loaded in the worker", async () => {
    const result = await runEadPlan(job(EAD2002_SAMPLE), {
      coreModule: pathToFileURL(join(built, "no-such-file.js")).href,
    });
    expect(result.ok).toBe(true);
    const refused = await runEadPlan(job(EAD2002_SAMPLE), {
      coreModule: pathToFileURL(join(built, "no-such-file.js")).href,
      noFallback: true,
    });
    expect(refused.ok).toBe(false);
  });
});
