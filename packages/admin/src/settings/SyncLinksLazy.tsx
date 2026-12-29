/** System settings › Sync links (S-495), fetched when opened (the admin's first-load budget). */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const SyncLinks = lazyPart(() => import("./SyncLinks").then((m) => ({ default: m.SyncLinks })));

export function SyncLinksLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <SyncLinks />
    </Suspense>
  );
}
