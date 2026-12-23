/** The at-risk report and the format-risk registry (S-590), loaded when their screen opens. */
import { Suspense, lazy } from "react";
import { t } from "../i18n";

const FormatRisk = lazy(() => import("./FormatRisk"));

export function FormatRiskLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <FormatRisk />
    </Suspense>
  );
}
