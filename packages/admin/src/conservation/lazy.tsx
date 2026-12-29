/**
 * A record's conservation, valuations and insurance panels (T-170d1), the
 * insurance screen and a loan's policies (T-170d2), each fetched when first
 * shown.
 */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Panels = lazyPart(() => import("./Conservation"));
const Insurance = lazyPart(() => import("./Insurance"));
const PoliciesOfLoan = lazyPart(() =>
  import("./Insurance").then((m) => ({ default: m.LoanPolicies })),
);

export function InsuranceLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Insurance />
    </Suspense>
  );
}

export function LoanPoliciesLazy(props: { readonly loanId: string }) {
  return (
    <Suspense fallback={null}>
      <PoliciesOfLoan loanId={props.loanId} />
    </Suspense>
  );
}

export function RecordConservationLazy(props: {
  readonly recordId: string;
  readonly canEdit: boolean;
  readonly canPublish: boolean;
  readonly userId?: string | undefined;
  readonly siteId?: string | undefined;
}) {
  return (
    <Suspense fallback={null}>
      <Panels {...props} />
    </Suspense>
  );
}
