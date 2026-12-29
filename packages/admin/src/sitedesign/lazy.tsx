/**
 * Site Design, fetched when it is opened (S-546): its tabs and the page
 * builder's layout check stay out of the admin's first load.
 */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Screen = lazyPart(() => import("./SiteDesign").then((m) => ({ default: m.SiteDesign })));

export function SiteDesignLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Screen />
    </Suspense>
  );
}
