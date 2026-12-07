// Volunteers and their hours in core (T-142e, D-338).
import { describe, expect, it } from "vitest";
import { newOrganizationId } from "./organizations.js";
import { newRecordId } from "./record-id.js";
import {
  newVolunteerHoursId,
  totalHours,
  validateVolunteer,
  validateVolunteerHours,
} from "./volunteers.js";

const org = newOrganizationId();
const codes = (r: { ok: boolean; issues?: readonly { code: string }[] }) =>
  r.ok ? [] : (r.issues ?? []).map((i) => i.code);

describe("volunteers", () => {
  const volunteer = (extra: Record<string, unknown> = {}) => ({
    organizationId: org,
    agentId: newRecordId(),
    skills: ["Scanning", "Oral histories"],
    since: "2024-05-01",
    status: "active",
    ...extra,
  });

  it("take skills, since when and a status", () => {
    expect(codes(validateVolunteer(volunteer()))).toEqual([]);
    expect(codes(validateVolunteer(volunteer({ skills: ["Scanning", "scanning"] })))).toEqual([
      "duplicate",
    ]);
    expect(codes(validateVolunteer(volunteer({ skills: "Scanning" })))).toEqual(["not_a_list"]);
    expect(codes(validateVolunteer(volunteer({ status: "retired" })))).toEqual(["invalid_status"]);
  });
});

describe("hours", () => {
  const hours = (extra: Record<string, unknown> = {}) => ({
    id: newVolunteerHoursId(),
    organizationId: org,
    agentId: newRecordId(),
    workedOn: "2026-11-30",
    hours: 2.5,
    task: "Scanning the Hughes letters",
    ...extra,
  });

  it("take a day, hours in quarters and a task", () => {
    expect(codes(validateVolunteerHours(hours({ eventId: newRecordId() })))).toEqual([]);
    expect(codes(validateVolunteerHours(hours({ hours: 0 })))).toEqual(["invalid_hours"]);
    expect(codes(validateVolunteerHours(hours({ hours: 1.1 })))).toEqual(["invalid_hours"]);
    expect(codes(validateVolunteerHours(hours({ hours: 25 })))).toEqual(["invalid_hours"]);
    expect(codes(validateVolunteerHours(hours({ task: "" })))).toEqual(["required"]);
  });

  it("add up exactly, voided entries left out", () => {
    expect(totalHours([{ hours: 0.25 }, { hours: 1.75 }, { hours: 8, voided: true }])).toBe(2);
  });
});
