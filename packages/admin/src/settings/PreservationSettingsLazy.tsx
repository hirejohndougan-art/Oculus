/** Settings › Preservation settings (S-597), fetched when opened (the admin's first-load budget). */
import { lazy, Suspense } from "react";
import { t } from "../i18n";

const PreservationSettings = lazy(() =>
  import("./PreservationSettings").then((m) => ({ default: m.PreservationSettings })),
);

export function PreservationSettingsLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <PreservationSettings />
    </Suspense>
  );
}
