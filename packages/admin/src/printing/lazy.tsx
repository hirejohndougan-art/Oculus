/** Print a record or a set (S-557), fetched when shown. */
import { lazy, Suspense, type ComponentProps } from "react";

const Panel = lazy(() => import("./PrintRecords"));

export function PrintRecordsLazy(props: ComponentProps<typeof Panel>) {
  return (
    <Suspense fallback={null}>
      <Panel {...props} />
    </Suspense>
  );
}
