/** Usage statistics (T-151): the site's screen, fetched when it is opened. */
import { lazy, Suspense } from "react";
import { t } from "../i18n";

const Screen = lazy(() => import("./Statistics").then((m) => ({ default: m.Statistics })));

/** `/sites/:siteId/statistics`. */
export function StatisticsLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Screen />
    </Suspense>
  );
}
