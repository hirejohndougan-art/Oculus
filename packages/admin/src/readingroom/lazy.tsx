/** The reading room's Copies made and Statistics screens, fetched when one is opened (T-198e). */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Copies = lazyPart(() => import("./CopiesAndStatistics").then((m) => ({ default: m.Copies })));
const Statistics = lazyPart(() =>
  import("./CopiesAndStatistics").then((m) => ({ default: m.ReadingRoomStatistics })),
);

export function ReadingRoomLazy(props: { readonly screen: "copies" | "statistics" }) {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      {props.screen === "copies" ? <Copies /> : <Statistics />}
    </Suspense>
  );
}
