/** Settings › NAGPRA tools (T-171b3, D-602), fetched when opened (the admin's first-load budget). */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const NagpraSettings = lazyPart(() =>
  import("./NagpraSettings").then((m) => ({ default: m.NagpraSettings })),
);

export function NagpraSettingsLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <NagpraSettings />
    </Suspense>
  );
}
