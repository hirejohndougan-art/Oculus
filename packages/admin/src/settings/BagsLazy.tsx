/** Settings › Bags (T-144b5, D-547), fetched when opened (the admin's first-load budget). */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Bags = lazyPart(() => import("./Bags").then((m) => ({ default: m.Bags })));

export function BagsLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Bags />
    </Suspense>
  );
}
