/** The notifications page (T-202c), fetched when it is first opened. */
import { Suspense, lazy } from "react";
import { t } from "../i18n";

const Page = lazy(() => import("./Page"));

export function NotificationsLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Page />
    </Suspense>
  );
}
