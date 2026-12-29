/** Settings › Storage health (S-595), fetched when opened (the admin's first-load budget). */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const StorageHealth = lazyPart(() =>
  import("./StorageHealth").then((m) => ({ default: m.StorageHealth })),
);

export function StorageHealthLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <StorageHealth />
    </Suspense>
  );
}
