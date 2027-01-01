import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_SLOT_WAITERS, ReadSlots } from "./public-api.js";

// A page's pictures wait for a read slot; every other read is still refused at once.
describe("ReadSlots.wait", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("lets every picture of a page through, never more at once than there are slots", async () => {
    const slots = new ReadSlots(4);
    let now = 0;
    let most = 0;
    const pictures = Array.from({ length: 30 }, async () => {
      if (!(await slots.wait())) return false;
      most = Math.max(most, ++now);
      await new Promise((resolve) => setTimeout(resolve, 20));
      now--;
      slots.give();
      return true;
    });
    await vi.runAllTimersAsync();
    expect(await Promise.all(pictures)).toEqual(Array.from({ length: 30 }, () => true));
    expect(most).toBe(4);
    // Every slot came back.
    expect([1, 2, 3, 4, 5].map(() => slots.take())).toEqual([true, true, true, true, false]);
  });

  it("gives up after its time, and one that gave up takes no slot", async () => {
    const slots = new ReadSlots(1);
    expect(slots.take()).toBe(true);
    const late = slots.wait(1_000);
    expect(slots.take()).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await late).toBe(false);
    slots.give();
    expect(slots.take()).toBe(true);
  });

  it("refuses at once when too many wait already", async () => {
    const slots = new ReadSlots(1);
    slots.take();
    const waiting = Array.from({ length: MAX_SLOT_WAITERS }, () => slots.wait(1_000));
    expect(await slots.wait(1_000)).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(new Set(await Promise.all(waiting))).toEqual(new Set([false]));
  });
});
