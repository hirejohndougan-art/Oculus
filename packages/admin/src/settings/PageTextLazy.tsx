/** Settings › Page text (S-619), fetched when opened (the admin's first-load budget). */
import { lazy, Suspense } from "react";
import { t } from "../i18n";

const PageText = lazy(() => import("./PageText").then((m) => ({ default: m.PageText })));

export function PageTextLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <PageText />
    </Suspense>
  );
}
