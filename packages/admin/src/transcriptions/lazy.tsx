/** Sites › Transcriptions, fetched when opened (T-140d2), outside the admin's first load. */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Screen = lazyPart(() =>
  import("./Transcriptions").then((m) => ({ default: m.SiteTranscriptions })),
);

export function SiteTranscriptionsLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Screen />
    </Suspense>
  );
}
