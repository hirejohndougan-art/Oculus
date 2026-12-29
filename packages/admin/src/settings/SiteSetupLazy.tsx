/** System settings › Sites › Set up a site step by step (T-190a, D-613), fetched when opened (the admin's first-load budget). */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const SiteSetup = lazyPart(() => import("./SiteSetup").then((m) => ({ default: m.SiteSetup })));
const SiteSetupForSite = lazyPart(() =>
  import("./SiteSetup").then((m) => ({ default: m.SiteSetupForSite })),
);

export function SiteSetupLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <SiteSetup />
    </Suspense>
  );
}

/** Sites › Site settings › Set up this site step by step (T-190b2, D-617): a site's managers. */
export function SiteSetupForSiteLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <SiteSetupForSite />
    </Suspense>
  );
}
