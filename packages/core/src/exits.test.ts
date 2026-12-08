// Object exit in core (T-168b1, D-354): the shape, what each status and
// reason needs, the records it names and the overdue mark. Every value is
// invented.
import { describe, expect, it } from "vitest";
import {
  exitNumberKey,
  exitMove,
  exitMoveReason,
  exitOverdue,
  exitRecords,
  isTemporaryExit,
  newExitId,
  validateExit,
  type ObjectExit,
} from "./exits.js";
import { newIntakeId } from "./intakes.js";
import { newOrganizationId, newSiteId } from "./organizations.js";
import { newRecordId } from "./record-id.js";
import { newLocationId, newMoveId } from "./storage.js";

const agent = newRecordId();
const boss = newRecordId();
const object = newRecordId();
const base = {
  id: newExitId(),
  organizationId: newOrganizationId(),
  siteId: newSiteId(),
  number: "X-1",
  status: "planned",
  plannedOn: "2026-12-10",
  reason: "return_to_owner",
  method: "in_person",
  recipient: { recordId: agent },
  intakeId: newIntakeId(),
  objects: [
    { description: "A tin lantern" },
    { description: "A ledger", recordId: object, count: 1, condition: "Spine loose" },
  ],
};
const codes = (input: unknown): string[] => {
  const r = validateExit(input);
  return r.ok ? [] : r.issues.map((i) => i.code);
};

describe("validateExit (T-168b1)", () => {
  it("takes an exit and what each status needs", () => {
    expect(codes(base)).toEqual([]);
    // Leaving for good needs the day and who authorised it.
    expect(codes({ ...base, status: "done" })).toEqual(["required", "required"]);
    expect(
      codes({
        ...base,
        status: "done",
        exitedOn: "2026-12-11",
        authorisedBy: { recordId: boss },
        authorisedOn: "2026-12-09",
      }),
    ).toEqual([]);
    expect(codes({ ...base, exitedOn: "2026-12-11" })).toContain("not_done");
    expect(codes({ ...base, status: "cancelled" })).toContain("required");
    expect(codes({ ...base, status: "cancelled", notes: "The owner moved away." })).toEqual([]);
    expect(codes({ ...base, authorisedOn: "2026-12-09" })).toContain("required");
  });

  it("only a temporary exit has a return day and comes back", () => {
    const away = {
      ...base,
      reason: "conservation",
      intakeId: undefined,
      returnBy: "2027-02-01",
    };
    delete (away as { intakeId?: unknown }).intakeId;
    expect(codes(away)).toEqual([]);
    expect(codes({ ...away, status: "done", exitedOn: "2026-12-11" })).toEqual([]);
    expect(
      codes({ ...away, status: "returned", exitedOn: "2026-12-11", returnedOn: "2027-01-20" }),
    ).toEqual([]);
    expect(codes({ ...away, status: "returned", exitedOn: "2026-12-11" })).toContain("required");
    expect(
      codes({ ...away, status: "returned", exitedOn: "2026-12-11", returnedOn: "2026-12-01" }),
    ).toContain("before_exit");
    expect(codes({ ...away, returnedOn: "2027-01-20" })).toContain("not_returned");
    expect(codes({ ...away, returnBy: "2026-12-01" })).toContain("before_exit");
    expect(codes({ ...base, returnBy: "2027-02-01" })).toContain("not_temporary");
    expect(
      codes({
        ...base,
        status: "returned",
        exitedOn: "2026-12-11",
        returnedOn: "2026-12-20",
        authorisedBy: { name: "Invented Director" },
      }),
    ).toContain("not_temporary");
    expect(isTemporaryExit("photography")).toBe(true);
    expect(isTemporaryExit("sale")).toBe(false);
  });

  it("a disposal needs no recipient; anything else does", () => {
    const noRecipient = Object.fromEntries(Object.entries(base).filter(([k]) => k !== "recipient"));
    expect(codes(noRecipient)).toContain("required");
    expect(codes({ ...noRecipient, reason: "disposal" })).toEqual([]);
  });

  it("refuses what isn't an exit", () => {
    expect(codes({ ...base, objects: [] })).toContain("required");
    expect(codes({ ...base, objects: [{ description: "x\ny" }] })).toContain("line_break");
    expect(
      codes({
        ...base,
        objects: [
          { description: "x", recordId: object },
          { description: "y", recordId: object },
        ],
      }),
    ).toContain("duplicate");
    expect(codes({ ...base, reason: "loan_out" })).toContain("invalid_reason");
    expect(codes({ ...base, method: "teleport" })).toContain("invalid_method");
    expect(codes({ ...base, status: "gone" })).toContain("invalid_status");
    expect(codes({ ...base, intakeId: "E-1" })).toContain("invalid_id");
    expect(codes({ ...base, recipient: {} })).toContain("required");
    expect(codes({ ...base, recipient: { recordId: "nope" } })).toContain("invalid_id");
    expect(codes({ ...base, plannedOn: "10/12/2026" })).toContain("invalid_date");
    expect(codes({ ...base, extra: 1 })).toContain("unknown_property");
    expect(codes({ ...base, number: " X-1" })).toContain("untrimmed");
    expect(codes({ ...base, siteId: "main" })).toContain("invalid_site");
    expect(codes("an exit")).not.toEqual([]);
    expect(codes(null)).not.toEqual([]);
    expect(
      codes({ ...base, objects: Array.from({ length: 501 }, () => ({ description: "x" })) }),
    ).toContain("too_many");
  });

  it("names its records, folds its number and marks a late return", () => {
    const valid = validateExit({ ...base, authorisedBy: { recordId: boss } });
    if (!valid.ok) throw new Error("expected a valid exit");
    expect(exitRecords(valid.value)).toEqual({ agents: [agent, boss], objects: [object] });
    expect(exitNumberKey("X-1")).toBe(exitNumberKey("x-1"));
    const away = {
      ...base,
      reason: "photography",
      status: "done",
      exitedOn: "2026-12-11",
      returnBy: "2026-12-20",
    } as unknown as ObjectExit;
    expect(exitOverdue(away, "2026-12-21")).toBe(true);
    expect(exitOverdue(away, "2026-12-20")).toBe(false);
    expect(exitOverdue({ ...away, status: "returned" }, "2027-01-01")).toBe(false);
  });
});

describe("an exit's moves (T-168b2)", () => {
  const done = {
    ...base,
    status: "done",
    exitedOn: "2026-12-11",
    authorisedBy: { recordId: boss },
  } as const;
  const valid = (input: unknown): ObjectExit => {
    const r = validateExit(input);
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    return r.value;
  };

  it("links one move per catalogued object, only once it left", () => {
    const moveId = newMoveId();
    expect(codes({ ...done, moves: [{ recordId: object, moveId }] })).toEqual([]);
    expect(codes({ ...done, moves: [] })).toEqual([]);
    // Planned or cancelled with a move: refused.
    expect(codes({ ...base, moves: [{ recordId: object, moveId }] })).toContain("moved");
    expect(
      codes({ ...base, status: "cancelled", notes: "No.", moves: [{ recordId: object, moveId }] }),
    ).toContain("moved");
    // Only the exit's own objects, once each, with move IDs.
    expect(codes({ ...done, moves: [{ recordId: newRecordId(), moveId }] })).toContain(
      "not_an_object",
    );
    expect(
      codes({
        ...done,
        moves: [
          { recordId: object, moveId },
          { recordId: object, moveId: newMoveId() },
        ],
      }),
    ).toContain("duplicate");
    expect(codes({ ...done, moves: [{ recordId: object, moveId: "nope" }] })).toContain(
      "invalid_id",
    );
    expect(codes({ ...done, moves: [{ recordId: object, moveId, extra: 1 }] })).toContain(
      "unknown_property",
    );
    expect(codes({ ...done, moves: "all" })).toContain("invalid_moves");
    // Dropping the moved object from the exit is refused.
    expect(
      codes({
        ...done,
        objects: [{ description: "A tin lantern" }],
        moves: [{ recordId: object, moveId }],
      }),
    ).toContain("not_an_object");
  });

  it("plans a departure for good and a temporary move due back", () => {
    const location = newLocationId();
    const gone = exitMove(valid(done), object, location);
    expect(gone.ok && gone.value).toMatchObject({
      recordId: object,
      locationId: location,
      movedOn: "2026-12-11",
      reason: "departure",
      note: "Left on an object exit",
    });
    expect(gone.ok && "expectedReturnOn" in gone.value).toBe(false);
    const unauthorised = Object.fromEntries(
      Object.entries(done).filter(([k]) => k !== "authorisedBy"),
    );
    const away = valid({ ...unauthorised, reason: "conservation", returnBy: "2027-02-01" });
    const planned = exitMove(away, object, location, { movedOn: "2026-12-12", note: "Crated" });
    expect(planned.ok && planned.value).toMatchObject({
      reason: "conservation",
      expectedReturnOn: "2027-02-01",
      movedOn: "2026-12-12",
      note: "Crated",
    });
    expect(exitMoveReason("sale")).toBe("departure");
    expect(exitMoveReason("photography")).toBe("photography");
  });

  it("refuses a move for an exit not done, another record, a second move or an early day", () => {
    const location = newLocationId();
    const code = (r: { ok: boolean; issues?: readonly { code: string }[] }): string | undefined =>
      r.ok ? undefined : r.issues?.[0]?.code;
    expect(code(exitMove(valid(base), object, location))).toBe("not_done");
    expect(code(exitMove(valid(done), newRecordId(), location))).toBe("not_an_object");
    expect(code(exitMove(valid(done), "x", location))).toBe("not_an_object");
    const moved = valid({ ...done, moves: [{ recordId: object, moveId: newMoveId() }] });
    expect(code(exitMove(moved, object, location))).toBe("already_moved");
    expect(code(exitMove(valid(done), object, location, { movedOn: "2026-12-01" }))).toBe(
      "before_exit",
    );
    expect(code(exitMove(valid(done), object, location, { movedOn: "soon" }))).toBe("invalid_day");
    // Past a temporary exit's return day: the exit's day changes first.
    const away = valid({
      ...Object.fromEntries(Object.entries(done).filter(([k]) => k !== "authorisedBy")),
      reason: "research",
      returnBy: "2026-12-20",
    });
    expect(code(exitMove(away, object, location, { movedOn: "2026-12-21" }))).toBe(
      "after_return_day",
    );
  });
});
