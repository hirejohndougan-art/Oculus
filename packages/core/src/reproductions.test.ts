// Reproductions' rules (S-630, D-711): a request moves from asked to approved
// or refused, then delivered, each with its day in order; its copies have
// references of their own; a copy's own maker, day and rights. Invented.
import { describe, expect, it } from "vitest";
import {
  NO_REPRODUCTION,
  checkReproduction,
  checkReproductionRequest,
  requestOpen,
} from "./reproductions.js";

const TODAY = "2026-12-23";
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const request = (extra: Record<string, unknown> = {}) => ({
  requester: "Invented Author",
  purpose: "publication",
  askedOn: "2026-12-01",
  items: [{ recordId: A }],
  ...extra,
});
const codes = (extra: Record<string, unknown>) => {
  const r = checkReproductionRequest(request(extra), TODAY);
  return r.ok ? [] : r.issues.map((i) => `${i.path.join(".")}:${i.code}`);
};

describe("checkReproductionRequest", () => {
  it("starts as asked, with nothing decided", () => {
    expect(checkReproductionRequest(request(), TODAY)).toMatchObject({
      ok: true,
      value: {
        status: "asked",
        decidedOn: null,
        fee: null,
        copies: [],
        items: [{ recordId: A, what: "" }],
      },
    });
    expect(codes({ requester: " ", items: [], purpose: "fun", askedOn: undefined })).toEqual([
      "purpose:invalid_choice",
      "requester:required",
      "items:required",
      "askedOn:required",
    ]);
  });

  it("wants each step's day, in order and not in the future", () => {
    expect(codes({ status: "approved" })).toEqual(["decidedOn:required"]);
    expect(codes({ status: "refused", decidedOn: "2026-12-02" })).toEqual(["decision:required"]);
    expect(codes({ status: "approved", decidedOn: "2026-11-30" })).toEqual([
      "decidedOn:before_asked",
    ]);
    expect(codes({ decidedOn: "2026-12-02" })).toEqual(["decidedOn:not_decided"]);
    expect(codes({ status: "delivered", decidedOn: "2026-12-02" })).toEqual([
      "deliveredOn:required",
    ]);
    expect(
      codes({ status: "approved", decidedOn: "2026-12-02", deliveredOn: "2026-12-03" }),
    ).toEqual(["deliveredOn:not_delivered"]);
    expect(
      codes({ status: "delivered", decidedOn: "2026-12-05", deliveredOn: "2026-12-04" }),
    ).toEqual(["deliveredOn:before_decided"]);
    expect(codes({ askedOn: "2026-12-24" })).toEqual(["askedOn:in_future"]);
    expect(codes({ neededBy: "2027-05-01" })).toEqual([]);
    expect(
      codes({ status: "delivered", decidedOn: "2026-12-02", deliveredOn: "2026-12-04" }),
    ).toEqual([]);
  });

  it("checks its fee, its records and its copies", () => {
    expect(codes({ feePaidOn: "2026-12-02" })).toEqual(["feePaidOn:no_fee"]);
    expect(codes({ fee: { amount: "x", currency: "USD" } })).toEqual(["fee:invalid_amount"]);
    expect(codes({ items: [{ recordId: A }, { recordId: A }] })).toEqual(["items:duplicate"]);
    expect(codes({ items: [{ recordId: "x" }] })).toEqual(["items.0.recordId:invalid_id"]);
    expect(codes({ items: [{ recordId: A, dpi: 300 }] })).toEqual(["items.0:invalid_row"]);
    expect(codes({ copies: [{}] })).toEqual(["copies.0.reference:required"]);
    expect(codes({ copies: [{ assetId: B }, { reference: "R-1" }] })).toEqual([]);
    expect(codes({ copies: [{ reference: "R-1" }, { reference: "R-1" }] })).toEqual([
      "copies:duplicate",
    ]);
    expect(codes({ rightsId: "x", requesterId: 4 })).toEqual([
      "requesterId:invalid_id",
      "rightsId:invalid_id",
    ]);
  });
});

describe("requestOpen", () => {
  it("is so until it is answered, delivered and paid for", () => {
    const open = (status: string, fee = false, paid: string | null = null) =>
      requestOpen({
        status,
        fee: fee ? { amount: "5", currency: "USD" } : null,
        feePaidOn: paid,
      } as never);
    expect(["asked", "approved", "refused", "delivered", "cancelled"].map((s) => open(s))).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
    expect(open("delivered", true)).toBe(true);
    expect(open("delivered", true, "2026-12-01")).toBe(false);
  });
});

describe("checkReproduction", () => {
  it("keeps who made a copy, when and how, and its own reference and rights", () => {
    expect(checkReproduction({}, TODAY)).toEqual({ ok: true, value: NO_REPRODUCTION });
    const r = checkReproduction(
      { maker: " Ada ", capturedOn: "2020-05-01", method: "scan", reference: "R-9" },
      TODAY,
    );
    expect(r).toMatchObject({ ok: true, value: { maker: "Ada", method: "scan" } });
    const bad = checkReproduction(
      { capturedOn: "2026-12-24", method: "magic", makerId: "x" },
      TODAY,
    );
    expect(bad.ok ? [] : bad.issues.map((i) => i.code)).toEqual([
      "invalid_id",
      "in_future",
      "invalid_choice",
    ]);
  });
});
