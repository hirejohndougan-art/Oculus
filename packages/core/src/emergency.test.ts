// Emergency planning's rules (S-627, D-672): a plan checked with every
// problem named where it is, a salvage priority with its note, and the
// salvage list by place, the most urgent first and what is outside the
// building last. Everything is invented.
import { describe, expect, it } from "vitest";
import {
  MAX_PLAN_ROWS,
  NO_PLAN,
  checkEmergencyPlan,
  checkSalvage,
  salvageList,
  type SalvageItem,
  type SalvagePlace,
} from "./emergency.js";

const problems = (r: ReturnType<typeof checkEmergencyPlan>) =>
  r.ok ? [] : r.issues.map((i) => `${i.path.join(".")}:${i.code}`);

describe("an emergency plan", () => {
  it("may be empty, and keeps trimmed text", () => {
    expect(checkEmergencyPlan({})).toEqual({ ok: true, value: NO_PLAN });
    const r = checkEmergencyPlan({
      steps: " Call 911.\r\nCall Ada. ",
      contacts: [{ name: " Ada Invented ", phone: "555-0100" }],
      risks: [{ risk: "Flood", likelihood: "high", effect: "medium", action: "Shelve high." }],
      assessedOn: "2026-06-01",
    });
    expect(r.ok && r.value).toMatchObject({
      steps: "Call 911.\nCall Ada.",
      contacts: [{ name: "Ada Invented", role: "", phone: "555-0100", note: "" }],
      risks: [{ risk: "Flood", likelihood: "high", effect: "medium", action: "Shelve high." }],
    });
  });

  it("names every problem where it is", () => {
    expect(
      problems(
        checkEmergencyPlan({
          steps: 5,
          contacts: [{ phone: "555-0100" }, { name: "a\nb" }, "Ada"],
          evacuation: "the church",
          risks: [{ risk: "Fire", likelihood: "often", effect: "high" }],
          copies: [{ name: "Bank box", key: "12" }],
          assessedOn: "June",
        }),
      ),
    ).toEqual([
      "steps:invalid_text",
      "contacts.0.name:required",
      "contacts.1.name:line_break",
      "contacts.2:not_an_object",
      "evacuation:invalid_list",
      "risks.0.likelihood:invalid_choice",
      "copies.0:unknown_property",
      "assessedOn:invalid_date",
    ]);
    const many = Array.from({ length: MAX_PLAN_ROWS + 1 }, () => ({ name: "Invented" }));
    expect(problems(checkEmergencyPlan({ contacts: many }))).toEqual(["contacts:invalid_list"]);
  });
});

describe("a salvage priority", () => {
  it("is 1, 2, 3 or none, its note only with one", () => {
    expect(checkSalvage({ priority: 1, note: " Two people. " })).toEqual({
      ok: true,
      value: { priority: 1, note: "Two people." },
    });
    expect(checkSalvage({ priority: null }).ok).toBe(true);
    for (const bad of [{ priority: 4 }, { priority: "1" }, { priority: null, note: "x" }]) {
      expect(checkSalvage(bad).ok).toBe(false);
    }
  });
});

describe("the salvage list", () => {
  const place = (placeId: string, label: string, extra: Partial<SalvagePlace> = {}) => ({
    placeId,
    label,
    outside: false,
    priority: null,
    note: "",
    ...extra,
  });
  const item = (title: string, priority: 1 | 2 | 3, placeId: string | null): SalvageItem => ({
    recordId: title,
    title,
    number: "",
    priority,
    note: "",
    hazards: "",
    handling: "",
    placeId,
  });

  it("goes by place, the most urgent first, then no place, then outside", () => {
    const list = salvageList(
      [
        place("s10", "Shelf 10"),
        place("s9", "Shelf 9"),
        place("vault", "Vault", { priority: 2, note: "Key behind the door." }),
        place("empty", "Empty shelf"),
        place("lab", "A studio", { outside: true }),
      ],
      [
        item("Third thing", 3, "s9"),
        item("Deed book", 1, "s9"),
        item("Quilt", 1, "s10"),
        item("Lamp", 3, null),
        item("Lost place", 2, "gone"),
        item("Portrait", 1, "lab"),
      ],
    );
    expect(list.map((g) => [g.label, g.items.map((i) => i.title)])).toEqual([
      ["Shelf 9", ["Deed book", "Third thing"]],
      ["Shelf 10", ["Quilt"]],
      ["Vault", []],
      ["", ["Lost place", "Lamp"]],
      ["A studio", ["Portrait"]],
    ]);
  });
});
