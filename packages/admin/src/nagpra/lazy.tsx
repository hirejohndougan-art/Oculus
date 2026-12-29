/** NAGPRA summaries and inventories (T-171c2), fetched when opened, outside the admin's first load. */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const List = lazyPart(() =>
  import("./NagpraDocuments").then((m) => ({ default: m.NagpraDocuments })),
);
const One = lazyPart(() => import("./NagpraDocument").then((m) => ({ default: m.NagpraDocument })));

export function NagpraDocumentsLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <List />
    </Suspense>
  );
}

export function NagpraDocumentLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <One />
    </Suspense>
  );
}
