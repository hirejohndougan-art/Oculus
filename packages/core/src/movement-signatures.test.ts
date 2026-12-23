// Terms and signatures at entry and exit (S-631, D-712): terms are text, a
// signature is drawn or typed with a name, and what was signed changes only
// with what a receipt shows. An exit leaves only once authorised. Invented.
import { describe, expect, it } from "vitest";
import { exitLeaveIssues } from "./exits.js";
import {
  ENTRY_TERMS_STARTER,
  checkEntryTerms,
  checkMovementSignature,
  maySignStatus,
  signedDigest,
  signedFacts,
} from "./movement-signatures.js";

const drawn = {
  kind: "drawn",
  width: 1000,
  height: 300,
  strokes: [[10, 10, 200, 120, 300, 40]],
};
const intake = {
  number: "E-1",
  enteredOn: "2026-12-01",
  status: "open",
  reason: "deposit",
  owner: { name: "Invented Owner" },
  objects: [{ description: "A tin lantern" }],
  returnBy: "2027-01-31",
};

describe("entry terms", () => {
  it("are text a site writes, and the starter is one", () => {
    expect(checkEntryTerms(ENTRY_TERMS_STARTER)).toEqual({ ok: true, value: ENTRY_TERMS_STARTER });
    expect(checkEntryTerms("  ")).toMatchObject({ ok: false, issues: [{ code: "required" }] });
    expect(checkEntryTerms("x".repeat(10_001))).toMatchObject({
      ok: false,
      issues: [{ code: "too_long" }],
    });
    expect(checkEntryTerms("a\u0000b").ok).toBe(false);
  });
});

describe("a signature", () => {
  const codes = (input: Record<string, unknown>) => {
    const r = checkMovementSignature(input);
    return r.ok ? [] : r.issues.map((i) => i.code);
  };
  it("is drawn or typed, with a name", () => {
    expect(codes({ signerName: "Ada", signature: drawn })).toEqual([]);
    expect(codes({ signerName: "Ada", signature: { kind: "typed", name: "Ada" } })).toEqual([]);
    expect(codes({ signerName: " ", signature: drawn })).toEqual(["required"]);
    expect(codes({ signerName: "Ada" })).toEqual(["invalid_signature"]);
    expect(codes({ signerName: "Ada", signature: { ...drawn, strokes: [[5, 5]] } })).toEqual([
      "empty_signature",
    ]);
    expect(codes({ signerName: "Ada", signature: { ...drawn, svg: "<svg>" } })).toEqual([
      "invalid_signature",
    ]);
    expect(
      codes({ signerName: "Ada", signature: { ...drawn, strokes: [[0, 0, 9999, 0]] } }),
    ).toEqual(["invalid_signature"]);
  });
});

describe("what was signed", () => {
  const digest = (extra: Record<string, unknown> = {}, terms = "T") =>
    signedDigest(
      signedFacts({ kind: "intake", movement: { ...intake, ...extra } as never }),
      terms,
    );
  it("changes with the receipt's lines and the terms, not with a status, a note or a link", () => {
    const signed = digest();
    expect(signed).toMatch(/^[0-9a-f]{64}$/);
    expect(digest({ status: "returned", returnedOn: "2027-01-02", notes: "Back." })).toBe(signed);
    expect(digest({ receiptAcceptedOn: "2026-12-01" })).toBe(signed);
    expect(digest({ returnBy: "2027-02-28" })).not.toBe(signed);
    expect(digest({ objects: [{ description: "A lantern" }] })).not.toBe(signed);
    expect(digest({}, "Other terms")).not.toBe(signed);
    const exit = { number: "X-1", reason: "return_to_owner", objects: intake.objects };
    expect(signedFacts({ kind: "exit", movement: exit as never })).toMatchObject({
      kind: "exit",
      recipient: "",
      returnBy: null,
    });
  });

  it("can be signed for while an intake is open, or an exit is planned or has just left", () => {
    expect(["open", "returned"].map((s) => maySignStatus("intake", s))).toEqual([true, false]);
    expect(
      ["planned", "done", "returned", "cancelled"].map((s) => maySignStatus("exit", s)),
    ).toEqual([true, true, false, false]);
  });
});

describe("exitLeaveIssues", () => {
  const exit = (extra: Record<string, unknown>) =>
    ({ status: "done", reason: "conservation", exitedOn: "2026-12-10", ...extra }) as never;
  const codes = (next: Record<string, unknown>, before?: Record<string, unknown>) =>
    exitLeaveIssues(exit(next), before === undefined ? undefined : exit(before)).map((i) => i.code);
  it("wants an exit for a while authorised before it first leaves", () => {
    expect(codes({})).toEqual(["authorisation_required"]);
    expect(codes({}, { status: "planned" })).toEqual(["authorisation_required"]);
    expect(codes({ status: "planned" })).toEqual([]);
    const authorisedBy = { name: "Invented Curator" };
    expect(codes({ authorisedBy, authorisedOn: "2026-12-10" })).toEqual([]);
    expect(codes({ authorisedBy, authorisedOn: "2026-12-11" })).toEqual(["after_exit"]);
    // One that left before this rule can still be corrected and brought back.
    expect(codes({ status: "returned" }, {})).toEqual([]);
  });
});
