// Physical exhibitions (T-154a, D-316): one exhibition checked whole, and
// the objects shown in two exhibitions on overlapping days.
import { describe, expect, it } from "vitest";
import { newOrganizationId } from "./organizations.js";
import { newRecordId } from "./record-id.js";
import {
  exhibitionNumberKey,
  exhibitionOverlaps,
  newExhibitionId,
  validateExhibition,
  type Exhibition,
} from "./exhibitions.js";

const ORG = newOrganizationId();
const LANTERN = newRecordId();
const LEDGER = newRecordId();

function exhibition(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: newExhibitionId(),
    organizationId: ORG,
    number: "EX-2026-01",
    title: "Invented railroad days",
    type: "temporary",
    status: "planned",
    curatorIds: [],
    objects: [{ recordId: LANTERN, section: "Depot", case: "Case 3", position: "Top shelf" }],
    ...extra,
  };
}

function ok(input: unknown): Exhibition {
  const r = validateExhibition(input);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

const codes = (input: unknown) => {
  const r = validateExhibition(input);
  return r.ok ? [] : r.issues.map((i) => `${i.path.join(".")}:${i.code}`);
};

describe("validateExhibition", () => {
  it("accepts a whole exhibition", () => {
    const e = ok(
      exhibition({
        venue: "Invented depot museum",
        gallery: "East gallery",
        opensOn: "2026-03-01",
        closesOn: "2026-09-30",
        status: "installed",
        curatorIds: [newRecordId()],
        onlineExhibit: "/exhibits/railroad-days",
        notes: "Invented note.",
      }),
    );
    expect(e.objects[0]?.case).toBe("Case 3");
    expect(ok(exhibition({ onlineExhibit: "https://example.org/exhibit" })).onlineExhibit).toBe(
      "https://example.org/exhibit",
    );
  });

  it("refuses what doesn't fit, naming where", () => {
    expect(codes(exhibition({ number: " " }))).toEqual(["number:required"]);
    expect(codes(exhibition({ type: "forever" }))).toEqual(["type:invalid_type"]);
    expect(codes(exhibition({ opensOn: "2026-05-01", closesOn: "2026-04-01" }))).toEqual([
      "closesOn:closes_before_opens",
    ]);
    expect(codes(exhibition({ status: "installed" }))).toEqual(["opensOn:required"]);
    expect(codes(exhibition({ status: "closed", opensOn: "2026-01-01" }))).toEqual([
      "closesOn:required",
    ]);
    expect(codes(exhibition({ onlineExhibit: "javascript:alert(1)" }))).toEqual([
      "onlineExhibit:invalid_address",
    ]);
    expect(codes(exhibition({ onlineExhibit: "//evil.example/x" }))).toEqual([
      "onlineExhibit:invalid_address",
    ]);
    for (const address of ["https:example.org", "https:/evil.example", "http:\\\\evil.example"]) {
      expect(codes(exhibition({ onlineExhibit: address })), address).toEqual([
        "onlineExhibit:invalid_address",
      ]);
    }
    expect(codes(exhibition({ title: "Two\nlines" }))).toEqual(["title:line_break"]);
    expect(codes(exhibition({ secret: 1 }))).toEqual(["secret:unknown_property"]);
    expect(
      codes(exhibition({ objects: [{ recordId: LANTERN }, { recordId: LANTERN, shelf: "x" }] })),
    ).toEqual(["objects.1.shelf:unknown_property", "objects.1.recordId:duplicate"]);
    expect(
      codes(
        exhibition({
          objects: [
            { recordId: LEDGER, onDisplayFrom: "2026-05-02", onDisplayUntil: "2026-05-01" },
          ],
        }),
      ),
    ).toEqual(["objects.0.onDisplayUntil:until_before_from"]);
    expect(codes(null)).toEqual([":not_an_object"]);
  });

  it("folds numbers for uniqueness", () => {
    expect(exhibitionNumberKey("EX-2026-01")).toBe(exhibitionNumberKey("ex-2026-01"));
  });
});

describe("exhibitionOverlaps", () => {
  it("finds an object shown elsewhere on overlapping days, and not otherwise", () => {
    const a = ok(exhibition({ opensOn: "2026-03-01", closesOn: "2026-06-30" }));
    const b = ok(
      exhibition({
        number: "EX-2026-02",
        title: "Invented second show",
        opensOn: "2026-06-01",
        closesOn: "2026-12-31",
      }),
    );
    const later = ok(
      exhibition({
        number: "EX-2027-01",
        opensOn: "2027-01-01",
        closesOn: "2027-02-01",
      }),
    );
    const cancelled = ok(exhibition({ number: "EX-X", status: "cancelled" }));
    expect(exhibitionOverlaps(a, [a, b, later, cancelled])).toEqual([
      {
        recordId: LANTERN,
        exhibitionId: b.id,
        number: "EX-2026-02",
        title: "Invented second show",
      },
    ]);
    // Rotated out before the second opens: no overlap.
    const rotated = ok(
      exhibition({
        opensOn: "2026-03-01",
        closesOn: "2026-06-30",
        objects: [{ recordId: LANTERN, onDisplayUntil: "2026-05-15" }],
      }),
    );
    expect(exhibitionOverlaps(rotated, [b])).toEqual([]);
    // An exhibition with no dates yet warns of nothing.
    const undated = ok(exhibition({ number: "EX-U" }));
    expect(exhibitionOverlaps(undated, [a, b])).toEqual([]);
    expect(exhibitionOverlaps(a, [undated])).toEqual([]);
    // Unless the object has days of its own there (S-1976).
    const itsOwn = ok(
      exhibition({
        number: "EX-O",
        objects: [{ recordId: LANTERN, onDisplayFrom: "2026-04-01", onDisplayUntil: "2026-04-30" }],
      }),
    );
    expect(exhibitionOverlaps(a, [itsOwn]).map((o) => o.number)).toEqual(["EX-O"]);
    expect(exhibitionOverlaps(itsOwn, [a])).toHaveLength(1);
    expect(exhibitionOverlaps(itsOwn, [b, undated])).toEqual([]);
  });
});
