/** The loan screens added by S-472, each fetched when first shown. */
import { lazy, Suspense, type ReactNode } from "react";
import { t } from "../i18n";
import type { LoanDetail, LoanItemState, OnSaid } from "./model";

const Steps = lazy(() => import("./LoanSteps").then((m) => ({ default: m.LoanSteps })));
const Assess = lazy(() => import("./LoanAssessment").then((m) => ({ default: m.LoanAssessment })));
const ItemActions = lazy(() =>
  import("./LoanItemActions").then((m) => ({ default: m.LoanItemActions })),
);
const Due = lazy(() => import("./DueLoans").then((m) => ({ default: m.DueLoans })));
const Agreement = lazy(() => import("./LoanPapers").then((m) => ({ default: m.LoanAgreement })));
const Receipt = lazy(() => import("./LoanPapers").then((m) => ({ default: m.LoanReceipt })));
const Wording = lazy(() => import("./LoanPapers").then((m) => ({ default: m.AgreementWording })));

function Loading(props: { readonly children: ReactNode }) {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>{props.children}</Suspense>
  );
}

export function LoanStepsLazy(props: { readonly detail: LoanDetail; readonly onSaid: OnSaid }) {
  return (
    <Suspense fallback={null}>
      {props.detail.loan.direction === "out" ? <Assess detail={props.detail} /> : null}
      <Steps detail={props.detail} onSaid={props.onSaid} />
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
