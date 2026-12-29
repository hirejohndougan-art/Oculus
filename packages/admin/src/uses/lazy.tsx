/** Use of collections (S-616): the site's screen, fetched when it is opened. */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Screen = lazyPart(() => import("./Uses").then((m) => ({ default: m.CollectionUses })));

/** `/sites/:siteId/uses`. */
export function CollectionUsesLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Screen />
    </Suspense>
  );
}
