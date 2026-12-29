/** The page builder (T-199), fetched when it is opened: its own chunk, never part of the first load. */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Editor = lazyPart(() =>
  import("./blueprint/adapter/EditorScreen").then((m) => ({ default: m.EditorScreen })),
);

/** The page builder on a page, or on the site's header or footer (T-199, D-634). */
export function PageBuilderLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Editor />
    </Suspense>
  );
}
