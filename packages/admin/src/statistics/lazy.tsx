/** Usage statistics (T-151) and visitors (T-203): the site's screens, fetched when one is opened. */
import { Suspense, type ComponentType } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const screens = {
  usage: lazyPart(() => import("./Statistics").then((m) => ({ default: m.Statistics }))),
  visitors: lazyPart(() => import("./Visitors").then((m) => ({ default: m.Visitors }))),
  heatmaps: lazyPart(() => import("./Heatmaps").then((m) => ({ default: m.Heatmaps }))),
  settings: lazyPart(() =>
    import("./InsightSettings").then((m) => ({ default: m.InsightSettings })),
  ),
} satisfies Record<string, ComponentType>;

/** `/sites/:siteId/statistics`, and `/visitors`, `/heatmaps` and `/settings` under it. */
export function StatisticsLazy(props: { readonly screen?: keyof typeof screens }) {
  const Screen = screens[props.screen ?? "usage"];
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Screen />
    </Suspense>
  );
}
