// The sync plan (T-162c1, D-359): what to copy each way, what is a conflict,
// tombstones, records that left the set, direction, batches and bad input.
// Every ID and hash here is invented.
import { describe, expect, it } from "vitest";
import { newRecordId, type RecordId } from "./record-id.js";
import { DELETED_HASH, MAX_SYNC_BATCH, planSync, type SyncPlan } from "./sync-plan.js";

const h = (n: number): string => n.toString(16).padStart(64, "0");
const e = (id: RecordId, version: number, hash: string, deleted = false) => ({
  id,
  version,
  hash,
  deleted,
});
function plan(input: Parameters<typeof planSync>[0]): SyncPlan {
  const r = planSync(input);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

describe("planSync", () => {
  it("copies a change made on one side to the other, and leaves the unchanged alone", () => {
    const [a, b, c] = [newRecordId(), newRecordId(), newRecordId()];
    const p = plan({
      local: [e(a, 3, h(2)), e(b, 1, h(10)), e(c, 4, h(20))],
      remote: [e(a, 7, h(1)), e(b, 2, h(11)), e(c, 4, h(20))],
      agreed: [
        { id: a, hash: h(1) },
        { id: b, hash: h(10) },
        { id: c, hash: h(20) },
      ],
    });
    expect(p.push).toEqual([{ id: a, action: "copy", fromVersion: 3, overVersion: 7, hash: h(2) }]);
    expect(p.pull).toEqual([
      { id: b, action: "copy", fromVersion: 2, overVersion: 1, hash: h(11) },
    ]);
    expect(p.conflicts).toEqual([]);
    expect(p.settled).toEqual([]);
    expect(p.more).toBe(false);
  });

  it("holds a change made on both sides as a conflict, and settles the same change", () => {
    const [a, b, c] = [newRecordId(), newRecordId(), newRecordId()];
    const p = plan({
      local: [e(a, 2, h(2)), e(b, 2, h(5)), e(c, 1, h(8))],
      remote: [e(a, 2, h(3)), e(b, 9, h(5)), e(c, 1, h(9))],
      agreed: [
        { id: a, hash: h(1) },
        { id: b, hash: h(4) },
      ],
    });
    // a changed both ways; c first seen on both with different content.
    expect(p.conflicts.map((x) => x.id).sort()).toEqual([a, c].sort());
    expect(p.conflicts.find((x) => x.id === a)?.agreed).toBe(h(1));
    expect(p.conflicts.find((x) => x.id === c)?.agreed).toBeUndefined();
    expect(p.settled).toEqual([{ id: b, hash: h(5) }]);
    expect(p.push).toEqual([]);
    expect(p.pull).toEqual([]);
  });

  it("sends new records and deletions, and never a deletion of a record that left the set", () => {
    const [a, b, c, d, f] = [
      newRecordId(),
      newRecordId(),
      newRecordId(),
      newRecordId(),
      newRecordId(),
    ];
    const p = plan({
      local: [e(a, 1, h(1)), e(b, 5, h(2), true), e(d, 1, h(4)), e(f, 2, h(6), true)],
      remote: [e(b, 4, h(2)), e(c, 1, h(3))],
      agreed: [
        { id: b, hash: h(2) },
        { id: d, hash: h(4) },
      ],
    });
    expect(p.push).toEqual([
      ...[
        { id: a, action: "copy", fromVersion: 1, hash: h(1) },
        { id: b, action: "delete", fromVersion: 5, overVersion: 4, hash: DELETED_HASH },
      ].sort((x, y) => (x.id < y.id ? -1 : 1)),
    ]);
    expect(p.pull).toEqual([{ id: c, action: "copy", fromVersion: 1, hash: h(3) }]);
    // d is gone from the remote list: it left the set there, nothing deleted.
    expect(p.left).toEqual([d]);
    // f is a tombstone the remote never had: nothing to do.
    expect([...p.push, ...p.pull].some((x) => x.id === f)).toBe(false);
  });

  it("skips copies against the direction, and keeps to the batch", () => {
    const [a, b] = [newRecordId(), newRecordId()];
    const pullOnly = plan({
      local: [e(a, 1, h(1))],
      remote: [e(b, 1, h(2))],
      agreed: [],
      direction: "pull",
    });
    expect(pullOnly.push).toEqual([]);
    expect(pullOnly.pull.map((x) => x.id)).toEqual([b]);
    expect(pullOnly.skipped).toEqual([{ id: a, reason: "not_pushed" }]);
    const many = Array.from({ length: 12 }, (_, i) => e(newRecordId(), 1, h(i + 1)));
    const batched = plan({ local: many, remote: [], agreed: [], batch: 5 });
    expect(batched.push).toHaveLength(5);
    expect(batched.more).toBe(true);
  });

  it("refuses bad input without throwing", () => {
    const a = newRecordId();
    const codes = (input: unknown): string[] => {
      const r = planSync(input as Parameters<typeof planSync>[0]);
      return r.ok ? [] : r.issues.map((i) => i.code);
    };
    expect(codes(null)).toEqual(["not_an_object"]);
    expect(codes({ local: "x", remote: [], agreed: [] })).toEqual(["not_a_list"]);
    expect(codes({ local: [e(a, 1, h(1)), e(a, 2, h(2))], remote: [], agreed: [] })).toEqual([
      "duplicate",
    ]);
    expect(codes({ local: [e(a, 0, "nope")], remote: [], agreed: [] })).toEqual([
      "invalid_version",
      "invalid_hash",
    ]);
    expect(codes({ local: [{ ...e(a, 1, h(1)), extra: 1 }], remote: [], agreed: [] })).toEqual([
      "unknown_property",
    ]);
    expect(codes({ local: [], remote: [], agreed: [{ id: a, hash: "x" }] })).toEqual([
      "invalid_hash",
    ]);
    expect(codes({ local: [], remote: [], agreed: [], direction: "sideways" })).toEqual([
      "invalid_direction",
    ]);
    expect(codes({ local: [], remote: [], agreed: [], batch: MAX_SYNC_BATCH + 1 })).toEqual([
      "invalid_batch",
    ]);
    const trap = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("trap");
        },
      },
    );
    expect(codes({ local: [trap], remote: [], agreed: [] })).toEqual(["unreadable"]);
  });
});
