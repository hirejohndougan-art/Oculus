// Crashes the server couldn't record itself, found by the next cron run (S-952).
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql, type Database } from "@oculus/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CRON_RUN_FILE, pageFailures, watchForCrashes } from "./crash-watch.js";
import { makeWorld, type World } from "./staff-api.fixtures.js";

let w: World;
let db: Database;
let home: string;
const NOW = Date.parse("2026-12-24T00:10:00Z");

beforeAll(async () => {
  w = await makeWorld();
  db = w.db;
}, 120_000);
afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
});
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "oculus-crash-"));
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

const problems = () =>
  db.rows<{ place: string; code: string; n: number }>(sql`
    SELECT place, error_code AS code, occurrences::int AS n FROM public.system_problems
    WHERE place IN ('background jobs stopped partway', 'index.php: no answer')
    ORDER BY place, error_code`);
const mark = () => join(home, CRON_RUN_FILE);
/** A process that has ended. */
const gone = () => spawnSync(process.execPath, ["-e", "0"]).pid;

describe("the crash watch", () => {
  it("says nothing after a run that ended, and records one that died, with why", async () => {
    const over = await watchForCrashes(db, { HOME: home }, { now: NOW });
    expect(existsSync(mark())).toBe(true);
    over();
    expect(existsSync(mark())).toBe(false);
    await watchForCrashes(db, { HOME: home }, { now: NOW });
    expect(await problems()).toEqual([]);

    // Before that run the log told of an older crash: not this one's.
    const old = "Fatal process out of memory\n";
    writeFileSync(join(home, "oculus-cron.log"), old);
    const run = { pid: gone(), startedAt: NOW - 300_000, logBytes: old.length };
    writeFileSync(mark(), JSON.stringify(run));
    await watchForCrashes(db, { HOME: home }, { now: NOW });
    expect(await problems()).toEqual([
      { place: "background jobs stopped partway", code: "unknown", n: 1 },
    ]);

    writeFileSync(join(home, "oculus-cron.log"), old + old);
    writeFileSync(mark(), JSON.stringify(run));
    await watchForCrashes(db, { HOME: home }, { now: NOW });
    expect((await problems()).map((p) => p.code)).toEqual(["out_of_memory", "unknown"]);
    // The run now at work left its own mark.
    expect(JSON.parse(readFileSync(mark(), "utf8"))).toMatchObject({ pid: process.pid });
  });

  it("cuts a log grown too long, and measures this run's part from there (S-3840)", async () => {
    const line = `${"x".repeat(99)}\n`;
    const log = join(home, "oculus-cron.log");
    writeFileSync(log, line.repeat(60_000));
    writeFileSync(join(home, "oculus-update.log"), line);
    await watchForCrashes(db, { HOME: home }, { now: NOW });
    const size = statSync(log).size;
    expect(size).toBeGreaterThan(1_000_000);
    expect(size).toBeLessThanOrEqual(1024 * 1024);
    expect(readFileSync(log, "utf8").startsWith(line)).toBe(true);
    expect(JSON.parse(readFileSync(mark(), "utf8"))).toMatchObject({ logBytes: size });
    expect(readFileSync(join(home, "oculus-update.log"), "utf8")).toBe(line);
    // What is appended afterwards follows on.
    appendFileSync(log, "after\n");
    expect(readFileSync(log, "utf8").endsWith(`${line}after\n`)).toBe(true);
  });

  it("never cuts a link's file (S-3840)", async () => {
    const real = join(home, "elsewhere");
    writeFileSync(real, "x\n".repeat(3_000_000));
    symlinkSync(real, join(home, "oculus-cron.log"));
    await watchForCrashes(db, { HOME: home }, { now: NOW });
    expect(statSync(real).size).toBe(6_000_000);
  });

  it("leaves a run still at work alone", async () => {
    const before = await problems();
    const run = JSON.stringify({ pid: process.ppid, startedAt: NOW - 300_000, logBytes: 0 });
    writeFileSync(mark(), run);
    const over = await watchForCrashes(db, { HOME: home }, { now: NOW });
    over();
    expect(readFileSync(mark(), "utf8")).toBe(run);
    expect(await problems()).toEqual(before);
  });

  it("counts the pages that died since the last run, and only those", async () => {
    const said = (at: string, status: number) =>
      `${at} index.php: Oculus gave no answer (exit status ${String(status)}, 0 bytes written, GET).`;
    const log = [
      said("2026-12-23T23:59:00+00:00", 6),
      said("2026-12-24T00:06:00+00:00", 6),
      "FATAL ERROR: something",
      said("2026-12-24T00:07:00+00:00", 6),
      said("2026-12-24T00:08:00+00:00", 137),
    ].join("\n");
    expect([...pageFailures(log, NOW - 300_000)]).toEqual([
      ["exit_6", 2],
      ["exit_137", 1],
    ]);
    writeFileSync(join(home, "oculus-cgi.log"), log);
    await watchForCrashes(db, { HOME: home }, { now: NOW, lastRunAt: NOW - 300_000 });
    expect((await problems()).filter((p) => p.place.startsWith("index.php"))).toEqual([
      { place: "index.php: no answer", code: "exit_137", n: 1 },
      { place: "index.php: no answer", code: "exit_6", n: 2 },
    ]);
  });

  it("counts the pages' failures while a long run is still at work too (S-1541)", async () => {
    const run = JSON.stringify({ pid: process.ppid, startedAt: NOW - 300_000, logBytes: 0 });
    writeFileSync(mark(), run);
    writeFileSync(
      join(home, "oculus-cgi.log"),
      "2026-12-24T00:07:00+00:00 index.php: Oculus gave no answer (exit status 99)\n",
    );
    await watchForCrashes(db, { HOME: home }, { now: NOW, lastRunAt: NOW - 300_000 });
    expect((await problems()).filter((p) => p.code === "exit_99")).toEqual([
      { place: "index.php: no answer", code: "exit_99", n: 1 },
    ]);
    expect(readFileSync(mark(), "utf8")).toBe(run);
  });

  it("never writes through a link, and never stops the run", async () => {
    const other = join(home, "other");
    writeFileSync(other, "kept");
    symlinkSync(other, mark());
    await watchForCrashes(db, { HOME: home }, { now: NOW });
    expect(readFileSync(other, "utf8")).toBe("kept");
    await expect(watchForCrashes(db, { HOME: join(home, "none") })).resolves.toBeTypeOf("function");
    await expect(watchForCrashes(db, {})).resolves.toBeTypeOf("function");
  });
});
