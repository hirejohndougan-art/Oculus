/** Plans, reviews and audits (S-633): the site's screen, fetched when it is opened. */
import { lazy, Suspense } from "react";
import { t } from "../i18n";

const Screen = lazy(() => import("./Planning"));

/** `/sites/:siteId/planning`. */
export function PlanningLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Screen />
    </Suspense>
  );
}
