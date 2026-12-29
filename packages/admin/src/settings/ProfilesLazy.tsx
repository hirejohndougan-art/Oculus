/** Settings › Collection profiles (T-177, D-481), fetched when opened (the admin's first-load budget). */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Profiles = lazyPart(() => import("./Profiles").then((m) => ({ default: m.Profiles })));

export function ProfilesLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Profiles />
    </Suspense>
  );
}
