/** The loan screens added by S-472, each fetched when first shown. */
import { Suspense, type ReactNode } from "react";
import { t } from "../i18n";
import type { LoanDetail, LoanItemState, OnSaid } from "./model";
import { lazyPart } from "../lazyScreen";

const Steps = lazyPart(() => import("./LoanSteps").then((m) => ({ default: m.LoanSteps })));
const Assess = lazyPart(() =>
  import("./LoanAssessment").then((m) => ({ default: m.LoanAssessment })),
);
const ItemActions = lazyPart(() =>
  import("./LoanItemActions").then((m) => ({ default: m.LoanItemActions })),
);
const Due = lazyPart(() => import("./DueLoans").then((m) => ({ default: m.DueLoans })));
const Agreement = lazyPart(() =>
  import("./LoanPapers").then((m) => ({ default: m.LoanAgreement })),
);
const Receipt = lazyPart(() => import("./LoanPapers").then((m) => ({ default: m.LoanReceipt })));
const Wording = lazyPart(() =>
  import("./LoanPapers").then((m) => ({ default: m.AgreementWording })),
);

function Loading(props: { readonly children: ReactNode }) {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>{props.children}</Suspense>
  );
}

export function LoanStepsLazy(props: { readonly detail: LoanDetail; readonly onSaid: OnSaid }) {
  const { loan, version } = props.detail;
  return (
    <Suspense fallback={null}>
      {/* Drawn afresh only when what it changes was saved, so an assessment being
          written survives another change to the loan on this page (S-1808). */}
      {loan.direction === "out" ? (
        <Assess
          key={JSON.stringify([loan.id, loan.venueId, loan.assessment])}
          detail={props.detail}
        />
      ) : null}
      <Steps key={`${loan.id} ${String(version)}`} detail={props.detail} onSaid={props.onSaid} />
    </Suspense>
  );
}
/** What can be done with one item of a loan (T-076b2b). */
export function LoanItemActionsLazy(props: {
  readonly detail: LoanDetail;
  readonly item: LoanItemState;
  readonly name: string;
  readonly onSaid: OnSaid;
}) {
  return (
    <Suspense fallback={null}>
      <ItemActions {...props} />
    </Suspense>
  );
}
export function DueLoansLazy() {
  return (
    <Loading>
      <Due />
    </Loading>
  );
}
export function LoanAgreementLazy() {
  return (
    <Loading>
      <Agreement />
    </Loading>
  );
}
export function LoanReceiptLazy() {
  return (
    <Loading>
      <Receipt />
    </Loading>
  );
}
export function AgreementWordingLazy() {
  return (
    <Loading>
      <Wording />
    </Loading>
  );
}
