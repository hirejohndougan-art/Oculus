/**
 * System settings › Import from Omeka S (T-099c), fetched when the screen is
 * first opened so it stays out of the admin's first load (S-546; added by
 * the merge train, train-M3-6).
 */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Screen = lazyPart(() => import("./OmekaImport").then((m) => ({ default: m.OmekaImport })));

export function OmekaImportLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Screen />
    </Suspense>
  );
}
