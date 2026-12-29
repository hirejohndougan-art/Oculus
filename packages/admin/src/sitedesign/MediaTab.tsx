/**
 * Design › Pictures (T-088e3, D-171, S-2810): the site's own images for its
 * pages, separate from the catalog's files, in the media browser
 * (pictures/PictureBrowser.tsx), which loads when it is opened.
 */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const PictureBrowser = lazyPart(async () => {
  const { PictureBrowser: Browser } = await import("../pictures/PictureBrowser");
  return { default: Browser };
});

export function siteMediaKey(siteId: string) {
  return ["site", siteId, "media"] as const;
}

export function MediaTab(props: {
  readonly siteId: string;
  readonly publicOrigin: string | null | undefined;
}) {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <PictureBrowser key={props.siteId} siteId={props.siteId} publicOrigin={props.publicOrigin} />
    </Suspense>
  );
}
