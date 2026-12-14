/**
 * Custom reports over accessions, donors and loans (T-143d, D-465): each
 * row is one of them as its own screen shows it to the person running the
 * report. The rows come from the screens' own reads (`listAccessions`,
 * `listDonors`, `listLoans`), run as the person, so each source keeps its
 * own permission and what it hides: accessions and donors need
 * `donors.view` and reach only the person's donor sites (S-059a); a loan
 * whose records the person may only view is the restricted form, without
 * its lender or borrower, valuation, insurance or terms (D-196, Q-16).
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
  type ReportDefinition,
  type ReportOtherSource,
  type ReportRecord,
} from "@oculus/core";
import type { AccessionPage, DonorList } from "./accessions.js";
import type { LoanView, RestrictedLoan } from "./loans.js";
import type { ReportRun, ServiceResult } from "./service.js";

/** The screens' reads a source report uses: the composed service's own. */
export interface ReportSourceReads {
  listAccessions(context: unknown, page?: unknown): Promise<ServiceResult<AccessionPage>>;
  listDonors(context: unknown): Promise<ServiceResult<DonorList>>;
  listLoans(context: unknown): Promise<ServiceResult<readonly LoanView[]>>;
}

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

function loanRow(view: LoanView): ReportRecord {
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
      ...(whole === undefined ? {} : { agent: whole.agentId }),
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
      return { ok: true, value: { rows: read.value.map(loanRow), cut: false } };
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
