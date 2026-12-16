/** Settings › Fonts for printed forms (S-127d, D-541), fetched when opened (the admin's first-load budget). */
import { lazy, Suspense } from "react";
import { t } from "../i18n";

const PrintedFonts = lazy(() =>
  import("./PrintedFonts").then((m) => ({ default: m.PrintedFonts })),
);

export function PrintedFontsLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <PrintedFonts />
    </Suspense>
  );
}
