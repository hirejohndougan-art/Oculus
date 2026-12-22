// NAGPRA consultation in core (T-171d1, D-635): an answer's due day counted
// from the day sent and moved past weekends and Federal holidays (43 CFR
// 10.1(f)), and a consultation as sent checked and normalized.
import { describe, expect, it } from "vitest";
import {
  MAX_CONSULTATION_PARTIES,
  isNagpraPartyKind,
  nagpraResponseDue,
  validateNagpraConsultation,
} from "./nagpra.js";

const PARTY = "3f1e9c2a-7b4d-4e8f-9a1b-2c3d4e5f6a7b";
const OTHER = "8a7b6c5d-4e3f-4a1b-8c9d-0e1f2a3b4c5d";

describe("nagpraResponseDue", () => {
  it("counts calendar days from the day sent", () => {
    expect(nagpraResponseDue("2026-03-02", 30)).toBe("2026-04-01");
  });

  it("moves a due day on Christmas, then the weekend, to the Monday", () => {
    // 22 December 2026 is a Tuesday; the 25th a Friday.
    expect(nagpraResponseDue("2026-12-22", 3)).toBe("2026-12-28");
  });

  it("moves a due day on Juneteenth to the next business day", () => {
    expect(nagpraResponseDue("2026-06-09", 10)).toBe("2026-06-22");
  });

  it("moves a due day on a Saturday to the Monday", () => {
    expect(nagpraResponseDue("2026-01-05", 5)).toBe("2026-01-12");
  });

  it("refuses a number of days out of range", () => {
    expect(() => nagpraResponseDue("2026-01-05", 0)).toThrow(TypeError);
    expect(() => nagpraResponseDue("2026-01-05", 366)).toThrow(TypeError);
    expect(() => nagpraResponseDue("2026-01-05", 1.5)).toThrow(TypeError);
  });
});

describe("validateNagpraConsultation", () => {
  const base = {
    heldOn: "2026-12-01",
    method: "certified_mail",
    subject: "  Invitation to consult on the summary  ",
    parties: [PARTY],
  };

  it("takes the least and fills the rest", () => {
    const v = validateNagpraConsultation(base);
    expect(v).toEqual({
      ok: true,
      value: {
        heldOn: "2026-12-01",
        method: "certified_mail",
        subject: "Invitation to consult on the summary",
        parties: [PARTY],
        present: "",
        proof: "",
        receivedOn: null,
        responseDays: null,
        outcome: "pending",
        notes: "",
      },
    });
  });

  it("takes every field", () => {
    const v = validateNagpraConsultation({
      ...base,
      parties: [PARTY, OTHER],
      present: "Two tribal representatives",
      proof: "Return receipt 7019 0000",
      receivedOn: "2026-12-04",
      responseDays: 30,
      outcome: "concurrence",
      notes: "Agreed to the timeline.",
    });
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(v.value.parties).toEqual([PARTY, OTHER]);
      expect(v.value.responseDays).toBe(30);
      expect(v.value.outcome).toBe("concurrence");
    }
  });

  it("refuses what is missing or wrong, by field", () => {
    const v = validateNagpraConsultation({
      heldOn: "2026-02-30",
      method: "pigeon",
      subject: "two\nlines",
      parties: [PARTY, PARTY, "nope"],
      receivedOn: "yesterday",
      responseDays: 0,
      outcome: "maybe",
      extra: 1,
    });
    expect(v.ok).toBe(false);
    if (!v.ok) {
      const codes = v.issues.map((i) => `${i.path.join(".")}:${i.code}`).sort();
      expect(codes).toEqual(
        [
          "extra:unknown_field",
          "heldOn:invalid_day",
          "method:invalid_method",
          "outcome:invalid_outcome",
          "parties.1:duplicate",
          "parties.2:invalid_id",
          "receivedOn:invalid_day",
          "responseDays:invalid_days",
          "subject:invalid_text",
        ].sort(),
      );
    }
  });

  it("refuses a day received before the day sent, no parties, too many, and an empty subject", () => {
    const early = validateNagpraConsultation({ ...base, receivedOn: "2026-11-30" });
    expect(early.ok ? [] : early.issues.map((i) => i.code)).toEqual(["before_sent"]);
    const none = validateNagpraConsultation({ ...base, parties: [] });
    expect(none.ok ? [] : none.issues.map((i) => i.code)).toEqual(["invalid_parties"]);
    const many = Array.from(
      { length: MAX_CONSULTATION_PARTIES + 1 },
      (_, i) => `3f1e9c2a-7b4d-4e8f-9a1b-${i.toString(16).padStart(12, "0")}`,
    );
    const tooMany = validateNagpraConsultation({ ...base, parties: many });
    expect(tooMany.ok ? [] : tooMany.issues.map((i) => i.code)).toEqual(["invalid_parties"]);
    const blank = validateNagpraConsultation({ ...base, subject: "   " });
    expect(blank.ok ? [] : blank.issues.map((i) => i.code)).toEqual(["empty"]);
    expect(validateNagpraConsultation(null).ok).toBe(false);
  });
});

describe("isNagpraPartyKind", () => {
  it("knows the three kinds", () => {
    expect(isNagpraPartyKind("indian_tribe")).toBe(true);
    expect(isNagpraPartyKind("native_hawaiian_organization")).toBe(true);
    expect(isNagpraPartyKind("lineal_descendant")).toBe(true);
    expect(isNagpraPartyKind("museum")).toBe(false);
  });
});
