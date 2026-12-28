// Links someone isn't shown, kept when they save (keepHiddenLinks): a hidden
// object's link goes back to its own row, and never to another that reads
// the same (S-1572). Everything is invented.
import { describe, expect, it } from "vitest";
import { newRecordId } from "@oculus/core";
import { keepHiddenLinks } from "./hidden-links.js";

const hidden = newRecordId();
const sees = (id: string) => Promise.resolve(id !== hidden);
const save = (before: readonly Record<string, unknown>[], objects: readonly unknown[]) =>
  keepHiddenLinks(sees, "intake", [], { objects: before }, { objects });
const vase = { description: "Invented vase" };
const ledger = { description: "Invented ledger" };

describe("a hidden object's link", () => {
  it("goes back to its row, where it was or the only one like it", async () => {
    const before = [vase, { ...vase, recordId: hidden }, ledger];
    expect(await save(before, [vase, vase, ledger])).toEqual({
      ok: true,
      value: { objects: [vase, { ...vase, recordId: hidden }, ledger] },
    });
    expect(await save([ledger, { ...vase, recordId: hidden }], [vase])).toEqual({
      ok: true,
      value: { objects: [{ ...vase, recordId: hidden }] },
    });
    // A row added after them moves none of them.
    expect(await save(before, [vase, vase, ledger, vase])).toMatchObject({
      ok: true,
      value: { objects: [vase, { recordId: hidden }, ledger, vase] },
    });
  });

  it("never goes to another row that moved up into its place (S-1572)", async () => {
    const first = { ...vase, note: "chipped" };
    const last = { ...vase, note: "whole" };
    // The first of three alike is taken off: the last now stands where the hidden one did.
    expect(await save([first, { ...vase, recordId: hidden }, last], [vase, last])).toMatchObject({
      ok: false,
      issues: [{ path: ["intake", "objects"], code: "not_permitted" }],
    });
  });

  it("is refused when its row is left out, or named by someone who can't see it", async () => {
    expect(await save([{ ...vase, recordId: hidden }], [ledger])).toMatchObject({
      issues: [{ code: "not_permitted" }],
    });
    expect(await save([], [{ ...vase, recordId: hidden }])).toMatchObject({
      issues: [{ code: "unknown_record", path: ["intake", "objects", 0, "recordId"] }],
    });
  });
});
