/** System settings › Sync conflicts (T-162d, D-492), fetched when opened (the admin's first-load budget). */
import { lazy, Suspense } from "react";
import { t } from "../i18n";

const SyncConflicts = lazy(() =>
  import("./SyncConflicts").then((m) => ({ default: m.SyncConflicts })),
);

export function SyncConflictsLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <SyncConflicts />
    </Suspense>
  );
}
