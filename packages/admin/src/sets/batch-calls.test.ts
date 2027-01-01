// S-425: a batch is sent in calls as big as the server's limit, and the
// records a call had no time for are sent again. Every id here is invented.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CALL_SIZE,
  MAX_CALL_SIZE,
  afterUndo,
  callSizeOf,
  sendInCalls,
  withSteps,
  type UndoBatch,
} from "./batch-calls";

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

  it("goes on with one that was part done (S-3610)", async () => {
    let calls = 0;
    const out = await sendInCalls(items.slice(0, 1), 1, (chunk: readonly Item[]) => {
      calls += 1;
      return Promise.resolve(
        chunk.map((i) =>
          calls < 3
            ? { id: i.id, outcome: "not_reached", media: 90 }
            : { id: i.id, outcome: "hidden", media: 20 },
        ),
      );
    });
    expect(calls).toBe(3);
    expect(out.map((r) => r.outcome)).toEqual(["hidden"]);
  });

  it("tells the screen of one it gave up on too (S-2000)", async () => {
    const told: string[] = [];
    await sendInCalls(
      items.slice(0, 1),
      2,
      (chunk: readonly Item[]) =>
        Promise.resolve(chunk.map((i): Result => ({ id: i.id, outcome: "not_reached" }))),
      (done) => told.push(...done.map((r) => `${r.id} ${r.outcome}`)),
    );
    expect(told).toEqual(["a not_reached"]);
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

describe("what a set's changes can be taken back with (S-1435)", () => {
  const note = { edit: "note", field: "note" };
  const place = { edit: "place", field: "place" };
  const none: readonly UndoBatch[] = [];

  it("keeps the pages of one change together, and each change apart", () => {
    const one = withSteps(none, note, [{ id: "a", from: 1, to: 2 }]);
    const two = withSteps(one, note, [{ id: "b", from: 4, to: 5 }]);
    expect(two).toEqual([
      { ...note, steps: [...(one[0]?.steps ?? []), { id: "b", from: 4, to: 5 }] },
    ]);
    const three = withSteps(two, place, [{ id: "a", from: 2, to: 3 }]);
    expect(three.map((b) => b.steps.length)).toEqual([2, 1]);
    // The same change of the same record again (it was changed between) is one of its own.
    expect(withSteps(two, note, [{ id: "a", from: 3, to: 4 }])).toHaveLength(2);
    expect(withSteps(two, place, [])).toBe(two);
  });

  it("takes the last back first, and the one before from the version that wrote", () => {
    const both: readonly UndoBatch[] = [
      {
        ...note,
        steps: [
          { id: "a", from: 1, to: 2 },
          { id: "b", from: 4, to: 5 },
        ],
      },
      { ...place, steps: [{ id: "a", from: 2, to: 3 }] },
    ];
    const left = afterUndo(both, [{ id: "a", outcome: "restored" }]);
    expect(left).toEqual([
      {
        ...note,
        steps: [
          { id: "a", from: 1, to: 4 },
          { id: "b", from: 4, to: 5 },
        ],
      },
    ]);
    expect(
      afterUndo(left, [
        { id: "a", outcome: "refused", issues: [{ code: "public_field_restored" }] },
        { id: "b", outcome: "refused", issues: [{ code: "version_conflict" }] },
      ]),
    ).toEqual([{ ...note, steps: [{ id: "a", from: 1, to: 4 }] }]);
    expect(afterUndo(none, [])).toBe(none);
  });
});
