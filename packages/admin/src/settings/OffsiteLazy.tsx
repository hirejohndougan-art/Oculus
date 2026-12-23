/** Settings › Off-site copies (S-594), fetched when opened (the admin's first-load budget). */
import { lazy, Suspense } from "react";
import { t } from "../i18n";

const Offsite = lazy(() => import("./Offsite").then((m) => ({ default: m.Offsite })));

export function OffsiteLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Offsite />
    </Suspense>
  );
}
