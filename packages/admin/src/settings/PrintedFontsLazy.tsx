/** Settings › Fonts for printed forms (S-127d, D-840), fetched when opened (the admin's first-load budget). */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const PrintedFonts = lazyPart(() =>
  import("./PrintedFonts").then((m) => ({ default: m.PrintedFonts })),
);

export function PrintedFontsLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <PrintedFonts />
    </Suspense>
  );
}
