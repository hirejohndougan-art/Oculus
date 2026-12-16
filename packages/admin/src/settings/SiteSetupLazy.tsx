/** System settings › Sites › Set up a site step by step (T-190a, D-613), fetched when opened (the admin's first-load budget). */
import { lazy, Suspense } from "react";
import { t } from "../i18n";

const SiteSetup = lazy(() => import("./SiteSetup").then((m) => ({ default: m.SiteSetup })));

export function SiteSetupLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <SiteSetup />
    </Suspense>
  );
}
