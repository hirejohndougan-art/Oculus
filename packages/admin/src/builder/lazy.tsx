/** The page builder (T-131g), fetched when it is opened: its own chunk, never part of the first load. */
import { lazy, Suspense } from "react";
import { t } from "../i18n";

const Builder = lazy(() => import("./PageBuilder").then((m) => ({ default: m.PageBuilder })));
const PartBuilder = lazy(() =>
  import("./HeaderFooterBuilder").then((m) => ({ default: m.HeaderFooterBuilder })),
);

export function PageBuilderLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Builder />
    </Suspense>
  );
}

/** The site's header or footer in the builder (T-131p). */
export function HeaderFooterBuilderLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <PartBuilder />
    </Suspense>
  );
}
