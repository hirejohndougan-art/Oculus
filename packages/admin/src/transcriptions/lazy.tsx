/** Sites › Transcriptions, fetched when opened (T-140d2), outside the admin's first load. */
import { lazy, Suspense } from "react";
import { t } from "../i18n";

const Screen = lazy(() =>
  import("./Transcriptions").then((m) => ({ default: m.SiteTranscriptions })),
);

export function SiteTranscriptionsLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Screen />
    </Suspense>
  );
}
