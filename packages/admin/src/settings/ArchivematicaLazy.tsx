/** Settings › Archivematica (T-144b6, D-548), fetched when opened (the admin's first-load budget). */
import { lazy, Suspense } from "react";
import { t } from "../i18n";

const Archivematica = lazy(() =>
  import("./Archivematica").then((m) => ({ default: m.Archivematica })),
);

export function ArchivematicaLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Archivematica />
    </Suspense>
  );
}
