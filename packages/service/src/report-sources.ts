/**
 * Custom reports over accessions, donors, loans, containers, assessments
 * and members (T-143d, D-465): each row is one of them as its own screen
 * shows it to the person running the report. The rows come from the
 * screens' own reads (`listAccessions`, `listDonors`, `listLoans`,
 * `readStorage`, `assessmentReport`, `memberRoster`), run as the person, so
 * each source keeps its own permission and what it hides: accessions,
 * donors and members need `donors.view` and reach only the person's donor
 * sites (S-059a), a level's dues only with `finances.view` (D-338); a loan
 * whose records the person may only view is the restricted form, without
 * its lender or borrower, valuation, insurance or terms (D-196, Q-16), and
 * its lender or borrower is named only when `readRecord` lets the person
 * read that agent; an assessment's valuation only where the assessment
 * report shows it (Q-16); containers need `records.view` somewhere, as the
 * storage screen.
 * Then core's `runReport` filters, sorts and groups them with the source's
 * columns (`REPORT_SOURCE_FIELDS`).
 *
 * Loaded on first use (`import()` from the service's `runReport`), so
 * start-up loads no module more (D-273).
 *
 * STAFF ONLY.
 */
import {
  MAX_REPORT_ROWS,
  runReport,
  type Accession,
  type Loan,
  type RecordId,
  type ReportDefinition,
  type ReportOtherSource,
  type ReportRecord,
} from "@oculus/core";
import type { AccessionPage, DonorList } from "./accessions.js";
import type { AssessmentReport } from "./assessments.js";
import type { LoanView, RestrictedLoan } from "./loans.js";
import type { MemberRoster } from "./memberships.js";
import type { ReadRecord, ReportRun, ServiceContext, ServiceResult } from "./service.js";
import type { StorageView } from "./storage.js";

/** The screens' reads a source report uses: the composed service's own. */
export interface ReportSourceReads {
  listAccessions(context: unknown, page?: unknown): Promise<ServiceResult<AccessionPage>>;
  listDonors(context: unknown): Promise<ServiceResult<DonorList>>;
  listLoans(context: unknown): Promise<ServiceResult<readonly LoanView[]>>;
  readStorage(context: unknown): Promise<ServiceResult<StorageView>>;
  assessmentReport(context: unknown, filter: unknown): Promise<ServiceResult<AssessmentReport>>;
  memberRoster(context: unknown): Promise<ServiceResult<MemberRoster>>;
  readRecord(context: ServiceContext, recordId: RecordId): Promise<ServiceResult<ReadRecord>>;
}

/** The most lenders and borrowers one loan report names (each is one record read). */
const MAX_NAMED_AGENTS = 500;

/** The most pages of accessions one report reads (each page is one screen's read). */
const MAX_ACCESSION_PAGES = 200;

/** A stored code as words: `bank_transfer` → "Bank transfer". */
function words(code: string): string {
  const text = code.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function accessionRow(a: Accession, updatedAt: string): ReportRecord {
  return {
    title: a.number.value,
    state: "draft",
    updatedAt,
    fields: {
      number: a.number.value,
      received_on: a.receivedOn,
      method: words(a.method),
      source_agent: a.sourceAgent.label,
      materials: a.materials,
      deed_status: words(a.deedStatus),
      ...(a.deedSignedOn === undefined ? {} : { deed_signed_on: a.deedSignedOn }),
      records: a.records.length,
      ...(a.restrictions === undefined ? {} : { restrictions: a.restrictions }),
      ...(a.note === undefined ? {} : { note: a.note }),
    },
  };
}

function loanRow(view: LoanView, names: ReadonlyMap<string, string>): ReportRecord {
  const loan: Loan | RestrictedLoan = view.loan;
  // Only the whole form carries what only a loan's managers read (D-196).
  const whole = view.restricted ? undefined : (loan as Loan);
  return {
    title: loan.number,
    state: "draft",
    updatedAt: "",
    fields: {
      number: loan.number,
      direction: loan.direction === "in" ? "Loan in" : "Loan out",
      // The lender or borrower by name, where the person may read the agent (T-143d2).
      ...(whole === undefined ? {} : { agent: names.get(whole.agentId) ?? "" }),
      begin_on: loan.beginOn,
      end_on: loan.endOn,
      status: words(loan.status),
      phase: words(view.state.phase),
      ...(loan.purpose === undefined ? {} : { purpose: loan.purpose }),
      items: loan.items.length,
      ...(whole?.valuation === undefined
        ? {}
        : { valuation: `${whole.valuation.amount} ${whole.valuation.currency}` }),
      ...(whole?.insurance === undefined ? {} : { insurance: whole.insurance }),
    },
  };
}

/** The rows of a source as the person may see them, and whether the read stopped short. */
async function sourceRows(
  reads: ReportSourceReads,
  context: unknown,
  source: ReportOtherSource,
): Promise<ServiceResult<{ rows: readonly ReportRecord[]; cut: boolean }>> {
  switch (source) {
    case "accessions": {
      const rows: ReportRecord[] = [];
      let before: string | null = null;
      for (let page = 0; page < MAX_ACCESSION_PAGES; page++) {
        const read = await reads.listAccessions(context, before === null ? undefined : { before });
        if (!read.ok) return read;
        for (const v of read.value.accessions) rows.push(accessionRow(v.accession, v.updatedAt));
        before = read.value.next;
        if (before === null) return { ok: true, value: { rows, cut: false } };
        if (rows.length >= MAX_REPORT_ROWS) break;
      }
      return { ok: true, value: { rows, cut: true } };
    }
    case "donors": {
      const read = await reads.listDonors(context);
      if (!read.ok) return read;
      return {
        ok: true,
        value: {
          rows: read.value.donors.map((d) => ({
            title: d.label,
            state: "draft" as const,
            updatedAt: "",
            fields: {
              name: d.label,
              accessions: d.accessions,
              ...(d.lastReceivedOn === null ? {} : { last_received_on: d.lastReceivedOn }),
              has_contact: d.hasContact,
            },
          })),
          cut: !read.value.complete,
        },
      };
    }
    case "loans": {
      const read = await reads.listLoans(context);
      if (!read.ok) return read;
      const names = new Map<string, string>();
      for (const view of read.value) {
        if (view.restricted) continue;
        const id = (view.loan as Loan).agentId;
        if (names.has(id) || names.size >= MAX_NAMED_AGENTS) continue;
        // The record's own read, as the person: an agent they may not read stays unnamed.
        const agent = await reads.readRecord(context as ServiceContext, id);
        names.set(id, agent.ok ? agent.value.record.title : "");
      }
      return { ok: true, value: { rows: read.value.map((v) => loanRow(v, names)), cut: false } };
    }
    case "containers": {
      const read = await reads.readStorage(context);
      if (!read.ok) return read;
      const locations = new Map(read.value.locations.map((l) => [l.location.id, l.location]));
      const profiles = new Map(read.value.profiles.map((p) => [p.profile.id, p.profile.name]));
      const path = (id: string | undefined): string => {
        const names: string[] = [];
        const seen = new Set<string>();
        for (let at = id; at !== undefined && !seen.has(at);) {
          seen.add(at);
          const l = locations.get(at as never);
          if (l === undefined) break;
          names.unshift(l.name);
          at = l.parentId;
        }
        return names.join(" › ");
      };
      const rows: ReportRecord[] = [];
      for (const { location: l } of read.value.locations) {
        if (l.container !== true) continue;
        rows.push({
          title: l.name,
          state: "draft",
          updatedAt: "",
          fields: {
            name: l.name,
            ...(l.containerType === undefined ? {} : { container_type: l.containerType }),
            ...(l.indicator === undefined ? {} : { indicator: l.indicator }),
            ...(l.barcode === undefined ? {} : { barcode: l.barcode }),
            place: path(l.parentId),
            ...(l.profileId === undefined ? {} : { profile: profiles.get(l.profileId) ?? "" }),
            ...(l.note === undefined ? {} : { note: l.note }),
          },
        });
        if (rows.length > MAX_REPORT_ROWS) break;
      }
      return { ok: true, value: { rows, cut: rows.length > MAX_REPORT_ROWS } };
    }
    case "assessments": {
      // The working site's current assessments, as its assessment report (T-134).
      const read = await reads.assessmentReport(context, undefined);
      if (!read.ok) return read;
      const rows = read.value.rows.map((r): ReportRecord => {
        const a = r.assessment;
        return {
          title: r.title,
          state: "draft",
          updatedAt: "",
          fields: {
            record: r.title,
            assessed_on: a.on,
            assessed_by: a.by,
            ...(a.condition === undefined ? {} : { condition: words(a.condition) }),
            ...(a.priority === undefined ? {} : { priority: words(a.priority) }),
            ...(a.processing === undefined ? {} : { processing: words(a.processing) }),
            ...(a.researchValue === undefined ? {} : { research_value: words(a.researchValue) }),
            ...(a.linearFeet === undefined ? {} : { linear_feet: a.linearFeet }),
            ...(a.items === undefined ? {} : { items: a.items }),
            // Only where the assessment report itself shows valuations (Q-16).
            ...(!read.value.withValuation || a.valuation === undefined
              ? {}
              : { valuation: `${a.valuation.amount} ${a.valuation.currency}` }),
            ...(a.note === undefined ? {} : { note: a.note }),
          },
        };
      });
      return { ok: true, value: { rows, cut: read.value.more } };
    }
    case "members": {
      const read = await reads.memberRoster(context);
      if (!read.ok) return read;
      const rows = read.value.memberships.map((m): ReportRecord => {
        const x = m.membership;
        return {
          title: m.agentTitle,
          state: "draft",
          updatedAt: "",
          fields: {
            name: m.agentTitle,
            level: m.levelName,
            // Dues come only to someone with finances.view (D-338).
            ...(m.dues === undefined ? {} : { dues: `${m.dues.amount} ${m.dues.currency}` }),
            status: words(x.status),
            joined_on: x.joinedOn,
            ...(x.renewedOn === undefined ? {} : { renewed_on: x.renewedOn }),
            ...(x.expiresOn === undefined ? {} : { expires_on: x.expiresOn }),
          },
        };
      });
      return { ok: true, value: { rows, cut: !read.value.complete } };
    }
  }
}

/** A report over accessions, donors or loans (`definition.source`), already checked. */
export async function runSourceReport(
  reads: ReportSourceReads,
  context: unknown,
  definition: ReportDefinition & { readonly source: ReportOtherSource },
): Promise<ServiceResult<ReportRun>> {
  const read = await sourceRows(reads, context, definition.source);
  if (!read.ok) return read;
  const result = runReport(definition, [], read.value.rows);
  if (!result.ok) return result;
  return {
    ok: true,
    value: Object.freeze({
      ...result.value,
      truncated: read.value.cut || result.value.rowsCut,
    }),
  };
}
