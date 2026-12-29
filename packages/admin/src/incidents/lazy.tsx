/** Damage and loss (S-628): the list, one incident and a record's note, each fetched when shown. */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const List = lazyPart(() => import("./IncidentList"));
const One = lazyPart(() => import("./IncidentScreen"));
const OfRecord = lazyPart(() => import("./RecordIncidents"));

/** `/sites/:siteId/incidents` and `/sites/:siteId/incidents/:incidentId`. */
export function IncidentsLazy(props: { readonly one?: boolean }) {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      {props.one === true ? <One /> : <List />}
    </Suspense>
  );
}

export function RecordIncidentsLazy(props: { readonly recordId: string }) {
  return (
    <Suspense fallback={null}>
      <OfRecord {...props} />
    </Suspense>
  );
}
