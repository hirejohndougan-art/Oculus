/** Settings › Archivematica (T-144b6, D-548), fetched when opened (the admin's first-load budget). */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Archivematica = lazyPart(() =>
  import("./Archivematica").then((m) => ({ default: m.Archivematica })),
);

export function ArchivematicaLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Archivematica />
    </Suspense>
  );
}
