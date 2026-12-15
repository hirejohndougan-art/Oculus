// T-143d (D-465): reports over accessions, donors and loans, made from the
// screens' own reads. The reads here are stand-ins; every name is invented.
import { describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  validateReportDefinition,
  type ReportDefinition,
  type ReportOtherSource,
} from "@oculus/core";
import { runSourceReport, type ReportSourceReads } from "./report-sources.js";
import type { AccessionPage, AccessionView, DonorList } from "./accessions.js";
import type { AssessmentReport } from "./assessments.js";
import type { LoanView } from "./loans.js";
import type { MemberRoster } from "./memberships.js";
import type { StorageView } from "./storage.js";
import type { ServiceResult } from "./service.js";

const org = newOrganizationId();
const agent = newRecordId();

function def(input: Record<string, unknown>): ReportDefinition & { source: ReportOtherSource } {
  const v = validateReportDefinition(input);
  if (!v.ok) throw new Error(JSON.stringify(v.issues));
  return v.value as ReportDefinition & { source: ReportOtherSource };
}

function accession(n: number): AccessionView {
  return {
    accession: {
      id: newRecordId() as never,
      organizationId: org,
      number: { type: "accession_number", value: `2026.${String(n).padStart(3, "0")}` },
      sourceAgent: { recordId: agent, label: "Invented Donor" },
      receivedOn: `2026-01-${String((n % 28) + 1).padStart(2, "0")}`,
      method: "gift",
      materials: "Invented letters",
      deedStatus: "signed",
      records: [],
    },
    version: 1,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-02T00:00:00Z",
  };
}

function loan(restricted: boolean): LoanView {
  const base = {
    id: newRecordId(),
    organizationId: org,
    number: restricted ? "LO-2" : "LO-1",
    beginOn: "2026-02-01",
    endOn: "2026-08-01",
    status: "agreed",
    statusOn: "2026-01-15",
    purpose: "Invented exhibition",
    direction: "out",
    items: [{ recordId: newRecordId() }],
  };
  const whole = {
    ...base,
    agentId: agent,
    valuation: { amount: "1500.00", currency: "USD" },
    insurance: "Invented insurer, policy 7",
  };
  return {
    loan: (restricted ? { ...base, restricted: true } : whole) as never,
    version: 1,
    state: { phase: "agreed" } as never,
    restricted,
  };
}

const room = newRecordId();
const shelf = newRecordId();
const profile = newRecordId();
let valuations = true;
let dues = true;

function reads(overrides: Partial<ReportSourceReads> = {}): ReportSourceReads & {
  pages: unknown[];
} {
  const pages: unknown[] = [];
  const all = Array.from({ length: 5 }, (_, i) => accession(i + 1));
  return {
    pages,
    listAccessions(_context, page) {
      pages.push(page);
      const before = (page as { before?: string } | undefined)?.before;
      const from = before === undefined ? 0 : all.findIndex((a) => a.accession.id === before) + 1;
      const slice = all.slice(from, from + 2);
      const value: AccessionPage = {
        accessions: slice,
        next: slice.length === 2 ? (slice[1]?.accession.id ?? null) : null,
      };
      return Promise.resolve({ ok: true, value });
    },
    listDonors() {
      const value: DonorList = {
        donors: [
          {
            agentId: agent,
            label: "Invented Donor",
            accessions: 3,
            lastReceivedOn: "2026-01-05",
            hasContact: true,
          },
        ],
        complete: false,
      };
      return Promise.resolve({ ok: true, value });
    },
    listLoans() {
      return Promise.resolve({ ok: true, value: [loan(false), loan(true)] });
    },
    readRecord(_context, id) {
      if (id !== agent) {
        return Promise.resolve({
          ok: false,
          issues: [{ path: [], code: "unknown_record", message: "No such record." }],
        } as never);
      }
      return Promise.resolve({
        ok: true,
        value: { record: { title: "Invented Lender" } } as never,
      });
    },
    readStorage() {
      const value: StorageView = {
        levels: [] as never,
        levelsVersion: 0,
        locations: [
          { location: { id: room, name: "Archive room", kind: "storage" } as never, version: 1 },
          {
            location: { id: shelf, name: "Shelf A", kind: "storage", parentId: room } as never,
            version: 1,
          },
          {
            location: {
              id: newRecordId(),
              name: "Box 12",
              kind: "storage",
              parentId: shelf,
              container: true,
              containerType: "Box",
              indicator: "12",
              barcode: "BX-12",
              profileId: profile,
            } as never,
            version: 1,
          },
        ],
        profiles: [{ profile: { id: profile, name: "Records box" } as never, version: 1 }],
      };
      return Promise.resolve({ ok: true, value });
    },
    assessmentReport(_context, filter) {
      expect(filter).toBeUndefined();
      const value: AssessmentReport = {
        rows: [
          {
            target: "record",
            targetId: agent,
            title: "Invented papers",
            assessment: {
              on: "2026-03-01",
              by: "Invented Assessor",
              condition: "fair",
              priority: "high",
              linearFeet: 1.5,
              valuation: { amount: "200", currency: "USD" },
            } as never,
          },
        ],
        totals: {} as never,
        withValuation: valuations,
        more: false,
      };
      return Promise.resolve({ ok: true, value });
    },
    memberRoster() {
      const value: MemberRoster = {
        memberships: [
          {
            membership: {
              agentId: agent,
              levelKey: "family",
              joinedOn: "2025-01-10",
              expiresOn: "2026-01-10",
              status: "lapsed",
            } as never,
            agentTitle: "Invented Family",
            levelName: "Family",
            ...(dues ? { dues: { amount: "40", currency: "USD" } } : {}),
          },
        ],
        complete: true,
      };
      return Promise.resolve({ ok: true, value });
    },
    ...overrides,
  };
}

describe("reports over accessions, donors and loans (T-143d)", () => {
  it("reads every page of accessions as the screen does", async () => {
    const r = reads();
    const run = await runSourceReport(
      r,
      {},
      def({
        source: "accessions",
        columns: ["number", "method", "source_agent", "deed_status", "updated"],
        sort: { column: "number", direction: "desc" },
      }),
    );
    if (!run.ok) throw new Error(JSON.stringify(run.issues));
    expect(r.pages).toHaveLength(3);
    expect(run.value.total).toBe(5);
    expect(run.value.truncated).toBe(false);
    expect(run.value.rows[0]).toEqual([
      "2026.005",
      "Gift",
      "Invented Donor",
      "Signed",
      "2026-01-02T00:00:00Z",
    ]);
  });

  it("gives a loan's lender, valuation and insurance only where the screen does (D-196)", async () => {
    const run = await runSourceReport(
      reads(),
      {},
      def({
        source: "loans",
        columns: ["number", "agent", "valuation", "insurance", "items", "phase"],
        sort: { column: "number", direction: "asc" },
      }),
    );
    if (!run.ok) throw new Error(JSON.stringify(run.issues));
    expect(run.value.rows).toEqual([
      ["LO-1", "Invented Lender", "1500.00 USD", "Invented insurer, policy 7", "1", "Agreed"],
      ["LO-2", "", "", "", "1", "Agreed"],
    ]);
  });

  it("says a donor list that stopped short is not whole", async () => {
    const run = await runSourceReport(
      reads(),
      {},
      def({ source: "donors", columns: ["name", "accessions", "has_contact"] }),
    );
    if (!run.ok) throw new Error(JSON.stringify(run.issues));
    expect(run.value.rows).toEqual([["Invented Donor", "3", "Yes"]]);
    expect(run.value.truncated).toBe(true);
  });

  it("passes on the screen's refusal: no permission, no rows", async () => {
    const refused: ServiceResult<never> = {
      ok: false,
      issues: [{ path: [], code: "not_permitted", message: "Not permitted." }],
    } as never;
    for (const source of [
      "accessions",
      "donors",
      "loans",
      "containers",
      "assessments",
      "members",
    ] as const) {
      const run = await runSourceReport(
        reads({
          listAccessions: () => Promise.resolve(refused),
          listDonors: () => Promise.resolve(refused),
          listLoans: () => Promise.resolve(refused),
          readStorage: () => Promise.resolve(refused),
          assessmentReport: () => Promise.resolve(refused),
          memberRoster: () => Promise.resolve(refused),
        }),
        {},
        def({ source, columns: ["title"] }),
      );
      expect(run.ok ? [] : run.issues.map((i) => i.code)).toEqual(["not_permitted"]);
    }
  });
});

describe("reports over containers, assessments and members (T-143d2)", () => {
  it("names a loan's lender only when the person may read the agent", async () => {
    const run = await runSourceReport(
      reads({
        readRecord: () =>
          Promise.resolve({
            ok: false,
            issues: [{ path: [], code: "not_permitted", message: "Not permitted." }],
          } as never),
      }),
      {},
      def({
        source: "loans",
        columns: ["number", "agent"],
        sort: { column: "number", direction: "asc" },
      }),
    );
    if (!run.ok) throw new Error(JSON.stringify(run.issues));
    expect(run.value.rows).toEqual([
      ["LO-1", ""],
      ["LO-2", ""],
    ]);
  });

  it("lists containers only, with the place they sit in and their profile", async () => {
    const run = await runSourceReport(
      reads(),
      {},
      def({
        source: "containers",
        columns: ["name", "container_type", "indicator", "barcode", "place", "profile"],
      }),
    );
    if (!run.ok) throw new Error(JSON.stringify(run.issues));
    expect(run.value.rows).toEqual([
      ["Box 12", "Box", "12", "BX-12", "Archive room › Shelf A", "Records box"],
    ]);
  });

  it("gives an assessment's valuation only where the assessment report shows it (Q-16)", async () => {
    const definition = def({
      source: "assessments",
      columns: ["record", "assessed_on", "condition", "priority", "linear_feet", "valuation"],
    });
    valuations = true;
    const seen = await runSourceReport(reads(), {}, definition);
    if (!seen.ok) throw new Error(JSON.stringify(seen.issues));
    expect(seen.value.rows).toEqual([
      ["Invented papers", "2026-03-01", "Fair", "High", "1.5", "200 USD"],
    ]);
    valuations = false;
    const hidden = await runSourceReport(reads(), {}, definition);
    valuations = true;
    if (!hidden.ok) throw new Error(JSON.stringify(hidden.issues));
    expect(hidden.value.rows[0]?.[5]).toBe("");
  });

  it("gives a level's dues only when the roster carries them (finances.view, D-338)", async () => {
    const definition = def({
      source: "members",
      columns: ["name", "level", "dues", "status", "joined_on", "expires_on"],
    });
    dues = true;
    const seen = await runSourceReport(reads(), {}, definition);
    if (!seen.ok) throw new Error(JSON.stringify(seen.issues));
    expect(seen.value.rows).toEqual([
      ["Invented Family", "Family", "40 USD", "Lapsed", "2025-01-10", "2026-01-10"],
    ]);
    expect(seen.value.truncated).toBe(false);
    dues = false;
    const hidden = await runSourceReport(reads(), {}, definition);
    dues = true;
    if (!hidden.ok) throw new Error(JSON.stringify(hidden.issues));
    expect(hidden.value.rows[0]?.[2]).toBe("");
  });
});
