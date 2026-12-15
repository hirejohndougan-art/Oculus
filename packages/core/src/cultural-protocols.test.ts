// Visitor groups and cultural protocols (T-172, D-502): the checks on what
// is saved, the time of year, and who may see a record under a protocol.
import { describe, expect, it } from "vitest";
import {
  MAX_PROTOCOL_GROUPS,
  inSeason,
  isMonthDay,
  protocolAllows,
  validateCulturalProtocol,
  validateVisitorGroup,
} from "./cultural-protocols.js";
import { newRecordId } from "./record-id.js";

const codes = (r: { ok: boolean; issues?: readonly { code: string }[] }) =>
  r.ok ? [] : (r.issues ?? []).map((i) => i.code);

describe("visitor groups", () => {
  it("takes a name, a kind and an optional description", () => {
    const r = validateVisitorGroup({ name: "  Invented Family  ", kind: "family" });
    expect(r).toEqual({
      ok: true,
      value: { name: "Invented Family", kind: "family", description: "" },
    });
  });

  it("refuses a missing or multi-line name, an unknown kind and extra keys", () => {
    expect(codes(validateVisitorGroup({ name: "", kind: "family" }))).toEqual(["invalid_name"]);
    expect(codes(validateVisitorGroup({ name: "a\nb", kind: "family" }))).toEqual(["invalid_name"]);
    expect(codes(validateVisitorGroup({ name: "x".repeat(201), kind: "family" }))).toEqual([
      "invalid_name",
    ]);
    expect(codes(validateVisitorGroup({ name: "A", kind: "staff" }))).toEqual(["invalid_kind"]);
    expect(codes(validateVisitorGroup({ name: "A", kind: "family", role: "admin" }))).toEqual([
      "unknown_field",
    ]);
    expect(codes(validateVisitorGroup(null))).toEqual(["invalid_group"]);
    expect(codes(validateVisitorGroup([]))).toEqual(["invalid_group"]);
  });
});

describe("cultural protocols", () => {
  const g1 = newRecordId();
  const g2 = newRecordId();

  it("takes an open protocol with no groups", () => {
    const r = validateCulturalProtocol({ name: "Open to all", access: "open" });
    expect(r).toEqual({
      ok: true,
      value: { name: "Open to all", description: "", access: "open", groupIds: [], season: null },
    });
  });

  it("needs 1 to 50 groups for strict, and none otherwise", () => {
    expect(codes(validateCulturalProtocol({ name: "S", access: "strict" }))).toEqual([
      "strict_needs_groups",
    ]);
    const many = Array.from({ length: MAX_PROTOCOL_GROUPS + 1 }, () => newRecordId());
    expect(
      codes(validateCulturalProtocol({ name: "S", access: "strict", groupIds: many })),
    ).toEqual(["strict_needs_groups"]);
    expect(codes(validateCulturalProtocol({ name: "G", access: "group", groupIds: [g1] }))).toEqual(
      ["groups_only_strict"],
    );
    const ok = validateCulturalProtocol({ name: "S", access: "strict", groupIds: [g2, g1, g2] });
    expect(ok.ok && ok.value.groupIds).toEqual([g1, g2].sort());
  });

  it("refuses an unknown access, bad group IDs and a bad time of year", () => {
    expect(codes(validateCulturalProtocol({ name: "X", access: "secret" }))).toEqual([
      "invalid_access",
    ]);
    expect(
      codes(validateCulturalProtocol({ name: "X", access: "strict", groupIds: ["G1"] })),
    ).toEqual(["invalid_groups"]);
    for (const season of [
      { from: "02-30", to: "03-01" },
      { from: "13-01", to: "03-01" },
      { from: "1-1", to: "03-01" },
      { from: "01-01" },
      { from: "01-01", to: "02-01", year: 2026 },
      "winter",
    ]) {
      expect(codes(validateCulturalProtocol({ name: "X", access: "open", season }))).toEqual([
        "invalid_season",
      ]);
    }
    const leap = validateCulturalProtocol({
      name: "X",
      access: "open",
      season: { from: "11-01", to: "02-29" },
    });
    expect(leap.ok && leap.value.season).toEqual({ from: "11-01", to: "02-29" });
  });

  it("reads days of the year", () => {
    expect(isMonthDay("02-29")).toBe(true);
    expect(isMonthDay("04-31")).toBe(false);
    expect(isMonthDay("00-10")).toBe(false);
    expect(isMonthDay(301)).toBe(false);
  });

  it("knows a time of year, wrapping past the new year", () => {
    const summer = { from: "06-01", to: "08-31" };
    expect(inSeason(summer, "06-01")).toBe(true);
    expect(inSeason(summer, "08-31")).toBe(true);
    expect(inSeason(summer, "09-01")).toBe(false);
    const winter = { from: "11-01", to: "02-28" };
    expect(inSeason(winter, "12-25")).toBe(true);
    expect(inSeason(winter, "01-15")).toBe(true);
    expect(inSeason(winter, "03-01")).toBe(false);
    expect(inSeason(winter, "10-31")).toBe(false);
    expect(inSeason(null, "07-04")).toBe(true);
  });

  it("lets only those the protocol names see a record", () => {
    const none = null;
    const inG1 = { groupIds: new Set([g1]) };
    const inNoGroup = { groupIds: new Set<string>() };
    const open = { access: "open" as const, groupIds: [], season: null };
    const group = { access: "group" as const, groupIds: [], season: null };
    const strict = { access: "strict" as const, groupIds: [g2], season: null };
    expect(protocolAllows(open, none, "07-04")).toBe(true);
    expect(protocolAllows(group, none, "07-04")).toBe(false);
    expect(protocolAllows(group, inNoGroup, "07-04")).toBe(false);
    expect(protocolAllows(group, inG1, "07-04")).toBe(true);
    expect(protocolAllows(strict, inG1, "07-04")).toBe(false);
    expect(protocolAllows(strict, { groupIds: new Set([g1, g2]) }, "07-04")).toBe(true);
    const winterOnly = { ...open, season: { from: "11-01", to: "02-28" } };
    expect(protocolAllows(winterOnly, none, "07-04")).toBe(false);
    expect(protocolAllows(winterOnly, none, "12-01")).toBe(true);
    expect(
      protocolAllows(
        { ...strict, season: winterOnly.season },
        { groupIds: new Set([g2]) },
        "07-04",
      ),
    ).toBe(false);
  });
});
