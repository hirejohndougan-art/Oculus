/**
 * System settings › Newspaper batches (T-118b2, D-614), fetched when the
 * screen is first opened so it stays out of the admin's first load (S-546).
 */
import { lazy, Suspense } from "react";
import { t } from "../i18n";

const Screen = lazy(() =>
  import("./NewspaperImport").then((m) => ({ default: m.NewspaperImport })),
);

export function NewspaperImportLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Screen />
    </Suspense>
  );
}
