/** Recurring care (S-555): the schedule, a record's or place's panel and what is due, each fetched when shown. */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Schedule = lazyPart(() => import("./CareSchedule"));
const Panel = lazyPart(() => import("./CarePanel"));
const Condition = lazyPart(() => import("./ConditionPanel"));
const Due = lazyPart(() => import("./CareDue"));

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

/** A record's condition, what it needs and its checks (S-632). */
export function ConditionPanelLazy(props: { readonly recordId: string }) {
  return (
    <Suspense fallback={null}>
      <Condition {...props} />
    </Suspense>
  );
}
