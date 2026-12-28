// Records whose public reads ran out of time (S-043b): remembered per site
// and record, read with the larger limit, strikes counted only at that
// limit, at most once per gap, forgotten after a day, and never more than
// SLOW_READ_MAX_RECORDS at once.
import { describe, expect, it } from "vitest";
import { PUBLIC_READ_TIME_LIMIT_MS } from "@oculus/db";
import {
  PUBLIC_READ_BUDGET_MS,
  readLimit,
  SLOW_READ_BUDGET_MS,
  SLOW_READ_MAX_RECORDS,
  SLOW_READ_MAX_SKIPPED,
  SLOW_READ_MAX_UNLISTED,
  SLOW_READ_MEMORY_MS,
  SLOW_READ_STRIKE_GAP_MS,
  SLOW_READ_TIME_LIMIT_MS,
  slowKey,
  SlowReads,
} from "./public-api.js";
import type { PublicSite } from "./public-sites.js";
import { OAI_REQUEST_BUDGET_MS } from "./oai-pmh.js";
import { SERVER_TIMEOUTS } from "./server.js";

describe("SlowReads (S-043b)", () => {
  it("remembers a timed-out record; strikes count once per gap and clear when a read answers", () => {
    let now = 1_000_000;
    const slow = new SlowReads({ clock: () => now });
    expect([slow.limitMs, slow.budgetMs]).toEqual([SLOW_READ_TIME_LIMIT_MS, SLOW_READ_BUDGET_MS]);
    expect([slow.isSlow("r"), slow.strikes("r")]).toEqual([false, 0]);
    // No strike for a record not known slow.
    expect(slow.strike("r")).toBe(0);
    slow.timedOut("r");
    expect([slow.isSlow("r"), slow.strikes("r")]).toEqual([true, 0]);
    expect(slow.strike("r")).toBe(1);
    // A second timeout in the same slow spell (another harvester, a retry) is the same strike.
    now += SLOW_READ_STRIKE_GAP_MS - 1;
    expect(slow.strike("r")).toBe(1);
    now += 1;
    expect(slow.strike("r")).toBe(2);
    // Answered in time at the larger limit: still slow, strikes start again.
    slow.answered("r");
    expect([slow.isSlow("r"), slow.strikes("r")]).toEqual([true, 0]);
    expect(slow.strike("r")).toBe(1);
    // Answered within the normal limit: not known slow any more.
    slow.answered("r", true);
    expect([slow.isSlow("r"), slow.strikes("r")]).toEqual([false, 0]);
    // Answering a record never seen remembers nothing.
    slow.answered("other");
    slow.answered("other", true);
    expect(slow.isSlow("other")).toBe(false);
  });

  it("forgets a record a day after its last timeout", () => {
    let now = 1_000_000;
    const slow = new SlowReads({ clock: () => now });
    slow.timedOut("r");
    slow.strike("r");
    now += SLOW_READ_MEMORY_MS;
    expect(slow.strikes("r")).toBe(1);
    slow.timedOut("r");
    now += SLOW_READ_MEMORY_MS;
    expect(slow.strikes("r")).toBe(1);
    now += 1;
    expect([slow.isSlow("r"), slow.strikes("r")]).toEqual([false, 0]);
    // A fresh start, not the old strikes.
    slow.timedOut("r");
    expect(slow.strikes("r")).toBe(0);
  });

  it("keeps at most SLOW_READ_MAX_RECORDS, forgetting the longest since a timeout first", () => {
    const slow = new SlowReads();
    // Records a list named (S-105 keeps IDs nothing vouched for apart, below).
    for (let i = 0; i <= SLOW_READ_MAX_RECORDS; i++) slow.timedOut(`r${String(i)}`, true);
    expect(slow.isSlow("r0")).toBe(false);
    expect(slow.isSlow("r1")).toBe(true);
    // A new timeout moves a record to the back of the line (listed once is enough).
    slow.timedOut("r1");
    slow.timedOut("new", true);
    expect(slow.isSlow("r1")).toBe(true);
    expect(slow.isSlow("r2")).toBe(false);
  });

  it("IDs nothing has vouched for can't push real records' marks out (S-105)", () => {
    const slow = new SlowReads();
    for (let i = 0; i < SLOW_READ_MAX_RECORDS; i++) slow.timedOut(`o:s:real${String(i)}`, true);
    // A client's made-up IDs during a slow spell: marked, but among their own kind only.
    for (let i = 0; i < 5 * SLOW_READ_MAX_UNLISTED; i++) slow.timedOut(`o:s:made${String(i)}`);
    for (let i = 0; i < SLOW_READ_MAX_RECORDS; i++) {
      expect(slow.isSlow(`o:s:real${String(i)}`)).toBe(true);
    }
    const kept = Array.from({ length: 5 * SLOW_READ_MAX_UNLISTED }, (_, i) =>
      slow.isSlow(`o:s:made${String(i)}`),
    ).filter(Boolean).length;
    expect(kept).toBe(SLOW_READ_MAX_UNLISTED);
    // A real record first met on a request (never listed) is read with the
    // larger limit all the same; once that read shows it, its ID is vouched for.
    const late = "o:s:late";
    slow.timedOut(late);
    expect(slow.isSlow(late)).toBe(true);
    slow.answered(late, false, true);
    for (let i = 0; i < 5 * SLOW_READ_MAX_UNLISTED; i++) slow.timedOut(`o:s:more${String(i)}`);
    expect(slow.isSlow(late)).toBe(true);
    // An answer that shows nothing ("not available") vouches for nothing.
    const none = "o:s:none";
    slow.timedOut(none);
    slow.answered(none, false, false);
    for (let i = 0; i < 5 * SLOW_READ_MAX_UNLISTED; i++) slow.timedOut(`o:s:last${String(i)}`);
    expect(slow.isSlow(none)).toBe(false);
  });

  it("says when a strike is due, and which other record of the site last read quickly (S-105)", () => {
    let now = 1_000_000;
    const slow = new SlowReads({ clock: () => now });
    expect(slow.strikeDue("o:s:r")).toBe(false);
    slow.timedOut("o:s:r", true);
    expect(slow.strikeDue("o:s:r")).toBe(true);
    slow.strike("o:s:r");
    expect(slow.strikeDue("o:s:r")).toBe(false);
    now += SLOW_READ_STRIKE_GAP_MS;
    expect(slow.strikeDue("o:s:r")).toBe(true);
    // Nothing read quickly yet; then the site's last quick record, never the record itself
    // and never another site's.
    expect(slow.quickOne("o:s:r")).toBeUndefined();
    slow.answered("o:other:x", true);
    slow.answered("o:s:r", true, false);
    expect(slow.quickOne("o:s:r")).toBeUndefined();
    slow.answered("o:s:a", true);
    slow.answered("o:s:b", false);
    expect(slow.quickOne("o:s:r")).toBe("a");
    expect(slow.quickOne("o:s:a")).toBeUndefined();
  });

  it("remembers a record the lists stepped past until it reads again, then hands it over for a new datestamp once (S-105)", () => {
    const slow = new SlowReads();
    const site = { organizationId: "o", siteId: "s" };
    const other = { organizationId: "o", siteId: "t" };
    slow.timedOut("o:s:r", true);
    slow.skipped("o:s:r");
    expect([slow.pending(site), slow.take(site)]).toEqual([false, []]);
    // An answer that doesn't show it changes nothing; one that does hands it over.
    slow.answered("o:s:r", false, false);
    expect(slow.pending(site)).toBe(false);
    slow.answered("o:s:r", false, true);
    expect([slow.pending(site), slow.pending(other)]).toEqual([true, false]);
    expect(slow.take(other)).toEqual([]);
    expect(slow.take(site)).toEqual(["r"]);
    expect([slow.pending(site), slow.take(site)]).toEqual([false, []]);
    // A failed write puts it back; stepped past again meanwhile, it waits for its next read.
    slow.putBack(site, ["r"]);
    expect(slow.take(site)).toEqual(["r"]);
    slow.skipped("o:s:r");
    slow.putBack(site, ["r"]);
    expect(slow.pending(site)).toBe(false);
    // Even after its mark is forgotten (quick again), the next read hands it over.
    slow.answered("o:s:r", true, true);
    expect(slow.take(site)).toEqual(["r"]);
    // Never more than SLOW_READ_MAX_SKIPPED are kept.
    for (let i = 0; i <= SLOW_READ_MAX_SKIPPED; i++) slow.skipped(`o:s:k${String(i)}`);
    slow.answered("o:s:k0", true, true);
    expect(slow.take(site)).toEqual([]);
    slow.answered("o:s:k1", true, true);
    expect(slow.take(site)).toEqual(["k1"]);
  });

  it("gives another process what changed, once, and never an ID nothing vouched for (S-1469)", () => {
    let now = 5_000;
    const site = { organizationId: "o", siteId: "s" };
    const one = new SlowReads({ clock: () => now });
    one.timedOut("o:s:made-up");
    one.timedOut("o:other:x", true);
    one.timedOut("o:s:a", true);
    one.strike("o:s:a");
    one.skipped("o:s:b");
    const { records, gone } = one.changes(site);
    expect(gone).toEqual([]);
    expect(records).toEqual([
      {
        recordId: "a",
        slow: true,
        strikes: 1,
        struckAt: 5_000,
        seenAt: 5_000,
        steppedPast: false,
        readAgain: false,
      },
      {
        recordId: "b",
        slow: false,
        strikes: 0,
        struckAt: null,
        seenAt: 5_000,
        steppedPast: true,
        readAgain: false,
      },
    ]);
    expect(one.changes(site).records).toEqual([]);
    const two = new SlowReads({ clock: () => now });
    two.restore(site, records);
    expect([two.strikes("o:s:a"), two.strikeDue("o:s:a")]).toEqual([1, false]);
    expect(two.changes(site).records).toEqual([]);
    now += SLOW_READ_STRIKE_GAP_MS;
    expect(two.strike("o:s:a")).toBe(2);
    two.answered("o:s:b", true);
    expect(two.changes(site).records).toMatchObject([
      { recordId: "a", strikes: 2 },
      { recordId: "b", steppedPast: false, readAgain: true },
    ]);
    two.answered("o:s:a", true);
    expect(two.changes(site).gone).toEqual(["a"]);
    // Read again: what the other process no longer has goes here too.
    one.restore(site, []);
    expect(one.isSlow("o:s:a")).toBe(false);
  });

  it("refuses a larger limit a read couldn't use", () => {
    for (const bad of [0, -1, 1.5, 60_001, Number.NaN]) {
      expect(() => new SlowReads({ limitMs: bad })).toThrow(RangeError);
    }
    expect(new SlowReads({ limitMs: 60_000 }).budgetMs).toBe(60_000);
    for (const bad of [999, 120_001, 1.5]) {
      expect(() => new SlowReads({ limitMs: 1_000, budgetMs: bad })).toThrow(RangeError);
    }
  });

  it("gives a slow record the larger limit and its budget; others a budget of three statements, at most PUBLIC_READ_BUDGET_MS", () => {
    const slow = new SlowReads({ limitMs: 1_000, budgetMs: 2_000 });
    expect(readLimit(undefined, undefined)).toEqual({
      timeLimitMs: PUBLIC_READ_TIME_LIMIT_MS,
      budgetMs: PUBLIC_READ_BUDGET_MS,
      idleLimitMs: PUBLIC_READ_TIME_LIMIT_MS,
    });
    expect(readLimit(200, undefined)).toEqual({
      timeLimitMs: 200,
      budgetMs: 600,
      idleLimitMs: 200,
    });
    expect(readLimit(60_000, undefined)).toEqual({
      timeLimitMs: 60_000,
      budgetMs: PUBLIC_READ_BUDGET_MS,
      idleLimitMs: 60_000,
    });
    expect(readLimit(200, slow)).toEqual({
      timeLimitMs: 1_000,
      budgetMs: 2_000,
      idleLimitMs: 1_000,
    });
    expect(readLimit(3_000, slow)).toEqual({
      timeLimitMs: 3_000,
      budgetMs: 3_000,
      idleLimitMs: 3_000,
    });
    // S-104: a read at the normal limit beside records kept as slow may sit
    // idle as long as the larger limit, never less than its own.
    expect(readLimit(200, undefined, slow)).toEqual({
      timeLimitMs: 200,
      budgetMs: 600,
      idleLimitMs: 1_000,
    });
    expect(readLimit(3_000, undefined, slow).idleLimitMs).toBe(3_000);
    // The defaults fit the server's 30 s reply time with the staff reads around them.
    const fallback = readLimit(undefined, new SlowReads());
    expect(fallback).toEqual({
      timeLimitMs: SLOW_READ_TIME_LIMIT_MS,
      budgetMs: SLOW_READ_BUDGET_MS,
      idleLimitMs: SLOW_READ_TIME_LIMIT_MS,
    });
    expect(fallback.budgetMs + 2 * PUBLIC_READ_TIME_LIMIT_MS).toBeLessThanOrEqual(
      SERVER_TIMEOUTS.handler,
    );
    // A list request's reads, all told, leave time for the reply (OAI_REQUEST_BUDGET_MS).
    expect(OAI_REQUEST_BUDGET_MS).toBeLessThanOrEqual(SERVER_TIMEOUTS.handler - 5_000);
    expect(SLOW_READ_BUDGET_MS).toBeLessThan(OAI_REQUEST_BUDGET_MS);
  });

  it("keys a record by its organization and site, so one site's slow record isn't another's", () => {
    const site = (siteId: string): PublicSite =>
      ({ organizationId: "o", siteId, origin: "http://x" }) as unknown as PublicSite;
    expect(slowKey(site("s1"), "r")).not.toBe(slowKey(site("s2"), "r"));
  });
});
