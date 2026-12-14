// The sync plan (T-162c1, D-359): what to copy each way, what is a conflict,
// tombstones, records that left the set, direction, batches and bad input.
// Every ID and hash here is invented.
import { describe, expect, it } from "vitest";
import { newRecordId, type RecordId } from "./record-id.js";
import {
  DELETED_HASH,
  MAX_SYNC_BATCH,
  TOMBSTONE_HASH,
  canonicalJson,
  planSync,
  readSyncFiles,
  syncContent,
  SYNC_FORMAT,
  syncHash,
  type SyncPlan,
} from "./sync-plan.js";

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
    expect(p.push).toEqual([
      { id: a, action: "copy", fromVersion: 3, overVersion: 7, create: false, hash: h(2) },
    ]);
    expect(p.pull).toEqual([
      { id: b, action: "copy", fromVersion: 2, overVersion: 1, create: false, hash: h(11) },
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
        { id: a, action: "copy", fromVersion: 1, create: true, hash: h(1) },
        {
          id: b,
          action: "delete",
          fromVersion: 5,
          overVersion: 4,
          create: false,
          hash: DELETED_HASH,
        },
      ].sort((x, y) => (x.id < y.id ? -1 : 1)),
    ]);
    expect(p.pull).toEqual([{ id: c, action: "copy", fromVersion: 1, create: true, hash: h(3) }]);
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
    expect(codes({ local: [], remote: [], agreed: [], exclude: ["x"] })).toEqual(["invalid_id"]);
    const wide = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`k${String(i)}`, 1]));
    const r = planSync({ local: [{ ...e(a, 1, h(1)), ...wide }], remote: [], agreed: [] });
    expect(!r.ok && r.issues.length).toBe(100);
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

  it("never lets an edit and a deletion overwrite each other, and carries deletions both ways", () => {
    const [a, b, c, d, f] = [
      newRecordId(),
      newRecordId(),
      newRecordId(),
      newRecordId(),
      newRecordId(),
    ];
    const p = plan({
      local: [
        e(a, 2, h(2)),
        e(b, 2, h(1), true),
        e(c, 1, h(1)),
        e(d, 3, h(1), true),
        e(f, 1, h(9), true),
      ],
      remote: [
        e(a, 2, h(1), true),
        e(b, 2, h(3)),
        e(c, 2, h(1), true),
        e(d, 4, h(1), true),
        e(f, 2, h(7)),
      ],
      agreed: [
        { id: a, hash: h(1) },
        { id: b, hash: h(1) },
        { id: c, hash: h(1) },
        { id: d, hash: h(1) },
        { id: f, hash: DELETED_HASH },
      ],
    });
    // Edit here, deleted there (and the reverse): conflicts.
    expect(p.conflicts.map((x) => x.id).sort()).toEqual([a, b].sort());
    // Deleted there, unchanged here: the deletion is pulled.
    expect(p.pull.find((x) => x.id === c)?.action).toBe("delete");
    // Deleted on both: settled as deleted.
    expect(p.settled).toEqual([{ id: d, hash: DELETED_HASH }]);
    // Restored there over an agreed deletion: pulled as a copy over the tombstone.
    expect(p.pull.find((x) => x.id === f)).toMatchObject({ action: "copy", create: false });
  });

  it("keeps a record that left the set out of every later run while its agreed entry is kept", () => {
    const a = newRecordId();
    const run = () => plan({ local: [e(a, 3, h(2))], remote: [], agreed: [{ id: a, hash: h(1) }] });
    for (let i = 0; i < 2; i += 1) {
      const p = run();
      expect(p.left).toEqual([a]);
      expect([...p.push, ...p.pull]).toEqual([]);
    }
    // Left on the side that still lists a tombstone of it: nothing either.
    const tomb = plan({
      local: [],
      remote: [e(a, 3, h(1), true)],
      agreed: [{ id: a, hash: h(1) }],
    });
    expect(tomb.left).toEqual([a]);
    expect(tomb.pull).toEqual([]);
  });

  it("leaves excluded records for later, and fills the batch from both ways", () => {
    const ids = Array.from({ length: 6 }, () => newRecordId()).sort();
    const [a, b, c, d, f, g] = ids as [RecordId, RecordId, RecordId, RecordId, RecordId, RecordId];
    const p = plan({
      local: [e(a, 1, h(1)), e(b, 1, h(2)), e(c, 1, h(3))],
      remote: [e(d, 1, h(4)), e(f, 1, h(5)), e(g, 1, h(6))],
      agreed: [],
      batch: 4,
      exclude: [a],
    });
    expect(p.skipped).toEqual([{ id: a, reason: "excluded" }]);
    expect(p.push.map((x) => x.id)).toEqual([b, c]);
    expect(p.pull.map((x) => x.id)).toEqual([d, f]);
    expect(p.more).toBe(true);
    const exact = plan({ local: [e(a, 1, h(1)), e(b, 1, h(2))], remote: [], agreed: [], batch: 2 });
    expect(exact.more).toBe(false);
  });
});

describe("what travels and its hash (T-162c2b1)", () => {
  it("leaves out the install's own keys and hashes the same content alike, whatever the key order", () => {
    const record = {
      id: newRecordId(),
      organizationId: newRecordId(),
      siteId: newRecordId(),
      kind: "object",
      title: "Invented lantern",
      templateKey: "t-any",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
      fields: { b: 1, a: [{ y: 2, x: 1 }] },
    };
    const content = syncContent(record);
    expect(Object.keys(content).sort()).toEqual(["fields", "id", "kind", "templateKey", "title"]);
    const reordered = {
      fields: { a: [{ x: 1, y: 2 }], b: 1 },
      title: "Invented lantern",
      templateKey: "t-any",
      kind: "object",
      id: record.id,
    };
    expect(syncHash(content)).toBe(syncHash(reordered));
    expect(syncHash(content)).toMatch(/^[0-9a-f]{64}$/);
    expect(syncHash({ ...reordered, title: "Another" })).not.toBe(syncHash(content));
    // Another install's organization, site and times don't change it.
    expect(syncHash(syncContent({ ...record, siteId: newRecordId(), updatedAt: "x" }))).toBe(
      syncHash(content),
    );
    expect(canonicalJson({ b: [1, { d: null, c: "é" }], a: undefined })).toBe(
      '{"b":[1,{"c":"é","d":null}]}',
    );
    expect(TOMBSTONE_HASH).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("a digital asset's files in what travels (T-162c4a, D-490)", () => {
  const a = "a".repeat(64);
  const b = "b".repeat(64);
  const record = { id: newRecordId(), kind: "digital_asset", title: "Invented scan" };

  it("lists files sorted by content hash, and only when there are any", () => {
    expect(SYNC_FORMAT).toBe("oculus-sync-2");
    expect(Object.keys(syncContent(record, []))).not.toContain("files");
    const one = syncContent(record, [
      { sha256: b, size: 2, name: "b.png" },
      { sha256: a, size: 1, name: "a.png" },
    ]);
    expect(one.files).toEqual([
      { sha256: a, size: 1, name: "a.png" },
      { sha256: b, size: 2, name: "b.png" },
    ]);
    // The same files in another order hash alike; a rename doesn't.
    const two = syncContent(record, [
      { sha256: a, size: 1, name: "a.png" },
      { sha256: b, size: 2, name: "b.png" },
    ]);
    expect(syncHash(two)).toBe(syncHash(one));
    expect(
      syncHash(
        syncContent(record, [
          { sha256: a, size: 1, name: "renamed.png" },
          { sha256: b, size: 2, name: "b.png" },
        ]),
      ),
    ).not.toBe(syncHash(one));
    // A record's own `files` key never travels in place of the list.
    expect(syncContent({ ...record, files: "x" }).files).toBeUndefined();
  });

  it("reads a copy's files only as plain, bounded data", () => {
    expect(readSyncFiles(undefined)).toEqual([]);
    expect(readSyncFiles([{ sha256: a, size: 3, name: "a.tif" }])).toEqual([
      { sha256: a, size: 3, name: "a.tif" },
    ]);
    for (const bad of [
      "x",
      [{ sha256: a, size: 3 }],
      [{ sha256: a, size: 3, name: "a", extra: 1 }],
      [{ sha256: "A".repeat(64), size: 3, name: "a" }],
      [{ sha256: a, size: 0, name: "a" }],
      [{ sha256: a, size: 1.5, name: "a" }],
      [{ sha256: a, size: 1, name: "" }],
      [{ sha256: a, size: 1, name: "a\u0000b" }],
      [{ sha256: a, size: 1, name: "x".repeat(256) }],
      [
        { sha256: a, size: 1, name: "a" },
        { sha256: a, size: 1, name: "b" },
      ],
      Array.from({ length: 1001 }, (_, i) => ({
        sha256: i.toString(16).padStart(64, "0"),
        size: 1,
        name: "n",
      })),
    ]) {
      expect(readSyncFiles(bad)).toBeUndefined();
    }
  });
});
