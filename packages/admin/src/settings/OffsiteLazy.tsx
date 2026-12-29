/** Settings › Off-site copies (S-594), fetched when opened (the admin's first-load budget). */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Offsite = lazyPart(() => import("./Offsite").then((m) => ({ default: m.Offsite })));

export function OffsiteLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Offsite />
    </Suspense>
  );
}
