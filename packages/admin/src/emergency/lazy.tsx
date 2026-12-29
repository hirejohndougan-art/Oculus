/** Emergency planning (S-627): a site's plan, and a record's or place's salvage priority, each fetched when shown. */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Plan = lazyPart(() => import("./EmergencyPlan"));
const Salvage = lazyPart(() => import("./SalvagePanel"));

/** `/sites/:siteId/emergency`. */
export function EmergencyPlanLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Plan />
    </Suspense>
  );
}

export function SalvagePanelLazy(props: {
  readonly recordId?: string;
  readonly locationId?: string;
}) {
  return (
    <Suspense fallback={null}>
      <Salvage {...props} />
    </Suspense>
  );
}
