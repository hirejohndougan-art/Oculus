// The Events calendar's days (S-2850): weeks from Sunday with every day once,
// and an event on each day it runs and no other.
import { describe, expect, it } from "vitest";
import { runsOn, weeksOf } from "./EventCalendar";

describe("a month's weeks", () => {
  it("start on Sunday and hold each day once", () => {
    // August 2027 starts on a Sunday; February 2026 is four whole weeks; May 2027 needs six.
    expect(weeksOf(2027, 7)[0]).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(weeksOf(2026, 1)).toHaveLength(4);
    expect(weeksOf(2027, 4)).toHaveLength(6);
    for (const [year, month, days] of [
      [2028, 1, 29],
      [2027, 4, 31],
      [2027, 10, 30],
    ] as const) {
      const all = weeksOf(year, month).flatMap((w) => w.filter((d) => d !== undefined));
      expect(all).toEqual(Array.from({ length: days }, (_, n) => n + 1));
    }
  });
});

describe("the days an event is on", () => {
  const event = (from: Date, to: Date) => ({
    startsAt: from.toISOString(),
    endsAt: to.toISOString(),
  });
  const on = (e: ReturnType<typeof event>) =>
    Array.from({ length: 31 }, (_, n) => n + 1).filter((d) => runsOn(e, new Date(2027, 7, d)));

  it("are every one it runs on, and not the one it ends at the start of", () => {
    expect(on(event(new Date(2027, 7, 14, 10), new Date(2027, 7, 14, 12)))).toEqual([14]);
    expect(on(event(new Date(2027, 7, 14, 18), new Date(2027, 7, 15)))).toEqual([14]);
    expect(on(event(new Date(2027, 7, 20, 10), new Date(2027, 7, 22, 16)))).toEqual([20, 21, 22]);
    expect(on(event(new Date(2027, 6, 30), new Date(2027, 7, 2, 1)))).toEqual([1, 2]);
  });
});
