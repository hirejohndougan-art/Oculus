/** The people a site names in public (T-201), each part fetched when shown. */
import { Suspense, type ComponentProps } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Site = lazyPart(() => import("./SitePeople"));
const Mine = lazyPart(() => import("./MyProfile"));
const Mark = lazyPart(() => import("./MarkPerson"));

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
