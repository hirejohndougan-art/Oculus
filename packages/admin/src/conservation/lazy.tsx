/** A record's conservation, valuations and insurance panels, fetched when its page opens (T-170d1). */
import { lazy, Suspense } from "react";

const Panels = lazy(() => import("./Conservation"));

export function RecordConservationLazy(props: {
  readonly recordId: string;
  readonly canEdit: boolean;
  readonly canPublish: boolean;
  readonly userId?: string | undefined;
}) {
  return (
    <Suspense fallback={null}>
      <Panels {...props} />
    </Suspense>
  );
}
