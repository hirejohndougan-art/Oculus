/** The notifications page (T-202c), fetched when it is first opened. */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Page = lazyPart(() => import("./Page"));

export function NotificationsLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Page />
    </Suspense>
  );
}
