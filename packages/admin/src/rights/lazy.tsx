/** Rights records (S-629): the list, one, a record's panel and what ends soon, each fetched when shown. */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const List = lazyPart(() => import("./RightsList"));
const One = lazyPart(() => import("./RightsScreen"));
const OfRecord = lazyPart(() => import("./RecordRights"));
const Due = lazyPart(() => import("./RightsDue"));

/** `/sites/:siteId/rights` and `/sites/:siteId/rights/:rightsId`. */
export function RightsLazy(props: { readonly one?: boolean }) {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      {props.one === true ? <One /> : <List />}
    </Suspense>
  );
}

export function RecordRightsLazy(props: {
  readonly recordId: string;
  readonly title: string;
  readonly siteId: string;
  readonly canEdit: boolean;
}) {
  return (
    <Suspense fallback={null}>
      <OfRecord {...props} />
    </Suspense>
  );
}

export function RightsDueLazy(props: { readonly siteId: string }) {
  return (
    <Suspense fallback={null}>
      <Due {...props} />
    </Suspense>
  );
}
