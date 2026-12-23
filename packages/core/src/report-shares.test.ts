// T-176a: what a person without an account is shown of a shared report. Every name is invented.
import { describe, expect, it } from "vitest";
import type { Assessment, AssessmentId } from "./assessments.js";
import type { ConditionCheck, ConditionCheckId } from "./condition-checks.js";
import { newOrganizationId } from "./organizations.js";
import { newRecordId, type RecordId } from "./record-id.js";
import {
  REPORT_SHARE_DAYS,
  SHARED_REPORT_FACTS,
  isReportShareToken,
  newReportShareToken,
  reportShareTokenHash,
  sharedAssessmentReport,
  sharedConditionCheckReport,
  sharedTreatmentReport,
  validateReportReply,
  validateReportShareRequest,
} from "./report-shares.js";
import { newTreatmentId, type Treatment } from "./treatments.js";

const about = {
  organizationName: "Lakeside Historical Society",
  title: "Quilt, Log Cabin pattern",
};
const reportId = "33333333-3333-4333-8333-333333333333";
const proposer = "11111111-1111-4111-8111-111111111111";
const approver = "22222222-2222-4222-8222-222222222222";

function keys(facts: readonly { key: string }[]): string[] {
  return facts.map((f) => f.key);
}

function everyText(value: unknown): string {
  return JSON.stringify(value);
}

describe("validateReportShareRequest", () => {
  it("takes a kind and a report, with 14 days by default", () => {
    const v = validateReportShareRequest({ kind: "treatment", reportId });
    expect(v).toEqual({
      ok: true,
      value: { kind: "treatment", reportId, lifetimeDays: REPORT_SHARE_DAYS.default },
    });
  });

  it("keeps a trimmed note and a chosen lifetime", () => {
    const v = validateReportShareRequest({
      kind: "assessment",
      reportId,
      lifetimeDays: 30,
      note: "  For the textile conservator ",
    });
    expect(v.ok && v.value).toEqual({
      kind: "assessment",
      reportId,
      lifetimeDays: 30,
      note: "For the textile conservator",
    });
  });

  it.each([
    [{ kind: "loan", reportId }, "invalid_kind"],
    [{ kind: "treatment", reportId: "R-1" }, "invalid_id"],
    [
      { kind: "treatment", reportId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa".toUpperCase() },
      "invalid_id",
    ],
    [{ kind: "treatment", reportId, lifetimeDays: 0 }, "invalid_lifetime"],
    [{ kind: "treatment", reportId, lifetimeDays: 31 }, "invalid_lifetime"],
    [{ kind: "treatment", reportId, lifetimeDays: 2.5 }, "invalid_lifetime"],
    [{ kind: "treatment", reportId, lifetimeDays: "7" }, "invalid_lifetime"],
    [{ kind: "treatment", reportId, note: "" }, "invalid_note"],
    [{ kind: "treatment", reportId, note: "two\nlines" }, "invalid_note"],
    [{ kind: "treatment", reportId, note: "x".repeat(201) }, "invalid_note"],
    [{ kind: "treatment", reportId, expiresAt: "2027-01-01" }, "unknown_key"],
    [null, "invalid_request"],
    [[], "invalid_request"],
  ])("refuses %j (%s)", (input, code) => {
    const v = validateReportShareRequest(input);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.issues.map((i) => i.code)).toContain(code);
  });
});

describe("link secrets", () => {
  it("are 32 random bytes in base64url, kept only as a SHA-256", () => {
    const a = newReportShareToken();
    const b = newReportShareToken();
    expect(a).not.toBe(b);
    expect(isReportShareToken(a)).toBe(true);
    expect(Buffer.from(a, "base64url")).toHaveLength(32);
    expect(reportShareTokenHash(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(reportShareTokenHash(a)).toBe(reportShareTokenHash(a));
    expect(reportShareTokenHash(a)).not.toBe(reportShareTokenHash(b));
  });

  it.each([undefined, 1, "", "short", `${"a".repeat(42)}=`, `${"a".repeat(43)}/`, "a".repeat(44)])(
    "%j isn't a secret",
    (token) => {
      expect(isReportShareToken(token)).toBe(false);
    },
  );
});

describe("sharedTreatmentReport", () => {
  const before = newRecordId();
  const after = newRecordId();
  const unseen = newRecordId();
  const treatment: Treatment = {
    id: newTreatmentId(),
    organizationId: newOrganizationId(),
    recordId: newRecordId(),
    status: "completed",
    proposedOn: "2026-10-01",
    proposedBy: proposer,
    proposal: "Splits along the seams; propose stitching onto a net support.",
    approval: { by: approver, on: "2026-10-05", note: "Board agreed; budget tight" },
    conservator: "R. Okafor, textile conservator",
    startedOn: "2026-10-10",
    completedOn: "2026-11-20",
    materials: "Polyester crepeline",
    methods: "Couching stitches",
    beforePhotos: [before, unseen],
    afterPhotos: [after],
    cost: { amount: "1250.00", currency: "USD" },
    recommendations: "Store flat, away from light.",
    note: "Staff only: the donor's family asked about it.",
  };
  const titles = new Map<RecordId, string>([
    [before, "Before treatment, front"],
    [after, "After   treatment,\nfront"],
  ]);

  it("shows the work, the days and the photographs the sharer may see, in a fixed order", () => {
    const shared = sharedTreatmentReport(treatment, about, titles);
    expect(shared.kind).toBe("treatment");
    expect(shared.organizationName).toBe(about.organizationName);
    expect(shared.title).toBe(about.title);
    expect(keys(shared.facts)).toEqual([
      "status",
      "proposedOn",
      "proposal",
      "approvedOn",
      "conservator",
      "startedOn",
      "completedOn",
      "materials",
      "methods",
      "recommendations",
    ]);
    expect(shared.facts.find((f) => f.key === "approvedOn")?.value).toBe("2026-10-05");
    expect(shared.photos).toEqual([
      { recordId: before, side: "before", title: "Before treatment, front" },
      { recordId: after, side: "after", title: "After treatment, front" },
    ]);
  });

  it("never carries the cost, the notes, the people's IDs or the record's IDs", () => {
    const text = everyText(sharedTreatmentReport(treatment, about, titles));
    for (const hidden of [
      "1250",
      "USD",
      "Board agreed",
      "Staff only",
      proposer,
      approver,
      treatment.id,
      treatment.recordId,
      treatment.organizationId,
      unseen,
    ]) {
      expect(text).not.toContain(hidden);
    }
  });

  it("leaves out what a proposal hasn't got yet", () => {
    const shared = sharedTreatmentReport(
      {
        id: treatment.id,
        organizationId: treatment.organizationId,
        recordId: treatment.recordId,
        status: "proposed",
        proposedOn: "2026-10-01",
        proposedBy: proposer,
        proposal: "Surface clean.",
      },
      about,
      new Map(),
    );
    expect(keys(shared.facts)).toEqual(["status", "proposedOn", "proposal"]);
    expect(shared.photos).toEqual([]);
  });
});

describe("sharedConditionCheckReport", () => {
  const check: ConditionCheck = {
    id: "44444444-4444-4444-8444-444444444444" as ConditionCheckId,
    organizationId: newOrganizationId(),
    recordId: newRecordId(),
    checkedOn: "2026-12-01",
    checkedBy: "A. Lindqvist",
    checkerId: newRecordId(),
    condition: "fair",
    reason: "loan_out",
    loanId: "55555555-5555-4555-8555-555555555555",
    note: "Light foxing on the lower margin.",
    recordedAt: "2026-12-01T15:00:00.000Z",
  };

  it("shows the day, the checker's name, the condition, the reason, fitness to move and findings", () => {
    const shared = sharedConditionCheckReport(check, about);
    expect(shared.facts).toEqual([
      { key: "checkedOn", value: "2026-12-01" },
      { key: "checkedBy", value: "A. Lindqvist" },
      { key: "reason", value: "loan_out" },
      { key: "condition", value: "fair" },
      { key: "fitToMove", value: "yes" },
      { key: "findings", value: "Light foxing on the lower margin." },
    ]);
    const text = everyText(shared);
    expect(text).not.toContain(check.loanId);
    expect(text).not.toContain(check.checkerId);
  });

  it("says no to moving when the checker said so, or when it needs conservation", () => {
    expect(
      sharedConditionCheckReport({ ...check, fitToMove: false }, about).facts.find(
        (f) => f.key === "fitToMove",
      )?.value,
    ).toBe("no");
    const unnoted: ConditionCheck = { ...check };
    delete (unnoted as { note?: string }).note;
    const shared = sharedConditionCheckReport(
      { ...unnoted, condition: "needs_conservation" },
      about,
    );
    expect(shared.facts.find((f) => f.key === "fitToMove")?.value).toBe("no");
    expect(keys(shared.facts)).not.toContain("findings");
  });
});

describe("sharedAssessmentReport", () => {
  const assessment: Assessment = {
    id: "66666666-6666-4666-8666-666666666666" as AssessmentId,
    organizationId: newOrganizationId(),
    containerId: "77777777-7777-4777-8777-777777777777",
    on: "2026-11-11",
    by: "Collections volunteer team",
    condition: "needs_conservation",
    conditionNote: "Mould on three folders.",
    housing: ["rehouse", "mould"],
    processing: "partly",
    processedPercent: 40,
    researchValue: "high",
    priority: "urgent",
    linearFeet: 2.5,
    items: 120,
    valuation: { amount: "9000", currency: "USD", note: "Insurance figure" },
    note: "Staff only: ask the board about money.",
  };

  it("shows the condition, housing, processing and extent, never value, priority or notes", () => {
    const shared = sharedAssessmentReport(assessment, { ...about, title: "Box 12" });
    expect(shared.facts).toEqual([
      { key: "assessedOn", value: "2026-11-11" },
      { key: "assessedBy", value: "Collections volunteer team" },
      { key: "condition", value: "needs_conservation" },
      { key: "conditionNote", value: "Mould on three folders." },
      { key: "housing", value: "rehouse, mould" },
      { key: "processing", value: "partly" },
      { key: "processedPercent", value: "40" },
      { key: "linearFeet", value: "2.5" },
      { key: "items", value: "120" },
    ]);
    const text = everyText(shared);
    for (const hidden of [
      "9000",
      "Insurance figure",
      "Staff only",
      "urgent",
      "high",
      assessment.containerId,
    ]) {
      expect(text).not.toContain(hidden);
    }
  });

  it("orders every fact by the one list", () => {
    const shared = sharedAssessmentReport(assessment, about);
    const order = SHARED_REPORT_FACTS as readonly string[];
    const at = keys(shared.facts).map((k) => order.indexOf(k));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at.every((i) => i >= 0)).toBe(true);
  });
});

describe("titles", () => {
  it("are one line and cut at 300 characters", () => {
    const stored: Assessment = {
      id: "66666666-6666-4666-8666-666666666666" as AssessmentId,
      organizationId: newOrganizationId(),
      recordId: newRecordId(),
      on: "2026-11-11",
      by: "X",
    };
    const shared = sharedAssessmentReport(stored, {
      organizationName: "A\n\nB",
      title: "t".repeat(400),
    });
    expect(shared.organizationName).toBe("A B");
    expect(shared.title).toHaveLength(300);
    expect(shared.title.endsWith("…")).toBe(true);
  });
});

describe("a reply to a shared report (T-176c)", () => {
  it("needs a name and recommendations, each within its limit and shown safely", () => {
    expect(
      validateReportReply({ name: " A. Conservator ", recommendations: "Keep flat.\r\nNo light." }),
    ).toEqual({
      ok: true,
      value: { name: "A. Conservator", recommendations: "Keep flat.\nNo light." },
    });
    const codes = (input: unknown) => {
      const r = validateReportReply(input);
      return r.ok ? [] : r.issues.map((i) => `${String(i.path[0])}:${i.code}`);
    };
    expect(codes(undefined)).toEqual(["name:required", "recommendations:required"]);
    expect(codes({ name: "a\nb", recommendations: "x".repeat(2_001) })).toEqual([
      "name:invalid_text",
      "recommendations:too_long",
    ]);
    expect(codes({ name: "A", recommendations: "\u202ereversed" })).toEqual([
      "recommendations:invalid_text",
    ]);
  });

  it("is taken only by a link asked to take one", () => {
    const request = { kind: "treatment", reportId: "00000000-0000-4000-8000-000000000001" };
    const allows = (allowReply: unknown) => {
      const r = validateReportShareRequest({ ...request, allowReply });
      return r.ok ? r.value.allowReply === true : r.issues[0]?.code;
    };
    expect([allows(undefined), allows(false), allows(true), allows("yes")]).toEqual([
      false,
      false,
      true,
      "invalid_choice",
    ]);
  });
});
