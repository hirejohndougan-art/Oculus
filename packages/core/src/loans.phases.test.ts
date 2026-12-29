// T-076b1 (D-196): a loan whose items all stayed or all went on to a later
// loan no longer reads "returned" (nothing was handed back), and a loan's
// valuation currency must be an ISO 4217 code, not any three capitals.
// Every record, place and person is invented.
import { describe, expect, it } from "vitest";
import {
  ISO_4217_CURRENCIES,
  indexLocations,
  indexLoans,
  indexMoves,
  loanState,
  newLoanId,
  newLocationId,
  newMoveId,
  newOrganizationId,
  newRecordId,
  validateLoan,
  type LoanIn,
  type MoveLog,
  type StorageLocation,
  type StorageMove,
  type Validated,
} from "./index.js";

const ORG = newOrganizationId();
const NOW = new Date("2026-11-25T18:00:00.000Z");
const LENDER = newRecordId();
const room = { id: newLocationId(), organizationId: ORG, kind: "storage", name: "Room", level: 0 };
const lenderPlace = {
  id: newLocationId(),
  organizationId: ORG,
  kind: "external",
  name: "Bayou railroad club",
  agentId: LENDER,
};
const INDEX = ok(
  indexLocations({ organizationId: ORG, levels: ["Room"] }, [
    room,
    lenderPlace,
  ] as StorageLocation[]),
);

function ok<T>(result: Validated<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

let tick = 0;
function move(recordId: string, locationId: string, movedOn: string, reason: string): StorageMove {
  tick += 1;
  return {
    id: newMoveId(),
    organizationId: ORG,
    recordId,
    locationId,
    movedOn,
    reason,
    recordedAt: new Date(Date.parse("2026-11-20T16:00:00.000Z") + tick * 1000).toISOString(),
  } as StorageMove;
}

function log(moves: readonly StorageMove[]): MoveLog {
  return ok(indexMoves(INDEX, moves));
}

function loanIn(items: LoanIn["items"], extra: Partial<LoanIn> = {}): LoanIn {
  tick += 1;
  return {
    id: newLoanId(),
    organizationId: ORG,
    direction: "in",
    number: `LI-${String(tick)}`,
    agentId: LENDER,
    beginOn: "2026-06-01",
    endOn: "2026-10-31",
    status: "agreed",
    statusOn: "2026-05-20",
    items,
    ...extra,
  };
}

describe("a loan's phase when everything is settled (T-076b1)", () => {
  it("reads returned when an item went back, even if another stayed", () => {
    const a = newRecordId();
    const b = newRecordId();
    const arrivalA = move(a, room.id, "2026-06-03", "placement");
    const arrivalB = move(b, room.id, "2026-06-03", "placement");
    const backA = move(a, lenderPlace.id, "2026-10-20", "departure");
    const accessionId = newLoanId();
    const loan = loanIn([
      { recordId: a, arrivalMoveId: arrivalA.id, departureMoveId: backA.id },
      { recordId: b, arrivalMoveId: arrivalB.id, keptByAccessionId: accessionId },
    ]);
    const accessions = new Map([[accessionId, [b]]]);
    const book = ok(indexLoans(log([arrivalA, arrivalB, backA]), [loan], NOW, { accessions }));
    expect(ok(loanState(book, loan.id)).phase).toBe("returned");
  });

  it("reads kept when the only item stayed for good, not returned", () => {
    const chest = newRecordId();
    const arrival = move(chest, room.id, "2026-06-03", "placement");
    const accessionId = newLoanId();
    const loan = loanIn([
      { recordId: chest, arrivalMoveId: arrival.id, keptByAccessionId: accessionId },
    ]);
    const accessions = new Map([[accessionId, [chest]]]);
    const book = ok(indexLoans(log([arrival]), [loan], NOW, { accessions }));
    const state = ok(loanState(book, loan.id));
    expect(state.items[0]?.settledBy).toBe("kept");
    expect(state.phase).toBe("kept");
  });

  it("reads renewed when the only item went on to a later loan, not returned", () => {
    const clock = newRecordId();
    const arrival = move(clock, room.id, "2026-06-03", "placement");
    const first = loanIn([{ recordId: clock, arrivalMoveId: arrival.id }]);
    const renewal = loanIn([{ recordId: clock, continuesLoanId: first.id }], {
      beginOn: "2026-11-01",
      endOn: "2027-10-31",
    });
    const book = ok(indexLoans(log([arrival]), [first, renewal], NOW));
    expect(ok(loanState(book, first.id)).phase).toBe("renewed");
    expect(ok(loanState(book, renewal.id)).phase).toBe("on_loan");
  });

  it("still reads part_returned while another item is owed", () => {
    const a = newRecordId();
    const b = newRecordId();
    const arrivalA = move(a, room.id, "2026-06-03", "placement");
    const backA = move(a, lenderPlace.id, "2026-10-20", "departure");
    const loan = loanIn([
      { recordId: a, arrivalMoveId: arrivalA.id, departureMoveId: backA.id },
      { recordId: b },
    ]);
    const book = ok(indexLoans(log([arrivalA, backA]), [loan], NOW));
    expect(ok(loanState(book, loan.id)).phase).toBe("part_returned");
  });
});

describe("a valuation's currency is an ISO 4217 code (T-076b1)", () => {
  const base = (currency: string): unknown => ({
    ...loanIn([{ recordId: newRecordId() }]),
    valuation: { amount: "1500.00", currency },
  });

  it("takes the ordinary codes", () => {
    for (const code of ["USD", "EUR", "GBP", "JPY", "CAD", "MXN", "CHF"]) {
      expect(validateLoan(base(code), NOW).ok, code).toBe(true);
    }
  });

  it("refuses three capitals that are no currency, and other shapes", () => {
    for (const code of ["USX", "ABC", "ZZZ", "usd", "US", "USDD", "U$D", "XXX", ""]) {
      const result = validateLoan(base(code), NOW);
      expect(result.ok, code).toBe(false);
      if (!result.ok) {
        expect(result.issues.map((i) => i.code)).toContain("invalid_currency");
      }
    }
  });

  it("lists only well-formed, sorted-unique codes", () => {
    expect(ISO_4217_CURRENCIES.size).toBeGreaterThan(150);
    for (const code of ISO_4217_CURRENCIES) expect(code).toMatch(/^[A-Z]{3}$/);
    // The Caribbean guilder, which replaced the Antillean one in 2025 (S-1787).
    expect(ISO_4217_CURRENCIES.has("XCG") && ISO_4217_CURRENCIES.has("ANG")).toBe(true);
  });
});
