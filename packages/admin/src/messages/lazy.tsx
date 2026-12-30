/** `/messages` (S-3300), fetched when it is first opened. */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Page = lazyPart(() => import("./Messages"));
const Visitors = lazyPart(() => import("./Visitors"));

/** `/messages/visitors` and `/messages/junk` (S-3360). */
export function VisitorsLazy(props: { readonly box: "visitors" | "junk" }) {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Visitors key={props.box} box={props.box} />
    </Suspense>
  );
}

export function MessagesLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Page />
    </Suspense>
  );
}
