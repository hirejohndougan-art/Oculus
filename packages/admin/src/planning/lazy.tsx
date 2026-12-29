/** Plans, reviews and audits (S-633): the site's screen, fetched when it is opened. */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Screen = lazyPart(() => import("./Planning"));

/** `/sites/:siteId/planning`. */
export function PlanningLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Screen />
    </Suspense>
  );
}
