/** `/manage-sites` (S-3340, S-3350), fetched when it is first opened. */
import { lazyPart } from "../lazyScreen";
import { Suspense } from "react";
import { t } from "../i18n";

const Page = lazyPart(() => import("./ManageSites"));

export function ManageSitesLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Page />
    </Suspense>
  );
}
