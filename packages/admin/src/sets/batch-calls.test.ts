// S-425: a batch is sent in calls as big as the server's limit, and the
// records a call had no time for are sent again. Every id here is invented.
import { describe, expect, it } from "vitest";
import { DEFAULT_CALL_SIZE, MAX_CALL_SIZE, callSizeOf, sendInCalls } from "./batch-calls";

interface Item {
  id: string;
}
interface Result {
  id: string;
  outcome: string;
}

describe("callSizeOf", () => {
  it("takes the server's limit, within 1 to 200, else the default", () => {
    expect(callSizeOf(200)).toBe(200);
    expect(callSizeOf(25)).toBe(25);
    expect(callSizeOf(5000)).toBe(MAX_CALL_SIZE);
    for (const bad of [undefined, 0, -3, 2.5, "25", null, Number.NaN]) {
      expect(callSizeOf(bad)).toBe(DEFAULT_CALL_SIZE);
    }
  });
});

describe("sendInCalls", () => {
  const items = ["a", "b", "c", "d", "e"].map((id) => ({ id }));

  it("sends calls of the given size and gathers every result", async () => {
    const sizes: number[] = [];
    const out = await sendInCalls(items, 2, (chunk: readonly Item[]) => {
      sizes.push(chunk.length);
      return Promise.resolve(chunk.map((i): Result => ({ id: i.id, outcome: "saved" })));
    });
    expect(sizes).toEqual([2, 2, 1]);
    expect(out.map((r) => r.id)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("sends again what a call didn't reach, and reports progress after each call", async () => {
    const calls: string[][] = [];
    const progress: number[] = [];
    // Every call has time for one record only.
    const out = await sendInCalls(
      items.slice(0, 3),
      2,
      (chunk: readonly Item[]) => {
        calls.push(chunk.map((i) => i.id));
        return Promise.resolve(
          chunk.map((i, n): Result => ({ id: i.id, outcome: n === 0 ? "saved" : "not_reached" })),
        );
      },
      (done) => progress.push(done.length),
    );
    expect(calls).toEqual([["a", "b"], ["b", "c"], ["c"]]);
    expect(progress).toEqual([1, 1, 1]);
    expect(out.every((r) => r.outcome === "saved")).toBe(true);
  });

  it("keeps what was done when a later call fails", async () => {
    const progress: string[] = [];
    await expect(
      sendInCalls(
        items,
        2,
        (chunk: readonly Item[]) => {
          if (chunk[0]?.id === "c") return Promise.reject(new Error("down"));
          return Promise.resolve(chunk.map((i): Result => ({ id: i.id, outcome: "saved" })));
        },
        (done) => progress.push(...done.map((r) => r.id)),
      ),
    ).rejects.toThrow("down");
    expect(progress).toEqual(["a", "b"]);
  });

  it("ends if a call reaches nothing at all, saying so", async () => {
    const out = await sendInCalls(items.slice(0, 2), 2, (chunk: readonly Item[]) =>
      Promise.resolve(chunk.map((i): Result => ({ id: i.id, outcome: "not_reached" }))),
    );
    expect(out.map((r) => r.outcome)).toEqual(["not_reached", "not_reached"]);
  });
});
