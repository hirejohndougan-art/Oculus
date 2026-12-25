// Records copied from Omeka S by hand before the import (S-1005): the line in
// their notes, a person's answers, and the likely matches. Everything is invented.
import { describe, expect, it } from "vitest";
import {
  omekaCopiesOf,
  omekaCopyMentions,
  readOmekaCopyAnswers,
  withOmekaCopyAnswers,
  type OmekaCopyRecord,
} from "./omeka-copies.js";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const SCAN = "33333333-3333-4333-8333-333333333333";

describe("omekaCopyMentions", () => {
  it.each([
    ["Copied from Omeka S item #979", "item", 979],
    ["copied from Omeka item 979 on 2026-12-04.", "item", 979],
    ["Brought over from Omeka S (item 979).", "item", 979],
    ["Taken from the old Omeka-S, item number: 979", "item", 979],
    ["Copied from Omeka S item set #12", "item_set", 12],
    ["Copied from Omeka S media #3866", "media", 3866],
  ])("reads %j", (text, kind, omekaId) => {
    expect(omekaCopyMentions([`Donor: invented.\n${text}\nRights: Free Use`])).toEqual([
      { kind, omekaId },
    ]);
  });

  it.each([
    "See Omeka item #979 for the same street.",
    "Copied from Omeka S",
    "Copied from Omeka S item #0",
    "Copied from Omeka S item #12345678901",
    "From the Omeka County fair, item 4",
    "",
  ])("reads nothing in %j", (text) => {
    expect(omekaCopyMentions([text])).toEqual([]);
  });

  it("names each once, and reads a hostile note quickly", () => {
    expect(
      omekaCopyMentions(["from Omeka item 5; from Omeka item #5", "from Omeka item 6"]),
    ).toEqual([
      { kind: "item", omekaId: 5 },
      { kind: "item", omekaId: 6 },
    ]);
    const start = performance.now();
    omekaCopyMentions([`from ${" ".repeat(100_000)}omeka${" (".repeat(100_000)}item`]);
    omekaCopyMentions(["from omeka ".repeat(50_000)]);
    expect(performance.now() - start).toBeLessThan(2_000);
  });
});

describe("a person's answers", () => {
  it("are read only when each is whole", () => {
    const good = { omekaId: 5, recordId: A, same: true };
    expect(readOmekaCopyAnswers([good])).toEqual([good]);
    for (const bad of [
      null,
      {},
      [null],
      [{ ...good, omekaId: 0 }],
      [{ ...good, omekaId: "5" }],
      [{ ...good, recordId: "x" }],
      [{ ...good, same: null }],
    ]) {
      expect(readOmekaCopyAnswers(bad)).toBeUndefined();
    }
  });

  it("replace the earlier one, and one item is never two records, nor one record two items", () => {
    const kept = [{ omekaId: 5, recordId: A, same: true }];
    expect(withOmekaCopyAnswers(kept, [{ omekaId: 5, recordId: B, same: true }])).toEqual({
      ok: false,
      code: "twice",
    });
    expect(withOmekaCopyAnswers(kept, [{ omekaId: 6, recordId: A, same: true }])).toEqual({
      ok: false,
      code: "twice",
    });
    const moved = withOmekaCopyAnswers(kept, [
      { omekaId: 5, recordId: A, same: false },
      { omekaId: 5, recordId: B, same: true },
    ]);
    expect(moved.ok && moved.answers).toHaveLength(2);
  });
});

describe("omekaCopiesOf", () => {
  const record = (recordId: string, more: Partial<OmekaCopyRecord> = {}): OmekaCopyRecord => ({
    recordId,
    title: "An invented record",
    kind: "object",
    siteId: null,
    mentions: [{ kind: "item", omekaId: 5 }],
    files: [],
    ...more,
  });
  const planned = [
    {
      omekaId: 5,
      kind: "item" as const,
      title: "Invented item",
      media: [
        { omekaId: 50, sha256: "aa" },
        { omekaId: 51, sha256: "bb" },
        { omekaId: 52, sha256: "cc" },
      ],
    },
    { omekaId: 7, kind: "item_set" as const, title: "Invented set", media: [] },
  ];

  it("matches nothing by itself", () => {
    const { likely, known } = omekaCopiesOf(planned, [record(A), record(B)], new Set(), []);
    expect(likely.map((c) => [c.recordId, c.same])).toEqual([
      [A, null],
      [B, null],
    ]);
    expect(known.size).toBe(0);
  });

  it("knows a confirmed record and the files it has, by their content or their note", () => {
    const files = [
      { assetId: SCAN, fileId: "f1", sha256: "aa", mediaIds: [] },
      { assetId: B, fileId: "f2", sha256: "resaved", mediaIds: [51] },
    ];
    const { likely, known } = omekaCopiesOf(
      planned,
      // Its notes say nothing any more: the answer stands.
      [record(A, { files, mentions: [] }), record(B)],
      new Set(),
      [{ omekaId: 5, recordId: A, same: true }],
    );
    expect(likely.find((c) => c.recordId === A)).toMatchObject({
      same: true,
      filesHere: 2,
      filesNew: 1,
    });
    expect(likely.find((c) => c.recordId === B)?.same).toBe(false);
    expect(Object.fromEntries(known)).toEqual({
      5: { recordId: A },
      50: { recordId: SCAN, fileId: "f1" },
      51: { recordId: B, fileId: "f2" },
    });
  });

  it("asks nothing of an item the import made, a kind that can't be it, or a record that is gone", () => {
    const set = record(A, { mentions: [{ kind: "item_set", omekaId: 7 }] });
    expect(omekaCopiesOf(planned, [record(A)], new Set([5]), []).likely).toEqual([]);
    expect(omekaCopiesOf(planned, [set], new Set(), []).likely).toEqual([]);
    expect(
      omekaCopiesOf(planned, [{ ...set, kind: "archival_unit" }], new Set(), []).likely,
    ).toMatchObject([{ omekaId: 7, kind: "item_set" }]);
    const gone = omekaCopiesOf(planned, [], new Set(), [{ omekaId: 5, recordId: A, same: true }]);
    expect(gone).toMatchObject({ likely: [] });
    expect(gone.known.size).toBe(0);
  });
});
