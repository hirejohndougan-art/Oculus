/** Reports shared outside Oculus (T-176b2), fetched when a record or container is shown. */
import { Suspense, type ComponentProps } from "react";
import { lazyPart } from "../lazyScreen";

const Panel = lazyPart(() => import("./ReportShares"));

export function ReportSharesLazy(props: ComponentProps<typeof Panel>) {
  return (
    <Suspense fallback={null}>
      <Panel {...props} />
    </Suspense>
  );
}
