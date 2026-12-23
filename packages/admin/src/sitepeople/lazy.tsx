/** The people a site names in public (T-201), each part fetched when shown. */
import { lazy, Suspense, type ComponentProps } from "react";
import { t } from "../i18n";

const Site = lazy(() => import("./SitePeople"));
const Mine = lazy(() => import("./MyProfile"));
const Mark = lazy(() => import("./MarkPerson"));

const loading = () => <p role="status">{t("common.loading")}</p>;

/** `/sites/:siteId/people`. */
export function SitePeopleLazy() {
  return (
    <Suspense fallback={loading()}>
      <Site />
    </Suspense>
  );
}

/** `/my-profile`. */
export function MyProfileLazy() {
  return (
    <Suspense fallback={loading()}>
      <Mine />
    </Suspense>
  );
}

export function MarkPersonLazy(props: ComponentProps<typeof Mark>) {
  return (
    <Suspense fallback={null}>
      <Mark {...props} />
    </Suspense>
  );
}
