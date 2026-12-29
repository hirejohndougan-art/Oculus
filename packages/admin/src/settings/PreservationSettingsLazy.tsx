/** Settings › Preservation settings (S-597), fetched when opened (the admin's first-load budget). */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const PreservationSettings = lazyPart(() =>
  import("./PreservationSettings").then((m) => ({ default: m.PreservationSettings })),
);

export function PreservationSettingsLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <PreservationSettings />
    </Suspense>
  );
}
