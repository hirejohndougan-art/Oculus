/** Recurring care (S-555): the schedule, a record's or place's panel and what is due, each fetched when shown. */
import { lazy, Suspense } from "react";
import { t } from "../i18n";

const Schedule = lazy(() => import("./CareSchedule"));
const Panel = lazy(() => import("./CarePanel"));
const Due = lazy(() => import("./CareDue"));

/** `/sites/:siteId/care`. */
export function CareScheduleLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Schedule />
    </Suspense>
  );
}

export function CarePanelLazy(props: {
  readonly recordId?: string;
  readonly locationId?: string;
  readonly siteId?: string | undefined;
}) {
  return (
    <Suspense fallback={null}>
      <Panel {...props} />
    </Suspense>
  );
}

export function CareDueLazy(props: { readonly siteId?: string }) {
  return (
    <Suspense fallback={null}>
      <Due {...props} />
    </Suspense>
  );
}
