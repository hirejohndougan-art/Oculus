/** The Deleted list (S-556b), fetched when it is opened. */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Deleted = lazyPart(() =>
  import("./DeletedRecords").then((m) => ({ default: m.DeletedRecords })),
);

export function DeletedRecordsLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Deleted />
    </Suspense>
  );
}
