/**
 * Loans in the admin (T-076b2, D-191, D-196): the shapes the staff API
 * answers with and the words for where a loan stands. Everything here is
 * staff only: none of it is ever shown on a public site.
 *
 * A loan is **restricted** (`restricted: true`) for someone who may view
 * but not edit every record it names (D-196): it then has no lender or
 * borrower, valuation, insurance, terms, note or authoriser, and the
 * screens say so instead of showing blanks.
 */
import type { Issue } from "../records/model";
import { t } from "../i18n";

export interface LoanMove {
  readonly id: string;
  readonly recordId: string;
  readonly locationId: string;
  readonly movedOn: string;
  readonly reason: string;
  readonly note?: string;
}

export interface LoanItem {
  readonly recordId: string;
  readonly loanOutMoveId?: string;
  readonly returnMoveId?: string;
  readonly arrivalMoveId?: string;
  readonly departureMoveId?: string;
  readonly notSent?: true;
  readonly notReceived?: true;
  readonly keptByAccessionId?: string;
  readonly continuesLoanId?: string;
  /** Loan in: the lender's own number for it (S-474). */
  readonly lenderNumber?: string;
}

export interface LoanBody {
  readonly id: string;
  readonly organizationId: string;
  readonly number: string;
  readonly direction: "in" | "out";
  readonly agentId?: string;
  readonly beginOn: string;
  readonly endOn: string;
  readonly status: string;
  readonly statusOn: string;
  readonly purpose?: string;
  readonly terms?: string;
  readonly valuation?: { readonly amount: string; readonly currency: string };
  readonly insurance?: string;
  readonly authorisedBy?: string;
  readonly authorisedOn?: string;
  /** Loan out: where it will be shown, a place record (S-634). */
  readonly venueId?: string;
  /** Loan out: what was found out about the request before saying yes (S-634). */
  readonly assessment?: {
    readonly assessedBy: string;
    readonly assessedOn: string;
    readonly borrower?: string;
    readonly venue?: string;
    readonly facilities?: string;
  };
  readonly note?: string;
  readonly items: readonly LoanItem[];
  /** Present (true) only on the restricted form (D-196). */
  readonly restricted?: true;
}

export interface LoanItemState {
  readonly recordId: string;
  readonly started: LoanMove | null;
  readonly ended: LoanMove | null;
  readonly out: boolean;
  readonly settledBy: string | null;
  readonly continues: string | null;
  readonly dueBack: string | null;
  readonly dueMatchesLoan: boolean;
  readonly movedSince: boolean;
}

export interface LoanState {
  readonly loan: LoanBody;
  readonly phase: string;
  readonly items: readonly LoanItemState[];
  readonly unsettled: readonly string[];
  readonly problems: readonly Issue[];
}

export interface LoanView {
  readonly loan: LoanBody;
  readonly version: number;
  readonly state: LoanState;
  readonly restricted: boolean;
}

export interface FitWarning {
  readonly recordId: string;
  readonly fit: boolean;
  readonly because: string;
  readonly check: { readonly checkedOn: string; readonly condition: string } | null;
}

export interface LoanDetail extends LoanView {
  readonly fitWarnings: readonly FitWarning[];
}

export interface LoanVersion {
  readonly version: number;
  readonly loan: LoanBody;
  readonly savedBy: string;
  readonly savedAt: string;
}

/** An accession a borrowed item may be kept by (T-076b2b): never its donor. */
export interface KeepChoice {
  readonly accessionId: string;
  readonly number: string;
  readonly receivedOn: string;
}

export interface UnexplainedMoves {
  readonly departures: readonly LoanMove[];
  readonly loanOutMoves: readonly LoanMove[];
  readonly arrivals: readonly LoanMove[];
}

/** Says on loan `loanId`'s page what was just saved (S-129). */
export type OnSaid = (loanId: string, text: string) => void;

/** Where a loan stands, in words (core's `LoanPhase`). */
export const PHASE_LABELS: Readonly<Record<string, string>> = {
  get requested() {
    return t("admin.loans.model.requested");
  },
  get agreed() {
    return t("admin.loans.model.agreed_nothing_moved_yet");
  },
  get on_loan() {
    return t("admin.loans.model.on_loan");
  },
  get part_returned() {
    return t("admin.loans.model.partly_returned_something_is_still_owed");
  },
  get returned() {
    return t("admin.loans.model.returned");
  },
  get kept() {
    return t("admin.loans.model.kept_for_good");
  },
  get renewed() {
    return t("admin.loans.model.renewed");
  },
  get declined() {
    return t("admin.loans.model.declined");
  },
  get cancelled() {
    return t("admin.loans.model.cancelled");
  },
  get closed() {
    return t("admin.loans.model.closed");
  },
  get unknown() {
    return t("admin.loans.model.needs_checking");
  },
};

/** The loan's own status (core's `LoanStatus`) in words; where it stands is `PHASE_LABELS`. */
export function statusText(status: string): string {
  return status === "agreed"
    ? t("admin.loans.model.status_agreed")
    : (PHASE_LABELS[status] ?? status);
}

/** DESIGN.md's pill tones: amber waits on someone, green is done, red needs checking. */
export const PHASE_TONES: Readonly<Record<string, "amber" | "blue" | "green" | "gray" | "red">> = {
  requested: "blue",
  agreed: "blue",
  on_loan: "blue",
  part_returned: "amber",
  returned: "green",
  kept: "green",
  renewed: "green",
  declined: "gray",
  cancelled: "gray",
  closed: "gray",
  unknown: "red",
};

/** How an item was settled (core's `LoanItemState.settledBy`), in words. */
export const SETTLED_LABELS: Readonly<Record<string, string>> = {
  get returned() {
    return t("admin.loans.model.back_home");
  },
  get departed() {
    return t("admin.loans.model.gone_back_to_the_lender");
  },
  get not_sent() {
    return t("admin.loans.model.marked_as_never_sent");
  },
  get not_received() {
    return t("admin.loans.model.marked_as_never_received");
  },
  get kept() {
    return t("admin.loans.model.kept_by_an_accession");
  },
  get renewed() {
    return t("admin.loans.model.continued_by_a_later_loan");
  },
};

export const REASON_LABELS: Readonly<Record<string, string>> = {
  get loan_out() {
    return t("admin.loans.model.sent_out_on_loan");
  },
  get return() {
    return t("admin.loans.model.returned");
  },
  get placement() {
    return t("admin.loans.model.arrived");
  },
  get departure() {
    return t("admin.loans.model.sent_back_to_the_lender");
  },
};

export function directionText(direction: string): string {
  return direction === "in"
    ? t("admin.loans.model.loan_in_borrowed")
    : t("admin.loans.model.loan_out_lent");
}

/** The amount and currency as one line, e.g. "2500.00 USD". */
export function valuationText(value: { amount: string; currency: string } | undefined): string {
  return value === undefined ? "" : `${value.amount} ${value.currency}`;
}

export const RESTRICTED_NOTE = () => t("admin.loans.model.who_lent_or_borrowed_the_valuation");

/** One loan's agreement, filled in (S-472): `GET /api/loans/:id/agreement`. */
export interface FilledAgreement {
  readonly loanId: string;
  readonly number: string;
  readonly direction: "in" | "out";
  readonly organizationName: string;
  readonly otherParty: string;
  readonly wordingVersion: number;
  readonly paragraphs: readonly string[];
  readonly items: readonly {
    readonly recordId: string;
    readonly title: string;
    readonly lenderNumber?: string;
  }[];
}

/** An agreed loan with something owed, ending soon or past its end (S-472). */
export interface LoanDue {
  readonly loanId: string;
  readonly number: string;
  readonly direction: "in" | "out";
  readonly purpose?: string;
  readonly endOn: string;
  readonly overdue: boolean;
  readonly owed: number;
  readonly remindedAt?: string;
}

/** The organization's agreement wording (S-472); version 0 is the starter. */
export interface AgreementWordings {
  readonly wordings: readonly {
    readonly direction: "in" | "out";
    readonly version: number;
    readonly body: string;
    readonly savedBy?: string;
    readonly savedAt?: string;
  }[];
  readonly blanks: readonly { readonly key: string; readonly means: string }[];
  readonly mayChange: boolean;
}

/** The loan as the server takes it: without its own `id` and `organizationId`. */
export function loanForSave(loan: LoanBody, items: readonly LoanItem[]): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(loan)) {
    if (key === "id" || key === "organizationId" || key === "restricted") continue;
    body[key] = value;
  }
  body.items = items;
  return body;
}
