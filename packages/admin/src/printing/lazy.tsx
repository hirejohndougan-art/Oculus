/** Print a record or a set (S-557), fetched when shown. */
import { Suspense, type ComponentProps } from "react";
import { lazyPart } from "../lazyScreen";

const Panel = lazyPart(() => import("./PrintRecords"));

export function PrintRecordsLazy(props: ComponentProps<typeof Panel>) {
  return (
    <Suspense fallback={null}>
      <Panel {...props} />
    </Suspense>
  );
}
